/* SD Studio - Forge Couple (extensions/sd-forge-couple): different prompts for different image regions.
 *
 *  - "Personajes por zona" (Generar): the main prompt is the scene; each column/row has its own character.
 *  - "Agregar personaje" (zone editor): inpaint a new character into an existing image.
 *
 * Loaded BEFORE studio.js (which boots itself at the end): nothing here may touch the DOM or studio.js
 * globals ($, S, toast...) at load time, only inside functions.
 * User guide: docs/TUTORIAL_PERSONAJES.md. Payload reference: docs/FORGE_API.md.
 */

/* ======================================================================= shared helpers */
/** Person-count tags ("2girls", "1boy", "solo"...), with or without emphasis. */
const COUNT_TAG = /^\(*\s*(solo|\d\+?(girls?|boys?|others?)|multiple (girls|boys))(:[\d.]+)?\s*\)*$/i;
/** Framing tags: they describe the original shot and cut the legs of a character added in the background. */
const FRAMING_TAG = /^\(*\s*(cowboy shot|upper body|lower body|portrait|close-up|full body|solo focus|on (left|right) side of image)(:[\d.]+)?\s*\)*$/i;
/** Quality / age tags of the scene that the added character must share. */
const QUALITY_TAG = /^\(*\s*(masterpiece|(best|amazing|high|good) quality|very aesthetic|aesthetic|absurdres|highres|newest|recent|score_\w+|adults?|mature( female| male)?)(:[\d.]+)?\s*\)*$/i;
/** Negative tags that would forbid a second person. */
const NO_PEOPLE_TAG = /^\(*\s*(\d\+?(girls?|boys?)|multiple (girls|boys)|extra people|crowd|person|people)(:[\d.]+)?\s*\)*$/i;

const coupleTags = (text) => String(text || '').split(/[,\n]/).map((s) => s.trim()).filter(Boolean);
const joinTags = (...parts) => parts.map((p) => String(p || '').trim().replace(/^,\s*|\s*,$/g, '')).filter(Boolean).join(', ');
/** One line: the extension uses "\n" to separate regions, so user newlines become commas. */
const coupleFlat = (text) => joinTags(...String(text || '').split(/\n+/));

/**
 * alwayson_scripts entry of Forge Couple, always in "Advanced" mode (list of boxes).
 * @param {number[][]} mapping  one [x1, x2, y1, y2, weight] per prompt line (0-1). Together they must
 *   cover the whole image, so the first one is always the full image.
 * Args: enable, disable_hr, mode, separator ('' = newline), direction, background, background_weight,
 * mapping, common_parser, common_debug, def_in_prompt, then 6 Tile args (unused).
 */
function coupleScript(mapping) {
  // disable_hr false: the regions also apply in the hires pass (RTX 4050 6 GB: no OOM, about +10 % time).
  return { 'forge couple': { args: [true, false, 'Advanced', '', 'Horizontal', 'None', 0.5, mapping, 'off', false, true, null, null, null, null, null, null] } };
}

/**
 * alwayson_scripts entry of Anima Separation (extensions/sd-forge-anima-separation), the "Siluetas 3D" method.
 * Instead of boxes it uses the Escena 3D regional map (one flat colour per person): each person's pixels only read
 * their own region text, and early in the sampling the bodies do not mix (fewer fused bodies in contact poses).
 * @param {string} regional  regional map as data URL (S.pose.regional or the record's ref3d.regional)
 * @param {'cols'|'rows'} dir  regions are matched to the people left to right (cols) or top to bottom (rows)
 * @param {number} self  body separation strength (0-1)
 * Args: enabled, regional, colors, masks, self_strength, self_until, self_blocks, cross_strength, cross_mode,
 * contact_mix, encoder_mask, uncond_self. See docs/FORGE_API.md.
 */
