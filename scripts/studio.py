"""
sd-studio: clean single-page UI for reForge, served at /studio.

Registers on app start:
  /studio                               -> static SPA (index.html, studio.css, studio.js)
  GET  /studio/api/previews             -> {"checkpoint": [...], "lora": [...]} names that HAVE a cover
  GET  /studio/api/preview/{kind}       -> cover image for a checkpoint or LoRA (?name=...)
  POST /studio/api/preview/{kind}       -> save a base64 image as that model's cover
  GET  /studio/api/presets              -> list saved configs
  POST /studio/api/presets              -> create/update a saved config (by id)
  DELETE /studio/api/presets/{id}       -> delete a saved config
  GET  /studio/api/lora-names           -> {lora name: display name} chosen in the UI
  POST /studio/api/lora-names           -> set/clear a LoRA's display name (file is NOT renamed)
  POST /studio/api/switch-checkpoint    -> reForge: save checkpoint to config and restart the server with it
                                           (hot-swapping SDXL models leaks RAM and segfaults; see relaunch.py)
                                           Forge Neo: switch in place (lazy load on next generation, no restart);
                                           optional `modules` = VAE/text-encoder files (Neo)
  GET  /studio/api/server-model         -> checkpoint + VAE/TE modules the server will use next
  GET  /studio/api/video-models         -> Wan 2.2 I2V files detected (high/low checkpoints, umt5, VAE, LoRA)
  GET  /studio/api/video/latest?after=  -> newest video Neo saved after `after` (epoch s); the API
                                           itself never returns the video path

Works on reForge and on Forge Neo (detected at runtime; see _neo_main_entry and studio.js loadVaes).

Generation itself goes through the official /sdapi/v1/* API (requires --api).
"""

import base64
import io
import json
import os
import subprocess
import sys
import threading
import time
import uuid
from urllib.parse import quote

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from modules import script_callbacks, sd_models, shared

EXT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATIC_DIR = os.path.join(EXT_DIR, "static")
PRESETS_FILE = os.path.join(EXT_DIR, "presets.json")
LORA_NAMES_FILE = os.path.join(EXT_DIR, "lora_names.json")  # display names only; files stay untouched
RELAUNCH_SCRIPT = os.path.join(EXT_DIR, "relaunch.py")
RELAUNCH_JOB = os.path.join(EXT_DIR, "relaunch_job.json")
SERVER_LOG = os.path.join(EXT_DIR, "server.log")  # output of servers started by a checkpoint switch
PREVIEW_EXTS = [".preview.png", ".preview.jpg", ".preview.jpeg", ".preview.webp", ".png", ".jpg", ".jpeg", ".webp"]

_presets_lock = threading.Lock()
_lora_names_lock = threading.Lock()


# ---------------------------------------------------------------- model paths

def _checkpoint_files():
    """Filenames of all known checkpoints, keyed by title and by model_name."""
    out = {}
    for info in sd_models.checkpoints_list.values():
        out[info.title] = info.filename
        out[info.model_name] = info.filename
    return out


def _lora_files():
    """Filenames of all known LoRAs, keyed by name and alias. Empty if Lora ext missing."""
    try:
        import networks  # provided by extensions-builtin/Lora
    except Exception:
        return {}
    out = {}
    for net in networks.available_networks.values():
        out[net.name] = net.filename
        if net.alias:
            out[net.alias] = net.filename
    return out


def _resolve_model(kind: str, name: str) -> str:
    """Map (kind, name) to a model file path. Only known models resolve, so arbitrary paths are impossible."""
    files = _checkpoint_files() if kind == "checkpoint" else _lora_files() if kind == "lora" else None
    if files is None:
        raise HTTPException(400, "kind must be 'checkpoint' or 'lora'")
    path = files.get(name)
    if not path:
        raise HTTPException(404, "model not found")
    return path


def _find_preview(model_path: str):
    base = os.path.splitext(model_path)[0]
    for ext in PREVIEW_EXTS:
        if os.path.isfile(base + ext):
            return base + ext
    return None


# ---------------------------------------------------------------- presets

def _load_presets():
    if not os.path.isfile(PRESETS_FILE):
        return []
    try:
        with open(PRESETS_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, list) else []
    except Exception:
        return []


def _save_presets(items):
    tmp = PRESETS_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(items, f, ensure_ascii=False, indent=2)
    os.replace(tmp, PRESETS_FILE)


# ---------------------------------------------------------------- checkpoint switch (restart)

