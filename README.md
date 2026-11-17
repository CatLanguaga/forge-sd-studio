# SD Studio

UI propia, limpia, estilo PixAI, para **Forge Neo** (recomendado) o **reForge**. Se sirve como extensión en `http://127.0.0.1:<puerto>/studio/`.

Generación vía la API oficial `/sdapi/v1/*`; endpoints propios en `/studio/api/*` (portadas de modelos, configs guardadas, nombres de LoRA, cambio de checkpoint).

## Qué incluye

| Carpeta | Contenido |
|---|---|
| `scripts/`, `static/`, `preload.py`, `relaunch.py`, `studio.bat` | La extensión (backend + UI + lanzador). |
| `neo/` | Configuración de Forge Neo (`webui-user.bat`, `config.json`, `ui-config.json`), parches al código de Neo (`patches/`) e instalador (`install.ps1`). |
| `docs/` | Notas de la migración reForge → Neo y del flujo de parches ([MIGRACION_NEO.md](docs/MIGRACION_NEO.md)). |

## Setup completo (Forge Neo)

> El repo es **privado**: hace falta acceso de colaborador y estar logueado en git (Git Credential Manager o token). El "Install from URL" de la WebUI no funciona con repos privados.

```powershell
git clone -b neo https://github.com/Haoming02/sd-webui-forge-classic forge-neo
cd forge-neo
git clone https://github.com/CatLanguaga/sd-studio extensions/sd-studio
powershell -ExecutionPolicy Bypass -File extensions\sd-studio\neo\install.ps1
```

`install.ps1` copia la configuración a la raíz de Neo (guarda `.bak` si ya había una distinta) y aplica `neo/patches/*.patch`. Re-ejecutarlo tras cada `git pull` de Neo.

Después: editar `webui-user.bat` si se quieren compartir modelos de otra instalación (`--forge-ref-a1111-home`, comentado) y arrancar con `extensions\sd-studio\studio.bat`.

Opcional: [ADetailer](https://github.com/Bing-su/adetailer) habilita "arreglar caras y manos" (`git clone https://github.com/Bing-su/adetailer extensions/adetailer`).

## Solo la extensión (reForge u otra instalación)

1. `git clone https://github.com/CatLanguaga/sd-studio extensions/sd-studio`
2. Agregar `--api` a `COMMANDLINE_ARGS` en `webui-user.bat` (**obligatorio**).
3. Reiniciar y abrir `/studio/`, o usar `extensions/sd-studio/studio.bat` (ajustar `PORT`).

## Backends

| | Forge Neo | reForge |
|---|---|---|
| Lista de VAE | `/sdapi/v1/sd-modules` (filtra carpetas `VAE`) | `/sdapi/v1/sd-vae` |
| VAE por generación | `override_settings.sd_vae` = **ruta** del archivo; Automático = se omite | nombre o `Automatic` |
| Cambio de checkpoint | en caliente (`main_entry.checkpoint_change`), carga en la siguiente generación | reinicia el server (`relaunch.py`): el hot-swap de SDXL filtra RAM y crashea |

El backend se detecta solo (`studio.js → loadVaes()`, `studio.py → _neo_main_entry()`).

## Datos personales

`presets.json` (configs guardadas) y `lora_names.json` (nombres visibles de LoRAs) **no se suben** (`.gitignore`). Se crean al guardar la primera config o renombrar un LoRA. Para migrar, copiarlos a mano a la carpeta de la extensión.

`neo/config.json` no lleva el checkpoint seleccionado ni rutas personales.

## Notas

- En reForge hacían falta 2 parches de core (EXIF corrupto en `png-info`, cuelgue del escaneo "stealth"). Neo no tiene escaneo stealth; el error EXIF sigue en Neo pero Studio lo maneja (lo trata como "sin info").
- Historial previo: [stable-diffusion-webui-reForge_UI](https://github.com/CatLanguaga/stable-diffusion-webui-reForge_UI) (fork de reForge, archivado).
