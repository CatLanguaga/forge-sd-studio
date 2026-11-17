# Migración reForge → Forge Neo + SD Studio

Fecha: 2026-11-16
Equipo: RTX 4050 Laptop 6 GB VRAM · 39 GB RAM · driver NVIDIA 581.86 · Windows 11

---

## 1. Por qué se hizo

- reForge **no corre modelos nuevos**: Anima 2.9B (`One obsession_anima29B_v2`) y Krea 2 (`krea2_thickness`) están en `models/_incompatibles`.
- El único video en reForge es **SVD** (pestaña builtin `sd_forge_svd`), sin modelo descargado, de 2023, sin prompt, clips de 2–4 s.
- **Forge Neo** (`Haoming02/sd-webui-forge-classic`, rama `neo`) mantiene la interfaz tipo A1111 y soporta: Anima, Krea 2, Qwen-Image/Edit, Flux Kontext, Flux.2-Klein, Z-Image, Chroma, Lumina 2, SDXL y **Wan 2.2 14B** (video).

### Decisiones tomadas

| Decisión | Motivo |
|---|---|
| **No fusionar** reForge y Neo | reForge usa `ldm_patched` (motor Forge 1); Neo usa `backend/` (Forge 2, reescrito). Fusionar = reescribir uno sobre otro y romperse en cada update de Neo. |
| **Neo reemplaza a reForge** (tras periodo de prueba) | Mismo tipo de UI, modelos modernos, mantenido. |
| **Instalar Neo aparte en `D:`** | `C:` tenía solo 16.8 GB libres; `D:` 233 GB. |
| **Modelos compartidos, no copiados** | Neo lee la carpeta `models` de reForge con `--forge-ref-a1111-home`. |
| **SD Studio como repo propio** | Antes vivía dentro de un fork completo de reForge. Ahora es una extensión independiente: Neo se actualiza con `git pull` sin conflictos. |
| **ComfyUI: pospuesto** | Se decide después de probar video con Neo. |

---

## 2. Instalación de Forge Neo

| Elemento | Valor |
|---|---|
| Carpeta | `D:\forge-neo` |
| Origen | `git clone -b neo https://github.com/Haoming02/sd-webui-forge-classic` |
| Versión | neo-2.32 |
| Python | 3.13.15 (venv creado con `uv venv venv --python 3.13 --seed`) |
| PyTorch | 2.14.0 + cu130 |
| Puerto | **7861** (reForge usa 7860) |
| Cache de uv | `D:\forge-neo\.uv-cache` (flag `--uv-local-cache`) |

### `webui-user.bat`

```bat
set COMMANDLINE_ARGS=--uv-local-cache --api --port 7861 --forge-ref-a1111-home "C:\ruta\a\stable-diffusion-webui-reForge"
```

- `--api`: obligatorio para SD Studio.
- `--forge-ref-a1111-home`: Neo agrega automáticamente las rutas de reForge para checkpoints (`Stable-diffusion`), LoRA, VAE, text_encoder, ESRGAN, embeddings, ControlNet y ControlNetPreprocessor.
  - **No** se referencia `models/RealESRGAN` (Neo solo ve `ESRGAN`). Upscalers visibles: Lanczos, Nearest, 4x-UltraSharp.

### Extensiones instaladas en Neo

| Extensión | Origen | Nota |
|---|---|---|
| `adetailer` | `https://github.com/Bing-su/adetailer` (v26.2.0) | Necesita el shim `preload.py` de SD Studio (ver §4). Modelos yolov8 desde la caché de HuggingFace compartida. |
| `sd-studio` | `https://github.com/CatLanguaga/sd-studio` | UI propia. |

---

## 3. Cómo arrancar

**Uso normal:** doble clic en

```
D:\forge-neo\extensions\sd-studio\studio.bat
```

Arranca Neo con su `webui-user.bat` y abre `http://127.0.0.1:7861/studio/` cuando el server responde. Cerrar la ventana apaga el server.

- UI clásica de Neo: `http://127.0.0.1:7861/`
- SD Studio: `http://127.0.0.1:7861/studio/`

**Reglas:**
- **No correr reForge y Neo a la vez** (6 GB VRAM no alcanza).
- Neo usa **~16.7 GB de RAM** con un SDXL cargado. Si la RAM se agota, cerrar navegadores/apps pesadas.

**Arranque desde scripts/terminal sin `.bat`** (los `.bat` fallaron en segundo plano desde Claude Code):

