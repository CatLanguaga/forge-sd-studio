"""Google Drive dentro del Studio: estado, explorador y subida automatica.

Todo pasa por rclone (mismo remoto que usa el cron de subida), asi que no hay
credenciales nuevas ni OAuth que configurar aca.

Rutas:
  GET  /studio/api/drive/status          -> config, si rclone responde, auto on/off, pendientes
  GET  /studio/api/drive/files?path=     -> listado de una carpeta (JSON)
  GET  /studio/api/drive/file?path=      -> bytes de una imagen (para miniaturas)
  POST /studio/api/drive/upload          -> corre el subidor y cuenta las nuevas
  POST /studio/api/drive/auto            -> {"enabled": true|false}

La subida automatica es un hilo que corre el subidor cada `interval` segundos
(el subidor ya es idempotente: lleva su propio state.json).
"""
from __future__ import annotations

import hashlib
import io
import json
import mimetypes
import os
import subprocess
import sys
import threading
import time

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, Response
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel

EXT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONFIG_PATH = os.path.join(EXT_DIR, "drive.json")
THUMB_DIR = os.path.join(EXT_DIR, ".thumbs")
_sem = threading.Semaphore(3)  # no lanzar 8 rclone a la vez

_state = {
    "running": False,
    "last_run": 0,
    "last_uploaded": 0,
    "last_error": "",
    "auto": False,
}
_lock = threading.Lock()

_WEBUI_ROOT = os.path.dirname(os.path.dirname(EXT_DIR))  # extensions/sd-studio -> raiz del WebUI

# Valores iniciales de drive.json (se crea en el primer arranque; lo que diga ese archivo manda).
# La subida necesita un script propio: "uploader" (idempotente, imprime "  OK  " por archivo) y
# "state" (JSON con los nombres ya subidos). Sin ellos la Nube solo explora el remoto de rclone.
_DEFAULTS = {
    "rclone": "rclone",  # en el PATH, o ruta completa al .exe
    "remote": "gdrive:",
    "base": "SD Generadas",
    "uploader": "",
    "state": "",
    "roots": [
        os.path.join(_WEBUI_ROOT, "outputs"),
        os.path.join(_WEBUI_ROOT, "output"),
    ],
    "auto": False,
    "interval": 180,
}


def _cfg() -> dict:
    cfg = dict(_DEFAULTS)
    if os.path.isfile(CONFIG_PATH):
        try:
            with open(CONFIG_PATH, "r", encoding="utf-8") as f:
                cfg.update(json.load(f) or {})
        except Exception:
            pass
    else:
        try:
            with open(CONFIG_PATH, "w", encoding="utf-8") as f:
                json.dump(cfg, f, indent=2, ensure_ascii=False)
        except Exception:
            pass
    return cfg


def _save_cfg(patch: dict) -> dict:
    cfg = _cfg()
    cfg.update(patch)
    with open(CONFIG_PATH, "w", encoding="utf-8") as f:
        json.dump(cfg, f, indent=2, ensure_ascii=False)
    return cfg


def _rclone(cfg: dict, args: list[str], timeout: int = 120):
    exe = cfg.get("rclone") or "rclone"
    try:
        r = subprocess.run([exe] + args, capture_output=True, timeout=timeout)
        return r.returncode, r.stdout, r.stderr
    except FileNotFoundError:
        return 127, b"", b"rclone no encontrado"
    except subprocess.TimeoutExpired:
        return 124, b"", b"timeout de rclone"


def _remote_path(cfg: dict, sub: str = "") -> str:
    base = f"{cfg['remote']}{cfg['base']}".rstrip("/")
    sub = (sub or "").strip().strip("/")
    return f"{base}/{sub}" if sub else base



def _thumb_file(sub: str) -> str:
    os.makedirs(THUMB_DIR, exist_ok=True)
    return os.path.join(THUMB_DIR, hashlib.sha1(sub.encode("utf-8")).hexdigest() + ".jpg")


def _make_thumb(cfg: dict, sub: str, dest: str) -> bool:
    """Descarga la imagen y deja un JPEG de 420px en cache. True si quedo lista."""
    tmp = dest + ".src"
    try:
        with _sem:
            code, _, _ = _rclone(cfg, ["copyto", _remote_path(cfg, sub), tmp, "--no-traverse"], timeout=300)
        if code != 0 or not os.path.isfile(tmp):
            return False
        from PIL import Image
        with Image.open(tmp) as im:
            im = im.convert("RGB")
            im.thumbnail((420, 420), Image.LANCZOS)
            im.save(dest, "JPEG", quality=82)
        return True
    except Exception:
        return False
    finally:
        try:
            if os.path.isfile(tmp):
                os.remove(tmp)
        except OSError:
            pass



