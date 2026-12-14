"""SD Studio: pose bank and saved 3D scenes ("Referencia" -> Banco / Escena 3D).

Two private stores, both outside version control (this extension is a public repo):

- Pose bank: folder of ready-made control maps for the Anima LLLite `anima_3dpose_outline_7000`
  (shaded 3D mannequins, one colour per person, complementary outline, black background). Layout:
  ``<bank>/index.jsonl`` (one JSON per pose: id, dir, persons, rating, size, acts) and
  ``<bank>/<dir>/<id>_cond.png``. Built from toyxyz/boorupose_outline_10k (see docs/ANIMA_SKILLS.md §21).
- 3D scenes: JSON files written by the "Escena 3D" editor (static/pose3d.js): bone rotations, root
  transforms, body sliders and camera, so a pose can be reopened and photographed from other angles.
- "Mis poses": single-character poses saved from the editor, all in ``<scenes>/.user_poses.json``
  ({name: {bones, hands, root}}); the leading dot keeps it out of the scenes list.

Folders come from ``poses.json`` next to this extension (git-ignored) or the environment:
``{"bank_dir": "D:/my/pose_bank", "scenes_dir": "..."}``,
``STUDIO_POSE_BANK`` / ``STUDIO_POSE_SCENES``. Without a bank folder the UI hides the "Banco" button;
scenes default to ``<extension>/poses3d`` (also git-ignored).
"""
import io
import json
import os
import re
import threading

from fastapi import HTTPException
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel

EXT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONFIG_FILE = os.path.join(EXT_DIR, "poses.json")
ID_RE = re.compile(r"^[A-Za-z0-9_\-]{1,80}$")  # bank ids (dbop_001072) and scene file names
_lock = threading.Lock()
_bank_cache = {"mtime": None, "items": []}


def _config() -> dict:
    """Reads poses.json (missing or broken file -> {}). Environment variables win over the file."""
    cfg = {}
    try:
        with open(CONFIG_FILE, encoding="utf-8") as f:
            cfg = json.load(f) or {}
    except (OSError, ValueError):
        pass
    if os.environ.get("STUDIO_POSE_BANK"):
        cfg["bank_dir"] = os.environ["STUDIO_POSE_BANK"]
    if os.environ.get("STUDIO_POSE_SCENES"):
        cfg["scenes_dir"] = os.environ["STUDIO_POSE_SCENES"]
    return cfg


def bank_dir() -> str:
    """Pose bank folder, or '' when not configured or missing its index.jsonl."""
    d = _config().get("bank_dir") or ""
    return d if d and os.path.isfile(os.path.join(d, "index.jsonl")) else ""


def scenes_dir() -> str:
    """Folder for saved 3D scenes (created on demand)."""
    d = _config().get("scenes_dir") or os.path.join(EXT_DIR, "poses3d")
    os.makedirs(d, exist_ok=True)
    return d


def _bank_items(root: str) -> list:
    """Parses index.jsonl, cached until the file changes. Entries without a map on disk are skipped."""
    idx = os.path.join(root, "index.jsonl")
    mtime = os.path.getmtime(idx)
    if _bank_cache["mtime"] == (idx, mtime):
        return _bank_cache["items"]
    items = []
    with open(idx, encoding="utf-8") as f:
        for line in f:
            try:
                d = json.loads(line)
            except ValueError:
                continue
            if ID_RE.match(str(d.get("id", ""))) and os.path.isfile(_map_path(root, d)):
                items.append({k: d.get(k) for k in ("id", "dir", "persons", "rating", "size", "acts", "counts")})
    _bank_cache.update(mtime=(idx, mtime), items=items)
    return items


def _map_path(root: str, item: dict) -> str:
    return os.path.join(root, item.get("dir") or "", f"{item['id']}_cond.png")


def _find(root: str, pid: str) -> dict:
    if not ID_RE.match(pid):
        raise HTTPException(400, "id inválido")
    for it in _bank_items(root):
        if it["id"] == pid:
            return it
    raise HTTPException(404, "pose no encontrada")


class SceneBody(BaseModel):
    name: str
    data: dict


def _scene_file(name: str) -> str:
    """Safe path for a scene name: spaces -> '_', anything outside ID_RE rejected."""
    slug = re.sub(r"\s+", "_", name.strip())
    if not ID_RE.match(slug):
        raise HTTPException(400, "nombre inválido: letras, números, espacios, _ o -")
    return os.path.join(scenes_dir(), slug + ".json")