```bash
cd /d/forge-neo
export VIRTUAL_ENV='D:\forge-neo\venv' PATH="/d/forge-neo/venv/Scripts:$PATH"
./venv/Scripts/python.exe launch.py --uv-local-cache --api --port 7861 \
  --forge-ref-a1111-home "C:/ruta/a/stable-diffusion-webui-reForge" > run.log 2>&1
```

Sin `VIRTUAL_ENV`, uv falla con `No virtual environment found`.

---

## 4. SD Studio: adaptación a Neo

Repo: **https://github.com/CatLanguaga/sd-studio** (rama `main`)

| Commit | Contenido |
|---|---|
| `b0cd978` | Import de SD Studio tal como estaba en `stable-diffusion-webui-reForge_UI@4cdc5dca` |
| `605861c` | Soporte Forge Neo (manteniendo reForge) |

SD Studio **detecta el backend solo** y funciona en ambos.

### Auditoría: llamadas de SD Studio vs Neo

| Llamada | Neo | Acción |
|---|---|---|
| `/sdapi/v1/txt2img`, `img2img`, `progress`, `skip`, `interrupt`, `options` | ✅ | — |
| `samplers`, `schedulers`, `upscalers`, `latent-upscale-modes`, `scripts`, `sd-models` | ✅ | — |
| `extra-single-image`, `png-info`, `refresh-checkpoints`, `refresh-vae` | ✅ | — |
| `/sdapi/v1/loras`, `refresh-loras` | ✅ mismo formato | — |
| **`/sdapi/v1/sd-vae`** | ❌ eliminado | Usar `/sdapi/v1/sd-modules` |
| `override_settings.sd_vae` | ⚠️ exige **ruta de archivo** | Mandar ruta; omitir "Automático" |
| Hires por API | ⚠️ bug + default distinto | Mandar `hr_additional_modules` y `hr_cfg` |
| ADetailer | ⚠️ crashea al iniciar | Shim `preload.py` |
| Cambio de checkpoint | ✅ en caliente sin fuga de RAM | Sin reinicio en Neo |

### Cambios en detalle

**`static/studio.js`**
- `loadVaes()`: intenta `/sdapi/v1/sd-vae`; si da 404 → `/sdapi/v1/sd-modules` y filtra solo archivos en carpetas `VAE` (esa lista mezcla VAEs y text encoders). Marca `S.neo = true`.
  - Antes esta llamada estaba en un `Promise.all` sin `.catch`: en Neo, toda la carga fallaba y la UI quedaba "Sin conexión".
- `vaeOverride(name)`: en reForge manda el nombre o `Automatic`; en Neo manda la **ruta** del archivo (Neo la pasa directo a `load_torch_file`) y omite Automático/Ninguno.
- Hires en Neo: agrega `hr_additional_modules: ['Use same choices']` (por API el default es `None` y crashea con `'NoneType' object is not iterable`) y `hr_cfg: cfg` (Neo usa 1.0 por defecto, lo que ignora el negative prompt en el segundo pase).
- `refresh-vae` con `.catch` para no romper el botón de refrescar.

**`scripts/studio.py`**
- `_neo_main_entry()`: devuelve `modules_forge.main_entry` si existe (solo Neo).
- `switch-checkpoint`:
  - **Neo:** `main_entry.checkpoint_change(...)` en caliente; el modelo se carga en la siguiente generación (esa primera generación tarda un poco más).
  - **reForge:** igual que antes, guarda y reinicia el server con `relaunch.py` (el hot-swap en reForge filtraba ~12 GB de RAM y crasheaba).
  - También sincroniza `forge_checkpoint_<preset>` para que abrir la UI clásica de Neo no revierta el modelo.

**`preload.py`** (nuevo)
- Re-registra el flag `--use-cpu`, que Neo eliminó y ADetailer lee en su `__init__` (`'Namespace' object has no attribute 'use_cpu'`). En reForge el flag ya existe y no hace nada.

**`studio.bat`** (nuevo) y **`README.md`** (nuevo).

### Parches de core de reForge que ya NO hacen falta

| Parche en reForge | En Neo |
|---|---|
| `modules/stealth_infotext.py` (cuelgue de `png-info` escaneando la imagen) | Neo no tiene escaneo stealth → el problema no existe. |
| `modules/images.py` (EXIF corrupto → `struct.error`) | El bug sigue en Neo, pero SD Studio ya lo atrapa en `readImageInfo` y lo trata como "sin info". |

---

