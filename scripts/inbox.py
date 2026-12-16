"""Bandeja de entrada de Studio: guarda cada imagen generada por la API para "Mis creaciones".

"Mis creaciones" vive en el IndexedDB del navegador, asi que solo veia lo que Studio mismo
generaba. Cualquier otro cliente de la API (la skill forge-imagen, otra IA, un script) quedaba
afuera. Este modulo cierra ese hueco en dos partes:

1. ``StudioInboxScript`` (script AlwaysVisible, sin UI): en ``postprocess`` -- que corre en el
   servidor apenas termina la generacion y ANTES de armar la respuesta HTTP -- escribe cada
   imagen de un job de API como PNG (con su infotext en el chunk ``parameters``) en
   ``extensions/sd-studio/inbox/``. Por eso tambien se guardan las imagenes cuyo cliente murio
   (timeout, crash, pestana cerrada): la respuesta nunca llega, pero el archivo ya esta en disco.

2. ``register(app)``: rutas que Studio usa para importarlas y luego borrarlas:
     GET  /studio/api/inbox              -> [{name, created, size}] (mas viejas primero)
     GET  /studio/api/inbox/file?name=   -> bytes del PNG
     GET  /studio/api/inbox/ref3d?name=  -> mapa de Referencia del job (Maniqui 3D, lineas, pose...;
                                           campo "type"), ver _refmap_from_job
     POST /studio/api/inbox/ack          -> {"names": [...]} borra esos archivos (y su .ref3d.json)

Categorias ("Studio tags"): un cliente de la API puede etiquetar lo que genera para filtrarlo en
"Mis creaciones" mandando ``"alwayson_scripts": {"Studio Inbox": {"args": ["retratos, pruebas"]}}``.
``StudioInboxScript.process`` las normaliza (``norm_tags``) y las escribe en el infotext como
``Studio tags: retratos, pruebas``; el importador del front las lee de ahi (``infotextTags``).

Studio tambien genera por la API, asi que sus propias imagenes caen aca; el importador del
front las descarta comparando el infotext con lo que ya tiene en IndexedDB.

Forge carga este archivo como script (para la clase); studio.py lo vuelve a cargar aparte para
llamar a ``register`` antes de montar los estaticos. Ambas copias solo comparten el disco.
"""
from __future__ import annotations

import os
import re
import time
import uuid

from pydantic import BaseModel

EXT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
INBOX_DIR = os.path.join(EXT_DIR, "inbox")
MAX_AGE_S = 7 * 24 * 3600  # lo que nadie importo en una semana se borra al arrancar
_NAME_RE = re.compile(r"^[A-Za-z0-9_.-]+\.png$")

try:  # solo existe dentro de Forge; fuera (tests, import suelto) el modulo sigue cargando
    from modules import scripts as _scripts
except Exception:  # pragma: no cover
    _scripts = None


def norm_tags(raw) -> list[str]:
    """Normaliza etiquetas de "Mis creaciones" (misma regla que ``normTags`` en studio.js).

    @param raw: string separado por comas, lista de strings o ``None``.
    @return: etiquetas en minusculas, sin espacios repetidos, de hasta 40 caracteres, sin vacias ni
        duplicadas, en el orden en que llegaron. Las comas no pueden ir dentro de una etiqueta (son el
        separador en el infotext).
    """
    if raw is None:
        return []
    items = raw.split(",") if isinstance(raw, str) else [str(x) for x in raw]
    out = []
    for t in items:
        t = re.sub(r"\s+", " ", t.replace(",", " ")).strip().lower()[:40].strip()
        if t and t not in out:
            out.append(t)
    return out


