/* ==============================================================================
   Variaciones: fichas de personaje (@slug), wildcards (__nombre__, {a|b}) y lotes.
   Se carga después de studio.js y usa sus helpers (S, api, $, el, esc, toast, persist,
   ckptArch, addToPrompt, renderLoraChips, generate, HX).

   Sintaxis en el prompt:
     @jane-doe            ficha characters/jane-doe.yaml. Con Anima se expande a prosa
                          ("Jane Doe from zenless zone zero, an adult woman. <identidad> <ropa>"); con
                          otro modelo a tags (trigger, identidad, cuerpo, ropa). Un @algo que no es una
                          ficha queda igual (Anima usa @artista como tag de estilo).
     @jane-doe:desnuda    otra clave de `ropa` de la ficha.  @jane-doe:desnuda+futa  suma el bloque futa.
     __fondos/noche__     una línea de wildcards/fondos/noche.txt (con Anima: .anima.txt si existe).
     {smile|smirk}        una opción en línea.

   Modos (selector del bloque "Variaciones"):
     azar          una elección por imagen, RNG con semilla (seed fija -> mismas elecciones).
     sin repetir   cada slot recorre sus opciones sin repetir hasta agotarlas.
     combinatorio  todas las combinaciones de los slots del primer nivel (tope VAR_MAX).

   Cada imagen guarda en sus parámetros: template (prompt con tokens), negTemplate, picks
   ({slot: valor}), wcSeed. "Reusar parámetros" vuelve a la plantilla; "Variar…" cambia un slot.
   ============================================================================== */

const VAR_MAX = 64;                 // tope de trabajos de un lote combinatorio
const VAR_SEC_PER_IMG = 95;         // estimación por imagen (memoria tiempos-ronda); con ADetailer: 175
const VAR_SEC_PER_IMG_AD = 175;
const VAR_MODES = { azar: 'Azar', sinrep: 'Sin repetir', combi: 'Combinatorio' };
const VAR_TOKEN = /@([a-z0-9][\w-]*)(?::([\w+-]+))?|__([\w\-./]+?)__|\{([^{}]*\|[^{}]*)\}/gi;
const VAR = { wc: new Map(), list: null };

/* --------------------------------------------------------------------- núcleo (sin DOM) */

/**
 * RNG determinista (mulberry32).
 * @param {number} seed  entero
 * @returns {() => number} función que devuelve [0, 1)
 */