def _neo_main_entry():
    """
    Return Forge Neo's `modules_forge.main_entry` module, or None on reForge/A1111.

    Neo loads models lazily: `checkpoint_change()` only records the new checkpoint and
    `forge_model_reload()` swaps it (unloading the old one first) at the next generation.
    reForge has no `modules_forge/main_entry.py`, so the import fails there and the
    restart path below is used instead.
    """
    try:
        from modules_forge import main_entry
    except Exception:
        return None
    if hasattr(main_entry, "checkpoint_change") and hasattr(main_entry, "refresh_model_loading_parameters"):
        return main_entry
    return None


def _restart_with_checkpoint(title: str, host: str, port: int):
    """
    Persist `title` as sd_model_checkpoint and restart reForge so it loads in a clean process.

    - Writes opts.data directly (not opts.set) so the onchange hook does NOT hot-load the model here.
    - Spawns relaunch.py detached; it waits for this process to die, then runs launch.py with the
      same arguments (minus --autolaunch, so no extra browser tab). Output goes to SERVER_LOG.
    - Exits this process shortly after, giving the HTTP response time to be sent.
    """
    shared.opts.data["sd_model_checkpoint"] = title
    # Forge Neo also remembers a checkpoint per UI preset and re-applies it when the classic UI
    # loads in a browser; keep it in sync so opening that UI does not revert the switch.
    preset = shared.opts.data.get("forge_preset")
    if preset:
        shared.opts.data[f"forge_checkpoint_{preset}"] = title
    shared.opts.save(shared.config_filename)

    root = os.path.dirname(os.path.dirname(EXT_DIR))  # extensions/sd-studio -> reForge root
    job = {
        "pid": os.getpid(), "host": host, "port": port, "cwd": root, "python": sys.executable,
        "argv": [a for a in sys.argv[1:] if a != "--autolaunch"], "log": SERVER_LOG,
    }
    with open(RELAUNCH_JOB, "w", encoding="utf-8") as f:
        json.dump(job, f, indent=2)

    flags = 0
    if os.name == "nt":
        flags = subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP | subprocess.CREATE_NO_WINDOW
    subprocess.Popen([sys.executable, RELAUNCH_SCRIPT, RELAUNCH_JOB], cwd=root, creationflags=flags,
                     stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True)

    print(f"[sd-studio] Restarting server to load checkpoint: {title} (log: {SERVER_LOG})", flush=True)
    threading.Timer(1.0, lambda: os._exit(0)).start()


# ---------------------------------------------------------------- LoRA display names

