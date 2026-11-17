# SD Studio

Kit completo para generar imágenes con **Stable Diffusion** usando **Forge Neo**, con una interfaz propia, limpia y en español (estilo PixAI) en lugar de la UI clásica llena de pestañas.

Este repo contiene **todo lo necesario para replicar el setup**:

| Parte | Qué es |
|---|---|
| **La UI (SD Studio)** | Extensión de la WebUI. Se abre en `http://127.0.0.1:7861/studio/`. |
| **Configuración de Forge Neo** (`neo/`) | `webui-user.bat`, `config.json` y `ui-config.json` listos para usar. |
| **Parches a Forge Neo** (`neo/patches/`) | Cambios al código de Neo, aplicados con un script. |
| **Instalador** (`neo/install.ps1`) | Copia la configuración y aplica los parches en un paso. |
| **Documentación** (`docs/`) | Por qué se migró de reForge a Neo, decisiones, pruebas y problemas conocidos. |

Forge Neo **no se modifica en su repo**: se clona del original y este repo le aplica encima la configuración y los parches. Así Neo se puede actualizar con `git pull` sin conflictos.

---

## Qué hace la UI

- **Generar** (txt2img): prompt, modelo, LoRAs, VAE, formato/resolución, cantidad, seed, CFG, pasos, sampler, clip skip. `Ctrl + Enter` para generar.
- **Imagen inicial opcional** (img2img) con "cuánto cambiar".
- **Mejoras**: hires fix ("Refinar detalles") y ADetailer ("Arreglar caras/manos").
- **Sobre cada resultado**: Variación, Refinar detalles, Arreglar caras/manos, Upscale ×2, Usar como base, Reusar parámetros, Fijar seed, Descargar, Favorita.
- **Mis creaciones**: historial con favoritas, comparación y exportación.
- **Modelos**: checkpoints, LoRAs y VAE con portadas propias; nombres visibles para LoRAs (el archivo no se renombra); cambio de checkpoint sin reiniciar en Neo.
- **Configs guardadas**: guarda y recupera combinaciones de modelo + LoRAs + ajustes.
- **PNG Info**: lee los parámetros de cualquier imagen generada y los manda a Generar.
- **Video (experimental)**: anima una imagen con Wan 2.2 I2V. **Requiere mucha memoria**: con 6 GB VRAM / 39 GB RAM tumba Neo (ver [docs](docs/MIGRACION_NEO.md) §8).

La UI clásica de Neo sigue disponible en `http://127.0.0.1:7861/`.

---

## Requisitos