# ---------------------------------------------------------------- cache y prewarm

_list_cache: dict = {}
_cache_lock = threading.Lock()
_TTL_LIST = 120      # segundos que vale un listado
_TTL_STATUS = 60


def _cache_get(key: str, ttl: int):
    with _cache_lock:
        hit = _list_cache.get(key)
    if not hit:
        return None
    ts, value = hit
    if time.time() - ts > ttl:
        return None
    return value


def _cache_put(key: str, value):
    with _cache_lock:
        _list_cache[key] = (time.time(), value)
        if len(_list_cache) > 64:
            oldest = sorted(_list_cache.items(), key=lambda kv: kv[1][0])[:16]
            for k, _ in oldest:
                _list_cache.pop(k, None)


def _cache_clear():
    with _cache_lock:
        _list_cache.clear()


def _prewarm_thumbs(cfg: dict, files: list) -> None:
    """Genera en segundo plano las miniaturas que faltan (de a una, con el semaforo)."""
    def worker():
        for f in files[:16]:
            try:
                dest = _thumb_file(f["path"])
                if os.path.isfile(dest) and os.path.getsize(dest) > 0:
                    continue
                _make_thumb(cfg, f["path"], dest)
            except Exception:
                continue
    threading.Thread(target=worker, daemon=True).start()

def _pending(cfg: dict) -> int:
    """Cuenta imagenes locales que no estan en el state.json del subidor."""
    try:
        with open(cfg["state"], "r", encoding="utf-8") as f:
            seen = json.load(f)
    except Exception:
        seen = {}
    n = 0
    for root in cfg.get("roots") or []:
        if not os.path.isdir(root):
            continue
        for dirpath, _, names in os.walk(root):
            for name in names:
                if name.lower().endswith((".png", ".jpg", ".jpeg", ".webp")) and name not in seen:
                    n += 1
    return n


def _run_uploader(cfg: dict) -> tuple[int, str]:
    """Corre el subidor una vez. Devuelve (subidas, salida)."""
    uploader = cfg.get("uploader") or ""
    if not os.path.isfile(uploader):
        return 0, "no encuentro el subidor: " + uploader
    try:
        r = subprocess.run([sys.executable, uploader], capture_output=True, text=True, timeout=1800)
    except subprocess.TimeoutExpired:
        return 0, "el subidor se colgo (>30 min)"
    out = (r.stdout or "") + (("\n" + r.stderr) if r.stderr else "")
    return sum(1 for line in (r.stdout or "").splitlines() if "  OK  " in line), out


def _upload_job(cfg: dict) -> None:
    with _lock:
        if _state["running"]:
            return
        _state["running"] = True
    try:
        n, out = _run_uploader(cfg)
        if n:
            _cache_clear()
        with _lock:
            _state.update(running=False, last_run=int(time.time()), last_uploaded=n,
                          last_error="" if n or "FALLO" not in out else out[-300:])
    except Exception as exc:  # noqa: BLE001
        with _lock:
            _state.update(running=False, last_run=int(time.time()), last_error=str(exc)[:300])


def _watcher(cfg: dict) -> None:
    """Hilo de subida automatica: corre el subidor cada `interval` segundos."""
    interval = max(30, int(cfg.get("interval") or 180))
    while True:
        time.sleep(interval)
        try:
            current = _cfg()
            if not current.get("auto"):
                continue
            with _lock:
                busy = _state["running"]
            if busy:
                continue
            _upload_job(current)
        except Exception:
            continue


class AutoBody(BaseModel):
    enabled: bool


class UploadBody(BaseModel):
    dry_run: bool = False


class DeleteBody(BaseModel):
    path: str
    cloud: bool = True
    local: bool = True


class NsfwFlagBody(BaseModel):
    path: str
    on: bool = True


class NsfwBulkBody(BaseModel):
    paths: list[str] = []
    on: bool = True


class NsfwBlurBody(BaseModel):
    on: bool = True



# ---------------------------------------------------------------- NSFW (marca + blur)

NSFW_FILE = os.path.join(EXT_DIR, "nsfw.json")
_nsfw_lock = threading.Lock()