function sepScript(regional, dir, self) {
  return { 'anima separation': { args: [true, regional, dir === 'rows' ? 'auto-tb' : 'auto-lr', '', self, 0.1, 'all', 1, 'block', 0, false, true] } };
}

/* ======================================================================= Personajes por zona: data */
const COUPLE_BG = 0.3; // scene weight: tested with the scene repeated in every region
const SEP_SELF = 0.85; // Siluetas 3D: default body separation (Region Genie default)
const coupleDefault = () => ({ on: false, method: 'couple', dir: 'cols', sizes: [0.5, 0.5], regions: [{ prompt: '' }, { prompt: '' }], bg: COUPLE_BG, self: SEP_SELF });
/** True when the snapshot uses the "Siluetas 3D" method (Anima Separation) instead of Couple boxes. */
const coupleIsSep = (st) => st.couple?.method === 'sep';
/** Active couple settings of a snapshot, or null (off, or the extension of its method is not installed). */
const coupleOf = (st) => (st.couple?.on && (coupleIsSep(st) ? S.hasSep : S.hasCouple) ? st.couple : null);

/**
 * Prompt lines sent to the extension: [scene, scene + region 1, scene + region 2...].
 * The scene is repeated in every region on purpose: with the character tags alone the background
 * came out empty and framed, and quality/count tags were lost.
 */
function couplePieces(st) {
  const scene = coupleFlat(st.prompt);
  // Siluetas 3D: the scene is shared by every token, so it is not repeated in the regions.
  if (coupleIsSep(st)) return [scene, ...st.couple.regions.map((r) => coupleFlat(r.prompt))];
  return [scene, ...st.couple.regions.map((r) => joinTags(scene, coupleFlat(r.prompt)))];
}
/**
 * Prompt text of the regions: Couple wants one line per region, Anima Separation "scene ADDREGION char 1 ADDREGION
 * char 2". plain: Siluetas 3D without a regional map (e.g. an old image): everything joined, no ADDREGION.
 */
function coupleJoin(st, plain = false) {
  const pcs = couplePieces(st);
  if (!coupleIsSep(st)) return pcs.join('\n');
  return plain ? joinTags(...pcs) : pcs.join('\nADDREGION ');
}
/** Boxes matching couplePieces(): full image first, then the columns / rows. */
function coupleMapping(c) {
  const map = [[0, 1, 0, 1, c.bg]]; let a = 0;
  c.sizes.forEach((s, i) => {
    const b = i === c.sizes.length - 1 ? 1 : Math.round((a + s) * 1000) / 1000;
    map.push(c.dir === 'cols' ? [a, b, 0, 1, 1] : [0, 1, a, b, 1]); a = b;
  });
  return map;
}
/**
 * alwayson_scripts fragment for a settings snapshot ({} when couple is off).
 * @param {string|null} [regional]  Siluetas 3D: the regional map to use (default: the active Referencia's).
 *   Without one the fragment is {} and the prompt must be built with coupleJoin(st, true).
 */
const coupleArgs = (st, regional = S.pose?.regional) => {
  const c = coupleOf(st); if (!c) return {};
  if (coupleIsSep(st)) return regional ? sepScript(regional, c.dir, c.self ?? SEP_SELF) : {};
  return coupleScript(coupleMapping(c));
};
/** Extra override_settings: ADetailer must visit the faces left to right to match coupleAdPrompt(). */
const coupleOverride = (st) => (S.hasAD && coupleOf(st)?.dir === 'cols' ? { ad_bbox_sortby: 'Position (left to right)' } : {});

/**
 * ad_prompt for ADetailer face/body units, or null when couple is off.
 * [PROMPT] holds every character, so each face would get everyone's eyes and hair. Columns: one prompt
 * per person joined with [SEP]. Rows: ADetailer cannot sort top to bottom, so only the scene is used.
 * @param {object} st  settings snapshot
 * @param {string} [extra]  triggers and <lora> tags of the unit's zone
 */
