"""SD Studio - pose check: did each person of a Maniquí 3D scene come out where her mannequin is?

Why: with 3 people the 3D adapter places the main one but the one mostly hidden behind her fails ~1 in 4 times
(lying at the back, sitting to one side...). Studio generates several and marks each image Pose ✓ / ✗.

How: DWpose / OpenPose do not read these anime bodies (huge breasts, overlaps: tested, they find 1 of 3 people),
but the ADetailer face model (Bingsu face_yolov8s, anime + real) finds every visible face. So the check is by heads:
  - expected heads: the scene's COCO-18 keypoints (pose3d.js photograph({extras:true}).openposeJson), third value =
    visibility (2 visible, 1 hidden behind someone, 0 out of frame), plus per person `facing` (cosine face -> camera)
    and `kind`. A head is checked when its face is visible (nose or an eye with v=2) and turned to the camera
    (facing >= FACE_MIN_COS, about 70 deg); profiles and heads out of frame are not checked.
  - back of the head (facing <= BACK_MAX_COS, about 120 deg, head in frame): a confident face there fails. That is
    the camera-angle failure: the model drew her from the front where the mannequin shows her back.
  - male mannequins are soft: a missing face does not fail (POV / faceless male prompts hide it on purpose).
  - detected faces: face_yolov8s on CPU (~0.5 s/image, keeps VRAM free for generation).
  - best assignment expected -> detected (<= 4 people: brute force); each checked head must have a face within its
    tolerance (head size of the mannequin, at least 5 % of the short side). A confident face far from every
    mannequin head (someone where nobody should be) also fails.
Limits: it sees where each head is, not the rest of the body pose nor who is who (swapped identities pass).

Route: POST /studio/api/pose-check {image: dataURL/base64, kps: openposeJson} -> result of check().
Also used from the command line by scripts_tools/escena3d/pose_check.py (no Forge imports at module level).
"""
import base64
import glob
import io
import itertools
import math
import os
import threading

FACE_IDX = (0, 14, 15, 16, 17)  # nose, eyes, ears (COCO-18)
MIN_CONF = 0.35      # faces kept
EXTRA_CONF = 0.6     # a face this sure, far from every mannequin head, counts as an extra / misplaced person
TOL_MIN = 0.05       # tolerance floor, fraction of the short side
TOL_HEAD = 1.0       # tolerance = this x the mannequin's head size (anime heads come out bigger and shift a bit)
FACE_MIN_COS = 0.34  # face turned <= ~70 deg from the camera: the face model should find it
BACK_MAX_COS = -0.5  # >= ~120 deg: back of the head, no face should be there

_model = None
_lock = threading.Lock()


def forge_root() -> str:
    return os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".."))


def face_model_path() -> str:
    """face_yolov8s.pt of ADetailer (HF cache under models/, or models/adetailer)."""
    root = forge_root()
    for pat in ("models/adetailer/face_yolov8s.pt", "models/**/models--Bingsu--adetailer/snapshots/*/face_yolov8s.pt",
                "models/adetailer/face_yolov8n.pt", "models/**/models--Bingsu--adetailer/snapshots/*/face_yolov8n.pt"):
        hits = glob.glob(os.path.join(root, pat), recursive=True)
        if hits:
            return hits[0]
    raise FileNotFoundError("face_yolov8s.pt not found (install ADetailer and run it once so it downloads its models)")


def detect_faces(img) -> list:
    """Faces of a PIL image: [{x, y, s, conf}] (box centre, sqrt of box area, confidence), image pixels."""
    global _model
    with _lock:
        if _model is None:
            from ultralytics import YOLO
            _model = YOLO(face_model_path())
        res = _model(img.convert("RGB"), device="cpu", conf=MIN_CONF, verbose=False)[0]
    out = []
    for (x1, y1, x2, y2), c in zip(res.boxes.xyxy.tolist(), res.boxes.conf.tolist()):
        out.append({"x": (x1 + x2) / 2, "y": (y1 + y2) / 2, "s": math.sqrt(max(1.0, (x2 - x1) * (y2 - y1))), "conf": float(c)})
    return out