def _nsfw_load() -> dict:
    try:
        with open(NSFW_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
        if isinstance(data, dict):
            data.setdefault("items", {})
            data.setdefault("blur", True)
            return data
    except Exception:
        pass
    return {"blur": True, "items": {}}


def _nsfw_save(data: dict) -> None:
    tmp = NSFW_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    os.replace(tmp, NSFW_FILE)


def _prefetch_lists(cfg: dict) -> None:
    """Pre-carga los listados de las carpetas de primer nivel para que abrirlas sea instantaneo."""
    time.sleep(8)
    try:
        code, out, _ = _rclone(cfg, ["lsjson", _remote_path(cfg), "--dirs-only"], timeout=120)
        if code != 0:
            return
        names = [d.get("Name") for d in json.loads(out.decode("utf-8", "ignore")) if d.get("IsDir")]
    except Exception:
        return
    for name in names:
        try:
            if _cache_get("ls:" + name, _TTL_LIST) is not None:
                continue
            c2, o2, _ = _rclone(cfg, ["lsjson", _remote_path(cfg, name), "--no-mimetype"], timeout=120)
            if c2 != 0:
                continue
            entries = json.loads(o2.decode("utf-8", "ignore"))
            files = [{"name": e.get("Name"), "dir": False, "size": e.get("Size"),
                      "mod": (e.get("ModTime") or "")[:19].replace("T", " "),
                      "path": (name + "/" + e.get("Name")).strip("/")}
                     for e in entries if not e.get("IsDir")]
            files.sort(key=lambda x: x.get("mod") or "", reverse=True)
            _cache_put("ls:" + name, {"path": name, "dirs": [], "files": files, "total": len(files)})
        except Exception:
            continue

def register(app: FastAPI) -> None:
    cfg0 = _cfg()
    _state["auto"] = bool(cfg0.get("auto"))

    @app.get("/studio/api/drive/status")
    async def drive_status():
        cfg = _cfg()
        code, out, err = _rclone(cfg, ["listremotes"], timeout=20)
        remotes = [x.strip() for x in (out or b"").decode("utf-8", "ignore").splitlines() if x.strip()]
        remote_ok = cfg["remote"] in remotes
        folders = _cache_get("folders", _TTL_STATUS) or []
        if remote_ok and not folders:
            c2, o2, _ = _rclone(cfg, ["lsjson", _remote_path(cfg), "--dirs-only"], timeout=60)
            if c2 == 0:
                try:
                    folders = [d["Name"] for d in json.loads(o2.decode("utf-8", "ignore"))]
                    _cache_put("folders", folders)
                except Exception:
                    folders = []
        with _lock:
            st = dict(_state)
        return {
            "configured": bool(cfg.get("rclone")),
            "rclone_ok": code == 0,
            "remote": cfg["remote"],
            "remote_ok": remote_ok,
            "base": cfg["base"],
            "folders": sorted(folders),
            "auto": bool(cfg.get("auto")),
            "interval": cfg.get("interval"),
            "pending": _pending(cfg),
            "running": st["running"],
            "last_run": st["last_run"],
            "last_uploaded": st["last_uploaded"],
            "last_error": st["last_error"],
            "error": "" if remote_ok else (err or b"").decode("utf-8", "ignore")[:200],
        }

    @app.get("/studio/api/drive/files")
    async def drive_files(path: str = ""):
        cfg = _cfg()
        cached = _cache_get("ls:" + path, _TTL_LIST)
        if cached is not None:
            return cached
        code, out, err = _rclone(cfg, ["lsjson", _remote_path(cfg, path), "--no-mimetype"], timeout=120)
        if code != 0:
            raise HTTPException(500, (err or b"").decode("utf-8", "ignore")[:300] or "rclone fallo")
        try:
            entries = json.loads(out.decode("utf-8", "ignore"))
        except Exception:
            entries = []
        items = []
        for e in entries:
            name = e.get("Name") or ""
            if e.get("IsDir"):
                items.append({"name": name, "dir": True, "path": (path + "/" + name).strip("/")})
            elif name.lower().endswith((".png", ".jpg", ".jpeg", ".webp", ".mp4", ".webm")):
                items.append({
                    "name": name,
                    "dir": False,
                    "size": e.get("Size"),
                    "mod": (e.get("ModTime") or "")[:19].replace("T", " "),
                    "path": (path + "/" + name).strip("/"),
                })
        items.sort(key=lambda x: (not x["dir"], -(x.get("size") or 0)))
        dirs = [x for x in items if x["dir"]]
        files = [x for x in items if not x["dir"]]
        files.sort(key=lambda x: x.get("mod") or "", reverse=True)
        payload = {"path": path, "dirs": dirs, "files": files, "total": len(files)}
        _cache_put("ls:" + path, payload)
        _prewarm_thumbs(cfg, files)
        return payload

    @app.get("/studio/api/drive/thumb")
    async def drive_thumb(path: str):
        """Miniatura cacheada en disco (420px). Primera vez descarga; despues es instantanea."""
        cfg = _cfg()
        if not path or ".." in path:
            raise HTTPException(400, "path invalido")
        dest = _thumb_file(path)
        if not (os.path.isfile(dest) and os.path.getsize(dest) > 0):
            ok = await run_in_threadpool(_make_thumb, cfg, path, dest)
            if not ok:
                raise HTTPException(404, "no pude generar la miniatura")
        return FileResponse(dest, media_type="image/jpeg", headers={"Cache-Control": "max-age=86400"})

    @app.get("/studio/api/drive/file")
    async def drive_file(path: str):
        cfg = _cfg()
        if not path or ".." in path:
            raise HTTPException(400, "path invalido")
        with _sem:
            code, out, err = _rclone(cfg, ["cat", _remote_path(cfg, path)], timeout=180)
        if code != 0:
            raise HTTPException(404, (err or b"").decode("utf-8", "ignore")[:200] or "no encontrado")
        ctype = mimetypes.guess_type(path)[0] or "application/octet-stream"
        return Response(content=out, media_type=ctype, headers={"Cache-Control": "max-age=3600"})

    @app.get("/studio/api/nsfw")
    async def nsfw_state():
        with _nsfw_lock:
            return _nsfw_load()

    @app.post("/studio/api/nsfw/flag")
    async def nsfw_flag(body: NsfwFlagBody):
        with _nsfw_lock:
            data = _nsfw_load()
            if body.on:
                data["items"][body.path] = True
            else:
                data["items"].pop(body.path, None)
            _nsfw_save(data)
            return {"ok": True, "blur": data.get("blur", True), "items": data["items"]}

    @app.post("/studio/api/nsfw/bulk")
    async def nsfw_bulk(body: NsfwBulkBody):
        with _nsfw_lock:
            data = _nsfw_load()
            for p in body.paths:
                if body.on:
                    data["items"][p] = True
                else:
                    data["items"].pop(p, None)
            _nsfw_save(data)
            return {"ok": True, "items": data["items"]}

    @app.post("/studio/api/nsfw/blur")
    async def nsfw_blur(body: NsfwBlurBody):
        with _nsfw_lock:
            data = _nsfw_load()
            data["blur"] = bool(body.on)
            _nsfw_save(data)
            return {"ok": True, "blur": data["blur"]}

    @app.post("/studio/api/drive/upload")
    async def drive_upload():
        cfg = _cfg()
        with _lock:
            if _state["running"]:
                return {"ok": False, "busy": True, "uploaded": 0}
        threading.Thread(target=_upload_job, args=(cfg,), daemon=True).start()
        return {"ok": True, "started": True}


    @app.post("/studio/api/drive/delete")
    async def drive_delete(body: DeleteBody):
        """Borra la imagen en Drive y, si se pide, tambien el archivo local."""
        cfg = _cfg()
        if not body.path or ".." in body.path:
            raise HTTPException(400, "path invalido")
        out = {"ok": True, "cloud": None, "local": []}
        name = os.path.basename(body.path)

        if body.cloud:
            code, _, err = _rclone(cfg, ["deletefile", _remote_path(cfg, body.path)], timeout=120)
            if code != 0:
                raise HTTPException(500, "Drive: " + (err or b"").decode("utf-8", "ignore")[:200])
            out["cloud"] = True

        if body.local:
            for root in cfg.get("roots") or []:
                if not os.path.isdir(root):
                    continue
                for dirpath, _, names in os.walk(root):
                    if name in names:
                        full = os.path.join(dirpath, name)
                        try:
                            os.remove(full)
                            out["local"].append(full)
                        except OSError:
                            pass
            try:
                with open(cfg["state"], "r", encoding="utf-8") as f:
                    seen = json.load(f)
                if name in seen:
                    seen.pop(name, None)
                    with open(cfg["state"], "w", encoding="utf-8") as f:
                        json.dump(seen, f, ensure_ascii=False, indent=1)
            except Exception:
                pass

        try:
            tf = _thumb_file(body.path)
            if os.path.isfile(tf):
                os.remove(tf)
        except OSError:
            pass

        _cache_clear()
        print(f"[sd-studio] borrada {body.path} (cloud={out['cloud']} local={len(out['local'])})", flush=True)
        return out

    @app.post("/studio/api/drive/auto")
    async def drive_auto(body: AutoBody):
        cfg = _save_cfg({"auto": bool(body.enabled)})
        with _lock:
            _state["auto"] = bool(body.enabled)
        return {"ok": True, "auto": bool(cfg.get("auto"))}

    threading.Thread(target=_watcher, args=(cfg0,), daemon=True).start()
    threading.Thread(target=_prefetch_lists, args=(cfg0,), daemon=True).start()
    print(f"[sd-studio] drive: auto={cfg0.get('auto')} intervalo={cfg0.get('interval')}s", flush=True)