function coupleAdPrompt(st, extra) {
  const c = coupleOf(st); if (!c) return null;
  const scene = coupleTags(st.prompt).filter((t) => !COUNT_TAG.test(t)).join(', ');
  const tail = joinTags(extra, loraTags(st));
  if (c.dir !== 'cols') return joinTags(scene, tail);
  return c.regions.map((r) => joinTags(scene, coupleFlat(r.prompt), tail)).join(' [SEP] ');
}

/** @returns {string} why the job cannot run with couple on ('' = fine) */
function coupleError(st, route) {
  const c = coupleOf(st); if (!c) return '';
  if (!st.prompt.trim()) return 'Personajes por zona: escribe la escena en el prompt principal.';
  const empty = c.regions.findIndex((r) => !r.prompt.trim());
  if (empty >= 0) return `Personajes por zona: la zona ${empty + 1} está vacía.`;
  // IP-Adapter splits the attention batch by cond/uncond and the extension changes that batch.
  if (coupleIsSep(st)) {
    if (ckptArch() !== 'anima') return 'Siluetas 3D solo funciona con modelos Anima.';
    if (route === 'none' || !S.pose?.regional) return 'Siluetas 3D necesita una Referencia de la Escena 3D (usa su mapa regional).';
    return '';
  }
  if (route === 'char') return 'Personajes por zona no funciona con "Mantener personaje" (IP-Adapter). Apaga uno de los dos.';
  return '';
}

/**
 * Rebuild scene + regions from an infotext written by Anima Separation ("Anima separation regions" holds the
 * original "scene ADDREGION char 1 ADDREGION char 2" prompt).
 * @returns {{prompt: string, couple: object}|null}
 */
function sepFromInfotext(P) {
  const raw = P['Anima separation regions']; if (!raw) return null;
  const parts = raw.replace(LORA_RE, '').split(/\s*\bADDREGION\b\s*/).map((x) => x.trim().replace(/^,\s*|\s*,$/g, ''));
  if (parts.length < 3 || parts.length > 5) return null;
  const m = String(P['Anima separation'] || '').match(/self ([\d.]+)/);
  const n = parts.length - 1;
  return { prompt: parts[0], couple: { ...coupleDefault(), on: true, method: 'sep', regions: parts.slice(1).map((prompt) => ({ prompt })),
    sizes: Array(n).fill(Math.round(1000 / n) / 1000), self: m ? +m[1] : SEP_SELF } };
}

/**
 * Rebuild scene + regions from an infotext written by coupleArgs().
 * @param {object} P  infotext params
 * @param {string} prompt  positive prompt without <lora> tags
 * @returns {{prompt: string, couple: object}|null} null when it is not a columns/rows layout of ours
 */
function coupleFromInfotext(P, prompt) {
  if (P.forge_couple_mode !== 'Advanced') return null;
  let map; try { map = JSON.parse(P.forge_couple_mapping); } catch { return null; }
  const lines = prompt.split('\n').map((s) => s.trim());
  if (!Array.isArray(map) || map.length < 3 || map.length > 5 || lines.length !== map.length) return null;
  const [bg, ...boxes] = map;
  if (bg.slice(0, 4).join() !== '0,1,0,1') return null;
  // Contiguous boxes along axis i, full size along axis j.
  const chain = (i, j) => boxes.every((b, k) => b[i] === (k ? boxes[k - 1][i + 1] : 0) && b[j] === 0 && b[j + 1] === 1) && boxes[boxes.length - 1][i + 1] === 1;
  const dir = chain(0, 2) ? 'cols' : chain(2, 0) ? 'rows' : null;
  if (!dir) return null;
  const k = dir === 'cols' ? 0 : 2, scene = lines[0];
  return {
    prompt: scene,
    couple: {
      on: true, dir, bg: bg[4], sizes: boxes.map((b) => Math.round((b[k + 1] - b[k]) * 1000) / 1000),
      regions: lines.slice(1).map((l) => ({ prompt: l.startsWith(scene) ? l.slice(scene.length).replace(/^,\s*/, '') : l })),
    },
  };
}