def _save_png(image, infotext: str) -> str:
    """Guarda una imagen PIL en el inbox con su infotext, de forma atomica.

    @param image: PIL.Image generada.
    @param infotext: texto de parametros (prompt, seed, ...) que va al chunk PNG ``parameters``;
        vacio = sin metadatos.
    @return: nombre del archivo creado (sin carpeta).

    Escribe primero ``<nombre>.tmp`` y despues ``os.replace``: si el proceso muere a mitad,
    el importador nunca ve un PNG truncado (solo lista ``*.png``).
    """
    from PIL.PngImagePlugin import PngInfo

    os.makedirs(INBOX_DIR, exist_ok=True)
    name = f"{int(time.time() * 1000)}_{uuid.uuid4().hex[:8]}.png"
    final = os.path.join(INBOX_DIR, name)
    tmp = final + ".tmp"
    meta = PngInfo()
    if infotext:
        meta.add_text("parameters", infotext)
    img = image if image.mode in ("RGB", "RGBA", "L") else image.convert("RGB")
    img.save(tmp, format="PNG", pnginfo=meta)
    os.replace(tmp, final)
    return name


def _img_dataurl(img):
    """Imagen de una unidad ControlNet -> data URL PNG.

    @param img: lo que trae la unidad: data URL o base64 crudo (API), dict ``{"image": ...}``
        (formato viejo de Gradio), ``numpy.ndarray`` o ``PIL.Image``.
    @return: ``data:image/png;base64,...`` o ``None`` si no hay imagen o no se reconoce.
    """
    import base64
    import io

    if isinstance(img, dict):
        img = img.get("image")
    if img is None:
        return None
    if isinstance(img, str):
        return img if img.startswith("data:") else "data:image/png;base64," + img
    try:
        from PIL import Image
        if not isinstance(img, Image.Image):
            img = Image.fromarray(img)
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()
    except Exception:
        return None


def _cn_type(model: str) -> str:
    """Tipo de Referencia de Studio (CN_TYPES en studio.js) a partir del nombre del modelo ControlNet.

    @param model: nombre del modelo de la unidad (p. ej. ``anima-lllite-any-test-like-v2``).
    @return: ``'3d'``, ``'lineart'``, ``'pose'``, ``'depth'`` o ``'canny'``. Lo que no se reconoce cuenta como
        ``'lineart'``: los LLLite de Anima que no son pose/profundidad (any-test, PiDi) reciben mapas de lineas.
    """
    m = (model or "").lower()
    if "3dpose" in m:
        return "3d"
    for key, typ in (("any-test", "lineart"), ("lineart", "lineart"), ("pose", "pose"),
                     ("depth", "depth"), ("canny", "canny")):
        if key in m:
            return typ
    return "lineart"


def _refmap_from_job(p):
    """Mapa de Referencia de un job de API, para que "Mis creaciones" lo guarde con la imagen.

    Recorre los argumentos del script ControlNet (las unidades llegan como dict desde la API o como
    ``ControlNetUnit``) y elige:

    - la unidad activa con modelo ``*3dpose*`` (Maniqui 3D) y, si hay, la ``*regional*``: mismo formato de
      siempre + ``"type": "3d"`` (lo usan "Mantener pose" y Siluetas en studio.js);
    - si no hay 3D, la primera unidad activa que no sea IP-Adapter ni tile (p. ej. el LLLite de lineart o
      PiDi de la skill anima-poses): ``{"map", "type", "weight", "end", "model"}``.

    Se guarda la imagen que recibio la unidad: en los mapas ya hechos (modulo ``None``) es el mapa tal cual.

    @param p: StableDiffusionProcessing del job.
    @return: dict con data URLs, o ``None`` si el job no uso ControlNet. La escena 3D (JSON) no viaja por la
        API, asi que no se guarda.
    """
    runner = getattr(p, "scripts", None)
    units = []
    for s in getattr(runner, "alwayson_scripts", None) or []:
        try:
            if (s.title() or "").lower() == "controlnet":
                units = list(p.script_args[s.args_from:s.args_to])
                break
        except Exception:
            continue
    g = lambda u, k: u.get(k) if isinstance(u, dict) else getattr(u, k, None)
    on = [u for u in units if g(u, "enabled")]
    pose = next((u for u in on if "3dpose" in str(g(u, "model") or "").lower()), None)
    if pose is not None:
        m = _img_dataurl(g(pose, "image"))
        if not m:
            return None
        reg = next((u for u in on if "regional" in str(g(u, "model") or "").lower()), None)
        return {"type": "3d", "map": m,
                "regional": _img_dataurl(g(reg, "image")) if reg is not None else None,
                "weight": float(g(pose, "weight") or 1.0)}
    skip = ("ip-adapter", "ipadapter", "ip_adapter", "tile", "regional")
    unit = next((u for u in on if not any(k in str(g(u, "model") or "").lower() for k in skip)), None)
    if unit is None:
        return None
    m = _img_dataurl(g(unit, "image"))
    if not m:
        return None
    model = str(g(unit, "model") or "")
    end = g(unit, "guidance_end")
    return {"type": _cn_type(model), "map": m, "weight": float(g(unit, "weight") or 1.0),
            "end": float(end) if end is not None else 1.0, "model": model}


