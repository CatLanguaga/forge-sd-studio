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
  GET  /studio/api/compat               -> {"checkpoints"|"loras": {name: {arch, family}}} for LoRA compatibility marks
  GET  /studio/api/video-models         -> Wan 2.2 I2V files detected (high/low checkpoints, umt5, VAE, LoRA)
  GET  /studio/api/video/latest?after=  -> newest video Neo saved after `after` (epoch s); the API
                                           itself never returns the video path
  GET  /studio/api/lora-tags            -> {"loras": {name: {trigger, trigger_source, tags, ...}}}
  GET  /studio/api/lora-info?name=      -> ficha de una LoRA (trigger, tags clasificados, base)
  POST /studio/api/lora-trigger         -> guarda/borra el trigger elegido por el usuario en lora_triggers.json
  GET  /studio/api/lora-categories      -> {lora name: categoria} (artista, estilo, cuerpo, slider, ...)
  POST /studio/api/lora-categories      -> fija/borra la categoria de una LoRA (solo UI; el archivo no cambia)
  GET  /studio/api/lora-favorites       -> [lora name, ...] LoRAs marcadas como favoritas
  POST /studio/api/lora-favorites       -> marca/desmarca una LoRA como favorita (solo UI)

Works on reForge and on Forge Neo (detected at runtime; see _neo_main_entry and studio.js loadVaes).