/* ======================================================================= Personajes por zona: UI */
const coupleState = () => (S.st.couple || (S.st.couple = coupleDefault()));

/** Set the number of regions (2-4) keeping the texts already written; sizes go back to equal. */
function coupleSetCount(n) {
  const c = coupleState();
  while (c.regions.length < n) c.regions.push({ prompt: '' });
  c.regions.length = n; c.sizes = Array(n).fill(Math.round(1000 / n) / 1000);
}

/** Paint the block from S.st.couple (called by syncUI). */
function renderCouple() {
  const c = coupleState(), any = S.hasCouple || S.hasSep;
  // a method whose extension is missing falls back to the other one
  if (coupleIsSep(S.st) && !S.hasSep && S.hasCouple) c.method = 'couple';
  if (!coupleIsSep(S.st) && !S.hasCouple && S.hasSep) c.method = 'sep';
  const on = !!coupleOf(S.st), sep = coupleIsSep(S.st);
  $('#couple-on').checked = on; $('#couple-on').disabled = !any;
  $('#couple-row').classList.toggle('disabled', !any);
  $('#couple-hint').textContent = any ? 'cada personaje en su parte de la imagen, sin mezclar rasgos' : 'falta la extensión sd-forge-couple';
  $('#couple-body').hidden = !on;
  $('#prompt-label').textContent = on ? 'Escena (común a todos)' : 'Prompt';
  if (!on) return;
  $$('#couple-method button').forEach((b) => { b.classList.toggle('active', b.dataset.v === (c.method || 'couple')); b.disabled = b.dataset.v === 'sep' ? !S.hasSep : !S.hasCouple; });
  $('#couple-method-tip').textContent = sep
    ? (c.dir === 'cols' ? 'Siluetas 3D (solo Anima): usa el mapa regional de la Escena 3D; zonas en orden izquierda → derecha.' : 'Siluetas 3D (solo Anima): usa el mapa regional de la Escena 3D; zonas en orden arriba → abajo.')
    : 'Cajas: cada zona es una franja de la imagen (Forge Couple).';
  $$('#couple-dir button').forEach((b) => b.classList.toggle('active', b.dataset.v === c.dir));
  $$('#couple-n button').forEach((b) => b.classList.toggle('active', +b.dataset.n === c.regions.length));
  $('#couple-preview').hidden = sep; $('#couple-bg-field').hidden = sep; $('#couple-self-field').hidden = !sep;
  setRange('couple-bg', c.bg); setRange('couple-self', c.self ?? SEP_SELF);
  if (!sep) renderCouplePreview();
  const box = $('#couple-regions'); box.innerHTML = '';
  c.regions.forEach((r, i) => {
    const f = el('div', 'couple-region r' + i, `<span class="mini-label">Zona ${i + 1}${coupleSide(c, i)}</span>`);
    const t = el('textarea'); t.rows = 2; t.value = r.prompt; t.placeholder = 'Solo este personaje: red hair, violet eyes, black dress, smug';
    t.oninput = () => { r.prompt = t.value; persist(); };
    f.append(t); box.append(f);
  });
}
/** " · izquierda" / " · derecha" / " · arriba" / " · abajo" for the first and last region. */
function coupleSide(c, i) {
  const names = c.dir === 'cols' ? ['izquierda', 'derecha'] : ['arriba', 'abajo'];
  return i === 0 ? ' · ' + names[0] : i === c.regions.length - 1 ? ' · ' + names[1] : '';
}
/** Small picture of the layout, in the job's aspect ratio, with draggable dividers. */
function renderCouplePreview() {
  const c = coupleState(), p = $('#couple-preview');
  const [w, h] = usesImg2img(S.st) ? baseSize(S.st) : poseRoute() !== 'none' ? poseSize() : [S.st.width, S.st.height];
  const k = Math.min(220 / w, 150 / h);
  p.style.width = Math.round(w * k) + 'px'; p.style.height = Math.round(h * k) + 'px';
  p.className = 'couple-preview ' + c.dir; p.innerHTML = '';
  c.sizes.forEach((s, i) => {
    const d = el('div', 'r' + i, String(i + 1)); d.style.flex = `${s} 1 0`; p.append(d);
  });
  c.sizes.slice(0, -1).forEach((_, i) => {
    const bar = el('i', 'couple-bar'); bar.title = 'Arrastra para cambiar el tamaño';
    const at = c.sizes.slice(0, i + 1).reduce((a, b) => a + b, 0) * 100 + '%';
    if (c.dir === 'cols') bar.style.left = at; else bar.style.top = at;
    bar.onpointerdown = (e) => {
      e.preventDefault();
      const start = c.sizes.slice(0, i).reduce((a, b) => a + b, 0), pair = c.sizes[i] + c.sizes[i + 1];
      const move = (ev) => {
        const b = p.getBoundingClientRect();
        const pos = c.dir === 'cols' ? (ev.clientX - b.left) / b.width : (ev.clientY - b.top) / b.height;
        const s1 = Math.round(Math.min(pair - 0.1, Math.max(0.1, pos - start)) * 100) / 100;
        c.sizes[i] = s1; c.sizes[i + 1] = Math.round((pair - s1) * 1000) / 1000;
        renderCouplePreview();
      };
      // On window: the bar itself is replaced on every repaint.
      const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); persist(); };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
    };
    p.append(bar);
  });
}

