/* SD Studio - English version of the UI.
 *
 * Spanish is the source language: index.html, studio.js and couple.js keep their Spanish texts, and this
 * file (loaded before them) translates what reaches the page when the language is English:
 * text nodes, title / placeholder / aria-label attributes and confirm() messages.
 * Values of inputs and textareas (prompts) are never touched.
 *
 * New text in the UI -> add it to EN below. {0}, {1}... stand for interpolated values, which are translated
 * too when they are in EN. A missing entry just shows in Spanish. `node tools/check_i18n.js` lists them.
 */
const LANG = (() => {
  try { const v = JSON.parse(localStorage.getItem('studio.lang')); if (v === 'es' || v === 'en') return v; } catch { /* storage unavailable */ }
  return /^es\b/i.test(navigator.language || '') ? 'es' : 'en';
})();
/** Locale for dates. */
const LOCALE = LANG === 'es' ? 'es' : 'en-US';

const EN = {
  // ---- sidebar and generate panel
  'Generar': 'Generate', 'Animar una imagen (video)': 'Animate an image (video)', 'Mis creaciones': 'My creations', 'Creaciones': 'Creations',
  'Modelos': 'Models', 'Configs guardadas': 'Saved configs', 'Ver parámetros de una imagen': 'View the parameters of an image',
  'Abrir UI clásica (Gradio)': 'Open the classic UI (Gradio)', 'Abrir la UI clásica (Gradio)': 'Open the classic UI (Gradio)', 'Clásica': 'Classic',
  'Modelo': 'Model', 'Cargando…': 'Loading…', 'Detectar LoRAs y modelos nuevos (sin reiniciar)': 'Detect new LoRAs and models (no restart)',
  '+ Agregar': '+ Add', 'Ctrl + Enter para generar': 'Ctrl + Enter to generate',
  'Describe la imagen: personaje, ropa, lugar, luz, estilo…': 'Describe the image: character, clothes, place, light, style…',
  'Prompt negativo': 'Negative prompt', 'Personajes por zona': 'Characters by region',
  'Arriba va la': 'The prompt above is the', 'escena': 'scene', ': calidad, cuántas personas (': ': quality, how many people (',
  '), acción, lugar y luz. En cada zona, solo ese personaje.': '), action, place and light. In each region, only that character.',
  'Columnas': 'Columns', 'Filas': 'Rows',
  'escena BREAK personaje 1 BREAK personaje 2 BREAK lugar': 'scene BREAK character 1 BREAK character 2 BREAK place',
  'Repartir desde BREAK': 'Split at BREAK', 'Fuerza de la escena': 'Scene strength', 'Más separación': 'More separation', 'Más fondo común': 'More shared background',
  'Imagen base': 'Base image', 'opcional · img2img': 'optional · img2img', 'Sube o arrastra una imagen': 'Upload or drag an image',
  'para retocarla, editarla o cambiarle la pose': 'to retouch it, edit it or change its pose', 'o elegir de mis creaciones': 'or pick from my creations',
  'Usar su prompt y ajustes': 'Use its prompt and settings', 'Cambiar': 'Change', 'Quitar': 'Remove', 'Retocar': 'Retouch', 'cambios sutiles': 'subtle changes',
  'Editar': 'Edit', 'ropa, colores, detalles': 'clothes, colors, details', 'Cambiar pose': 'Change pose', 'más libertad': 'more freedom',
  'Describe la nueva pose en el prompt (ej.': 'Describe the new pose in the prompt (e.g.',
  '). Si cambia demasiado al personaje, baja "Cuánto cambiar". Para una pose exacta usa': '). If it changes the character too much, lower "How much to change". For an exact pose use',
  'Pose de referencia': 'Reference pose', '(abajo).': '(below).', 'Cuánto cambiar': 'How much to change', 'Fiel a la imagen': 'True to the image', 'Libre': 'Free',
  'Tamaño': 'Size', 'Igual que la imagen': 'Same as the image', 'Usar Formato': 'Use Format', 'Si la proporción no coincide': 'If the aspect ratio differs',
  'Recortar': 'Crop', 'Rellenar': 'Fill', 'opcional · ControlNet': 'optional · ControlNet', 'Imagen con la pose que quieres': 'Image with the pose you want',
  'se copia la postura (esqueleto), no el personaje': 'copies the posture (skeleton), not the character', 'detectando pose…': 'detecting pose…',
  'Fuerza de la pose': 'Pose strength', 'Orientativa': 'Loose', 'Exacta': 'Exact', 'Mantener personaje de la imagen base': 'Keep the base image character',
  'IP-Adapter: genera de cero con el personaje de la base en esta pose': 'IP-Adapter: generates from scratch with the base character in this pose',
  'Parecido al personaje': 'Character likeness', 'Idéntico': 'Identical', 'Formato': 'Format', 'Calidad': 'Quality',
  'Rápido': 'Fast', '20 pasos': '20 steps', 'Nítido': 'Sharp', 'Máximo': 'Maximum', '+ caras/manos': '+ faces/hands',
  'Mejoras': 'Enhancements', 'ajustes finos en Avanzado': 'fine tuning in Advanced', 're-dibuja caras y manos (ADetailer)': 'redraws faces and hands (ADetailer)',
  'genera más grande y re-detalla': 'generates larger and adds detail', 'Solo para esta generación. Automático = el que trae el modelo.': 'Only for this generation. Automatic = the one built into the model.',
  'Cantidad': 'Count', 'mismo prompt, seeds distintas → comparar': 'same prompt, different seeds → compare', 'Aleatoria (-1)': 'Random (-1)', 'Aleatoria': 'Random',
  'Misma seed + mismos ajustes = misma imagen. Fíjala para probar cambios del prompt.': 'Same seed + same settings = same image. Lock it to test prompt changes.',
  'Avanzado': 'Advanced', 'Restablecer': 'Reset', 'Muestreo': 'Sampling',
  'Método que quita el ruido. DPM++ 2M: nítido y estable. Euler a: más suave.': 'Method that removes the noise. DPM++ 2M: sharp and stable. Euler a: softer.',
  'Ritmo de los pasos. Karras suele dar más detalle.': 'Pace of the steps. Karras usually gives more detail.', 'Pasos': 'Steps',
  'Más pasos = más detalle hasta ~30. Más allá casi no cambia y tarda más.': 'More steps = more detail up to ~30. Beyond that it barely changes and takes longer.',
  'Cuánto obedece al prompt. 5–7 ideal en SDXL. Muy alto = colores quemados.': 'How closely it follows the prompt. 5–7 is ideal on SDXL. Too high = burnt colors.',
  'Variación': 'Variation', 'Seed de variación': 'Variation seed', 'Fuerza de variación': 'Variation strength',
  'Con una seed fija: 0.1–0.3 da versiones parecidas (mismo encuadre). 0 = apagado.': 'With a locked seed: 0.1–0.3 gives similar versions (same framing). 0 = off.',
  'Estilo': 'Style', '2 es lo normal en modelos anime/Pony. 1 = interpretación más literal.': '2 is the usual for anime/Pony models. 1 = more literal reading.',
  'Ajustes de Enhance Details (HiRes)': 'Enhance Details (HiRes) settings', 'activa "Enhance Details" en Mejoras': 'turn on "Enhance Details" in Enhancements', 'Escala': 'Scale',
  'Tamaño final. Con 6 GB de VRAM, 1.5x es el punto seguro.': 'Final size. With 6 GB of VRAM, 1.5x is the safe choice.',
  '0.3–0.4 agrega detalle sin cambiar la imagen. Más alto = inventa cosas.': '0.3–0.4 adds detail without changing the image. Higher = invents things.',
  'Pasos hires': 'Hires steps', '0 = mismos que Pasos. 10–15 basta.': '0 = same as Steps. 10–15 is enough.',
  '4x-UltraSharp = más nitidez. Latent = más suave/creativo.': '4x-UltraSharp = sharper. Latent = softer/more creative.',
  'Ajustes de Face fix': 'Face fix settings', 'activa "Face fix" en Mejoras': 'turn on "Face fix" in Enhancements', 'Fuerza': 'Strength',
  '0.3–0.45 corrige sin cambiar la expresión. Más alto = cara distinta.': '0.3–0.45 fixes without changing the expression. Higher = different face.',
  'Confianza de detección': 'Detection confidence',
  'Bájala si no detecta caras pequeñas; súbela si corrige cosas que no son caras.': 'Lower it if small faces are missed; raise it if it fixes things that are not faces.',
  'Guardar esta configuración': 'Save this configuration', 'Sesión': 'Session', 'Escribe un prompt y pulsa': 'Write a prompt and press', 'Usa': 'Use',
  'para sacar varias versiones y compararlas.': 'to get several versions and compare them.',

  // ---- video
  'Imagen inicial': 'Start image', 'primer frame del video': 'first frame of the video', 'o usa “Animar” en cualquier imagen de tus creaciones': 'or use “Animate” on any of your creations',
  'Movimiento': 'Motion', 'Ctrl + Enter para animar': 'Ctrl + Enter to animate',
  'Describe qué pasa: she turns her head and smiles, hair blowing in the wind, slow camera push-in…': 'Describe what happens: she turns her head and smiles, hair blowing in the wind, slow camera push-in…',
  'Duración': 'Duration', 'Resolución': 'Resolution', '480p · rápido': '480p · fast', '720p · lento': '720p · slow', 'Fuerza LoRA rápida': 'Fast LoRA strength',
  'Con la LoRA rápida (lightx2v) usa 4 pasos y CFG 1. Sin ella: ~20 pasos y CFG 3.5 (mucho más lento).': 'With the fast LoRA (lightx2v) use 4 steps and CFG 1. Without it: ~20 steps and CFG 3.5 (much slower).',
  'Animar': 'Animate', 'Forge Neo (reForge no soporta Wan)': 'Forge Neo (reForge does not support Wan)',
  'modelo Wan 2.2 I2V low-noise → models/Stable-diffusion': 'Wan 2.2 I2V low-noise model → models/Stable-diffusion',
  '• modelo Wan 2.2 I2V low-noise → models/Stable-diffusion': '• Wan 2.2 I2V low-noise model → models/Stable-diffusion',
  '• Forge Neo (reForge no soporta Wan)': '• Forge Neo (reForge does not support Wan)',
  'El video necesita Forge Neo.': 'Video needs Forge Neo.', 'Este server es reForge.': 'This server is reForge.', 'Faltan archivos para video:': 'Missing files for video:',
  'Después pulsa Refrescar en Modelos.': 'Then press Refresh in Models.',
  'No se encontró la LoRA rápida lightx2v (I2V low_noise). Sin ella usa ~20 pasos y CFG 3.5 en Avanzado.': 'Fast LoRA lightx2v (I2V low_noise) not found. Without it use ~20 steps and CFG 3.5 in Advanced.',
  'Avanzado de video restablecido.': 'Advanced video settings reset.', 'Elige la imagen inicial.': 'Choose the start image.', 'Faltan modelos de video (ver aviso).': 'Video models are missing (see the notice).',
  'Neo no guardó ningún video (¿cancelado, o FFmpeg no está en el PATH?)': 'Neo did not save any video (cancelled, or FFmpeg is not in the PATH?)',
  'No se pudo leer el último frame.': 'Could not read the last frame.', 'Último frame de un video': 'Last frame of a video', 'Primer frame del video': 'First frame of the video',
  'Parámetros del video cargados.': 'Video parameters loaded.', 'Seguir animando': 'Keep animating', 'Nuevo video que empieza en el último frame de este': 'New video that starts at the last frame of this one',

  // ---- gallery
  'Filtro de contenido': 'Content filter', 'Todas': 'All', 'Nubla las imágenes Sketchy y NSFW; clic en una para verla': 'Blurs Sketchy and NSFW images; click one to see it',
  'Nublar sensibles': 'Blur sensitive', 'Solo favoritas': 'Favorites only', 'Elegir varias para borrar o marcar favoritas (Esc para salir)': 'Pick several to delete or mark as favorites (Esc to exit)',
  'Seleccionar': 'Select', 'Subir imagen': 'Upload image', 'Buscar en el prompt…': 'Search in the prompt…', 'Modelo usado': 'Model used', 'LoRA usada': 'LoRA used', 'Origen': 'Origin',
  'Generadas desde Studio o subidas': 'Generated in Studio or uploaded', 'Mías': 'Mine', 'Generadas por API (skill, scripts, otra IA)': 'Generated through the API (skill, scripts, another AI)', 'Por API': 'Via API',
  'Fecha': 'Date', 'Siempre': 'Any time', 'Hoy': 'Today', 'Ayer': 'Yesterday', '7 días': '7 days', '30 días': '30 days', 'Tipo': 'Type', 'Limpiar filtros': 'Clear filters',
  'Aún no hay imágenes.': 'No images yet.', 'Todas las visibles': 'All visible', 'Ninguna': 'None',
  'Comparar las imágenes elegidas lado a lado (mín. 2, máx. 12)': 'Compare the chosen images side by side (min. 2, max. 12)', 'Comparar': 'Compare', 'Favorita': 'Favorite', 'Quitar favorita': 'Remove favorite',
  'Borrar': 'Delete', 'Listo': 'Done', 'Todos los modelos': 'All models', 'Todas las LoRAs': 'All LoRAs', 'Todas las categorías': 'All categories', 'Sin categoría': 'Uncategorized', 'Categoría': 'Category', 'Categorías': 'Categories',
  'para buscarlas en Mis creaciones': 'to find them in My creations', 'Ej.: retratos, pruebas de estilo': 'E.g.: portraits, style tests',
  'Separadas por comas. Cada imagen que generes se guarda con estas categorías.': 'Comma-separated. Every image you generate is saved with these categories.',
  '+ Categoría': '+ Category', '− Categoría': '− Category', 'Agregar esta categoría a las elegidas': 'Add this category to the chosen ones',
  'Quitar esta categoría de las elegidas': 'Remove this category from the chosen ones', 'Filtrar por esta categoría': 'Filter by this category',
  '+ categoría (Enter)': '+ category (Enter)', 'Escribí una categoría.': 'Type a category.', 'Ya tenían esa categoría.': 'They already had that category.',
  'Ninguna tenía esa categoría.': 'None had that category.', '{0} con categoría «{1}».': '{0} tagged «{1}».', '{0} sin categoría «{1}».': '{0} untagged «{1}».', 'Seleccionar todo este día': 'Select this whole day',
  'Ninguna imagen coincide con los filtros.': 'No image matches the filters.', '{0} imágenes': '{0} images', 'Mostrando {0} de {1}': 'Showing {0} of {1}',
  'Elegí al menos 2 imágenes (los videos no se comparan)': 'Pick at least 2 images (videos cannot be compared)', 'Se comparan las primeras {0} de {1}': 'Comparing the first {0} of {1}',
  '1 seleccionada': '1 selected', '{0} seleccionadas': '{0} selected', 'Ya eran favoritas.': 'They were already favorites.', 'Ninguna era favorita.': 'None was a favorite.',
  '{0} marcadas como favoritas.': '{0} marked as favorites.', '{0} quitadas de favoritas.': '{0} removed from favorites.',
  '¿Borrar {0} del historial?': 'Delete {0} from the history?', '1 imagen': '1 image',
  'Los archivos en outputs/ se mantienen. No se puede deshacer.': 'Files in outputs/ are kept. This cannot be undone.', '{0} borradas del historial.': '{0} deleted from the history.',
  '1 imagen nueva por API en Creaciones': '1 new API image in Creations', '{0} imágenes nuevas por API en Creaciones': '{0} new API images in Creations',
  'No se pudo clasificar SFW/Sketchy/NSFW: {0}': 'Could not classify SFW/Sketchy/NSFW: {0}', '{0} · clic para ver': '{0} · click to view', 'clic para ver': 'click to view',

  // ---- models, configs, PNG info
  'Refrescar': 'Refresh', 'Buscar…': 'Search…', 'Exportar': 'Export', 'Importar': 'Import', 'Sin configs. Usa el botón': 'No configs. Use the button', 'junto a Generar para guardar una.': 'next to Generate to save one.',
  'Lee prompt, seed y ajustes guardados dentro de una imagen generada': 'Reads the prompt, seed and settings saved inside a generated image', 'PNG de reForge / A1111 / Forge / ComfyUI (A1111 format)': 'PNG from reForge / A1111 / Forge / ComfyUI (A1111 format)',
  'Enviar a Generar': 'Send to Generate', 'Copia prompt y negativo; el resto de ajustes no cambia': 'Copies prompt and negative; other settings stay the same', 'Usar solo prompt': 'Use prompt only',
  'Usar como imagen base': 'Use as base image', 'Copiar todo': 'Copy all', 'Otra imagen': 'Another image',
  'Esta imagen no trae parámetros guardados (quizás fue editada, comprimida o descargada de una web que los borra).': 'This image has no saved parameters (it may have been edited, compressed or downloaded from a site that strips them).',
  'Texto completo': 'Full text',

  // ---- lightbox
  'Descargar': 'Download', 'Borrar del historial': 'Delete from history', 'Mejorar': 'Enhance', 'Refinar detalles': 'Refine details', 'Arreglar caras/manos': 'Fix faces/hands',
  'Marca una parte de la imagen y describe qué quieres ahí': 'Mark a part of the image and describe what you want there', 'Editar zona': 'Edit area',
  'Dibuja a otra persona al lado o al fondo sin tocar el resto': 'Draws another person beside or behind without touching the rest', 'Agregar personaje': 'Add character', 'Usar': 'Use',
  'Animar (video)': 'Animate (video)', 'Animar desde el último frame': 'Animate from the last frame', 'Usar como base': 'Use as base', 'Reusar parámetros': 'Reuse parameters', 'Fijar esta seed': 'Lock this seed',
  'Guardar como config': 'Save as config', 'Portada del modelo': 'Model cover', 'Detalles': 'Details',
  'Borrada del historial (el archivo en outputs/ se mantiene).': 'Deleted from the history (the file in outputs/ is kept).', 'Parámetros cargados.': 'Parameters loaded.',
  'Portada actualizada para {0}': 'Cover updated for {0}', 'No se pudo guardar portada: {0}': 'Could not save the cover: {0}',

  // ---- comparer
  'Cuadrícula': 'Grid', 'Deslizador A/B': 'A/B slider', 'Intercambiar A y B': 'Swap A and B', 'Diferencias': 'Differences',
  'Rueda = zoom sincronizado · arrastra para mover · doble clic = reset': 'Wheel = synced zoom · drag to move · double click = reset',
  'Prompt: no común': 'Prompt: not shared', 'Negativo: no común': 'Negative: not shared', 'Mismos parámetros y prompt en todas.': 'Same parameters and prompt in all of them.',
  'Usar esta seed': 'Use this seed', 'Abrir': 'Open', 'Ver en grande': 'View full size', 'Cancelar': 'Cancel', 'Guardar': 'Save',

  // ---- area editor
  'Arrastra un rectángulo (R)': 'Drag a rectangle (R)', '▭ Rectángulo': '▭ Rectangle', 'Pinta la zona (B)': 'Paint the area (B)', '● Pincel': '● Brush', 'Borra parte de la zona (E)': 'Erase part of the area (E)',
  '◌ Borrador': '◌ Eraser', 'Pincel': 'Brush', 'Deshacer (Ctrl+Z)': 'Undo (Ctrl+Z)', 'Deshacer': 'Undo', 'Limpiar': 'Clear', 'Qué poner en la zona': 'What to put in the area',
  'Solo lo que va en la zona: silver ring on finger · hair ribbon · different face, green eyes · correct leg anatomy': 'Only what goes in the area: silver ring on finger · hair ribbon · different face, green eyes · correct leg anatomy',
  'Describe solo la zona, no el personaje entero: el prompt completo en un recorte pequeño dibuja una copia del personaje ahí.': 'Describe only the area, not the whole character: the full prompt on a small crop draws a copy of the character there.',
  'Incluir LoRAs del personaje': 'Include the character LoRAs', '(para caras / estilo)': '(for faces / style)', 'Mantener pose con la Referencia 3D': 'Keep the pose with the 3D Reference', '(zonas grandes desde 0.8: sin esto, el modelo redibuja la anatomía a su gusto)': '(large areas from 0.8: without it the model redraws the anatomy its own way)', 'Negativo de la zona': 'Area negative', 'Arreglar': 'Fix', 'Añadir detalle': 'Add detail', 'Reemplazar': 'Replace',
  'Modo reemplazar (desde 0.8): borra lo que había y dibuja algo nuevo. Marca también la mano o lo que lo sostiene, y pide 4 versiones: varía mucho entre intentos.': 'Replace mode (from 0.8): erases what was there and draws something new. Also mark the hand or whatever holds it, and ask for 4 versions: results vary a lot.',
  'Contexto alrededor': 'Surrounding context', 'Texto legible (pantallas, carteles) sale como garabatos: SDXL no escribe bien.': 'Readable text (screens, signs) comes out as scribbles: SDXL cannot write well.',
  '1. ¿Hay sitio? Si no, amplía. 2. Marca dónde va. 3. Describe. Para ponerlo': '1. Is there room? If not, extend. 2. Mark where it goes. 3. Describe. To place it', 'detrás': 'behind',
  'de alguien, borra de la marca la silueta de quien está delante: todo lo marcado se redibuja.': 'someone, erase the silhouette of whoever is in front from the mark: everything marked is redrawn.',
  'Ampliar la imagen': 'Extend the image', 'Vuelve al tamaño original y limpia la marca': 'Goes back to the original size and clears the mark', 'Personaje nuevo': 'New character', 'Al lado': 'Beside', 'Al fondo': 'In the background',
  'Personas en total': 'People in total', 'Escena original': 'Original scene', 'Lo que ya se ve: masterpiece, best quality, woman with red hair, city street, night': 'What is already visible: masterpiece, best quality, woman with red hair, city street, night',
  'LoRAs de esta imagen': 'LoRAs of this image', '(mismo estilo)': '(same style)', 'LoRAs activas en Generar': 'LoRAs active in Generate', '(personaje nuevo)': '(new character)', 'Negativo': 'Negative',
  'Cuánto redibujar': 'How much to redraw', 'Versiones': 'Versions', 'Aplicar en la zona': 'Apply to the area',
  'No se pudo abrir la imagen.': 'Could not open the image.', 'Escribe qué quieres en la zona.': 'Write what you want in the area.', 'Marca la zona primero (rectángulo o pincel).': 'Mark the area first (rectangle or brush).', 'Zona: {0}': 'Area: {0}',
  'Demasiado ancha: amplía menos.': 'Too wide: extend less.', 'Describe al personaje nuevo.': 'Describe the new character.', 'Describe la escena original (lugar, luz, quién está).': 'Describe the original scene (place, light, who is there).',
  'Marca dónde va el personaje nuevo.': 'Mark where the new character goes.', 'Agregar: {0}': 'Add: {0}',

  // ---- job kinds, queue and cards
  'Transformar': 'Transform', 'Generar {0}': 'Generate {0}', 'Transformar {0}': 'Transform {0}', 'Refinar': 'Refine', 'Caras/manos': 'Faces/hands', 'Zona': 'Area', 'Personaje +': 'Character +', 'Subida': 'Upload',
  '{0} (de la imagen)': '{0} (from the image)', '{0} (de la pose)': '{0} (from the pose)', '{0} (de la pose) → {1}': '{0} (from the pose) → {1}',
  'ADetailer no instalado': 'ADetailer not installed', 'no aplica con imagen base (img2img)': 'does not apply with a base image (img2img)', 'Doble clic: volver a {0}': 'Double click: back to {0}', 'Avanzado restablecido.': 'Advanced settings reset.',
  'VAE guardado no encontrado: {0}. Usando Automático.': 'Saved VAE not found: {0}. Using Automatic.', 'API no activa. Agrega --api a COMMANDLINE_ARGS en webui-user.bat y reinicia.': 'API not enabled. Add --api to COMMANDLINE_ARGS in webui-user.bat and restart.',
  'No se pudo conectar con reForge: {0}': 'Could not connect to Forge: {0}', 'Conectado': 'Connected', 'Sin conexión': 'Offline', '{0} en proceso': '{0} in progress', 'Agregar a la cola': 'Add to queue', 'Agregar a la cola ({0})': 'Add to queue ({0})',
  'Sin conexión con la API de reForge.': 'No connection to the Forge API.', 'Sin conexión con la API.': 'No connection to the API.', 'Escribe un prompt primero.': 'Write a prompt first.',
  'Falta el modelo OpenPose de ControlNet: ejecuta descargar_pose.bat y reinicia.': 'The ControlNet OpenPose model is missing: run descargar_pose.bat and restart.',
  'Imagen {0} de {1} falló: {2}. Las {3} anteriores quedaron guardadas.': 'Image {0} of {1} failed: {2}. The previous {3} were saved.', 'Falló la imagen {0}; se guardaron {1}.': 'Image {0} failed; {1} were saved.', 'Falló la generación: {0}': 'Generation failed: {0}',
  'Forge Couple falló: imagen incompleta. Mira la consola de Forge.': 'Forge Couple failed: incomplete image. Check the Forge console.', 'En cola…': 'Queued…', 'Generando…': 'Generating…', 'Saltar': 'Skip', 'Saltar la imagen actual': 'Skip the current image',
  'Rehacer fallidas ({0})': 'Redo failed ({0})', 'Mismos ajustes y mapa, seeds nuevas: tantas como imágenes con Pose ✗': 'Same settings and map, new seeds: as many as images with Pose ✗',
  'Sigue al maniquí (cabezas en su lugar)': 'Follows the mannequin (heads in place)', 'Personaje {0}: no aparece donde está su maniquí': 'Character {0}: not where her mannequin is',
  'Personaje {0}: lejos de su maniquí': 'Character {0}: far from her mannequin', 'Personaje {0}: de frente donde el maniquí está de espaldas': 'Character {0}: facing the camera where the mannequin shows her back',
  '{0} cara(s) donde no hay maniquí': '{0} face(s) where there is no mannequin', 'Chequeo de pose: reinicia Forge para activarlo.': 'Pose check: restart Forge to enable it.',
  'Personaje {0}: solo {1} % visible': 'Character {0}: only {1} % visible', 'Casi tapado: suele salir en otro lugar. Genera varias y quédate con las Pose ✓.': 'Almost hidden: it often comes out elsewhere. Generate several and keep the Pose ✓ ones.',
  'Otra vez': 'Again', 'Repetir (seed nueva si era aleatoria)': 'Repeat (new seed if it was random)', 'Mismos ajustes, seeds nuevas': 'Same settings, new seeds', 'Cancelando… (se conserva lo ya generado)': 'Cancelling… (finished images are kept)', 'Cancelado, sin imágenes.': 'Cancelled, no images.',
  'Ver parámetros': 'View parameters', 'Falló': 'Failed', 'Cancelado': 'Cancelled', 'Sin imagen': 'No image', 'En cola desde': 'Queued at', 'Sí · fuerza {0}': 'Yes · strength {0}', 'x{0} · denoise {1} · {2} pasos': 'x{0} · denoise {1} · {2} steps', 'Sí': 'Yes',
  'Copiar seed': 'Copy seed', 'Seed copiada': 'Seed copied', 'Editar esta imagen (img2img)': 'Edit this image (img2img)', 'Crear un video desde esta imagen': 'Create a video from this image', 'Fijar seed': 'Lock seed', 'Usar esta seed en Generar': 'Use this seed in Generate', 'Seed fijada: {0}': 'Seed locked: {0}',
  'Refinar {0} → {1}': 'Refine {0} → {1}', 'Arreglar caras y manos': 'Fix faces and hands', 'Variación (cambio {0})': 'Variation (change {0})',

  // ---- models, VAE and LoRAs
  'Sin modelo': 'No model', 'Espera a que termine la generación actual.': 'Wait for the current generation to finish.', 'Cambiando a {0}…': 'Switching to {0}…', 'Modelo listo: {0}': 'Model ready: {0}', 'Error al cambiar modelo: {0}': 'Error switching model: {0}',
  'VAE: Automático': 'VAE: Automatic', 'VAE: Ninguno': 'VAE: None', 'Automático': 'Automatic', 'Ninguno': 'None',
  'Compatibilidad desconocida: la LoRA no trae datos de su modelo base.': 'Unknown compatibility: the LoRA has no data about its base model.', 'Compatibilidad desconocida: no se pudo leer el modelo activo.': 'Unknown compatibility: the active model could not be read.',
  'Incompatible: LoRA para {0}, modelo activo {1}.': 'Incompatible: LoRA for {0}, active model {1}.', 'Parcial: LoRA entrenada en {0}, modelo activo {1}. Carga, pero con menos fidelidad.': 'Partial: LoRA trained on {0}, active model {1}. It loads, but with less fidelity.',
  'Compatible: {0} (familia no confirmada).': 'Compatible: {0} (family not confirmed).', 'Buscando LoRAs y modelos nuevos…': 'Looking for new LoRAs and models…', '{0} modelo': '{0} model', '{0} modelos': '{0} models', 'Nuevos: {0}.': 'New: {0}.', 'Nuevos: {0}, {1}.': 'New: {0}, {1}.',
  'Sin archivos nuevos ({0} LoRAs, {1} modelos).': 'No new files ({0} LoRAs, {1} models).', 'Reiniciando server': 'Restarting server', 'Reiniciando server ({0} s, suele tardar ~1 min)': 'Restarting server ({0} s, usually takes ~1 min)', 'el server no volvió en 4 min (revisa extensions/sd-studio/server.log)': 'the server did not come back in 4 min (check extensions/sd-studio/server.log)',
  'Renombrar LoRA (vacío = nombre original)': 'Rename LoRA (empty = original name)', 'LoRA renombrada: {0}': 'LoRA renamed: {0}', 'Nombre original restaurado': 'Original name restored', 'No se pudo renombrar: {0}': 'Could not rename: {0}', 'Agregar LoRAs': 'Add LoRAs',
  'Artista': 'Artist', 'Estilo de un dibujante concreto': 'Style of a specific artist', 'Estética general, no ligada a un artista': 'General look, not tied to an artist', 'Cuerpo': 'Body', 'Figura / proporciones (con trigger)': 'Figure / proportions (with trigger)',
  'Se controla solo con el peso, sin trigger': 'Controlled by weight only, no trigger', 'Concepto / Pose': 'Concept / Pose', 'Acto, encuadre o efecto': 'Act, framing or effect', 'Personaje': 'Character', 'Personaje concreto': 'Specific character', 'Sin clasificar': 'Unsorted', 'Desconocida o sin revisar': 'Unknown or not reviewed',
  'Categoría propia': 'Custom category', 'Categoría automática restaurada': 'Automatic category restored', 'No se pudo guardar la categoría: {0}': 'Could not save the category: {0}', 'Clic para volver a la categoría automática': 'Click to go back to the automatic category', '+ Nueva categoría…': '+ New category…',
  'Nueva categoría (ej. Fondos, Ropa, Iluminación)': 'New category (e.g. Backgrounds, Clothes, Lighting)', 'Nombre demasiado largo (máx. 40)': 'Name too long (max. 40)',
  'Categoría: {0}': 'Category: {0}', '{0} → {1}': '{0} → {1}',
  '★ en favoritas': '★ added to favorites', 'quitada de favoritas': 'removed from favorites', '{0}: ★ en favoritas': '{0}: ★ added to favorites', '{0}: quitada de favoritas': '{0}: removed from favorites',
  '{0} ★ en favoritas': '{0} ★ added to favorites', '{0} quitada de favoritas': '{0} removed from favorites', 'No se pudo guardar la favorita: {0}': 'Could not save the favorite: {0}',
  '{0} · clic para renombrar': '{0} · click to rename', 'Fuerza exacta (-8 a 8)': 'Exact strength (-8 to 8)', 'Fuerza de la LoRA': 'LoRA strength', '★ {0} · en zona': '★ {0} · in area', 'Trigger aplicado solo en la zona de ADetailer': 'Trigger applied only in the ADetailer area',
  'Trigger en el prompt · clic para quitarlo': 'Trigger in the prompt · click to remove it', 'Trigger de la LoRA · clic para agregarlo': 'LoRA trigger · click to add it', 'Esta LoRA no tiene trigger conocido · clic para definirlo': 'This LoRA has no known trigger · click to set it', 'Agregar al prompt': 'Add to prompt',
  'Zona donde se aplica la LoRA (ADetailer)': 'Area where the LoRA is applied (ADetailer)', 'Toda la imagen': 'Whole image', 'Cara': 'Face', 'Manos': 'Hands', 'Todo': 'All', 'solo zona': 'area only',
  'Se aplica en toda la imagen y se refuerza en la zona · clic: solo zona': 'Applied to the whole image and reinforced in the area · click: area only', 'Se aplica solo en la zona · clic: también en toda la imagen': 'Applied only in the area · click: whole image too',
  'qué detectar: eyes, hair…': 'what to detect: eyes, hair…', 'Clases para YOLO-World (inglés, separadas por coma). Detección poco fiable en anime.': 'Classes for YOLO-World (English, comma separated). Unreliable on anime.', 'sin clase = no se aplica': 'no class = not applied',
  'Activa': 'Active', 'En uso': 'In use', 'Renombrar': 'Rename', 'Quitar de favoritas': 'Remove from favorites', 'Marcar como favorita': 'Mark as favorite', 'Categoría sugerida por el nombre · clic para elegir': 'Category suggested by the name · click to choose', 'Categoría · clic para cambiar': 'Category · click to change',
  '★ Favoritas': '★ Favorites', 'LoRAs marcadas con la estrella': 'LoRAs marked with the star', 'Sin resultados.': 'No results.', 'Compatibles': 'Compatible', 'Compatibles con el modelo activo ({0})': 'Compatible with the active model ({0})', 'No se pudo leer el modelo activo: se muestran todas.': 'Could not read the active model: showing all.', 'LoRAs SDXL: Illustrious, Noob, Pony…': 'SDXL LoRAs: Illustrious, Noob, Pony…', 'LoRAs para Anima': 'LoRAs for Anima', 'Cualquier base': 'Any base', 'Sin filtrar por arquitectura': 'No architecture filter', 'Sin LoRAs para esta arquitectura.': 'No LoRAs for this architecture.', 'No hay LoRAs en models/Lora.': 'There are no LoRAs in models/Lora.', 'Elegir modelo': 'Choose model', 'Elegir imagen base': 'Choose base image',
  'No hay imágenes en el historial.': 'There are no images in the history.', 'De mis creaciones': 'From my creations', 'Subida: {0}': 'Upload: {0}',
  'Demasiadas zonas de ADetailer: {0} (máximo {1}). Junta LoRAs en la misma zona o apaga Face fix.': 'Too many ADetailer areas: {0} (maximum {1}). Put LoRAs in the same area or turn off Face fix.',

  // ---- configs and parameters
  'Prompt cargado (ajustes sin cambios).': 'Prompt loaded (settings unchanged).', 'La imagen usa zonas libres de Forge Couple: se cargó el prompt completo, sin zonas.': 'The image uses free Forge Couple regions: the full prompt was loaded, without regions.',
  'LoRAs no encontradas: {0}': 'LoRAs not found: {0}', 'VAE no encontrado: {0}': 'VAE not found: {0}', 'Modelo no encontrado: {0}': 'Model not found: {0}', 'Guardar config': 'Save config', 'Incluir seed ({0})': 'Include seed ({0})', 'Config guardada: {0}': 'Config saved: {0}', 'No se pudo guardar: {0}': 'Could not save: {0}',
  'No se pudieron leer configs: {0}': 'Could not read configs: {0}', 'Cargar': 'Load', 'Config cargada: {0}': 'Config loaded: {0}', '¿Borrar la config "{0}"?': 'Delete the config "{0}"?', 'formato inválido': 'invalid format', '{0} configs importadas.': '{0} configs imported.', 'Import falló: {0}': 'Import failed: {0}',
  'Copiado': 'Copied', 'No se pudo copiar': 'Could not copy', 'Copiar': 'Copy', '{0} copiado': '{0} copied', 'Resultado': 'Result', 'Sin parámetros guardados.': 'No saved parameters.',
  'Hash modelo': 'Model hash', 'Hires escala': 'Hires scale', 'Hires pasos': 'Hires steps', 'Seed variación': 'Variation seed', 'Fuerza variación': 'Variation strength', 'ADetailer fuerza': 'ADetailer strength',
  'No se pudo leer la imagen.': 'Could not read the image.', 'Prompt y ajustes de la imagen cargados.': 'Prompt and settings of the image loaded.', 'Última: {0} ↺': 'Last: {0} ↺', 'Usar la seed de la última imagen': 'Use the seed of the last image', 'Parámetros enviados a Generar.': 'Parameters sent to Generate.',
  'Desde PNG Info': 'From PNG Info', 'Parámetros copiados': 'Parameters copied',

  // ---- referencia (ControlNet types)
  'Hasta cuándo guía': 'Guides until', 'Solo la pose': 'Pose only', 'Hasta el final': 'Until the end',
  'Mapa de referencia': 'Reference map', 'Abrir el mapa': 'Open the map', 'fin': 'end',
  'Parámetros y Referencia cargados.': 'Parameters and Reference loaded.',
  'Referencia': 'Reference', 'Pose': 'Pose', 'Profundidad': 'Depth', 'Líneas': 'Lines', 'Bordes': 'Edges', 'Es mi boceto': 'It is my sketch',
  'línea negra sobre fondo blanco: se usa tal cual, sin extraer líneas': 'black lines on white: used as is, no line extraction',
  'Imagen de referencia': 'Reference image', 'se copia la pose, el volumen o las líneas (según el tipo), no el personaje': 'copies the pose, volume or lines (depending on the type), not the character',
  'detectando…': 'detecting…', 'Fuerza de la referencia': 'Reference strength', 'falta el modelo (descargar_pose.bat)': 'model missing (descargar_pose.bat)',
  'Falta el modelo de "{0}": ejecuta descargar_pose.bat y reinicia el servidor.': 'The "{0}" model is missing: run descargar_pose.bat and restart the server.',
  'Falta el modelo ControlNet de "{0}": ejecuta descargar_pose.bat y reinicia.': 'The ControlNet "{0}" model is missing: run descargar_pose.bat and restart.',
  'Genera desde cero con tu prompt, copiando {0}.': 'Generates from scratch with your prompt, copying {0}.',
  'Genera desde cero: personaje de la imagen base + {0}. Describe al personaje en el prompt para ayudar.': 'Generates from scratch: base image character + {0}. Describing the character in the prompt helps.',
  'Transforma la imagen base guiada por {0}. Usa "Cambiar pose" o sube "Cuánto cambiar" para que cambie más.': 'Transforms the base image guided by {0}. Use "Change pose" or raise "How much to change" for a bigger change.',
  'Un solo personaje con el cuerpo visible. Con dos cuerpos juntos el esqueleto se rompe: usa Profundidad.': 'One character with the body visible. With two bodies together the skeleton breaks: use Depth.',
  'Parejas, interacción, escorzos, encuadre exacto. Copia siluetas (cuernos, cola, pelo largo) pero no ropa ni colores.': 'Couples, interaction, foreshortening, exact framing. Copies silhouettes (horns, tail, long hair) but not clothes or colors.',
  'Bocetos o line art. Más fiel que Profundidad; desde 0.7 copia también la ropa y los globos de texto.': 'Sketches or line art. More faithful than Depth; from 0.7 it also copies clothes and speech bubbles.',
  'Calco casi total (ropa, accesorios, texto). Para fondos u objetos, o para recolorear una imagen.': 'Near-total trace (clothes, accessories, text). For backgrounds or objects, or to recolor an image.',
  'esta pose': 'this pose', 'el volumen y encuadre de esta imagen': 'the volume and framing of this image', 'las líneas de esta imagen': 'the lines of this image', 'los bordes de esta imagen': 'the edges of this image',
  // ---- reference map editor
  'editado': 'edited', 'Editar mapa': 'Edit map', 'Restaurar mapa': 'Restore map', 'Vuelve al mapa detectado': 'Back to the detected map',
  'Borra del mapa lo que no quieras copiar (cuernos, cola, pelo…)': 'Erase from the map what you do not want copied (horns, tail, hair…)',
  'Pinta fondo negro (B)': 'Paints black background (B)', '◌ Borrar': '◌ Erase', '● Tono': '● Tone', 'Ver referencia': 'Show reference',
  'Pinta el gris elegido (T). Alt+clic en el mapa toma el gris': 'Paints the picked gray (T). Alt+click on the map picks the gray',
  'Gris de Tono: Alt+clic en el mapa para tomarlo': 'Tone gray: Alt+click on the map to pick it', 'Limpiar cambios': 'Clear changes', 'Usar este mapa': 'Use this map',
  // ---- Maniquí 3D, pose bank, mirror / crop
  'Maniquí 3D': '3D mannequin', 'la pose y la cámara de este maniquí': 'the pose and camera of this mannequin',
  'Solo Anima. Mapa de maniquíes 3D (Banco o Escena 3D). La cámara la manda el mapa: pedir otro ángulo en el prompt no sirve.': 'Anima only. 3D mannequin map (Bank or 3D Scene). The map sets the camera: asking for another angle in the prompt does not work.',
  'o elegir del banco de poses (Anima)': 'or pick from the pose bank (Anima)', 'Banco de poses': 'Pose bank', 'Dúo / grupo': 'Duo / group', 'Solo': 'Solo',
  'Filtrar por acto': 'Filter by act', 'Todos los actos ({0})': 'All acts ({0})', '{0} poses': '{0} poses',
  '⬚ Recortar': '⬚ Crop', '⇋ Espejar': '⇋ Mirror',
  'Arrastra un rectángulo: el mapa se recorta a ese encuadre (C)': 'Drag a rectangle: the map is cropped to that framing (C)',
  'Espeja el mapa: misma pose vista desde el lado opuesto (F)': 'Mirrors the map: same pose seen from the opposite side (F)',
  'Recorte demasiado chico.': 'Crop too small.', 'No se pudo cargar la pose: {0}': 'Could not load the pose: {0}',
  '"{0}" no tiene modelo LLLite para Anima en models/ControlNet (ver docs/DEPENDENCIAS_EXTENSIONES.md).': '"{0}" has no LLLite model for Anima in models/ControlNet (see docs/DEPENDENCIAS_EXTENSIONES.md).',
  'Negro = fondo: lo que pintes con': 'Black = background: what you paint with',
  'no se copia. Quita cuernos, cola, alas, pelo largo, texto… y deja solo el cuerpo.': 'is not copied. Remove horns, tail, wings, long hair, text… and keep only the body.',
  'En Profundidad, más claro = más cerca. Si al borrar queda un hueco sobre el cuerpo (pelo que tapaba el hombro), rellénalo con': 'In Depth, lighter = closer. If erasing leaves a hole over the body (hair that covered the shoulder), fill it with',
  ': Alt+clic en el cuerpo de al lado para tomar su gris.': ': Alt+click on the body next to it to pick its gray.',
  'Borrar el pelo deja la cabeza "calva" en el mapa: describe el peinado en el prompt.': 'Erasing the hair leaves a "bald" head on the map: describe the hairstyle in the prompt.',
  'No se pudo abrir el mapa.': 'Could not open the map.',
  // ---- Escena 3D (pose3d.js)
  'o armar la pose en la Escena 3D (Anima)': 'or build the pose in the 3D Scene (Anima)', 'Escena 3D': '3D Scene',
  'Vuelve a abrir la escena 3D de este mapa para cambiar pose o cámara': 'Reopens the 3D scene of this map to change the pose or camera',
  'Separar personas (regional)': 'Separate people (regional)',
  'experimental · segunda unidad anima_regional con un color plano por persona (0.8, hasta el 30 % de los pasos)': 'experimental · second anima_regional unit with one flat colour per person (0.8, up to 30 % of the steps)',
  '+ Mujer': '+ Woman', '+ Hombre': '+ Man', 'Agregar maniquí femenino': 'Add a female mannequin', 'Agregar maniquí masculino': 'Add a male mannequin',
  'Posar': 'Pose', 'Mover': 'Move', 'Girar': 'Turn',
  'Clic en una articulación (punto) y gira con el gizmo (P)': 'Click a joint (dot) and rotate it with the gizmo (P)',
  'Mueve al personaje elegido (M)': 'Moves the selected character (M)', 'Gira al personaje elegido (R)': 'Turns the selected character (R)',
  'Proporción de la imagen (= encuadre del mapa)': 'Image aspect ratio (= map framing)',
  'Inclina la cámara (plano holandés): horizonte torcido = más dinamismo': 'Tilt the camera (dutch angle): a crooked horizon = more dynamism', 'Giro': 'Roll',
  'Escalar': 'Scale',
  'Tres cuartos, 40° hacia la izquierda': 'Three-quarter view, 40° to the left', '¾ izq.': '¾ left',
  'Tres cuartos, 40° hacia la derecha': 'Three-quarter view, 40° to the right', '¾ der.': '¾ right',
  'Contrapicado extremo: cámara casi en el piso mirando hacia arriba': "Worm's-eye: camera almost on the floor looking up", 'Gusano': "Worm's-eye",
  'Desde los ojos del personaje elegido mirando al otro (primera persona)': "From the selected character's eyes looking at the other (first person)",
  'Por encima del hombro del personaje elegido mirando al otro': "Over the selected character's shoulder looking at the other", 'Hombro': 'Shoulder',
  'Lente: cambia la perspectiva manteniendo el encuadre (24 mm deforma y acerca, 85 mm aplana)': 'Lens: changes the perspective keeping the framing (24 mm distorts, 85 mm flattens)', 'Lente…': 'Lens…',
  '8 tomas de la misma escena con ángulo, altura, giro y lente distintos para elegir una': '8 shots of the same scene with different angle, height, roll and lens to pick one', 'Variar cámara': 'Vary camera',
  'Guía de tercios: ubica a los personajes fuera del centro (no sale en el mapa)': 'Rule-of-thirds guide: place characters off-centre (not in the map)', 'Tercios': 'Thirds',
  'Rompe la simetría: desfasa izquierda y derecha, ladea la cabeza y hace contrapposto. Cada clic da otra variante de la misma pose': 'Breaks symmetry: offsets left and right, tilts the head and adds contrapposto. Each click gives another variant of the same pose', 'Naturalizar': 'Naturalize',
  'Dedos del maniquí: salen en el mapa (el adaptador 3D se entrenó con dedos)': 'Mannequin fingers: they show in the map (the 3D adapter was trained with fingers)', 'Cerrar: 0 = abierta, 1 = el preset': 'Close: 0 = open, 1 = the preset',
  'Plana (sin preset)': 'Flat (no preset)', 'Abierta': 'Open', 'Relajada': 'Relaxed', 'Puño': 'Fist', 'Señalar': 'Point', 'Paz (V)': 'Peace (V)', 'Pulgar arriba': 'Thumbs up', 'Agarrar': 'Grip', 'Pinza': 'Pinch',
  'Arrastra una mano o un pie (punto naranja) y el brazo o la pierna lo siguen (I)': 'Drag a hand or foot (orange dot) and the arm or leg follows (I)', 'Alcanzar': 'Reach',
  'Tamaño de la cabeza (más grande = proporción anime)': 'Head size (bigger = anime proportions)', 'Hombros': 'Shoulders', 'Piernas': 'Legs',
  'Guarda la pose de este personaje (con manos) en "Mías" del menú de poses': 'Saves this character\'s pose (with hands) under "Mine" in the pose menu', 'Guardar pose': 'Save pose',
  'Borra una pose de "Mías"': 'Deletes a pose from "Mine"', 'Borrar pose': 'Delete pose', 'Mías': 'Mine', 'Nombre de la pose:': 'Pose name:',
  'Reinicia Forge para activar "Mis poses".': 'Restart Forge to enable "My poses".', 'No hay poses guardadas.': 'No saved poses.', 'No se pudo guardar la pose.': 'Could not save the pose.',
  'Vistas de cámara guardadas en esta escena': 'Camera views saved in this scene', 'Guarda la cámara actual (posición, lente y giro) como vista de esta escena': 'Saves the current camera (position, lens and roll) as a view of this scene', '+ Vista': '+ View',
  'Borra la vista elegida': 'Deletes the chosen view', 'Vistas…': 'Views…', 'Sin vistas': 'No views', 'Nombre de la vista:': 'View name:',
  'Descarga el mapa, el regional, la profundidad, una máscara por personaje y el OpenPose (PNG + JSON) para otros ControlNet': 'Downloads the map, regional, depth, one mask per character and the OpenPose (PNG + JSON) for other ControlNets', 'Exportar': 'Export',
  'Utilería': 'Props', 'Quitar objeto': 'Remove prop', 'Agregar objeto…': 'Add prop…',
  'Piezas': 'Pieces', 'Agregar pieza…': 'Add piece…', 'Pene': 'Penis', 'Dildo': 'Dildo', 'Pechos': 'Breasts', 'Pegada a': 'Attached to',
  'Hueso que la mueve al posar': 'Bone that moves it when posing', 'Sale en el mapa': 'In the map', 'Quitar pieza': 'Remove piece',
  'Apagado: queda como guía translúcida y no sale en el mapa (nómbrala en el prompt)': 'Off: it stays as a translucent guide and is not in the map (name it in the prompt)',
  'Largo': 'Length', 'Grosor': 'Thickness', 'Curva': 'Curve', 'Separación': 'Spacing', 'Caída': 'Sag',
  'Siguen la pose del hueso al que están pegadas y salen en el mapa con el color de su personaje. Clic en una (en Mover, Girar o Escalar) para elegirla.': 'They follow the pose of the bone they are attached to and appear in the map in their character\'s colour. Click one (in Move, Turn or Scale) to select it.',
  'Escala el objeto de utilería o la pieza elegida (S)': 'Scales the selected prop or piece (S)',
  'Objetos para apoyar y ubicar cuerpos. No salen en el mapa: nómbralos en el prompt. Clic en uno (en Mover, Girar o Escalar) para elegirlo.': 'Objects to lean and place bodies on. They are not in the map: name them in the prompt. Click one (in Move, Turn or Scale) to select it.',
  'Cama': 'Bed', 'Pared': 'Wall', 'Silla': 'Chair', 'Mesa / mostrador': 'Table / counter', 'Escalón / banco': 'Step / bench',
  'De pie, contrapposto': 'Standing, contrapposto', 'Caminando (paso)': 'Walking (stride)', 'Apoyada en la pared': 'Leaning on a wall',
  'Una rodilla en el piso': 'One knee down', 'Sentada, una rodilla arriba': 'Sitting, one knee up', 'Acostada de costado': 'Lying on the side',
  'Cámara': 'Camera', 'Frente': 'Front', 'Costado': 'Side', 'Atrás': 'Back', 'Arriba': 'Above', 'Abajo': 'Below', 'Cenital': 'Top-down',
  'Encuadrar': 'Frame', 'Encuadra a todos': 'Frames everybody',
  'arrastrar = orbitar · rueda = zoom · clic derecho = desplazar': 'drag = orbit · wheel = zoom · right click = pan',
  'Pose del personaje': 'Character pose', 'Aplicar una pose…': 'Apply a pose…',
  '⇋ Espejar pose': '⇋ Mirror pose', 'Intercambia izquierda y derecha de la pose': 'Swaps left and right of the pose', 'Pose inicial': 'Initial pose',
  'Altura': 'Height', 'Caderas y muslos': 'Hips and thighs', 'Articulación': 'Joint', 'reiniciar': 'reset',
  'Doblar': 'Bend', 'Torcer': 'Twist', 'Separar': 'Spread',
  '+ = hacia adelante (el codo se dobla con +, la rodilla con −)': '+ = forward (the elbow bends with +, the knee with −)',
  '+ = alejar del cuerpo (brazo arriba/afuera, pierna afuera)': '+ = away from the body (arm up/out, leg out)',
  'Escenas guardadas': 'Saved scenes', 'Borrar la escena elegida': 'Delete the selected scene', 'nombre de la escena': 'scene name',
  'La cámara del mapa es la de esta vista: el prompt no la cambia. Describe en el prompt quién es cada personaje, la ropa y el acto.': 'The map camera is this view: the prompt does not change it. Describe in the prompt who each character is, the clothes and the act.',
  'Ver mapa': 'View map', 'Ocultar mapa': 'Hide map', 'Muestra el mapa tal como lo recibe el modelo': 'Shows the map as the model receives it',
  '8 ángulos': '8 angles', 'Fotografía la escena desde 8 ángulos alrededor (misma altura y distancia) para elegir uno': 'Photographs the scene from 8 angles around it (same height and distance) to pick one',
  'Usar este mapa': 'Use this map', 'actual': 'current', '(ninguna)': '(none)', '(servidor sin rutas: reinicia Forge)': '(server without routes: restart Forge)',
  'Agrega un maniquí con': 'Add a mannequin with', 'Agrega al menos un maniquí.': 'Add at least one mannequin.', 'Ponle un nombre a la escena.': 'Give the scene a name.',
  'No se pudo guardar: {0}': 'Could not save: {0}', 'Escena guardada.': 'Scene saved.', 'No se pudo abrir la escena.': 'Could not open the scene.',
  '¿Borrar la escena "{0}"?': 'Delete the scene "{0}"?', 'No se pudo cargar la Escena 3D: {0}': 'Could not load the 3D Scene: {0}',
  'La Escena 3D todavía está cargando; prueba de nuevo en un momento.': 'The 3D Scene is still loading; try again in a moment.',
  'Mujer {0}': 'Woman {0}', 'Hombre {0}': 'Man {0}',
  'Propias': 'Own', 'Poses armadas en la Escena 3D y probadas': 'Poses built in the 3D Scene and tested',
  'De pie': 'Standing', 'Brazos en cruz (T)': 'Arms out (T)', 'Sentada en el piso': 'Sitting on the floor', 'De rodillas': 'Kneeling',
  'En cuatro patas': 'On all fours', 'Acostada boca arriba': 'Lying on the back', 'Acostada boca abajo': 'Lying face down', 'En cuclillas': 'Squatting',
  'Cadera': 'Hips', 'Columna baja': 'Lower spine', 'Columna media': 'Mid spine', 'Pecho': 'Chest', 'Cuello': 'Neck', 'Cabeza': 'Head',
  'Hombro izq.': 'Left shoulder', 'Brazo izq.': 'Left upper arm', 'Antebrazo izq.': 'Left forearm', 'Mano izq.': 'Left hand',
  'Hombro der.': 'Right shoulder', 'Brazo der.': 'Right upper arm', 'Antebrazo der.': 'Right forearm', 'Mano der.': 'Right hand',
  'Muslo izq.': 'Left thigh', 'Pierna izq.': 'Left shin', 'Pie izq.': 'Left foot', 'Muslo der.': 'Right thigh', 'Pierna der.': 'Right shin', 'Pie der.': 'Right foot',
  // ---- pose
  'no se detectó a nadie': 'nobody was detected', 'no se pudo detectar': 'detection failed', 'ControlNet no está activo en el servidor.': 'ControlNet is not active on the server.', 'Falta el modelo OpenPose: ejecuta descargar_pose.bat y reinicia el servidor.': 'The OpenPose model is missing: run descargar_pose.bat and restart the server.',
  'falta modelo IP-Adapter SDXL (descargar_pose.bat)': 'missing IP-Adapter SDXL model (descargar_pose.bat)', 'Genera desde cero con tu prompt, copiando esta pose.': 'Generates from scratch with your prompt, copying this pose.',
  'Genera desde cero: personaje de la imagen base + esta pose. Describe al personaje en el prompt para ayudar.': 'Generates from scratch: base image character + this pose. Describing the character in the prompt helps.',
  'Transforma la imagen base guiada por esta pose. Usa "Cambiar pose" o sube "Cuánto cambiar" para que la pose cambie.': 'Transforms the base image guided by this pose. Use "Change pose" or raise "How much to change" so the pose changes.',

  // ---- characters and LoRA info
  'Todos': 'All', 'No encontré el LoRA de {0}': 'LoRA of {0} not found', 'No hay checkpoint {0}: sigue el actual': 'No {0} checkpoint: keeping the current one', 'Personaje: {0}': 'Character: {0}', 'LoRA no encontrado en models/Lora': 'LoRA not found in models/Lora',
  'Elegir': 'Choose', 'Personajes': 'Characters', 'Cerrar': 'Close', 'Buscar personaje, grupo o base…': 'Search character, group or base…', 'Cargando personajes…': 'Loading characters…', 'sin LoRA': 'no LoRA',
  'definido por vos': 'set by you', 'del personaje': 'from the character', 'detectado de la metadata': 'detected from the metadata', 'adivinado del título': 'guessed from the title', 'adivinado del nombre del archivo': 'guessed from the file name', 'sin trigger': 'no trigger',
  'palabra que activa la LoRA': 'word that activates the LoRA', 'Insertar': 'Insert', 'Agregar el trigger al inicio del prompt': 'Add the trigger at the start of the prompt', 'Usar este texto como trigger de la LoRA': 'Use this text as the LoRA trigger', 'Sin trigger': 'No trigger',
  'Esta LoRA no usa trigger (p.ej. sliders)': 'This LoRA uses no trigger (e.g. sliders)', 'Restaurar auto': 'Restore auto', 'Borrar lo guardado y volver a la detección automática': 'Delete what was saved and go back to automatic detection', 'Agregado al prompt': 'Added to the prompt', 'No se pudo guardar el trigger: {0}': 'Could not save the trigger: {0}',
  'Escribí el trigger o usá "Sin trigger".': 'Write the trigger or use "No trigger".', 'Trigger guardado: {0}': 'Trigger saved: {0}', 'Marcada sin trigger': 'Marked as having no trigger', 'Trigger automático restaurado': 'Automatic trigger restored', 'Sin info de {0}: {1}': 'No info about {0}: {1}',
  'Origen de las palabras: {0}': 'Source of the keywords: {0}', 'metadata del archivo': 'file metadata', 'búsqueda en línea': 'online search', 'título del entrenamiento': 'training title', 'nombre del archivo': 'file name', 'sin datos': 'no data', 'ver fuente': 'view source', 'Agregado: {0}': 'Added: {0}',
  'Palabras clave del entrenamiento': 'Training keywords', 'Insertar en el prompt': 'Insert into the prompt', 'Base (en casi todas las imágenes de entrenamiento)': 'Base (in almost every training image)', 'insertar todas': 'insert all', 'Base agregada al prompt': 'Base added to the prompt', 'Apariencia del dataset ({0})': 'Dataset appearance ({0})',
  'Este LoRA no trae ss_tag_frequency (metadata de entrenamiento). Probá con el trigger o buscá el modelo en Civitai.': 'This LoRA has no ss_tag_frequency (training metadata). Try the trigger or search for the model on Civitai.', 'Quitar LoRA': 'Remove LoRA', 'Agregar LoRA': 'Add LoRA', 'LoRA quitada': 'LoRA removed', 'LoRA agregada': 'LoRA added',
  'Insertar tag <lora:…>': 'Insert <lora:…> tag', 'Escribe el tag en el prompt (si además está la chip activa, se duplica)': 'Writes the tag into the prompt (duplicated if the chip is also active)', 'Tag insertado en el prompt': 'Tag inserted into the prompt', 'Buscar en Civitai': 'Search on Civitai', 'Copiar palabras': 'Copy keywords',
  'Eliminar…': 'Delete…', 'Borra el archivo .safetensors del disco (pide confirmación)': 'Deletes the .safetensors file from disk (asks for confirmation)', 'Palabras clave del LoRA': 'LoRA keywords', 'palabras clave': 'keywords', 'Eliminar LoRA': 'Delete LoRA', 'Se va a borrar el archivo del disco. No se puede deshacer.': 'The file will be deleted from disk. This cannot be undone.',
  'Eliminar definitivamente': 'Delete permanently', 'Eliminando…': 'Deleting…', 'LoRA eliminada: {0}': 'LoRA deleted: {0}', 'No se pudo eliminar: {0}': 'Could not delete: {0}',

  // ---- memory and cloud
  'Descarga el modelo de la RAM. La proxima generacion recarga (~15-30 s)': 'Unloads the model from RAM. The next generation reloads it (~15-30 s)', 'Liberar': 'Free up', 'Liberar memoria? Se descarga el modelo de la RAM/VRAM y la proxima generacion tarda ~15-30 s mas en cargar.': 'Free memory? The model is unloaded from RAM/VRAM and the next generation takes ~15-30 s longer to load.',
  'Memoria liberada: {0} MB': 'Memory freed: {0} MB', 'Memoria liberada': 'Memory freed', 'No se pudo liberar: {0}': 'Could not free memory: {0}', 'Google Drive: lo que ya subiste y subida automatica': 'Google Drive: your uploads and automatic upload', 'Nube': 'Cloud', 'Nube · Google Drive': 'Cloud · Google Drive', 'Difuminar NSFW': 'Blur NSFW', 'Subir ahora': 'Upload now',
  '⚠ remoto {0} no responde': '⚠ remote {0} not responding', 'conectado': 'connected', '{0} pendiente(s)': '{0} pending', 'subiendo…': 'uploading…', 'última subida: {0} archivo(s)': 'last upload: {0} file(s)', 'Drive no disponible: {0}': 'Drive not available: {0}', 'No hay imagenes en esta carpeta.': 'There are no images in this folder.', 'No pude listar Drive: {0}': 'Could not list Drive: {0}',
  'Quitar marca NSFW': 'Remove NSFW mark', 'Marcar como NSFW': 'Mark as NSFW', 'NSFW desmarcado': 'NSFW mark removed', 'Marcado como NSFW': 'Marked as NSFW', 'No se pudo marcar: {0}': 'Could not mark: {0}', 'Borrar local y en Drive': 'Delete locally and on Drive', '¿Borrar "{0}"?': 'Delete "{0}"?',
  'Se elimina del Google Drive y también el archivo local.': 'It is deleted from Google Drive and the local file is deleted too.', 'No se puede deshacer.': 'This cannot be undone.', 'Borrada: {0} (local: {1})': 'Deleted: {0} (local: {1})', 'No se pudo borrar: {0}': 'Could not delete: {0}',
  'Difuminado NSFW: {0}': 'NSFW blur: {0}', 'activado': 'on', 'desactivado': 'off', 'activada': 'on', 'desactivada': 'off', 'No se pudo cambiar el difuminado: {0}': 'Could not change the blur: {0}', 'Subiendo lo nuevo a Drive…': 'Uploading new files to Drive…', 'Drive: {0} archivo(s) subidos': 'Drive: {0} file(s) uploaded', 'La subida sigue en segundo plano': 'The upload continues in the background',
  'No se pudo subir: {0}': 'Could not upload: {0}', 'Subida automatica: {0}': 'Automatic upload: {0}', 'No se pudo cambiar el modo automatico: {0}': 'Could not change automatic mode: {0}',

  // ---- characters by region (couple.js)
  'Personajes por zona: escribe la escena en el prompt principal.': 'Characters by region: write the scene in the main prompt.', 'Personajes por zona: la zona {0} está vacía.': 'Characters by region: region {0} is empty.', 'Personajes por zona no funciona con "Mantener personaje" (IP-Adapter). Apaga uno de los dos.': 'Characters by region does not work with "Keep character" (IP-Adapter). Turn one of them off.',
  'cada personaje en su parte de la imagen, sin mezclar rasgos': 'each character in their part of the image, without mixing traits', 'falta la extensión sd-forge-couple': 'the sd-forge-couple extension is missing', 'Falta la extensión sd-forge-couple.': 'The sd-forge-couple extension is missing.', 'Escena (común a todos)': 'Scene (shared by all)',
  'Cajas': 'Boxes', 'Siluetas 3D': '3D silhouettes', 'Separación de cuerpos': 'Body separation', 'Más contacto': 'More contact', 'Menos fusión': 'Less fusion',
  'Cajas: cada zona es una franja de la imagen (Forge Couple).': 'Boxes: each region is a strip of the image (Forge Couple).',
  'Siluetas 3D (solo Anima): usa el mapa regional de la Escena 3D; zonas en orden izquierda → derecha.': '3D silhouettes (Anima only): uses the Escena 3D regional map; regions in left → right order.',
  'Siluetas 3D (solo Anima): usa el mapa regional de la Escena 3D; zonas en orden arriba → abajo.': '3D silhouettes (Anima only): uses the Escena 3D regional map; regions in top → bottom order.',
  'Siluetas 3D solo funciona con modelos Anima.': '3D silhouettes only work with Anima models.',
  'Siluetas 3D necesita una Referencia de la Escena 3D (usa su mapa regional).': '3D silhouettes need an Escena 3D Reference (it uses its regional map).',
  'Zona {0}': 'Region {0}', 'izquierda': 'left', 'derecha': 'right', 'arriba': 'top', 'abajo': 'bottom', 'Solo este personaje: red hair, violet eyes, black dress, smug': 'Only this character: red hair, violet eyes, black dress, smug', 'Arrastra para cambiar el tamaño': 'Drag to resize',
  'Hace falta: escena BREAK personaje 1 BREAK personaje 2.': 'Required: scene BREAK character 1 BREAK character 2.', 'Prompt repartido. Revisa las zonas.': 'Prompt split. Check the regions.', 'Sin poner': 'Not placed', 'Escena': 'Scene', 'Mueve las palabras clave a esa zona. La LoRA sigue actuando en toda la imagen.': 'Moves the keywords to that region. The LoRA still acts on the whole image.', 'Trigger en': 'Trigger in',

  // ---- server messages (scripts/*.py)
  'LoRA no encontrada': 'LoRA not found', 'nombre de categoria demasiado largo (max {0})': 'category name too long (max {0})', 'falta confirm=true': 'confirm=true is missing', 'ruta fuera de models/Lora o extension no permitida': 'path outside models/Lora or extension not allowed', 'no se pudo borrar: {0}': 'could not delete: {0}', 'no se pudo descargar el modelo: {0}': 'could not unload the model: {0}',
  'rclone fallo': 'rclone failed', 'rclone no encontrado': 'rclone not found', 'timeout de rclone': 'rclone timeout', 'path invalido': 'invalid path', 'nombre invalido': 'invalid name', 'no existe': 'does not exist', 'no encontrado': 'not found', 'no pude generar la miniatura': 'could not create the thumbnail',
};

