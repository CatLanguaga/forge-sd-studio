# SD Studio for Forge Neo

A clean, single-page UI for [Forge Neo](https://github.com/Haoming02/sd-webui-forge-classic/tree/neo), in **English and Spanish**. It is an **extension**: Forge, models and LoRAs are not included.

It covers generation (txt2img, img2img, hires), LoRAs with triggers, categories and favorites, area editing, characters by region, ControlNet reference (pose, depth, lines, edges) with a map editor, a history with filters and a comparer, saved configs, PNG Info and Wan 2.2 video (experimental).

## Install

From the Forge Neo root. **The folder must be named `sd-studio`**:

```
git clone https://github.com/CatLanguaga/forge-sd-studio extensions/sd-studio
```

1. In `webui-user.bat`, add `--api --port 7861` to `COMMANDLINE_ARGS`. If you use another port, change `PORT` in `studio.bat`.
2. Optional: `extensions\sd-studio\instalar_extensiones.bat` (installs ADetailer and Forge Couple).
3. Optional: `extensions\sd-studio\descargar_pose.bat` (downloads the pose/IP-Adapter models, ~6.2 GB, plus the NoobAI ControlNets for depth, lines, edges and tile, ~2.5 GB each).
4. Start with `extensions\sd-studio\studio.bat`, or as usual, and open `http://127.0.0.1:7861/studio/`.

> [!WARNING]
> - `http://127.0.0.1:7861/` now opens Studio. The classic UI moves to `/classic`.
> - Studio can **delete LoRAs from disk** (it asks first) and, if you set up the Cloud view, **local and Google Drive files**. Do not expose the port to the internet.

## Language

The UI follows the browser language: Spanish if the browser is in Spanish, English otherwise. The **ES/EN** button in the sidebar switches it and reloads the page. Console messages, `.bat` files and code comments are mostly in Spanish.

Spanish is the source language; the English texts live in `static/i18n.js`. To find untranslated texts:

```
npm install --no-save acorn acorn-walk parse5
node tools/check_i18n.js
```

Technical names, prompts and CSS strings in its output are expected.

## What depends on other extensions

Studio detects what the server has and disables what is missing.

| Feature | Needs | If missing |
|---|---|---|
| Generate, LoRAs, triggers, hires | Forge Neo | — |
| Face fix, LoRAs by area | [ADetailer](https://github.com/Bing-su/adetailer) + `patches/adetailer-neo.patch` | Disabled. Without the patch, ADetailer fails on Neo |
| Characters by region, Add character | [sd-forge-couple](https://github.com/Haoming02/sd-forge-couple) | Disabled |
| Reference (pose, depth, lines, edges), Refine with tile | ControlNet (built into Neo) + the models from `descargar_pose.bat` | Each type is disabled if its model is missing |
| Keep character (experimental) | IP-Adapter (built in) + models; with low VRAM, also `patches/neo-opcional.patch` | With low VRAM it may be skipped silently |
| Refresh ControlNet models without restarting | `patches/neo-opcional.patch` | Restart needed |
| SFW / Sketchy / NSFW rating and blur | Nothing: uses `lib/nsfw_router.py` and the `*_terms.txt` files in this folder | — |
| Characters (library) | Character sheets `characters/<slug>.yaml` in the Forge root (or a legacy `characters.json` in this folder); needs PyYAML (ships with Forge) | Empty list |
| Wildcards and variation batches | Text files in `wildcards/` in the Forge root | `__name__` tokens fail with "not found"; `{a\|b}` and `@sheet` still work |
| Cloud (Google Drive) | [rclone](https://rclone.org/) with a remote, and `drive.json` | Does not connect |
| Video | Wan 2.2 models and a lot of memory | Shows what is missing |

To apply the patches by hand, from the Forge Neo root:

```
git apply extensions/sd-studio/patches/neo-opcional.patch
git -C extensions/adetailer apply ../sd-studio/patches/adetailer-neo.patch
```

The second one is only needed if you already had ADetailer: the installer does not touch an existing folder.

Patches are based on Forge Neo `14223a4b`, ADetailer `3a599f5` and sd-forge-couple `c7884e8`. They may not apply to other versions. The code supports reForge, but the current version was **not tested** there.

## Character sheets, wildcards and variations

Prompt tokens, expanded in the browser (`static/variations.js`) before the job is queued:

- `@slug` / `@slug:outfit+futa`: a sheet from `characters/<slug>.yaml`. With an Anima checkpoint it becomes prose (`identidad`, `ropa`); with other models it becomes Danbooru tags (`tags:` block: `trigger`, `identidad`, `cuerpo`, `ropa`, `futa`, `neg`). The sheet's LoRAs go to the LoRA panel. A `@word` that is not a sheet stays as written.
- `__name__`: a random line of `wildcards/name.txt` (subfolders allowed; `name.anima.txt` is used with Anima when present).
- `{a|b|c}`: an inline choice.

The "Variaciones" block picks the mode. **Azar**: one choice per image, seeded. **Sin repetir**: no repeats until the list runs out. **Combinatorio**: every combination, capped at 64 jobs, with a confirmation that shows the list. Each image stores the template and its picks. "Reusar parámetros" brings the template back, and "Variar…" in the lightbox re-rolls one slot with the same seed. A prompt without tokens behaves exactly as before.

## Cloud

`drive.json` is created on first start. Set `rclone`, `remote` and `base`. Automatic upload is off by default and needs your own upload script (`uploader` and `state`), which is not included; without it you can only browse the remote.

## Local data

Ignored by git: `presets.json`, `lora_names.json`, `lora_triggers.json`, `lora_categories.json`, `lora_favorites.json`, `drive.json`, `nsfw.json`, `inbox/`, `.thumbs/`. The image history lives in the browser (IndexedDB).

## History

The commits come from a private repo that holds the whole Forge Neo tree. Only the extension was extracted, and personal configs and paths were removed, so some messages mention files that are not here.

## License

[AGPL-3.0](LICENSE), same as Forge Neo. ADetailer and sd-forge-couple are downloaded from their own repos and keep their licenses.