/**
 * Split a "scene BREAK character BREAK character BREAK place" prompt into scene + regions.
 * As many blocks as people (girls if there are 2+, else everyone) become regions; the rest joins the scene.
 * @returns {{scene: string, regions: string[]}|null} null when there are not enough blocks
 */
function coupleSplitBreak(prompt) {
  const parts = prompt.split(/\bBREAK\b/).map(coupleFlat).filter(Boolean);
  if (parts.length < 3) return null;
  const sum = (re) => coupleTags(parts[0]).reduce((a, t) => a + (+(t.match(re)?.[1]) || 0), 0);
  const girls = sum(/(\d)\+?girls?\b/i), all = girls + sum(/(\d)\+?boys?\b/i);
  const n = Math.min(4, parts.length - 1, Math.max(2, girls >= 2 ? girls : all));
  return { scene: joinTags(parts[0], ...parts.slice(1 + n)), regions: parts.slice(1, 1 + n) };
}

function bindCouple() {
  $('#couple-on').onchange = (e) => { coupleState().on = e.target.checked; syncUI(); persist(); };
  $$('#couple-dir button').forEach((b) => b.onclick = () => { coupleState().dir = b.dataset.v; syncUI(); persist(); });
  $$('#couple-n button').forEach((b) => b.onclick = () => { coupleSetCount(+b.dataset.n); syncUI(); persist(); });
  $('#couple-bg').addEventListener('input', (e) => { coupleState().bg = +e.target.value; paintRange(e.target); persist(); });
  $$('#couple-method button').forEach((b) => b.onclick = () => { coupleState().method = b.dataset.v; syncUI(); persist(); });
  $('#couple-self').addEventListener('input', (e) => { coupleState().self = +e.target.value; paintRange(e.target); persist(); });
  $('#couple-break').onclick = () => {
    const r = coupleSplitBreak(S.st.prompt);
    if (!r) { toast('Hace falta: escena BREAK personaje 1 BREAK personaje 2.', 'err'); return; }
    coupleSetCount(r.regions.length);
    S.st.prompt = r.scene; r.regions.forEach((t, i) => { S.st.couple.regions[i].prompt = t; });
    syncUI(); persist(); toast('Prompt repartido. Revisa las zonas.', 'ok');
  };
}