## 5. Pruebas realizadas (en Neo, con modelos propios)

| Prueba | Resultado |
|---|---|
| Carga de `/studio` (Chrome headless) | "Conectado"; 5 VAEs, samplers, schedulers, upscalers, modelo actual y ADetailer detectado |
| txt2img 832×1216 + LoRA `Neneneji_style` + hires 1.25× + ADetailer cara/manos + VAE `sdxl_vae` | ✅ 35 s; infotext correcto (`Module 1: sdxl_vae`, ADetailer, Lora hashes) |
| Cambio de checkpoint Vidrohah ↔ WAI-Illustrious ×7 | ✅ sin reinicio, modelo correcto cada vez; RAM estable **16.5 → 16.7 GB** (sin fuga) |
| Refinar (img2img 1040×1520) | ✅ 14 s |
| Arreglar caras/manos (img2img + ADetailer) | ✅ 4 s |
| Upscale ×2 (`extra-single-image`, 4x-UltraSharp) | ✅ 17 s → 2048×3072 |
| PNG Info | ✅ |
| Sintaxis `studio.js` (`node --check`) y `.py` (`py_compile`) | ✅ |

**No probado:** SD Studio corriendo dentro de reForge después de los cambios (la lógica no cambia para reForge, pero no se ejecutó).

---

## 6. Diferencias a tener en cuenta

- **Imagen gris / plana (resuelto, commit `76bd7c0`):** el sampler `DPM++ 2s a RF` (alias "Flux Realistic") es para modelos de flujo (Flux, Anima). En SDXL devuelve una imagen gris uniforme (std-dev 0.0 vs ~69 con `DPM++ 2M`, mismo seed). Neo lo lista sin marcarlo como incompatible; SD Studio ahora lo oculta. En la **UI clásica de Neo** sigue apareciendo: no usarlo con SDXL.
- **Samplers:** Neo no tiene `DPM++ 2M SDE Heun`. Presets que lo usan caen al primero de la lista (`DPM++ 2M`). Re-guardar esos presets con otro sampler.
- **Clip skip:** se aplica, pero Neo solo lo escribe en el infotext para modelos SD1.
- **Mismo seed ≠ misma imagen:** el motor cambió; presets de reForge pueden verse algo distintos.
- **Extensiones de reForge que se pierden** al retirarlo: `mahiro_reforge`, `advanced_model_sampling`, `APGIsYourCFG`, `RescaleCFG`, `fooocus_inpaint`, `photomaker`, `random_resolutions`, `svd`. SD Studio no usa ninguna.
- **Funciones quitadas en Neo:** Hypernetworks, interrogators CLIP/Deepbooru, entrenamiento de Textual Inversion, SD2/SD3.

---

## 7. GitHub

| Repo | Estado |
|---|---|
| `CatLanguaga/sd-studio` | **Activo, privado (2026-11-17).** Fuente de verdad de SD Studio + configuración y parches de Neo (`neo/`, ver §10). Clon en `D:\forge-neo\extensions\sd-studio`. |
| `CatLanguaga/stable-diffusion-webui-reForge_UI` | Viejo (fork de reForge, commit `4cdc5dca`). **Pendiente:** nota en README apuntando a `sd-studio` y archivarlo desde la web. No borrar. |
| Neo (`Haoming02/sd-webui-forge-classic`) | Clon limpio sin fork. Actualizar con `git pull` en `D:\forge-neo`. |

- `presets.json`, `lora_names.json`, `server.log`, `relaunch_job.json`, `*.bak` **no se suben** (`.gitignore`). Se copiaron a mano a la carpeta de Neo para conservar configs y nombres de LoRA.
- La copia de SD Studio dentro de reForge tiene los mismos cambios **sin commitear** (a propósito; la buena es la de Neo).

---

## 8. Video: opciones evaluadas

| Opción | Estado |
|---|---|
| **SVD en reForge** (`sd_forge_svd`) | Descartado: modelo viejo, sin prompt. Modelos compatibles: `svd`, `svd_xt`, `svd_xt_1_1`, `sv3d_u/p` (~4.2 GB fp16 en `models/svd`). |
| **Wan 2.2 14B en Neo** | **Probado y descartado (2026-11-17).** I2V GGUF Q4 + LoRA Lightning 4 pasos: Neo se cae siempre. `os error 1455` (paging file too small) o `access violation` al cambiar HighNoise→LowNoise (`apply_refiner`) o al decodificar con el VAE. Causa: límite de memoria comprometida 53.8 GB (39 GB RAM + 15 GB pagefile fijo en `C:`) no alcanza para umt5 (8.4 GB) + High (9.2 GB) + Low (9.2 GB) a la vez + Neo. Solo se arreglaría con un pagefile grande en `D:`. |
| **ComfyUI** (Wan 2.2 5B / LTX-Video) | Plan B si Wan 14B es muy lento. Instalación separada; SD Studio llamaría su API (`/prompt` + websocket) desde una pestaña Video, liberando antes la VRAM de Neo con `/sdapi/v1/unload-checkpoint`. |