function varRng(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** True si el texto trae algún token de variación (@ficha conocida, __wildcard__ o {a|b}). */
function varHasTokens(text, chars) {
  for (const m of String(text || '').matchAll(VAR_TOKEN)) {
    if (m[1] === undefined || chars?.has(m[1].toLowerCase())) return true;
  }
  return false;
}

/**
 * Texto de una ficha de personaje para la arquitectura dada.
 * @param {object} c     ficha de /studio/api/characters (sheet: true)
 * @param {string} mods  "desnuda", "desnuda+futa", "futa"... ('' = vestida)
 * @param {string} arch  'anima' (prosa) o cualquier otro (tags)
 * @returns {{text: string, neg: string}}
 * @throws {Error} si la ficha no tiene bloque para esa arquitectura o la clave de ropa no existe
 */
function varCharText(c, mods, arch) {
  const parts = String(mods || '').split('+').filter(Boolean);
  const futa = parts.includes('futa');
  const ropaKey = parts.find((p) => p !== 'futa') || 'vestida';
  if (arch === 'anima') {
    const p = c.prosa || {};
    if (!p.identidad) throw new Error(`@${c.slug}: la ficha no tiene prosa (identidad) para Anima`);
    const ropa = (c.ropa || {})[ropaKey];
    if (ropa === undefined) throw new Error(`@${c.slug}: no hay ropa "${ropaKey}" (hay: ${Object.keys(c.ropa || {}).join(', ')})`);
    const quien = c.name.toLowerCase().startsWith('the ') ? 'An adult woman.'
      : `${c.name}${p.serie ? ' from ' + p.serie : ''}, ${p.persona || 'an adult woman'}.`;
    return { text: [quien, p.identidad, ropa, futa ? p.futa : ''].filter(Boolean).join(' ').replace(/\s+/g, ' '), neg: p.neg || '' };
  }
  const t = c.tags || {};
  if (!t.identidad) throw new Error(`@${c.slug}: la ficha no tiene bloque tags (Illustrious); complétalo en characters/${c.slug}.yaml`);
  const ropa = (t.ropa || {})[ropaKey];
  if (ropa === undefined) throw new Error(`@${c.slug}: no hay ropa "${ropaKey}" en tags (hay: ${Object.keys(t.ropa || {}).join(', ')})`);
  return { text: [t.trigger, t.identidad, t.cuerpo, ropa, futa ? t.futa : ''].filter(Boolean).join(', '), neg: t.neg || '' };
}

/**
 * Quita tags repetidos de un prompt de tags (comparación sin mayúsculas ni espacios extremos).
 * Conserva la primera aparición y el orden. Normaliza el separador a ", " (memoria: triggers separados exacto).
 */
function varDedupTags(text) {
  const seen = new Set(); const out = [];
  // Corta solo en comas de nivel 0: "(red lips, glossy:1.2)" es un único tag con peso.
  const items = []; let depth = 0; let cur = '';
  for (const ch of String(text)) {
    if (ch === '(' || ch === '[' || ch === '{') depth++;
    else if ((ch === ')' || ch === ']' || ch === '}') && depth > 0) depth--;
    if (ch === ',' && depth === 0) { items.push(cur); cur = ''; } else cur += ch;
  }
  items.push(cur);
  for (const raw of items) {
    const t = raw.trim(); const k = t.toLowerCase();
    if (!t || seen.has(k)) continue;
    seen.add(k); out.push(t);
  }
  return out.join(', ');
}

/**
 * Resuelve todos los tokens de una plantilla.
 * @param {string} template
 * @param {object} o
 * @param {string} o.arch               'anima' o 'tags'
 * @param {() => number} o.rng          RNG (varRng)
 * @param {Map<string, object>} o.chars fichas por slug en minúsculas
 * @param {(name: string, arch: string) => Promise<string[]>} o.getOptions  opciones de un wildcard
 * @param {object} [o.bag]              estado "sin repetir" compartido entre llamadas
 * @param {object} [o.forced]           {slot: valor} que se usan en vez de sortear (Variar…)
 * @returns {Promise<{prompt: string, neg: string, picks: object}>}
 */
async function varExpand(template, o) {
  const picks = {}; const negs = [];
  const take = (slot, opts) => {
    let key = slot; let n = 2;
    while (key in picks) key = `${slot}#${n++}`;
    let val;
    if (o.forced && key in o.forced) val = o.forced[key];
    else if (o.bag) {
      let q = o.bag[slot];
      if (!q || !q.length) {
        q = [...opts];
        for (let i = q.length - 1; i > 0; i--) { const j = Math.floor(o.rng() * (i + 1)); [q[i], q[j]] = [q[j], q[i]]; }
        o.bag[slot] = q;
      }
      val = q.pop();
    } else val = opts[Math.floor(o.rng() * opts.length)];
    picks[key] = val;
    return val;
  };
  let text = String(template);
  for (let depth = 0; depth < 6; depth++) {
    const ms = [...text.matchAll(VAR_TOKEN)].filter((m) => m[1] === undefined || o.chars.has(m[1].toLowerCase()));
    if (!ms.length) break;
    let out = ''; let last = 0;
    for (const m of ms) {
      let rep;
      if (m[1] !== undefined) {
        const r = varCharText(o.chars.get(m[1].toLowerCase()), m[2], o.arch); rep = r.text; if (r.neg) negs.push(r.neg);
      } else if (m[3] !== undefined) {
        const opts = await o.getOptions(m[3], o.arch);
        if (!opts.length) throw new Error(`__${m[3]}__ está vacío`);
        rep = take(`__${m[3]}__`, opts);
      } else {
        rep = take(`{${m[4]}}`, m[4].split('|').map((s) => s.trim()));
      }
      out += text.slice(last, m.index) + rep; last = m.index + m[0].length;
    }
    text = out + text.slice(last);
  }
  const prompt = o.arch === 'anima' ? text.replace(/[ \t]+/g, ' ').trim() : varDedupTags(text);
  return { prompt, neg: varDedupTags(negs.join(', ')), picks };
}

/**
 * Slots del primer nivel de una plantilla (para el modo combinatorio), con sus opciones.
 * @returns {Promise<Array<{slot: string, opts: string[]}>>}
 */
async function varTopSlots(template, o) {
  const out = []; const count = {};
  for (const m of String(template).matchAll(VAR_TOKEN)) {
    if (m[1] !== undefined) continue;
    const slot = m[3] !== undefined ? `__${m[3]}__` : `{${m[4]}}`;
    const opts = m[3] !== undefined ? await o.getOptions(m[3], o.arch) : m[4].split('|').map((s) => s.trim());
    count[slot] = (count[slot] || 0) + 1;
    out.push({ slot: count[slot] > 1 ? `${slot}#${count[slot]}` : slot, opts });
  }
  return out;
}

/**
 * Variantes de una plantilla según el modo.
 * @param {string} template
 * @param {object} o  como varExpand, más: mode ('azar' | 'sinrep' | 'combi'), n (imágenes para azar/sinrep), seed
 * @returns {Promise<{variants: Array<{prompt, neg, picks}>, total: number, capped: boolean}>}
 *          total = combinaciones posibles (combi); capped = se cortó en VAR_MAX
 */
async function varVariants(template, o) {
  const base = { ...o, rng: varRng(o.seed) };
  if (o.mode === 'combi') {
    const slots = await varTopSlots(template, o);
    const total = slots.reduce((a, s) => a * s.opts.length, 1);
    const variants = [];
    const idx = slots.map(() => 0);
    for (let k = 0; k < Math.min(total, VAR_MAX); k++) {
      const forced = {}; slots.forEach((s, i) => { forced[s.slot] = s.opts[idx[i]]; });
      variants.push(await varExpand(template, { ...base, forced }));
      for (let i = slots.length - 1; i >= 0; i--) { if (++idx[i] < slots[i].opts.length) break; idx[i] = 0; }
    }
    return { variants, total, capped: total > VAR_MAX };
  }
  const bag = o.mode === 'sinrep' ? {} : null;
  const variants = [];
  for (let i = 0; i < Math.max(1, o.n || 1); i++) variants.push(await varExpand(template, { ...base, bag }));
  return { variants, total: variants.length, capped: false };
}

/* --------------------------------------------------------------------- datos de Studio */

/** 'anima' si el checkpoint activo es Anima (prosa); 'tags' para el resto. */
function varArch() { return typeof ckptArch === 'function' && ckptArch() === 'anima' ? 'anima' : 'tags'; }

/** Fichas cargadas por el panel de personajes, indexadas por slug en minúsculas. */
function varChars() { return new Map((HX.chars || []).filter((c) => c.sheet).map((c) => [c.slug.toLowerCase(), c])); }

/** Opciones de un wildcard (con caché por nombre y arquitectura). */
async function varGetOptions(name, arch) {
  const key = name + '|' + arch;
  if (!VAR.wc.has(key)) {
    const r = await api(`/studio/api/wildcards/${name.split('/').map(encodeURIComponent).join('/')}?arch=${arch === 'anima' ? 'anima' : ''}`);
    VAR.wc.set(key, r.options || []);
  }
  return VAR.wc.get(key);
}

/** Opciones de un slot guardado en picks ("__x__", "{a|b}", con sufijo "#2" opcional). */
async function varSlotOptions(slot, arch) {
  const s = slot.replace(/#\d+$/, '');
  if (s.startsWith('__')) return varGetOptions(s.slice(2, -2), arch);
  return s.slice(1, -1).split('|').map((x) => x.trim());
}

/* --------------------------------------------------------------------- generar */

/**
 * Hook de generate(): si el prompt tiene tokens, arma las variantes, pide confirmación cuando hay más de
 * una y encola un trabajo por variante (llamando a generate(st) con el prompt ya resuelto).
 * @returns {Promise<boolean>} true si se encargó (generate() debe terminar); false = prompt sin tokens
 */
async function varIntercept() {
  const chars = varChars();
  if (!varHasTokens(S.st.prompt, chars)) return false;
  const arch = varArch();
  const mode = S.st.wcMode || 'azar';
  const seed = S.st.seed >= 0 ? S.st.seed : Math.floor(Math.random() * 2 ** 31);
  let res;
  try {
    res = await varVariants(S.st.prompt, { arch, chars, getOptions: varGetOptions, mode, seed, n: S.st.count });
  } catch (e) { toast(e.message, 'err'); return true; }
  const per = mode === 'combi' ? S.st.count : 1;
  const imgs = res.variants.length * per;
  if (res.variants.length > 1) {
    const secs = imgs * (S.st.adetailer ? VAR_SEC_PER_IMG_AD : VAR_SEC_PER_IMG);
    const msg = `${res.variants.length} variantes (${VAR_MODES[mode]}) · ${imgs} imágenes · ~${Math.round(secs / 60)} min`
      + (res.capped ? ` · ${res.total} combinaciones posibles, se encolan las primeras ${VAR_MAX}` : '');
    if (!await varConfirm(msg, res.variants)) return true;
  }
  for (const v of res.variants) {
    const st = JSON.parse(JSON.stringify(S.st));
    Object.assign(st, {
      prompt: v.prompt, count: per,
      negative: varDedupTags([S.st.negative, v.neg].filter(Boolean).join(', ')),
      template: S.st.prompt, negTemplate: S.st.negative, picks: v.picks, wcSeed: seed, wcMode: mode,
    });
    await generate(st);
  }
  return true;
}

/** Diálogo de confirmación con vista previa de las variantes. Devuelve Promise<boolean>. */
function varConfirm(msg, variants) {
  return new Promise((resolve) => {
    const m = el('div', 'modal');
    m.innerHTML = `<div class="modal-box wide"><div class="modal-head"><strong>Encolar variaciones</strong></div>
      <div class="modal-body"><p>${esc(msg)}</p><ol class="var-preview"></ol>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px">
        <button class="ghost-btn" type="button" data-v="0">Cancelar</button>
        <button class="primary-btn" type="button" data-v="1">Encolar</button></div></div></div>`;
    const ol = $('.var-preview', m);
    variants.slice(0, 12).forEach((v) => ol.append(el('li', 'sub', esc(Object.values(v.picks).join(' · ') || v.prompt.slice(0, 140)))));
    if (variants.length > 12) ol.append(el('li', 'muted', `… y ${variants.length - 12} más`));
    const done = (ok) => { m.remove(); resolve(ok); };
    m.querySelectorAll('[data-v]').forEach((b) => { b.onclick = () => done(b.dataset.v === '1'); });
    m.addEventListener('click', (e) => { if (e.target === m) done(false); });
    document.body.append(m);
  });
}

/* --------------------------------------------------------------------- Variar una imagen */

/**
 * "Variar…" del lightbox: elige un slot de la imagen y otros valores; misma seed y parámetros, el resto de
 * slots fijos (forced). Encola una imagen por valor elegido.
 * @param {object} r  registro del historial (r.params.template / picks)
 */
async function varVaryRecord(r) {
  const p = r.params || {};
  if (!p.template || !p.picks || !Object.keys(p.picks).length) { toast('Esta imagen no salió de una plantilla con wildcards.', 'err'); return; }
  const arch = varArch();
  const m = el('div', 'modal');
  m.innerHTML = `<div class="modal-box wide"><div class="modal-head"><strong>Variar un slot (seed ${esc(r.seed)})</strong>
      <button class="icon-btn" type="button" data-x>✕</button></div>
    <div class="modal-body"><label>Slot <select id="var-slot"></select></label>
      <div id="var-opts" style="display:flex;flex-direction:column;gap:4px;margin:10px 0;max-height:50vh;overflow:auto"></div>
      <div style="display:flex;gap:8px;justify-content:flex-end">
        <button class="ghost-btn" type="button" id="var-all">Marcar todas</button>
        <button class="primary-btn" type="button" id="var-go">Encolar</button></div></div></div>`;
  document.body.append(m);
  const close = () => m.remove();
  $('[data-x]', m).onclick = close;
  m.addEventListener('click', (e) => { if (e.target === m) close(); });
  const sel = $('#var-slot', m);
  Object.keys(p.picks).forEach((s) => sel.append(new Option(`${s} = ${String(p.picks[s]).slice(0, 60)}`, s)));
  const renderOpts = async () => {
    const box = $('#var-opts', m); box.innerHTML = '';
    let opts;
    try { opts = await varSlotOptions(sel.value, arch); } catch (e) { box.textContent = e.message; return; }
    opts.filter((o) => o !== p.picks[sel.value]).forEach((o) => {
      const lab = el('label', 'sub'); const cb = el('input'); cb.type = 'checkbox'; cb.value = o;
      lab.append(cb, ' ' + o); box.append(lab);
    });
  };
  sel.onchange = renderOpts; await renderOpts();
  $('#var-all', m).onclick = () => m.querySelectorAll('#var-opts input').forEach((cb) => { cb.checked = true; });
  $('#var-go', m).onclick = async () => {
    const vals = [...m.querySelectorAll('#var-opts input:checked')].map((cb) => cb.value);
    if (!vals.length) { toast('Marca al menos un valor.', 'err'); return; }
    close();
    const chars = varChars();
    for (const val of vals) {
      let v;
      try {
        v = await varExpand(p.template, { arch, chars, getOptions: varGetOptions, rng: varRng(p.wcSeed || 1), forced: { ...p.picks, [sel.value]: val } });
      } catch (e) { toast(e.message, 'err'); return; }
      const st = JSON.parse(JSON.stringify({ ...S.st, ...p }));
      Object.assign(st, {
        prompt: v.prompt, count: 1, seed: r.seed,
        negative: varDedupTags([p.negTemplate ?? p.negative, v.neg].filter(Boolean).join(', ')), picks: v.picks,
      });
      await generate(st);
    }
    toast(`${vals.length} variaciones encoladas (seed ${r.seed}).`, 'ok');
  };
}

/* --------------------------------------------------------------------- UI: bloque Variaciones */

/** Inserta el bloque "Variaciones" (modo + insertar wildcard) debajo de "Personaje". */
function varInjectBlock() {
  const anchor = $('#hx-char-block');
  if (!anchor || $('#var-block')) return;
  const block = el('div', 'block');
  block.id = 'var-block';
  block.innerHTML = `
    <div class="block-head">
      <span class="label" title="@ficha, __wildcard__ y {a|b} en el prompt">Variaciones</span>
      <button class="link-btn" id="var-insert" type="button">Insertar wildcard</button>
    </div>
    <div style="display:flex;gap:8px;align-items:center">
      <select id="var-mode">${Object.entries(VAR_MODES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
      <span class="muted sub" id="var-hint"></span>
    </div>`;
  anchor.after(block);
  const mode = $('#var-mode'); mode.value = S.st.wcMode || 'azar';
  mode.onchange = () => { S.st.wcMode = mode.value; persist(); varHint(); };
  $('#var-insert').onclick = varOpenWildcards;
  $('#prompt')?.addEventListener('input', varHint);
  varHint();
}

/** Texto de ayuda según el modo: cuántas imágenes salen. */
function varHint() {
  const h = $('#var-hint'); if (!h) return;
  const on = varHasTokens(S.st.prompt, varChars());
  const mode = S.st.wcMode || 'azar';
  h.textContent = !on ? 'sin tokens en el prompt' : mode === 'combi' ? 'todas las combinaciones × Cantidad' : 'una elección por imagen (Cantidad)';
}

/** Lista de wildcards: un clic inserta __nombre__ en el prompt. */
async function varOpenWildcards() {
  if (!VAR.list) {
    try { VAR.list = (await api('/studio/api/wildcards')).wildcards || []; } catch (e) { toast(e.message, 'err'); return; }
  }
  const m = el('div', 'modal');
  m.innerHTML = `<div class="modal-box wide"><div class="modal-head"><strong>Wildcards</strong>
    <button class="icon-btn" type="button" data-x>✕</button></div><div class="modal-body">
    <p class="muted sub">Carpeta wildcards/ en la raíz de Forge. Una opción por línea; <code>nombre.anima.txt</code> = versión en prosa para Anima.</p>
    <div class="card-grid" id="var-wc-grid"></div></div></div>`;
  document.body.append(m);
  const close = () => m.remove();
  $('[data-x]', m).onclick = close;
  m.addEventListener('click', (e) => { if (e.target === m) close(); });
  const grid = $('#var-wc-grid', m);
  if (!VAR.list.length) grid.append(el('div', 'muted', 'No hay wildcards todavía.'));
  VAR.list.forEach((w) => {
    const b = el('button', 'chip', esc('__' + w.name + '__') + (w.anima ? ' <span class="sub">· prosa</span>' : ''));
    b.type = 'button';
    b.onclick = () => { close(); addToPrompt('__' + w.name + '__'); varHint(); };
    grid.append(b);
  });
}

/**
 * "Elegir" personaje con ficha: inserta @slug y agrega al panel las LoRAs de la ficha que sirven para el
 * modelo activo (sin <lora:> en el texto; memoria studio-sin-lora-tags). No cambia el checkpoint.
 */
function varApplySheet(c) {
  const arch = varArch();
  const fits = (l) => (arch === 'anima') === /anima/i.test(l.base || '');
  let added = 0;
  (c.loras || []).filter(fits).forEach((l) => {
    const real = S.loras.find((x) => x.name === l.name || shortName(x.name) === shortName(l.name));
    if (real && !S.st.loras.some((x) => x.name === real.name)) { S.st.loras.push({ name: real.name, weight: l.weight }); added++; }
  });
  if (added) { renderLoraChips(); persist(); }
  addToPrompt('@' + c.slug);
  HX.cur = c; hxRenderCurrent(); varHint();
  toast(`@${c.slug}` + (added ? ` + ${added} LoRA` : '') + (arch === 'anima' ? ' (prosa)' : ' (tags)'), 'ok');
}

if (typeof document !== 'undefined') setTimeout(() => { if (!$('#var-block')) varInjectBlock(); }, 900);

if (typeof module !== 'undefined') module.exports = { varRng, varExpand, varVariants, varHasTokens, varCharText, varDedupTags, VAR_MAX };