Generation itself goes through the official /sdapi/v1/* API (requires --api).
"""

import base64
import inspect
import io
import json
import os
import re
import struct
import subprocess
import sys
import threading
import time
import uuid
from urllib.parse import quote

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from starlette.routing import Mount, Route
from pydantic import BaseModel

from modules import script_callbacks, sd_models, shared

EXT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATIC_DIR = os.path.join(EXT_DIR, "static")
PRESETS_FILE = os.path.join(EXT_DIR, "presets.json")
LORA_NAMES_FILE = os.path.join(EXT_DIR, "lora_names.json")  # display names only; files stay untouched
RELAUNCH_SCRIPT = os.path.join(EXT_DIR, "relaunch.py")
RELAUNCH_JOB = os.path.join(EXT_DIR, "relaunch_job.json")
SERVER_LOG = os.path.join(EXT_DIR, "server.log")  # output of servers started by a checkpoint switch
FORGE_ROOT = os.path.dirname(os.path.dirname(EXT_DIR))
CHARACTERS_CANDIDATES = [
    os.path.join(EXT_DIR, "characters.json"),
    os.path.join(FORGE_ROOT, "extras", "gen", "characters.json"),
]
# Fichas de personaje y wildcards: datos del usuario, viven en la raíz de Forge (fuera de la extensión,
# que es un repo público). Las fichas YAML las comparte la skill anima-poses; formato en characters/*.yaml.
CHARACTERS_DIR = os.path.join(FORGE_ROOT, "characters")
WILDCARDS_DIR = os.path.join(FORGE_ROOT, "wildcards")
PREVIEW_EXTS = [".preview.png", ".preview.jpg", ".preview.jpeg", ".preview.webp", ".png", ".jpg", ".jpeg", ".webp"]

LORA_TRIGGERS_FILE = os.path.join(EXT_DIR, "lora_triggers.json")  # triggers curados / elegidos por el usuario
LORA_CATEGORIES_FILE = os.path.join(EXT_DIR, "lora_categories.json")  # {lora name: categoria}; solo para agrupar en la UI
# Categorias predefinidas (mismas ids que LORA_CATS en static/studio.js). El usuario puede ademas crear
# las suyas desde la UI: cualquier texto no vacio de hasta LORA_CATEGORY_MAX caracteres es valido.
LORA_CATEGORIES = ("artista", "estilo", "cuerpo", "slider", "concepto", "personaje", "otro")
LORA_CATEGORY_MAX = 40
LORA_FAVORITES_FILE = os.path.join(EXT_DIR, "lora_favorites.json")  # [lora name, ...]; solo para la UI

_presets_lock = threading.Lock()
_lora_names_lock = threading.Lock()
_lora_triggers_lock = threading.Lock()
_lora_categories_lock = threading.Lock()
_lora_favorites_lock = threading.Lock()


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


# ---------------------------------------------------------------- LoRA categories

def _load_lora_categories() -> dict:
    """Lee {lora name: categoria} de lora_categories.json. Falta o corrupto -> {}."""
    try:
        with open(LORA_CATEGORIES_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _save_lora_categories(cats: dict):
    """Escritura atomica (tmp + replace); mismo patron que _save_lora_names. Claves ordenadas para diffs limpios."""
    tmp = LORA_CATEGORIES_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(dict(sorted(cats.items(), key=lambda kv: kv[0].lower())), f, ensure_ascii=False, indent=2)
    os.replace(tmp, LORA_CATEGORIES_FILE)


# ---------------------------------------------------------------- LoRA favorites

def _load_lora_favorites() -> list:
    """Lee la lista de LoRAs favoritas de lora_favorites.json. Falta o corrupto -> []."""
    try:
        with open(LORA_FAVORITES_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
        return [n for n in data if isinstance(n, str)] if isinstance(data, list) else []
    except Exception:
        return []


def _save_lora_favorites(favs) -> list:
    """Escritura atomica (tmp + replace), sin duplicados y ordenada sin distinguir mayusculas.

    @param favs: iterable de nombres de LoRA.
    @return: la lista tal como quedo guardada.
    """
    clean = sorted(set(favs), key=str.lower)
    tmp = LORA_FAVORITES_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(clean, f, ensure_ascii=False, indent=2)
    os.replace(tmp, LORA_FAVORITES_FILE)
    return clean


class LoraFavoriteBody(BaseModel):
    """Body de POST /studio/api/lora-favorites.

    - name:     nombre de la LoRA tal como va en <lora:name:w>.
    - favorite: True la marca como favorita, False la quita.
    """
    name: str
    favorite: bool = True


class LoraCategoryBody(BaseModel):
    """Body de POST /studio/api/lora-categories.

    - name:     nombre de la LoRA tal como va en <lora:name:w>.
    - category: id predefinido (LORA_CATEGORIES) o nombre de una categoria propia del usuario
                (hasta LORA_CATEGORY_MAX caracteres). "" borra la eleccion y la UI vuelve a la
                sugerencia por nombre.
    """
    name: str
    category: str = ""


class LoraTriggerBody(BaseModel):
    """Body de POST /studio/api/lora-trigger.

    - name:    nombre de la LoRA tal como va en <lora:name:w>.
    - trigger: palabra(s) que activan la LoRA. "" con clear=False = "esta LoRA no usa trigger"
               (sliders), y bloquea la deteccion automatica.
    - clear:   True borra el trigger guardado y vuelve a la deteccion automatica.
    """
    name: str
    trigger: str = ""
    clear: bool = False


def _save_lora_triggers(data: dict):
    """Escritura atomica (tmp + replace) de lora_triggers.json; mismo patron que _save_lora_names."""
    tmp = LORA_TRIGGERS_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    os.replace(tmp, LORA_TRIGGERS_FILE)


class NsfwClassifyBody(BaseModel):
    """Body de POST /studio/api/nsfw-classify.

    - items: una entrada por imagen: {"infotext": str, "prompt": str}.
    """

    items: list[dict] = []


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


_nsfw_bundled = None  # cache de lib/nsfw_router.py


def _nsfw_router():
    """
    Modulo que clasifica prompts (rating, is_nsfw, positive_from_infotext).

    Usa modules/nsfw_router.py si el servidor lo trae (fork con guardado en carpeta NSFW), para
    que galeria y guardado coincidan. Si no, la copia lib/nsfw_router.py de esta extension, que
    lee nsfw_terms.txt y sketchy_terms.txt de la raiz de la extension.
    """
    global _nsfw_bundled
    try:
        from modules import nsfw_router
        return nsfw_router
    except ImportError:
        pass
    if _nsfw_bundled is None:
        import importlib.util
        spec = importlib.util.spec_from_file_location("sdstudio_nsfw_router", os.path.join(EXT_DIR, "lib", "nsfw_router.py"))
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        _nsfw_bundled = module
    return _nsfw_bundled


def _video_dir() -> str:
    """Folder Neo writes videos to (same rule as modules/images.py save_video)."""
    folder = getattr(shared.opts, "outdir_samples", "") or getattr(shared.opts, "outdir_videos", "") or "outputs/videos"
    return os.path.abspath(folder)


def _latest_video(after: float):
    """Newest video file in _video_dir() modified at or after `after` (epoch seconds), or None."""
    regular = _video_dir()
    # modules/nsfw_router.py may redirect a video to <parent>/NSFW/<folder>
    parent, name = os.path.split(regular)
    best, best_t = None, after
    for folder in (regular, os.path.join(parent, "NSFW", name)):
        if not os.path.isdir(folder):
            continue
        with os.scandir(folder) as it:
            for e in it:
                if e.is_file() and e.name.lower().endswith(VIDEO_EXTS):
                    t = e.stat().st_mtime
                    if t >= best_t:
                        best, best_t = e.path, t
    return best


# ---------------------------------------------------------------- routes


# ---------------------------------------------------------------- personajes / palabras clave

def _proc_mb():
    """Memoria comprometida del proceso en MB (vms en Windows). -1 si no se puede."""
    try:
        import psutil
        return int(psutil.Process(os.getpid()).memory_info().vms / 1048576)
    except Exception:
        return -1


def _characters_path():
    for cand in CHARACTERS_CANDIDATES:
        if os.path.isfile(cand):
            return cand
    return None


def _characters_data():
    path = _characters_path()
    if not path:
        return {}, None
    try:
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
        return (data if isinstance(data, dict) else {}), path
    except Exception as exc:
        print(f"[sd-studio] characters.json ilegible: {exc}", flush=True)
        return {}, path


def _character_sheets():
    """Fichas YAML de CHARACTERS_DIR (una por personaje, nombre de archivo = slug).

    Cada ficha trae prosa para Anima (identidad, ropa, futa_txt, neg) y, opcional, `tags` para
    Illustrious/NoobAI (trigger, identidad, cuerpo, ropa, futa, neg) y `loras` [{name, weight, base}].
    Devuelve lista de (slug, dict). Una ficha ilegible se salta con aviso en consola.
    """
    if not os.path.isdir(CHARACTERS_DIR):
        return []
    try:
        import yaml
    except ImportError:
        print("[sd-studio] PyYAML no instalado: fichas de personaje desactivadas", flush=True)
        return []
    out = []
    for fn in sorted(os.listdir(CHARACTERS_DIR)):
        if not fn.endswith((".yaml", ".yml")):
            continue
        try:
            with open(os.path.join(CHARACTERS_DIR, fn), "r", encoding="utf-8") as f:
                data = yaml.safe_load(f) or {}
            if isinstance(data, dict):
                out.append((os.path.splitext(fn)[0], data))
        except Exception as exc:
            print(f"[sd-studio] ficha ilegible {fn}: {exc}", flush=True)
    return out


def _wildcard_list():
    """Nombres de los wildcards ("fondos/noche"), sin extensión ni sufijo .anima. Ordenados.

    Un nombre aparece una sola vez aunque tenga variante .anima.txt; `anima` dice si la tiene.
    """
    found = {}
    if not os.path.isdir(WILDCARDS_DIR):
        return []
    for dirpath, _dirs, files in os.walk(WILDCARDS_DIR):
        for fn in files:
            if not fn.endswith(".txt"):
                continue
            rel = os.path.relpath(os.path.join(dirpath, fn), WILDCARDS_DIR).replace("\\", "/")[:-4]
            is_anima = rel.endswith(".anima")
            name = rel[:-6] if is_anima else rel
            found.setdefault(name, {"name": name, "anima": False, "base": False})
            found[name]["anima" if is_anima else "base"] = True
    return [found[k] for k in sorted(found)]


def _wildcard_read(name, variant=""):
    """Opciones de wildcards/<name>[.<variant>].txt: una por línea, '#' comenta, vacías fuera.

    Devuelve lista o None si el archivo no existe. Lanza ValueError si el nombre sale de la carpeta.
    """
    base = os.path.realpath(WILDCARDS_DIR)
    path = os.path.realpath(os.path.join(WILDCARDS_DIR, name + (f".{variant}" if variant else "") + ".txt"))
    if not path.startswith(base + os.sep):
        raise ValueError("wildcard fuera de la carpeta")
    if not os.path.isfile(path):
        return None
    with open(path, "r", encoding="utf-8") as f:
        return [ln.strip() for ln in f if ln.strip() and not ln.lstrip().startswith("#")]


def _lora_index():
    """{basename sin extension: nombre real para <lora:...>}"""
    out = {}
    for name, path in _lora_files().items():
        out.setdefault(os.path.splitext(os.path.basename(path))[0], name)
    return out


def _networks():
    try:
        import networks
        return networks
    except Exception:
        return None


def _st_metadata(path):
    """__metadata__ del safetensors, leido del encabezado. {} si no se puede."""
    try:
        with open(path, "rb") as f:
            n = struct.unpack("<Q", f.read(8))[0]
            if n <= 0 or n > 50_000_000:
                return {}
            return json.loads(f.read(n).decode("utf-8")).get("__metadata__") or {}
    except Exception:
        return {}


# ---------------------------------------------------------------- LoRA <-> checkpoint compatibility

_header_cache = {}  # path -> (mtime, size, {"arch": str, "family": str})
_header_lock = threading.Lock()

# Civitai version ids that show up in ss_sd_model_name when a LoRA was trained on a downloaded base.
_CIVITAI_BASES = {"290640": "pony", "889818": "illustrious"}
_RE_ILLU = re.compile(r"illu|noob|ilxl|(?:^|[^a-z])il{1,2}(?:[^a-z]|$)|(?:^|[^a-z])wai(?:[^a-z]|$)")


def _st_tensors(path):
    """
    Full safetensors header of `path`, with tensor shapes.

    @param path: file path of a .safetensors model
    @return: (metadata dict, {tensor key: shape list}); ({}, {}) when unreadable or not safetensors
    """
    try:
        with open(path, "rb") as f:
            n = struct.unpack("<Q", f.read(8))[0]
            if n <= 0 or n > 50_000_000:
                return {}, {}
            head = json.loads(f.read(n).decode("utf-8"))
        md = head.pop("__metadata__", None) or {}
        return md, {k: (v.get("shape") or []) if isinstance(v, dict) else [] for k, v in head.items()}
    except Exception:
        return {}, {}


def _st_header(path):
    """
    Full safetensors header of `path`, key names only.

    @param path: file path of a .safetensors model
    @return: (metadata dict, list of tensor key names); ({}, []) when unreadable or not safetensors
    """
    md, tensors = _st_tensors(path)
    return md, list(tensors)


def _detect_arch(md: dict, keys: list, name: str) -> str:
    """
    Model architecture of a checkpoint or LoRA: 'sdxl', 'sd15', 'sd2', 'flux', 'anima', 'wan' or '' (unknown).

    Order of evidence: training metadata (ss_base_model_version, modelspec.architecture), then tensor
    key names (works for checkpoints, which usually carry no metadata), then the file name as last resort.
    """
    s = (str(md.get("modelspec.architecture", "")) + " " + str(md.get("ss_base_model_version", ""))).lower()
    if "anima" in s or "cosmos" in s:
        return "anima"
    if "flux" in s:
        return "flux"
    if "wan" in s:
        return "wan"
    if "xl" in s:  # sdxl_base_v1-0, sdxl_a1111_compat, stable-diffusion-xl-v1-base/lora
        return "sdxl"
    if "sd_v1" in s or "stable-diffusion-v1" in s:
        return "sd15"
    if "sd_v2" in s or "stable-diffusion-v2" in s:
        return "sd2"

    def has(*parts):
        return any(p in k for k in keys for p in parts)

    if keys:
        if has("double_blocks", "single_transformer_blocks", "single_blocks"):
            return "flux"
        # Anima (Cosmos-Predict2 DiT): checked before Wan, both have cross_attn blocks
        if has("adaln_modulation_cross_attn", "llm_adapter"):
            return "anima"
        if has("cross_attn") and has("ffn."):
            return "wan"
        if has("conditioner.embedders.1", "lora_te2_", "text_encoder_2", "lora_unet_input_blocks_", "label_emb"):
            return "sdxl"
        # Diffusers-named UNet keys (lora_unet_down_blocks_*) exist for both SD 1.5 and SDXL. SD 1.5/2 have a
        # single transformer block per attention (index 0 only); SDXL has 2-10, so any index >= 1 means SDXL.
        if has("transformer_blocks_1", "transformer_blocks.1"):
            return "sdxl"
        if has("cond_stage_model.transformer", "lora_unet_down_blocks_"):
            return "sd15"

    n = (name or "").lower()
    if "anima" in n:
        return "anima"
    if re.search(r"wan2|lightx2v", n):
        return "wan"
    if "flux" in n:
        return "flux"
    if re.search(r"pony|sdxl|xl|illu|noob", n):
        return "sdxl"
    return ""


def _detect_family(md: dict, name: str) -> str:
    """
    SDXL sub-family the model belongs to ('illustrious', 'pony') or '' when unknown.
    LoRAs from one family load on the other but lose fidelity, so the UI shows them as "partial".
    The base model name in the training metadata wins over the file name.
    """
    base = str(md.get("ss_sd_model_name", "")).lower()
    for cid, fam in _CIVITAI_BASES.items():
        if cid in base:
            return fam
    for text in (base, (name or "").lower()):
        if "pony" in text:
            return "pony"
        if _RE_ILLU.search(text):
            return "illustrious"
    return ""


def _model_profile(path: str, name: str) -> dict:
    """
    {"arch", "family"} of a model file, cached by (mtime, size) so re-scans only read new/changed files.
    """
    try:
        st = os.stat(path)
    except OSError:
        return {"arch": "", "family": ""}
    with _header_lock:
        hit = _header_cache.get(path)
        if hit and hit[0] == st.st_mtime and hit[1] == st.st_size:
            return hit[2]
    md, keys = _st_header(path) if path.lower().endswith(".safetensors") else ({}, [])
    arch = _detect_arch(md, keys, os.path.basename(path))
    prof = {"arch": arch, "family": _detect_family(md, os.path.basename(path)) if arch == "sdxl" else ""}
    # Anima 3.8B bundles (Semantic Connector v2) also run Qwen3.5 4B through the forge-anima-3.8B
    # extension; the UI offers "with / without Qwen3.5" for them (see ANIMA38_ARCHITECTURE).
    if arch == "anima" and (md or {}).get("architecture") == ANIMA38_ARCHITECTURE:
        prof["qwen35"] = True
    with _header_lock:
        _header_cache[path] = (st.st_mtime, st.st_size, prof)
    return prof


# ---------------------------------------------------------------- VAE / text encoder <-> checkpoint domain

# External components (Forge Neo "VAE / Text Encoder" modules) each image architecture cannot run without.
# Architectures not listed (sdxl, sd15, sd2) carry their own VAE and text encoders: modules are optional
# there (Studio only sends a VAE as a per-request override). Without these, Neo stops with e.g.
# "AssertionError: You do not have Qwen3 state dict!". The UI uses this to pick the modules to load and to
# warn about missing files before queueing. Add Flux etc. here when Studio supports them.
ARCH_NEEDS = {
    "anima": [
        {"kind": "te", "label": "text encoder Qwen3 0.6B (qwen_3_06b_base)", "dir": "models/text_encoder"},
        {"kind": "vae", "label": "VAE Qwen-Image o Wan 2.1 (qwen_image_vae)", "dir": "models/VAE"},
    ],
}

# safetensors metadata "architecture" of Anima 3.8B v2 bundles (lylogummy/Anima-3.8B v1.1+). Their
# extra text encoder (Qwen3.5 4B) is loaded by the forge-anima-3.8B extension, not as a Neo module:
# Studio only reports whether that file exists (module kind "te", arch ["anima-qwen35"]).
ANIMA38_ARCHITECTURE = "anima_3_8b_semantic_connector_v2_bundle"

_module_cache = {}  # path -> (mtime, size, {"kind", "arch"}); guarded by _header_lock


def _detect_module(shapes: dict, name: str, path: str) -> dict:
    """
    What a Neo module file is and which checkpoint architectures it works with.

    Evidence is the tensor layout (verified on this machine's files), then the file name:
      - 2D VAE, 4 latent channels (decoder.conv_in [512, 4, 3, 3])      -> sdxl / sd15 / sd2
      - 2D VAE, 16 latent channels (Flux "ae")                           -> flux
      - 3D VAE, 16 channels (decoder.conv1 [384, 16, 3, 3, 3]): Wan 2.1 and Qwen-Image share it -> wan / anima
        (the Wan 2.2 VAE has 48 channels and is not supported -> no architecture)
      - Qwen3 0.6B (model.embed_tokens [151936, 1024])                   -> anima
      - UMT5-XXL (shared [256384, 4096]) -> wan;  T5-XXL (shared [32128, 4096]) / CLIP-L -> flux

    @param shapes: {tensor key: shape} from _st_tensors ({} for non-safetensors, e.g. GGUF)
    @param name: file name, used when the layout says nothing
    @param path: full path; a file under a "VAE" folder defaults to kind "vae", otherwise "te"
    @return: {"kind": "vae"|"te", "arch": [architectures]}; arch [] = unknown or unsupported
    """

    def find(suffix):
        for k, s in shapes.items():
            if k.endswith(suffix):
                return s
        return None

    n = (name or "").lower()
    kind = "vae" if re.search(r"[\\/]vae[\\/]", path or "", re.I) else "te"

    dec2d = find("decoder.conv_in.weight")
    if dec2d and len(dec2d) == 4:
        return {"kind": "vae", "arch": {4: ["sdxl", "sd15", "sd2"], 16: ["flux"]}.get(dec2d[1], [])}
    dec3d = find("decoder.conv1.weight")
    if dec3d and len(dec3d) == 5:
        return {"kind": "vae", "arch": ["wan", "anima"] if dec3d[1] == 16 else []}
    emb = find("embed_tokens.weight")
    if emb and len(emb) == 2:
        # Qwen3 0.6B (hidden 1024) = Anima's own TE; Qwen3.5 4B (vocab 248320, hidden 2560) = the
        # Anima 3.8B extension's encoder (never loaded as a Neo module, see ANIMA38_ARCHITECTURE)
        if emb[1] == 1024:
            return {"kind": "te", "arch": ["anima"]}
        if emb == [248320, 2560]:
            return {"kind": "te", "arch": ["anima-qwen35"]}
        return {"kind": "te", "arch": []}
    shared = find("shared.weight")
    if shared and len(shared) == 2:
        return {"kind": "te", "arch": {256384: ["wan"], 32128: ["flux"]}.get(shared[0], [])}
    if find("text_model.encoder.layers.0.self_attn.q_proj.weight"):
        return {"kind": "te", "arch": ["flux"]}

    # name fallback (GGUF text encoders, unusual key layouts)
    if kind == "vae" or "vae" in n:
        if "2.2" in n or "2_2" in n:
            return {"kind": "vae", "arch": []}
        if "wan" in n or "qwen" in n:
            return {"kind": "vae", "arch": ["wan", "anima"]}
        if re.search(r"sdxl|xl", n):
            return {"kind": "vae", "arch": ["sdxl", "sd15", "sd2"]}
        if "flux" in n or n.startswith("ae."):
            return {"kind": "vae", "arch": ["flux"]}
        return {"kind": "vae", "arch": []}
    if re.search(r"qwen35_4b|qwen3\.5-4b|qwen3_5_4b", n):  # same names the extension looks for
        return {"kind": "te", "arch": ["anima-qwen35"]}
    if re.search(r"qwen_?3_?0\.?6b|qwen3.?0\.?6", n):
        return {"kind": "te", "arch": ["anima"]}
    if "umt5" in n:
        return {"kind": "te", "arch": ["wan"]}
    if "t5xxl" in n or "clip_l" in n:
        return {"kind": "te", "arch": ["flux"]}
    return {"kind": kind, "arch": []}


def _module_profile(path: str, name: str) -> dict:
    """_detect_module for a file, cached by (mtime, size) like _model_profile."""
    try:
        st = os.stat(path)
    except OSError:
        return {"kind": "vae" if re.search(r"[\\/]vae[\\/]", path or "", re.I) else "te", "arch": []}
    with _header_lock:
        hit = _module_cache.get(path)
        if hit and hit[0] == st.st_mtime and hit[1] == st.st_size:
            return hit[2]
    _md, shapes = _st_tensors(path) if path.lower().endswith(".safetensors") else ({}, {})
    prof = _detect_module(shapes, name, path)
    with _header_lock:
        _module_cache[path] = (st.st_mtime, st.st_size, prof)
    return prof


def _curated():
    """Lee lora_triggers.json: {stem: {"trigger", "tags", "source"}}. Falta o corrupto -> {}."""
    path = LORA_TRIGGERS_FILE
    if not os.path.isfile(path):
        return {}
    try:
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _curated_for(stem: str):
    cur = _curated()
    return cur.get(stem) or cur.get(stem.lower())


def _tag_counts(raw):
    """ss_tag_frequency -> [{'tag','count'}] ordenado."""
    if not raw:
        return []
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except Exception:
            return []
    counts = {}
    if isinstance(raw, dict):
        for group in raw.values():
            if not isinstance(group, dict):
                continue
            for tag, n in group.items():
                t = str(tag).strip()
                if not t:
                    continue
                try:
                    counts[t] = counts.get(t, 0) + int(n)
                except Exception:
                    counts[t] = counts.get(t, 0) + 1
    return [{"tag": t, "count": c} for t, c in sorted(counts.items(), key=lambda kv: -kv[1])]


# Tags de apariencia/encuadre que describen al dataset y no a lo que aporta la LoRA.
_GENERIC_TAG_RE = re.compile(
    r"(?:^|\s)(?:hair|eyes|bangs|breasts|background|ahoge|sidelocks|ponytail|twintails|braid|"
    r"collarbone|navel|lips|eyelashes|teeth|signature|watermark|artist name|username|"
    r"(?:solo|solo focus|1girl|1boy|2girls|multiple girls|looking at viewer))(?:$|\s)",
    re.I,
)


def _classify_tags(tags, num_images=0):
    """Ordena tags de ss_tag_frequency por utilidad y les pone `kind`.

    - base:     presentes en >=95% de las imagenes (lo que el dataset siempre tuvo).
    - clave:    el resto, salvo apariencia generica: lo que diferencia a la LoRA.
    - generico: pelo/ojos/pechos/fondo, etc. Ruido del dataset.
    Orden de salida: clave (max 40), base (max 20), generico (max 20), cada grupo por frecuencia.
    `num_images` es ss_num_train_images; si falta, se usa el conteo maximo.
    """
    if not tags:
        return tags
    top = max(t["count"] for t in tags)
    n = top
    try:
        ni = int(num_images or 0)
        if top <= ni <= top * 1.05:  # solo si cuadra (con repeats ss_num_train_images se infla)
            n = ni
    except Exception:
        pass
    cut = n * 0.95 if n >= 5 else float("inf")
    groups = {"clave": [], "base": [], "generico": []}
    for t in tags:
        if _GENERIC_TAG_RE.search(t["tag"]) and t["count"] < n:
            kind = "generico"
        elif t["count"] >= cut:
            kind = "base"
        elif _GENERIC_TAG_RE.search(t["tag"]):
            kind = "generico"
        else:
            kind = "clave"
        groups[kind].append({**t, "kind": kind})
    # recorte por grupo: que muchas claves no dejen fuera la base
    return groups["clave"][:40] + groups["base"][:20] + groups["generico"][:20]


# Tags booru muy frecuentes: aunque esten en ~todas las imagenes del dataset no son el trigger.
_COMMON_TAGS = {
    "1girl", "1boy", "2girls", "solo", "solo focus", "monochrome", "greyscale", "breasts",
    "large breasts", "huge breasts", "medium breasts", "small breasts", "nude", "blush", "smile",
    "simple background", "white background", "hetero", "ass", "thighs", "thick thighs",
    "looking at viewer", "open mouth", "long hair", "short hair", "female", "male", "highres",
    "absurdres", "comic", "english text", "uncensored", "censored", "nipples", "pussy", "penis",
}


def _auto_trigger(tags, num_images=0):
    """Adivina el trigger de una LoRA a partir de ss_tag_frequency.

    Los entrenadores ponen el trigger en todas (o casi todas) las imagenes, asi que se toma el
    tag mas frecuente que este en >=90% de ellas y no sea un tag booru comun ni de apariencia.

    @param tags: lista [{'tag','count'}] (salida de _tag_counts, en cualquier orden).
    @param num_images: ss_num_train_images; se usa solo si cuadra con el conteo maximo
                       (con repeats viene inflado), igual que en _classify_tags.
    @return: el trigger, o "" si ningun tag califica (p.ej. LoRAs de estilo sin trigger).
    """
    if not tags:
        return ""
    top = max(t["count"] for t in tags)
    n = top
    try:
        ni = int(num_images or 0)
        if top <= ni <= top * 1.05:
            n = ni
    except Exception:
        pass
    if n < 5:  # dataset diminuto o conteos falsos: no hay base estadistica
        return ""
    for t in sorted(tags, key=lambda x: -x["count"]):
        if t["count"] < n * 0.9:
            break
        tag = t["tag"].strip()
        if tag.lower() in _COMMON_TAGS or _GENERIC_TAG_RE.search(tag):
            continue
        return tag
    return ""


def _title_tag(raw: str):
    """`c_yunli (honkai star rail)_nbe11_xl` -> `yunli (honkai star rail)`."""
    t = str(raw or "").strip()
    if not t or t.lower().startswith("training_"):
        return ""
    # titulos por defecto de los entrenadores (kohya/OneTrainer): no dicen nada del modelo
    if t.lower() in {"lora", "lycoris", "locon", "loha", "lokr", "model", "output", "last", "untitled", "my_lora", "network"}:
        return ""
    t = re.sub(r"^[a-z]{1,2}_", "", t)
    t = re.sub(r"_(?:nbe|xl|anima|il|v\d)[^ (]*$", "", t, flags=re.I)
    t = t.replace("_", " ")
    t = re.sub(r"\s+", " ", t).strip(" -_,")
    return t


def _filename_tag(stem: str):
    """`Robertlu1021_perlica_(arknights)_v2.0_epoch_10` -> `perlica (arknights)`."""
    s = re.sub(r"^[A-Za-z]+\d+_", "", stem)
    s = re.sub(r"_v\d+(\.\d+)?(_epoch_\d+)?$", "", s, flags=re.I)
    s = re.sub(r"_epoch_\d+$", "", s, flags=re.I)
    # sufijos de modelo base / version (`venus_body_ILXL_v2` -> `venus_body`); se repite por si vienen encadenados
    base_sfx = r"[_-](?:ilxl|il|xl|sdxl|sd15|sd1\.5|pony|pdxl|noob(?:ai)?|illustrious|nbe?\d*|v\d+(?:\.\d+)*|-?\d{6})$"
    for _ in range(3):
        s = re.sub(base_sfx, "", s, flags=re.I)
    # tokens de version/base/dim en cualquier posicion (`ppw_v8_Illuv2stable_128` -> `ppw`)
    noise = re.compile(r"^(?:v\d+(?:\.\d+)*\w*|\d+|illu\w*|ilxl|il|xl|sdxl|pony|pdxl|noob\w*|nbe?\d*)$", re.I)
    s = " ".join(w for w in s.split("_") if w and not noise.match(w))
    s = s.strip(" -_,")
    s = re.sub(r"\s+", " ", s)
    if "(" in s or len(s.split()) >= 2:
        return s
    return ""


def _resolve_net(name: str):
    nets = _networks()
    if nets is None:
        return None
    net = nets.available_networks.get(name)
    if net is None:
        for cand in nets.available_networks.values():
            if cand.alias == name or os.path.splitext(os.path.basename(cand.filename))[0] == name:
                net = cand
                break
    return net


def _lora_payload(net):
    """Ficha de una LoRA para la UI: trigger, tags clasificados, base y enlaces.

    Prioridad del trigger (campo `trigger_source`):
      usuario   -> clave "trigger" en lora_triggers.json (aunque sea "": "sin trigger" a proposito)
      personaje -> characters.json
      metadata  -> _auto_trigger sobre ss_tag_frequency
      titulo / archivo -> adivinado de modelspec.title o del nombre del archivo (poco fiable:
                  la UI no lo auto-inserta en el prompt)
      none      -> sin trigger
    Los tags salen de la metadata; si no hay, del curado, titulo o nombre (`source`).
    """
    stem = os.path.splitext(os.path.basename(net.filename))[0]
    md_net = getattr(net, "metadata", None) or {}
    md_file = _st_metadata(net.filename)
    md = {**md_net, **md_file}  # el archivo manda sobre lo que cachea el backend

    raw_tags = [t for t in _tag_counts(md.get("ss_tag_frequency") or md.get("ss_tag_frequency_") or md.get("tag_frequency")) if t["tag"]]
    tags = _classify_tags(raw_tags, md.get("ss_num_train_images"))
    origen = "metadata" if tags else ""
    extra_links = []
    cur = _curated_for(stem) or {}

    chars, _ = _characters_data()
    trigger, trigger_src, cname = "", "", ""
    for key, c in chars.items():
        if not isinstance(c, dict):
            continue
        alias = os.path.splitext(os.path.basename(str(c.get("file", ""))))[0]
        if alias and (alias == stem or c.get("alias") == net.name):
            cname = str(c.get("name") or key)
            if c.get("trigger"):
                trigger, trigger_src = str(c["trigger"]), "personaje"
            break

    if "trigger" in cur:  # el usuario manda, incluso con "" (sliders sin trigger)
        trigger, trigger_src = str(cur.get("trigger") or "").strip(), "usuario"

    if not trigger_src and raw_tags:
        auto = _auto_trigger(raw_tags, md.get("ss_num_train_images"))
        if auto:
            trigger, trigger_src = auto, "metadata"

    if not tags and cur:
        tags = [{"tag": str(t), "count": 0} for t in (cur.get("tags") or []) if str(t).strip()]
        if tags:
            origen = "curado"
        if cur.get("source"):
            extra_links.append(str(cur["source"]))

    if not tags:
        tt = _title_tag(md.get("modelspec.title"))
        if tt:
            tags = [{"tag": tt, "count": 0}]
            origen = "titulo"
            if not trigger_src:
                trigger, trigger_src = tt, "titulo"

    if not tags:
        ft = _filename_tag(stem)
        if ft:
            tags = [{"tag": ft, "count": 0}]
            origen = "archivo"
            if not trigger_src:
                trigger, trigger_src = ft, "archivo"

    if trigger:
        # el trigger siempre primero, sin duplicarlo
        tags = [{"tag": trigger, "count": 0, "kind": "trigger"}] + [t for t in tags if t["tag"].lower() != trigger.lower()]

    base = md.get("ss_base_model_version") or md.get("modelspec.architecture") or ""
    desc = str(md.get("modelspec.description") or "")[:400]
    return {
        "name": net.name,
        "alias": getattr(net, "alias", "") or "",
        "label": getattr(net, "alias", "") or net.name,
        "file": net.filename,
        "base": base,
        "description": desc,
        "character": cname,
        "trigger": trigger,
        "trigger_source": trigger_src or "none",
        "tags": tags,
        "has_meta": bool(tags),
        "source": origen or "none",
        "links": extra_links,
        "civitai": "https://civitai.com/search/models?query=" + net.name.replace("_", "+"),
    }


def _lora_info_payload(name: str):
    net = _resolve_net(name)
    if net is None:
        raise HTTPException(404, "LoRA no encontrada")
    return _lora_payload(net)


class _ClassicProxy:
    """Sirve la UI clasica (Gradio) bajo /classic.

    Starlette deja el path completo y marca root_path: hay que sacar el prefijo aca y
    limpiar root_path para que Gradio resuelva /config, /queue/* y /assets/* en la raiz.
    """

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope.get("type") in ("http", "websocket"):
            scope = dict(scope)
            raw = scope.get("path") or ""
            prefix = scope.get("root_path") or "/classic"
            path = raw[len(prefix):] if prefix and raw.startswith(prefix) else raw
            scope["path"] = path or "/"
            scope["raw_path"] = scope["path"].encode()
            scope["root_path"] = ""
            scope["hermes_classic"] = True
        await self.app.router(scope, receive, send)


def on_app_started(_demo, app: FastAPI):
    _orig_root = None
    for _r in app.router.routes:
        if getattr(_r, "path", None) == "/" and "GET" in (getattr(_r, "methods", None) or ()):
            _orig_root = getattr(_r, "endpoint", None)
            break

    async def _hermes_root(request: Request):
        """En / manda al Studio. Si la request viene del proxy /classic, sirve la UI clasica."""
        if request.scope.get("hermes_classic") and _orig_root is not None:
            result = _orig_root(request)
            if inspect.isawaitable(result):
                result = await result
            return result
        return RedirectResponse("/studio/", status_code=307)

    app.router.routes.insert(0, Mount("/classic", app=_ClassicProxy(app)))
    app.router.routes.insert(0, Route("/", endpoint=_hermes_root))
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

    @app.get("/studio/api/lora-categories")
    async def get_lora_categories():
        with _lora_categories_lock:
            return _load_lora_categories()

    @app.post("/studio/api/lora-categories")
    async def set_lora_category(body: LoraCategoryBody):
        """
        Asigna una categoria a una LoRA para filtrar/agrupar la grilla de Studio.
        Solo cambia lora_categories.json; el archivo y los <lora:name:w> no se tocan.
        Acepta ids predefinidos (se normalizan a minusculas) o categorias propias (se guardan tal
        cual las escribio el usuario, espacios colapsados). Devuelve el mapa completo actualizado.
        400 si el nombre es demasiado largo, 404 si la LoRA no existe.
        """
        _resolve_model("lora", body.name)  # 404 si no existe, para no acumular claves basura
        cat = " ".join(body.category.split())
        if cat.lower() in LORA_CATEGORIES:
            cat = cat.lower()
        if len(cat) > LORA_CATEGORY_MAX:
            raise HTTPException(400, f"nombre de categoria demasiado largo (max {LORA_CATEGORY_MAX})")
        with _lora_categories_lock:
            cats = _load_lora_categories()
            if cat:
                cats[body.name] = cat
            else:
                cats.pop(body.name, None)
            _save_lora_categories(cats)
            return cats

    @app.get("/studio/api/lora-favorites")
    async def get_lora_favorites():
        with _lora_favorites_lock:
            return _load_lora_favorites()

    @app.post("/studio/api/lora-favorites")
    async def set_lora_favorite(body: LoraFavoriteBody):
        """
        Marca o desmarca una LoRA como favorita (para filtrarla / verla primero en Studio).
        Solo cambia lora_favorites.json. Devuelve la lista completa actualizada.
        404 si la LoRA no existe (al marcar); desmarcar una inexistente se permite para limpiar basura.
        """
        if body.favorite:
            _resolve_model("lora", body.name)  # 404 si no existe
        with _lora_favorites_lock:
            favs = set(_load_lora_favorites())
            if body.favorite:
                favs.add(body.name)
            else:
                favs.discard(body.name)
            return _save_lora_favorites(favs)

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
        return {"title": shared.opts.sd_model_checkpoint, "modules": mods, "neo": _neo_main_entry() is not None,
                # forge-anima-3.8B setting (None = extension not installed): Qwen3.5 off on 3.8B bundles
                "qwen35_off": shared.opts.data.get("anima38_qwen35_off") if "anima38_qwen35_off" in shared.opts.data_labels else None,
                # /sdapi/v1/options does not list ADetailer's settings; same default ADetailer uses
                "ad_max_models": shared.opts.data.get("ad_max_models", 2)}

    @app.get("/studio/api/compat")
    def model_compat():
        """
        Architecture profile of every checkpoint, LoRA and (Forge Neo) VAE / text-encoder module, so the
        UI can mark LoRAs that don't fit the active checkpoint, list only compatible VAEs and load the
        modules an architecture needs. Sync def -> FastAPI runs it in a worker thread (it reads file headers).

        @return: {"checkpoints": {title: {"arch", "family"}}, "loras": {name: {"arch", "family"}},
                  "modules": {file name: {"kind": "vae"|"te", "arch": [...]}}  ({} outside Neo),
                  "needs": ARCH_NEEDS}
        """
        ckpts = {info.title: _model_profile(info.filename, info.title) for info in list(sd_models.checkpoints_list.values())}
        nets = _networks()
        loras = {}
        if nets is not None:
            for net in list(nets.available_networks.values()):
                loras[net.name] = _model_profile(net.filename, net.name)
        neo = _neo_main_entry()
        mods = {name: _module_profile(path, name) for name, path in _neo_module_list(neo).items()} if neo else {}
        return {"checkpoints": ckpts, "loras": loras, "modules": mods, "needs": ARCH_NEEDS}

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

    @app.post("/studio/api/nsfw-classify")
    async def nsfw_classify(body: NsfwClassifyBody):
        """
        Clasifica imagenes de la galeria con el mismo filtro que usa Forge al guardar.

        Devuelve, en el orden de `items`:
          - "rating": "nsfw" | "sketchy" | "sfw" (sketchy = sugerente, de sketchy_terms.txt;
            solo sirve para nublarla en la galeria, no cambia donde se guarda)
          - "nsfw": [bool, ...] (compatibilidad: rating == "nsfw")
        Del infotext solo cuenta el prompt positivo; `prompt` se usa cuando la imagen no tiene
        infotext. Ver _nsfw_router() para saber que filtro se usa.
        """
        nsfw_router = _nsfw_router()

        # an older nsfw_router without rating(): only nsfw / sfw
        rate = getattr(nsfw_router, "rating", None) or (lambda t: "nsfw" if nsfw_router.is_nsfw(t) else "sfw")
        ratings = []
        for item in body.items:
            text = nsfw_router.positive_from_infotext(item.get("infotext")) or str(item.get("prompt") or "")
            ratings.append(rate(text))
        return {"rating": ratings, "nsfw": [r == "nsfw" for r in ratings]}

    # static last, so the /studio/api/* routes above take priority
    class DeleteLoraBody(BaseModel):
        name: str
        confirm: bool = False

    @app.get("/studio/api/characters")
    async def list_characters():
        """Biblioteca de personajes (extras/gen/characters.json) con el LoRA real resuelto."""
        chars, path = _characters_data()
        index = _lora_index()
        items = []
        for key, c in chars.items():
            if not isinstance(c, dict):
                continue
            alias = str(c.get("alias") or "")
            base_name = os.path.splitext(os.path.basename(str(c.get("file", ""))))[0]
            lora_name = index.get(base_name) or index.get(alias) or ""
            items.append({
                "key": key,
                "name": str(c.get("name") or key),
                "group": str(c.get("group") or "Otros"),
                "base": str(c.get("base") or ""),
                "trigger": str(c.get("trigger") or ""),
                "rank": str(c.get("rank") or ""),
                "images": str(c.get("images") or ""),
                "file": str(c.get("file") or ""),
                "lora": lora_name or alias,
                "present": bool(lora_name),
            })
        # Fichas YAML (characters/<slug>.yaml): token @slug en el prompt, se expande en el navegador
        # (static/variations.js) a tags o prosa según el modelo activo.
        sheets = _character_sheets()
        for slug, c in sheets:
            tags = c.get("tags") if isinstance(c.get("tags"), dict) else {}
            loras = []
            for l in c.get("loras") or []:
                if not isinstance(l, dict) or not l.get("name"):
                    continue
                # Solo se quita una extensión de modelo real: "Jane-Doe.V-1.0" no tiene extensión.
                stem = re.sub(r"\.(safetensors|ckpt|pt)$", "", os.path.basename(str(l["name"])), flags=re.I)
                real = index.get(stem) or ""
                loras.append({"name": real or str(l["name"]), "weight": float(l.get("weight", 0.85)),
                              "base": str(l.get("base") or ""), "present": bool(real)})
            first = loras[0] if loras else None
            items.append({
                "key": slug, "slug": slug, "sheet": True,
                "name": str(c.get("nombre") or slug),
                "group": str(c.get("serie") or "OC").title(),
                "base": first["base"] if first else ("illustrious + anima" if tags else "anima"),
                "trigger": str(tags.get("trigger") or ""),
                "lora": first["name"] if first else "",
                "present": bool(first and first["present"]) or not loras,
                "loras": loras,
                "tags": tags,
                "prosa": {"identidad": str(c.get("identidad") or "").strip(), "persona": str(c.get("persona") or ""),
                          "serie": str(c.get("serie") or ""), "futa": str(c.get("futa_txt") or ""),
                          "neg": str(c.get("neg") or "")},
                "ropa": c.get("ropa") if isinstance(c.get("ropa"), dict) else {},
            })
        items.sort(key=lambda x: (x["group"], x["name"].lower()))
        return {"characters": items, "source": path or (CHARACTERS_DIR if sheets else None), "count": len(items)}

    @app.get("/studio/api/wildcards")
    async def list_wildcards():
        """Wildcards de <raíz Forge>/wildcards: [{name, anima, base}] (anima = tiene variante .anima.txt)."""
        return {"wildcards": _wildcard_list(), "dir": WILDCARDS_DIR}

    @app.get("/studio/api/wildcards/{name:path}")
    async def get_wildcard(name: str, arch: str = ""):
        """Opciones de un wildcard. Con arch=anima devuelve la variante .anima.txt si existe.

        Respuesta: {name, variant, options}. 404 si no existe; 400 si el nombre sale de la carpeta.
        """
        try:
            opts, variant = None, ""
            if arch:
                opts = _wildcard_read(name, arch)
                variant = arch if opts is not None else ""
            if opts is None:
                opts = _wildcard_read(name)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))
        if opts is None:
            raise HTTPException(status_code=404, detail=f"wildcard no encontrado: __{name}__")
        return {"name": name, "variant": variant, "options": opts}

    @app.get("/studio/api/lora-tags")
    async def all_lora_tags():
        """Palabras clave de todas las LoRAs (metadata -> curado -> titulo -> nombre)."""
        nets = _networks()
        if nets is None:
            return {"loras": {}}
        out = {}
        for net in list(nets.available_networks.values()):
            try:
                info = _lora_payload(net)
                out[net.name] = {"trigger": info["trigger"], "trigger_source": info["trigger_source"],
                                 "tags": [t["tag"] for t in info["tags"]],
                                 "source": info["source"], "link": info["links"][:1]}
            except Exception:
                continue
        return {"loras": out}

    @app.get("/studio/api/lora-info")
    async def lora_info(name: str):
        return _lora_info_payload(name)

    @app.post("/studio/api/lora-trigger")
    async def set_lora_trigger(body: LoraTriggerBody):
        """
        Guarda el trigger elegido por el usuario en lora_triggers.json (clave = nombre del archivo
        sin extension), conservando los tags/source curados que hubiera.

        @param body: LoraTriggerBody (name, trigger, clear).
        @return: la ficha actualizada de la LoRA (mismo formato que /studio/api/lora-info).
        """
        net = _resolve_net(body.name)
        if net is None:
            raise HTTPException(404, "LoRA no encontrada")
        stem = os.path.splitext(os.path.basename(net.filename))[0]
        trig = re.sub(r"\s+", " ", body.trigger.replace(",", " ")).strip()[:120]  # una sola pieza del prompt
        with _lora_triggers_lock:
            data = _curated()
            key = stem if stem in data or stem.lower() not in data else stem.lower()
            entry = dict(data.get(key) or {})
            if body.clear:
                entry.pop("trigger", None)
            else:
                entry["trigger"] = trig
            if entry:
                data[key] = entry
            else:
                data.pop(key, None)
            _save_lora_triggers(data)
        return _lora_payload(net)

    @app.post("/studio/api/delete-lora")
    async def delete_lora(body: DeleteLoraBody):
        """Borra el .safetensors de una LoRA (y sus previews). Exige confirm=true."""
        if not body.confirm:
            raise HTTPException(400, "falta confirm=true")
        path = _lora_files().get(body.name)
        if not path:
            raise HTTPException(404, "LoRA no encontrada")

        roots = []
        try:
            from modules.paths import models_path
            roots.append(os.path.join(models_path, "Lora"))
        except Exception:
            pass
        for attr in ("lora_dir", "lora_dirs"):
            val = getattr(shared.cmd_opts, attr, None)
            if isinstance(val, str):
                roots.append(val)
            elif isinstance(val, (list, tuple)):
                roots.extend(str(v) for v in val)
        real = os.path.realpath(path)
        allowed = any(real.lower().startswith(os.path.realpath(r).lower() + os.sep) for r in roots if r)
        if not allowed or not real.lower().endswith(".safetensors"):
            raise HTTPException(400, "ruta fuera de models/Lora o extension no permitida")

        borrados = []
        try:
            os.remove(real)
            borrados.append(real)
        except Exception as exc:
            raise HTTPException(500, f"no se pudo borrar: {exc}")

        base = os.path.splitext(real)[0]
        for ext in PREVIEW_EXTS:
            sib = base + ext
            if os.path.isfile(sib) and not sib.lower().endswith(".safetensors"):
                try:
                    os.remove(sib)
                    borrados.append(sib)
                except Exception:
                    pass

        try:
            import networks
            networks.list_available_networks()
        except Exception:
            pass

        print(f"[sd-studio] LoRA eliminada: {real}", flush=True)
        return {"ok": True, "deleted": borrados, "name": body.name}

    @app.post("/studio/api/free-memory")
    async def free_memory():
        """Descarga el modelo de RAM/VRAM. La proxima generacion lo recarga (~15-30 s)."""
        import gc
        before = _proc_mb()
        try:
            from modules import sd_models
            sd_models.unload_model_weights()
        except Exception as exc:
            raise HTTPException(500, f"no se pudo descargar el modelo: {exc}")
        try:
            import torch
            if torch.cuda.is_available():
                torch.cuda.empty_cache()
                torch.cuda.ipc_collect()
        except Exception:
            pass
        gc.collect()
        after = _proc_mb()
        freed = (before - after) if (before > 0 and after > 0) else -1
        print(f"[sd-studio] liberar memoria: {before} -> {after} MB (freed={freed})", flush=True)
        return {"ok": True, "before_mb": before, "after_mb": after, "freed_mb": freed}

    # Sub-modules with their own routes (drive: Google Drive; inbox: API images -> "Mis creaciones";
    # poses: pose bank + saved 3D scenes for "Referencia"; posecheck: Pose ✓/✗ of Maniquí 3D images).
    # Loaded here so their routes are registered before the static mount below.
    import importlib.util as _ilu
    for _mod in ("drive", "inbox", "poses", "posecheck"):
        try:
            _spec = _ilu.spec_from_file_location(f"sdstudio_{_mod}", os.path.join(EXT_DIR, "scripts", f"{_mod}.py"))
            if _spec and _spec.loader:
                _m = _ilu.module_from_spec(_spec)
                _spec.loader.exec_module(_m)
                _m.register(app)
        except Exception as _exc:
            print(f"[sd-studio] {_mod} no disponible: {_exc}", flush=True)

    app.mount("/studio", StaticFiles(directory=STATIC_DIR, html=True), name="sd-studio")


script_callbacks.on_app_started(on_app_started)