---

## 9. Pendientes

1. **Usar Neo unos días** desde SD Studio (validación real).
2. **Retirar reForge** (solo tras confirmar): borrar `venv` (~5.8 GB) y código, **conservar `models/`** (Neo la usa). Opcional: mover `models/` a `D:` y actualizar `--forge-ref-a1111-home`.
3. **Fase 2 SD Studio:** selector de VAE + text encoder (`forge_additional_modules`) para Anima / Krea 2 / Qwen; mover los modelos de `_incompatibles` a sus carpetas.
4. ~~**Video**~~ — **abandonado (2026-11-17)**, Neo queda solo para imágenes.
   - Los GGUF de Wan se movieron de `models/Stable-diffusion` a `D:\forge-neo\models\_video\` para que no salgan en el selector de checkpoints (elegirlos por error para imagen tumba el server). No se borraron.
   - Siguen en Neo, sin molestar (solo salen en el selector de VAE/TE): `models/VAE/wan_2.1_vae.safetensors` y `models/text_encoder/umt5_xxl_fp8_e4m3fn_scaled.safetensors` (~7 GB).
   - Verificado tras el cambio: selector muestra solo `Vidrohah-v1.2` y `WAI-Nsfw-Illustrious-17`; txt2img alternando ambos ✅ (~21 s cada uno, cambio de modelo ~3 s); `/` y `/studio/` responden 200.
   - La pestaña Video de SD Studio (Wan 2.2 I2V, commit `f200f2d`) **sí está en el repo desde 2026-11-17, como experimental**: en un equipo de 6 GB VRAM / 39 GB RAM con pagefile chico tumba Neo (ver §8). Usarla solo con más memoria comprometida disponible (pagefile grande en otro disco).
5. **Repo viejo:** nota en README + archivar.
6. Re-guardar presets que usan `DPM++ 2M SDE Heun`.

---

## 10. Configuración y parches de Neo (`neo/`)

Desde 2026-11-17 el repo también guarda lo necesario para replicar este setup de Neo. Neo sigue siendo un clon limpio del upstream; nada de esto se commitea en Neo.

| Archivo | Contenido |
|---|---|
| `neo/webui-user.bat` | Args de este setup (`--uv-local-cache --api --port 7861`). `--forge-ref-a1111-home` va comentado con ruta de ejemplo. |
| `neo/config.json` | Settings de la WebUI **sin** `sd_model_checkpoint`, `sd_checkpoint_hash` ni `forge_checkpoint_sd` (dependen de los modelos de cada uno). |
| `neo/ui-config.json` | Defaults de la UI clásica, tal cual. |
| `neo/patches/*.patch` | Cambios al código de Neo (vacío por ahora). |
| `neo/install.ps1` | Copia los 3 archivos a la raíz de Neo (backup `.bak` si ya existía uno distinto) y aplica los parches. |

### Aplicar

```powershell
powershell -ExecutionPolicy Bypass -File extensions\sd-studio\neo\install.ps1
```

Flags: `-SkipConfig`, `-SkipPatches`. Re-ejecutar es seguro: salta archivos iguales y parches ya aplicados.

### Agregar una modificación a Neo

1. Editar el código en `D:\forge-neo`.
2. Exportar el cambio como parche (numerado para fijar el orden):
   ```powershell
   git -C D:\forge-neo diff -- <archivos> > extensions\sd-studio\neo\patches\001-descripcion.patch
   ```
3. Commit + push en sd-studio.

Tras un `git pull` de Neo: re-ejecutar `install.ps1`. Si un parche ya no aplica limpio, el script se detiene y nombra cuál: rehacerlo sobre la versión nueva.

### Actualizar configs

Si cambian `config.json` / `ui-config.json` / `webui-user.bat` en Neo y se quieren compartir, copiarlos a `neo/` a mano (quitando las claves de checkpoint y rutas personales).