# Nombre viejo (antes solo Maniqui 3D); se deja por si algun script externo lo importa.
_ref3d_from_job = _refmap_from_job


def capture(p, processed) -> int:
    """Copia al inbox las imagenes de un job de API.

    @param p: objeto StableDiffusionProcessing del job.
    @param processed: resultado (``modules.processing.Processed``).
    @return: cantidad de imagenes guardadas (0 si el job no es de API o es un video).

    Se ignoran: jobs de la UI de Gradio (``p.is_api`` falso; esos ya los guarda Forge en output),
    la grilla (antes de ``index_of_first_image``) y los videos (``processed.video_path``), cuyos
    cuadros no son "creaciones" sueltas.
    """
    if not getattr(p, "is_api", False) or getattr(processed, "video_path", None):
        return 0
    images = list(getattr(processed, "images", None) or [])
    texts = list(getattr(processed, "infotexts", None) or [])
    first = int(getattr(processed, "index_of_first_image", 0) or 0)
    saved = 0
    try:
        ref3d = _refmap_from_job(p)
    except Exception as exc:  # el mapa es un extra: nunca perder la imagen por esto
        print(f"[sd-studio] inbox: no se pudo leer el mapa de referencia del job: {exc}", flush=True)
        ref3d = None
    for i in range(first, len(images)):
        try:
            name = _save_png(images[i], texts[i] if i < len(texts) else "")
            saved += 1
            if ref3d:
                import json
                side = os.path.join(INBOX_DIR, name[:-4] + ".ref3d.json")
                with open(side + ".tmp", "w", encoding="utf-8") as f:
                    json.dump(ref3d, f)
                os.replace(side + ".tmp", side)
        except Exception as exc:  # nunca romper la generacion por esto
            print(f"[sd-studio] inbox: no se pudo guardar imagen {i}: {exc}", flush=True)
    return saved


if _scripts is not None:

    class StudioInboxScript(_scripts.Script):
        """Script invisible que manda las imagenes generadas por API a la bandeja de Studio."""

        def title(self):
            """Nombre interno del script (no se muestra: no tiene UI)."""
            return "Studio Inbox"

        def show(self, is_img2img):
            """Siempre activo, en txt2img e img2img, para que corra en todo job de API."""
            return _scripts.AlwaysVisible

        def ui(self, is_img2img):
            """Un solo campo oculto: las etiquetas ("Studio tags") del job.

            Hace falta un componente aunque no se vea: la API (modules/api/api.py, init_script_args)
            solo copia ``alwayson_scripts["Studio Inbox"]["args"]`` hasta ``args_to - args_from``, y con
            cero componentes descartaria el argumento.
            """
            import gradio as gr
            return [gr.Textbox(value="", visible=False, label="Studio tags")]

        def process(self, p, tags="", *args):
            """Antes de generar: escribe las etiquetas en el infotext (``Studio tags: a, b``).

            @param p: StableDiffusionProcessing del job.
            @param tags: etiquetas separadas por comas (o lista); vacio = no agrega nada.
            Va en ``process`` y no en ``postprocess`` porque el infotext se arma durante la generacion.
            """
            clean = norm_tags(tags)
            if clean:
                p.extra_generation_params["Studio tags"] = ", ".join(clean)

        def postprocess(self, p, processed, *args):
            """Al terminar la generacion (antes de responder al cliente) guarda las imagenes."""
            n = capture(p, processed)
            if n:
                print(f"[sd-studio] inbox: {n} imagen(es) de API guardadas para Creaciones", flush=True)