/** Keys with {n}, longest literal first so the most specific one wins. */
const EN_PATTERNS = Object.keys(EN).filter((k) => /\{\d\}/.test(k))
  .sort((a, b) => b.replace(/\{\d\}/g, '').length - a.replace(/\{\d\}/g, '').length)
  .map((k) => [new RegExp('^' + k.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\d\}/g, '([^]+?)') + '$'), EN[k]]);

/**
 * Translate one UI text to the active language.
 * Order: exact entry, entry with placeholders, then line by line / " · " pieces.
 * @param {string} s  Spanish text (surrounding spaces are kept)
 * @returns {string} the translation, or `s` itself when there is none
 */
function tr(s) {
  if (LANG === 'es' || !s) return s;
  const core = s.trim(); if (!core || core.length > 600) return s;
  const key = core.replace(/\s+/g, ' ');
  const done = (t) => s.replace(core, () => t);
  if (Object.hasOwn(EN, key)) return done(EN[key]);
  if (core.includes('\n')) return done(core.split('\n').map(tr).join('\n'));
  for (const [re, en] of EN_PATTERNS) {
    const m = re.exec(key);
    if (m) return done(en.replace(/\{(\d)\}/g, (_, i) => tr(m[+i + 1])));
  }
  if (/(^|\s)· /.test(core)) return done(core.split('· ').map(tr).join('· '));
  return s;
}