/* ----------------------------------------------------------------------- LoRA triggers per region */
/** Index where the tag sequence `seq` starts inside `parts` (case-insensitive), or -1. */
function tagSeqIndex(parts, seq) {
  const p = parts.map((s) => s.toLowerCase()), q = seq.map((s) => s.toLowerCase());
  return q.length ? p.findIndex((_, i) => q.every((t, k) => p[i + k] === t)) : -1;
}
/** Where a trigger is: -1 = scene, 0..n = region, null = nowhere. */
function triggerPlace(trig) {
  const seq = coupleTags(trig), c = coupleOf(S.st);
  const i = c ? c.regions.findIndex((r) => tagSeqIndex(coupleTags(r.prompt), seq) >= 0) : -1;
  if (i >= 0) return i;
  return tagSeqIndex(coupleTags(S.st.prompt), seq) >= 0 ? -1 : null;
}
/** Move a trigger to the scene (-1) or to a region. The LoRA itself stays global: only its words move. */
function moveTrigger(trig, place) {
  const seq = coupleTags(trig), c = coupleState();
  const strip = (text) => {
    const parts = coupleTags(text), i = tagSeqIndex(parts, seq);
    if (i < 0) return text;
    parts.splice(i, seq.length); return parts.join(', ');
  };
  S.st.prompt = strip(S.st.prompt); c.regions.forEach((r) => { r.prompt = strip(r.prompt); });
  if (place < 0) S.st.prompt = joinTags(trig, S.st.prompt);
  else c.regions[place].prompt = joinTags(trig, c.regions[place].prompt);
  syncUI(); persist();
}
/** "Trigger en: Escena / Zona n" select for a LoRA chip; null when couple is off. */
function triggerPlaceRow(trig) {
  const c = coupleOf(S.st); if (!c || !trig) return null;
  const row = el('div', 'zone-row'), sel = el('select', 'zone-sel'), at = triggerPlace(trig);
  if (at === null) { const o = el('option', '', 'Sin poner'); o.value = ''; sel.append(o); }
  [['-1', 'Escena'], ...c.regions.map((_, i) => [String(i), `Zona ${i + 1}`])].forEach(([v, t]) => {
    const o = el('option', '', t); o.value = v; sel.append(o);
  });
  sel.value = at === null ? '' : String(at);
  sel.title = 'Mueve las palabras clave a esa zona. La LoRA sigue actuando en toda la imagen.';
  sel.onchange = () => { if (sel.value !== '') moveTrigger(trig, +sel.value); };
  row.append(el('span', 'zone-lbl', 'Trigger en'), sel);
  return row;
}

/* ======================================================================= Agregar personaje (zone editor)
 * Inpaint with the WHOLE picture as context (inpaint_full_res false), so scale, light and perspective
 * match; pixels outside the mask are not modified. Couple gives the masked box its own prompt: without it
 * the new character was missing or cut at the mask edge in several seeds. inpainting_fill 2 (noise)
 * blended better than 0.
 */
const ADD_POSITIONS = { side: 'standing, side-by-side', back: 'in background, behind, full body, feet, shoes' };

/** Switch the zone editor between 'edit' and 'add'. */
function setZoneMode(mode) {
  if (mode === 'add' && !S.hasCouple) { toast('Falta la extensión sd-forge-couple.', 'err'); mode = 'edit'; }
  ZONE.mode = mode;
  const add = mode === 'add';
  $$('[data-zone-mode]').forEach((b) => b.classList.toggle('active', b.dataset.zoneMode === mode));
  $('#zone-edit-fields').hidden = add; $('#zone-add-fields').hidden = !add;
  $('#zone-title').textContent = add ? 'Agregar personaje' : 'Editar zona';
  $('#zone-apply').textContent = add ? 'Agregar personaje' : 'Aplicar en la zona';
  zoneSetCount(add ? 4 : 1); // results vary a lot between seeds
  // The widened canvas only makes sense for a new character.
  if (!add && ZONE.extended) zoneLoadImage(ZONE.r);
}
function zoneSetCount(n) {
  ZONE.count = n; $$('#zone-count [data-n]').forEach((x) => x.classList.toggle('active', +x.dataset.n === n));
}