def _safe_path(name: str) -> str:
    """Ruta absoluta de un archivo del inbox validando el nombre.

    @param name: nombre de archivo tal como lo devolvio el listado.
    @return: ruta dentro de INBOX_DIR.
    @raise ValueError: nombre con separadores, ``..`` o extension distinta de .png.
    """
    if not name or not _NAME_RE.match(name) or ".." in name:
        raise ValueError("nombre invalido")
    return os.path.join(INBOX_DIR, name)


def _list() -> list[dict]:
    """Archivos PNG pendientes del inbox, mas viejos primero.

    @return: ``[{"name", "created" (epoch ms, mtime), "size", "ref3d" (trae mapa de referencia)}]``.
    """
    if not os.path.isdir(INBOX_DIR):
        return []
    out = []
    for e in os.scandir(INBOX_DIR):
        if e.is_file() and e.name.endswith(".png"):
            st = e.stat()
            out.append({"name": e.name, "created": int(st.st_mtime * 1000), "size": st.st_size,
                        "ref3d": os.path.isfile(e.path[:-4] + ".ref3d.json")})
    out.sort(key=lambda x: x["created"])
    return out


def _cleanup() -> None:
    """Borra PNG de mas de MAX_AGE_S y ``.tmp`` huerfanos (de un proceso que murio a mitad)."""
    if not os.path.isdir(INBOX_DIR):
        return
    now = time.time()
    for e in os.scandir(INBOX_DIR):
        try:
            if e.is_file() and (e.name.endswith(".tmp") or now - e.stat().st_mtime > MAX_AGE_S):
                os.remove(e.path)
        except OSError:
            pass


class AckBody(BaseModel):
    """
    Body de POST /studio/api/inbox/ack: nombres ya importados (o descartados) por Studio.

    A nivel de modulo a proposito: con `from __future__ import annotations` FastAPI no resuelve una
    clase local de register() y respondia 422, asi que el inbox nunca se vaciaba.
    """
    names: list[str] = []


def register(app) -> None:
    """Agrega las rutas /studio/api/inbox* a la app FastAPI de Forge.

    @param app: FastAPI de Forge. Debe llamarse antes de montar los estaticos en /studio,
        si no el Mount se traga estas rutas.
    """
    from fastapi import HTTPException
    from fastapi.responses import FileResponse

    _cleanup()

    @app.get("/studio/api/inbox")
    async def inbox_list():
        """Lista lo pendiente de importar."""
        return _list()

    @app.get("/studio/api/inbox/file")
    async def inbox_file(name: str):
        """Devuelve un PNG del inbox."""
        try:
            path = _safe_path(name)
        except ValueError:
            raise HTTPException(400, "nombre invalido")
        if not os.path.isfile(path):
            raise HTTPException(404, "no existe")
        return FileResponse(path, media_type="image/png", headers={"Cache-Control": "no-store"})

    @app.get("/studio/api/inbox/ref3d")
    async def inbox_ref3d(name: str):
        """Mapa de Referencia guardado junto a un PNG del inbox (``<png>.ref3d.json``; ``type`` dice cual)."""
        try:
            path = _safe_path(name)[:-4] + ".ref3d.json"
        except ValueError:
            raise HTTPException(400, "nombre invalido")
        if not os.path.isfile(path):
            raise HTTPException(404, "no existe")
        return FileResponse(path, media_type="application/json", headers={"Cache-Control": "no-store"})

    @app.post("/studio/api/inbox/ack")
    async def inbox_ack(body: AckBody):
        """Borra los archivos que Studio ya guardo en IndexedDB. Nombres invalidos se ignoran."""
        removed = 0
        for n in body.names:
            try:
                path = _safe_path(n)
                os.remove(path)
                removed += 1
            except (ValueError, OSError):
                continue
            try:
                os.remove(path[:-4] + ".ref3d.json")
            except OSError:
                pass
        return {"ok": True, "removed": removed}

    print(f"[sd-studio] inbox: {len(_list())} pendiente(s) en {INBOX_DIR}", flush=True)