def _user_poses_file() -> str:
    return os.path.join(scenes_dir(), ".user_poses.json")


def _user_poses() -> dict:
    """{name: pose} from .user_poses.json ({} when missing or unreadable)."""
    try:
        with open(_user_poses_file(), encoding="utf-8") as f:
            d = json.load(f)
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def _write_user_poses(d: dict) -> None:
    path = _user_poses_file()
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(d, f, ensure_ascii=False)
    os.replace(tmp, path)


def register(app):
    """Adds the /studio/api/pose-bank, /studio/api/poses3d and /studio/api/poses3d-user routes to the Forge app."""

    @app.get("/studio/api/pose-bank")
    async def pose_bank_list():
        """{available, items}: items as in index.jsonl (id, dir 'duo'|'solo', persons, rating, size, acts)."""
        root = bank_dir()
        if not root:
            return {"available": False, "items": []}
        return {"available": True, "items": _bank_items(root)}

    @app.get("/studio/api/pose-bank/{pid}/map")
    async def pose_bank_map(pid: str):
        """Full-size control map (PNG) of one bank pose."""
        root = bank_dir()
        if not root:
            raise HTTPException(404, "banco no configurado")
        return FileResponse(_map_path(root, _find(root, pid)), media_type="image/png")

    @app.get("/studio/api/pose-bank/{pid}/thumb")
    async def pose_bank_thumb(pid: str):
        """256 px JPEG thumbnail, cached in <bank>/.thumbs (the grid shows ~350 of them)."""
        from PIL import Image

        root = bank_dir()
        if not root:
            raise HTTPException(404, "banco no configurado")
        src = _map_path(root, _find(root, pid))
        tdir = os.path.join(root, ".thumbs")
        dst = os.path.join(tdir, pid + ".jpg")
        if not os.path.isfile(dst) or os.path.getmtime(dst) < os.path.getmtime(src):
            os.makedirs(tdir, exist_ok=True)
            img = Image.open(src).convert("RGB")
            img.thumbnail((256, 256))
            buf = io.BytesIO()
            img.save(buf, "JPEG", quality=82)
            with open(dst, "wb") as f:
                f.write(buf.getvalue())
        return FileResponse(dst, media_type="image/jpeg", headers={"Cache-Control": "max-age=86400"})

    @app.get("/studio/api/poses3d")
    async def scenes_list():
        """Saved 3D scenes: [{name, mtime}], newest first."""
        d = scenes_dir()
        out = [{"name": f[:-5], "mtime": os.path.getmtime(os.path.join(d, f))}
               for f in os.listdir(d) if f.endswith(".json") and ID_RE.match(f[:-5])]
        return {"scenes": sorted(out, key=lambda s: -s["mtime"])}

    @app.get("/studio/api/poses3d/{name}")
    async def scene_get(name: str):
        path = _scene_file(name)
        if not os.path.isfile(path):
            raise HTTPException(404, "escena no encontrada")
        with open(path, encoding="utf-8") as f:
            return Response(f.read(), media_type="application/json")

    @app.post("/studio/api/poses3d")
    async def scene_save(body: SceneBody):
        """Writes the scene JSON (overwrites a scene with the same name)."""
        path = _scene_file(body.name)
        with _lock:
            tmp = path + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(body.data, f, ensure_ascii=False)
            os.replace(tmp, path)
        return {"ok": True, "name": os.path.basename(path)[:-5]}

    @app.get("/studio/api/poses3d-user")
    async def user_poses_list():
        """{poses: {name: {bones, hands, root}}}: the "Mis poses" library of the Escena 3D."""
        return {"poses": _user_poses()}

    @app.post("/studio/api/poses3d-user")
    async def user_pose_save(body: SceneBody):
        """Adds or overwrites one pose (name: 1-60 chars, trimmed)."""
        name = body.name.strip()[:60]
        if not name:
            raise HTTPException(400, "nombre vacío")
        with _lock:
            d = _user_poses()
            d[name] = body.data
            _write_user_poses(d)
        return {"ok": True, "name": name}

    @app.delete("/studio/api/poses3d-user/{name}")
    async def user_pose_delete(name: str):
        with _lock:
            d = _user_poses()
            if d.pop(name, None) is not None:
                _write_user_poses(d)
        return {"ok": True}

    @app.delete("/studio/api/poses3d/{name}")
    async def scene_delete(name: str):
        path = _scene_file(name)
        if os.path.isfile(path):
            os.remove(path)
        return {"ok": True}