if (LANG === 'en') (function observeUI() {
  const ATTRS = ['title', 'placeholder', 'aria-label'];
  // User content: prompts in the parameter list and in the comparer table.
  const SKIP = 'textarea, script, style, dd.big, td, .file, [data-no-i18n]';
  const text = (n) => {
    if (!n.parentElement || n.parentElement.closest(SKIP)) return;
    const t = tr(n.data); if (t !== n.data) n.data = t;
  };
  const attrs = (e) => ATTRS.forEach((a) => {
    const v = e.getAttribute(a); if (!v) return;
    const t = tr(v); if (t !== v) e.setAttribute(a, t);
  });
  const walk = (n) => {
    if (n.nodeType === 3) { text(n); return; }
    if (n.nodeType !== 1) return;
    attrs(n); n.childNodes.forEach(walk);
  };
  document.documentElement.lang = 'en';
  walk(document.body);
  new MutationObserver((list) => list.forEach((m) => {
    if (m.type === 'childList') m.addedNodes.forEach(walk);
    else if (m.type === 'characterData') text(m.target);
    else attrs(m.target);
  })).observe(document.body, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: ATTRS });
  const ask = window.confirm.bind(window);
  window.confirm = (msg) => ask(tr(String(msg)));
})();

/** Sidebar button: switch language. Reloads the page, so a running queue asks first. */
document.getElementById('lang-btn').onclick = () => {
  const jobs = typeof S !== 'undefined' && (S.running || S.queue.length);
  if (jobs && !window.confirm(LANG === 'es' ? 'Hay generaciones en curso: al recargar se pierde la cola. ¿Cambiar de idioma?' : 'There are generations in progress: reloading drops the queue. Switch language?')) return;
  try { localStorage.setItem('studio.lang', JSON.stringify(LANG === 'es' ? 'en' : 'es')); } catch { /* storage unavailable */ }
  location.reload();
};
