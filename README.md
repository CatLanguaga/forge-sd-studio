# SD Studio para Forge Neo

Interfaz propia, en español y de una sola página, para [Forge Neo](https://github.com/Haoming02/sd-webui-forge-classic/tree/neo). Es una **extensión**: no incluye Forge, modelos ni LoRAs.

Incluye generación (txt2img, img2img, hires), LoRAs con triggers, categorías y favoritas, edición por zona, personajes por zona, pose de referencia, historial con filtros y comparador, configs guardadas, PNG Info y video Wan 2.2 (experimental).

## Instalación

Desde la raíz de Forge Neo. **La carpeta debe llamarse `sd-studio`**:

```
git clone https://github.com/CatLanguaga/forge-sd-studio extensions/sd-studio
```

1. En `webui-user.bat`, agrega `--api --port 7861` a `COMMANDLINE_ARGS`. Si usas otro puerto, cambia `PORT` en `studio.bat`.
2. Opcional: `extensions\sd-studio\instalar_extensiones.bat` (ADetailer y Forge Couple).
3. Opcional: `extensions\sd-studio\descargar_pose.bat` (modelos de pose, ~6.2 GB).
4. Arranca con `extensions\sd-studio\studio.bat`, o como siempre, y abre `http://127.0.0.1:7861/studio/`.

> [!WARNING]
> - `http://127.0.0.1:7861/` pasa a abrir Studio. La UI clásica queda en `/classic`.
> - Studio puede **borrar LoRAs del disco** (pide confirmación) y, si configuras la Nube, **archivos locales y de Google Drive**. No expongas el puerto a internet.

## Qué depende de otras extensiones

Studio detecta lo que hay en el servidor y desactiva lo que falta.

| Función | Necesita | Si falta |
|---|---|---|
| Generar, LoRAs, triggers, hires | Forge Neo | — |
| Face fix, LoRAs por zona | [ADetailer](https://github.com/Bing-su/adetailer) + `patches/adetailer-neo.patch` | Desactivado. Sin el parche, ADetailer falla en Neo |
| Personajes por zona, Agregar personaje | [sd-forge-couple](https://github.com/Haoming02/sd-forge-couple) | Desactivado |
| Pose de referencia | ControlNet (integrado en Neo) + modelos de `descargar_pose.bat` | Desactivado |
| Mantener personaje (experimental) | IP-Adapter (integrado) + modelos; con poca VRAM, también `patches/neo-opcional.patch` | Con poca VRAM puede omitirse sin avisar |
| Refrescar modelos de ControlNet sin reiniciar | `patches/neo-opcional.patch` | Hay que reiniciar |
| SFW / Sketchy / NSFW y nublado | Nada: usa `lib/nsfw_router.py` y los `*_terms.txt` de esta carpeta | — |
| Personajes (biblioteca) | `characters.json` propio en esta carpeta | Lista vacía |
| Nube (Google Drive) | [rclone](https://rclone.org/) con un remoto y `drive.json` | No conecta |
| Video | Modelos Wan 2.2 y mucha memoria | Muestra qué falta |

Parches a mano, desde la raíz de Forge Neo:

```
git apply extensions/sd-studio/patches/neo-opcional.patch
git -C extensions/adetailer apply ../sd-studio/patches/adetailer-neo.patch
```

El segundo solo hace falta si ya tenías ADetailer: el instalador no toca una carpeta existente.

Base usada para los parches: Forge Neo `14223a4b`, ADetailer `3a599f5`, sd-forge-couple `c7884e8`. Con otras versiones pueden no aplicar. El código contempla reForge, pero la versión actual **no se probó** ahí.

## Nube

`drive.json` se crea en el primer arranque. Ajusta `rclone`, `remote` y `base`. La subida automática viene apagada y necesita un script de subida propio (`uploader` y `state`), que no se incluye; sin él solo se puede explorar el remoto.

## Datos locales

Git los ignora: `presets.json`, `lora_names.json`, `lora_triggers.json`, `lora_categories.json`, `lora_favorites.json`, `drive.json`, `nsfw.json`, `inbox/`, `.thumbs/`. El historial de imágenes vive en el navegador (IndexedDB).

## Historial

Los commits vienen de un repo privado con todo Forge Neo. Se extrajo solo la extensión y se quitaron configuraciones y rutas personales, así que algunos mensajes mencionan archivos que no están aquí.

## Licencia

[AGPL-3.0](LICENSE), la misma de Forge Neo. ADetailer y sd-forge-couple se descargan de sus repos y conservan sus licencias.