def _load_lora_names() -> dict:
    """Read {lora name: display name}. Missing or corrupt file -> {}."""
    try:
        with open(LORA_NAMES_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _save_lora_names(names: dict):
    """Atomic write (tmp + replace) so a crash never leaves a half-written file."""
    tmp = LORA_NAMES_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(names, f, ensure_ascii=False, indent=2)
    os.replace(tmp, LORA_NAMES_FILE)


class LoraNameBody(BaseModel):
    name: str          # LoRA name as used in <lora:name:w> (key; never changes)
    display: str = ""  # new visible name; empty -> back to the original


class SwitchBody(BaseModel):
    title: str  # checkpoint title as listed by /sdapi/v1/sd-models
    # Forge Neo only: VAE / text-encoder files (names or paths) to load with the checkpoint.
    # None = leave the current selection alone; [] = none (SDXL uses its own VAE / per-request override).
    modules: list[str] | None = None
    # True for video (Wan) switches: do not write the checkpoint/modules into the classic UI's
    # per-preset memory (forge_checkpoint_<preset>), so the image preset keeps its SDXL model.
    video: bool = False


class PreviewBody(BaseModel):
    name: str
    image: str  # base64, with or without data: prefix


class PresetBody(BaseModel):
    id: str | None = None
    name: str
    settings: dict
    thumb: str | None = None  # small base64 jpeg


# ---------------------------------------------------------------- video (Wan 2.2 I2V, Forge Neo only)

VIDEO_EXTS = (".mp4", ".mkv", ".webm")


def _neo_module_list(neo) -> dict:
    """
    Neo's VAE / text-encoder files as {filename: full path} (main_entry.module_list).
    The list is filled when the classic UI is built; refresh it if it is still empty.
    """
    if not getattr(neo, "module_list", None):
        try:
            neo.refresh_models()
        except Exception:
            pass
    return dict(getattr(neo, "module_list", {}) or {})


def _video_models() -> dict:
    """
    Auto-detect the files needed for Wan 2.2 image-to-video. Detection is by file name only:
      high / low : I2V checkpoints whose name has "i2v" and "high" / "low" (GGUF preferred)
      te         : UMT5-XXL text encoder (name contains "umt5")
      vae        : Wan 2.1 VAE (name contains "wan" and "vae"; the 2.2 VAE is for the 5B model, unsupported)
      lora       : lightx2v / Lightning I2V high-noise LoRA (for the high+low pair, not used now)
      lora_low   : its low-noise twin, used with the low-noise checkpoint (single-model mode)
    Returns {"ok": bool, "missing": [...], "high", "low", "te", "vae", "lora", "lora_low"}; values are
    checkpoint titles, module file names and LoRA names (None when not found).
    """
    neo = _neo_main_entry()

    def pick(cands):
        cands = sorted(cands, key=lambda s: (".gguf" not in s.lower(), s.lower()))
        return cands[0] if cands else None

    titles = [i.title for i in sd_models.checkpoints_list.values()]
    i2v = [t for t in titles if "i2v" in t.lower()]
    high = pick([t for t in i2v if "high" in t.lower()])
    low = pick([t for t in i2v if "low" in t.lower()])

    mods = list(_neo_module_list(neo).keys()) if neo else []
    te = pick([m for m in mods if "umt5" in m.lower()])
    vae = pick([m for m in mods if "wan" in m.lower() and "vae" in m.lower() and "2.2" not in m and "2_2" not in m])

    loras = list(_lora_files().keys())
    fast = [n for n in loras if "i2v" in n.lower() and any(k in n.lower() for k in ("lightx2v", "lightning"))]
    lora = pick([n for n in fast if "high_noise" in n.lower() or "high-noise" in n.lower()])
    lora_low = pick([n for n in fast if "low_noise" in n.lower() or "low-noise" in n.lower()])

    found = {"high": high, "low": low, "te": te, "vae": vae, "lora": lora, "lora_low": lora_low}
    # Single-model mode: only the LOW-noise checkpoint is used. The official high+low pair needs
    # ~26-30 GB of RAM in Neo (both GGUFs + umt5 resident during the Refiner swap) and crashed on
    # this machine; `high` is still reported in case that mode is enabled later.
    required = ["low", "te", "vae"]
    missing = [k for k in required if not found[k]]
    if neo is None:
        missing.insert(0, "forge-neo")
    return {"ok": not missing, "missing": missing, **found}


def _video_dir() -> str:
    """Folder Neo writes videos to (same rule as modules/images.py save_video)."""
    folder = getattr(shared.opts, "outdir_samples", "") or getattr(shared.opts, "outdir_videos", "") or "outputs/videos"
    return os.path.abspath(folder)


def _latest_video(after: float):
    """Newest video file in _video_dir() modified at or after `after` (epoch seconds), or None."""
    folder = _video_dir()
    if not os.path.isdir(folder):
        return None
    best, best_t = None, after
    with os.scandir(folder) as it:
        for e in it:
            if e.is_file() and e.name.lower().endswith(VIDEO_EXTS):
                t = e.stat().st_mtime
                if t >= best_t:
                    best, best_t = e.path, t
    return best


# ---------------------------------------------------------------- routes

def on_app_started(_demo, app: FastAPI):
    @app.get("/studio", include_in_schema=False)
    async def studio_root():
        return RedirectResponse("/studio/")

    @app.get("/studio/api/previews")
    async def list_previews():
        """
        Names (every key the UI may use: title/model_name for checkpoints, name/alias for LoRAs)
        whose model has a cover image. Lets the UI skip requests that would 404 and spam the console.
        """
        def with_cover(files: dict) -> list:
            cache = {}
            return sorted(n for n, path in files.items() if cache.setdefault(path, _find_preview(path) is not None))
        return {"checkpoint": with_cover(_checkpoint_files()), "lora": with_cover(_lora_files())}

    @app.get("/studio/api/preview/{kind}")
    async def get_preview(kind: str, name: str):
        preview = _find_preview(_resolve_model(kind, name))
        if not preview:
            raise HTTPException(404, "no preview")
        return FileResponse(preview, headers={"Cache-Control": "no-cache"})

    @app.post("/studio/api/preview/{kind}")
    async def set_preview(kind: str, body: PreviewBody):
        from PIL import Image

        model_path = _resolve_model(kind, body.name)
        raw = body.image.split(",", 1)[1] if body.image.startswith("data:") else body.image
        img = Image.open(io.BytesIO(base64.b64decode(raw))).convert("RGB")
        img.thumbnail((768, 768))
        base = os.path.splitext(model_path)[0]
        # drop older previews so the new one wins the lookup order
        for ext in PREVIEW_EXTS:
            if ext.startswith(".preview") and os.path.isfile(base + ext):
                os.remove(base + ext)
        img.save(base + ".preview.png")
        return {"ok": True}

    @app.get("/studio/api/presets")
    async def list_presets():
        with _presets_lock:
            return _load_presets()

    @app.post("/studio/api/presets")
    async def save_preset(body: PresetBody):
        with _presets_lock:
            items = _load_presets()
            entry = {
                "id": body.id or uuid.uuid4().hex,
                "name": body.name.strip() or "Sin nombre",
                "settings": body.settings,
                "thumb": body.thumb,
                "updated": int(time.time()),
            }
            items = [p for p in items if p.get("id") != entry["id"]]
            items.insert(0, entry)
            _save_presets(items)
            return entry

    @app.delete("/studio/api/presets/{preset_id}")
    async def delete_preset(preset_id: str):
        with _presets_lock:
            items = _load_presets()
            _save_presets([p for p in items if p.get("id") != preset_id])
            return {"ok": True}

    @app.get("/studio/api/lora-names")
    async def get_lora_names():
        with _lora_names_lock:
            return _load_lora_names()

    @app.post("/studio/api/lora-names")
    async def set_lora_name(body: LoraNameBody):
        """
        Give a LoRA a friendlier visible name. Only the UI label changes: the file, its
        preview and every <lora:name:w> in prompts/presets keep working as before.
        Returns the full updated mapping.
        """
        _resolve_model("lora", body.name)  # 404 if unknown, so junk keys can't accumulate
        display = body.display.strip()[:80]
        with _lora_names_lock:
            names = _load_lora_names()
            if display and display != body.name:
                names[body.name] = display
            else:
                names.pop(body.name, None)
            _save_lora_names(names)
            return names

    @app.post("/studio/api/switch-checkpoint")
    async def switch_checkpoint(body: SwitchBody, request: Request):
        """
        Change checkpoint by restarting the server (safe path) instead of hot-swapping.
        Returns {"restart": false} if `title` is already loaded, else {"restart": true}
        and the server goes down ~1 s later; the client polls until it is back.
        """
        info = sd_models.get_closet_checkpoint_match(body.title)
        if info is None:
            raise HTTPException(404, "checkpoint not found")
        neo = _neo_main_entry()
        if neo is not None:
            # Forge Neo: no restart. The swap (old model unloaded first) happens lazily on the next
            # generation, so that first generation also pays the load time.
            # preset is passed so the classic UI shows/keeps the same checkpoint; video switches skip it
            # so the image preset is not overwritten with Wan.
            preset = None if body.video else getattr(shared.opts, "forge_preset", None)
            changed = neo.checkpoint_change(info.title, preset=preset, save=True, refresh=False)
            if body.modules is not None:
                mods = _neo_module_list(neo)
                missing = [m for m in body.modules if os.path.basename(m) not in mods]
                if missing:
                    raise HTTPException(404, "module not found: " + ", ".join(missing))
                changed = neo.modules_change(body.modules, preset=preset, save=True, refresh=False) or changed
            if changed:
                neo.refresh_model_loading_parameters()
            return {"restart": False, "title": info.title, "changed": changed}
        if shared.opts.sd_model_checkpoint == info.title:
            return {"restart": False, "title": info.title}
        port =request.url.port or getattr(shared.cmd_opts, "port", None) or 7860
        _restart_with_checkpoint(info.title, "127.0.0.1", int(port))
        return {"restart": True, "title": info.title}

    @app.get("/studio/api/server-model")
    async def server_model():
        """Checkpoint and VAE/TE modules the server will use for the next generation."""
        mods = [os.path.basename(m) for m in (getattr(shared.opts, "forge_additional_modules", None) or [])]
        return {"title": shared.opts.sd_model_checkpoint, "modules": mods, "neo": _neo_main_entry() is not None}

    @app.get("/studio/api/video-models")
    async def video_models():
        """Files detected for Wan 2.2 image-to-video (see _video_models)."""
        return _video_models()

    @app.get("/studio/api/video/latest")
    async def latest_video(after: float):
        """
        The video Neo saved for the last generation. /sdapi/v1/img2img does not return the file path
        (only every frame as PNG), so the client asks for the newest video written after the job
        started (`after`, epoch seconds; a 2 s margin covers clock rounding).
        """
        path = _latest_video(after - 2)
        if not path:
            raise HTTPException(404, "no video written after the job started")
        media = "video/webm" if path.lower().endswith(".webm") else "video/x-matroska" if path.lower().endswith(".mkv") else "video/mp4"
        return FileResponse(path, media_type=media, headers={"Cache-Control": "no-store", "X-Video-Name": quote(os.path.basename(path))})

    # static last, so the /studio/api/* routes above take priority
    app.mount("/studio", StaticFiles(directory=STATIC_DIR, html=True), name="sd-studio")


script_callbacks.on_app_started(on_app_started)