def expected_heads(kps: dict, w: int, h: int) -> list:
    """One entry per person: {i, checked, soft, back, x, y, tol, near:[(x,y)...]} in image pixels."""
    sx, sy = w / kps["canvas_width"], h / kps["canvas_height"]
    short = min(w, h)
    heads = []
    for i, p in enumerate(kps["people"]):
        k = p["pose_keypoints_2d"]
        pt = lambda j: (k[j * 3] * sx, k[j * 3 + 1] * sy, k[j * 3 + 2])
        nose, neck, eye_r, eye_l, ear_r, ear_l = pt(0), pt(1), pt(14), pt(15), pt(16), pt(17)
        d = lambda a, b: math.hypot(a[0] - b[0], a[1] - b[1]) if a[2] > 0 and b[2] > 0 else 0.0
        size = max(d(ear_r, ear_l), 2.4 * d(eye_r, eye_l), 1.2 * d(nose, neck))
        size = min(max(size, 0.04 * short), 0.3 * short)
        facing = p.get("facing", 1.0)
        face = [q for q in (nose, eye_r, eye_l) if q[2] == 2] if facing >= FACE_MIN_COS else []
        inframe = [q for q in (nose, eye_r, eye_l, ear_r, ear_l) if q[2] > 0]
        # any head point in frame (visible or hidden): a face found there is not "someone where nobody should be"
        near = [(q[0], q[1]) for q in inframe]
        back = facing <= BACK_MAX_COS and any(q[2] == 2 for q in inframe)
        e = {"i": i, "checked": bool(face), "soft": p.get("kind") == "male", "back": back, "near": near,
             "tol": max(TOL_HEAD * size, TOL_MIN * short)}
        src = face or (inframe if back else [])
        if src:
            e["x"] = sum(q[0] for q in src) / len(src)
            e["y"] = sum(q[1] for q in src) / len(src)
        heads.append(e)
    return heads


def check(kps: dict, faces: list, w: int, h: int) -> dict:
    """Compares expected heads with detected faces. Returns {ok, people:[{i, checked, ok, err, why}], extra, faces}.
    err = distance / tolerance of the matched face (<= 1 passes); None if not matched or not checked.
    why: '' | 'missing' (no face where hers should be) | 'far' | 'front' (a face where the back of her head should be)."""
    heads = expected_heads(kps, w, h)
    exp = [e for e in heads if e["checked"]]
    n, m = len(exp), len(faces)
    best, best_cost = None, math.inf
    # assign each checked head a distinct face or None (unmatched costs 2: worse than any match within tolerance)
    slots = list(range(m)) + [None] * n
    for perm in set(itertools.permutations(slots, n)):
        cost = 0.0
        for e, f in zip(exp, perm):
            cost += 2.0 if f is None else min(2.0, math.hypot(e["x"] - faces[f]["x"], e["y"] - faces[f]["y"]) / max(e["tol"], 0.6 * faces[f]["s"]))
        if cost < best_cost:
            best, best_cost = perm, cost
    people = []
    used = set()
    for e in heads:
        if not e["checked"]:
            people.append({"i": e["i"], "checked": False, "ok": True, "err": None, "why": "", "back": e["back"]})
            continue
        f = best[exp.index(e)] if best else None
        if f is None:
            people.append({"i": e["i"], "checked": True, "ok": e["soft"], "err": None, "why": "" if e["soft"] else "missing"})
            continue
        err = math.hypot(e["x"] - faces[f]["x"], e["y"] - faces[f]["y"]) / max(e["tol"], 0.6 * faces[f]["s"])
        if err <= 1.0:
            used.add(f)
        ok = err <= 1.0 or e["soft"]
        people.append({"i": e["i"], "checked": True, "ok": ok, "err": round(err, 2), "why": "" if ok else "far"})
    # back of the head expected: a confident face there (not taken by someone else's head) = drawn from the front
    for q, e in zip(people, heads):
        if not e["back"]:
            continue
        for j, f in enumerate(faces):
            if j not in used and f["conf"] >= EXTRA_CONF and math.hypot(f["x"] - e["x"], f["y"] - e["y"]) <= max(e["tol"], 0.6 * f["s"]):
                q.update(ok=False, why="front"); used.add(j)
                break
    extra = 0
    for j, f in enumerate(faces):
        if j in used or f["conf"] < EXTRA_CONF:
            continue
        near = any(math.hypot(f["x"] - x, f["y"] - y) <= max(e["tol"], 0.6 * f["s"]) for e in heads for x, y in e["near"])
        if not near:
            extra += 1
    ok = all(p["ok"] for p in people) and extra == 0
    return {"ok": ok, "people": people, "extra": extra,
            "faces": [{k: round(v, 1) if k != "conf" else round(v, 2) for k, v in f.items()} for f in faces]}


def check_image(img, kps: dict) -> dict:
    """detect_faces + check for a PIL image."""
    return check(kps, detect_faces(img), img.width, img.height)


def register(app):
    from fastapi import Body, HTTPException
    from PIL import Image

    @app.post("/studio/api/pose-check")
    def pose_check(image: str = Body(...), kps: dict = Body(...)):
        """Pose ✓/✗ of a generated image against its Maniquí 3D keypoints (see module docstring)."""
        try:
            data = base64.b64decode(image.split(",", 1)[-1])
            img = Image.open(io.BytesIO(data))
            img.load()
        except Exception:
            raise HTTPException(status_code=422, detail="bad image")
        if not kps.get("people") or not kps.get("canvas_width"):
            raise HTTPException(status_code=422, detail="bad kps")
        try:
            return check_image(img, kps)
        except FileNotFoundError as exc:
            raise HTTPException(status_code=503, detail=str(exc))