- Windows 10/11.
- GPU NVIDIA (probado con RTX 4050 6 GB; SDXL funciona con 6 GB).
- 32 GB de RAM o más recomendados (Neo usa ~17 GB con un SDXL cargado).
- [Git](https://git-scm.com/download/win).
- Acceso a este repo: es **privado**, el dueño tiene que agregarte como colaborador y tienes que estar logueado en git (la primera vez que clones se abre una ventana de login de GitHub).
- Al menos un checkpoint SDXL/Illustrious (`.safetensors`).

---

## Tutorial de instalación

### 1. Clonar Forge Neo

Abrir PowerShell en el disco donde va a quedar (necesita espacio: el `venv` ocupa ~6 GB, más los modelos):

```powershell
cd D:\
git clone -b neo https://github.com/Haoming02/sd-webui-forge-classic forge-neo
cd forge-neo
```

### 2. Clonar SD Studio dentro de las extensiones

```powershell
git clone https://github.com/CatLanguaga/sd-studio extensions\sd-studio
```

> El botón "Install from URL" de la WebUI **no funciona** con repos privados; hay que clonar a mano.

### 3. (Opcional) ADetailer

Necesario para "Arreglar caras/manos":

```powershell
git clone https://github.com/Bing-su/adetailer extensions\adetailer
```

### 4. Aplicar configuración y parches

```powershell
powershell -ExecutionPolicy Bypass -File extensions\sd-studio\neo\install.ps1
```

Copia `webui-user.bat`, `config.json` y `ui-config.json` a la raíz de Neo y aplica los parches de `neo/patches/`. Si ya existía un archivo distinto, lo guarda como `.bak` antes de reemplazarlo.

Opciones: `-SkipConfig` (solo parches) y `-SkipPatches` (solo configuración).

### 5. Poner los modelos

Dos opciones:

- **Copiarlos a Neo**:
  - Checkpoints → `models\Stable-diffusion\`
  - LoRAs → `models\Lora\`
  - VAE → `models\VAE\`
  - Upscalers (ej. `4x-UltraSharp.pth`) → `models\ESRGAN\`
- **Usar los de otra instalación** (reForge/A1111) sin copiarlos: en `webui-user.bat`, descomentar la línea de `--forge-ref-a1111-home` y poner la ruta de esa instalación:
  ```bat
  set COMMANDLINE_ARGS=%COMMANDLINE_ARGS% --forge-ref-a1111-home "C:\ruta\a\stable-diffusion-webui-reForge"
  ```

### 6. Primer arranque

Doble clic en:

```
extensions\sd-studio\studio.bat
```

La primera vez instala Python, PyTorch y dependencias: **tarda bastante** (varios minutos y varios GB de descarga). Cuando el server responde, se abre solo `http://127.0.0.1:7861/studio/`.

Cerrar la ventana de la consola apaga el server.

### 7. Primera generación

1. Arriba, elegir el **modelo** (checkpoint).
2. Escribir el **prompt**.
3. Elegir **formato** y **cantidad**.
4. `Ctrl + Enter` o **Generar**.

El primer cambio de modelo tarda unos segundos más (se carga en la siguiente generación).

---

## Uso diario

| Tarea | Cómo |
|---|---|
| Abrir | `extensions\sd-studio\studio.bat` |
| Actualizar SD Studio | `git -C extensions\sd-studio pull` y re-ejecutar `install.ps1` |
| Actualizar Forge Neo | `git pull` en la raíz de Neo y re-ejecutar `install.ps1` (re-aplica los parches) |
| Cambiar puerto | `--port` en `webui-user.bat` **y** `PORT` en `studio.bat` |

Re-ejecutar `install.ps1` es seguro: salta archivos iguales y parches ya aplicados.

**Reglas:**
- No correr Neo junto con otra WebUI (reForge/A1111) en GPUs de 6–8 GB: no alcanza la VRAM.
- No usar el sampler `DPM++ 2s a RF` con SDXL (da imagen gris). SD Studio lo oculta; la UI clásica no.

---

## Estructura del repo

```
sd-studio/
├── scripts/studio.py      Backend: sirve /studio y los endpoints /studio/api/*
├── static/                Frontend: index.html, studio.js, studio.css
├── preload.py             Compatibilidad ADetailer ↔ Forge Neo (flag --use-cpu)
├── relaunch.py            Reinicio del server al cambiar modelo (solo reForge)
├── studio.bat             Lanzador: arranca la WebUI y abre /studio/
├── neo/
│   ├── webui-user.bat     Argumentos de arranque (--api, --port 7861, --uv-local-cache)
│   ├── config.json        Ajustes de la WebUI (sin modelo seleccionado)
│   ├── ui-config.json     Valores por defecto de la UI clásica
│   ├── patches/           Cambios al código de Forge Neo (*.patch)
│   └── install.ps1        Instalador de configuración y parches
└── docs/
    └── MIGRACION_NEO.md   Historia, decisiones, pruebas y problemas conocidos
```

### Configuración incluida (`neo/webui-user.bat`)

| Argumento | Por qué |
|---|---|
| `--api` | **Obligatorio**: SD Studio genera vía `/sdapi/v1/*`. |
| `--port 7861` | No choca con reForge/A1111 (7860). |
| `--uv-local-cache` | Instala dependencias con uv y guarda la caché dentro de la carpeta de Neo (útil si `C:` tiene poco espacio). |
| `--forge-ref-a1111-home` | Comentado. Lee modelos de otra instalación sin copiarlos. |

---

## Para quien mantiene el repo

### Agregar una modificación a Forge Neo

1. Editar el código en la carpeta de Neo.
2. Exportarlo como parche numerado:
   ```powershell
   git diff -- <archivos> > extensions\sd-studio\neo\patches\001-descripcion.patch
   ```
3. Commit + push en sd-studio.

Si tras un `git pull` de Neo un parche ya no aplica, `install.ps1` se detiene y dice cuál: rehacerlo sobre la versión nueva.

### Actualizar la configuración compartida

Copiar `config.json`, `ui-config.json` o `webui-user.bat` de Neo a `neo/` **quitando datos personales**:
- rutas propias (`C:\Users\...`),
- `sd_model_checkpoint`, `sd_checkpoint_hash` y `forge_checkpoint_sd` de `config.json`.

### Compartir

GitHub → **Settings → Collaborators** → agregar la cuenta de la persona.

### Datos que no se suben

`presets.json` (configs guardadas) y `lora_names.json` (nombres de LoRAs) están en `.gitignore`: son personales. Se crean solos al usar la UI. Para migrarlos, copiarlos a mano a `extensions\sd-studio\`.

---

## Detalles técnicos

### Endpoints propios (`/studio/api/*`)

| Endpoint | Función |
|---|---|
| `GET/POST /previews`, `/preview/{kind}` | Portadas de checkpoints y LoRAs |
| `GET/POST/DELETE /presets` | Configs guardadas |
| `GET/POST /lora-names` | Nombres visibles de LoRAs |
| `POST /switch-checkpoint` | Cambio de modelo (en caliente en Neo, reinicio en reForge) |
| `GET /server-model` | Modelo y módulos VAE/TE que usará la próxima generación |
| `GET /video-models`, `/video/latest` | Modelos Wan 2.2 detectados y último video generado |

La generación usa la API oficial `/sdapi/v1/*`.

### Compatibilidad Forge Neo / reForge

SD Studio detecta el backend solo (`studio.js → loadVaes()`, `studio.py → _neo_main_entry()`) y funciona en ambos.

| | Forge Neo | reForge |
|---|---|---|
| Lista de VAE | `/sdapi/v1/sd-modules` (filtra carpetas `VAE`) | `/sdapi/v1/sd-vae` |
| VAE por generación | `override_settings.sd_vae` = **ruta** del archivo; Automático = se omite | nombre o `Automatic` |
| Cambio de checkpoint | en caliente (`main_entry.checkpoint_change`) | reinicia el server (`relaunch.py`): el hot-swap de SDXL filtra RAM y crashea |

Para usar solo la extensión en reForge: clonar en `extensions\sd-studio`, agregar `--api` a `COMMANDLINE_ARGS` y ajustar `PORT` en `studio.bat` (reForge usa 7860). `neo/` no aplica a reForge.

### Notas

- Error EXIF en `png-info`: sigue en Neo, SD Studio lo trata como "imagen sin info".
- Historial previo: [stable-diffusion-webui-reForge_UI](https://github.com/CatLanguaga/stable-diffusion-webui-reForge_UI) (fork de reForge, archivado).
