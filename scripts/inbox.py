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
     POST /studio/api/inbox/ack          -> {"names": [...]} borra esos archivos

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
    for i in range(first, len(images)):
        try:
            _save_png(images[i], texts[i] if i < len(texts) else "")
            saved += 1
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
            """Sin controles: no agrega argumentos al job."""
            return []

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

    @return: ``[{"name", "created" (epoch ms, mtime), "size"}]``.
    """
    if not os.path.isdir(INBOX_DIR):
        return []
    out = []
    for e in os.scandir(INBOX_DIR):
        if e.is_file() and e.name.endswith(".png"):
            st = e.stat()
            out.append({"name": e.name, "created": int(st.st_mtime * 1000), "size": st.st_size})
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

    @app.post("/studio/api/inbox/ack")
    async def inbox_ack(body: AckBody):
        """Borra los archivos que Studio ya guardo en IndexedDB. Nombres invalidos se ignoran."""
        removed = 0
        for n in body.names:
            try:
                os.remove(_safe_path(n))
                removed += 1
            except (ValueError, OSError):
                pass
        return {"ok": True, "removed": removed}

    print(f"[sd-studio] inbox: {len(_list())} pendiente(s) en {INBOX_DIR}", flush=True)