/** Fill the "add" fields from the source image. */
function fillAddFields(st) {
  const tags = coupleTags([st.prompt, ...(st.couple?.on ? st.couple.regions.map((x) => x.prompt) : [])].join(',').replace(/\bBREAK\b/g, ','));
  const n = (re) => tags.reduce((a, t) => a + (+(t.match(re)?.[1]) || 0), 0);
  const girls = n(/^\(*(\d)\+?girls?\b/i), boys = n(/^\(*(\d)\+?boys?\b/i);
  // Default guess: the new person is a woman; the field is editable.
  const g = (girls || (boys ? 0 : 1)) + 1;
  $('#add-count').value = joinTags(`${g}girl${g > 1 ? 's' : ''}`, boys ? `${boys}boy${boys > 1 ? 's' : ''}` : '');
  $('#add-scene').value = tags.filter((t) => !COUNT_TAG.test(t) && !FRAMING_TAG.test(t)).join(', ');
  $('#add-neg').value = coupleTags(st.negative).filter((t) => !NO_PEOPLE_TAG.test(t)).join(', ');
  $('#add-loras-img').checked = (st.loras || []).length > 0;
  $('#add-loras-gen').checked = false;
}

/**
 * Widen the canvas to one side to make room. The strip is filled by stretching the edge column (only a
 * color hint: it gets redrawn) and masked with a small overlap so the seam disappears.
 * @param {'left'|'right'} side
 * @param {number} frac  fraction of the current width
 */
function zoneExtend(side, frac) {
  const ci = $('#zone-img'), cm = $('#zone-mask'), w = ci.width, h = ci.height, dw = r8(w * frac), W = w + dw;
  if (W / h > 2.2) { toast('Demasiado ancha: amplía menos.', 'err'); return; }
  const copy = (c) => { const o = document.createElement('canvas'); o.width = w; o.height = h; o.getContext('2d').drawImage(c, 0, 0); return o; };
  const img = copy(ci), mask = copy(cm), left = side === 'left';
  ci.width = cm.width = W;
  const x = ci.getContext('2d'), m = cm.getContext('2d'), off = left ? dw : 0;
  x.drawImage(img, off, 0); m.drawImage(mask, off, 0);
  x.drawImage(img, left ? 0 : w - 1, 0, 1, h, left ? 0 : w, 0, dw, h);
  const lap = Math.round(w * 0.03);
  m.fillStyle = ZONE_RGBA; m.fillRect(left ? 0 : w - lap, 0, dw + lap, h);
  ZONE.undo = []; ZONE.extended = true; // old snapshots have another size
  fitZoneCanvas();
}

/**
 * img2img payload that draws a new character inside the mask.
 * @param {object} r  source history record
 * @param {object} st  settings of the source image
 * @param {object} z  { src, mask, box, w, h, count, scene, people, char, negative, loras, denoise }
 */
function addCharPayload(r, st, z) {
  const k = Math.sqrt((1024 * 1024) / (z.w * z.h)), b = z.box;
  const f = (n) => Math.min(1, Math.round(n * 10000) / 10000);
  const map = [[0, 1, 0, 1, 0.1], [f(b.x / z.w), f((b.x + b.w) / z.w), f(b.y / z.h), f((b.y + b.h) / z.h), 1]];
  const scene = joinTags(z.people, coupleFlat(z.scene));
  // Only quality/age tags are shared: the rest of the scene describes the character already there.
  const char = joinTags(z.people, coupleTags(z.scene).filter((t) => QUALITY_TAG.test(t)).join(', '), coupleFlat(z.char));
  return {
    prompt: [`${scene}\n${char}`, loraTags({ loras: z.loras })].filter(Boolean).join(' '), negative_prompt: z.negative,
    init_images: [z.src], mask: z.mask, inpainting_fill: 2, inpaint_full_res: false, inpainting_mask_invert: 0, mask_blur: 16,
    width: r8(z.w * k), height: r8(z.h * k), resize_mode: 0, denoising_strength: z.denoise,
    sampler_name: st.sampler, scheduler: partialScheduler(st.scheduler), steps: st.steps, cfg_scale: st.cfg,
    seed: -1, batch_size: 1, n_iter: z.count, save_images: true, send_images: true,
    override_settings: { CLIP_stop_at_last_layers: st.clip, sd_vae: vaeOverride(resolveVae(r.vae || st.vae) || S.st.vae) },
    alwayson_scripts: coupleScript(map),
  };
}

/** Validate the "add" fields, queue the job and close the editor. */
function applyAddChar() {
  const r = ZONE.r; if (!r) return;
  const char = $('#add-prompt').value.trim(), scene = $('#add-scene').value.trim();
  if (!char) { toast('Describe al personaje nuevo.', 'err'); $('#add-prompt').focus(); return; }
  if (!scene) { toast('Describe la escena original (lugar, luz, quién está).', 'err'); $('#add-scene').focus(); return; }
  const m = zoneMask();
  if (!m) { toast('Marca dónde va el personaje nuevo.', 'err'); return; }
  const st = { ...DEFAULTS, ...(r.params || {}) }, ci = $('#zone-img');
  const loras = $('#add-loras-img').checked ? [...(st.loras || [])] : [];
  const trigs = []; // the new character's LoRA words go to its own region
  if ($('#add-loras-gen').checked) S.st.loras.forEach((l) => {
    if (loras.some((x) => x.name === l.name)) return;
    loras.push({ name: l.name, weight: l.weight });
    const t = loraTrigger(l.name); if (t.trigger && TRIGGER_AUTO_SOURCES.has(t.source)) trigs.push(t.trigger);
  });
  const z = {
    src: ci.toDataURL('image/png'), mask: m.dataURL, box: m.box, w: ci.width, h: ci.height, count: ZONE.count, scene,
    people: $('#add-count').value.trim(), char: joinTags(...trigs, char), negative: $('#add-neg').value.trim(), loras, denoise: +$('#add-denoise').value,
  };
  const payload = addCharPayload(r, st, z);
  $('#zone').hidden = true; closeLightbox(); showView('generate');
  enqueue({
    kind: 'addchar', title: 'Agregar: ' + char, count: ZONE.count, ar: z.w / z.h, parent: r.id,
    st: { ...st, prompt: joinTags(z.people, scene, z.char), negative: z.negative, loras, couple: null, seed: -1, width: payload.width, height: payload.height },
    exec: () => api('/sdapi/v1/img2img', payload),
  });
}

function bindAddChar() {
  $$('[data-zone-mode]').forEach((b) => b.onclick = () => setZoneMode(b.dataset.zoneMode));
  $$('[data-add-pos]').forEach((b) => b.onclick = () => {
    const all = Object.values(ADD_POSITIONS).flatMap(coupleTags);
    const own = coupleTags($('#add-prompt').value).filter((t) => !all.includes(t));
    $('#add-prompt').value = joinTags(own.join(', '), ADD_POSITIONS[b.dataset.addPos]);
    $$('[data-add-pos]').forEach((x) => x.classList.toggle('active', x === b));
  });
  $$('[data-extend]').forEach((b) => b.onclick = () => { const [side, f] = b.dataset.extend.split(':'); zoneExtend(side, +f); });
  $('#add-unextend').onclick = () => zoneLoadImage(ZONE.r);
  $('#add-denoise').oninput = (e) => { $('#add-denoise-o').textContent = (+e.target.value).toFixed(2); };
}
