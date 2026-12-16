/* Studio — clean UI for reForge. Talks to /sdapi/v1/* (needs --api) and /studio/api/* (sd-studio extension). */
'use strict';

/* ======================================================================= helpers */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r8 = (n) => Math.max(64, Math.round(n / 8) * 8);
const toDataURL = (b64) => (b64.startsWith('data:') ? b64 : 'data:image/png;base64,' + b64);
const blobToDataURL = (blob) => new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(blob); });
const dataURLToBlob = (d) => fetch(d).then((r) => r.blob());
const imgSize = (blob) => new Promise((res) => { const i = new Image(); i.onload = () => { res({ w: i.naturalWidth, h: i.naturalHeight }); URL.revokeObjectURL(i.src); }; i.onerror = () => res({ w: 0, h: 0 }); i.src = URL.createObjectURL(blob); });
const shortName = (title) => String(title || '').replace(/\s*\[[0-9a-f]+\]$/i, '').replace(/\.(safetensors|ckpt|pt|pth)$/i, '').split(/[\\/]/).pop();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage unavailable */ } },
};

const ICONS = {
  spark: '<path d="M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
  images: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="M21 15l-5-5L5 21"/>',
  cube: '<path d="M12 2l9 5v10l-9 5-9-5V7z"/><path d="M12 22V12M3 7l9 5 9-5"/>',
  bookmark: '<path d="M6 3h12v18l-6-4-6 4z"/>',
  classic: '<rect x="3" y="4" width="18" height="14" rx="2"/><path d="M8 21h8M12 18v3"/>',
  chev: '<path d="M9 6l6 6-6 6"/>',
  chevl: '<path d="M15 6l-6 6 6 6"/>',
  dice: '<rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="8.5" cy="8.5" r="1.2" fill="currentColor"/><circle cx="15.5" cy="15.5" r="1.2" fill="currentColor"/><circle cx="15.5" cy="8.5" r="1.2" fill="currentColor"/><circle cx="8.5" cy="15.5" r="1.2" fill="currentColor"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  star: '<path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2-5.5-2.9-5.5 2.9 1-6.2L3 9.6l6.2-.9z"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5M4 21h16"/>',
  upload: '<path d="M12 21V9M7 14l5-5 5 5M4 3h16"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  refresh: '<path d="M20 11a8 8 0 10-2.3 5.7M20 4v7h-7"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  redo: '<path d="M4 12a8 8 0 0114-5.3L20 9M20 4v5h-5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 012-2h10"/>',
  pencil: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  base: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 16l5-5 4 4 3-3 6 6"/>',
  film: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"/>',
};
const icon = (n) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[n] || ''}</svg>`;
function hydrateIcons(root = document) { $$('[data-icon]', root).forEach((e) => { if (!e.firstChild) e.innerHTML = icon(e.dataset.icon); }); }

function toast(msg, type = '') {
  const t = el('div', 'toast ' + type); t.textContent = msg;
  $('#toasts').append(t);
  setTimeout(() => t.remove(), type === 'err' ? 7000 : 3500);
}
function busy(text) { $('#busy-text').textContent = text || ''; $('#busy').hidden = !text; }

/* ======================================================================= API */
async function api(path, body, method) {
  const opts = { method: method || (body !== undefined ? 'POST' : 'GET'), headers: {} };
  if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  const res = await fetch(path, opts);
  if (!res.ok) {
    let detail = res.statusText;
    try { const j = await res.json(); detail = j.detail || j.error || j.errors || JSON.stringify(j); } catch { /* not json */ }
    const err = new Error(typeof detail === 'string' ? detail : JSON.stringify(detail));
    err.status = res.status;
    throw err;
  }
  const ct = res.headers.get('content-type') || '';
  return ct.includes('json') ? res.json() : res.text();
}

/* ======================================================================= IndexedDB history */
const DB = {
  db: null,
  open() {
    if (this.db) return Promise.resolve(this.db);
    return new Promise((res, rej) => {
      const rq = indexedDB.open('sd-studio', 1);
      rq.onupgradeneeded = () => { const s = rq.result.createObjectStore('images', { keyPath: 'id' }); s.createIndex('created', 'created'); };
      rq.onsuccess = () => { this.db = rq.result; res(this.db); };
      rq.onerror = () => rej(rq.error);
    });
  },
  async tx(mode, fn) {
    const db = await this.open();
    return new Promise((res, rej) => {
      const t = db.transaction('images', mode); const s = t.objectStore('images');
      const out = fn(s);
      t.oncomplete = () => res(out && out.result !== undefined ? out.result : out);
      t.onerror = () => rej(t.error);
    });
  },
  /*
   * In-memory copy of the store (Map id -> record), filled by the first all().
   * "Creaciones" re-filters on every keystroke/chip; re-reading thousands of records from
   * IndexedDB each time was the slow part. Records hold Blob references (disk-backed), so the
   * cache costs little memory. Writes update it synchronously; writes issued while the first
   * getAll() is still loading are queued in `ops` and replayed on top of its result, because a
   * readonly getAll() started before a put() never sees that put.
   */
  cache: null,
  loading: null,
  ops: [],
  /** Mirror one write into the cache (or queue it while the cache is loading). */
  note(op, x) {
    if (this.cache) { if (op === 'put') this.cache.set(x.id, x); else this.cache.delete(x); }
    else if (this.loading) this.ops.push([op, x]);
  },
  put(r) { this.note('put', r); return this.tx('readwrite', (s) => s.put(r)); },
  del(id) { this.note('del', id); return this.tx('readwrite', (s) => s.delete(id)); },
  /** Save several records in one transaction. @param {object[]} rs */
  putMany(rs) { rs.forEach((r) => this.note('put', r)); return this.tx('readwrite', (s) => { rs.forEach((r) => s.put(r)); }); },
  /** Delete several records in one transaction. @param {string[]} ids */
  delMany(ids) { ids.forEach((id) => this.note('del', id)); return this.tx('readwrite', (s) => { ids.forEach((id) => s.delete(id)); }); },
  /**
   * Every record (unordered). Returns a new array each call; the records themselves are shared
   * with the cache, so mutate them only together with a put().
   * @returns {Promise<object[]>}
   */
  async all() {
    if (!this.cache) {
      this.loading ||= this.tx('readonly', (s) => s.getAll()).then((rows) => {
        const m = new Map(rows.map((r) => [r.id, r]));
        this.ops.forEach(([op, x]) => { if (op === 'put') m.set(x.id, x); else m.delete(x); });
        this.ops = []; this.cache = m; this.loading = null;
        return m;
      }, (e) => { this.loading = null; this.ops = []; throw e; }); // let the next call retry
      await this.loading;
    }
    return [...this.cache.values()];
  },
};
const urlCache = new Map();
/** Object URL of a record's file (PNG, or MP4 for kind 'video'). */
function recURL(r) { if (!urlCache.has(r.id)) urlCache.set(r.id, URL.createObjectURL(r.blob)); return urlCache.get(r.id); }
/** Object URL of an image to show for a record: the poster frame for videos, the file itself otherwise. */
function thumbURL(r) {
  if (r.thumb) {
    const k = r.id + ':thumb';
    if (!urlCache.has(k)) urlCache.set(k, URL.createObjectURL(r.thumb));
    return urlCache.get(k);
  }
  if (r.kind !== 'video' || !r.poster) return recURL(r);
  const k = r.id + ':poster';
  if (!urlCache.has(k)) urlCache.set(k, URL.createObjectURL(r.poster));
  return urlCache.get(k);
}

/* ----------------------------------------------------------------------- thumbnails
 * Grids used to show every record's full PNG (1-3 MB, 1024+ px each): opening "Creaciones"
 * decoded the whole history at once. Now each record gets a small WebP (`r.thumb`, saved in
 * IndexedDB) the first time its card gets near the viewport; later visits show it right away.
 */
const THUMB_W = 384;      // thumbnail width in px (cards are ~200-300 px wide, room for HiDPI)
const THUMB_JOBS = 3;     // thumbnails generated at the same time
const thumbWait = [];     // pending { r, img } jobs, in the order their cards became visible
let thumbBusy = 0;

/**
 * Build the small WebP preview of a record.
 * @param {object} r  history record (uses the video poster when there is one)
 * @returns {Promise<Blob|null>} null when the image is already small or cannot be decoded
 */
async function makeThumb(r) {
  const src = r.kind === 'video' ? r.poster : r.blob;
  if (!src) return null;
  try {
    const full = await createImageBitmap(src);
    if (full.width <= THUMB_W) { full.close(); return null; } // already small: show the file itself
    const w = THUMB_W, h = Math.round(full.height * THUMB_W / full.width);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d'); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(full, 0, 0, w, h);
    full.close();
    return await new Promise((res) => c.toBlob(res, 'image/webp', 0.82));
  } catch { return null; }
}
/** Run queued thumbnail jobs, at most THUMB_JOBS at a time. */
function pumpThumbs() {
  while (thumbBusy < THUMB_JOBS && thumbWait.length) {
    const { r, img } = thumbWait.shift();
    if (!img.isConnected) continue; // the grid was re-rendered meanwhile
    thumbBusy++;
    (async () => {
      const t = r.thumb || await makeThumb(r);
      if (t && !r.thumb) { r.thumb = t; DB.put(r).catch(() => {}); }
      if (!t) r.thumb = null; // "no thumbnail" (small or undecodable): don't retry this session
      img.src = thumbURL(r);
    })().finally(() => { thumbBusy--; pumpThumbs(); });
  }
}
const thumbObserver = new IntersectionObserver((entries) => {
  entries.forEach((e) => {
    if (!e.isIntersecting) return;
    thumbObserver.unobserve(e.target);
    thumbWait.push({ r: e.target._rec, img: e.target });
  });
  pumpThumbs();
}, { rootMargin: '600px 0px' });
/**
 * Point `img` at the record's thumbnail. When it has none yet, it is made once the image gets
 * near the viewport, so grids never decode the full file.
 * @param {HTMLImageElement} img
 * @param {object} r  history record
 */
function setThumb(img, r) {
  if (r.thumb || r.thumb === null) { img.src = thumbURL(r); return; }
  if (r.w && r.h) img.style.aspectRatio = `${r.w} / ${r.h}`; // keeps the masonry stable while empty
  img._rec = r; thumbObserver.observe(img);
}
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

/* ======================================================================= constants & state */
const ASPECTS = [
  { id: '3:4', w: 960, h: 1280, label: '3:4' },
  { id: '1:1', w: 1024, h: 1024, label: '1:1' },
  { id: '4:3', w: 1280, h: 960, label: '4:3' },
  { id: '9:16', w: 768, h: 1344, label: '9:16' },
  { id: '16:9', w: 1344, h: 768, label: '16:9' },
  { id: 'custom', w: 0, h: 0, label: 'Custom' },
];
const COUNTS = [1, 2, 4, 6, 8];
const QUALITY = {
  fast: { steps: 20, hires: false, adetailer: false },
  sharp: { steps: 28, hires: true, adetailer: false },
  max: { steps: 28, hires: true, adetailer: true },
};
const DEFAULT_NEG = 'lowres, worst quality, low quality, bad anatomy, bad hands, extra fingers, missing fingers, deformed, blurry, jpeg artifacts, watermark, signature, text, username';
// Standard Wan 2.x negative prompt (English version of the official one). With CFG 1 it has no effect;
// it matters only if CFG is raised (no lightx2v LoRA).
const WAN_NEG = 'vivid colors, overexposed, static, blurry details, subtitles, style, artwork, painting, still image, overall gray, worst quality, low quality, jpeg artifacts, ugly, deformed, extra fingers, poorly drawn hands, poorly drawn face, malformed limbs, fused fingers, frozen frame, cluttered background, three legs, crowded background, walking backwards';
const DEFAULTS = {
  prompt: '', negative: DEFAULT_NEG, aspect: '3:4', width: 960, height: 1280, quality: 'sharp', count: 1, seed: -1,
  sampler: 'DPM++ 2M', scheduler: 'Karras', steps: 28, cfg: 6, clip: 2,
  hires: true, hrScale: 1.5, hrDenoise: 0.35, hrSteps: 14, hrUpscaler: '', adetailer: false, adDenoise: 0.4, adConfidence: 0.3,
  subseed: -1, subseedStrength: 0, loras: [], vae: 'Automatic',
  te: 'Automatic', qwen35: true, // text encoder module (Neo) and Anima 3.8B's extra Qwen3.5 4B encoder
  couple: null, // Personajes por zona (couple.js coupleDefault); null and not an object: DEFAULTS is copied shallowly
  baseDenoise: 0.45, baseMode: 'edit', baseSize: 'image', baseFit: 1,
  poseWeight: 0.9, ipaOn: true, ipaWeight: 0.7, // Referencia (ControlNet unit strength / IP-Adapter)
  // Referencia: guidance_end (fraction of the steps the map guides). null = the type's default (CN_TYPES[type].end).
  // Anima with a pose map: 0.2 copies only the composition (anima-poses method B), 0.5 also the silhouette (method A).
  poseEnd: null,
  cnType: 'pose', cnSketch: false, // Referencia: CN_TYPES key; lineart only: the image is the user's own sketch
  cnRegional: false, // Maniquí 3D from Escena 3D: add the anima_regional unit (one flat colour per person)
  // Categorías activas (#gen-tags): comma list saved as r.tags on every image this panel queues (see enqueue).
  // Not in CONFIG_KEYS on purpose: saved configs are reused across projects, categories are not.
  tags: '',
  ...VID_DEFAULTS(),
};
/**
 * Video (Wan 2.2 I2V) settings, kept in S.st with a `vid` prefix so they persist with the rest
 * but never enter presets (CONFIG_KEYS). Values follow Neo's "wan" preset + lightx2v 4-step LoRA:
 * Euler/Simple, 4 steps, CFG 1, shift 5.
 */
function VID_DEFAULTS() {
  return {
    vidPrompt: '', vidNegative: WAN_NEG, vidFrames: 49, vidRes: 480,
    vidSteps: 4, vidShift: 5, vidLora: 1, vidCfg: 1, vidSeed: -1,
  };
}
const ADV_KEYS = ['sampler', 'scheduler', 'steps', 'cfg', 'clip', 'subseed', 'subseedStrength', 'hrScale', 'hrDenoise', 'hrSteps', 'adDenoise', 'adConfidence'];
const VID_ADV_KEYS = ['vidSteps', 'vidShift', 'vidLora', 'vidCfg'];
const KIND_LABEL = { txt2img: 'Generar', img2img: 'Transformar', upscale: 'Upscale x2', refine: 'Refinar', fix: 'Caras/manos', variation: 'Variación', zone: 'Zona', addchar: 'Personaje +', upload: 'Subida', video: 'Video', api: 'Por API' };
/** Wan output size per quality: target pixel area (long×short side of the 16:9 reference). */
const VID_RES = { 480: 832 * 480, 576: 1024 * 576, 720: 1280 * 720 };
const VID_FPS = 16; // fixed in Forge Neo (modules/images.py save_video)
/** Checkpoints / LoRAs that belong to the video pipeline; hidden from the image model pickers. */
const isVideoModel = (name) => /(^|[^a-z])(i2v|t2v|wan2[._-]?[12])/i.test(String(name || ''));
const isVideoLora = (name) => /lightx2v|wan2[._-]?[12]/i.test(String(name || ''));

const S = {
  st: { ...DEFAULTS, ...store.get('studio.settings', {}) },
  models: [], vaes: [], loras: [], loraNames: {}, loraCats: {}, loraFavs: new Set(), samplers: [], schedulers: [], upscalers: [],
  hasAD: false, hasCouple: false, hasSep: false, apiOk: false, model: '', ultra: '',
  neo: false, // true when the server is Forge Neo (detected in loadVaes(): no /sdapi/v1/sd-vae route)
  queue: [], running: null, lastRecord: null, coverBust: Date.now(),
  previews: null, // {checkpoint:Set, lora:Set} of names with a cover; null = unknown -> always try
  base: null, // { dataURL, blob, w, h, src, info } - session only (too heavy for localStorage)
  pose: null, // pose reference: { dataURL, blob, w, h, src, url, map } - session only; map = detected skeleton
  hasCN: false, cn: {}, // ControlNet extension present + model name per kind (pose, depth, lineart, canny, tile, ipa); loadControlNet
  pngInfo: null,
  allModels: [], allLoras: [], // unfiltered server lists (models/loras above hide the video ones)
  compat: null, // /studio/api/compat: { checkpoints: {title: {arch, family}}, loras: {name: {arch, family}} }; null = unknown
  vidBase: null, // start image of the Video view: { blob, dataURL, w, h, src, url }
  vidModels: null, // /studio/api/video-models result: { ok, missing, high, low, te, vae, lora, lora_low }
};
let saveTimer;
function persist() { clearTimeout(saveTimer); saveTimer = setTimeout(() => store.set('studio.settings', S.st), 250); }

/* ======================================================================= settings <-> UI */
function renderStatic() {
  const ac = $('#aspect-chips');
  ASPECTS.forEach((a) => {
    const b = el('button', 'chip'); b.type = 'button'; b.dataset.aspect = a.id;
    const box = a.w ? `<i class="ar" style="width:${Math.round(a.w / 96)}px;height:${Math.round(a.h / 96)}px"></i>` : '';
    b.innerHTML = box + a.label;
    b.onclick = () => { S.st.aspect = a.id; if (a.w) { S.st.width = a.w; S.st.height = a.h; } syncUI(); persist(); };
    ac.append(b);
  });
  const cc = $('#count-chips');
  COUNTS.forEach((n) => {
    const b = el('button', 'chip', n === 1 ? '1 imagen' : `${n}`); b.type = 'button'; b.dataset.count = n;
    b.onclick = () => { S.st.count = n; syncUI(); persist(); };
    cc.append(b);
  });
  $$('#quality-seg button').forEach((b) => b.onclick = () => { applyQuality(b.dataset.q); });
}

function applyQuality(q) {
  S.st.quality = q;
  Object.assign(S.st, QUALITY[q]);
  if (!S.hasAD) S.st.adetailer = false;
  syncUI(); persist();
}

/** Push S.st into every input. */
function syncUI() {
  const st = S.st;
  if ($('#prompt').value !== st.prompt) $('#prompt').value = st.prompt;
  if ($('#negative').value !== st.negative) $('#negative').value = st.negative;
  if ($('#gen-tags').value !== (st.tags || '')) $('#gen-tags').value = st.tags || '';
  $$('#aspect-chips .chip').forEach((b) => b.classList.toggle('active', b.dataset.aspect === st.aspect));
  $('#custom-size').hidden = st.aspect !== 'custom';
  $('#cw').value = st.width; $('#ch').value = st.height;
  const i2i = usesImg2img(st), pr = poseRoute(st);
  if (i2i) {
    const [w, h] = baseSize(st);
    $('#size-label').textContent = `${w} × ${h}` + (st.baseSize === 'image' ? ' (de la imagen)' : '');
  } else if (pr !== 'none') {
    const [w, h] = poseSize();
    $('#size-label').textContent = `${w} × ${h} (de la pose)` + (st.hires ? ` → ${r8(w * st.hrScale)} × ${r8(h * st.hrScale)}` : '');
  } else {
    $('#size-label').textContent = `${st.width} × ${st.height}` + (st.hires ? ` → ${r8(st.width * st.hrScale)} × ${r8(st.height * st.hrScale)}` : '');
  }
  $('#aspect-block').classList.toggle('dim', (i2i && st.baseSize === 'image') || (!i2i && pr !== 'none'));
  $$('#count-chips .chip').forEach((b) => b.classList.toggle('active', +b.dataset.count === st.count));
  $$('#quality-seg button').forEach((b) => b.classList.toggle('active', b.dataset.q === st.quality));
  $('#seed').value = st.seed >= 0 ? st.seed : '';
  setSel('#sampler', st.sampler); setSel('#scheduler', st.scheduler); setSel('#hr-upscaler', st.hrUpscaler);
  setRange('steps', st.steps); setRange('cfg', st.cfg); setRange('clip', st.clip);
  setRange('hr-scale', st.hrScale); setRange('hr-denoise', st.hrDenoise); setRange('hr-steps', st.hrSteps);
  setRange('ad-denoise', st.adDenoise); setRange('ad-confidence', st.adConfidence);
  setRange('subseed-strength', st.subseedStrength); setRange('base-denoise', st.baseDenoise);
  setRange('pose-weight', st.poseWeight); setRange('ipa-weight', st.ipaWeight); setRange('pose-end', cnEnd(st));
  $('#subseed').value = st.subseed >= 0 ? st.subseed : '';
  // Mejoras (main panel): Face fix / Enhance Details (HiRes) / VAE Model
  const ff = $('#face-fix'), eh = $('#enhance-hires');
  ff.checked = st.adetailer && S.hasAD; ff.disabled = !S.hasAD;
  $('#face-fix-row').classList.toggle('disabled', !S.hasAD);
  $('#face-fix-hint').textContent = S.hasAD ? 're-dibuja caras y manos (ADetailer)' : 'ADetailer no instalado';
  eh.checked = st.hires && !i2i; eh.disabled = i2i;
  $('#enhance-hires-row').classList.toggle('disabled', i2i);
  $('#enhance-hires-hint').textContent = i2i ? 'no aplica con imagen base (img2img)' : 'genera más grande y re-detalla';
  setSel('#vae-select', st.vae);
  syncTeUI();
  $('#hires-fields').hidden = !st.hires; $('#ad-fields').hidden = !st.adetailer;
  $('#hires-off-note').hidden = st.hires; $('#ad-off-note').hidden = st.adetailer;
  $('#ad-wrap').hidden = !S.hasAD;
  renderBase(); renderPose(); renderSeedLast(); renderCouple();
  renderLoraChips();
  setStatus();
}
function setSel(sel, v) { const s = $(sel); if ([...s.options].some((o) => o.value === v)) s.value = v; }
function setRange(id, v) { const r = $('#' + id); if (!r) return; r.value = v; paintRange(r); }

/** Paint slider fill (--p) and sync the numeric box next to it. */
function paintRange(r) {
  const min = +r.min || 0, max = +r.max || 100;
  r.style.setProperty('--p', ((+r.value - min) / (max - min)) * 100 + '%');
  const num = r._num; if (num && document.activeElement !== num) num.value = r.value;
}

/** Upgrade every range: wrap + default marker, editable number box, double-click label = default. */
function enhanceRanges(root = document) {
  $$('input[type=range]', root).forEach((r) => {
    if (r._enhanced) return; r._enhanced = true;
    const field = r.closest('.field');
    const def = r.dataset.def;
    if (def !== undefined) {
      const wrap = el('div', 'range-wrap'); r.replaceWith(wrap); wrap.append(r);
      const mark = el('i', 'def-mark'); mark.style.left = `calc(9px + (100% - 18px) * ${(def - r.min) / (r.max - r.min)})`; wrap.prepend(mark);
    }
    const num = field && $('.field-head .num', field);
    if (num) {
      r._num = num; num.min = r.min; num.max = r.max; num.step = r.step;
      const commit = () => {
        let v = parseFloat(num.value); if (!Number.isFinite(v)) v = +r.value;
        v = Math.min(+r.max, Math.max(+r.min, v)); r.value = v; num.value = r.value;
        r.dispatchEvent(new Event('input', { bubbles: true }));
      };
      num.addEventListener('change', commit);
      num.addEventListener('keydown', (e) => { if (e.key === 'Enter') { commit(); num.blur(); } });
    }
    const label = field && $('.field-head > span', field);
    if (label && def !== undefined) {
      label.title = `Doble clic: volver a ${def}`;
      label.addEventListener('dblclick', () => { r.value = def; r.dispatchEvent(new Event('input', { bubbles: true })); });
    }
    paintRange(r);
  });
}

/** Mark quality as "custom" when advanced values diverge from the preset. */
function reconcileQuality() {
  const q = QUALITY[S.st.quality];
  if (q && (q.steps !== S.st.steps || q.hires !== S.st.hires || q.adetailer !== S.st.adetailer)) S.st.quality = 'custom';
}

function bindInputs() {
  // re-render LoRA chips (debounced) so the ★ trigger state follows manual edits of the prompt
  let chipTimer = 0;
  $('#prompt').addEventListener('input', (e) => {
    S.st.prompt = e.target.value; persist();
    clearTimeout(chipTimer); chipTimer = setTimeout(() => { try { renderLoraChips(); } catch { /* vista no montada */ } }, 200);
  });
  $('#negative').addEventListener('input', (e) => { S.st.negative = e.target.value; persist(); });
  $('#gen-tags').addEventListener('input', (e) => { S.st.tags = e.target.value; persist(); });
  $('#prompt').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); generate(); } });
  const sizeIn = () => { S.st.width = r8(+$('#cw').value || 1024); S.st.height = r8(+$('#ch').value || 1024); syncUI(); persist(); };
  $('#cw').addEventListener('change', sizeIn); $('#ch').addEventListener('change', sizeIn);
  $('#seed').addEventListener('change', (e) => { const v = parseInt(e.target.value, 10); S.st.seed = Number.isFinite(v) && v >= 0 ? v : -1; persist(); });
  $('#seed-random').onclick = () => { S.st.seed = -1; syncUI(); persist(); };
  const num = (id, key, quality) => $('#' + id).addEventListener('input', (e) => {
    S.st[key] = +e.target.value; paintRange(e.target);
    if (quality) reconcileQuality();
    $$('#quality-seg button').forEach((b) => b.classList.toggle('active', b.dataset.q === S.st.quality));
    if (key === 'hrScale') syncUI();
    if (key === 'baseDenoise') renderBase();
    persist();
  });
  num('steps', 'steps', true); num('cfg', 'cfg'); num('clip', 'clip'); num('hr-scale', 'hrScale'); num('hr-denoise', 'hrDenoise');
  num('hr-steps', 'hrSteps'); num('ad-denoise', 'adDenoise'); num('ad-confidence', 'adConfidence');
  num('subseed-strength', 'subseedStrength'); num('base-denoise', 'baseDenoise');
  num('pose-weight', 'poseWeight'); num('ipa-weight', 'ipaWeight'); num('pose-end', 'poseEnd');
  $('#subseed').addEventListener('change', (e) => { const v = parseInt(e.target.value, 10); S.st.subseed = Number.isFinite(v) && v >= 0 ? v : -1; persist(); });
  $('#subseed-random').onclick = () => { S.st.subseed = -1; syncUI(); persist(); };
  $('#adv-reset').onclick = (e) => {
    e.preventDefault(); e.stopPropagation();
    ADV_KEYS.forEach((k) => { S.st[k] = DEFAULTS[k]; });
    if (S.samplers.length && !S.samplers.some((x) => x.name === S.st.sampler)) S.st.sampler = S.samplers[0].name;
    applyQuality(QUALITY[S.st.quality] ? S.st.quality : 'sharp');
    toast('Avanzado restablecido.');
  };
  $('#seed-last').onclick = () => { if (S.lastRecord?.seed >= 0) { S.st.seed = S.lastRecord.seed; syncUI(); persist(); } };
  bindBase(); bindPose(); bindCouple();
  $('#sampler').onchange = (e) => { S.st.sampler = e.target.value; persist(); };
  $('#scheduler').onchange = (e) => { S.st.scheduler = e.target.value; persist(); };
  $('#hr-upscaler').onchange = (e) => { S.st.hrUpscaler = e.target.value; persist(); };
  $('#enhance-hires').onchange = (e) => { S.st.hires = e.target.checked; reconcileQuality(); syncUI(); persist(); };
  $('#face-fix').onchange = (e) => { S.st.adetailer = e.target.checked; reconcileQuality(); syncUI(); persist(); };
  $('#vae-select').onchange = (e) => setVae(e.target.value);
  $('#te-select').onchange = (e) => { S.st.te = e.target.value; persist(); renderModelCard(); };
  $('#qwen35').onchange = (e) => { S.st.qwen35 = e.target.checked; persist(); };
  $('#generate').onclick = () => generate(); // sin el evento: generate(st) recibe settings (variations.js)
  $('#save-config').onclick = saveCurrentConfig;
  $('#model-card').onclick = () => openPicker('checkpoint');
  $('#add-lora').onclick = () => openPicker('lora');
}

/* ======================================================================= server data */
/**
 * VAE list for the current backend. Sets S.neo as a side effect.
 * - reForge / A1111: GET /sdapi/v1/sd-vae -> [{model_name, filename}].
 * - Forge Neo: that route was removed; GET /sdapi/v1/sd-modules returns VAEs AND text encoders mixed,
 *   so keep only files living in a "VAE" folder (Neo scans models/VAE + --vae-dirs for VAEs,
 *   models/text_encoder + --text-encoder-dirs for text encoders).
 * @returns {Promise<Array<{model_name: string, filename: string}>>}
 */
async function loadVaes() {
  try { const v = await api('/sdapi/v1/sd-vae'); S.neo = false; return v; } catch (e) { if (e.status !== 404) throw e; }
  const mods = await api('/sdapi/v1/sd-modules');
  S.neo = true;
  S.modules = mods; // VAEs + text encoders: requiredModules() picks from here
  return mods.filter((m) => /[\\/]vae[\\/]/i.test(m.filename || ''));
}

/* ----------------------------------------------------------------------- VAE / TE domain per checkpoint */
/** Architecture of a checkpoint ('sdxl', 'anima'…) from /studio/api/compat, '' when unknown. */
const ckptArch = (title = S.model) => S.compat?.checkpoints?.[title]?.arch || '';
/**
 * Components an architecture cannot run without (server ARCH_NEEDS), e.g. Anima: Qwen3 TE + Qwen/Wan VAE.
 * @returns {Array<{kind: 'vae'|'te', label: string, dir: string}>}  [] for SDXL/SD1.5 (own VAE + TE)
 */
const archNeeds = (title = S.model) => S.compat?.needs?.[ckptArch(title)] || [];
/** True when the checkpoint's VAE travels as a Neo module (with its TE) instead of the per-request override. */
const vaeAsModule = (title = S.model) => archNeeds(title).some((n) => n.kind === 'vae');
/**
 * Whether a VAE / TE module file can be used with a checkpoint.
 * Unknown module or unknown checkpoint architecture -> true (shown; the server could not tell).
 * @param {string} name   module file name (model_name of /sdapi/v1/sd-modules)
 * @param {string} [title] checkpoint title, default the active one
 */
function fitsModel(name, title = S.model) {
  const m = S.compat?.modules?.[name], a = ckptArch(title);
  if (!m || !m.arch?.length || !a) return true;
  return m.arch.includes(a);
}
/** Preferred file per architecture when several fit (Anima's own VAE before the Wan one). */
const MODULE_PREFER = { anima: /qwen/i };
/**
 * Modules (Forge Neo) to load with a checkpoint, and what is missing.
 * Only files confirmed for the architecture count (unknown ones are not loaded blindly).
 * The VAE is the one picked in Studio (S.st.vae) when it fits, else the preferred / first compatible.
 * @param {string} [title] checkpoint title, default the active one
 * @param {string} [vae]   VAE choice ('Automatic' = preferred), default the one picked in Studio
 * @returns {{mods: string[], missing: Array<{kind, label, dir}>}}  mods = module file names; [] for SDXL
 */
function requiredModules(title = S.model, vae = S.st.vae, te = S.st.te) {
  const needs = archNeeds(title), a = ckptArch(title), mods = [], missing = [];
  const prefer = MODULE_PREFER[a];
  needs.forEach((n) => {
    const cands = (S.modules || []).map((m) => m.model_name)
      .filter((f) => S.compat?.modules?.[f]?.kind === n.kind && S.compat.modules[f].arch?.includes(a) && !mods.includes(f))
      .sort((x, y) => (prefer ? Number(!prefer.test(x)) - Number(!prefer.test(y)) : 0) || x.localeCompare(y));
    // the user's pick wins: VAE among confirmed files; TE also among unconfirmed ones (teChoices)
    const pick = n.kind === 'vae' && cands.includes(vae) ? vae
      : n.kind === 'te' && te !== 'Automatic' && teChoices(title).some(([f]) => f === te) ? te : cands[0];
    if (pick) mods.push(pick); else missing.push(n);
  });
  return { mods, missing };
}
/**
 * Text encoders the user can pick for a checkpoint (Forge Neo modules of kind 'te').
 * Confirmed for its architecture first, then files Studio could not identify (arch [] -> label "(?)"),
 * so a text encoder added later can be tried even before Studio learns its layout. Files known to belong
 * to another architecture (umt5 for Wan, Qwen3.5 4B for the Anima 3.8B extension…) are left out.
 * @param {string} [title] checkpoint title, default the active one
 * @returns {Array<[string, string]>}  [file name, label]; [] when the architecture needs no TE module
 */
function teChoices(title = S.model) {
  if (!archNeeds(title).some((n) => n.kind === 'te')) return [];
  const a = ckptArch(title), mods = S.compat?.modules || {};
  const tes = (S.modules || []).map((m) => m.model_name).filter((f) => mods[f]?.kind === 'te');
  const ok = tes.filter((f) => mods[f].arch?.includes(a)).sort();
  const unk = tes.filter((f) => !mods[f].arch?.length).sort();
  return [...ok.map((f) => [f, shortName(f)]), ...unk.map((f) => [f, shortName(f) + ' (?)'])];
}
/** True when the checkpoint is an Anima 3.8B bundle that also runs Qwen3.5 4B (forge-anima-3.8B extension). */
const usesQwen35 = (title = S.model) => !!S.compat?.checkpoints?.[title]?.qwen35;
/** Whether a Qwen3.5 4B file is in models/text_encoder (the extension finds it by name). */
const hasQwen35File = () => Object.values(S.compat?.modules || {}).some((m) => m.arch?.includes('anima-qwen35'));
/**
 * Rebuild the Text encoder select and the Qwen3.5 switch for the active checkpoint.
 * Hidden for architectures with their own TE (SDXL…). A saved pick that no longer fits falls back to
 * 'Automatic' (= first confirmed file, the one requiredModules would load anyway).
 */
function syncTeUI() {
  const choices = teChoices();
  $('#te-field').hidden = !choices.length;
  if (choices.length) {
    if (S.st.te !== 'Automatic' && !choices.some(([f]) => f === S.st.te)) S.st.te = 'Automatic';
    const auto = requiredModules(S.model, S.st.vae, 'Automatic').mods.find((f) => S.compat.modules[f]?.kind === 'te');
    fillSelect('#te-select', ['Automatic', ...choices.map(([f]) => f)], [auto ? `Automático (${shortName(auto)})` : 'Automático', ...choices.map(([, l]) => l)]);
    setSel('#te-select', S.st.te);
  }
  const q = usesQwen35(), file = hasQwen35File();
  $('#qwen35-row').hidden = !q || !S.qwen35Ext;
  const sw = $('#qwen35'); sw.checked = S.st.qwen35 && file; sw.disabled = !file;
  $('#qwen35-row').classList.toggle('disabled', !file);
  $('#qwen35-hint').textContent = file ? 'encoder extra del 3.8B; apagado = solo el text encoder de arriba' : 'falta qwen35_4b.safetensors en models/text_encoder';
}
/** One-line message for missing components, or '' when the checkpoint has all it needs. */
function missingText(title = S.model) {
  const { missing } = requiredModules(title);
  if (!missing.length) return '';
  return `${ARCH_LABEL[ckptArch(title)] || shortName(title)} necesita: ` + missing.map((n) => `${n.label} en ${n.dir}`).join('; ');
}
/**
 * After the active checkpoint changes architecture: remember the VAE used with the old one and restore the
 * one last used with the new one (per architecture, localStorage studio.vae.<arch>), so an SDXL VAE never
 * reaches Anima and vice versa. Falls back to 'Automatic' when the remembered one is gone or does not fit.
 * @param {string} prevTitle  checkpoint that was active before
 */
function swapVaeDomain(prevTitle) {
  const from = ckptArch(prevTitle), to = ckptArch();
  if (from === to) return;
  if (from) store.set('studio.vae.' + from, S.st.vae);
  const saved = resolveVae(store.get('studio.vae.' + to, 'Automatic'));
  S.st.vae = saved && (['Automatic', 'None'].includes(saved) || fitsModel(saved)) ? saved : 'Automatic';
  if (S.st.vae === 'None' && vaeAsModule()) S.st.vae = 'Automatic';
  persist();
}
/**
 * Value for override_settings.sd_vae, per backend.
 * reForge accepts a VAE name or 'Automatic'/'None'. Neo passes the value straight to
 * load_torch_file(), so it needs the file PATH, and 'Automatic'/'None' must be omitted
 * (undefined -> key dropped by JSON.stringify -> checkpoint's own VAE).
 * @param {string} name  VAE option value (model_name, 'Automatic' or 'None')
 * @returns {string|undefined}
 */
function vaeOverride(name) {
  // Anima & co.: the VAE is loaded as a module with the text encoder (ensureImageModel), not overridden.
  if (vaeAsModule()) return undefined;
  let v = resolveVae(name) || 'Automatic';
  if (!['Automatic', 'None'].includes(v) && !fitsModel(v)) v = 'Automatic'; // other domain (e.g. Wan VAE on SDXL)
  if (!S.neo) return v;
  return S.vaes.find((x) => x.model_name === v)?.filename;
}

async function loadServer() {
  try {
    const [models, vaes, loras, allSamplers, schedulers, upscalers, latent, scripts, opts] = await Promise.all([
      api('/sdapi/v1/sd-models'), loadVaes(), api('/sdapi/v1/loras').catch(() => []),
      api('/sdapi/v1/samplers'), api('/sdapi/v1/schedulers').catch(() => []), api('/sdapi/v1/upscalers'),
      api('/sdapi/v1/latent-upscale-modes').catch(() => []), api('/sdapi/v1/scripts').catch(() => ({})), api('/sdapi/v1/options'),
    ]);
    // Hide rectified-flow samplers (Forge Neo: "DPM++ 2s a RF", alias "Flux Realistic"). They are meant
    // for flow models (Flux, Anima…) and on SDXL return a flat gray image, but Neo lists them with no flag.
    // Studio only drives SDXL for now; revisit when flow models are supported (fase 2).
    const samplers = allSamplers.filter((s) => !/ RF$|^Flux Realistic$/i.test(s.name));
    const [loraNames, compat, loraCats, loraFavs] = await Promise.all([
      api('/studio/api/lora-names').catch(() => ({})), api('/studio/api/compat').catch(() => null),
      api('/studio/api/lora-categories').catch(() => ({})),
      api('/studio/api/lora-favorites').catch(() => []),
    ]);
    S.compat = compat; S.loraCats = loraCats || {}; S.loraFavs = new Set(Array.isArray(loraFavs) ? loraFavs : []);
    const pv = await api('/studio/api/previews').catch(() => null);
    S.previews = pv ? { checkpoint: new Set(pv.checkpoint), lora: new Set(pv.lora) } : null;
    // Video checkpoints (Wan) and their LoRAs only work in the Video view: keep them out of the image pickers.
    const imgModels = models.filter((m) => !isVideoModel(m.title));
    const imgLoras = loras.filter((l) => !isVideoLora(l.name));
    Object.assign(S, { models: imgModels, allModels: models, vaes, loras: imgLoras, allLoras: loras, loraNames, samplers, schedulers, upscalers, apiOk: true });
    S.hasAD = [...(scripts.txt2img || [])].some((n) => /adetailer/i.test(n));
    S.hasCouple = ['txt2img', 'img2img'].every((k) => (scripts[k] || []).includes('forge couple'));
    // Anima Separation (extensions/sd-forge-anima-separation): the "Siluetas 3D" method of Personajes por zona
    S.hasSep = ['txt2img', 'img2img'].every((k) => (scripts[k] || []).includes('anima separation'));
    // Extra ADetailer detectors (e.g. an NSFW YOLO dropped in models/adetailer) become zone options
    // `model:<file>`; the built-in ones (LORA_ZONES), the -s variants and mediapipe are left out.
    S.adExtraModels = [];
    const srvInfo = await serverModel().catch(() => null);
    S.qwen35Ext = srvInfo?.qwen35_off !== null && srvInfo?.qwen35_off !== undefined; // forge-anima-3.8B installed
    if (S.hasAD) {
      AD_MAX_UNITS = Number(srvInfo?.ad_max_models) || AD_MAX_UNITS;
      const ad = await api('/adetailer/v1/ad_model').catch(() => null);
      const known = new Set(Object.values(LORA_ZONES).map((z) => z.model));
      S.adExtraModels = ((ad && ad.ad_model) || []).filter((m) => !known.has(m) && !/^mediapipe|^(face|hand|person)_yolov8s|^yolov8x-world/i.test(m));
    }
    await loadControlNet(scripts);
    S.bank = await api('/studio/api/pose-bank').catch(() => null) || { available: false, items: [] }; // Referencia -> banco
    // After a video job the server stays on the Wan checkpoint. The image side keeps working with the
    // last image model the user picked (re-loaded by ensureImageModel() before the next image job).
    // Neo may store the checkpoint without its " [hash]" suffix (e.g. picked in the classic UI): map it to the
    // listed title, or the compat lookups (architecture, modules, TE choices) would find nothing.
    const rawSrv = opts.sd_model_checkpoint || '';
    const srv = (models.find((m) => m.title === rawSrv || m.title.replace(/ \[[0-9a-f]+\]$/i, '') === rawSrv || m.model_name === rawSrv.replace(/\.[^.]+$/, '')) || {}).title || rawSrv;
    const remembered = store.get('studio.imageModel', '');
    S.model = !isVideoModel(srv) ? srv : (imgModels.find((m) => m.title === remembered) || imgModels[0] || {}).title || srv;
    if (!isVideoModel(S.model)) store.set('studio.imageModel', S.model);
    cnPick(); // ControlNet models depend on the active checkpoint's architecture
    const vae = resolveVae(S.st.vae);
    if (!vae) toast('VAE guardado no encontrado: ' + S.st.vae + '. Usando Automático.', 'err');
    // a saved VAE from another domain (e.g. SDXL VAE while the active model is Anima) silently resets
    S.st.vae = vae && (['Automatic', 'None'].includes(vae) || fitsModel(vae)) && !(vae === 'None' && vaeAsModule()) ? vae : 'Automatic';
    refillVaeSelect();
    S.ultra = (upscalers.find((u) => /ultrasharp/i.test(u.name)) || upscalers.find((u) => /R-ESRGAN 4x\+$/.test(u.name)) || upscalers.find((u) => u.name !== 'None') || {}).name || 'Lanczos';
    if (opts.show_progress_every_n_steps > 3 || opts.show_progress_every_n_steps < 1) api('/sdapi/v1/options', { show_progress_every_n_steps: 3, live_previews_enable: true }).catch(() => {});

    fillSelect('#sampler', samplers.map((s) => s.name));
    fillSelect('#scheduler', schedulers.map((s) => s.label || s.name), schedulers.map((s) => s.label || s.name));
    const hrNames = [...latent.map((l) => l.name), ...upscalers.map((u) => u.name).filter((n) => n !== 'None')];
    fillSelect('#hr-upscaler', hrNames);
    if (!S.st.hrUpscaler || !hrNames.includes(S.st.hrUpscaler)) S.st.hrUpscaler = S.ultra;
    if (!samplers.some((s) => s.name === S.st.sampler)) S.st.sampler = samplers[0]?.name || 'Euler a';
    if (schedulers.length && !schedulers.some((s) => (s.label || s.name) === S.st.scheduler)) S.st.scheduler = schedulers[0].label || schedulers[0].name;
    if (!S.hasAD) S.st.adetailer = false;
    S.st.loras = S.st.loras.filter((l) => loras.some((x) => x.name === l.name));
    // A saved zone whose extra detector is gone falls back to the whole image.
    S.st.loras.forEach((l) => { if (loraZone(l).startsWith('model:') && !S.adExtraModels.includes(l.zone.slice(6))) l.zone = 'all'; });
    $('#lb-fix').hidden = !S.hasAD;
    syncUI(); renderModelCard(); renderModelsPage(); setStatus();
    if (S.neo) loadVideoModels(); else renderVidMissing();
  } catch (e) {
    S.apiOk = false; setStatus();
    if (S.warned) return;
    S.warned = true;
    if (e.status === 404) toast('API no activa. Agrega --api a COMMANDLINE_ARGS en webui-user.bat y reinicia.', 'err');
    else toast('No se pudo conectar con reForge: ' + e.message, 'err');
  }
}
function fillSelect(sel, values, labels) {
  const s = $(sel); s.innerHTML = '';
  values.forEach((v, i) => { const o = el('option'); o.value = v; o.textContent = labels ? labels[i] : v; s.append(o); });
}
function setStatus() {
  const q = S.queue.length + (S.running ? 1 : 0);
  $('#status').innerHTML = `<span><i class="dot ${S.apiOk ? '' : 'off'}"></i>${S.apiOk ? 'Conectado' : 'Sin conexión'}</span>` + (q ? `<span>${q} en proceso</span>` : '');
  const verb = usesImg2img(S.st) ? 'Transformar' : 'Generar';
  const queued = `Agregar a la cola${S.queue.length ? ` (${S.queue.length})` : ''}`;
  $('#generate-label').textContent = S.running ? queued : (S.st.count > 1 ? `${verb} ${S.st.count}` : verb);
  $('#vid-generate-label').textContent = S.running ? queued : 'Animar';
}

/* ======================================================================= models, VAE, LoRAs */
const coverURL = (kind, name) => `/studio/api/preview/${kind}?name=${encodeURIComponent(name)}&t=${S.coverBust}`;
function coverEl(cls, kind, name) {
  const c = el('div', cls); c.style.position = 'relative'; c.style.overflow = 'hidden';
  c.append(el('span', '', esc(shortName(name).slice(0, 1).toUpperCase())));
  const img = el('img'); img.alt = ''; img.loading = 'lazy';
  img.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;object-fit:cover';
  // only request covers that exist (missing ones would 404 in the console); unknown list -> try anyway
  if (S.previews && !S.previews[kind]?.has(name)) return c;
  img.onerror = () => img.remove(); img.src = coverURL(kind, name);
  c.append(img);
  return c;
}
function renderModelCard() {
  const cover = $('#model-cover'); cover.replaceWith(Object.assign(coverEl('model-cover', 'checkpoint', S.model), { id: 'model-cover' }));
  $('#model-name').textContent = shortName(S.model) || 'Sin modelo';
  $('#vae-name').textContent = 'VAE: ' + vaeLabel(S.st.vae);
}

async function setCheckpoint(title) {
  if (title === S.model) return;
  if (S.running) { toast('Espera a que termine la generación actual.', 'err'); return false; }
  busy('Cambiando a ' + shortName(title) + '…');
  try {
    // Safe path: the server saves the checkpoint and restarts itself (hot-swap leaks RAM and segfaults).
    const r = await api('/studio/api/switch-checkpoint', { title });
    if (r.restart) await waitForRestart(r.title, (msg) => busy(msg + ' — ' + shortName(title)));
    const prev = S.model;
    S.model = r.title; store.set('studio.imageModel', r.title);
    swapVaeDomain(prev); refillVaeSelect();
    cnPick(); syncUI(); // Referencia models follow the architecture (Anima LLLite vs SDXL ControlNet)
    const miss = missingText();
    if (miss) toast(miss, 'err'); else toast('Modelo listo: ' + shortName(title), 'ok');
  } catch (e) { toast('Error al cambiar modelo: ' + e.message, 'err'); return false; }
  finally { busy(''); }
  renderModelCard(); renderModelsPage(); renderLoraChips(); // compat marks depend on the active model
  return true;
}

/* ----------------------------------------------------------------------- LoRA compatibility */
const ARCH_LABEL = { sdxl: 'SDXL', sd15: 'SD 1.5', sd2: 'SD 2', flux: 'Flux', anima: 'Anima', wan: 'Wan (video)' };
const FAMILY_LABEL = { illustrious: 'Illustrious/Noob', pony: 'Pony' };
/**
 * How well a LoRA fits the active checkpoint, from the server-side header scan (/studio/api/compat).
 * - ok:   same architecture and same SDXL family (or family unknown on either side)
 * - warn: same architecture, different family (e.g. Pony LoRA on Illustrious): loads, weaker/odd results
 * - bad:  different architecture (e.g. Anima LoRA on SDXL): Forge skips most of its weights
 * - unk:  no architecture info for the LoRA or the checkpoint
 * @param {string} name  LoRA name as in /sdapi/v1/loras
 * @returns {{lvl: 'ok'|'warn'|'bad'|'unk', sym: string, tip: string}}
 */
function loraCompat(name) {
  const l = S.compat?.loras?.[name], m = S.compat?.checkpoints?.[S.model];
  const fam = (p) => (p.family ? ' · ' + FAMILY_LABEL[p.family] : '');
  if (!l?.arch) return { lvl: 'unk', sym: '?', tip: 'Compatibilidad desconocida: la LoRA no trae datos de su modelo base.' };
  if (!m?.arch) return { lvl: 'unk', sym: '?', tip: 'Compatibilidad desconocida: no se pudo leer el modelo activo.' };
  const lt = ARCH_LABEL[l.arch] + fam(l), mt = ARCH_LABEL[m.arch] + fam(m);
  if (l.arch !== m.arch) return { lvl: 'bad', sym: '✕', tip: `Incompatible: LoRA para ${lt}, modelo activo ${mt}.` };
  if (l.family && m.family && l.family !== m.family) return { lvl: 'warn', sym: '≈', tip: `Parcial: LoRA entrenada en ${lt}, modelo activo ${mt}. Carga, pero con menos fidelidad.` };
  return { lvl: 'ok', sym: '✓', tip: `Compatible: ${lt}` + (l.family && m.family ? '' : ' (familia no confirmada)') + '.' };
}
/**
 * Whether a LoRA passes the architecture filter of the LoRA grid.
 * LoRAs with unknown architecture always pass, so nothing disappears just for lacking header data.
 * @param {string} name  LoRA name as in /sdapi/v1/loras
 * @param {'auto'|'sdxl'|'anima'|'all'} mode  'auto' follows the active checkpoint (passes all if its arch is unknown)
 * @returns {boolean}
 */
function loraMatchesArch(name, mode) {
  const want = mode === 'auto' ? ckptArch() : mode;
  const arch = S.compat?.loras?.[name]?.arch;
  return !want || want === 'all' || !arch || arch === want;
}
/** Small colored mark (✓ ≈ ✕ ?) with the explanation as tooltip. */
function compatBadge(name) {
  const c = loraCompat(name);
  const b = el('span', 'compat compat-' + c.lvl, c.sym);
  b.title = c.tip; b.setAttribute('aria-label', c.tip);
  return b;
}

/**
 * Re-scan models/LoRAs/VAEs on the running server (no restart) and reload every list.
 * Reports what appeared since the last load, and re-renders the picker if it is open.
 */
async function refreshLists() {
  const before = { m: new Set(S.allModels.map((x) => x.title)), l: new Set(S.allLoras.map((x) => x.name)) };
  busy('Buscando LoRAs y modelos nuevos…');
  try {
    await Promise.all([
      api('/sdapi/v1/refresh-checkpoints', {}).catch(() => {}), api('/sdapi/v1/refresh-vae', {}).catch(() => {}),
      api('/sdapi/v1/refresh-loras', {}).catch(() => {}),
    ]);
  } finally { busy(''); }
  S.coverBust = Date.now();
  await loadServer();
  if (!S.apiOk) return;
  const newM = S.allModels.filter((x) => !before.m.has(x.title)).length;
  const newL = S.allLoras.filter((x) => !before.l.has(x.name)).length;
  const parts = [newL && `${newL} LoRA${newL > 1 ? 's' : ''}`, newM && `${newM} modelo${newM > 1 ? 's' : ''}`].filter(Boolean);
  toast(parts.length ? 'Nuevos: ' + parts.join(', ') + '.' : `Sin archivos nuevos (${S.loras.length} LoRAs, ${S.models.length} modelos).`, 'ok');
  if (!$('#picker').hidden) $('#picker-search').dispatchEvent(new Event('input'));
}
/**
 * Wait for the server restart triggered by /studio/api/switch-checkpoint.
 * Phase 1: wait until the old server stops answering (≤20 s).
 * Phase 2: wait until /sdapi/v1/options answers again with `title` as the checkpoint (≤4 min).
 * @param {string} title  checkpoint title the new server must report
 * @param {(msg: string) => void} onStatus  progress text for the busy overlay
 * @throws {Error} on timeout
 */
async function waitForRestart(title, onStatus) {
  const t0 = Date.now(), secs = () => Math.round((Date.now() - t0) / 1000);
  const up = async () => { try { return await api('/sdapi/v1/options'); } catch { return null; } };
  onStatus('Reiniciando server');
  while (Date.now() - t0 < 20000 && (await up())) await sleep(1000);
  while (Date.now() - t0 < 240000) {
    onStatus(`Reiniciando server (${secs()} s, suele tardar ~1 min)`);
    const o = await up();
    if (o && o.sd_model_checkpoint === title) return;
    await sleep(2000);
  }
  throw new Error('el server no volvió en 4 min (revisa extensions/sd-studio/server.log)');
}
/** VAE choices for selects/chips: [value, label]. 'Automatic' = the checkpoint's own / server default. */
function vaeOptions() {
  const own = S.vaes.filter((v) => fitsModel(v.model_name)).map((v) => [v.model_name, shortName(v.model_name)]);
  if (vaeAsModule()) {
    // the checkpoint has no VAE of its own: "Ninguno" would crash; "Automático" = preferred compatible file
    const auto = requiredModules(S.model, 'Automatic').mods.find((f) => S.compat.modules[f].kind === 'vae');
    return [['Automatic', auto ? `Automático (${shortName(auto)})` : 'Automático'], ...own];
  }
  return [['Automatic', 'Automático'], ['None', 'Ninguno'], ...own];
}
/** Rebuild #vae-select for the active checkpoint's domain (vaeOptions) and select the current VAE. */
function refillVaeSelect() {
  const o = vaeOptions();
  fillSelect('#vae-select', o.map(([v]) => v), o.map(([, l]) => l));
  setSel('#vae-select', S.st.vae);
}
function vaeLabel(v) { return v === 'Automatic' ? 'Automático' : v === 'None' ? 'Ninguno' : shortName(v); }
/** Map any VAE name (infotext, saved config, file name with extension) to a known option value, or null. */
function resolveVae(name) {
  if (!name) return 'Automatic';
  if (['Automatic', 'None'].includes(name)) return name;
  return S.vaes.find((x) => x.model_name === name || shortName(x.model_name) === shortName(name))?.model_name || null;
}
/** Pick the VAE for next generations. Sent per request (override_settings.sd_vae): the server's global VAE is untouched. */
function setVae(name) {
  S.st.vae = name; persist();
  setSel('#vae-select', name);
  renderModelCard(); renderModelsPage();
  return true;
}

function loraTriggers(l) {
  let meta = l.metadata?.ss_tag_frequency;
  if (!meta) return [];
  if (typeof meta === 'string') { try { meta = JSON.parse(meta); } catch { return []; } }
  const counts = {};
  Object.values(meta).forEach((set) => Object.entries(set || {}).forEach(([t, n]) => { counts[t.trim()] = (counts[t.trim()] || 0) + n; }));
  return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 6).map((x) => x[0]);
}
/** Visible label of a LoRA: custom name set in Studio > file alias > file name. */
function loraLabel(name) {
  return S.loraNames[name] || S.loras.find((x) => x.name === name)?.alias || name;
}
/**
 * Ask for a new visible name and save it server-side (lora_names.json).
 * The file and <lora:name:w> tags are untouched. Empty input restores the original name.
 */
async function renameLora(name) {
  const ans = await askName('Renombrar LoRA (vacío = nombre original)', S.loraNames[name] || shortName(loraLabel(name)));
  if (!ans) return;
  try {
    S.loraNames = await api('/studio/api/lora-names', { name, display: ans.value });
    toast(ans.value ? 'LoRA renombrada: ' + ans.value : 'Nombre original restaurado', 'ok');
  } catch (e) { toast('No se pudo renombrar: ' + e.message, 'err'); return; }
  renderLoraChips(); refreshLoraGrids();
}
/** Re-render every visible LoRA grid (Models page + the "Agregar LoRAs" picker when open). */
function refreshLoraGrids() {
  renderModelsPage();
  if (!$('#picker').hidden && $('#picker-grid').className === 'card-grid' && $('#picker-title').textContent === tr('Agregar LoRAs')) renderLoraGrid($('#picker-grid'), $('#picker-search').value);
}

/* ----------------------------------------------------------------------- LoRA categories */
/**
 * Built-in categories used to filter / group the LoRA grids. Order = order of the sections in the grid.
 * Ids match LORA_CATEGORIES in scripts/studio.py. The user can also create their own categories:
 * those are stored by name in lora_categories.json and listed by loraCatList().
 */
const LORA_CATS = [
  { id: 'artista', label: 'Artista', tip: 'Estilo de un dibujante concreto' },
  { id: 'estilo', label: 'Estilo', tip: 'Estética general, no ligada a un artista' },
  { id: 'cuerpo', label: 'Cuerpo', tip: 'Figura / proporciones (con trigger)' },
  { id: 'slider', label: 'Slider', tip: 'Se controla solo con el peso, sin trigger' },
  { id: 'concepto', label: 'Concepto / Pose', tip: 'Acto, encuadre o efecto' },
  { id: 'personaje', label: 'Personaje', tip: 'Personaje concreto' },
  { id: 'otro', label: 'Sin clasificar', tip: 'Desconocida o sin revisar' },
];
const LORA_CAT_LABEL = Object.fromEntries(LORA_CATS.map((c) => [c.id, c.label]));
/**
 * Every category in display order: built-ins, then the user's own (alphabetical), "Sin clasificar" last.
 * A custom category exists while at least one LoRA uses it (no separate list to keep in sync).
 * @returns {{id: string, label: string, tip: string, custom?: boolean}[]}
 */
function loraCatList() {
  const custom = [...new Set(Object.values(S.loraCats))].filter((c) => c && !LORA_CAT_LABEL[c])
    .sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }))
    .map((c) => ({ id: c, label: c, tip: 'Categoría propia', custom: true }));
  const base = LORA_CATS.filter((c) => c.id !== 'otro');
  return [...base, ...custom, ...LORA_CATS.filter((c) => c.id === 'otro')];
}
/** Visible label of a category id (built-in label, or the custom name itself). */
const loraCatLabel = (id) => LORA_CAT_LABEL[id] || id;
/** CSS class for a category's color: built-ins have their own, custom ones share `cat-custom`. */
const catClass = (id) => (LORA_CAT_LABEL[id] ? 'cat-' + id : 'cat-custom');
/** Save `category` ('' = back to automatic) for LoRA `name`, then re-render. Returns false on error. */
async function saveLoraCategory(name, category) {
  try {
    S.loraCats = await api('/studio/api/lora-categories', { name, category });
    toast(category ? `${shortName(loraLabel(name))} → ${loraCatLabel(category)}` : 'Categoría automática restaurada', 'ok');
  } catch (err) { toast('No se pudo guardar la categoría: ' + err.message, 'err'); return false; }
  refreshLoraGrids();
  return true;
}
/**
 * Category of a LoRA.
 * Saved choice (lora_categories.json) wins; otherwise a guess from the file / visible name, so new
 * LoRAs land somewhere useful before the user reviews them.
 * @param {string} name LoRA name as in <lora:name:w>
 * @returns {{id: string, suggested: boolean}} suggested = true when it is only the name-based guess
 */
function loraCategory(name) {
  const saved = S.loraCats[name];
  if (saved) return { id: saved, suggested: false }; // built-in id or the user's own category
  const n = (name + ' ' + (S.loraNames[name] || '')).toLowerCase();
  let id = 'otro';
  if (/slider/.test(n)) id = 'slider';
  else if (/artist/.test(n)) id = 'artista';
  else if (/style|styl/.test(n)) id = 'estilo';
  else if (/body|thicc|plump|pear|curvy|figure/.test(n)) id = 'cuerpo';
  else if (/pose|pov|position/.test(n)) id = 'concepto';
  return { id, suggested: true };
}
/**
 * Small popup menu under `anchor` to pick a LoRA's category; saves it server-side and re-renders.
 * Lists built-in and custom categories, plus "+ Nueva categoría…" to create one (asks for a name).
 * Choosing the current saved category again clears it (back to the automatic guess).
 * @param {string} name LoRA name
 * @param {HTMLElement} anchor element the menu is positioned under
 */
function pickLoraCategory(name, anchor) {
  $('.cat-menu')?.remove();
  const cur = loraCategory(name);
  const menu = el('div', 'cat-menu');
  const outside = (e) => { if (!menu.contains(e.target)) close(); };
  const close = () => { menu.remove(); document.removeEventListener('pointerdown', outside, true); };
  loraCatList().forEach((c) => {
    const saved = c.id === cur.id && !cur.suggested;
    const b = el('button', 'cat-opt' + (c.id === cur.id ? ' active' : ''), `<i class="dot ${catClass(c.id)}"></i>${esc(c.label)}${saved ? ' ✓' : ''}`);
    b.type = 'button'; b.title = saved ? 'Clic para volver a la categoría automática' : c.tip;
    b.onclick = (e) => { e.stopPropagation(); close(); saveLoraCategory(name, saved ? '' : c.id); };
    menu.append(b);
  });
  const add = el('button', 'cat-opt cat-new', '+ Nueva categoría…'); add.type = 'button';
  add.onclick = async (e) => {
    e.stopPropagation(); close();
    const ans = await askName('Nueva categoría (ej. Fondos, Ropa, Iluminación)', '');
    const v = ans && ans.value.replace(/\s+/g, ' ').trim();
    if (!v) return;
    if (v.length > 40) { toast('Nombre demasiado largo (máx. 40)', 'err'); return; }
    // typing a built-in label ("Cuerpo") reuses that category instead of creating a duplicate
    const builtin = LORA_CATS.find((c) => c.label.toLowerCase() === v.toLowerCase() || c.id === v.toLowerCase());
    saveLoraCategory(name, builtin ? builtin.id : v);
  };
  menu.append(add);
  document.body.append(menu);
  const r = anchor.getBoundingClientRect();
  menu.style.left = Math.max(8, Math.min(r.left, innerWidth - menu.offsetWidth - 8)) + 'px';
  menu.style.top = Math.max(8, Math.min(r.bottom + 4, innerHeight - menu.offsetHeight - 8)) + 'px';
  setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
}
/* ----------------------------------------------------------------------- LoRA favorites */
/** True when LoRA `name` is marked as favorite (lora_favorites.json, loaded into S.loraFavs). */
const isLoraFav = (name) => S.loraFavs.has(name);
/**
 * Toggle the favorite mark of a LoRA server-side, then re-render every LoRA grid.
 * The server answers with the full updated list, which replaces S.loraFavs.
 * @param {string} name LoRA name as in <lora:name:w>
 */
async function toggleLoraFav(name) {
  const favorite = !isLoraFav(name);
  try {
    S.loraFavs = new Set(await api('/studio/api/lora-favorites', { name, favorite }));
    toast(`${shortName(loraLabel(name))} ${favorite ? '★ en favoritas' : 'quitada de favoritas'}`, 'ok');
  } catch (err) { toast('No se pudo guardar la favorita: ' + err.message, 'err'); return; }
  refreshLoraGrids();
}
/** Trigger sources reliable enough to auto-insert (file/title guesses are not). */
const TRIGGER_AUTO_SOURCES = new Set(['usuario', 'personaje', 'metadata']);
/**
 * Activate / deactivate a LoRA.
 * On activation its trigger (when reliable and not already there) is put at the start of the prompt
 * and remembered in `autoTrig`; on removal that trigger is taken out again if it is still in the prompt.
 * @param {string} name LoRA name as used in <lora:name:w>
 * @param {boolean} on
 */
function toggleLora(name, on) {
  const cur = S.st.loras.find((l) => l.name === name);
  if (on && !cur) {
    const item = { name, weight: 0.8 };
    const { trigger, source } = loraTrigger(name);
    if (trigger && TRIGGER_AUTO_SOURCES.has(source) && !promptHas(trigger)) {
      prependToPrompt(trigger);
      item.autoTrig = trigger;
    }
    S.st.loras.push(item);
  }
  if (!on && cur) {
    if (cur.autoTrig && promptHas(cur.autoTrig)) removeFromPrompt(cur.autoTrig);
    S.st.loras = S.st.loras.filter((l) => l.name !== name);
  }
  renderLoraChips(); persist();
}
function renderLoraChips() {
  const box = $('#lora-chips'); box.innerHTML = '';
  S.st.loras.forEach((l) => {
    const info = S.loras.find((x) => x.name === l.name);
    const chip = el('div', 'lora-chip');
    chip.append(coverEl('thumb', 'lora', l.name));
    const mid = el('div', '', `<div class="name-row"><div class="name" title="${esc(l.name)} · clic para renombrar">${esc(shortName(loraLabel(l.name)))}</div></div><div class="w"><input type="range" min="-8" max="8" step="0.05" value="${l.weight}"><input class="w-num" type="number" min="-8" max="8" step="0.01" value="${l.weight}" title="Fuerza exacta (-8 a 8)" aria-label="Fuerza de la LoRA"></div>`);
    $('.name', mid).onclick = () => renameLora(l.name);
    $('.name-row', mid).prepend(compatBadge(l.name));
    const range = $('input[type=range]', mid), num = $('.w-num', mid);
    range.oninput = () => { l.weight = +range.value; num.value = range.value; persist(); };
    // The typed value is the source of truth: the slider snaps to 0.05, so never read the weight back from it here.
    const commitWeight = () => {
      const v = parseFloat(num.value);
      if (Number.isFinite(v)) l.weight = Math.round(Math.min(8, Math.max(-8, v)) * 100) / 100;
      num.value = l.weight; range.value = l.weight; paintRange(range); persist();
    };
    num.onchange = commitWeight;
    num.onkeydown = (e) => { if (e.key === 'Enter') { commitWeight(); num.blur(); } };
    paintRange(range);
    chip.append(mid);
    const rm = el('button', 'icon-btn', icon('x')); rm.type = 'button'; rm.title = 'Quitar'; rm.style.cssText = 'width:30px;height:30px';
    rm.onclick = () => toggleLora(l.name, false);
    chip.append(rm);
    chip.append(zoneRow(l));
    const zoneOnly = S.hasAD && loraZone(l) !== 'all' && l.zoneMode !== 'both';
    if (zoneOnly) $('.name-row', mid).append(el('span', 'zone-badge', '◎ ' + esc(zoneLabel(loraZone(l), l.zoneClass))));
    // Trigger first (★, filled = already in the prompt, click toggles), then other keywords.
    // file/title guesses are not shown as ★: they stay as plain keywords and the chip invites to define one
    const lt = loraTrigger(l.name);
    const trigger = TRIGGER_AUTO_SOURCES.has(lt.source) ? lt.trigger : '';
    const words = (info ? loraTriggers(info) : []).filter((w) => !trigger || w.toLowerCase() !== trigger.toLowerCase()).slice(0, 5);
    const t = el('div', 'triggers');
    if (trigger && zoneOnly && l.autoTrig) {
      // The trigger travels with the LoRA into its ADetailer zone prompt (zoneGroups), not the main prompt.
      const b = el('button', 'trig on', '★ ' + esc(trigger) + ' · en zona'); b.type = 'button'; b.disabled = true;
      b.title = 'Trigger aplicado solo en la zona de ADetailer';
      t.append(b);
    } else if (trigger) {
      const on = promptHas(trigger);
      const b = el('button', 'trig' + (on ? ' on' : ''), '★ ' + esc(trigger)); b.type = 'button';
      b.title = on ? 'Trigger en el prompt · clic para quitarlo' : 'Trigger de la LoRA · clic para agregarlo';
      b.onclick = () => { if (promptHas(trigger)) removeFromPrompt(trigger); else prependToPrompt(trigger); renderLoraChips(); };
      t.append(b);
    } else {
      const b = el('button', 'trig empty', '＋ trigger'); b.type = 'button';
      b.title = 'Esta LoRA no tiene trigger conocido · clic para definirlo';
      b.onclick = () => hxLoraInfo(l.name);
      t.append(b);
    }
    const place = zoneOnly ? null : triggerPlaceRow(trigger); // Personajes por zona
    if (place) chip.append(place);
    words.forEach((w) => { const b = el('button', '', esc(w)); b.type = 'button'; b.title = 'Agregar al prompt'; b.onclick = () => addToPrompt(w); t.append(b); });
    chip.append(t);
    box.append(chip);
  });
}
/**
 * Zone controls of a LoRA chip: zone select, "solo zona / + global" toggle and, for 'free',
 * the YOLO-World class input. Disabled (with hint) when ADetailer is not installed.
 * @param {object} l  item of S.st.loras (mutated through setLoraZone)
 * @returns {HTMLElement} the .zone-row element
 */
function zoneRow(l) {
  const row = el('div', 'zone-row');
  const sel = el('select', 'zone-sel'); sel.title = S.hasAD ? 'Zona donde se aplica la LoRA (ADetailer)' : 'ADetailer no instalado';
  sel.disabled = !S.hasAD;
  const opts = [['all', 'Toda la imagen'], ...Object.entries(LORA_ZONES).map(([k, z]) => [k, z.label + (k === 'free' ? '…' : '')]), ...(S.adExtraModels || []).map((m) => ['model:' + m, 'Detector: ' + zoneLabel('model:' + m)])];
  opts.forEach(([v, label]) => { const o = el('option', '', esc(label)); o.value = v; sel.append(o); });
  sel.value = S.hasAD ? loraZone(l) : 'all';
  sel.onchange = () => setLoraZone(l, sel.value, l.zoneMode || 'only');
  row.append(el('span', 'zone-lbl', 'Zona'), sel);
  if (S.hasAD && loraZone(l) !== 'all') {
    const both = l.zoneMode === 'both';
    const tg = el('button', 'zone-mode' + (both ? ' on' : ''), both ? '+ global' : 'solo zona'); tg.type = 'button';
    tg.title = both ? 'Se aplica en toda la imagen y se refuerza en la zona · clic: solo zona' : 'Se aplica solo en la zona · clic: también en toda la imagen';
    tg.onclick = () => setLoraZone(l, loraZone(l), both ? 'only' : 'both');
    row.append(tg);
    if (loraZone(l) === 'free') {
      const inp = el('input', 'zone-class'); inp.type = 'text'; inp.value = l.zoneClass || '';
      inp.placeholder = 'qué detectar: eyes, hair…'; inp.title = 'Clases para YOLO-World (inglés, separadas por coma). Detección poco fiable en anime.';
      inp.onchange = () => { l.zoneClass = inp.value.trim(); persist(); renderLoraChips(); };
      row.append(inp);
      if (!l.zoneClass) row.append(el('small', 'zone-warn', 'sin clase = no se aplica'));
    }
  }
  return row;
}
/**
 * Change the zone / mode of a LoRA and move its trigger accordingly:
 * zone "only" -> the trigger leaves the main prompt and goes into the zone prompt (kept in autoTrig);
 * whole image or "+ global" -> the trigger is put back at the start of the main prompt.
 * @param {object} l  item of S.st.loras
 * @param {string} zone  'all' | key of LORA_ZONES | 'model:<file>'
 * @param {'only'|'both'} mode
 */
function setLoraZone(l, zone, mode) {
  const { trigger, source } = loraTrigger(l.name);
  const trig = l.autoTrig || (TRIGGER_AUTO_SOURCES.has(source) ? trigger : '');
  const wasOnly = loraZone(l) !== 'all' && l.zoneMode !== 'both';
  if (zone === 'all') { delete l.zone; delete l.zoneMode; } else { l.zone = zone; l.zoneMode = mode; }
  const isOnly = zone !== 'all' && mode !== 'both';
  if (trig && isOnly && promptHas(trig)) { removeFromPrompt(trig); l.autoTrig = trig; }
  if (trig && isOnly && !l.autoTrig) l.autoTrig = trig;
  if (trig && wasOnly && !isOnly && !promptHas(trig)) prependToPrompt(trig);
  renderLoraChips(); persist();
}
/** Prompt pieces (comma separated, trimmed, empties dropped), regions of "Personajes por zona" included. */
const promptParts = () => [S.st.prompt, ...(coupleOf(S.st)?.regions || []).map((r) => r.prompt)].join(',').split(',').map((s) => s.trim()).filter(Boolean);
/** True when `word` is one of the prompt's comma-separated pieces (case-insensitive). */
function promptHas(word) {
  const w = String(word || '').trim().toLowerCase();
  return !!w && promptParts().some((s) => s.toLowerCase() === w);
}
/** Append `word` to the prompt unless already present. */
function addToPrompt(word) {
  if (promptHas(word)) return;
  const p = S.st.prompt.trim();
  S.st.prompt = p ? `${p}, ${word}` : word; syncUI(); persist();
}
/** Put `word` at the start of the prompt (triggers work best first) unless already present. */
function prependToPrompt(word) {
  if (promptHas(word)) return;
  const p = S.st.prompt.trim();
  S.st.prompt = p ? `${word}, ${p}` : word; syncUI(); persist();
}
/** Remove every comma-separated piece equal to `word` (case-insensitive); the rest stays as written. */
function removeFromPrompt(word) {
  const w = String(word || '').trim().toLowerCase();
  const strip = (text) => text.split(',').filter((s) => s.trim().toLowerCase() !== w).join(',').replace(/^\s*,\s*/, '').trim();
  S.st.prompt = strip(S.st.prompt);
  (coupleOf(S.st)?.regions || []).forEach((r) => { r.prompt = strip(r.prompt); });
  syncUI(); persist();
}
/**
 * Trigger of a LoRA as resolved by the backend (/studio/api/lora-tags).
 * @param {string} name
 * @returns {{trigger: string, source: string}} source: usuario|personaje|metadata|titulo|archivo|none
 */
function loraTrigger(name) {
  let h = {};
  try { h = (HX.tags && HX.tags[name]) || {}; } catch { /* HX (const, declared below) not initialised yet */ }
  return { trigger: String(h.trigger || '').trim(), source: h.trigger_source || 'none' };
}

function modelCard(kind, item, opts = {}) {
  const name = kind === 'checkpoint' ? item.title : item.name;
  const card = el('button', 'm-card' + (opts.active ? ' active' : '')); card.type = 'button';
  const cover = coverEl('cover', kind, name);
  if (opts.active) cover.append(el('span', 'tag', kind === 'lora' ? 'Activa' : 'En uso'));
  if (kind === 'checkpoint' && S.neo) {
    const miss = missingText(name);
    if (miss) { const w = el('span', 'compat compat-warn', '⚠'); w.title = miss; w.setAttribute('aria-label', miss); cover.append(w); }
  }
  card.append(cover);
  const body = el('div', 'body', `<div class="title">${esc(shortName(kind === 'lora' ? loraLabel(item.name) : name))}</div>`);
  if (kind === 'lora') {
    // pencil = rename (visible name only); a <span> because a <button> can't nest inside the card button
    const ed = el('span', 'edit-btn', icon('pencil')); ed.title = 'Renombrar'; ed.setAttribute('role', 'button');
    ed.onclick = (e) => { e.stopPropagation(); renameLora(item.name); };
    cover.append(ed);
    // star = favorite toggle (a <span> for the same reason as the pencil); filled stays visible
    const fav = isLoraFav(item.name);
    const fb = el('span', 'fav-btn' + (fav ? ' on' : ''), fav ? '★' : '☆'); fb.setAttribute('role', 'button');
    fb.title = fav ? 'Quitar de favoritas' : 'Marcar como favorita';
    fb.onclick = (e) => { e.stopPropagation(); toggleLoraFav(item.name); };
    cover.append(fb);
    cover.append(compatBadge(item.name));
    // category badge: click = change category (a <span> for the same reason as the pencil)
    const cat = loraCategory(item.name);
    const cb = el('span', `cat-badge ${catClass(cat.id)}${cat.suggested ? ' suggested' : ''}`, esc(loraCatLabel(cat.id)));
    cb.setAttribute('role', 'button');
    cb.title = cat.suggested ? 'Categoría sugerida por el nombre · clic para elegir' : 'Categoría · clic para cambiar';
    cb.onclick = (e) => { e.stopPropagation(); pickLoraCategory(item.name, cb); };
    cover.append(cb);
    if (S.loraNames[item.name]) body.append(el('div', 'sub file', esc(shortName(item.name))));
  }
  if (opts.sub) body.append(el('div', 'sub', esc(opts.sub)));
  if (kind === 'lora' && opts.onInfo) {
    const inf = el('span', 'link-btn', 'palabras clave');
    inf.setAttribute('role', 'button');
    inf.style.cssText = 'font-size:11px;margin-top:4px;display:inline-block';
    inf.onclick = (e) => { e.stopPropagation(); opts.onInfo(item.name); };
    body.append(inf);
  }
  card.append(body);
  card.onclick = opts.onClick;
  return card;
}

function renderModelsPage() {
  const cg = $('#ckpt-grid'); cg.innerHTML = '';
  S.models.forEach((m) => cg.append(modelCard('checkpoint', m, { active: m.title === S.model, onClick: () => setCheckpoint(m.title) })));
  const vc = $('#vae-chips'); vc.innerHTML = '';
  vaeOptions().forEach(([v, label]) => {
    const b = el('button', 'chip' + (S.st.vae === v ? ' active' : ''), esc(label)); b.type = 'button'; b.onclick = () => setVae(v); vc.append(b);
  });
  renderLoraGrid($('#lora-grid-page'), $('#lora-search-page').value);
}
/**
 * Render a LoRA grid (Models page or picker) with two filter rows on top: architecture and category.
 * - Architecture (loraMatchesArch): "Compatibles" (default, follows the checkpoint), Illustrious/SDXL,
 *   Anima or all. It applies first, so category counts only include what it lets through.
 *   Active LoRAs are never hidden by it (they must stay removable). Persists in localStorage.
 * - "Todas": cards grouped in one section per category (LORA_CATS order).
 *   Favorites (lora_favorites.json) also get their own "★ Favoritas" section at the top.
 * - "★ Favoritas": only favorites, still grouped by category.
 * - A category chip: only that category, no section titles.
 * The text filter combines with the category and also matches the category label.
 * Active LoRAs go first inside each section. The chosen category persists in localStorage.
 * @param {HTMLElement} grid   #lora-grid-page or #picker-grid
 * @param {string} [filter]   search text
 */
function renderLoraGrid(grid, filter = '') {
  grid.innerHTML = '';
  const f = filter.toLowerCase();
  const isActive = (l) => S.st.loras.some((x) => x.name === l.name);
  const found = S.loras.map((l) => ({ l, cat: loraCategory(l.name).id }))
    .filter(({ l, cat }) => !f || (l.name + ' ' + (l.alias || '') + ' ' + (S.loraNames[l.name] || '') + ' ' + loraCatLabel(cat)).toLowerCase().includes(f));
  // architecture filter row
  const arch = store.get('studio.loraArch', 'auto');
  const byArch = (mode) => found.filter(({ l }) => isActive(l) || loraMatchesArch(l.name, mode));
  const items = byArch(arch);
  const archChips = el('div', 'chips lora-cat-chips');
  const ck = ckptArch();
  [
    ['auto', 'Compatibles', ck ? `Compatibles con el modelo activo (${ARCH_LABEL[ck]})` : 'No se pudo leer el modelo activo: se muestran todas.'],
    ['sdxl', 'Illustrious/SDXL', 'LoRAs SDXL: Illustrious, Noob, Pony…'],
    ['anima', 'Anima', 'LoRAs para Anima'],
    ['all', 'Cualquier base', 'Sin filtrar por arquitectura'],
  ].forEach(([id, label, tip]) => {
    const b = el('button', 'chip' + (arch === id ? ' active' : ''), `${esc(label)} <span class="n">${byArch(id).length}</span>`);
    b.type = 'button'; b.title = tip;
    b.onclick = () => { store.set('studio.loraArch', id); renderLoraGrid(grid, filter); };
    archChips.append(b);
  });
  if (S.loras.length) grid.append(archChips);
  const cats = loraCatList();
  const counts = {}; items.forEach(({ cat }) => { counts[cat] = (counts[cat] || 0) + 1; });
  const favCount = items.filter(({ l }) => isLoraFav(l.name)).length;
  let sel = store.get('studio.loraCat', 'all');
  // category (or favorites) emptied by the search / reclassify / unstar: show everything
  if (sel === 'fav' ? !favCount : (sel !== 'all' && !counts[sel])) sel = 'all';
  // filter chips (only categories with at least one LoRA)
  const chips = el('div', 'chips lora-cat-chips');
  const chip = (id, label, n, tip) => {
    const b = el('button', 'chip' + (sel === id ? ' active' : ''), `${esc(label)} <span class="n">${n}</span>`);
    b.type = 'button'; if (tip) b.title = tip;
    b.onclick = () => { store.set('studio.loraCat', id); renderLoraGrid(grid, filter); };
    chips.append(b);
  };
  chip('all', 'Todas', items.length);
  if (favCount) chip('fav', '★ Favoritas', favCount, 'LoRAs marcadas con la estrella');
  cats.forEach((c) => { if (counts[c.id]) chip(c.id, c.label, counts[c.id], c.tip); });
  if (S.loras.length) grid.append(chips);
  if (!items.length) {
    const why = !S.loras.length ? 'No hay LoRAs en models/Lora.' : found.length ? 'Sin LoRAs para esta arquitectura.' : 'Sin resultados.';
    grid.append(el('div', 'muted', why)); return;
  }
  const card = (l) => {
    const active = isActive(l);
    const trig = loraTriggers(l);
    return modelCard('lora', l, {
      active, sub: trig.length ? trig.slice(0, 3).join(', ') : '',
      onInfo: (n) => hxLoraInfo(n),
      onClick: () => { toggleLora(l.name, !active); renderLoraGrid(grid, filter); if (grid.id !== 'lora-grid-page') renderModelsPage(); },
    });
  };
  // order inside a section: active first, then favorites, then the rest
  const rank = (l) => (isActive(l) ? 2 : 0) + (isLoraFav(l.name) ? 1 : 0);
  const byRank = (a, b) => rank(b) - rank(a);
  // "Todas": a "★ Favoritas" section on top (those cards also stay in their category below)
  if (sel === 'all' && favCount) {
    grid.append(el('div', 'lora-section-title', `★ Favoritas <span class="n">${favCount}</span>`));
    items.filter(({ l }) => isLoraFav(l.name)).map((x) => x.l).sort(byRank).forEach((l) => grid.append(card(l)));
  }
  cats.forEach((c) => {
    if (sel !== 'all' && sel !== 'fav' && sel !== c.id) return;
    const group = items.filter((x) => x.cat === c.id && (sel !== 'fav' || isLoraFav(x.l.name))).map((x) => x.l).sort(byRank);
    if (!group.length) return;
    // section titles in "Todas" and in "Favoritas" (favorites grouped by category)
    if (sel === 'all' || sel === 'fav') grid.append(el('div', 'lora-section-title', `${esc(c.label)} <span class="n">${group.length}</span>`));
    group.forEach((l) => grid.append(card(l)));
  });
}

/**
 * Model / LoRA / history picker.
 * @param {'checkpoint'|'lora'|'history'} kind
 * @param {(blob: Blob) => void} [onPick]  history only: what to do with the chosen image (default: img2img base)
 */
function openPicker(kind, onPick) {
  const m = $('#picker'); m.hidden = false;
  $('#picker-title').textContent = { checkpoint: 'Elegir modelo', lora: 'Agregar LoRAs', history: 'Elegir imagen base' }[kind];
  const search = $('#picker-search'); search.value = '';
  const extra = $('#picker-extra'); extra.innerHTML = '';
  const render = () => {
    const grid = $('#picker-grid'); const f = search.value.toLowerCase();
    grid.className = kind === 'history' ? 'hist-grid' : 'card-grid';
    if (kind === 'history') {
      DB.all().then((all) => {
        grid.innerHTML = '';
        const list = all.sort((a, b) => b.created - a.created).filter((r) => r.kind !== 'video' && (!f || (r.params?.prompt || '').toLowerCase().includes(f)));
        if (!list.length) grid.append(el('div', 'muted', 'No hay imágenes en el historial.'));
        list.forEach((r) => {
          const t = el('div', 'thumb-card'); const img = el('img'); img.decoding = 'async'; setThumb(img, r); t.append(img);
          t.onclick = () => { m.hidden = true; (onPick || ((b) => setBase(b, 'De mis creaciones')))(r.blob); };
          grid.append(t);
        });
      });
      return;
    }
    if (kind === 'lora') { renderLoraGrid(grid, search.value); return; }
    grid.innerHTML = '';
    S.models.filter((x) => !f || x.title.toLowerCase().includes(f)).forEach((x) => grid.append(modelCard('checkpoint', x, {
      active: x.title === S.model, onClick: async () => { if (await setCheckpoint(x.title) !== false) m.hidden = true; },
    })));
  };
  if (kind === 'checkpoint') {
    extra.append(el('h3', '', 'VAE'));
    const vc = el('div', 'chips');
    vaeOptions().forEach(([v, label]) => {
      const b = el('button', 'chip' + (S.st.vae === v ? ' active' : ''), esc(label)); b.type = 'button';
      b.onclick = () => { if (setVae(v) !== false) { $$('.chip', vc).forEach((c) => c.classList.remove('active')); b.classList.add('active'); } };
      vc.append(b);
    });
    extra.append(vc);
  }
  search.oninput = render; render();
  setTimeout(() => search.focus(), 50);
}

/* ======================================================================= generation queue */
/**
 * `<lora:name:weight>` tags of the LoRAs that go in the main prompt, space separated.
 * Weight 0 = disabled. LoRAs assigned to an ADetailer zone in "only" mode are left out:
 * they are applied by that zone's unit instead (see adArgs / zoneGroups).
 */
function loraTags(st) {
  return (st.loras || []).filter((l) => l.weight !== 0 && isGlobalLora(l)).map((l) => `<lora:${l.name}:${l.weight}>`).join(' ');
}

/* ----------------------------------------------------------------------- LoRAs por zona (ADetailer) */
/**
 * Built-in zones a LoRA can be assigned to, with the ADetailer detector used for each.
 * `order` sets the run order of the units: the body pass redraws the whole figure, so it goes
 * first; then free / extra detectors; face and hands last so their fix is not painted over.
 * Extra detectors (any other .pt in models/adetailer) use the zone value `model:<file>`.
 */
const LORA_ZONES = {
  face: { label: 'Cara', model: 'face_yolov8n.pt', order: 2 },
  hands: { label: 'Manos', model: 'hand_yolov8n.pt', order: 3 },
  body: { label: 'Cuerpo', model: 'person_yolov8n-seg.pt', order: 0 },
  free: { label: 'Libre', model: 'yolov8x-worldv2.pt', order: 1 },
};
/** ADetailer units allowed per job (config.json ad_max_models; more args would overwrite other scripts' slots). */
let AD_MAX_UNITS = 4; // loadServer() replaces it with the server value (ADetailer default: 2)
/** Zone of a LoRA item ('all' when absent). */
const loraZone = (l) => l.zone || 'all';
/** True when the LoRA has an ADetailer zone (and ADetailer is available to apply it). */
const isZoneLora = (l) => loraZone(l) !== 'all' && l.weight !== 0;
/** True when the LoRA goes in the main prompt: no zone, or zone in "global + zona" mode. */
const isGlobalLora = (l) => loraZone(l) === 'all' || l.zoneMode === 'both' || !S.hasAD;
/** True when any active LoRA has a zone; such jobs need ADetailer even with Face fix off. */
const hasZoneLoras = (st) => S.hasAD && (st.loras || []).some(isZoneLora);
/** Human label of a zone value ('model:x.pt' -> 'x'). */
function zoneLabel(zone, cls) {
  if (zone.startsWith('model:')) return zone.slice(6).replace(/\.(pt|pth)$/i, '');
  if (zone === 'free') return cls ? cls : 'Libre';
  return LORA_ZONES[zone]?.label || 'Todo';
}
/**
 * Group the zone LoRAs of a settings snapshot into one entry per ADetailer unit.
 * LoRAs sharing detector (and, for 'free', the same classes) share a unit.
 * @param {object} st  settings snapshot
 * @returns {Map<string, {zone: string, model: string, classes: string, order: number, extra: string}>}
 *   key -> unit data; `extra` = "trigger, ..., <lora:..>" appended to the unit's prompt
 */
function zoneGroups(st) {
  const groups = new Map();
  (st.loras || []).filter(isZoneLora).forEach((l) => {
    const zone = loraZone(l);
    const def = LORA_ZONES[zone];
    const model = def ? def.model : zone.slice(6);
    const classes = zone === 'free' ? String(l.zoneClass || '').trim() : '';
    if (zone === 'free' && !classes) return; // YOLO-World needs at least one class
    const key = `${model}|${classes.toLowerCase()}`;
    if (!groups.has(key)) groups.set(key, { zone, model, classes, order: def ? def.order : 1, trigs: [], tags: [] });
    const g = groups.get(key);
    // In "only" mode the trigger lives in the zone prompt (it was taken out of the main prompt).
    if (l.autoTrig && l.zoneMode !== 'both') g.trigs.push(l.autoTrig);
    g.tags.push({ tag: `<lora:${l.name}:${l.weight}>`, both: l.zoneMode === 'both' });
  });
  groups.forEach((g) => {
    // "+ global" LoRAs are already inside [PROMPT]: repeating the tag would apply them twice.
    g.extra = [...g.trigs, g.tags.filter((t) => !t.both).map((t) => t.tag).join(' ')].filter(Boolean).join(', ');
    // For units with their own prompt (hands) every tag is needed.
    g.extraAll = [...g.trigs, g.tags.map((t) => t.tag).join(' ')].filter(Boolean).join(', ');
  });
  return groups;
}
/**
 * Prompt sent to the server: scene + one line per region with "Personajes por zona" (Siluetas 3D: "ADDREGION"
 * blocks, see coupleJoin), then the LoRA tags.
 * @param {boolean} [plainRegions]  Siluetas 3D without a regional map: regions joined as plain tags
 */
function fullPrompt(st, plainRegions = false) {
  return [coupleOf(st) ? coupleJoin(st, plainRegions) : st.prompt.trim(), loraTags(st)].filter(Boolean).join(' ');
}
/**
 * Scheduler for passes that start from an existing image (ADetailer, hires fix, img2img).
 * Linear Quadratic keeps sigma near its maximum for the first half of the steps, and partial
 * passes run only the tail of the schedule: denoise 0.4 starts at sigma ~13.5 (Karras: ~0.6).
 * The area is redrawn from almost pure noise, which pastes noise or a miniature of the whole
 * scene over faces and hands. Those passes use Karras; the first txt2img pass is not affected.
 * @param {string} name  scheduler selected by the user
 * @returns {string} scheduler that is safe for a partial denoise
 */
function partialScheduler(name) { return name === 'Linear Quadratic' ? 'Karras' : name; }
/**
 * ADetailer units for the face and hand passes.
 * The hand unit must not inherit the image prompt: an empty ad_prompt makes ADetailer reuse the
 * full prompt (character LoRAs included), and the small hand crop is enlarged to the full canvas,
 * so the model draws a miniature of the character inside the hand. It gets its own prompt, a fixed
 * inpaint size and a lower denoise. "[PROMPT]" in the negative expands to the user's negative prompt.
 *
 * LoRAs por zona: LoRAs assigned to a zone (see zoneGroups) add their trigger and <lora> tag to
 * that zone's unit. Face / body / free units then use "[PROMPT], extra" (ADetailer expands
 * [PROMPT] to the image prompt, global LoRAs included); the hand unit keeps its own prompt + extra.
 * A zone LoRA creates its unit even with Face fix off. Units run in LORA_ZONES order
 * (body -> free/extra detectors -> face -> hands).
 * @param {boolean} skipImg2img  skip the img2img pass and run only ADetailer
 * @param {object} [st]  settings snapshot
 * @param {boolean} [faceFix]  include the face + hand units even without zone LoRAs (default: st.adetailer)
 * @returns {object|null} alwayson_scripts entry for ADetailer; null when there is no unit to run
 * @throws {Error} when the job needs more than AD_MAX_UNITS units
 */
function adArgs(skipImg2img, st = S.st, faceFix = st.adetailer) {
  const scheduler = partialScheduler(st.scheduler);
  const denoise = st.adDenoise ?? 0.4;
  const confidence = st.adConfidence ?? 0.3;
  // ADetailer inherits the job's scheduler unless ad_use_sampler is on (it then needs the sampler too).
  const schedulerArgs = scheduler !== st.scheduler ? { ad_use_sampler: true, ad_sampler: st.sampler, ad_scheduler: scheduler } : {};
  const unit = (model) => ({ ad_model: model, ad_denoising_strength: denoise, ad_confidence: confidence, ...schedulerArgs });
  const groups = zoneGroups(st);
  const take = (model) => { const k = [...groups.keys()].find((x) => x.startsWith(model + '|')); const g = k && groups.get(k); if (k) groups.delete(k); return g; };
  const faceG = take(LORA_ZONES.face.model), handG = take(LORA_ZONES.hands.model);
  const units = []; // [order, unit]
  if (faceFix || faceG) {
    // Empty ad_prompt = inherit the image prompt (behaviour without zone LoRAs).
    const facePrompt = coupleAdPrompt(st, faceG?.extra) || (faceG && faceG.extra ? `[PROMPT], ${faceG.extra}` : '');
    units.push([LORA_ZONES.face.order, { ...unit(LORA_ZONES.face.model), ...(facePrompt ? { ad_prompt: facePrompt } : {}) }]);
  }
  if (faceFix || handG) {
    const handPrompt = 'detailed hand, five fingers, detailed fingers, correct hand anatomy';
    units.push([LORA_ZONES.hands.order, {
      ...unit(LORA_ZONES.hands.model),
      ad_prompt: handG ? `${handPrompt}, ${handG.extraAll}` : handPrompt,
      ad_negative_prompt: '[PROMPT], 1girl, 1boy, person, face, head, body, miniature, chibi, extra fingers, fused fingers',
      ad_denoising_strength: Math.min(denoise, 0.3),
      ad_confidence: Math.max(confidence, 0.4),
      ad_inpaint_only_masked_padding: 64,
      ad_use_inpaint_width_height: true,
      ad_inpaint_width: 768,
      ad_inpaint_height: 768,
    }]);
  }
  // Body, free (YOLO-World + classes) and extra detectors.
  groups.forEach((g) => units.push([g.order, { ...unit(g.model), ad_prompt: coupleAdPrompt(st, g.extra) || (g.extra ? `[PROMPT], ${g.extra}` : '[PROMPT]'), ...(g.classes ? { ad_model_classes: g.classes } : {}) }]));
  if (!units.length) return null;
  if (units.length > AD_MAX_UNITS) throw new Error(`Demasiadas zonas de ADetailer: ${units.length} (máximo ${AD_MAX_UNITS}). Junta LoRAs en la misma zona o apaga Face fix.`);
  units.sort((a, b) => a[0] - b[0]);
  return { ADetailer: { args: [true, !!skipImg2img, ...units.map(([, u]) => u)] } };
}
/** Fields shared by txt2img and img2img: prompt, sampling, seeds, ADetailer. */
function commonPayload(st) {
  const p = {
    prompt: fullPrompt(st), negative_prompt: st.negative,
    steps: st.steps, cfg_scale: st.cfg, sampler_name: st.sampler, scheduler: st.scheduler,
    seed: st.seed >= 0 ? st.seed : -1, batch_size: 1, n_iter: st.count,
    override_settings: { CLIP_stop_at_last_layers: st.clip, sd_vae: vaeOverride(st.vae) }, save_images: true, send_images: true,
  };
  if (st.subseedStrength > 0) Object.assign(p, { subseed: st.subseed >= 0 ? st.subseed : -1, subseed_strength: st.subseedStrength });
  // Face fix or zone LoRAs -> ADetailer units (adArgs throws if they exceed AD_MAX_UNITS; generate() checks first).
  if (S.hasAD && (st.adetailer || hasZoneLoras(st))) { const ad = adArgs(false, st); if (ad) p.alwayson_scripts = ad; }
  if (coupleOf(st)) {
    p.alwayson_scripts = { ...(p.alwayson_scripts || {}), ...coupleArgs(st) };
    Object.assign(p.override_settings, coupleOverride(st));
  }
  return p;
}
/** Output size for img2img: base image scaled to ~1 MP (SDXL native) or the chosen format. */
function baseSize(st) {
  if (!S.base || st.baseSize !== 'image') return [st.width, st.height];
  const k = Math.sqrt((1024 * 1024) / (S.base.w * S.base.h));
  return [rSize(S.base.w * k), rSize(S.base.h * k)];
}
/**
 * Control types of the "Referencia" block. Each one = preprocessor (module) + model kind (S.cn key).
 * weight / end: defaults for the strength slider and guidance_end (stop guiding at that fraction of
 * the steps, so the checkpoint can fix details on its own). Tuned in API test rounds (docs/guia_prompts_imagenes.md).
 * sketch: module used when "Es mi boceto" is on (black lines on white -> invert, no line extraction).
 */
// Round 2026-12-06 (6 two-character references): OpenPose only reads one body (skeleton breaks when bodies overlap);
// depth 0.6-0.8 copies composition and interaction but not clothes/colors (0.4 loses couple poses); lineart 0.5 is
// faithful without tracing clothes/text (0.7+ copies outfits and speech bubbles); canny traces almost everything.
const CN_TYPES = {
  pose: { module: 'dw_openpose_full', weight: 0.9, end: 1, label: 'Pose', what: 'esta pose',
    tip: 'Un solo personaje con el cuerpo visible. Con dos cuerpos juntos el esqueleto se rompe: usa Profundidad.' },
  depth: { module: 'depth_anything_v2', weight: 0.6, end: 0.9, label: 'Profundidad', what: 'el volumen y encuadre de esta imagen',
    tip: 'Parejas, interacción, escorzos, encuadre exacto. Copia siluetas (cuernos, cola, pelo largo) pero no ropa ni colores.' },
  lineart: { module: 'lineart_anime', sketch: 'invert (from white bg & black line)', weight: 0.5, end: 0.9, label: 'Líneas', what: 'las líneas de esta imagen',
    tip: 'Bocetos o line art. Más fiel que Profundidad; desde 0.7 copia también la ropa y los globos de texto.' },
  canny: { module: 'canny', weight: 0.6, end: 0.9, label: 'Bordes', what: 'los bordes de esta imagen',
    tip: 'Calco casi total (ropa, accesorios, texto). Para fondos u objetos, o para recolorear una imagen.' },
  // Anima only: the image already is the control map (shaded mannequins, one colour per person, complementary
  // outline, black bg) from the pose bank or "Escena 3D", so no preprocessor runs. Round 3 (ANIMA_SKILLS §21):
  // 1.0 / end 1.0 places the second body better than lineart; the camera comes from the map, not the prompt.
  '3d': { module: 'None', weight: 1, end: 1, label: 'Maniquí 3D', what: 'la pose y la cámara de este maniquí',
    tip: 'Solo Anima. Mapa de maniquíes 3D (Banco o Escena 3D). La cámara la manda el mapa: pedir otro ángulo en el prompt no sirve.' },
};
/**
 * Control map that goes as-is (module 'None'): the '3d' type, and Anima lineart, whose detected map is turned into
 * black lines on white in detectControl() because the Anima LLLite wants it that way (ANIMA_SKILLS §21, round 1-2).
 */
function cnDirect(st = S.st) { return cnModule(st) === 'None' || (ckptArch() === 'anima' && cnType(st) === 'lineart'); }
/** Cache key of S.pose.maps: the same preprocessor gives a different map for Anima (inverted lineart). */
function mapKey(st = S.st) { return cnModule(st) + (ckptArch() === 'anima' ? '@anima' : ''); }
/** Image size step: Anima LLLite skips itself silently unless width and height are multiples of 16. */
function rSize(n) { return ckptArch() === 'anima' ? Math.max(256, Math.round(n / 16) * 16) : r8(n); }
/**
 * Tile unit for "Refinar": lets the pass use more denoise without moving faces or composition.
 * Round 2026-12-06: at 0.55 faces/composition stay identical to the source and lines/hair get slightly
 * cleaner than the plain 0.3 pass; the gain is modest and costs ~+25 % time (97 s -> 122 s at 1440x1920).
 */
const CN_TILE = { module: 'tile_resample', weight: 0.6, denoise: 0.55 };
/**
 * guidance_end of the Referencia unit: the "Hasta cuándo guía" slider (st.poseEnd), or the type's default when unset
 * (older saved settings, or right after switching type).
 * @param {object} [st]  settings snapshot
 * @returns {number} 0.05-1
 */
function cnEnd(st = S.st) { const v = Number(st.poseEnd); return st.poseEnd != null && Number.isFinite(v) && v > 0 ? Math.min(1, v) : CN_TYPES[cnType(st)].end; }
/** Current control type key (older saved settings have none). */
function cnType(st = S.st) { return CN_TYPES[st.cnType] ? st.cnType : 'pose'; }
/** Preprocessor for the current type (lineart + own sketch -> invert). */
function cnModule(st = S.st) { const t = CN_TYPES[cnType(st)]; return st.cnSketch && t.sketch ? t.sketch : t.module; }
/**
 * How the "Referencia" block changes the job.
 * - 'none'   : no reference image (or no model for the chosen type) -> plain txt2img / img2img as before.
 * - 'txt2img': reference only -> txt2img + one ControlNet unit; character comes from prompt/LoRAs.
 * - 'char'   : base + reference + "Mantener personaje" -> txt2img + ControlNet(reference) + IP-Adapter(base):
 *              draws the base's character from scratch in the new layout (img2img would keep the old one).
 * - 'img2img': base + reference without IP-Adapter -> img2img of the base guided by the ControlNet unit.
 * @returns {'none'|'txt2img'|'char'|'img2img'}
 */
function poseRoute(st = S.st) {
  if (!S.pose || !S.cn[cnType(st)]) return 'none';
  if (!S.base) return 'txt2img';
  return st.ipaOn && S.cn.ipa ? 'char' : 'img2img';
}
/** True when the job goes to /img2img (base image set and not replaced by the IP-Adapter route). */
function usesImg2img(st = S.st) { return !!S.base && poseRoute(st) !== 'char'; }
/** txt2img size for pose routes: pose image aspect at ~1 MP, multiple of 8 (16 on Anima, see rSize). */
function poseSize() {
  const k = Math.sqrt((1024 * 1024) / (S.pose.w * S.pose.h));
  return [rSize(S.pose.w * k), rSize(S.pose.h * k)];
}
/**
 * ControlNet units for alwayson_scripts.ControlNet.args (parsed server-side by
 * ControlNetUnit.from_dict; base64 data URLs are decoded there).
 * @param {object} st  settings snapshot
 * @param {string} route  poseRoute() result
 * @returns {object[]} units; empty when the route is 'none'
 */
function cnUnits(st, route) {
  if (route === 'none') return [];
  // save_detected_map:false keeps the control map out of the response images (collectTxt2img counts on that).
  const type = cnType(st);
  // Map edited in "Editar mapa", or a direct map (cnDirect: '3d', Anima lineart): it already is the control map,
  // so the preprocessor is skipped (module 'None').
  const m = S.pose.maps?.[mapKey(st)];
  const ready = m?.edited || (cnDirect(st) || m?.direct ? m?.map : null);
  const units = [{
    enabled: true, module: ready ? 'None' : cnModule(st), model: S.cn[type], image: ready || S.pose.dataURL, weight: st.poseWeight,
    guidance_start: 0, guidance_end: cnEnd(st),
    resize_mode: 'Crop and Resize', pixel_perfect: true, control_mode: 'Balanced', save_detected_map: false,
  }];
  // Escena 3D maps carry a regional map (flat colour per person): optional second LLLite unit. toyxyz pairs it with
  // the 3D pose adapter ending the regional one at 30 % of the steps.
  if (type === '3d' && st.cnRegional && S.pose.regional && S.cn.regional) units.push({
    enabled: true, module: 'None', model: S.cn.regional, image: S.pose.regional, weight: 0.8, guidance_start: 0, guidance_end: 0.3,
    resize_mode: 'Crop and Resize', pixel_perfect: true, control_mode: 'Balanced', save_detected_map: false,
  });
  if (route === 'char') units.push({
    enabled: true, module: 'CLIP-ViT-H (IPAdapter)', model: S.cn.ipa, image: S.base.dataURL, weight: st.ipaWeight,
    resize_mode: 'Crop and Resize', control_mode: 'Balanced', save_detected_map: false,
  });
  return units;
}
/** Add ControlNet units to a payload without dropping other always-on scripts (ADetailer). */
function withControlNet(p, st, route) {
  const units = cnUnits(st, route);
  if (units.length) p.alwayson_scripts = { ...(p.alwayson_scripts || {}), ControlNet: { args: units } };
  return p;
}
/** @param {string} [route]  poseRoute() taken when the job was queued ('none' = no ControlNet) */
function img2imgPayload(st, route = 'none') {
  const [w, h] = baseSize(st);
  const p = { ...commonPayload(st), scheduler: partialScheduler(st.scheduler), init_images: [S.base.dataURL], denoising_strength: st.baseDenoise, width: w, height: h, resize_mode: +st.baseFit || 1 };
  return withControlNet(p, st, route);
}
/** @param {string} [route]  poseRoute() taken when the job was queued ('none' = no ControlNet) */
function txt2imgPayload(st, route = 'none') {
  const p = { ...commonPayload(st), width: st.width, height: st.height };
  withControlNet(p, st, route);
  if (st.hires) Object.assign(p, { enable_hr: true, hr_scale: st.hrScale, hr_upscaler: st.hrUpscaler || S.ultra, denoising_strength: st.hrDenoise, hr_second_pass_steps: st.hrSteps, hr_scheduler: partialScheduler(st.scheduler) });
  // Forge Neo bug: via API hr_additional_modules defaults to None and the hires pass crashes
  // ("'NoneType' object is not iterable" in main_entry.modules_change). Ask for the same VAE/TE.
  // Neo also defaults hr_cfg to 1.0 (hires pass ignores the negative prompt); reForge reuses cfg_scale.
  if (st.hires && S.neo) Object.assign(p, { hr_additional_modules: ['Use same choices'], hr_cfg: st.cfg });
  return p;
}

/**
 * Encola la generación actual.
 * @param {object} [stOverride]  settings ya resueltos (variations.js: una variante con el prompt sin tokens).
 *   Sin él, un prompt con @ficha / __wildcard__ / {a|b} pasa por varIntercept, que llama de nuevo a
 *   generate(st) por cada variante.
 */
async function generate(stOverride) {
  if (!S.apiOk) { toast('Sin conexión con la API de reForge.', 'err'); return; }
  if (!S.st.prompt.trim() && !S.base && !S.pose) { toast('Escribe un prompt primero.', 'err'); $('#prompt').focus(); return; }
  if (S.pose && !S.cn[cnType()]) { toast(`Falta el modelo ControlNet de "${CN_TYPES[cnType()].label}": ejecuta descargar_pose.bat y reinicia.`, 'err'); return; }
  if (stOverride instanceof Event) stOverride = undefined; // por si algún handler pasa generate directo
  if (!stOverride && typeof varIntercept === 'function' && await varIntercept()) return;
  const st = stOverride || JSON.parse(JSON.stringify(S.st));
  // Validate the ADetailer units now (too many zones) instead of failing inside the queue.
  if (S.hasAD && (st.adetailer || hasZoneLoras(st))) { try { adArgs(false, st); } catch (err) { toast(err.message, 'err'); return; } }
  const route = poseRoute(st);
  const cErr = coupleError(st, route);
  if (cErr) { toast(cErr, 'err'); return; }
  if (usesImg2img(st)) {
    const [w, h] = baseSize(st); const payload = img2imgPayload(st, route);
    const title = (route !== 'none' ? '[pose] ' : '') + (st.prompt || 'Imagen base');
    const ref3d = route !== 'none' ? await ref3dSnapshot(st) : null;
    const refmap = route !== 'none' ? await refmapSnapshot(st) : null;
    enqueue({ kind: 'img2img', title, count: st.count, ar: w / h, st: { ...st, width: w, height: h, pose: route !== 'none' }, ref3d, refmap, payload, exec: (o) => api('/sdapi/v1/img2img', { ...payload, ...o }) });
    return;
  }
  if (route !== 'none') {
    // Payload is built now: S.pose / S.base may change while the job waits in the queue.
    [st.width, st.height] = poseSize(); const payload = txt2imgPayload(st, route);
    const title = (route === 'char' ? '[personaje+pose] ' : '[pose] ') + (st.prompt || 'Pose de referencia');
    const ref3d = await ref3dSnapshot(st);
    const refmap = await refmapSnapshot(st);
    enqueue({ kind: 'txt2img', title, count: st.count, ar: st.width / st.height, st: { ...st, pose: true }, ref3d, refmap, payload, exec: (o) => api('/sdapi/v1/txt2img', { ...payload, ...o }) });
    return;
  }
  enqueue({
    kind: 'txt2img', title: st.prompt, count: st.count, ar: st.width / st.height, st,
    exec: (o) => api('/sdapi/v1/txt2img', { ...txt2imgPayload(st), ...o }),
  });
}

/**
 * Maniquí 3D reference of a job, kept on its history records so "Reusar parámetros" and Editar zona → "Mantener pose"
 * can bring it back (records do not store params-only references). Only the '3d' type: its maps are small
 * (~100-300 KB); photo references (pose, depth) can weigh MBs and are not kept.
 * Blobs, not data URLs: IndexedDB stores them as-is, and they stay out of params (saveConfig serializes params).
 * @param {object} st  settings snapshot of the job
 * kps: the scene's COCO-18 keypoints with visibility / facing (pose3d.js photograph extras) for the Pose ✓/✗ check;
 * null when the map was edited (Espejar, Recortar, borrar: it no longer matches the scene) or the scene is older.
 * @returns {Promise<object|null>} { map: Blob (the map actually sent), regional: Blob|null, scene, src, weight, cnRegional, kps }
 */
async function ref3dSnapshot(st) {
  if (!S.pose || cnType(st) !== '3d') return null;
  const m = S.pose.maps?.[mapKey(st)];
  const map = m?.edited || m?.map || S.pose.dataURL;
  const regional = st.cnRegional && S.pose.regional ? await dataURLToBlob(S.pose.regional) : null;
  const kps = !m?.edited && S.pose.kps3d ? S.pose.kps3d : null;
  return { map: await dataURLToBlob(map), regional, scene: S.pose.scene3d || null, src: S.pose.src || '', weight: st.poseWeight, cnRegional: !!st.cnRegional, kps };
}

/**
 * Control map of a non-3D Referencia (Líneas, Pose, Profundidad, Bordes) for "Mis creaciones", so every image keeps
 * the map it was made with. '3d' keeps using ref3dSnapshot (its record also feeds Mantener pose / Siluetas).
 * The map is the one in S.pose.maps for the job's preprocessor: the edited map, or the detected / direct one that
 * cnUnits sent (Anima lineart goes as is; on SDXL the server runs the same preprocessor as the preview).
 * @param {object} st  settings snapshot of the job
 * @returns {Promise<object|null>} { map: Blob, type, weight, end, src } or null (no reference, 3D, or map not ready)
 */
async function refmapSnapshot(st) {
  if (!S.pose) return null;
  const type = cnType(st);
  if (type === '3d') return null;
  const m = S.pose.maps?.[mapKey(st)];
  const map = m?.edited || m?.map;
  if (!map) return null;
  return { map: await dataURLToBlob(map), type, weight: st.poseWeight, end: cnEnd(st), src: S.pose.src || '' };
}

function enqueue(job) {
  // Image jobs on a model whose VAE / text encoder files are missing would end in a Forge AssertionError.
  const miss = job.kind !== 'video' && job.kind !== 'upscale' && S.neo ? missingText() : '';
  if (miss) { toast(miss, 'err'); return; }
  job.id = uid(); job.state = 'queued';
  // Shown by the lightbox for slots still in the queue (see sessionList / renderParams).
  job.model = S.model; job.queuedAt = Date.now(); job.preview = null; job.previewSlot = -1;
  // Categorías: the active ones of the Generate panel plus, for derived jobs (upscale, refine, zone...), the parent's.
  job.tags = normTags([...(job.parent ? DB.cache?.get(job.parent)?.tags || [] : []), ...normTags(S.st.tags)]);
  job.card = taskCard(job);
  updateTaskActions(job);
  S.queue.push(job); setStatus(); pump();
}
async function pump() {
  if (S.running) return;
  while (S.queue.length) {
    const job = S.queue.shift(); S.running = job; setStatus();
    await runJob(job);
    S.running = null; setStatus();
  }
}
async function runJob(job) {
  // "Otra vez" clones a finished job: clear the per-run flags it carries over.
  job.state = 'running'; job.cancelled = false; job.split = false; job.cur = 0; updateTaskActions(job);
  const stop = startPolling(job);
  try {
    // A previous video job may have left the server on the Wan checkpoint + modules.
    if (job.kind !== 'video' && job.kind !== 'upscale') await ensureImageModel();
    if (splitsPerImage(job)) {
      const err = await runPerImage(job);
      stop();
      if (err && !job.records.length) throw err;
      job.state = 'done';
      fillTask(job);
      poseCheckJob(job); // not awaited: CPU face model, it does not hold the queue
      if (err) {
        const n = job.records.length;
        $('.task-grid', job.card).after(el('div', 'task-error', esc(`Imagen ${n + 1} de ${job.count} falló: ${err.message}. Las ${n} anteriores quedaron guardadas.`)));
        toast(`Falló la imagen ${n + 1}; se guardaron ${n}.`, 'err');
      }
      return;
    }
    const res = await job.exec();
    stop();
    const recs = job.collect ? await job.collect(res) : await collectTxt2img(job, res);
    job.records = recs; job.state = 'done';
    fillTask(job);
    poseCheckJob(job);
  } catch (e) {
    stop(); job.state = 'error';
    const err = el('div', 'task-error', esc('Error: ' + e.message)); job.card.querySelector('.task-grid').replaceWith(err);
    updateTaskActions(job);
    lbRefreshJob(job);
    toast('Falló la generación: ' + e.message, 'err');
  }
}

/**
 * Multi-image txt2img/img2img jobs run as one request per image instead of one request with
 * n_iter = count: with n_iter the API only answers when ALL images are done, so an OOM or a
 * server crash on image 4 threw away images 1-3 from the Studio history (Neo had them on disk only).
 * Jobs with their own collect() (video, upscale) and single-image jobs keep the one-request path.
 */
function splitsPerImage(job) {
  return (job.kind === 'txt2img' || job.kind === 'img2img') && !job.collect && job.count > 1;
}

/**
 * Generates job.count images one request at a time, storing each in history (IndexedDB) and in its
 * task-card slot as soon as it arrives. Seeds follow A1111 batch semantics: fixed seed s -> s, s+1, ...
 * (same for a fixed variation subseed); seed -1 stays random per image.
 * @returns {Promise<Error|null>} the error that stopped the loop, or null. Images done before it stay in job.records.
 */
async function runPerImage(job) {
  job.records = []; job.split = true;
  const grid = $('.task-grid', job.card);
  for (let i = 0; i < job.count && !job.cancelled; i++) {
    job.cur = i;
    const over = { n_iter: 1, seed: job.st.seed >= 0 ? job.st.seed + i : -1 };
    if (job.st.subseedStrength > 0 && job.st.subseed >= 0) over.subseed = job.st.subseed + i;
    try {
      const recs = await collectTxt2img({ ...job, count: 1 }, await job.exec(over));
      job.records.push(...recs);
      // Swap this slot's placeholder for the finished image right away.
      if (recs[0] && grid.children[i]) grid.children[i].replaceWith(thumb(recs[0], job.records));
      job.preview = null; job.previewSlot = -1;
      lbRefreshJob(job);
    } catch (e) { return e; }
  }
  return null;
}

function startPolling(job) {
  let alive = true;
  const bar = $('.progress > i', job.card);
  (async () => {
    while (alive) {
      try {
        const p = await api('/sdapi/v1/progress?skip_current_image=false');
        if (!alive) break;
        // Per-image jobs: server progress covers only the current image, so add the finished ones.
        const frac = job.split ? ((job.cur || 0) + (p.progress || 0)) / job.count : (p.progress || 0);
        bar.style.width = Math.round(frac * 100) + '%';
        const idx = p.state?.job_no ?? 0;
        if (p.current_image) {
          // Finished slots no longer have a placeholder, so the first remaining one is the current image.
          const phs = job.card.querySelectorAll('.placeholder');
          const slot = phs[Math.min(idx, phs.length - 1)];
          if (slot) {
            let im = $('img', slot); if (!im) { im = el('img'); slot.textContent = ''; slot.append(im); }
            im.src = toDataURL(p.current_image);
            // Live preview for the lightbox when it is showing this pending slot.
            job.preview = im.src; job.previewSlot = slot.parentElement?._pending?.i ?? -1;
            lbRefreshJob(job);
          }
        }
      } catch { /* transient */ }
      await sleep(700);
    }
  })();
  return () => { alive = false; bar.style.width = '100%'; };
}

/** Turn a txt2img/img2img response into history records. */
async function collectTxt2img(job, res) {
  let info = {}; try { info = JSON.parse(res.info || '{}'); } catch { /* ignore */ }
  const first = info.index_of_first_image || 0;
  const imgs = (res.images || []).slice(first, first + job.count);
  const seeds = info.all_seeds || [];
  const texts = (info.infotexts || []).slice(first);
  const out = [];
  for (let i = 0; i < imgs.length; i++) {
    const blob = await dataURLToBlob(toDataURL(imgs[i]));
    const { w, h } = await imgSize(blob);
    const st = { ...job.st, seed: seeds[i] ?? job.st.seed };
    const r = { id: uid(), created: Date.now() + i, kind: job.kind, blob, w, h, seed: seeds[i] ?? -1, model: S.model, vae: job.st.vae || 'Automatic', infotext: texts[i] || '', params: st, parent: job.parent || null, fav: false, ref3d: job.ref3d || null, refmap: job.refmap || null, tags: job.tags || [] };
    await DB.put(r); out.push(r);
  }
  // Forge Couple interrupts the job on error and the API still answers 200.
  if (texts.some((x) => /forge_couple: ERROR/.test(x))) toast('Forge Couple falló: imagen incompleta. Mira la consola de Forge.', 'err');
  if (out.length) { S.lastRecord = out[0]; renderSeedLast(); }
  return out;
}

/* ---------------------------------------------------------------- pose check */
/**
 * Pose ✓/✗ (scripts/posecheck.py): with several people the 3D map places the main one, but the one mostly hidden
 * behind her often comes out elsewhere. After a Maniquí 3D job (its ref3d has the scene keypoints) every image goes
 * to POST /studio/api/pose-check, which finds the faces (ADetailer face model, CPU) and compares them with where each
 * mannequin's head is. Result on the record: r.pose = { ok, people: [{ i, ok, why }], extra }. It sees where each
 * head is, not the rest of the body nor who is who.
 */
const POSE_WHY = { missing: 'no aparece donde está su maniquí', far: 'lejos de su maniquí', front: 'de frente donde el maniquí está de espaldas' };
function poseLabel(p) {
  if (p.ok) return 'Sigue al maniquí (cabezas en su lugar)';
  const parts = p.people.filter((q) => !q.ok).map((q) => `Personaje ${q.i + 1}: ${POSE_WHY[q.why] || 'no coincide'}`);
  if (p.extra) parts.push(`${p.extra} cara(s) donde no hay maniquí`);
  return parts.join(' · ');
}
function poseBadge(r) {
  const b = el('span', 'badge pose-badge ' + (r.pose.ok ? 'ok' : 'bad'), r.pose.ok ? 'Pose ✓' : 'Pose ✗');
  b.title = poseLabel(r.pose);
  return b;
}
/** Runs the check on a finished job's images, one by one; updates badges and the "Rehacer fallidas" button. */
async function poseCheckJob(job) {
  const kps = job.ref3d?.kps;
  if (!kps || !(job.kind === 'txt2img' || job.kind === 'img2img') || !job.records?.length) return;
  for (const r of job.records) {
    if (r.pose) continue;
    let p;
    try {
      const resp = await fetch('/studio/api/pose-check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ image: await blobToDataURL(r.blob), kps }) });
      if (resp.status === 404) { if (!S.poseCheckWarned) { S.poseCheckWarned = true; toast('Chequeo de pose: reinicia Forge para activarlo.', 'err'); } return; }
      if (!resp.ok) return;
      p = await resp.json();
    } catch { return; }
    r.pose = { ok: p.ok, people: p.people.map(({ i, ok, why }) => ({ i, ok, why })), extra: p.extra };
    await DB.put(r);
    $$(`[data-id="${r.id}"] .badges`).forEach((b) => { b.querySelector('.pose-badge')?.remove(); b.append(poseBadge(r)); });
  }
  if (job.card && job.state === 'done') updateTaskActions(job);
}

/* ---------------------------------------------------------------- task cards */
function taskCard(job) {
  $('#feed-empty')?.remove();
  const c = el('div', 'task');
  c.innerHTML = `<div class="task-head"><span class="task-kind">${KIND_LABEL[job.kind] || job.kind}</span><span class="task-title"></span><div class="task-actions"></div></div><div class="progress"><i></i></div><div class="task-grid n${Math.min(job.count, 3)}"></div>`;
  $('.task-title', c).textContent = job.title || '';
  $('.task-title', c).title = job.title || '';
  const grid = $('.task-grid', c);
  for (let i = 0; i < job.count; i++) {
    // Pending slot: clickable, opens the lightbox with its parameters and live preview (sessionList).
    const t = el('div', 'thumb-card pending-slot'); t._pending = { job, i };
    t.title = 'Ver parámetros';
    t.onclick = () => openSessionLightbox(t);
    const ph = el('div', 'placeholder', i === 0 ? 'En cola…' : ''); ph.style.setProperty('--ar', job.ar || 0.75);
    t.append(ph); grid.append(t);
  }
  $('#feed').prepend(c);
  return c;
}
function updateTaskActions(job) {
  const a = $('.task-actions', job.card); a.innerHTML = '';
  const btn = (label, ic, fn, title) => { const b = el('button', 'ghost-btn', (ic ? icon(ic) : '') + esc(label)); b.type = 'button'; if (title) b.title = title; b.onclick = fn; a.append(b); return b; };
  if (job.state === 'queued' || job.state === 'running') {
    const ph = $('.placeholder', job.card); if (ph && job.state === 'running' && ph.textContent === tr('En cola…')) ph.textContent = 'Generando…';
    if (job.state === 'running' && job.count > 1) btn('Saltar', '', () => api('/sdapi/v1/skip', {}).catch(() => {}), 'Saltar la imagen actual');
    btn('Cancelar', 'x', () => cancelJob(job));
  } else if (job.state === 'done') {
    if (job.records.length > 1) btn('Comparar', 'grid', () => openCompare(job.records));
    if (job.kind === 'img2img' || job.kind === 'video') btn('Otra vez', 'redo', () => enqueue({ ...job, card: null, records: null }), 'Repetir (seed nueva si era aleatoria)');
    const bad = (job.records || []).filter((r) => r.pose && !r.pose.ok).length;
    if (bad && job.payload && (job.kind === 'txt2img' || job.kind === 'img2img')) btn(`Rehacer fallidas (${bad})`, 'redo', () => {
      const path = job.kind === 'img2img' ? '/sdapi/v1/img2img' : '/sdapi/v1/txt2img';
      enqueue({ ...job, count: bad, st: { ...job.st, seed: -1 }, card: null, records: null, exec: (o) => api(path, { ...job.payload, seed: -1, n_iter: 1, ...o }) });
    }, 'Mismos ajustes y mapa, seeds nuevas: tantas como imágenes con Pose ✗');
    if (job.kind === 'txt2img') btn('Otra vez', 'redo', () => {
      const st = { ...job.st, seed: -1 };
      // Pose jobs reuse their queued payload (pose/base images may have changed since) with a new seed.
      const exec = job.payload ? (o) => api('/sdapi/v1/txt2img', { ...job.payload, seed: -1, ...o }) : (o) => api('/sdapi/v1/txt2img', { ...txt2imgPayload(st), ...o });
      enqueue({ ...job, st, card: null, records: null, exec });
    }, 'Mismos ajustes, seeds nuevas');
  } else if (job.state === 'error' || job.state === 'cancelled') {
    btn('Quitar', 'x', () => job.card.remove());
  }
}
function cancelJob(job) {
  if (job.state === 'queued') {
    S.queue = S.queue.filter((j) => j !== job); job.state = 'cancelled'; job.card.remove(); setStatus();
  } else if (job.state === 'running') {
    job.cancelled = true; // per-image jobs: don't start the next image
    api('/sdapi/v1/interrupt', {}).catch(() => {});
    toast('Cancelando… (se conserva lo ya generado)');
  }
}
function fillTask(job) {
  $('.progress', job.card)?.remove();
  const grid = $('.task-grid', job.card); grid.innerHTML = '';
  grid.className = `task-grid n${Math.min(job.records.length, 3)}`;
  if (!job.records.length) grid.append(el('div', 'task-error', 'Cancelado, sin imágenes.'));
  job.records.forEach((r) => grid.append(thumb(r, job.records)));
  updateTaskActions(job);
  lbRefreshJob(job);
  if (!$('#view-gallery').classList.contains('active')) return;
  renderGallery();
}

function thumb(r, list) {
  const t = el('div', 'thumb-card'); t.dataset.id = r.id;
  const img = el('img'); img.alt = ''; img.decoding = 'async'; setThumb(img, r); t.append(img);
  const badges = el('div', 'badges');
  if (r.kind === 'video') badges.append(el('span', 'badge', `▶ ${r.frames ? (r.frames / VID_FPS).toFixed(1) + ' s' : 'Video'}`));
  else if (r.kind !== 'txt2img') badges.append(el('span', 'badge', esc(KIND_LABEL[r.kind])));
  if (r.w) badges.append(el('span', 'badge', `${r.w}×${r.h}`));
  if (r.seed >= 0) {
    const sb = el('button', 'badge seed-badge', `seed ${r.seed}`); sb.type = 'button'; sb.title = 'Copiar seed';
    sb.onclick = (e) => { e.stopPropagation(); copyText(String(r.seed), 'Seed copiada'); };
    badges.append(sb);
  }
  if (r.pose) badges.append(poseBadge(r));
  t.append(badges, cardTags(r));
  const hb = el('div', 'hover-bar');
  const hbtn = (label, title, fn) => { const b = el('button', '', label); b.type = 'button'; b.title = title; b.onclick = (e) => { e.stopPropagation(); fn(); }; hb.append(b); };
  if (r.kind === 'video') {
    hbtn('Seguir animando', 'Nuevo video que empieza en el último frame de este', () => animateFromLastFrame(r));
  } else {
    hbtn('Usar como base', 'Editar esta imagen (img2img)', () => setBase(r.blob, 'De mis creaciones'));
    hbtn('Animar', 'Crear un video desde esta imagen', () => setVidBase(r.blob, 'De mis creaciones'));
    if (r.seed >= 0) hbtn('Fijar seed', 'Usar esta seed en Generar', () => { S.st.seed = r.seed; syncUI(); persist(); toast(`Seed fijada: ${r.seed}`, 'ok'); });
  }
  t.append(hb);
  const fav = el('button', 'fav' + (r.fav ? ' on' : ''), icon('star')); fav.type = 'button'; fav.title = 'Favorita';
  fav.onclick = (e) => { e.stopPropagation(); toggleFav(r); };
  t.append(fav);
  t._rec = r;
  // In the Sesión feed the arrows walk every image of the feed; elsewhere (Creaciones) only `list`.
  t.onclick = () => (t.closest('#feed') ? openSessionLightbox(t) : openLightbox(list, list.indexOf(r)));
  return t;
}
async function toggleFav(r) {
  r.fav = !r.fav; await DB.put(r);
  $$(`[data-id="${r.id}"] .fav`).forEach((b) => b.classList.toggle('on', r.fav));
  if (LB.list[LB.i] === r) $('#lb-fav').classList.toggle('on', r.fav);
  CMP.cells.forEach((c) => { if (c.r === r) { c.el.classList.toggle('fav', r.fav); $('.cmp-fav', c.el).classList.toggle('on', r.fav); } });
}

/* ======================================================================= improve existing image */
async function improve(r, mode) {
  if (!S.apiOk) { toast('Sin conexión con la API.', 'err'); return; }
  const src = await blobToDataURL(r.blob);
  const st = { ...DEFAULTS, ...(r.params || {}) };
  // Siluetas 3D: the new pass uses the image's own regional map (ref3d), not the active Referencia's
  const sepMap = coupleOf(st) && coupleIsSep(st) ? (r.ref3d?.regional ? await blobToDataURL(r.ref3d.regional) : null) : undefined;
  const base = { prompt: fullPrompt(st, sepMap === null), negative_prompt: st.negative, sampler_name: st.sampler, scheduler: partialScheduler(st.scheduler), cfg_scale: st.cfg, init_images: [src], save_images: true, send_images: true, override_settings: { CLIP_stop_at_last_layers: st.clip, sd_vae: vaeOverride(resolveVae(r.vae || st.vae) || S.st.vae), ...coupleOverride(st) } };
  const regions = coupleOf(st) && sepMap !== null ? { alwayson_scripts: coupleArgs(st, sepMap) } : {}; // keep the characters apart in the new pass too
  let job;
  if (mode === 'upscale') {
    job = { kind: 'upscale', title: `${r.w}×${r.h} → ${r.w * 2}×${r.h * 2} (${S.ultra})`, count: 1, ar: r.w / r.h, st, parent: r.id,
      exec: () => api('/sdapi/v1/extra-single-image', { image: src, upscaling_resize: 2, upscaler_1: S.ultra }),
      collect: (res) => collectTxt2img(job, { images: [res.image], info: JSON.stringify({ all_seeds: [r.seed], infotexts: [r.infotext] }) }) };
  } else if (mode === 'refine') {
    const k = Math.min(1.5, 2048 / Math.max(r.w, r.h));
    const w = r8(r.w * Math.max(1, k)), h = r8(r.h * Math.max(1, k));
    // With the Tile ControlNet model the pass is anchored to the source, so it can take more denoise
    // (more new detail) without moving faces or composition. Without it: the old plain 0.3 pass.
    const tile = S.cn.tile ? { enabled: true, module: CN_TILE.module, model: S.cn.tile, image: src, weight: CN_TILE.weight,
      resize_mode: 'Crop and Resize', pixel_perfect: true, control_mode: 'Balanced', save_detected_map: false } : null;
    const scripts = { ...(regions.alwayson_scripts || {}), ...(tile ? { ControlNet: { args: [tile] } } : {}) };
    job = { kind: 'refine', title: `Refinar ${r.w}×${r.h} → ${w}×${h}${tile ? ' (tile)' : ''}`, count: 1, ar: w / h, st: { ...st, width: w, height: h }, parent: r.id,
      exec: () => api('/sdapi/v1/img2img', { ...base, alwayson_scripts: scripts, width: w, height: h, steps: 24, denoising_strength: tile ? CN_TILE.denoise : 0.3, seed: r.seed ?? -1,
        override_settings: { ...base.override_settings, upscaler_for_img2img: S.ultra } }) };
  } else if (mode === 'fix') {
    job = { kind: 'fix', title: 'Arreglar caras y manos', count: 1, ar: r.w / r.h, st, parent: r.id,
      exec: () => api('/sdapi/v1/img2img', { ...base, width: r.w, height: r.h, steps: 20, denoising_strength: 0.1, seed: r.seed ?? -1, alwayson_scripts: adArgs(true, st, true) }) };
  } else if (mode === 'variation') {
    const d = +$('#var-strength').value;
    job = { kind: 'variation', title: `Variación (cambio ${d})`, count: 1, ar: r.w / r.h, st: { ...st, width: r.w, height: r.h }, parent: r.id,
      exec: () => api('/sdapi/v1/img2img', { ...base, ...regions, width: r8(r.w), height: r8(r.h), steps: st.steps, denoising_strength: d, seed: -1 }) };
  }
  closeLightbox(); showView('generate');
  enqueue(job);
}

/* ======================================================================= zone editor
 * "Editar zona": the user masks part of an image and writes what should be there; only that part
 * is redrawn (img2img inpaint, "only masked") and pasted back over the untouched image.
 *
 * It reuses on purpose the mechanism behind the old ADetailer hand bug: the masked crop is enlarged
 * to a full SDXL canvas and redrawn there, so small areas get a lot of detail. The bug came from
 * sending the FULL image prompt to that crop (the model drew the whole character inside the hand);
 * here the crop gets only the local prompt, plus the character LoRAs if the user asks for them.
 */
const ZONE = {
  r: null,          // history record being edited
  tool: 'rect',     // 'rect' | 'brush' | 'erase'
  undo: [],         // ImageData snapshots of the mask canvas (max ZONE_UNDO)
  drag: null,       // { x, y, snap } while a pointer is down
  negEdited: false, // user typed in the negative -> stop regenerating it
  count: 1,
  mode: 'edit',     // 'edit' | 'add' (Agregar personaje, couple.js)
  extended: false,  // canvas widened by zoneExtend()
};
const ZONE_UNDO = 20;
const ZONE_RGBA = '#ef4444'; // mask paint color on screen; exported as white
/** Tags that keep the model from drawing a person inside a small crop (the "parasitic twin"). */
const ZONE_ANTI_TWIN = 'miniature, chibi, extra fingers, fused fingers, extra limbs, extra hands, multiple hands';
/**
 * Denoise from which the zone pass switches to "replace" mode.
 * Below it the crop starts from the original pixels (inpainting_fill 1): good to fix or add details,
 * but the old object's shape and color survive even at 0.8 (a phone became a phone-shaped ice cream).
 * From it on the crop starts from the surrounding colors (inpainting_fill 0), so the old object goes away.
 */
const ZONE_REPLACE_AT = 0.8;
/** @param {number} denoise  @returns {0|1} inpainting_fill for the zone pass */
const zoneFill = (denoise) => (denoise >= ZONE_REPLACE_AT ? 0 : 1);
const ZONE_ANTI_PERSON = '1girl, 1boy, person, full body';

/**
 * Default negative for the zone pass: the image's own negative + anti-twin tags.
 * Person tags are left out when the character LoRAs are included (face edits need them).
 * @param {object} st  settings of the source image
 * @param {boolean} withLoras  "Incluir LoRAs del personaje" checked
 * @returns {string}
 */
function zoneNegative(st, withLoras) {
  return [st.negative?.trim(), ZONE_ANTI_TWIN, withLoras ? '' : ZONE_ANTI_PERSON].filter(Boolean).join(', ');
}

/**
 * Opens the zone editor for history record `r` (on top of the lightbox).
 * @param {object} r
 * @param {'edit'|'add'} [mode]  'add' = Agregar personaje (couple.js)
 */
async function openZoneEditor(r, mode = 'edit') {
  if (!S.apiOk) { toast('Sin conexión con la API.', 'err'); return; }
  ZONE.r = r; ZONE.negEdited = false;
  const st = { ...DEFAULTS, ...(r.params || {}) };
  if (!(await zoneLoadImage(r))) return;
  $('#zone-loras').checked = false;
  ZONE.poseMap = await zonePoseMap(r);
  $('#zone-pose-row').hidden = !ZONE.poseMap;
  $('#zone-pose').checked = false;
  $('#zone-neg').value = zoneNegative(st, false);
  fillAddFields(st);
  setZoneMode(mode);
  $('#zone').hidden = false;
  fitZoneCanvas();
  $(ZONE.mode === 'add' ? '#add-prompt' : '#zone-prompt').focus();
}
/** (Re)draws the record's image on the canvas pair with an empty mask. @returns {Promise<boolean>} */
async function zoneLoadImage(r) {
  const img = new Image();
  const url = URL.createObjectURL(r.blob);
  await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; }).catch(() => null);
  URL.revokeObjectURL(url);
  if (!img.naturalWidth) { toast('No se pudo abrir la imagen.', 'err'); return false; }
  const w = img.naturalWidth, h = img.naturalHeight;
  const ci = $('#zone-img'), cm = $('#zone-mask');
  ci.width = cm.width = w; ci.height = cm.height = h;
  ci.getContext('2d').drawImage(img, 0, 0);
  cm.getContext('2d').clearRect(0, 0, w, h);
  ZONE.undo = []; ZONE.extended = false;
  fitZoneCanvas();
  return true;
}

/** Scales the canvas pair (CSS size only) to fit the stage; drawing stays in image pixels. */
function fitZoneCanvas() {
  if ($('#zone').hidden) return;
  const stage = $('#zone-stage'), cm = $('#zone-mask');
  const pad = 32;
  const k = Math.min((stage.clientWidth - pad) / cm.width, (stage.clientHeight - pad) / cm.height);
  const wrap = $('#zone-wrap');
  wrap.style.width = Math.max(1, Math.floor(cm.width * k)) + 'px';
  wrap.style.height = Math.max(1, Math.floor(cm.height * k)) + 'px';
}

/** Pointer position in image pixels (the canvas is shown scaled). */
function zonePoint(e) {
  const cm = $('#zone-mask'), b = cm.getBoundingClientRect();
  return { x: (e.clientX - b.left) * (cm.width / b.width), y: (e.clientY - b.top) * (cm.height / b.height) };
}

/** Brush size in image pixels: the slider is in screen pixels so it feels the same at any zoom. */
function zoneBrush() {
  const cm = $('#zone-mask');
  return +$('#zone-size').value * (cm.width / cm.getBoundingClientRect().width);
}

function zonePushUndo() {
  const cm = $('#zone-mask');
  ZONE.undo.push(cm.getContext('2d').getImageData(0, 0, cm.width, cm.height));
  if (ZONE.undo.length > ZONE_UNDO) ZONE.undo.shift();
}

function zoneStroke(ctx, a, b) {
  ctx.globalCompositeOperation = ZONE.tool === 'erase' ? 'destination-out' : 'source-over';
  ctx.strokeStyle = ctx.fillStyle = ZONE_RGBA;
  ctx.lineWidth = zoneBrush(); ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
}

function bindZoneEditor() {
  const cm = $('#zone-mask'), ctx = cm.getContext('2d', { willReadFrequently: true });
  const setTool = (t) => { ZONE.tool = t; $$('[data-zone-tool]').forEach((b) => b.classList.toggle('active', b.dataset.zoneTool === t)); };
  $$('[data-zone-tool]').forEach((b) => b.onclick = () => setTool(b.dataset.zoneTool));

  cm.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    cm.setPointerCapture(e.pointerId);
    zonePushUndo();
    const p = zonePoint(e);
    ZONE.drag = { ...p, last: p, snap: ZONE.tool === 'rect' ? ctx.getImageData(0, 0, cm.width, cm.height) : null };
    if (ZONE.tool !== 'rect') zoneStroke(ctx, p, p);
  });
  cm.addEventListener('pointermove', (e) => {
    const d = ZONE.drag; if (!d) return;
    const p = zonePoint(e);
    if (ZONE.tool === 'rect') {
      // Redraw from the snapshot so the rectangle follows the pointer instead of smearing.
      ctx.putImageData(d.snap, 0, 0);
      ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = ZONE_RGBA;
      ctx.fillRect(Math.min(d.x, p.x), Math.min(d.y, p.y), Math.abs(p.x - d.x), Math.abs(p.y - d.y));
    } else { zoneStroke(ctx, d.last, p); d.last = p; }
  });
  const end = () => { ZONE.drag = null; ctx.globalCompositeOperation = 'source-over'; };
  cm.addEventListener('pointerup', end); cm.addEventListener('pointercancel', end);

  $('#zone-undo').onclick = () => { const s = ZONE.undo.pop(); if (s) ctx.putImageData(s, 0, 0); };
  $('#zone-clear').onclick = () => { zonePushUndo(); ctx.clearRect(0, 0, cm.width, cm.height); };
  $('#zone-size').oninput = (e) => { $('#zone-size-o').textContent = e.target.value; };

  const setDenoise = (v) => {
    $('#zone-denoise').value = v; $('#zone-denoise-o').textContent = (+v).toFixed(2);
    $$('[data-zone-denoise]').forEach((b) => b.classList.toggle('active', +b.dataset.zoneDenoise === +v));
    $('#zone-replace-tip').hidden = zoneFill(+v) === 1; // tip only in replace mode
  };
  $$('[data-zone-denoise]').forEach((b) => b.onclick = () => setDenoise(b.dataset.zoneDenoise));
  $('#zone-denoise').oninput = (e) => setDenoise(e.target.value);
  $('#zone-pad').oninput = (e) => { $('#zone-pad-o').textContent = e.target.value + ' px'; };
  $$('#zone-count [data-n]').forEach((b) => b.onclick = () => {
    zoneSetCount(+b.dataset.n);
  });

  $('#zone-neg').oninput = () => { ZONE.negEdited = true; };
  $('#zone-loras').onchange = (e) => {
    if (!ZONE.negEdited) $('#zone-neg').value = zoneNegative({ ...DEFAULTS, ...(ZONE.r?.params || {}) }, e.target.checked);
  };
  $('#zone-apply').onclick = () => (ZONE.mode === 'add' ? applyAddChar() : applyZoneEdit());
  bindAddChar();
  window.addEventListener('resize', fitZoneCanvas);

  document.addEventListener('keydown', (e) => {
    if ($('#zone').hidden) return;
    if (e.key === 'Escape') { e.stopImmediatePropagation(); $('#zone').hidden = true; return; }
    if (e.target.matches('input, textarea')) return;
    if (e.key.startsWith('Arrow')) { e.stopImmediatePropagation(); return; } // don't page the lightbox behind
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); $('#zone-undo').click(); return; }
    const t = { r: 'rect', b: 'brush', e: 'erase' }[e.key.toLowerCase()];
    if (t) setTool(t);
  }, true); // capture: runs before the global Escape handler that would close the lightbox too
}

/**
 * Black/white mask of the painted area plus its bounding box.
 * @returns {{dataURL: string, box: {x: number, y: number, w: number, h: number}} | null} null if nothing is painted
 */
function zoneMask() {
  const cm = $('#zone-mask'), w = cm.width, h = cm.height;
  const src = cm.getContext('2d').getImageData(0, 0, w, h).data;
  const out = document.createElement('canvas'); out.width = w; out.height = h;
  const octx = out.getContext('2d'), od = octx.createImageData(w, h), d = od.data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, on = src[i + 3] > 0;
    d[i] = d[i + 1] = d[i + 2] = on ? 255 : 0; d[i + 3] = 255;
    if (on) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) return null;
  octx.putImageData(od, 0, 0);
  return { dataURL: out.toDataURL('image/png'), box: { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 } };
}

/**
 * Size the masked crop is redrawn at. With inpaint_full_res the server crops box+padding, stretches it
 * to this size, redraws it and scales it back. ~1 MP (SDXL native) with the crop's aspect, sides 512-1536.
 * @param {{w: number, h: number}} box  mask bounding box in image pixels
 * @param {number} pad  inpaint_full_res_padding
 * @returns {[number, number]}
 */
function zoneRenderSize(box, pad) {
  const bw = box.w + pad * 2, bh = box.h + pad * 2;
  const k = Math.sqrt((1024 * 1024) / (bw * bh));
  // rSize: multiple of 16 on Anima, or a LLLite unit (zone "Mantener pose") skips itself silently.
  const clamp = (n) => Math.min(1536, Math.max(512, rSize(n)));
  return [clamp(bw * k), clamp(bh * k)];
}

/**
 * 3D map that can hold the pose of a zone edit on record r, or null. First the record's own map (r.ref3d, see
 * ref3dSnapshot); older records have none, so then the active Referencia's map: only with the '3d' type
 * (Banco / Escena 3D) and the same aspect as the image (otherwise the map is not this image's pose). Anima only.
 * Test 2026-12-13 (guia_prompts_imagenes §14): a large zone at 0.9 lost the jumping legs; with the same map as an
 * LLLite unit the pose came back. Forge crops the control map to the inpaint area itself, so the whole map goes.
 * @param {object} r  source history record
 * @returns {Promise<string|null>} data URL of the map
 */
async function zonePoseMap(r) {
  if (ckptArch() !== 'anima' || !S.cn['3d']) return null;
  if (r.ref3d?.map) return blobToDataURL(r.ref3d.map); // the image's own map (saved since 2026-12-13)
  if (!S.pose || cnType() !== '3d') return null;
  if (Math.abs(S.pose.w / S.pose.h - r.w / r.h) > 0.02) return null;
  const m = S.pose.maps?.[mapKey()];
  return m?.edited || m?.map || S.pose.dataURL;
}

/**
 * img2img payload for a zone edit.
 * @param {object} r  source history record
 * @param {object} st  settings of the source image (sampler, cfg, VAE, LoRAs...)
 * @param {object} z  { src, mask, box, prompt, negative, loras, denoise, padding, count }
 * @returns {object} body for /sdapi/v1/img2img
 */
function zoneEditPayload(r, st, z) {
  const [w, h] = zoneRenderSize(z.box, z.padding);
  // z.poseMap: "Mantener pose" -> the 3D map as one LLLite unit, like the txt2img that made the image (1.0 / end 1.0).
  const cn = z.poseMap ? { alwayson_scripts: { ControlNet: { args: [{
    enabled: true, module: 'None', model: S.cn['3d'], image: z.poseMap, weight: CN_TYPES['3d'].weight, guidance_start: 0,
    guidance_end: CN_TYPES['3d'].end, resize_mode: 'Crop and Resize', pixel_perfect: true, control_mode: 'Balanced', save_detected_map: false,
  }] } } } : {};
  return {
    ...cn,
    // Local prompt only: the full prompt here is what produced the "parasitic twin".
    prompt: [z.prompt, z.loras ? loraTags(st) : ''].filter(Boolean).join(' '),
    negative_prompt: z.negative,
    init_images: [z.src], mask: z.mask,
    inpainting_fill: zoneFill(z.denoise), // 1 = keep the original shape, 0 = replace it (see ZONE_REPLACE_AT)
    inpaint_full_res: true,        // redraw only the crop, enlarged to width x height
    inpaint_full_res_padding: z.padding,
    inpainting_mask_invert: 0, mask_blur: 8,
    width: w, height: h, resize_mode: 0,
    denoising_strength: z.denoise,
    sampler_name: st.sampler, scheduler: partialScheduler(st.scheduler), // Linear Quadratic -> Karras
    steps: st.steps, cfg_scale: st.cfg, seed: -1, batch_size: 1, n_iter: z.count,
    save_images: true, send_images: true,
    override_settings: { CLIP_stop_at_last_layers: st.clip, sd_vae: vaeOverride(resolveVae(r.vae || st.vae) || S.st.vae) },
  };
}

/** Validates the editor, queues the zone job and closes the editor + lightbox. */
async function applyZoneEdit() {
  const r = ZONE.r; if (!r) return;
  const prompt = $('#zone-prompt').value.trim();
  if (!prompt) { toast('Escribe qué quieres en la zona.', 'err'); $('#zone-prompt').focus(); return; }
  const m = zoneMask();
  if (!m) { toast('Marca la zona primero (rectángulo o pincel).', 'err'); return; }
  const st = { ...DEFAULTS, ...(r.params || {}) };
  const payload = zoneEditPayload(r, st, {
    src: await blobToDataURL(r.blob), mask: m.dataURL, box: m.box, prompt,
    negative: $('#zone-neg').value.trim(), loras: $('#zone-loras').checked,
    denoise: +$('#zone-denoise').value, padding: +$('#zone-pad').value, count: ZONE.count,
    poseMap: $('#zone-pose').checked ? ZONE.poseMap : null,
  });
  // ref3d: the edited image keeps the source's 3D map, so chained edits can still hold the pose.
  const job = { kind: 'zone', title: 'Zona: ' + prompt, count: ZONE.count, ar: r.w / r.h, st: { ...st, width: r.w, height: r.h }, parent: r.id, ref3d: r.ref3d || null,
    exec: () => api('/sdapi/v1/img2img', payload) };
  $('#zone').hidden = true; closeLightbox(); showView('generate');
  enqueue(job);
}

/* ======================================================================= lightbox */
/**
 * Lightbox state.
 * - list: entries being browsed (history records, or pending-slot entries from sessionList()).
 * - i: index of the entry on screen.
 * - session: true when opened from the Sesión feed; the arrows then rebuild the list from the feed
 *   on every step (lbStep), so jobs queued or finished while the lightbox is open are included.
 */
const LB = { list: [], i: 0, session: false };
function openLightbox(list, i) {
  LB.session = false;
  LB.list = list; LB.i = Math.max(0, i); $('#lightbox').hidden = false; renderLightbox();
}
/**
 * Every image slot of the Sesión feed in visual order (newest task first; inside a task, image 1→n).
 * Finished slots give their history record (thumb() sets card._rec). Slots still queued or running
 * give a pending entry built from the job: renderLightbox shows its live preview and the
 * parameters it was queued with (job.st), so they can be checked before the image is done.
 * @returns {object[]} records and pending entries ({pending:true, job, i, key, kind, params, model, seed, created})
 */
function sessionList() {
  return $$('#feed .task .thumb-card').map((t) => {
    if (t._rec) return t._rec;
    const p = t._pending; if (!p) return null;
    const { job, i } = p;
    return { pending: true, job, i, key: job.id + ':' + i, kind: job.kind, params: job.st, model: job.model, vae: job.st?.vae, seed: job.st?.seed ?? -1, created: job.queuedAt };
  }).filter(Boolean);
}
/** Stable identity of a lightbox entry: record id, or job id + slot for a pending slot. */
const lbKey = (x) => (x?.pending ? x.key : x?.id);
/**
 * Record that replaced a pending slot once it finished, or null while it is still pending.
 * Per-image jobs fill job.records in slot order; single-request jobs fill it all at the end.
 */
function pendingResult(x) {
  const recs = x.job.records;
  if (!recs || !(x.job.split || x.job.state === 'done')) return null;
  return recs[x.i] || null;
}
/** Open the lightbox on a card of the Sesión feed, browsing the whole feed (see sessionList). */
function openSessionLightbox(card) {
  const list = sessionList();
  const want = card._rec ? card._rec.id : card._pending && card._pending.job.id + ':' + card._pending.i;
  openLightbox(list, list.findIndex((x) => lbKey(x) === want));
  LB.session = true;
}
/**
 * Move the lightbox d entries (-1 left, +1 right). In session mode the feed is re-read first and the
 * current entry is found again by key (a pending slot that finished is matched to its record).
 */
function lbStep(d) {
  if (LB.session) {
    const cur = LB.list[LB.i];
    const done = cur?.pending ? pendingResult(cur) : null;
    const key = done ? done.id : lbKey(cur);
    const list = sessionList();
    const at = list.findIndex((x) => lbKey(x) === key);
    if (at >= 0) { LB.list = list; LB.i = at; }
  }
  const n = LB.i + d;
  if (n < 0 || n >= LB.list.length) return;
  LB.i = n; renderLightbox();
}
/** Re-render the lightbox if it is showing a pending slot of `job` (preview, finished or failed). */
function lbRefreshJob(job) {
  if ($('#lightbox').hidden) return;
  const cur = LB.list[LB.i];
  if (cur?.pending && cur.job === job) renderLightbox();
}
function closeLightbox() { $('#lightbox').hidden = true; const v = $('#lb-video'); v.pause(); v.removeAttribute('src'); v.load(); }
/**
 * Pending slot on screen: live preview (only the slot being generated has one) or a status label,
 * every action hidden (.pending on #lightbox), and the parameters the job was queued with.
 */
function renderLightboxPending(r) {
  const lb = $('#lightbox'), stage = $('#lb-stage'), img = $('#lb-img'), v = $('#lb-video');
  lb.classList.add('pending');
  v.pause(); v.removeAttribute('src'); v.hidden = true;
  const st = r.job.state;
  const live = st === 'running' && r.job.previewSlot === r.i && r.job.preview;
  img.hidden = !live;
  if (live) img.src = r.job.preview; else img.removeAttribute('src');
  const label = { queued: 'En cola…', running: live ? '' : 'Generando…', error: 'Falló', cancelled: 'Cancelado', done: 'Sin imagen' }[st] ?? '';
  stage.classList.toggle('pending-stage', !live);
  stage.classList.remove('sensitive');
  stage.dataset.label = label ? tr(label) : '';
  $('#lb-prev').hidden = LB.i <= 0; $('#lb-next').hidden = LB.i >= LB.list.length - 1;
  renderParams($('#lb-meta'), null, r);
}
function renderLightbox() {
  let r = LB.list[LB.i]; if (!r) { closeLightbox(); return; }
  if (r.pending) {
    // The slot may have finished since the list was built: swap in its record.
    const done = pendingResult(r);
    if (!done) { renderLightboxPending(r); return; }
    r = LB.list[LB.i] = done;
  }
  $('#lightbox').classList.remove('pending'); $('#lb-stage').classList.remove('pending-stage');
  const isVid = r.kind === 'video', v = $('#lb-video');
  $('#lb-img').hidden = isVid; v.hidden = !isVid;
  if (isVid) { if (v.getAttribute('src') !== recURL(r)) { v.src = recURL(r); v.play().catch(() => {}); } }
  else { v.pause(); v.removeAttribute('src'); $('#lb-img').src = recURL(r); }
  // arrows can land on a sketchy/NSFW neighbour: keep it blurred until clicked (see markSensitive)
  const stage = $('#lb-stage'), hide = isHiddenSensitive(r);
  stage.classList.toggle('sensitive', hide);
  stage.dataset.label = hide ? `${RATING_LABEL[ratingCache.get(r.id)]} · clic para ver` : '';
  // image-only actions make no sense on a video record
  $$('.lb-img-only').forEach((x) => { x.hidden = isVid; });
  ['#lb-base', '#lb-animate', '#lb-saveconfig', '#lb-cover', '#lb-prompt'].forEach((s) => { $(s).hidden = isVid; });
  $('#lb-lastframe').hidden = !isVid;
  $('#lb-fix').hidden = isVid || !S.hasAD;
  // "Variar…" solo para imágenes que salieron de una plantilla con slots (variations.js).
  $('#lb-vary').hidden = isVid || !(r.params?.template && Object.keys(r.params.picks || {}).length);
  $('#lb-prev').hidden = LB.i <= 0; $('#lb-next').hidden = LB.i >= LB.list.length - 1;
  $('#lb-fav').classList.toggle('on', !!r.fav);
  renderParams($('#lb-meta'), parseInfotext(r.infotext), r);
  $('#lb-seed').disabled = !(r.seed >= 0);
}
function bindLightbox() {
  $('#lb-stage').addEventListener('click', () => {
    const r = LB.list[LB.i];
    if (r && $('#lb-stage').classList.contains('sensitive')) { revealRecord(r); renderLightbox(); }
  });
  $('#lb-prev').onclick = () => lbStep(-1);
  $('#lb-next').onclick = () => lbStep(1);
  $('#lb-fav').onclick = () => toggleFav(LB.list[LB.i]);
  $('#lb-download').onclick = () => {
    const r = LB.list[LB.i]; const a = el('a'); a.href = recURL(r);
    a.download = `studio-${r.seed >= 0 ? r.seed : r.id}.${r.kind === 'video' ? (r.ext || 'mp4') : 'png'}`; a.click();
  };
  $('#lb-animate').onclick = () => { const r = LB.list[LB.i]; setVidBase(r.blob, 'De mis creaciones'); };
  $('#lb-lastframe').onclick = () => animateFromLastFrame(LB.list[LB.i]);
  $('#lb-delete').onclick = async () => {
    const r = LB.list[LB.i]; await DB.del(r.id);
    $$(`[data-id="${r.id}"]`).forEach((n) => n.remove());
    forgetRecord(r.id);
    const gone = LB.i;
    LB.list.splice(LB.i, 1); if (LB.i >= LB.list.length) LB.i--;
    // Opened from "Creaciones", LB.list is GV.list itself: keep its paging/index consistent.
    if (LB.list === GV.list) {
      if (gone < GV.shown) GV.shown--;
      GV.index = new Map(GV.list.map((x, i) => [x.id, i]));
      GSEL.ids.delete(r.id);
    }
    toast('Borrada del historial (el archivo en outputs/ se mantiene).');
    renderLightbox();
  };
  $$('[data-improve]').forEach((b) => b.onclick = () => improve(LB.list[LB.i], b.dataset.improve));
  $('#lb-zone').onclick = () => openZoneEditor(LB.list[LB.i]);
  $('#lb-vary').onclick = () => { const r = LB.list[LB.i]; closeLightbox(); varVaryRecord(r); };
  $('#lb-addchar').onclick = () => openZoneEditor(LB.list[LB.i], 'add');
  $('#var-strength').oninput = (e) => { $('#var-o').textContent = e.target.value; };
  $('#lb-base').onclick = () => { const r = LB.list[LB.i]; closeLightbox(); setBase(r.blob, 'De mis creaciones'); };
  $('#lb-reuse').onclick = async () => {
    const r = LB.list[LB.i]; closeLightbox();
    if (r.kind === 'video') { reuseVideoParams(r); return; }
    // Imagen de una plantilla (variations.js): vuelve la plantilla con tokens, no el texto resuelto.
    const tpl = r.params?.template ? { prompt: r.params.template, negative: r.params.negTemplate ?? r.params.negative } : {};
    await applySettings({ ...r.params, ...tpl, checkpoint: r.model, vae: r.vae }, true); showView('generate');
    const how = (await reuseRef3d(r)) ? 'Parámetros y Referencia 3D cargados.' : (await reuseRefmap(r)) ? 'Parámetros y Referencia cargados.' : 'Parámetros cargados.';
    toast(how, 'ok');
  };
  $('#lb-prompt').onclick = () => {
    const r = LB.list[LB.i]; closeLightbox();
    // Older records may lack params.prompt: fall back to the saved infotext.
    let { prompt, negative, couple } = r.params || {};
    if (prompt === undefined && r.infotext) ({ prompt, negative, couple } = infotextToSettings(parseInfotext(r.infotext)));
    applyPromptOnly(prompt, negative, couple);
  };
  $('#lb-seed').onclick = () => {
    const r = LB.list[LB.i];
    if (r.kind === 'video') { S.st.vidSeed = r.seed; syncVideoUI(); } else { S.st.seed = r.seed; syncUI(); }
    persist(); toast(`Seed fijada: ${r.seed}`, 'ok');
  };
  $('#lb-saveconfig').onclick = () => { const r = LB.list[LB.i]; saveConfig({ ...r.params, checkpoint: r.model, vae: r.vae }, r); };
  $('#lb-cover').onclick = async () => {
    const r = LB.list[LB.i]; const name = r.model || S.model;
    try { await api('/studio/api/preview/checkpoint', { name, image: await blobToDataURL(r.blob) }); S.coverBust = Date.now(); S.previews?.checkpoint.add(name); renderModelCard(); renderModelsPage(); toast('Portada actualizada para ' + shortName(name), 'ok'); }
    catch (e) { toast('No se pudo guardar portada: ' + e.message, 'err'); }
  };
}

/**
 * "Reusar parámetros", second half: puts the record's Maniquí 3D map back as the Referencia (type, strength, regional,
 * scene for "Escena 3D"), like studioP3D.apply. Records without ref3d leave the active Referencia untouched.
 * @returns {Promise<boolean>} true when a reference was restored
 */
async function reuseRef3d(r) {
  const f = r.ref3d; if (!f?.map) return false;
  S.st.cnType = '3d'; S.st.poseWeight = f.weight ?? CN_TYPES['3d'].weight; S.st.poseEnd = null; S.st.cnRegional = !!f.cnRegional; persist();
  await setPose(f.map, 'Reusada: ' + (f.src || 'Referencia 3D'));
  if (!S.pose) return false;
  S.pose.scene3d = f.scene || null;
  S.pose.regional = f.regional ? await blobToDataURL(f.regional) : null;
  S.pose.kps3d = f.kps || null;
  renderPose();
  return true;
}

/**
 * "Reusar parámetros" for a record made with a non-3D Referencia (refmap, see refmapSnapshot / inboxRef3d): sets the
 * type and strength and loads the saved map as a direct map (module 'None' in cnUnits), so the pose comes back exactly
 * and nothing is detected again. The original picture is not stored (decision 2026-12-15: map only), so the
 * Referencia block shows the map itself. The end of the unit follows CN_TYPES (API jobs may have used another one).
 * @param {object} r  record of "Mis creaciones"
 * @returns {Promise<boolean>} true when a reference was restored
 */
async function reuseRefmap(r) {
  const f = r.refmap; if (!f?.map || !CN_TYPES[f.type] || f.type === '3d') return false;
  S.st.cnType = f.type; S.st.cnSketch = false; S.st.poseWeight = f.weight ?? CN_TYPES[f.type].weight; S.st.poseEnd = f.end ?? null; persist();
  const map = await blobToDataURL(f.map);
  await setPose(f.map, 'Reusada: ' + (f.src || CN_TYPES[f.type].label), { [mapKey(S.st)]: { map, err: '', direct: true } });
  return !!S.pose;
}

/* ======================================================================= compare */
const CMP = { cells: [], s: 1, x: 0, y: 0, list: [], mode: 'grid', a: 0, b: 1, cut: 50 };
/** Opens the comparator. Views: 'grid' (all side by side) and 'slider' (A over B with a draggable cut). */
function openCompare(records) {
  Object.assign(CMP, { list: records, a: 0, b: 1, cut: 50 });
  const label = (r, i) => `${i + 1} · ${r.seed >= 0 ? 'seed ' + r.seed : KIND_LABEL[r.kind] || r.kind}`;
  ['#cmp-a', '#cmp-b'].forEach((id) => fillSelect(id, records.map((_, i) => String(i)), records.map(label)));
  $('#compare').hidden = false;
  renderCmpDiff(); setCmpMode('grid');
}
/** Repaints the chosen view with the zoom reset. @param {'grid'|'slider'} mode */
function setCmpMode(mode) {
  CMP.mode = mode;
  $$('[data-cmp-mode]').forEach((b) => b.classList.toggle('active', b.dataset.cmpMode === mode));
  $('#cmp-ab').hidden = mode !== 'slider';
  if (mode === 'slider') renderCmpSlider(); else renderCmpGrid(CMP.list);
}
/** One cell with both images stacked; the top one (A) is clipped at CMP.cut %. */
function renderCmpSlider() {
  const grid = $('#compare-grid'); grid.innerHTML = ''; grid.style.gridTemplateColumns = 'minmax(0, 1fr)';
  CMP.cells = []; CMP.s = 1; CMP.x = 0; CMP.y = 0;
  $('#cmp-a').value = CMP.a; $('#cmp-b').value = CMP.b;
  const cell = el('div', 'cmp-cell cmp-slide');
  [[CMP.b, 'b'], [CMP.a, 'a']].forEach(([i, k]) => {
    const r = CMP.list[i], layer = el('div', 'cmp-layer ' + k), img = el('img');
    img.src = r.kind === 'video' ? thumbURL(r) : recURL(r); img.alt = ''; layer.append(img); cell.append(layer);
    CMP.cells.push({ el: layer, img, r });
  });
  cell.append(el('span', 'cmp-tag a', `A · ${CMP.a + 1}`), el('span', 'cmp-tag b', `B · ${CMP.b + 1}`), el('i', 'cmp-cut'));
  grid.append(cell); setCmpCut(CMP.cut); applyCmp();
}
/** @param {number} pct  0-100, where the cut line is (screen space: it does not move with the zoom) */
function setCmpCut(pct) {
  CMP.cut = Math.min(100, Math.max(0, pct));
  $('.cmp-layer.a').style.clipPath = `inset(0 ${100 - CMP.cut}% 0 0)`; $('.cmp-cut').style.left = CMP.cut + '%';
}
/** Table with only what changes between the compared images: parameters, and prompt tags not shared by all. */
function renderCmpDiff() {
  const infos = CMP.list.map((r) => parseInfotext(r.infotext) || { prompt: r.params?.prompt || '', negative: r.params?.negative || '', params: {} });
  const rows = [], skip = /^(Version|Hashes|Lora hashes|Model hash|ADetailer version)$/;
  [...new Set(infos.flatMap((i) => Object.keys(i.params)))].filter((k) => !skip.test(k)).forEach((k) => {
    const v = infos.map((i) => i.params[k] ?? '—'); if (new Set(v).size > 1) rows.push([k, v]);
  });
  [['Prompt: no común', 'prompt'], ['Negativo: no común', 'negative']].forEach(([label, key]) => {
    const sets = infos.map((i) => new Set(i[key].replace(/<lora:[^>]+>/g, ',$&,').split(/[,\n]/).map((s) => s.trim()).filter(Boolean)));
    const v = sets.map((s) => [...s].filter((x) => !sets.every((o) => o.has(x))).join(', ') || '—');
    if (v.some((x) => x !== '—')) rows.push([label, v]);
  });
  $('#cmp-diff').innerHTML = rows.length
    ? `<table><tr><th></th>${CMP.list.map((_, i) => `<th>${i + 1}</th>`).join('')}</tr>${rows.map(([k, v]) => `<tr><th>${esc(k)}</th>${v.map((x) => `<td>${esc(String(x))}</td>`).join('')}</tr>`).join('')}</table>`
    : '<p class="muted">Mismos parámetros y prompt en todas.</p>';
}
function renderCmpGrid(records) {
  const box = $('#compare'); const grid = $('#compare-grid'); grid.innerHTML = '';
  const n = records.length; const ar = (records[0].w / records[0].h) || 0.75;
  const vw = window.innerWidth, vh = window.innerHeight - 70 - $('#cmp-diff').offsetHeight;
  let best = 1, bestSize = 0;
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols); const cw = vw / cols, ch = vh / rows;
    const size = Math.min(cw, ch * ar); if (size > bestSize) { bestSize = size; best = cols; }
  }
  grid.style.gridTemplateColumns = `repeat(${best}, minmax(0, 1fr))`;
  CMP.cells = []; CMP.s = 1; CMP.x = 0; CMP.y = 0;
  records.forEach((r) => {
    const c = el('div', 'cmp-cell' + (r.fav ? ' fav' : ''));
    // Tooltip that tells apart cells from different generations: model, LoRAs (name:weight) and date.
    const loras = (r.params?.loras || []).map((l) => `${shortName(loraLabel(l.name))}:${l.weight}`).join(', ');
    c.title = [shortName(r.model), loras && 'LoRAs: ' + loras, r.created && new Date(r.created).toLocaleString(LOCALE)].filter(Boolean).join('\n');
    // Full-resolution file (not the gallery thumbnail) so the synced zoom stays sharp; videos keep their poster.
    const img = el('img'); img.src = r.kind === 'video' ? thumbURL(r) : recURL(r); img.alt = ''; c.append(img);
    const bar = el('div', 'cmp-bar', `<span class="badge">Seed ${r.seed >= 0 ? r.seed : '—'}</span>`);
    const mk = (cls, html, title, fn) => { const b = el('button', cls, html); b.type = 'button'; b.title = title; b.onclick = (e) => { e.stopPropagation(); fn(); }; bar.append(b); return b; };
    mk('cmp-fav' + (r.fav ? ' on' : ''), icon('star'), 'Favorita', () => toggleFav(r));
    mk('', 'Fijar seed', 'Usar esta seed', () => { S.st.seed = r.seed; syncUI(); persist(); toast(`Seed fijada: ${r.seed}`, 'ok'); });
    mk('', 'Abrir', 'Ver en grande', () => openLightbox(records, records.indexOf(r)));
    c.append(bar);
    grid.append(c); CMP.cells.push({ el: c, img, r });
  });
  box.hidden = false; applyCmp();
}
function applyCmp() { CMP.cells.forEach((c) => { c.img.style.transform = `translate(${CMP.x}px, ${CMP.y}px) scale(${CMP.s})`; }); }
function bindCompare() {
  const grid = $('#compare-grid'); let drag = null, cutting = false;
  $$('[data-cmp-mode]').forEach((b) => b.onclick = () => setCmpMode(b.dataset.cmpMode));
  $('#cmp-a').onchange = (e) => { CMP.a = +e.target.value; renderCmpSlider(); };
  $('#cmp-b').onchange = (e) => { CMP.b = +e.target.value; renderCmpSlider(); };
  $('#cmp-swap').onclick = () => { [CMP.a, CMP.b] = [CMP.b, CMP.a]; renderCmpSlider(); };
  $('#cmp-diff-on').onchange = (e) => { $('#cmp-diff').hidden = !e.target.checked; setCmpMode(CMP.mode); };
  grid.addEventListener('wheel', (e) => {
    const cell = e.target.closest('.cmp-cell'); if (!cell) return; e.preventDefault();
    const rect = cell.getBoundingClientRect(); const px = e.clientX - rect.left, py = e.clientY - rect.top;
    const ns = Math.min(8, Math.max(1, CMP.s * (e.deltaY < 0 ? 1.15 : 1 / 1.15)));
    CMP.x = px - (px - CMP.x) * (ns / CMP.s); CMP.y = py - (py - CMP.y) * (ns / CMP.s); CMP.s = ns;
    if (ns === 1) { CMP.x = 0; CMP.y = 0; }
    applyCmp();
  }, { passive: false });
  grid.addEventListener('pointerdown', (e) => { if (e.target.closest('button') || !e.target.closest('.cmp-cell')) return; if (e.target.closest('.cmp-cut')) { cutting = true; grid.setPointerCapture(e.pointerId); return; } drag = { x: e.clientX - CMP.x, y: e.clientY - CMP.y }; grid.setPointerCapture(e.pointerId); });
  grid.addEventListener('pointermove', (e) => {
    if (cutting) { const b = $('.cmp-slide').getBoundingClientRect(); setCmpCut(((e.clientX - b.left) / b.width) * 100); return; }
    if (!drag) return; CMP.x = e.clientX - drag.x; CMP.y = e.clientY - drag.y; applyCmp(); });
  grid.addEventListener('pointerup', () => { drag = null; cutting = false; });
  grid.addEventListener('dblclick', () => { CMP.s = 1; CMP.x = 0; CMP.y = 0; applyCmp(); });
}

/* ======================================================================= gallery */
/**
 * Keep only the history records matching the SFW/NSFW chip.
 * The server classifies them with the same prompt filter Forge applies when saving.
 * @param {object[]} records  history records
 * @param {'all'|'sfw'|'nsfw'} rating
 * @returns {Promise<object[]>} filtered records; all of them if the server cannot classify
 */
/* Content rating of each record: 'sfw' | 'sketchy' | 'nsfw' (server: modules/nsfw_router.py rating(),
 * terms in nsfw_terms.txt and sketchy_terms.txt). A record's prompt never changes, so each one is
 * classified once per session. */
const ratingCache = new Map();
/* Records the user clicked to unblur in this session. Never persisted: Studio is opened at work,
 * so every new session starts with everything sensitive blurred again. */
const revealed = new Set();
const RATING_LABEL = { sketchy: 'Sketchy', nsfw: 'NSFW' };
/** "Nublar sensibles" checkbox state (checked on every page load). */
const blurOn = () => $('#blur-sensitive')?.checked !== false;
/**
 * Whether a record must be shown blurred right now.
 * @param {object} r  history record
 * @returns {boolean} true for sketchy/NSFW records not revealed while the blur checkbox is on
 */
const isHiddenSensitive = (r) => blurOn() && !!RATING_LABEL[ratingCache.get(r.id)] && !revealed.has(r.id);
/**
 * Classify the records still missing from ratingCache (one request for all of them).
 * @param {object[]} records  history records
 * @returns {Promise<boolean>} false when the server could not classify them
 */
async function rateRecords(records) {
  const unknown = records.filter((r) => !ratingCache.has(r.id));
  if (!unknown.length) return true;
  const items = unknown.map((r) => ({ infotext: r.infotext || '', prompt: r.params?.prompt || '' }));
  try {
    const res = await api('/studio/api/nsfw-classify', { items });
    // `rating` is new; an older server only answers `nsfw`
    unknown.forEach((r, i) => ratingCache.set(r.id, res.rating?.[i] || (res.nsfw?.[i] ? 'nsfw' : 'sfw')));
    return true;
  } catch (e) {
    toast('No se pudo clasificar SFW/Sketchy/NSFW: ' + e.message);
    return false;
  }
}
/**
 * Keep only the history records matching the rating chip.
 * Every record is classified even for "Todas", because the blur needs to know which are sensitive.
 * @param {object[]} records  history records
 * @param {'all'|'sfw'|'sketchy'|'nsfw'} rating  'sfw' also keeps the sketchy ones (they show blurred)
 * @returns {Promise<object[]>} filtered records; all of them if the server cannot classify
 */
async function filterByRating(records, rating) {
  if (!records.length || !(await rateRecords(records)) || rating === 'all') return records;
  const keep = rating === 'sfw' ? ['sfw', 'sketchy'] : [rating];
  return records.filter((r) => keep.includes(ratingCache.get(r.id)));
}
/**
 * Unblur one record for the rest of the session (its gallery cards and the lightbox).
 * @param {object} r  history record
 */
function revealRecord(r) {
  revealed.add(r.id);
  $$(`#gallery [data-id="${r.id}"]`).forEach((c) => { c.classList.remove('sensitive'); $('.sensitive-ov', c)?.remove(); });
}
/**
 * Mark a gallery card as sensitive: blurred image + "<rating> · clic para ver" overlay.
 * The first click unblurs it (and does not open the lightbox); later clicks behave as usual.
 * Whether it actually looks blurred depends on the checkbox (#gallery.no-blur), so toggling
 * the checkbox needs no re-render.
 * @param {HTMLElement} card  element returned by thumb()
 * @param {object} r  history record
 */
function markSensitive(card, r) {
  const label = RATING_LABEL[ratingCache.get(r.id)];
  if (!label || revealed.has(r.id)) return;
  card.classList.add('sensitive');
  card.append(el('div', 'sensitive-ov', `${label}<small>clic para ver</small>`));
  card.addEventListener('click', (e) => {
    if (!card.classList.contains('sensitive') || !blurOn()) return;
    e.stopImmediatePropagation(); revealRecord(r);
  }, { capture: true });
}
/* ----------------------------------------------------------------------- gallery filters
 * Everything here is derived from fields every record already has (created, kind, model,
 * params.prompt, params.loras, infotext, fav): no data migration.
 */
/**
 * Filter state of "Mis creaciones". Persisted in localStorage except the search text.
 * - q: words searched (all of them, case-insensitive) in the prompt + infotext
 * - model: checkpoint short name ('' = any)       - lora: LoRA name ('' = any)
 * - kinds: effective kinds (see kindOf); empty = any
 * - origin: 'all' | 'studio' | 'api'               - date: 'all' | 'today' | '7' | '30' (days)
 * - tag: categoría ('' = any, TAG_NONE = images without any)
 */
const GF_DEFAULT = { q: '', model: '', lora: '', tag: '', kinds: [], origin: 'all', date: 'all' };
const GF = { ...GF_DEFAULT, ...store.get('studio.gallery.filters', {}), q: '' };
const saveGF = () => { const { q, ...rest } = GF; store.set('studio.gallery.filters', rest); };
/** Kinds offered as "Tipo" chips ('api' is an origin, it has its own toggle). */
const KIND_FILTERS = ['txt2img', 'img2img', 'upscale', 'refine', 'fix', 'variation', 'zone', 'upload', 'video'];

/**
 * Effective kind of a record for the "Tipo" filter. API images are stored with kind 'api', which
 * says where they came from, not what they are, so it is inferred from their infotext:
 * "Denoising strength" without "Hires upscale" only appears in img2img.
 * @param {object} r  history record
 * @returns {string} a key of KIND_LABEL
 */
function kindOf(r) {
  if (r.kind !== 'api') return r.kind;
  const t = r.infotext || '';
  return /Denoising strength:/.test(t) && !/Hires upscale:/.test(t) ? 'img2img' : 'txt2img';
}
/** Checkpoint name shown/filtered for a record (no hash, no extension). */
const modelOf = (r) => shortName(r.model) || '—';
const loraCache = new Map(); // record id -> Set of LoRA names (records never change their LoRAs)
/**
 * LoRAs used by a record: the active ones in params.loras (Studio's own images) plus every
 * <lora:name:w> tag in the prompt/infotext (uploads and API images have no params.loras).
 * @param {object} r  history record
 * @returns {Set<string>}
 */
function lorasOf(r) {
  let s = loraCache.get(r.id);
  if (s) return s;
  s = new Set((r.params?.loras || []).filter((l) => l?.name && l.weight !== 0).map((l) => l.name));
  for (const src of [r.params?.prompt, r.infotext]) for (const m of String(src || '').matchAll(LORA_RE)) s.add(m[1]);
  loraCache.set(r.id, s);
  return s;
}
/* ----------------------------------------------------------------------- categorías (r.tags)
 * Free labels, several per image, to classify and find creations. Sources: the "Categorías" field of Generate
 * (enqueue), "Categorías" in the selection bar (bulkTags), the image details (addTagsRow), and API clients, which
 * send alwayson_scripts {"Studio Inbox": {"args": ["a, b"]}}: scripts/inbox.py writes "Studio tags: a, b" into the
 * infotext and importInbox / handleUpload read it back (infotextTags).
 */
/** Value of the "Sin categoría" option of #gf-tag. normTags collapses spaces and trims, so no real tag can equal it. */
const TAG_NONE = ' sin categoría ';
/**
 * Normalize categories (same rule as norm_tags in scripts/inbox.py).
 * @param {string|string[]|null|undefined} x  comma-separated text or a list
 * @returns {string[]} lowercase, single spaces, max 40 chars, no empty ones or duplicates, in input order
 */
function normTags(x) {
  const items = Array.isArray(x) ? x : String(x || '').split(',');
  const out = [];
  for (const t0 of items) {
    const t = String(t0 ?? '').replace(/,/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 40).trim();
    if (t && !out.includes(t)) out.push(t);
  }
  return out;
}
/** Categories of a record (older records have no field). */
const tagsOf = (r) => r.tags || [];
/**
 * Categories written by scripts/inbox.py in an infotext: "Studio tags: a" or, with several, "Studio tags: \"a, b\""
 * (Forge quotes parameter values that contain commas, as JSON strings).
 * @param {string} [infotext]
 * @returns {string[]}
 */
function infotextTags(infotext) {
  const m = /(?:^|,\s*|\n)Studio tags:\s*("(?:[^"\\]|\\.)*"|[^,\n]*)/.exec(infotext || '');
  if (!m) return [];
  let v = m[1];
  if (v.startsWith('"')) { try { v = JSON.parse(v); } catch { v = v.slice(1, -1); } }
  return normTags(v);
}
/** Every category used in the history, most used first (fills the #tag-list datalist). */
function fillTagList(counts) {
  const dl = $('#tag-list');
  if (dl) dl.replaceChildren(...[...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k]) => new Option(k)));
}
/**
 * Category chips of a gallery card (up to 3, then "+n"). Clicking one filters Creaciones by it.
 * @param {object} r  history record
 * @returns {HTMLElement}
 */
function cardTags(r) {
  const box = el('div', 'tag-chips'), ts = tagsOf(r);
  ts.slice(0, 3).forEach((t) => {
    const c = el('button', 'tag-chip', esc(t)); c.type = 'button'; c.title = 'Filtrar por esta categoría';
    c.onclick = (e) => { e.stopPropagation(); filterByTag(t); };
    box.append(c);
  });
  if (ts.length > 3) { const more = el('span', 'tag-chip more', `+${ts.length - 3}`); more.title = ts.slice(3).join(', '); box.append(more); }
  box.hidden = !ts.length;
  return box;
}
/** Repaint the category chips of every card showing a record. */
const repaintCardTags = (r) => $$(`[data-id="${r.id}"] .tag-chips`).forEach((b) => b.replaceWith(cardTags(r)));
/** Show Creaciones filtered by one category (lightbox closed). */
function filterByTag(t) {
  if (!$('#lightbox').hidden) closeLightbox();
  GF.tag = t; saveGF();
  if ($('#view-gallery').classList.contains('active')) renderGallery(); else showView('gallery');
}
/**
 * Replace a record's categories and save it.
 * @param {object} r  history record
 * @param {string[]} tags
 */
async function saveTags(r, tags) {
  r.tags = normTags(tags);
  await DB.put(r);
  repaintCardTags(r);
}
/**
 * "Mis creaciones" image details: editable "Categorías" row (chips with ×, Enter in the input adds).
 * @param {HTMLElement} dl  details list
 * @param {object} rec  history record
 */
function addTagsRow(dl, rec) {
  dl.append(el('dt', '', esc(tr('Categorías'))));
  const dd = el('dd', 'tags-edit');
  const paint = (focus) => {
    dd.replaceChildren();
    tagsOf(rec).forEach((t) => {
      const c = el('button', 'tag-chip', `${esc(t)} <b>×</b>`); c.type = 'button'; c.title = tr('Quitar');
      c.onclick = () => saveTags(rec, tagsOf(rec).filter((x) => x !== t)).then(() => paint(false));
      dd.append(c);
    });
    const inp = el('input'); inp.type = 'text'; inp.setAttribute('list', 'tag-list'); inp.placeholder = tr('+ categoría (Enter)');
    inp.onkeydown = (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const add = normTags(inp.value);
      if (add.length) saveTags(rec, [...tagsOf(rec), ...add]).then(() => paint(true));
    };
    dd.append(inp);
    if (focus) inp.focus();
  };
  paint(false);
  dl.append(dd);
}
/**
 * Selection bar: add or remove the category typed in #sel-tag-in to/from every selected image (one transaction).
 * @param {boolean} add  true = add, false = remove
 */
async function bulkTags(add) {
  const tags = normTags($('#sel-tag-in').value);
  if (!tags.length) { toast('Escribí una categoría.', 'err'); $('#sel-tag-in').focus(); return; }
  const recs = [];
  GV.list.forEach((r) => {
    if (!GSEL.ids.has(r.id)) return;
    const cur = tagsOf(r);
    const next = add ? normTags([...cur, ...tags]) : cur.filter((t) => !tags.includes(t));
    if (next.length !== cur.length) { r.tags = next; recs.push(r); }
  });
  if (!recs.length) { toast(add ? 'Ya tenían esa categoría.' : 'Ninguna tenía esa categoría.'); return; }
  await DB.putMany(recs);
  toast(`${recs.length} ${add ? 'con categoría' : 'sin categoría'} «${tags.join(', ')}».`, 'ok');
  renderGallery();
}
/**
 * First timestamp included by the date filter.
 * @param {'all'|'today'|'7'|'30'} d
 * @returns {number} ms since epoch; 0 = no limit. '7' means today plus the 6 previous days.
 */
function dateFloor(d) {
  if (d === 'all') return 0;
  const t = new Date(); t.setHours(0, 0, 0, 0);
  return d === 'today' ? t.getTime() : t.getTime() - (Number(d) - 1) * 864e5;
}
/**
 * Apply every synchronous filter (all but the rating, which needs the server).
 * @param {object[]} all  history records
 * @param {typeof GF} f   filter state
 * @param {boolean} onlyFav  "Solo favoritas" checkbox
 * @returns {object[]} records that pass, in the same order
 */
function applyGalleryFilters(all, f, onlyFav) {
  const words = f.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const from = dateFloor(f.date);
  const kinds = new Set(f.kinds);
  return all.filter((r) => {
    if (onlyFav && !r.fav) return false;
    if (f.origin !== 'all' && (f.origin === 'api') !== (r.kind === 'api')) return false;
    if (from && r.created < from) return false;
    if (f.model && modelOf(r) !== f.model) return false;
    if (f.lora && !lorasOf(r).has(f.lora)) return false;
    if (f.tag && (f.tag === TAG_NONE ? tagsOf(r).length > 0 : !tagsOf(r).includes(f.tag))) return false;
    if (kinds.size && !kinds.has(kindOf(r))) return false;
    if (words.length) {
      const text = `${r.params?.prompt || ''}\n${r.infotext || ''}\n${tagsOf(r).join('\n')}`.toLowerCase();
      if (!words.every((w) => text.includes(w))) return false;
    }
    return true;
  });
}
/**
 * Refill a facet <select> with "name (count)" options, most used first.
 * A selected value that no longer exists stays listed with (0) so the filter remains visible.
 * @param {HTMLSelectElement} sel
 * @param {Map<string, number>} counts
 * @param {string} anyLabel  label of the "no filter" option
 * @param {string} current   selected value
 */
function fillFacet(sel, counts, anyLabel, current) {
  const items = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  if (current && !counts.has(current)) items.unshift([current, 0]);
  sel.replaceChildren(new Option(anyLabel, ''), ...items.map(([k, n]) => new Option(`${k} (${n})`, k)));
  sel.value = current;
  sel.classList.toggle('active', !!current);
}
/**
 * Fill the Modelo / LoRA selects and the kind chip counts from the whole history.
 * @param {object[]} all  every history record
 */
function buildFacets(all) {
  const models = new Map(), loras = new Map(), kinds = new Map(), tags = new Map();
  const inc = (m, k) => m.set(k, (m.get(k) || 0) + 1);
  let untagged = 0;
  all.forEach((r) => {
    inc(models, modelOf(r)); lorasOf(r).forEach((l) => inc(loras, l)); inc(kinds, kindOf(r));
    const ts = tagsOf(r); ts.forEach((t) => inc(tags, t)); if (!ts.length) untagged++;
  });
  fillFacet($('#gf-model'), models, 'Todos los modelos', GF.model);
  fillFacet($('#gf-lora'), loras, 'Todas las LoRAs', GF.lora);
  // Categorías: like the other facets plus "Sin categoría" (TAG_NONE) right after "Todas".
  const tagSel = $('#gf-tag');
  fillFacet(tagSel, tags, 'Todas las categorías', GF.tag === TAG_NONE ? '' : GF.tag);
  tagSel.add(new Option(`${tr('Sin categoría')} (${untagged})`, TAG_NONE), 1);
  tagSel.value = GF.tag; tagSel.classList.toggle('active', !!GF.tag);
  fillTagList(tags);
  $$('#gf-kinds .chip').forEach((b) => {
    const n = kinds.get(b.dataset.kind) || 0;
    b.innerHTML = `${esc(KIND_LABEL[b.dataset.kind])} <small>${n}</small>`;
    b.hidden = !n && !GF.kinds.includes(b.dataset.kind); // hide kinds never used
  });
}
/** True when any filter differs from its default (enables "Limpiar"). */
const filtersActive = () => !!(GF.q.trim() || GF.model || GF.lora || GF.tag || GF.kinds.length || GF.origin !== 'all' || GF.date !== 'all');
/** Reflect GF in the chip groups (after load or "Limpiar"). */
function syncFilterUI() {
  $('#gf-q').value = GF.q;
  $$('#gf-origin .chip').forEach((c) => c.classList.toggle('active', c.dataset.v === GF.origin));
  $$('#gf-date .chip').forEach((c) => c.classList.toggle('active', c.dataset.v === GF.date));
  $$('#gf-kinds .chip').forEach((c) => c.classList.toggle('active', GF.kinds.includes(c.dataset.kind)));
  $('#gf-clear').hidden = !filtersActive();
}

/* ----------------------------------------------------------------------- gallery rendering
 * Cards are grouped by local day under sticky headers and painted in chunks of GALLERY_CHUNK:
 * a sentinel after the last card loads the next chunk when it gets near the viewport. Each chunk
 * gets its own masonry block (CSS columns re-balance when cards are appended, which would make
 * the cards already on screen jump).
 */
const GALLERY_CHUNK = 150;
/** Current view: filtered list, how many are painted, open day group, per-day counts, id -> index. */
const GV = { list: [], shown: 0, group: null, groupKey: '', counts: new Map(), index: new Map() };
const moreObserver = new IntersectionObserver((es) => {
  if (es.some((e) => e.isIntersecting)) renderMore();
}, { rootMargin: '1200px 0px' });
/** Local-day key of a timestamp (groups records by calendar day). */
const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
/**
 * Header text of a day group.
 * @param {number} t  any timestamp of that day
 * @returns {string} "Hoy", "Ayer" or e.g. "25 nov 2026"
 */
function dayLabel(t) {
  const d = new Date(t); d.setHours(0, 0, 0, 0);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const diff = Math.round((today - d) / 864e5);
  if (diff === 0) return 'Hoy';
  if (diff === 1) return 'Ayer';
  return d.toLocaleDateString(LOCALE, { day: 'numeric', month: 'short', year: 'numeric' });
}
/**
 * Create a day group: sticky header (with "select day" checkbox and count) + masonry blocks.
 * @param {number} t  timestamp of the group's first record
 * @param {string} k  dayKey(t)
 * @returns {{section: HTMLElement, cb: HTMLInputElement, grid: HTMLElement|null}}
 */
function daySection(t, k) {
  const section = el('section', 'day-group'); section.dataset.day = k;
  const head = el('div', 'day-head');
  const cb = el('input', 'day-check'); cb.type = 'checkbox'; cb.title = 'Seleccionar todo este día';
  cb.onchange = () => selectDay(k, cb.checked);
  head.append(cb, el('h3', '', `${esc(dayLabel(t))} <small>${GV.counts.get(k) || 0}</small>`));
  section.append(head);
  return { section, cb, grid: null };
}
/** Paint the next GALLERY_CHUNK records of GV.list, continuing the open day group. */
function renderMore() {
  const g = $('#gallery');
  const sentinel = $('.gallery-more', g);
  if (sentinel) { moreObserver.unobserve(sentinel); sentinel.remove(); }
  const end = Math.min(GV.list.length, GV.shown + GALLERY_CHUNK);
  if (GV.group) GV.group.grid = null; // new masonry block for this chunk
  for (let i = GV.shown; i < end; i++) {
    const r = GV.list[i];
    const k = dayKey(r.created);
    if (k !== GV.groupKey) { GV.groupKey = k; GV.group = daySection(r.created, k); g.append(GV.group.section); }
    if (!GV.group.grid) { GV.group.grid = el('div', 'masonry'); GV.group.section.append(GV.group.grid); }
    const t = thumb(r, GV.list); markSensitive(t, r);
    if (GSEL.ids.has(r.id)) t.classList.add('selected');
    GV.group.grid.append(t);
  }
  GV.shown = end;
  if (end < GV.list.length) { const s = el('div', 'gallery-more'); g.append(s); moreObserver.observe(s); }
  syncDayChecks();
}
let galleryRender = 0; // only the newest render may paint (the filter is asynchronous)
/**
 * Paint "Mis creaciones" from scratch with the current filters: facets, counter, the first chunk.
 * Each image loads only near the viewport, as a small thumbnail (setThumb).
 */
async function renderGallery() {
  const render = ++galleryRender;
  const all = (await DB.all()).sort((a, b) => b.created - a.created);
  const rating = $('#gallery-rating .active')?.dataset.rating || 'sfw';
  const list = await filterByRating(applyGalleryFilters(all, GF, $('#only-favs').checked), rating);
  if (render !== galleryRender) return;
  buildFacets(all);
  syncFilterUI();
  GV.list = list; GV.shown = 0; GV.group = null; GV.groupKey = '';
  GV.counts = new Map(); GV.index = new Map();
  list.forEach((r, i) => { const k = dayKey(r.created); GV.counts.set(k, (GV.counts.get(k) || 0) + 1); GV.index.set(r.id, i); });
  // Never act on images hidden by a filter: drop them from the selection.
  for (const id of GSEL.ids) if (!GV.index.has(id)) GSEL.ids.delete(id);
  GSEL.last = -1;
  $('#gallery').replaceChildren();
  renderMore();
  $('#gallery-empty').hidden = list.length > 0;
  $('#gallery-empty p').textContent = all.length ? 'Ninguna imagen coincide con los filtros.' : 'Aún no hay imágenes.';
  $('#gf-count').textContent = list.length === all.length ? `${all.length} imágenes` : `Mostrando ${list.length} de ${all.length}`;
  updateSelBar();
}

/* ----------------------------------------------------------------------- gallery selection
 * "Seleccionar" mode: clicking a card toggles it instead of opening the lightbox, Shift+click
 * selects a range (in the filtered order), each day header has a "select day" checkbox. Bulk
 * actions work on the selected ids, always a subset of the current filtered list.
 */
const GSEL = { on: false, ids: new Set(), last: -1 };
/**
 * Enter/leave selection mode. Leaving clears the selection.
 * @param {boolean} on
 */
function setSelecting(on) {
  GSEL.on = on;
  if (!on) { GSEL.ids.clear(); GSEL.last = -1; $$('#gallery .thumb-card.selected').forEach((c) => c.classList.remove('selected')); syncDayChecks(); }
  $('#gallery').classList.toggle('selecting', on);
  $('#gsel-toggle').classList.toggle('active', on);
  updateSelBar();
}
/**
 * Select or unselect one record (state + painted card).
 * @param {string} id
 * @param {boolean} on
 */
function setCardSel(id, on) {
  if (on) GSEL.ids.add(id); else GSEL.ids.delete(id);
  $$(`#gallery [data-id="${id}"]`).forEach((c) => c.classList.toggle('selected', on));
}
/**
 * Select/unselect every record of a day (also the ones not painted yet). Enters selection mode.
 * @param {string} k  dayKey
 * @param {boolean} on
 */
function selectDay(k, on) {
  if (!GSEL.on) setSelecting(true);
  GV.list.forEach((r) => { if (dayKey(r.created) === k) setCardSel(r.id, on); });
  updateSelBar();
}
/** Tick each day checkbox whose records are all selected. */
function syncDayChecks() {
  const sel = new Map();
  GV.list.forEach((r) => { if (GSEL.ids.has(r.id)) { const k = dayKey(r.created); sel.set(k, (sel.get(k) || 0) + 1); } });
  $$('#gallery .day-group').forEach((s) => { const cb = $('.day-check', s); if (cb) cb.checked = (sel.get(s.dataset.day) || 0) === GV.counts.get(s.dataset.day); });
}
/** Max images in one comparison: beyond this the grid cells get too small to judge detail. */
const COMPARE_MAX = 12;
/**
 * Selected gallery records that can be compared (still images only), in gallery order.
 * @returns {object[]} history records
 */
function selectedImages() { return GV.list.filter((r) => GSEL.ids.has(r.id) && r.kind !== 'video'); }
/**
 * "Comparar" in the selection bar: open the selected images in the synced-zoom comparator.
 * Selection mode stays on, so the user can adjust the pick and compare again after closing.
 */
function compareSelected() {
  const recs = selectedImages();
  if (recs.length < 2) { toast('Elegí al menos 2 imágenes (los videos no se comparan)', 'err'); return; }
  if (recs.length > COMPARE_MAX) toast(`Se comparan las primeras ${COMPARE_MAX} de ${recs.length}`);
  openCompare(recs.slice(0, COMPARE_MAX));
}
/** Show/update the floating bulk-action bar. */
function updateSelBar() {
  const n = GSEL.ids.size;
  $('#sel-bar').hidden = !GSEL.on;
  $('#sel-n').textContent = n === 1 ? '1 seleccionada' : `${n} seleccionadas`;
  $$('#sel-bar [data-needs-sel]').forEach((b) => { b.disabled = !n; });
  // Comparing needs at least 2 still images (videos are skipped by the comparator).
  $('#sel-compare').disabled = selectedImages().length < 2;
  syncDayChecks();
}
/**
 * Click on a card while selecting: toggle it, or with Shift select the range from the last one.
 * Runs in the capture phase on #gallery, so the card's own handlers (lightbox, unblur) never fire.
 * @param {MouseEvent} e
 */
function onGalleryClickSelecting(e) {
  if (!GSEL.on) return;
  const card = e.target.closest('.thumb-card');
  if (!card) return; // day checkboxes and empty space keep working
  e.stopPropagation(); e.preventDefault();
  const i = GV.index.get(card.dataset.id);
  if (i == null) return;
  if (e.shiftKey && GSEL.last >= 0) {
    const [a, b] = [Math.min(GSEL.last, i), Math.max(GSEL.last, i)];
    for (let j = a; j <= b; j++) setCardSel(GV.list[j].id, true);
  } else setCardSel(card.dataset.id, !GSEL.ids.has(card.dataset.id));
  GSEL.last = i;
  updateSelBar();
}
/**
 * Free everything kept in memory for a deleted record (object URLs, per-session caches).
 * @param {string} id
 */
function forgetRecord(id) {
  [id, id + ':thumb', id + ':poster'].forEach((k) => { const u = urlCache.get(k); if (u) { URL.revokeObjectURL(u); urlCache.delete(k); } });
  ratingCache.delete(id); loraCache.delete(id); revealed.delete(id);
}
/**
 * Mark/unmark the selected records as favorites (one transaction).
 * @param {boolean} on
 */
async function bulkFav(on) {
  const recs = GV.list.filter((r) => GSEL.ids.has(r.id) && !!r.fav !== on);
  if (!recs.length) { toast(on ? 'Ya eran favoritas.' : 'Ninguna era favorita.'); return; }
  recs.forEach((r) => { r.fav = on; });
  await DB.putMany(recs);
  recs.forEach((r) => $$(`[data-id="${r.id}"] .fav`).forEach((b) => b.classList.toggle('on', on)));
  toast(`${recs.length} ${on ? 'marcadas como favoritas' : 'quitadas de favoritas'}.`, 'ok');
  if (!on && $('#only-favs').checked) renderGallery();
}
/** Delete the selected records from the history after confirming (files in outputs/ stay). */
async function bulkDelete() {
  const ids = [...GSEL.ids];
  if (!ids.length) return;
  if (!confirm(`¿Borrar ${ids.length} ${ids.length === 1 ? 'imagen' : 'imágenes'} del historial?\n\nLos archivos en outputs/ se mantienen. No se puede deshacer.`)) return;
  await DB.delMany(ids);
  ids.forEach(forgetRecord);
  setSelecting(false);
  toast(`${ids.length} borradas del historial.`, 'ok');
  renderGallery();
}
/** Wire the filter bar and the selection bar (called once from bindGlobal). */
function bindGallery() {
  // Kind chips are generated from KIND_FILTERS; counts are filled by buildFacets().
  $('#gf-kinds').replaceChildren(...KIND_FILTERS.map((k) => { const b = el('button', 'chip', esc(KIND_LABEL[k])); b.type = 'button'; b.dataset.kind = k; return b; }));
  const changed = () => { saveGF(); renderGallery(); };
  let qTimer = 0;
  $('#gf-q').oninput = (e) => { clearTimeout(qTimer); qTimer = setTimeout(() => { GF.q = e.target.value; renderGallery(); }, 200); };
  $('#gf-model').onchange = (e) => { GF.model = e.target.value; changed(); };
  $('#gf-lora').onchange = (e) => { GF.lora = e.target.value; changed(); };
  $('#gf-tag').onchange = (e) => { GF.tag = e.target.value; changed(); };
  $$('#gf-origin .chip').forEach((b) => b.onclick = () => { GF.origin = b.dataset.v; changed(); });
  $$('#gf-date .chip').forEach((b) => b.onclick = () => { GF.date = b.dataset.v; changed(); });
  $$('#gf-kinds .chip').forEach((b) => b.onclick = () => {
    const k = b.dataset.kind;
    GF.kinds = GF.kinds.includes(k) ? GF.kinds.filter((x) => x !== k) : [...GF.kinds, k];
    changed();
  });
  $('#gf-clear').onclick = () => { Object.assign(GF, GF_DEFAULT, { kinds: [] }); changed(); };
  $('#gallery').addEventListener('click', onGalleryClickSelecting, { capture: true });
  $('#gsel-toggle').onclick = () => setSelecting(!GSEL.on);
  $('#sel-all').onclick = () => { GV.list.forEach((r) => setCardSel(r.id, true)); updateSelBar(); };
  $('#sel-none').onclick = () => { [...GSEL.ids].forEach((id) => setCardSel(id, false)); GSEL.last = -1; updateSelBar(); };
  $('#sel-compare').onclick = compareSelected;
  $('#sel-fav').onclick = () => bulkFav(true);
  $('#sel-unfav').onclick = () => bulkFav(false);
  $('#sel-delete').onclick = bulkDelete;
  $('#sel-tag-add').onclick = () => bulkTags(true);
  $('#sel-tag-del').onclick = () => bulkTags(false);
  $('#sel-tag-in').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); bulkTags(true); } };
  // Datalist for #gen-tags before Creaciones is ever opened.
  DB.all().then((all) => { const m = new Map(); all.forEach((r) => tagsOf(r).forEach((t) => m.set(t, (m.get(t) || 0) + 1))); fillTagList(m); }).catch(() => {});
  $('#sel-cancel').onclick = () => setSelecting(false);
  syncFilterUI();
}
async function handleUpload(file) {
  if (!file) return;
  const blob = file.slice(0, file.size, file.type);
  const { w, h } = await imgSize(blob);
  const parsed = await readImageInfo(blob);
  const cfg = parsed ? infotextToSettings(parsed) : {};
  const params = { ...DEFAULTS, prompt: '', loras: [], width: w, height: h, ...snapshot(cfg) };
  const r = { id: uid(), created: Date.now(), kind: 'upload', blob, w, h, seed: cfg.seed ?? -1, model: cfg.checkpoint || S.model, vae: cfg.vae || S.st.vae, infotext: parsed?.raw || '', params, fav: false, tags: infotextTags(parsed?.raw) };
  await DB.put(r);
  await renderGallery();
  openLightbox([r], 0);
}

/* ======================================================================= API inbox */
/**
 * Import images generated through the API by other clients (the forge-imagen skill, another AI,
 * scripts) into "Mis creaciones".
 *
 * Backend: scripts/inbox.py writes every API job's images to extensions/sd-studio/inbox/ during
 * postprocess, before the HTTP response is built, so images whose client died are kept too.
 * Studio itself generates through the API, so its own images land there as well: an item whose
 * infotext already exists in IndexedDB is only acknowledged (deleted), not imported again.
 *
 * Race: the file appears before Studio receives its own response. While a Studio job is queued or
 * running, files younger than INBOX_GRACE_MS are left for a later poll, when the record exists.
 * Every processed name is acknowledged so the server deletes it.
 * @returns {Promise<number>} images added to the gallery
 */
const INBOX_GRACE_MS = 30000;
/**
 * Reference map of an API image (scripts/inbox.py saves it next to the PNG when the job used ControlNet). Type '3d'
 * comes in the record format of ref3dSnapshot (so "Reusar parámetros" and Editar zona → "Mantener pose" work on API
 * images too); any other type (anima-poses sends lineart / PiDi maps) in the format of refmapSnapshot.
 * The 3D scene JSON does not travel through the API: scene stays null ("Escena 3D" cannot reopen it).
 * @param {string} name  inbox PNG name
 * @returns {Promise<object|null>}
 */
async function inboxRef3d(name) {
  try {
    const resp = await fetch('/studio/api/inbox/ref3d?name=' + encodeURIComponent(name));
    if (!resp.ok) return null;
    const j = await resp.json();
    if (!j?.map) return null;
    // Sidecars written before 2026-12-15 have no type: they only existed for Maniquí 3D.
    const type = CN_TYPES[j.type] ? j.type : (j.type ? 'lineart' : '3d');
    if (type !== '3d') {
      // refmap record (see refmapSnapshot); weight / end as the API job sent them (anima-poses: 0.6 / 0.2).
      return { type, map: await dataURLToBlob(j.map), weight: j.weight ?? CN_TYPES[type].weight,
        end: j.end ?? CN_TYPES[type].end, src: 'API' + (j.model ? ' · ' + j.model : '') };
    }
    return { type, map: await dataURLToBlob(j.map), regional: j.regional ? await dataURLToBlob(j.regional) : null,
      scene: null, src: 'API', weight: j.weight ?? CN_TYPES['3d'].weight, cnRegional: !!j.regional };
  } catch { return null; }
}
let inboxBusy = false;
async function importInbox() {
  if (inboxBusy || !S.apiOk) return 0;
  inboxBusy = true;
  let added = 0;
  try {
    const items = await api('/studio/api/inbox');
    if (!Array.isArray(items) || !items.length) return 0;
    const busy = !!(S.running || S.queue.length);
    const known = new Set((await DB.all()).map((r) => r.infotext).filter(Boolean));
    const done = [];
    for (const it of items) {
      if (busy && Date.now() - it.created < INBOX_GRACE_MS) continue;
      try {
        const resp = await fetch('/studio/api/inbox/file?name=' + encodeURIComponent(it.name));
        if (resp.status === 404) { done.push(it.name); continue; }
        if (!resp.ok) continue;
        const blob = await resp.blob();
        const parsed = await readImageInfo(blob);
        const infotext = parsed?.raw || '';
        if (infotext && known.has(infotext)) { done.push(it.name); continue; }
        const { w, h } = await imgSize(blob);
        const cfg = parsed ? infotextToSettings(parsed) : {};
        const params = { ...DEFAULTS, prompt: '', loras: [], width: w, height: h, ...snapshot(cfg) };
        const ref = it.ref3d ? await inboxRef3d(it.name) : null;
        // inbox.py saves any ControlNet map (type '3d', 'lineart', 'pose'...): 3D goes to ref3d, the rest to refmap.
        const ref3d = ref && ref.type === '3d' ? ref : null, refmap = ref && ref.type !== '3d' ? ref : null;
        await DB.put({ id: uid(), created: it.created, kind: 'api', blob, w, h, seed: cfg.seed ?? -1, model: cfg.checkpoint || S.model, vae: cfg.vae || 'Automatic', infotext, params, parent: null, fav: false, ref3d, refmap, tags: infotextTags(infotext) });
        if (infotext) known.add(infotext);
        done.push(it.name); added++;
      } catch (e) { console.warn('inbox import', it.name, e); }
    }
    if (done.length) await api('/studio/api/inbox/ack', { names: done });
    if (added) {
      toast(added === 1 ? '1 imagen nueva por API en Creaciones' : `${added} imágenes nuevas por API en Creaciones`, 'ok');
      if ($('#view-gallery')?.classList.contains('active')) renderGallery();
    }
  } catch { /* server without the inbox routes or offline: retry on next poll */ }
  finally { inboxBusy = false; }
  return added;
}

/* ======================================================================= configs (server-side presets) */
const CONFIG_KEYS = ['prompt', 'negative', 'aspect', 'width', 'height', 'quality', 'count', 'seed', 'sampler', 'scheduler', 'steps', 'cfg', 'clip', 'hires', 'hrScale', 'hrDenoise', 'hrSteps', 'hrUpscaler', 'adetailer', 'adDenoise', 'adConfidence', 'subseed', 'subseedStrength', 'loras', 'vae', 'couple'];
function snapshot(src) { const o = {}; CONFIG_KEYS.forEach((k) => { if (src[k] !== undefined) o[k] = JSON.parse(JSON.stringify(src[k])); }); return o; }

/** Apply saved settings; optionally switch checkpoint/VAE when they differ. */
/**
 * Load only the prompt and negative prompt into Generate.
 * Model, size, sampler, steps, CFG, seed and LoRAs keep their current values.
 * @param {string} prompt  positive prompt (LoRA tags already stripped)
 * @param {string} [negative]  negative prompt; left unchanged when undefined
 * @param {object} [couple]  "Personajes por zona" of that prompt; turned off when missing
 */
function applyPromptOnly(prompt, negative, couple) {
  S.st.prompt = prompt || '';
  setCouple(couple);
  if (negative !== undefined) S.st.negative = negative;
  syncUI(); persist(); showView('generate');
  toast('Prompt cargado (ajustes sin cambios).', 'ok');
}
/** Load the regions of a prompt/config; without them (older configs) the block is turned off, texts kept. */
function setCouple(couple) {
  S.st.couple = couple ? JSON.parse(JSON.stringify(couple)) : { ...coupleState(), on: false };
}
async function applySettings(cfg, switchModel) {
  const snap = snapshot(cfg);
  setCouple(snap.couple); delete snap.couple;
  if (cfg.coupleUnread) toast('La imagen usa zonas libres de Forge Couple: se cargó el prompt completo, sin zonas.');
  if (snap.seed === undefined) snap.seed = -1;
  Object.assign(S.st, snap);
  if (!ASPECTS.some((a) => a.id === S.st.aspect && (a.id === 'custom' || (a.w === S.st.width && a.h === S.st.height)))) {
    const match = ASPECTS.find((a) => a.w === S.st.width && a.h === S.st.height); S.st.aspect = match ? match.id : 'custom';
  }
  const missing = S.st.loras.filter((l) => !S.loras.some((x) => x.name === l.name));
  if (missing.length) toast('LoRAs no encontradas: ' + missing.map((l) => l.name).join(', '), 'err');
  S.st.loras = S.st.loras.filter((l) => !missing.includes(l));
  if (snap.vae !== undefined) {
    const vae = resolveVae(snap.vae);
    if (!vae) toast('VAE no encontrado: ' + snap.vae, 'err');
    S.st.vae = vae || 'Automatic';
  }
  syncUI(); persist(); renderModelCard(); renderModelsPage();
  if (switchModel) {
    if (cfg.checkpoint && cfg.checkpoint !== S.model) {
      const m = S.models.find((x) => x.title === cfg.checkpoint || shortName(x.title) === shortName(cfg.checkpoint));
      if (m) await setCheckpoint(m.title); else toast('Modelo no encontrado: ' + shortName(cfg.checkpoint), 'err');
    }
  }
}

async function smallThumb(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const k = 320 / Math.max(img.width, img.height);
    const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.82);
  } finally { URL.revokeObjectURL(url); }
}

function askName(title, value, checkLabel) {
  return new Promise((resolve) => {
    const d = $('#dialog'); d.hidden = false;
    $('#dialog-title').textContent = title;
    const inp = $('#dialog-input'); inp.value = value || '';
    $('#dialog-check-wrap').hidden = !checkLabel; $('#dialog-check').checked = false; $('#dialog-check-label').textContent = checkLabel || '';
    const done = (v) => { d.hidden = true; $('#dialog-ok').onclick = null; inp.onkeydown = null; d.onclose = null; resolve(v); };
    $('#dialog-ok').onclick = () => done({ value: inp.value.trim(), checked: $('#dialog-check').checked });
    inp.onkeydown = (e) => { if (e.key === 'Enter') $('#dialog-ok').click(); if (e.key === 'Escape') done(null); };
    d.onclose = () => done(null);
    setTimeout(() => { inp.focus(); inp.select(); }, 30);
  });
}

function saveCurrentConfig() { saveConfig({ ...S.st, checkpoint: S.model }, S.lastRecord); }
async function saveConfig(src, rec) {
  const suggestion = (src.prompt || '').split(',')[0].slice(0, 40);
  const ans = await askName('Guardar config', suggestion, src.seed >= 0 ? `Incluir seed (${src.seed})` : '');
  if (!ans || !ans.value) return;
  const settings = { ...snapshot(src), checkpoint: src.checkpoint, vae: src.vae };
  if (!ans.checked) settings.seed = -1;
  try {
    await api('/studio/api/presets', { name: ans.value, settings, thumb: rec ? await smallThumb(rec.blob) : null });
    toast('Config guardada: ' + ans.value, 'ok');
    if ($('#view-configs').classList.contains('active')) renderConfigs();
  } catch (e) { toast('No se pudo guardar: ' + e.message, 'err'); }
}

async function renderConfigs() {
  let items = [];
  try { items = await api('/studio/api/presets'); } catch (e) { toast('No se pudieron leer configs: ' + e.message, 'err'); }
  const g = $('#config-grid'); g.innerHTML = '';
  $('#configs-empty').hidden = items.length > 0;
  items.forEach((p) => {
    const s = p.settings || {};
    const card = el('div', 'm-card');
    const cover = el('div', 'cover', esc((p.name || '?').slice(0, 1).toUpperCase()));
    if (p.thumb) cover.style.backgroundImage = `url("${p.thumb}")`, cover.textContent = '';
    card.append(cover);
    const sub = [shortName(s.checkpoint), s.width && `${s.width}×${s.height}`, (s.loras || []).length && `${s.loras.length} LoRA`].filter(Boolean).join(' · ');
    const body = el('div', 'body', `<div class="title">${esc(p.name)}</div><div class="sub">${esc(sub)}</div><div class="sub" style="opacity:.7">${esc((s.prompt || '').slice(0, 90))}</div>`);
    const row = el('div', 'row');
    const mk = (label, fn, cls = 'ghost-btn') => { const b = el('button', cls, label); b.type = 'button'; b.onclick = fn; row.append(b); return b; };
    mk('Cargar', async () => { await applySettings(s, true); showView('generate'); toast('Config cargada: ' + p.name, 'ok'); });
    mk(icon('bookmark'), async () => {
      const ans = await askName('Renombrar', p.name); if (!ans || !ans.value) return;
      await api('/studio/api/presets', { ...p, name: ans.value }); renderConfigs();
    }).title = 'Renombrar';
    mk(icon('trash'), async () => {
      if (!confirm(`¿Borrar la config "${p.name}"?`)) return;
      await api('/studio/api/presets/' + encodeURIComponent(p.id), undefined, 'DELETE'); renderConfigs();
    }).title = 'Borrar';
    $$('button', row).slice(1).forEach((b) => { b.style.flex = 'none'; b.style.width = '36px'; });
    body.append(row); card.append(body); g.append(card);
  });
}
async function exportConfigs() {
  const items = await api('/studio/api/presets');
  const a = el('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(items, null, 2)], { type: 'application/json' }));
  a.download = 'studio-configs.json'; a.click();
}
async function importConfigs(file) {
  if (!file) return;
  try {
    const items = JSON.parse(await file.text());
    if (!Array.isArray(items)) throw new Error('formato inválido');
    for (const p of items) if (p && p.name && p.settings) await api('/studio/api/presets', { id: p.id, name: p.name, settings: p.settings, thumb: p.thumb || null });
    toast(`${items.length} configs importadas.`, 'ok'); renderConfigs();
  } catch (e) { toast('Import falló: ' + e.message, 'err'); }
}

/* ======================================================================= infotext (PNG Info) */
const LORA_RE = /<lora:([^:>]+):([\d.\-]+)(?::[^>]*)?>/g;

/** Parse an A1111-style "parameters" text into { prompt, negative, params{Key: value}, raw }. */
function parseInfotext(text) {
  if (!text || !text.trim()) return null;
  const lines = text.trim().split(/\r?\n/);
  const params = {};
  const last = lines[lines.length - 1];
  if (/(^|,\s*)Steps: /.test(last)) {
    lines.pop();
    for (const m of last.matchAll(/\s*([^,:"]+?):\s*("(?:\\.|[^\\"])*"|[^,]*)(?:,|$)/g)) {
      let v = m[2].trim();
      if (v.startsWith('"')) { try { v = JSON.parse(v); } catch { /* keep raw */ } }
      params[m[1].trim()] = v;
    }
  }
  const pos = [], neg = []; let inNeg = false;
  lines.forEach((l) => {
    if (l.startsWith('Negative prompt:')) { inNeg = true; l = l.slice(16).trim(); }
    (inNeg ? neg : pos).push(l);
  });
  return { prompt: pos.join('\n').trim(), negative: neg.join('\n').trim(), params, raw: text };
}

/**
 * Rebuild "LoRAs por zona" from the ADetailer fields of an infotext.
 * Each unit's "ADetailer prompt{suffix}" is scanned for <lora:> tags; the unit's model (and
 * classes) gives the zone. A LoRA also present in the main prompt becomes "+ global" (both),
 * otherwise it is added in "only" mode. With a single LoRA in the unit, the leftover text
 * (minus [PROMPT] and the fixed hand prompt) is restored as its trigger (autoTrig).
 * @param {object} P  infotext params
 * @param {string[]} suffixes  ADetailer unit suffixes ('', ' 2nd', ...)
 * @param {object[]} loras  cfg.loras from the main prompt (mutated)
 */
function infotextZoneLoras(P, suffixes, loras) {
  suffixes.forEach((s) => {
    const model = P['ADetailer model' + s], prompt = P['ADetailer prompt' + s];
    if (!model || !prompt) return;
    const found = [...String(prompt).matchAll(LORA_RE)];
    if (!found.length) return;
    const zone = Object.keys(LORA_ZONES).find((k) => LORA_ZONES[k].model === model) || 'model:' + model;
    const rest = String(prompt).replace(LORA_RE, '').replace('[PROMPT]', '')
      .replace('detailed hand, five fingers, detailed fingers, correct hand anatomy', '')
      .split(',').map((x) => x.trim()).filter(Boolean).join(', ');
    found.forEach((m) => {
      let item = loras.find((l) => l.name === m[1]);
      // Personajes por zona: these prompts repeat the global <lora> tags once per person (coupleAdPrompt).
      if (item && P.forge_couple) return;
      if (item) item.zoneMode = 'both';
      else { item = { name: m[1], weight: +m[2], zoneMode: 'only' }; loras.push(item); }
      item.zone = zone;
      if (zone === 'free') item.zoneClass = P['ADetailer model classes' + s] || '';
      if (found.length === 1 && rest && item.zoneMode === 'only') item.autoTrig = rest;
    });
  });
}
/** Convert parsed infotext into Studio settings (+ checkpoint / vae for applySettings). */
function infotextToSettings(parsed) {
  const P = parsed.params || {};
  const n = (k) => { const v = parseFloat(P[k]); return Number.isFinite(v) ? v : undefined; };
  const cfg = {
    prompt: parsed.prompt.replace(LORA_RE, '').replace(/\s+,/g, ',').replace(/,\s*,/g, ',').replace(/[ \t]{2,}/g, ' ').replace(/[ \t]+\n/g, '\n').trim().replace(/,$/, ''),
    negative: parsed.negative,
    loras: [...parsed.prompt.matchAll(LORA_RE)].map((m) => ({ name: m[1], weight: +m[2] })),
  };
  if (P.forge_couple === 'True') { const c = coupleFromInfotext(P, cfg.prompt); if (c) Object.assign(cfg, c); else cfg.coupleUnread = true; }
  if (P['Anima separation regions']) { const c = sepFromInfotext(P); if (c) Object.assign(cfg, c); }
  const set = (key, v) => { if (v !== undefined && v !== '') cfg[key] = v; };
  set('steps', n('Steps')); set('cfg', n('CFG scale')); set('seed', n('Seed'));
  cfg.clip = n('Clip skip') ?? 1; // A1111 omits Clip skip when it is 1
  if (P.Sampler) {
    let sm = P.Sampler, sch = P['Schedule type'];
    if (!sch && / Karras$/.test(sm)) { sm = sm.replace(/ Karras$/, ''); sch = 'Karras'; }
    cfg.sampler = sm; if (sch) cfg.scheduler = sch;
  }
  if (P.Size) { const [w, h] = String(P.Size).split('x').map(Number); if (w && h) { cfg.width = w; cfg.height = h; } }
  cfg.hires = P['Hires upscale'] !== undefined || P['Hires upscaler'] !== undefined;
  if (cfg.hires) { set('hrScale', n('Hires upscale')); set('hrUpscaler', P['Hires upscaler']); set('hrSteps', n('Hires steps')); set('hrDenoise', n('Denoising strength')); }
  set('subseed', n('Variation seed')); cfg.subseedStrength = n('Variation seed strength') ?? 0;
  const adSuffixes = ['', ' 2nd', ' 3rd', ' 4th'];
  const adModels = adSuffixes.map((s) => P['ADetailer model' + s]).filter(Boolean);
  // Face fix = face + hand units (zone LoRAs alone can create just one of them).
  cfg.adetailer = adModels.includes(LORA_ZONES.face.model) && adModels.includes(LORA_ZONES.hands.model);
  infotextZoneLoras(P, adSuffixes, cfg.loras);
  set('adDenoise', n('ADetailer denoising strength')); set('adConfidence', n('ADetailer confidence'));
  cfg.quality = Object.keys(QUALITY).find((q) => QUALITY[q].steps === cfg.steps && QUALITY[q].hires === cfg.hires && QUALITY[q].adetailer === cfg.adetailer) || 'custom';
  if (P.Model) cfg.checkpoint = P.Model;
  if (P.VAE) cfg.vae = P.VAE;
  return cfg;
}

const latin1 = (b) => new TextDecoder('latin1').decode(b);
async function inflate(bytes) {
  const ds = new DecompressionStream('deflate');
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(ds)).arrayBuffer());
}
/** Read the "parameters" text chunk straight from PNG bytes (works offline). */
async function readPngText(blob) {
  const buf = new Uint8Array(await blob.arrayBuffer());
  if (buf.length < 16 || buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) return '';
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const found = {}; let o = 8;
  while (o + 8 <= buf.length) {
    const len = dv.getUint32(o); const type = String.fromCharCode(...buf.subarray(o + 4, o + 8));
    const data = buf.subarray(o + 8, o + 8 + len);
    if (type === 'tEXt' || type === 'zTXt' || type === 'iTXt') {
      const z = data.indexOf(0); const key = latin1(data.subarray(0, z));
      try {
        if (type === 'tEXt') found[key] = latin1(data.subarray(z + 1));
        else if (type === 'zTXt') found[key] = latin1(await inflate(data.subarray(z + 2)));
        else {
          const comp = data[z + 1]; let q = data.indexOf(0, z + 3) + 1; q = data.indexOf(0, q) + 1;
          let bytes = data.subarray(q); if (comp) bytes = await inflate(bytes);
          found[key] = new TextDecoder().decode(bytes);
        }
      } catch { /* unreadable chunk */ }
    }
    if (type === 'IEND') break;
    o += 12 + len;
  }
  return found.parameters || '';
}
/**
 * Generation parameters of an image, or null.
 * PNG: read locally from text chunks only. Asking the server about a PNG without text would only
 * add its "stealth" pixel scan, which is slow, blocks the server's GIL and stalls running generations.
 * Other formats (JPEG/WebP): ask the server, which reads EXIF.
 */
async function readImageInfo(blob) {
  let text = '';
  try { text = await readPngText(blob); } catch { /* not png */ }
  const sig = new Uint8Array(await blob.slice(0, 8).arrayBuffer());
  const isPng = sig[0] === 0x89 && sig[1] === 0x50 && sig[2] === 0x4e && sig[3] === 0x47;
  if (!text && !isPng && S.apiOk) { try { text = (await api('/sdapi/v1/png-info', { image: await blobToDataURL(blob) })).info || ''; } catch { /* no info */ } }
  return parseInfotext(text);
}

function copyText(text, msg = 'Copiado') {
  const done = () => toast(msg, 'ok');
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done, fallback); else fallback();
  function fallback() {
    const ta = el('textarea'); ta.value = text; ta.style.cssText = 'position:fixed;opacity:0'; document.body.append(ta); ta.select();
    try { document.execCommand('copy'); done(); } catch { toast('No se pudo copiar', 'err'); } ta.remove();
  }
}

const PARAM_ROWS = [
  ['Seed', 'Seed'], ['Tamaño', 'Size'], ['Pasos', 'Steps'], ['Sampler', 'Sampler'], ['Scheduler', 'Schedule type'], ['CFG', 'CFG scale'],
  ['Modelo', 'Model'], ['Hash modelo', 'Model hash'], ['VAE', 'VAE'], ['Clip skip', 'Clip skip'], ['Denoise', 'Denoising strength'],
  ['Hires escala', 'Hires upscale'], ['Hires upscaler', 'Hires upscaler'], ['Hires pasos', 'Hires steps'],
  ['Seed variación', 'Variation seed'], ['Fuerza variación', 'Variation seed strength'],
  ['ADetailer', 'ADetailer model'], ['ADetailer 2', 'ADetailer model 2nd'], ['ADetailer 3', 'ADetailer model 3rd'], ['ADetailer 4', 'ADetailer model 4th'], ['ADetailer fuerza', 'ADetailer denoising strength'],
];
/** Render the important generation parameters (with copy buttons) into a <dl class="params">. */
function renderParams(dl, parsed, rec) {
  dl.innerHTML = '';
  const add = (label, value, cls = '') => {
    if (value === undefined || value === null || value === '') return;
    const big = cls === 'big';
    dl.append(el('dt', big ? 'big' : '', esc(label)));
    const dd = el('dd', cls); dd.textContent = value; dl.append(dd);
    const cp = el('button', 'cp', icon('copy')); cp.type = 'button'; cp.title = 'Copiar'; cp.onclick = () => copyText(String(value), label + ' copiado'); dl.append(cp);
  };
  if (rec) add('Tipo', KIND_LABEL[rec.kind] || rec.kind);
  if (rec?.w) add('Resultado', `${rec.w} × ${rec.h}`);
  if (rec?.pose) add('Pose', poseLabel(rec.pose));
  const P = parsed?.params || {};
  if (Object.keys(P).length) {
    PARAM_ROWS.forEach(([label, key]) => add(label, P[key], key === 'Seed' ? 'seed' : ''));
  } else if (rec?.params && rec.kind === 'video') {
    // Video snapshot keeps its own vid* settings (VID_DEFAULTS); the image fields would be misleading.
    const st = rec.params;
    add('Seed', st.vidSeed >= 0 ? st.vidSeed : 'Aleatoria', 'seed');
    if (st.width && st.height) add('Tamaño', `${st.width} × ${st.height}`);
    add('Frames', st.vidFrames && vidRealFrames(st.vidFrames));
    add('Pasos', st.vidSteps); add('CFG', st.vidCfg); add('Shift', st.vidShift);
    add('Prompt', st.vidPrompt, 'big'); add('Negativo', st.vidNegative, 'big');
    if (rec.created) add(rec.pending ? 'En cola desde' : 'Fecha', new Date(rec.created).toLocaleString());
    return;
  } else if (rec?.params) {
    // No infotext (pending slot of the Sesión feed, or an old record): rebuild from the settings
    // snapshot the job was queued with, so what was asked for can be checked before it finishes.
    const st = rec.params;
    add('Seed', rec.seed >= 0 ? rec.seed : (rec.pending ? 'Aleatoria' : undefined), 'seed');
    if (st.width && st.height) add('Tamaño', `${st.width} × ${st.height}`);
    add('Modelo', shortName(rec.model || ''));
    if (rec.pending || (rec.vae && rec.vae !== 'Automatic')) add('VAE', rec.vae || st.vae);
    if (st.steps) { add('Pasos', st.steps); add('Sampler', st.sampler); add('Scheduler', st.scheduler); add('CFG', st.cfg); }
    add('Clip skip', st.clip);
    if (rec.kind === 'img2img') add('Denoise', st.baseDenoise);
    if (rec.kind === 'txt2img' && st.hires) add('Hires', `x${st.hrScale} · denoise ${st.hrDenoise} · ${st.hrSteps} pasos`);
    if (st.subseedStrength > 0) { add('Seed variación', st.subseed >= 0 ? st.subseed : 'Aleatoria'); add('Fuerza variación', st.subseedStrength); }
    if (st.adetailer) add('ADetailer', `Sí · fuerza ${st.adDenoise}`);
    if (st.pose) add('Referencia', CN_TYPES[st.cnType]?.label || 'Sí');
  }
  const prompt = parsed ? parsed.prompt : rec?.params?.prompt;
  // Snapshot LoRAs: name (weight), plus its ADetailer zone when it has one; weight 0 = off.
  const snapLora = (l) => `${loraLabel(l.name)} (${l.weight})` + (loraZone(l) !== 'all' ? ` → ${tr(zoneLabel(loraZone(l), l.zoneClass))}` : '');
  const loras = parsed ? [...parsed.prompt.matchAll(LORA_RE)].map((m) => `${loraLabel(m[1])} (${m[2]})`) : (rec?.params?.loras || []).filter((l) => l.weight !== 0).map(snapLora);
  if (loras.length) add('LoRAs', loras.join(', '));
  add('Prompt', prompt, 'big');
  // Personajes por zona: one line per region (the scene prompt above is common to all).
  if (!parsed && rec?.params?.couple?.on) rec.params.couple.regions.forEach((rg, i) => add(`Zona ${i + 1}`, rg.prompt, 'big'));
  add('Negativo', parsed ? parsed.negative : rec?.params?.negative, 'big');
  if (rec) addRefMap(dl, rec);
  if (rec && !rec.pending && rec.id) addTagsRow(dl, rec);
  if (rec) add(rec.pending ? 'En cola desde' : 'Fecha', new Date(rec.created).toLocaleString());
  if (!dl.children.length) dl.append(el('dd', 'muted', 'Sin parámetros guardados.'));
}
/**
 * "Mapa de referencia" row of the image details: thumbnail of the control map the image was made with (record field
 * refmap, or ref3d for Maniquí 3D) plus type and strength; click opens the map full size in a new tab.
 * Records from before 2026-12-15 (or without a Referencia) have none and get no row.
 * @param {HTMLElement} dl  details list being filled by renderParams
 * @param {object} rec  record of "Mis creaciones" / Sesión
 */
function addRefMap(dl, rec) {
  const f = rec.refmap || rec.ref3d;
  if (!(f?.map instanceof Blob)) return;
  const type = rec.refmap ? rec.refmap.type : '3d';
  const label = tr(CN_TYPES[type]?.label || 'Referencia');
  dl.append(el('dt', '', esc(tr('Mapa de referencia'))));
  const dd = el('dd', 'refmap');
  // One object URL at a time: the details panel is repainted on every image change.
  if (addRefMap.url) URL.revokeObjectURL(addRefMap.url);
  const url = addRefMap.url = URL.createObjectURL(f.map);
  const img = Object.assign(document.createElement('img'), { src: url, alt: label, title: tr('Abrir el mapa') });
  img.onclick = () => window.open(url, '_blank');
  const txt = document.createElement('small');
  txt.textContent = label + (f.weight != null ? ` · ${f.weight}` : '') + (f.end != null && rec.refmap ? ` · ${tr('fin')} ${f.end}` : '');
  dd.append(img, txt); dl.append(dd);
}

/* ======================================================================= video (Wan 2.2 I2V, Forge Neo) */
/*
 * How it runs on Forge Neo (no Neo code changes):
 * - I2V is a plain /sdapi/v1/img2img call with batch_size = frames (Neo rounds to 4k+1) and
 *   denoising 1.0; Neo builds the I2V conditioning from the init image.
 * - SINGLE-MODEL mode: only the Wan 2.2 LOW-noise checkpoint + its lightx2v LoRA run all steps.
 *   The official high→low pair (Neo Refiner: top-level refiner_checkpoint / refiner_switch_at; the
 *   alwayson_scripts.Refiner form is ignored by the API because its setup is UI-only) needs ~26-30 GB
 *   of RAM in Neo and crashed on this 39 GB machine with the usual apps open.
 * - Shift is sent as distilled_cfg_scale (Neo relabels that slider "Shift" for Wan).
 * - Neo writes the MP4 itself (ffmpeg, 16 fps) but the API never returns its path, so the frames are
 *   not sent back (send_images:false) and /studio/api/video/latest fetches the file afterwards.
 */
const r16 = (n) => Math.max(256, Math.round(n / 16) * 16);
const VID_MISSING_LABEL = {
  'forge-neo': 'Forge Neo (reForge no soporta Wan)',
  low: 'modelo Wan 2.2 I2V low-noise → models/Stable-diffusion',
  te: 'text encoder umt5_xxl → models/text_encoder',
  vae: 'wan_2.1_vae → models/VAE',
};

/** Output size: start image aspect kept, scaled to the chosen resolution's pixel area, multiples of 16. */
function vidSize(st = S.st) {
  const area = VID_RES[st.vidRes] || VID_RES[480];
  const b = S.vidBase || { w: 480, h: 832 };
  const k = Math.sqrt(area / (b.w * b.h));
  return [r16(b.w * k), r16(b.h * k)];
}
/** Frames Neo will actually render (batch_size rounded down to 4k+1). */
const vidRealFrames = (f) => Math.floor((f - 1) / 4) * 4 + 1;

async function loadVideoModels() {
  try { S.vidModels = await api('/studio/api/video-models'); } catch { S.vidModels = null; }
  renderVidMissing();
  return S.vidModels;
}
function renderVidMissing() {
  const box = $('#vid-missing'); const vm = S.vidModels;
  let html = '';
  if (S.apiOk && !S.neo) html = '<b>El video necesita Forge Neo.</b> Este server es reForge.';
  else if (vm && !vm.ok) html = '<b>Faltan archivos para video:</b><br>' + vm.missing.map((k) => '• ' + esc(VID_MISSING_LABEL[k] || k)).join('<br>') + '<br>Después pulsa Refrescar en Modelos.';
  else if (vm && !vm.lora_low) html = 'No se encontró la LoRA rápida lightx2v (I2V low_noise). Sin ella usa ~20 pasos y CFG 3.5 en Avanzado.';
  box.innerHTML = html; box.hidden = !html;
}

async function setVidBase(blob, src) {
  const [dataURL, size] = await Promise.all([blobToDataURL(blob), imgSize(blob)]);
  if (!size.w) { toast('No se pudo leer la imagen.', 'err'); return; }
  if (S.vidBase?.url) URL.revokeObjectURL(S.vidBase.url);
  S.vidBase = { blob, dataURL, w: size.w, h: size.h, src, url: URL.createObjectURL(blob) };
  closeLightbox(); $('#picker').hidden = true;
  showView('video'); syncVideoUI();
}
function clearVidBase() { if (S.vidBase?.url) URL.revokeObjectURL(S.vidBase.url); S.vidBase = null; syncVideoUI(); }

function syncVideoUI() {
  const st = S.st, b = S.vidBase;
  if (document.activeElement !== $('#vid-prompt')) $('#vid-prompt').value = st.vidPrompt;
  if (document.activeElement !== $('#vid-negative')) $('#vid-negative').value = st.vidNegative;
  $$('#vid-frames button').forEach((x) => x.classList.toggle('active', +x.dataset.f === +st.vidFrames));
  $$('#vid-res .chip').forEach((c) => c.classList.toggle('active', +c.dataset.v === +st.vidRes));
  setRange('vid-steps', st.vidSteps); setRange('vid-shift', st.vidShift);
  setRange('vid-lora', st.vidLora); setRange('vid-cfg', st.vidCfg);
  $('#vid-seed').value = st.vidSeed >= 0 ? st.vidSeed : '';
  const [w, h] = vidSize(st);
  $('#vid-size-label').textContent = b ? `${w}×${h}` : '';
  $('#vid-dur-hint').textContent = `${VID_FPS} fps`;
  $('#vid-drop').hidden = !!b; $('#vid-pick').hidden = !!b; $('#vid-set').hidden = !b;
  if (b) {
    if ($('#vid-img').getAttribute('src') !== b.url) $('#vid-img').src = b.url;
    $('#vid-dims').textContent = `${b.w} × ${b.h}`;
    $('#vid-src').textContent = b.src;
  }
  renderVidMissing();
}

function bindVideo() {
  const drop = $('#vid-drop'), file = $('#vid-file');
  drop.onclick = () => file.click();
  drop.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } };
  file.onchange = (e) => { const f = e.target.files[0]; if (f) setVidBase(f, 'Subida: ' + f.name); e.target.value = ''; };
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, () => drop.classList.add('over')));
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  $('#vid-pick').onclick = () => openPicker('history', (b) => setVidBase(b, 'De mis creaciones'));
  $('#vid-change').onclick = () => file.click();
  $('#vid-clear').onclick = clearVidBase;
  $('#vid-prompt').addEventListener('input', (e) => { S.st.vidPrompt = e.target.value; persist(); });
  $('#vid-negative').addEventListener('input', (e) => { S.st.vidNegative = e.target.value; persist(); });
  $('#vid-prompt').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); generateVideo(); } });
  $$('#vid-frames button').forEach((b) => b.onclick = () => { S.st.vidFrames = +b.dataset.f; syncVideoUI(); persist(); });
  $$('#vid-res .chip').forEach((c) => c.onclick = () => { S.st.vidRes = +c.dataset.v; syncVideoUI(); persist(); });
  const num = (id, key) => $('#' + id).addEventListener('input', (e) => { S.st[key] = +e.target.value; paintRange(e.target); persist(); });
  num('vid-steps', 'vidSteps'); num('vid-shift', 'vidShift'); num('vid-lora', 'vidLora'); num('vid-cfg', 'vidCfg');
  $('#vid-seed').addEventListener('change', (e) => { const v = parseInt(e.target.value, 10); S.st.vidSeed = Number.isFinite(v) && v >= 0 ? v : -1; persist(); });
  $('#vid-seed-random').onclick = () => { S.st.vidSeed = -1; syncVideoUI(); persist(); };
  $('#vid-adv-reset').onclick = (e) => {
    e.preventDefault(); e.stopPropagation();
    const d = VID_DEFAULTS(); VID_ADV_KEYS.forEach((k) => { S.st[k] = d[k]; });
    syncVideoUI(); persist(); toast('Avanzado de video restablecido.');
  };
  $('#vid-generate').onclick = generateVideo;
}

/** Server-side checkpoint + VAE/TE modules (Neo). */
const serverModel = () => api('/studio/api/server-model');
/**
 * Before an image job: make the server load the image checkpoint with exactly the modules its
 * architecture needs (requiredModules): Qwen3 TE + VAE for Anima, none for SDXL. This also clears
 * what a video job left behind (Wan checkpoint, umt5 + Wan VAE) or another architecture's modules.
 * The swap itself happens lazily on the next generation. No-op on reForge.
 */
async function ensureImageModel() {
  if (!S.neo || !S.model) return;
  const srv = await serverModel().catch(() => null); if (!srv) return;
  const want = requiredModules().mods, have = srv.modules || [];
  // Anima 3.8B: the Qwen3.5 switch is a server setting of the forge-anima-3.8B extension (null = not installed)
  S.qwen35Ext = srv.qwen35_off !== null && srv.qwen35_off !== undefined;
  const off = usesQwen35() && !S.st.qwen35;
  if (S.qwen35Ext && srv.qwen35_off !== off) await api('/sdapi/v1/options', { anima38_qwen35_off: off });
  const same = want.length === have.length && want.every((m) => have.includes(m));
  if (srv.title === S.model && same) return;
  await api('/studio/api/switch-checkpoint', { title: S.model, modules: want });
}
/** Before a video job: load the Wan low-noise checkpoint with umt5 + Wan VAE (lazy, on next generation). */
async function ensureVideoModel(vm) {
  const srv = await serverModel().catch(() => null);
  const want = [vm.te, vm.vae];
  if (srv && srv.title === vm.low && want.every((m) => srv.modules.includes(m)) && srv.modules.length === want.length) return;
  await api('/studio/api/switch-checkpoint', { title: vm.low, modules: want, video: true });
}

async function generateVideo() {
  if (!S.apiOk) { toast('Sin conexión con la API.', 'err'); return; }
  if (!S.neo) { toast('El video necesita Forge Neo.', 'err'); return; }
  if (!S.vidBase) { toast('Elige la imagen inicial.', 'err'); return; }
  const vm = S.vidModels?.ok ? S.vidModels : await loadVideoModels();
  if (!vm?.ok) { toast('Faltan modelos de video (ver aviso).', 'err'); showView('video'); return; }
  const st = JSON.parse(JSON.stringify(S.st));
  const [w, h] = vidSize(st);
  const base = S.vidBase;
  const lora = vm.lora_low && st.vidLora > 0 ? `<lora:${vm.lora_low}:${st.vidLora}>` : '';
  const payload = {
    prompt: [st.vidPrompt.trim(), lora].filter(Boolean).join(' '), negative_prompt: st.vidNegative,
    sampler_name: 'Euler', scheduler: 'Simple', steps: st.vidSteps, cfg_scale: st.vidCfg, distilled_cfg_scale: st.vidShift,
    seed: st.vidSeed >= 0 ? st.vidSeed : -1, batch_size: st.vidFrames, n_iter: 1,
    width: w, height: h, init_images: [base.dataURL], denoising_strength: 1, resize_mode: 1,
    save_images: false, send_images: false,
  };
  let t0 = 0;
  const job = {
    kind: 'video', title: st.vidPrompt || 'Video', count: 1, ar: w / h,
    st: { ...st, width: w, height: h },
    exec: async () => { await ensureVideoModel(vm); t0 = Date.now() / 1000; return api('/sdapi/v1/img2img', payload); },
    collect: (res) => collectVideo(job, res, t0, base, vm),
  };
  showView('video');
  enqueue(job);
}

/** Turn a finished video job into one history record (mp4 blob + poster frame). */
async function collectVideo(job, res, t0, base, vm) {
  let info = {}; try { info = JSON.parse(res.info || '{}'); } catch { /* ignore */ }
  const resp = await fetch(`/studio/api/video/latest?after=${t0}`);
  if (!resp.ok) throw new Error('Neo no guardó ningún video (¿cancelado, o FFmpeg no está en el PATH?)');
  const blob = await resp.blob();
  const name = decodeURIComponent(resp.headers.get('X-Video-Name') || '');
  const poster = (await videoFrame(blob, false)) || base.blob;
  const seed = info.all_seeds?.[0] ?? info.seed ?? -1;
  const r = {
    id: uid(), created: Date.now(), kind: 'video', blob, poster, ext: (name.split('.').pop() || 'mp4').toLowerCase(),
    w: job.st.width, h: job.st.height, frames: vidRealFrames(job.st.vidFrames), seed,
    model: vm.low, vae: vm.vae, infotext: (info.infotexts || [])[0] || '', params: job.st, parent: null, fav: false,
    tags: job.tags || [],
  };
  await DB.put(r);
  return [r];
}

/**
 * Grab one frame of a video blob as an image.
 * @param {Blob} blob     video file
 * @param {boolean} atEnd last frame (PNG, to continue animating) instead of the first (JPEG poster)
 * @returns {Promise<Blob|null>} null if the browser cannot decode it within 8 s
 */
function videoFrame(blob, atEnd) {
  return new Promise((resolve) => {
    const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto';
    const url = URL.createObjectURL(blob); let done = false;
    const finish = (b) => { if (done) return; done = true; clearTimeout(timer); URL.revokeObjectURL(url); v.removeAttribute('src'); resolve(b); };
    const timer = setTimeout(() => finish(null), 8000);
    v.onloadedmetadata = () => { v.currentTime = atEnd ? Math.max(0, v.duration - 0.02) : 0.001; };
    v.onseeked = () => {
      const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight;
      c.getContext('2d').drawImage(v, 0, 0);
      c.toBlob((b) => finish(b), atEnd ? 'image/png' : 'image/jpeg', 0.9);
    };
    v.onerror = () => finish(null);
    v.src = url;
  });
}
/** Start a new video from the last frame of `r` (chain clips into a longer one). */
async function animateFromLastFrame(r) {
  const b = await videoFrame(r.blob, true);
  if (!b) { toast('No se pudo leer el último frame.', 'err'); return; }
  await setVidBase(b, 'Último frame de un video');
}
/** Load a video record's settings into the Video view; its first frame becomes the start image. */
async function reuseVideoParams(r) {
  const p = r.params || {};
  Object.keys(VID_DEFAULTS()).forEach((k) => { if (p[k] !== undefined) S.st[k] = p[k]; });
  persist();
  if (r.poster) await setVidBase(r.poster, 'Primer frame del video');
  else { showView('video'); syncVideoUI(); }
  toast('Parámetros del video cargados.', 'ok');
}

/* ======================================================================= base image (img2img) */
async function setBase(blob, src) {
  const [dataURL, size] = await Promise.all([blobToDataURL(blob), imgSize(blob)]);
  if (!size.w) { toast('No se pudo leer la imagen.', 'err'); return; }
  if (S.base?.url) URL.revokeObjectURL(S.base.url);
  S.base = { blob, dataURL, w: size.w, h: size.h, src, info: null, url: URL.createObjectURL(blob) };
  closeLightbox(); $('#picker').hidden = true;
  showView('generate'); syncUI(); setStatus();
  $('#base-block').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  const info = await readImageInfo(blob);
  if (S.base && S.base.blob === blob) { S.base.info = info; renderBase(); }
}
function clearBase() { if (S.base?.url) URL.revokeObjectURL(S.base.url); S.base = null; syncUI(); setStatus(); }
function renderBase() {
  const b = S.base, st = S.st;
  $('#base-drop').hidden = !!b; $('#base-pick').hidden = !!b; $('#base-set').hidden = !b;
  if (!b) return;
  if ($('#base-img').getAttribute('src') !== b.url) $('#base-img').src = b.url;
  $('#base-dims').textContent = `${b.w} × ${b.h}`;
  $('#base-src').textContent = b.src + (b.info?.params?.Seed ? ` · seed ${b.info.params.Seed}` : '');
  $('#base-useinfo').hidden = !(b.info && b.info.prompt);
  $$('#base-modes button').forEach((x) => x.classList.toggle('active', Math.abs(+x.dataset.d - st.baseDenoise) < 0.001));
  $('#base-tip').hidden = st.baseDenoise < 0.6;
  $$('#base-size .chip').forEach((c) => c.classList.toggle('active', c.dataset.v === st.baseSize));
  $$('#base-fit .chip').forEach((c) => c.classList.toggle('active', +c.dataset.v === +st.baseFit));
}
function bindBase() {
  const drop = $('#base-drop'), file = $('#base-file');
  drop.onclick = () => file.click();
  drop.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } };
  file.onchange = (e) => { const f = e.target.files[0]; if (f) setBase(f, 'Subida: ' + f.name); e.target.value = ''; };
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, () => drop.classList.add('over')));
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  $('#base-pick').onclick = () => openPicker('history');
  $('#base-change').onclick = () => file.click();
  $('#base-clear').onclick = clearBase;
  $('#base-useinfo').onclick = async () => { if (!S.base?.info) return; await applySettings(infotextToSettings(S.base.info), true); toast('Prompt y ajustes de la imagen cargados.', 'ok'); };
  $$('#base-modes button').forEach((b) => b.onclick = () => { S.st.baseMode = b.dataset.mode; S.st.baseDenoise = +b.dataset.d; syncUI(); persist(); });
  $$('#base-size .chip').forEach((c) => c.onclick = () => { S.st.baseSize = c.dataset.v; syncUI(); persist(); });
  $$('#base-fit .chip').forEach((c) => c.onclick = () => { S.st.baseFit = +c.dataset.v; syncUI(); persist(); });
}

/* ======================================================================= reference (ControlNet) */
/**
 * Detect the built-in ControlNet extension and pick the models Studio uses: first name in
 * /controlnet/model_list matching each kind (pose = "openpose", depth, lineart, canny, tile) and, for
 * the IP-Adapter, one containing "ip-adapter" and "sdxl" (SD1.5 adapters break on SDXL checkpoints).
 * Missing kinds stay '' (their chip is disabled and the block says why).
 * @param {object} scripts  /sdapi/v1/scripts response ({txt2img: [...], img2img: [...]})
 */
async function loadControlNet(scripts) {
  S.hasCN = [...(scripts.txt2img || [])].some((n) => /^controlnet$/i.test(n));
  S.cn = {};
  if (!S.hasCN) return;
  // update=true: rescan the folders, so "Refrescar" picks up models downloaded while running
  S.cnList = (await api('/controlnet/model_list?update=true').catch(() => ({}))).model_list || [];
  cnPick();
}
/**
 * Fills S.cn (model per Referencia type) for the active checkpoint's architecture, from S.cnList.
 * Anima can only use its ControlNet-LLLite files (names contain "anima"; the SDXL noob-* / xinsir-* do not load
 * on its DiT) and SDXL must skip them: before this, /depth/ picked "anima-lllite-depth-1" for SDXL because it
 * sorts before "noob-depth". Anima: lineart -> any-test-like (the one that works, ANIMA_SKILLS §21), no
 * canny / tile / IP-Adapter. Called on boot and after every checkpoint switch.
 * @param {string} [arch]  ckptArch() of the active checkpoint
 */
function cnPick(arch = ckptArch()) {
  const anima = arch === 'anima';
  const pool = (S.cnList || []).filter((m) => /anima/i.test(m) === anima);
  const pick = (...res) => { for (const re of res) { const m = pool.find((x) => re.test(x)); if (m) return m; } return ''; };
  S.cn = anima ? {
    pose: pick(/lllite-pose/i), depth: pick(/lllite-depth/i), lineart: pick(/any-test/i, /lllite-lineart/i),
    canny: '', tile: '', ipa: '', '3d': pick(/3dpose_outline/i, /3dpose/i), regional: pick(/regional/i),
  } : {
    pose: pick(/openpose/i), depth: pick(/depth/i), lineart: pick(/lineart/i), canny: pick(/canny/i), tile: pick(/tile/i),
    ipa: pool.find((m) => /ip-?adapter/i.test(m) && /sdxl/i.test(m)) || '', '3d': '', regional: '',
  };
  // A saved type the new architecture cannot run (e.g. '3d' after switching to SDXL) falls back to one it can.
  if (S.st && !S.cn[cnType()]) {
    const ok = Object.keys(CN_TYPES).find((k) => S.cn[k]);
    if (ok) { S.st.cnType = ok; S.st.poseWeight = CN_TYPES[ok].weight; S.st.poseEnd = null; }
  }
}
/**
 * Sets the Referencia image. maps: optional pre-filled control maps by mapKey ({map, direct: true} = send as is,
 * no preprocessor; Escena 3D gives its exact depth and OpenPose this way).
 */
async function setPose(blob, src, maps = {}) {
  const [dataURL, size] = await Promise.all([blobToDataURL(blob), imgSize(blob)]);
  if (!size.w) { toast('No se pudo leer la imagen.', 'err'); return; }
  if (S.pose?.url) URL.revokeObjectURL(S.pose.url);
  // maps: control map preview per preprocessor (cache, so switching type back and forth is instant)
  S.pose = { blob, dataURL, w: size.w, h: size.h, src, url: URL.createObjectURL(blob), maps };
  closeLightbox(); $('#picker').hidden = true;
  showView('generate'); syncUI(); setStatus();
  $('#pose-block').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  detectControl(S.pose);
}
/**
 * Preview of the control map the job will use (skeleton, depth, lines or edges; same preprocessor),
 * so the user sees what ControlNet gets before generating. The first DWPose call downloads its ONNX models.
 * Result goes to pose.maps[module] = { map, err }.
 * @param {object} pose  S.pose entry; ignored if replaced meanwhile
 * @param {string} [module]  preprocessor; default: the current type's (cnModule)
 */
async function detectControl(pose, module = cnModule()) {
  const key = mapKey();
  if (pose.maps[key]) { if (S.pose === pose) renderPose(); return; }
  const m = pose.maps[key] = { map: null, err: '' };
  // '3d': the reference already is the control map.
  if (module === 'None') { m.map = pose.dataURL; if (S.pose === pose) renderPose(); return; }
  if (S.pose === pose) renderPose();
  try {
    const r = await api('/controlnet/detect', { controlnet_module: module, controlnet_input_images: [pose.dataURL], controlnet_processor_res: 512 });
    m.map = r.images?.[0] ? toDataURL(r.images[0]) : null;
    if (!m.map) m.err = 'no se pudo detectar';
    // Only pose preprocessors report people; 0 = the skeleton is empty.
    if (r.poses?.[0]?.people?.length === 0) m.err = 'no se detectó a nadie';
    // Anima lineart (any-test-like): black lines on white. The raw white-on-black map broke anatomy (round 1).
    // Both lineart_anime and the "Es mi boceto" invert module give white on black, so both get inverted.
    if (m.map && key.endsWith('@anima') && cnType() === 'lineart') m.map = await invertMap(m.map);
  } catch (e) { m.err = 'no se pudo detectar'; }
  if (S.pose === pose) renderPose();
}
/** Negative of a map image (white-on-black lines -> black-on-white). @returns {Promise<string>} PNG data URL */
async function invertMap(src) {
  const img = await loadImg(src);
  if (!img) return src;
  const c = Object.assign(document.createElement('canvas'), { width: img.naturalWidth, height: img.naturalHeight });
  const ctx = c.getContext('2d'); ctx.filter = 'invert(1)'; ctx.drawImage(img, 0, 0);
  return c.toDataURL('image/png');
}
function clearPose() { if (S.pose?.url) URL.revokeObjectURL(S.pose.url); S.pose = null; syncUI(); setStatus(); }
function renderPose() {
  const p = S.pose, st = S.st, type = cnType(st), t = CN_TYPES[type];
  const any = Object.keys(CN_TYPES).some((k) => S.cn[k]), ok = S.hasCN && !!S.cn[type];
  const miss = $('#pose-missing');
  miss.hidden = ok || !S.apiOk;
  miss.textContent = !S.hasCN ? 'ControlNet no está activo en el servidor.'
    : ckptArch() === 'anima' ? `"${t.label}" no tiene modelo LLLite para Anima en models/ControlNet (ver docs/DEPENDENCIAS_EXTENSIONES.md).`
    : `Falta el modelo de "${t.label}": ejecuta descargar_pose.bat y reinicia el servidor.`;
  $('#pose-block').classList.toggle('disabled', !(S.hasCN && any) && S.apiOk);
  $$('#cn-type .chip').forEach((c) => {
    c.classList.toggle('active', c.dataset.v === type);
    c.disabled = !S.cn[c.dataset.v];
    c.title = S.cn[c.dataset.v] ? CN_TYPES[c.dataset.v].tip : 'falta el modelo (descargar_pose.bat)';
  });
  $('#cn-sketch-row').hidden = !t.sketch;
  $('#cn-sketch').checked = !!st.cnSketch;
  $('#pose-drop').hidden = !!p; $('#pose-pick').hidden = !!p; $('#pose-set').hidden = !p;
  $('#pose-bank-btn').hidden = !!p || !poseBankOffered();
  $('#pose-3d-btn').hidden = !!p || !scene3dOffered();
  $('#pose-3d-edit').hidden = !p?.scene3d || !scene3dOffered();
  $('#cn-regional-row').hidden = !(p?.regional && type === '3d' && S.cn.regional);
  $('#cn-regional').checked = !!st.cnRegional;
  if (!p) return;
  if ($('#pose-img').getAttribute('src') !== p.url) $('#pose-img').src = p.url;
  const m = p.maps[mapKey(st)] || { map: null, err: '' };
  const mi = $('#pose-map-img'), showMap = !!m.map && !m.err, shown = m.edited || m.map;
  mi.hidden = !showMap; if (showMap && mi.getAttribute('src') !== shown) mi.src = shown;
  $('#pose-map-badge').hidden = !(showMap && m.edited);
  $('#pose-edit-map').hidden = !showMap;
  $('#pose-map-reset').hidden = !(showMap && m.edited);
  $('#pose-map-msg').hidden = showMap; $('#pose-map-msg').textContent = m.err || 'detectando…';
  $('#pose-dims').textContent = `${p.w} × ${p.h}`;
  $('#pose-src').textContent = p.src;
  // IP-Adapter only makes sense with a base image (it is the character source).
  $('#ipa-wrap').hidden = !S.base;
  const ipa = $('#ipa-on'); ipa.checked = st.ipaOn && !!S.cn.ipa; ipa.disabled = !S.cn.ipa;
  $('#ipa-row').classList.toggle('disabled', !S.cn.ipa);
  $('#ipa-hint').textContent = S.cn.ipa ? 'IP-Adapter: genera de cero con el personaje de la base en esta pose' : 'falta modelo IP-Adapter SDXL (descargar_pose.bat)';
  $('#ipa-fields').hidden = !ipa.checked;
  const route = poseRoute(st);
  $('#pose-route').textContent = {
    txt2img: `Genera desde cero con tu prompt, copiando ${t.what}.`,
    char: `Genera desde cero: personaje de la imagen base + ${t.what}. Describe al personaje en el prompt para ayudar.`,
    img2img: `Transforma la imagen base guiada por ${t.what}. Usa "Cambiar pose" o sube "Cuánto cambiar" para que cambie más.`,
    none: '',
  }[route];
}
function bindPose() {
  const drop = $('#pose-drop'), file = $('#pose-file');
  // Type chips: switching resets the strength slider to that type's default and refreshes the map preview.
  $$('#cn-type .chip').forEach((c) => c.onclick = () => {
    if (c.disabled || c.dataset.v === cnType()) return;
    S.st.cnType = c.dataset.v; S.st.poseWeight = CN_TYPES[c.dataset.v].weight; S.st.poseEnd = null;
    syncUI(); persist(); if (S.pose) detectControl(S.pose);
  });
  $('#cn-sketch').onchange = (e) => { S.st.cnSketch = e.target.checked; syncUI(); persist(); if (S.pose) detectControl(S.pose); };
  drop.onclick = () => file.click();
  drop.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } };
  file.onchange = (e) => { const f = e.target.files[0]; if (f) setPose(f, 'Subida: ' + f.name); e.target.value = ''; };
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, () => drop.classList.add('over')));
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  $('#pose-pick').onclick = () => openPicker('history', (b) => setPose(b, 'De mis creaciones'));
  $('#pose-change').onclick = () => file.click();
  $('#pose-clear').onclick = clearPose;
  $('#pose-edit-map').onclick = openMapEditor;
  $('#pose-map-reset').onclick = restoreMap;
  $('#ipa-on').onchange = (e) => { S.st.ipaOn = e.target.checked; syncUI(); persist(); };
  bindMapEditor();
  bindPoseBank();
  $('#pose-3d-btn').onclick = () => openScene3d(null);
  $('#pose-3d-edit').onclick = () => openScene3d(S.pose?.scene3d || null);
  $('#cn-regional').onchange = (e) => { S.st.cnRegional = e.target.checked; syncUI(); persist(); };
}

/* ---------------------------------------------------------------- pose bank */
/**
 * "o elegir del banco de poses": grid of ready-made Maniquí 3D maps served by scripts/poses.py from a private
 * folder (S.bank = {available, items: [{id, dir, persons, rating, size, acts}]}). Only offered on Anima with the
 * 3D LLLite installed. Picking one sets it as the reference and switches the type to '3d' (weight 1, end 1).
 */
const PB = { dir: 'duo', act: '' };
/** Generic tags left out of the act filter (they describe framing or posture, not the act). */
const PB_SKIP_ACTS = new Set(['lying', 'spread legs', 'standing', 'sitting', 'kneeling', 'from side', 'from above', 'from below', 'arms up', 'pov', 'squatting', 'all fours', 'arms behind head', 'legs apart']);
function poseBankOffered() { return !!S.bank?.available && ckptArch() === 'anima' && !!S.cn['3d']; }
function openPoseBank() {
  if (!poseBankOffered()) return;
  $('#posebank').hidden = false;
  renderPoseBank();
}
function renderPoseBank() {
  const all = S.bank.items.filter((it) => (it.dir || (it.persons > 1 ? 'duo' : 'solo')) === PB.dir);
  // act filter: acts present in this group, most frequent first
  const freq = {};
  all.forEach((it) => (it.acts || []).forEach((a) => { if (!PB_SKIP_ACTS.has(a)) freq[a] = (freq[a] || 0) + 1; }));
  if (PB.act && !freq[PB.act]) PB.act = '';
  const sel = $('#pb-act');
  sel.innerHTML = '';
  sel.append(new Option(`Todos los actos (${all.length})`, ''));
  Object.entries(freq).sort((a, b) => b[1] - a[1]).forEach(([a, n]) => sel.append(new Option(`${a} (${n})`, a)));
  sel.value = PB.act;
  $$('#pb-persons .chip').forEach((c) => c.classList.toggle('active', c.dataset.v === PB.dir));
  const list = PB.act ? all.filter((it) => (it.acts || []).includes(PB.act)) : all;
  $('#pb-count').textContent = `${list.length} poses`;
  const grid = $('#pb-grid'); grid.innerHTML = '';
  list.forEach((it) => {
    const acts = (it.acts || []).filter((a) => !PB_SKIP_ACTS.has(a)).join(', ') || (it.acts || []).join(', ');
    const card = el('button', 'pb-card', `<img loading="lazy" alt="" src="/studio/api/pose-bank/${encodeURIComponent(it.id)}/thumb"><span>${esc(acts || it.id)}</span>`);
    card.type = 'button'; card.title = `${it.id} · ${it.persons} pers. · ${(it.acts || []).join(', ')}`;
    card.onclick = () => pickBankPose(it);
    grid.append(card);
  });
}
/** Loads the full map of a bank pose and makes it the reference with type '3d'. */
async function pickBankPose(it) {
  try {
    const r = await fetch(`/studio/api/pose-bank/${encodeURIComponent(it.id)}/map`);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const blob = await r.blob();
    $('#posebank').hidden = true;
    if (cnType() !== '3d') { S.st.cnType = '3d'; S.st.poseWeight = CN_TYPES['3d'].weight; S.st.poseEnd = null; persist(); }
    await setPose(blob, `Banco: ${it.id} (${(it.acts || []).filter((a) => !PB_SKIP_ACTS.has(a)).join(', ') || 'pose'})`);
  } catch (e) { toast('No se pudo cargar la pose: ' + e.message, 'err'); }
}
function bindPoseBank() {
  $('#pose-bank-btn').onclick = openPoseBank;
  $$('#pb-persons .chip').forEach((c) => c.onclick = () => { PB.dir = c.dataset.v; renderPoseBank(); });
  $('#pb-act').onchange = (e) => { PB.act = e.target.value; renderPoseBank(); };
  $('#posebank').addEventListener('click', (e) => { if (e.target.id === 'posebank') e.target.hidden = true; });
}

/* ---------------------------------------------------------------- Escena 3D bridge (pose3d.js) */
/** The 3D scene makes Maniquí 3D maps, so it is offered on Anima with the 3D LLLite installed. */
function scene3dOffered() { return ckptArch() === 'anima' && !!S.cn['3d']; }
/** Opens the Escena 3D editor (ES module pose3d.js sets window.P3D when loaded). */
function openScene3d(scene) {
  if (!window.P3D) { toast('La Escena 3D todavía está cargando; prueba de nuevo en un momento.', 'err'); return; }
  window.P3D.open(scene);
}
/**
 * API for pose3d.js. size(): framing for a new scene = current generation size. apply(): the photographed map becomes
 * the Referencia (type '3d'); the scene JSON stays in S.pose.scene3d ("Escena 3D" reopens it) and the regional map in
 * S.pose.regional (optional second unit, see cnUnits).
 */
window.studioP3D = {
  size: () => [S.st.width || 832, S.st.height || 1216],
  toast: (msg, kind) => toast(msg, kind),
  /**
   * "Usar este mapa" of the Escena 3D. Anima: the 3D map (type Maniquí 3D). Its depth and OpenPose go in too, ready
   * for the Profundidad / Pose types (sent as is). Other checkpoints have no 3D adapter: type Profundidad (or Pose if
   * it was chosen) with those exact maps.
   */
  async apply({ map, regional, scene, depth, openpose, openposeJson }) {
    const maps = {};
    const put = async (type, blob) => { if (blob) maps[mapKey({ ...S.st, cnType: type, cnSketch: false })] = { map: await blobToDataURL(blob), err: '', direct: true }; };
    await put('depth', depth); await put('pose', openpose);
    const want = S.cn['3d'] ? '3d' : cnType() === 'pose' && openpose ? 'pose' : 'depth';
    if (cnType() !== want) { S.st.cnType = want; S.st.poseWeight = CN_TYPES[want].weight; S.st.poseEnd = null; persist(); }
    await setPose(map, 'Escena 3D', maps);
    if (!S.pose) return;
    S.pose.scene3d = scene;
    S.pose.regional = regional ? await blobToDataURL(regional) : null;
    S.pose.kps3d = openposeJson || null; // expected heads for the Pose ✓/✗ check (poseCheckJob)
    renderPose();
  },
};

/* ---------------------------------------------------------------- reference map editor */
/**
 * "Editar mapa": paint over the control map of the current type to drop parts of the silhouette that
 * the model would otherwise copy (depth copies horns, tails, long hair; lines/edges copy clothes and text).
 * Black is background on every map Studio uses; "Tono" paints a picked gray to patch holes left over the
 * body. The result is kept per preprocessor in S.pose.maps[module].edited and cnUnits() sends it with
 * module 'None', so ControlNet uses it as-is instead of running the preprocessor on the reference.
 */
const CNED = {
  pose: null,      // S.pose entry being edited (ignored on apply if the reference changed)
  module: '',      // S.pose.maps key (mapKey) whose map is edited
  whiteBg: false,  // Anima lineart: erasing paints white
  tool: 'erase',   // 'erase' | 'tone'
  gray: 128,       // "Tono" value 0-255
  undo: [],        // ImageData snapshots (max CNED_UNDO)
  drag: null,      // last pointer point while painting
  changed: false,  // canvas differs from the detected map
};
const CNED_UNDO = 30;

/** Loads an image URL. @returns {Promise<HTMLImageElement|null>} */
function loadImg(src) {
  return new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
}
/** Draws `src` on the editor canvas at its natural size. @returns {Promise<boolean>} */
async function mapEditorDraw(src) {
  const img = await loadImg(src);
  if (!img) { toast('No se pudo abrir el mapa.', 'err'); return false; }
  const c = $('#cnedit-map');
  c.width = img.naturalWidth; c.height = img.naturalHeight;
  c.getContext('2d', { willReadFrequently: true }).drawImage(img, 0, 0);
  return true;
}
/** Opens the editor on the current type's map (the edited one, if any). */
async function openMapEditor() {
  const p = S.pose, module = mapKey(), m = p?.maps[module];
  if (!m?.map) return;
  Object.assign(CNED, { pose: p, module, whiteBg: module.endsWith('@anima') && cnType() === 'lineart', undo: [], drag: null, changed: !!m.edited, crop: null, flipped: false });
  if (!(await mapEditorDraw(m.edited || m.map))) return;
  $('#cnedit-ref-img').src = p.url; $('#cnedit-ref-img').style.transform = '';
  $('#cnedit-depth-tip').hidden = cnType() !== 'depth';
  const is3d = cnType() === '3d';
  $('#cnedit-3d-tip').hidden = !is3d; $('#cnedit-crop-tool').hidden = !is3d; $('#cnedit-crop').hidden = true;
  if (!is3d && CNED.tool === 'crop') CNED.tool = 'erase';
  $('#cnedit').hidden = false;
  fitMapEditor();
}
/** Scales the canvas (CSS size only) to fit the stage; painting stays in map pixels. */
function fitMapEditor() {
  if ($('#cnedit').hidden) return;
  const stage = $('#cnedit-stage'), c = $('#cnedit-map'), pad = 32;
  const k = Math.min((stage.clientWidth - pad) / c.width, (stage.clientHeight - pad) / c.height);
  const wrap = $('#cnedit-wrap');
  wrap.style.width = Math.max(1, Math.floor(c.width * k)) + 'px';
  wrap.style.height = Math.max(1, Math.floor(c.height * k)) + 'px';
  c.style.width = '100%'; c.style.height = '100%';
}
/** Pointer position in map pixels. */
function mapEditorPoint(e) {
  const c = $('#cnedit-map'), b = c.getBoundingClientRect();
  return { x: (e.clientX - b.left) * (c.width / b.width), y: (e.clientY - b.top) * (c.height / b.height) };
}
function mapEditorPushUndo() {
  const c = $('#cnedit-map');
  CNED.undo.push({ data: c.getContext('2d').getImageData(0, 0, c.width, c.height), changed: CNED.changed, flipped: CNED.flipped });
  if (CNED.undo.length > CNED_UNDO) CNED.undo.shift();
}
function mapEditorStroke(ctx, a, b) {
  const c = ctx.canvas, g = CNED.gray;
  // Background is black on every map except Anima lineart (black lines on white, see detectControl).
  ctx.strokeStyle = CNED.tool === 'erase' ? (CNED.whiteBg ? '#fff' : '#000') : `rgb(${g},${g},${g})`;
  // Slider is in screen pixels so the brush feels the same at any zoom.
  ctx.lineWidth = +$('#cnedit-size').value * (c.width / c.getBoundingClientRect().width);
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  CNED.changed = true;
}
/** "⇋ Espejar": mirrors the canvas (and the reference overlay) horizontally; undoable. */
function mapEditorFlip() {
  const c = $('#cnedit-map'), ctx = c.getContext('2d');
  mapEditorPushUndo();
  const tmp = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height });
  tmp.getContext('2d').drawImage(c, 0, 0);
  ctx.save(); ctx.setTransform(-1, 0, 0, 1, c.width, 0); ctx.drawImage(tmp, 0, 0); ctx.restore();
  CNED.flipped = !CNED.flipped; CNED.changed = true;
  $('#cnedit-ref-img').style.transform = CNED.flipped ? 'scaleX(-1)' : '';
  if (CNED.crop) { CNED.crop.x = c.width - CNED.crop.x - CNED.crop.w; mapEditorShowCrop(); }
}
/** Positions the crop rectangle overlay (map pixels -> % of the canvas). */
function mapEditorShowCrop() {
  const r = CNED.crop, c = $('#cnedit-map'), o = $('#cnedit-crop');
  o.hidden = !r;
  if (!r) return;
  Object.assign(o.style, { left: (r.x / c.width * 100) + '%', top: (r.y / c.height * 100) + '%', width: (r.w / c.width * 100) + '%', height: (r.h / c.height * 100) + '%' });
}
/**
 * Maniquí 3D + crop: the cropped map becomes the new reference (its aspect drives the image size in poseSize()),
 * so closer framings keep the map and the generated image aligned. Tiny rectangles (< 64 px) are ignored.
 */
async function applyMapCrop() {
  const r = CNED.crop, c = $('#cnedit-map');
  const x = Math.round(r.x), y = Math.round(r.y), w = Math.round(r.w), h = Math.round(r.h);
  $('#cnedit').hidden = true;
  if (w < 64 || h < 64) { toast('Recorte demasiado chico.', 'err'); return; }
  const out = Object.assign(document.createElement('canvas'), { width: w, height: h });
  out.getContext('2d').drawImage(c, x, y, w, h, 0, 0, w, h);
  const blob = await new Promise((res) => out.toBlob(res, 'image/png'));
  await setPose(blob, 'Recorte · ' + (CNED.pose.src || ''));
}
function mapEditorSetGray(g) { CNED.gray = g; $('#cnedit-swatch').style.background = `rgb(${g},${g},${g})`; }
/** Stores the edited map (or drops it if the canvas is back to the detected one) and closes. */
async function applyMapEdit() {
  if (CNED.crop && cnType() === '3d' && S.pose === CNED.pose) { await applyMapCrop(); return; }
  const m = CNED.pose?.maps[CNED.module];
  if (m) m.edited = CNED.changed ? $('#cnedit-map').toDataURL('image/png') : null;
  $('#cnedit').hidden = true;
  if (S.pose === CNED.pose) renderPose();
}
/** Pose block "Restaurar mapa": back to the detected map (the preprocessor runs again at generation). */
function restoreMap() {
  const m = S.pose?.maps[mapKey()];
  if (m) { m.edited = null; renderPose(); }
}
function bindMapEditor() {
  const c = $('#cnedit-map'), ctx = c.getContext('2d', { willReadFrequently: true });
  const setTool = (t) => { CNED.tool = t; $$('[data-cn-tool]').forEach((b) => b.classList.toggle('active', b.dataset.cnTool === t)); };
  $$('[data-cn-tool]').forEach((b) => b.onclick = () => setTool(b.dataset.cnTool));
  c.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const p = mapEditorPoint(e);
    if (e.altKey) { // eyedropper: take the map's gray under the pointer for "Tono"
      mapEditorSetGray(ctx.getImageData(Math.floor(p.x), Math.floor(p.y), 1, 1).data[0]);
      setTool('tone'); return;
    }
    c.setPointerCapture(e.pointerId);
    if (CNED.tool === 'crop') { CNED.drag = p; CNED.crop = { x: p.x, y: p.y, w: 0, h: 0 }; mapEditorShowCrop(); return; }
    mapEditorPushUndo();
    CNED.drag = p; mapEditorStroke(ctx, p, p);
  });
  c.addEventListener('pointermove', (e) => {
    if (!CNED.drag) return;
    const p = mapEditorPoint(e);
    if (CNED.tool === 'crop') { // rectangle from the press point, clamped to the map
      const a = CNED.drag, cx = (v, m) => Math.max(0, Math.min(m, v));
      const x1 = cx(Math.min(a.x, p.x), c.width), y1 = cx(Math.min(a.y, p.y), c.height);
      CNED.crop = { x: x1, y: y1, w: cx(Math.max(a.x, p.x), c.width) - x1, h: cx(Math.max(a.y, p.y), c.height) - y1 };
      mapEditorShowCrop(); return;
    }
    mapEditorStroke(ctx, CNED.drag, p); CNED.drag = p;
  });
  const end = () => { CNED.drag = null; };
  c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
  $('#cnedit-undo').onclick = () => {
    const s = CNED.undo.pop(); if (!s) return;
    ctx.putImageData(s.data, 0, 0); CNED.changed = s.changed;
    CNED.flipped = !!s.flipped; $('#cnedit-ref-img').style.transform = CNED.flipped ? 'scaleX(-1)' : '';
  };
  $('#cnedit-reset').onclick = async () => {
    const m = CNED.pose?.maps[CNED.module]; if (!m) return;
    mapEditorPushUndo();
    if (await mapEditorDraw(m.map)) Object.assign(CNED, { changed: false, flipped: false, crop: null });
    $('#cnedit-ref-img').style.transform = ''; mapEditorShowCrop();
  };
  $('#cnedit-size').oninput = (e) => { $('#cnedit-size-o').textContent = e.target.value; };
  const setRef = (v) => { $('#cnedit-ref-o').textContent = v + '%'; $('#cnedit-ref-img').style.opacity = v / 100; };
  $('#cnedit-ref').oninput = (e) => setRef(e.target.value);
  setRef($('#cnedit-ref').value); mapEditorSetGray(CNED.gray);
  $('#cnedit-apply').onclick = applyMapEdit;
  $('#cnedit-flip').onclick = mapEditorFlip;
  window.addEventListener('resize', fitMapEditor);
  document.addEventListener('keydown', (e) => {
    if ($('#cnedit').hidden) return;
    if (e.key === 'Escape') { e.stopImmediatePropagation(); $('#cnedit').hidden = true; return; }
    if (e.target.matches('input, textarea')) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); $('#cnedit-undo').click(); return; }
    const k = e.key.toLowerCase();
    if (k === 'f') { mapEditorFlip(); return; }
    const t = { b: 'erase', t: 'tone', c: cnType() === '3d' ? 'crop' : '' }[k];
    if (t) setTool(t);
  }, true); // capture: before the global Escape handler
}
function renderSeedLast() {
  const b = $('#seed-last'); const sd = S.lastRecord?.seed;
  b.hidden = !(sd >= 0); if (sd >= 0) { b.textContent = `Última: ${sd} ↺`; b.title = 'Usar la seed de la última imagen'; }
}

/* ======================================================================= PNG Info view */
async function showPngInfo(blob) {
  if (S.pngInfo?.url) URL.revokeObjectURL(S.pngInfo.url);
  const url = URL.createObjectURL(blob);
  const parsed = await readImageInfo(blob);
  S.pngInfo = { blob, url, parsed };
  $('#pi-drop').hidden = true; $('#pi-result').hidden = false;
  $('#pi-img').src = url;
  $('#pi-empty').hidden = !!parsed;
  $('#pi-send').disabled = !parsed; $('#pi-copy').disabled = !parsed;
  renderParams($('#pi-params'), parsed, null);
  $('#pi-raw').textContent = parsed?.raw || ''; $('#view-pnginfo .raw').hidden = !parsed;
}
function bindPngInfo() {
  const drop = $('#pi-drop'), file = $('#pi-file');
  drop.onclick = () => file.click();
  drop.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); file.click(); } };
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, () => drop.classList.add('over')));
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  file.onchange = (e) => { const f = e.target.files[0]; if (f) showPngInfo(f); e.target.value = ''; };
  $('#pi-other').onclick = () => file.click();
  $('#pi-send').onclick = async () => { if (!S.pngInfo?.parsed) return; await applySettings(infotextToSettings(S.pngInfo.parsed), true); showView('generate'); toast('Parámetros enviados a Generar.', 'ok'); };
  $('#pi-prompt').onclick = () => { if (!S.pngInfo?.parsed) return; const c = infotextToSettings(S.pngInfo.parsed); applyPromptOnly(c.prompt, c.negative, c.couple); };
  $('#pi-base').onclick = () => { if (S.pngInfo) setBase(S.pngInfo.blob, 'Desde PNG Info'); };
  $('#pi-copy').onclick = () => { if (S.pngInfo?.parsed) copyText(S.pngInfo.parsed.raw, 'Parámetros copiados'); };
}

/* ======================================================================= navigation & boot */
function showView(v) {
  $$('.view').forEach((x) => x.classList.toggle('active', x.id === 'view-' + v));
  $$('.nav-btn[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === v));
  // Generate and Video share the "Sesión" feed: move that column into whichever is shown.
  if (v === 'generate' || v === 'video') { const view = $('#view-' + v), res = $('#results'); if (res.parentElement !== view) view.append(res); }
  if (v === 'video') { syncVideoUI(); loadVideoModels(); }
  if (v === 'gallery') { renderGallery(); importInbox(); }
  if (v === 'configs') renderConfigs();
  if (v === 'models') renderModelsPage();
}

function bindGlobal() {
  $$('.nav-btn[data-view]').forEach((b) => b.onclick = () => showView(b.dataset.view));
  $$('[data-close]').forEach((b) => b.onclick = () => {
    const m = b.closest('.modal, .lightbox, .compare'); m.hidden = true;
    if (m.id === 'dialog' && m.onclose) m.onclose();
    if (m.id === 'picker') renderLoraChips();
  });
  $('#picker').addEventListener('click', (e) => { if (e.target.id === 'picker') { e.target.hidden = true; renderLoraChips(); } });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!$('#dialog').hidden) return;
      if (!$('#lightbox').hidden) closeLightbox();
      else if (!$('#compare').hidden) $('#compare').hidden = true;
      else if (!$('#picker').hidden) { $('#picker').hidden = true; renderLoraChips(); }
      else if (!$('#posebank').hidden) $('#posebank').hidden = true;
      else if (GSEL.on) setSelecting(false); // leave "Seleccionar" mode in Creaciones
    }
    if (!$('#lightbox').hidden && !e.target.matches('input, textarea')) {
      if (e.key === 'ArrowLeft') lbStep(-1);
      if (e.key === 'ArrowRight') lbStep(1);
    }
  });
  $('#only-favs').onchange = renderGallery;
  bindGallery();
  // CSS does the (un)blurring: no re-render needed
  $('#blur-sensitive').onchange = () => $('#gallery').classList.toggle('no-blur', !blurOn());
  $$('#gallery-rating .chip').forEach((b) => b.onclick = () => {
    $$('#gallery-rating .chip').forEach((c) => c.classList.toggle('active', c === b));
    renderGallery();
  });
  $('#upload').onchange = (e) => { handleUpload(e.target.files[0]); e.target.value = ''; };
  $$('.refresh-lists').forEach((b) => { b.onclick = refreshLists; });
  $('#lora-search-page').oninput = (e) => renderLoraGrid($('#lora-grid-page'), e.target.value);
  $('#export-configs').onclick = exportConfigs;
  $('#import-configs').onchange = (e) => { importConfigs(e.target.files[0]); e.target.value = ''; };
  // drop an image anywhere -> upload to history
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', (e) => {
    e.preventDefault(); $$('.dropzone.over').forEach((d) => d.classList.remove('over'));
    const f = e.dataTransfer.files[0]; if (!f || !f.type.startsWith('image/')) return;
    const v = ($('.view.active')?.id || '').slice(5);
    if (v === 'pnginfo') showPngInfo(f);
    else if (v === 'generate') (e.target.closest?.('#pose-block') ? setPose : setBase)(f, 'Subida: ' + f.name);
    else if (v === 'video') setVidBase(f, 'Subida: ' + f.name);
    else { showView('gallery'); handleUpload(f); }
  });
  window.addEventListener('beforeunload', (e) => { if (S.running || S.queue.length) { e.preventDefault(); e.returnValue = ''; } });
}

(async function boot() {
  hydrateIcons();
  enhanceRanges();
  document.addEventListener('input', (e) => { if (e.target.matches?.('input[type=range]')) paintRange(e.target); });
  renderStatic(); bindInputs(); bindVideo(); bindLightbox(); bindZoneEditor(); bindCompare(); bindGlobal(); bindPngInfo();
  syncUI(); syncVideoUI(); setStatus();
  await loadServer();
  setInterval(async () => { if (!S.apiOk) await loadServer(); }, 5000);
  importInbox();
  setInterval(() => { if (document.visibilityState === 'visible') importInbox(); }, 8000);
})();
/* ==============================================================================
   Hermes: biblioteca de personajes (characters.json) + palabras clave de LoRAs
   Agregado sobre sd-studio. Usa los helpers del propio studio (S, api, el, $,
   addToPrompt, toggleLora, setCheckpoint, renderLoraChips, persist).
   ============================================================================== */
const HX = { chars: [], loaded: false, group: 'Todos', q: '', cur: null, infoCache: {} };

async function hxLoadChars() {
  try {
    const r = await api('/studio/api/characters');
    HX.chars = r.characters || [];
  } catch (e) {
    HX.chars = [];
    console.warn('[hermes] characters:', e.message);
  }
  HX.loaded = true;
}

/** Modelo cargado que mejor corresponde a la base del personaje (null = dejar el actual). */
function hxModelForBase(base) {
  const b = String(base || '').toLowerCase();
  const pick = (re) => S.models.find((m) => re.test(m.title)) || null;
  if (b.includes('illustrious')) return pick(/illustrious/i);
  if (b.includes('noob')) return pick(/noob/i);
  if (b.includes('anima')) return pick(/anima/i);
  if (b.includes('pony')) return pick(/pony/i);
  return null;
}

function hxFindLora(c) {
  const want = String(c.lora || '').toLowerCase();
  return S.loras.find((x) => x.name.toLowerCase() === want
    || shortName(x.name).toLowerCase() === shortName(c.lora).toLowerCase()
    || String(x.alias || '').toLowerCase() === want) || null;
}

async function hxApplyChar(c) {
  if (c.sheet) { varApplySheet(c); return; } // ficha YAML: token @slug (variations.js)
  const l = hxFindLora(c);
  if (l) {
    if (!S.st.loras.some((x) => x.name === l.name)) {
      S.st.loras.push({ name: l.name, weight: 0.85 });
      renderLoraChips(); persist();
    }
  } else {
    toast('No encontré el LoRA de ' + c.name, 'err');
  }
  if (c.trigger) addToPrompt(c.trigger);
  const m = hxModelForBase(c.base);
  if (m && m.title !== S.model) {
    await setCheckpoint(m.title);
  } else if (!m && !['sdxl', ''].includes(String(c.base).toLowerCase())) {
    toast('No hay checkpoint ' + c.base + ': sigue el actual', '');
  }
  HX.cur = c;
  hxRenderCurrent();
  toast('Personaje: ' + c.name + (l ? ' + ' + shortName(loraLabel(l.name)) : ''), 'ok');
}

function hxRenderCurrent() {
  const box = $('#hx-char-current');
  if (!box) return;
  const c = HX.cur;
  if (!c) { box.textContent = 'Ninguno'; return; }
  box.innerHTML = '<b>' + esc(c.name) + '</b> · ' + esc(c.group) + ' · ' + esc(c.base)
    + (c.trigger ? '<div class="sub file">' + esc(c.trigger) + '</div>' : '')
    + (c.present ? '' : '<div class="sub" style="color:#e0a">LoRA no encontrado en models/Lora</div>');
}

function hxInjectBlock() {
  const loraBlock = $('#lora-chips')?.closest('.block');
  if (!loraBlock || $('#hx-char-block')) return;
  const block = el('div', 'block');
  block.id = 'hx-char-block';
  block.innerHTML = `
    <div class="block-head">
      <span class="label">Personaje</span>
      <span style="display:flex;gap:10px;align-items:center">
        <button class="link-btn" id="hx-char-clear" type="button">Limpiar</button>
        <button class="link-btn" id="hx-char-open" type="button">Elegir</button>
      </span>
    </div>
    <div id="hx-char-current" class="muted">Ninguno</div>`;
  loraBlock.before(block);
  $('#hx-char-open').onclick = () => hxOpenChars();
  $('#hx-char-clear').onclick = () => { HX.cur = null; hxRenderCurrent(); };
}

function hxOpenChars() {
  let m = $('#hx-chars');
  if (!m) {
    m = el('div', 'modal');
    m.id = 'hx-chars';
    document.body.append(m);
    m.innerHTML = `
      <div class="modal-box wide">
        <div class="modal-head">
          <strong id="hx-chars-title">Personajes</strong>
          <button class="icon-btn" id="hx-chars-x" type="button" title="Cerrar">✕</button>
        </div>
        <div class="modal-body">
          <input type="search" id="hx-chars-q" placeholder="Buscar personaje, grupo o base…">
          <div id="hx-chars-groups" style="display:flex;flex-wrap:wrap;gap:6px;margin:10px 0"></div>
          <div id="hx-chars-grid" class="card-grid"></div>
        </div>
      </div>`;
    $('#hx-chars-x').onclick = () => { m.hidden = true; };
    $('#hx-chars-q').oninput = (e) => { HX.q = e.target.value; hxRenderChars(); };
    m.addEventListener('click', (e) => { if (e.target === m) m.hidden = true; });
  }
  m.hidden = false;
  hxRenderChars();
}

function hxRenderChars() {
  const groups = ['Todos', ...Array.from(new Set(HX.chars.map((c) => c.group)))];
  const gbox = $('#hx-chars-groups');
  if (gbox) {
    gbox.innerHTML = '';
    groups.forEach((g) => {
      const b = el('button', 'chip' + (HX.group === g ? ' active' : ''), esc(g));
      b.type = 'button';
      b.onclick = () => { HX.group = g; hxRenderChars(); };
      gbox.append(b);
    });
  }
  const grid = $('#hx-chars-grid');
  if (!grid) return;
  grid.innerHTML = '';
  const q = HX.q.toLowerCase();
  const list = HX.chars.filter((c) => (HX.group === 'Todos' || c.group === HX.group)
    && (!q || (c.name + ' ' + c.group + ' ' + c.base + ' ' + c.trigger).toLowerCase().includes(q)));
  if (!list.length) {
    grid.append(el('div', 'muted', HX.loaded ? 'Sin resultados.' : 'Cargando personajes…'));
    return;
  }
  list.forEach((c) => {
    const card = el('button', 'chip');
    card.type = 'button';
    card.style.cssText = 'text-align:left;padding:9px 12px;line-height:1.35';
    card.innerHTML = '<b>' + esc(c.name) + '</b><br><span class="sub file">' + esc(c.group) + ' · ' + esc(c.base)
      + (c.present ? '' : ' · sin LoRA') + '</span>';
    card.onclick = async () => {
      $('#hx-chars').hidden = true;
      await hxApplyChar(c);
    };
    grid.append(card);
  });
}

/**
 * Seccion "Trigger" de la ficha de una LoRA: muestra el trigger actual y su origen, permite
 * insertarlo, editarlo y guardarlo (POST /studio/api/lora-trigger -> lora_triggers.json).
 * - Guardar:        el texto del campo pasa a ser el trigger (gana sobre la deteccion automatica).
 * - Sin trigger:    marca la LoRA como "no usa trigger" (sliders); no se auto-inserta nada.
 * - Restaurar auto: borra lo guardado y vuelve a lo detectado de la metadata/personaje.
 * @param {object} info ficha de /studio/api/lora-info
 * @param {HTMLElement} modal el modal abierto, para re-renderizarlo tras guardar
 * @returns {HTMLElement}
 */
function hxTriggerEditor(info, modal) {
  const SRC = { usuario: 'definido por vos', personaje: 'del personaje', metadata: 'detectado de la metadata', titulo: 'adivinado del título', archivo: 'adivinado del nombre del archivo', none: 'sin trigger' };
  const wrap = el('div', '');
  wrap.append(el('div', 'label', 'Trigger <span class="sub" style="font-weight:400">· ' + esc(SRC[info.trigger_source] || info.trigger_source || '—') + '</span>'));
  const row = el('div', '');
  row.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:8px 0';
  const input = document.createElement('input');
  input.type = 'text'; input.value = info.trigger || ''; input.placeholder = 'palabra que activa la LoRA';
  input.style.cssText = 'flex:1 1 180px;min-width:0;padding:6px 10px';
  const mk = (label, title) => { const b = el('button', 'chip', label); b.type = 'button'; b.title = title; return b; };
  const bIns = mk('Insertar', 'Agregar el trigger al inicio del prompt');
  const bSave = mk('Guardar', 'Usar este texto como trigger de la LoRA');
  const bNone = mk('Sin trigger', 'Esta LoRA no usa trigger (p.ej. sliders)');
  const bAuto = mk('Restaurar auto', 'Borrar lo guardado y volver a la detección automática');
  bIns.onclick = () => { const v = input.value.trim(); if (!v) return; prependToPrompt(v); renderLoraChips(); toast('Agregado al prompt', 'ok'); };
  const send = async (payload, msg) => {
    try {
      const fresh = await api('/studio/api/lora-trigger', { name: info.name, ...payload });
      HX.infoCache[info.name] = fresh;
      HX.tags[info.name] = { trigger: fresh.trigger, trigger_source: fresh.trigger_source, tags: (fresh.tags || []).map((t) => t.tag), source: fresh.source, link: (fresh.links || []).slice(0, 1) };
      try { renderLoraChips(); renderModelsPage(); } catch { /* vista no montada */ }
      toast(msg, 'ok');
      modal.hidden = true;
      hxLoraInfo(info.name);
    } catch (e) { toast('No se pudo guardar el trigger: ' + e.message, 'err'); }
  };
  bSave.onclick = () => { const v = input.value.trim(); if (!v) { toast('Escribí el trigger o usá "Sin trigger".', 'err'); return; } send({ trigger: v }, 'Trigger guardado: ' + v); };
  input.onkeydown = (e) => { if (e.key === 'Enter') bSave.onclick(); };
  bNone.onclick = () => send({ trigger: '' }, 'Marcada sin trigger');
  bAuto.onclick = () => send({ clear: true }, 'Trigger automático restaurado');
  row.append(input, bIns, bSave, bNone);
  if (info.trigger_source === 'usuario') row.append(bAuto);
  wrap.append(row);
  return wrap;
}

/** Ficha de un LoRA: palabras clave, trigger y botones para insertarlo en el prompt. */
async function hxLoraInfo(name) {
  let info = HX.infoCache[name];
  if (!info) {
    try {
      info = await api('/studio/api/lora-info?name=' + encodeURIComponent(name));
      HX.infoCache[name] = info;
    } catch (e) {
      toast('Sin info de ' + name + ': ' + e.message, 'err');
      return;
    }
  }
  const active = S.st.loras.some((x) => x.name === info.name);
  let m = $('#hx-lora');
  if (!m) {
    m = el('div', 'modal');
    m.id = 'hx-lora';
    document.body.append(m);
    m.addEventListener('click', (e) => { if (e.target === m) m.hidden = true; });
  }
  m.hidden = false;

  const chips = (arr, onclick, title) => {
    const box = el('div', '');
    box.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin:8px 0';
    arr.forEach((t) => {
      const b = el('button', 'chip', esc(t));
      b.type = 'button';
      if (title) b.title = title;
      b.onclick = () => onclick(t);
      box.append(b);
    });
    return box;
  };

  const trig = String(info.trigger || '').toLowerCase();
  // kind: clave (lo que aporta la LoRA) / base (en ~todas las imagenes) / generico (apariencia del dataset)
  const tagsOf = (kind) => (info.tags || [])
    .filter((t) => (t.kind || 'clave') === kind && String(t.tag).toLowerCase() !== trig)
    .map((t) => t.tag);
  const top = tagsOf('clave').slice(0, 24);
  const baseTags = tagsOf('base');
  const genTags = tagsOf('generico');
  const body = el('div', 'modal-body');
  body.innerHTML = `
    <div style="display:flex;gap:12px;align-items:flex-start">
      <div id="hx-lora-cover" style="width:96px;flex:0 0 96px"></div>
      <div style="flex:1;min-width:0">
        <div style="font-size:15px;font-weight:600">${esc(shortName(info.label || info.name))}</div>
        <div class="sub file">${esc(info.name)}</div>
        <div class="sub" style="margin-top:4px">${info.base ? 'Base: ' + esc(info.base) : ''}${info.character ? ' · Personaje: ' + esc(info.character) : ''}</div>
      </div>
    </div>`;

  const SRC_LABEL = { metadata: 'metadata del archivo', curado: 'búsqueda en línea', titulo: 'título del entrenamiento', archivo: 'nombre del archivo', none: 'sin datos' };
  const srcLine = el('div', 'sub', 'Origen de las palabras: ' + (SRC_LABEL[info.source] || info.source || '—'));
  body.append(srcLine);
  if (info.links && info.links.length) {
    const a = el('a', 'link-btn', 'ver fuente');
    a.href = info.links[0]; a.target = '_blank'; a.rel = 'noopener';
    srcLine.append(document.createTextNode(' · '), a);
  }

  body.append(hxTriggerEditor(info, m));

  const addTag = (t) => { addToPrompt(t); toast('Agregado: ' + t, 'ok'); };
  if (top.length || baseTags.length || genTags.length) {
    if (top.length) {
      body.append(el('div', 'label', 'Palabras clave del entrenamiento'));
      body.append(chips(top, addTag, 'Insertar en el prompt'));
    }
    if (baseTags.length) {
      const lb = el('div', 'label', 'Base (en casi todas las imágenes de entrenamiento)');
      const all = el('button', 'link-btn', 'insertar todas');
      all.type = 'button';
      all.style.marginLeft = '8px';
      all.onclick = () => { addToPrompt(baseTags.join(', ')); toast('Base agregada al prompt', 'ok'); };
      lb.append(all);
      body.append(lb);
      body.append(chips(baseTags, addTag, 'Insertar en el prompt'));
    }
    if (genTags.length) {
      const det = document.createElement('details');
      det.style.marginTop = '6px';
      det.innerHTML = '<summary class="sub" style="cursor:pointer">Apariencia del dataset (' + genTags.length + ')</summary>';
      det.append(chips(genTags, addTag, 'Insertar en el prompt'));
      body.append(det);
    }
  } else {
    body.append(el('div', 'muted', 'Este LoRA no trae ss_tag_frequency (metadata de entrenamiento). Probá con el trigger o buscá el modelo en Civitai.'));
  }

  const actions = el('div', '');
  actions.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;margin-top:14px';

  const bToggle = el('button', 'chip' + (active ? ' active' : ''), active ? 'Quitar LoRA' : 'Agregar LoRA');
  bToggle.type = 'button';
  bToggle.onclick = () => {
    toggleLora(info.name, !S.st.loras.some((x) => x.name === info.name));
    m.hidden = true;
    toast(active ? 'LoRA quitada' : 'LoRA agregada', 'ok');
  };
  actions.append(bToggle);

  const bTag = el('button', 'chip', 'Insertar tag &lt;lora:…&gt;');
  bTag.type = 'button';
  bTag.title = 'Escribe el tag en el prompt (si además está la chip activa, se duplica)';
  bTag.onclick = () => {
    addToPrompt('<lora:' + info.name + ':0.85>');
    toast('Tag insertado en el prompt', 'ok');
  };
  actions.append(bTag);

  if (info.civitai) {
    const a = el('a', 'chip', 'Buscar en Civitai');
    a.href = info.civitai;
    a.target = '_blank';
    a.rel = 'noopener';
    a.style.textDecoration = 'none';
    actions.append(a);
  }

  const bCopy = el('button', 'chip', 'Copiar palabras');
  bCopy.type = 'button';
  bCopy.onclick = async () => {
    try { await navigator.clipboard.writeText(top.join(', ')); toast('Copiado', 'ok'); }
    catch { toast('No se pudo copiar', 'err'); }
  };
  if (top.length) actions.append(bCopy);

  const bDel = el('button', 'chip', 'Eliminar…');
  bDel.type = 'button';
  bDel.title = 'Borra el archivo .safetensors del disco (pide confirmación)';
  bDel.style.cssText = 'color:#ff6b6b;border-color:#ff6b6b66';
  bDel.onclick = () => hxConfirmDelete(info);
  actions.append(bDel);

  body.append(actions);

  m.innerHTML = '';
  const box = el('div', 'modal-box wide');
  const head = el('div', 'modal-head');
  head.innerHTML = '<strong>Palabras clave del LoRA</strong>';
  const x = el('button', 'icon-btn', '✕');
  x.type = 'button';
  x.title = 'Cerrar';
  x.onclick = () => { m.hidden = true; };
  head.append(x);
  box.append(head, body);
  m.append(box);

  try {
    const cover = coverEl('thumb', 'lora', info.name);
    $('#hx-lora-cover', m).append(cover);
  } catch { /* sin cover */ }
}

/* arranque del agregado */
setTimeout(async () => {
  hxInjectBlock();
  await hxLoadChars();
  await hxLoadTags();
  if (!$('#hx-char-block')) hxInjectBlock();
}, 400);

/* --- palabras clave para todos los chips/cards: metadata -> curado -> titulo -> archivo --- */
HX.tags = {};
async function hxLoadTags() {
  try {
    const r = await api('/studio/api/lora-tags');
    HX.tags = r.loras || {};
  } catch (e) {
    console.warn('[hermes] lora-tags:', e.message);
  }
  try { renderLoraChips(); renderLoraGrid($('#lora-grid-page'), $('#lora-search-page').value); } catch (e) { /* vista no montada */ }
}
const _hxLoraTriggersBase = loraTriggers;
loraTriggers = function (l) {
  // Prioriza lo del backend: viene clasificado (clave primero), no por frecuencia cruda.
  const h = HX.tags[l.name];
  const t = (h && h.tags) || [];
  if (t.length) return (h.trigger ? [h.trigger] : []).concat(t.filter((x) => x !== h.trigger)).slice(0, 6);
  return _hxLoraTriggersBase(l) || [];
};

/* --- borrar una LoRA del disco (con confirmación) --- */
function hxConfirmDelete(info) {
  let m = document.getElementById('hx-del');
  if (m) m.remove();
  m = el('div', 'modal');
  m.id = 'hx-del';
  document.body.append(m);
  m.addEventListener('click', (e) => { if (e.target === m) m.remove(); });

  const box = el('div', 'modal-box small');
  const head = el('div', 'modal-head');
  head.innerHTML = '<strong>Eliminar LoRA</strong>';
  const x = el('button', 'icon-btn', '✕');
  x.type = 'button';
  x.onclick = () => m.remove();
  head.append(x);

  const body = el('div', 'modal-body');
  body.innerHTML = `
    <p style="margin:0 0 10px;font-size:13px">Se va a borrar el archivo del disco. No se puede deshacer.</p>
    <div class="sub" style="font-size:12px;word-break:break-all">${esc(info.file || info.name)}</div>`;

  const row = el('div', '');
  row.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;margin-top:16px';
  const cancel = el('button', 'chip', 'Cancelar');
  cancel.type = 'button';
  cancel.onclick = () => m.remove();
  const go = el('button', 'chip', 'Eliminar definitivamente');
  go.type = 'button';
  go.style.cssText = 'background:#ff6b6b;color:#14060a;border-color:#ff6b6b';
  go.onclick = async () => {
    go.disabled = true;
    go.textContent = 'Eliminando…';
    try {
      await api('/studio/api/delete-lora', { name: info.name, confirm: true });
      delete HX.infoCache[info.name];
      delete HX.tags[info.name];
      const lora = document.getElementById('hx-lora');
      if (lora) lora.hidden = true;
      m.remove();
      toast('LoRA eliminada: ' + shortName(info.name), 'ok');
      await loadServer();
      try { renderLoraChips(); renderModelsPage(); } catch (e) { /* vista no montada */ }
    } catch (e) {
      go.disabled = false;
      go.textContent = 'Eliminar definitivamente';
      toast('No se pudo eliminar: ' + e.message, 'err');
    }
  };
  row.append(cancel, go);
  body.append(row);

  box.append(head, body);
  m.append(box);
}

/* la pestaña "Clásica" del sidebar ahora apunta a /classic (la raíz es el Studio) */
document.querySelectorAll('a.nav-btn[href="/"]').forEach((a) => {
  a.href = '/classic';
  a.title = 'Abrir la UI clásica (Gradio)';
});

/* al refrescar modelos/LoRAs desde la UI, recargar tambien las palabras clave */
(function hxHookRefresh() {
  const btn = document.getElementById('refresh-models');
  if (!btn) return;
  const orig = btn.onclick;
  btn.onclick = async (e) => {
    if (orig) await orig.call(btn, e);
    await hxLoadTags();
    HX.infoCache = {};
  };
})();

/* --- boton Liberar memoria (descarga el modelo de RAM/VRAM) --- */
(function hxFreeMemoryButton() {
  const sidebar = document.querySelector('.sidebar');
  if (!sidebar || document.getElementById('hx-free')) return;
  const a = el('a', 'nav-btn');
  a.id = 'hx-free';
  a.href = '#';
  a.title = 'Descarga el modelo de la RAM. La proxima generacion recarga (~15-30 s)';
  a.innerHTML = '<span data-icon="spark"></span><small>Liberar</small>';
  a.onclick = async (e) => {
    e.preventDefault();
    const msg = 'Liberar memoria? Se descarga el modelo de la RAM/VRAM y la proxima generacion tarda ~15-30 s mas en cargar.';
    if (!confirm(msg)) return;
    a.style.opacity = '0.4';
    try {
      const r = await api('/studio/api/free-memory', {});
      toast(r && r.freed_mb > 0 ? ('Memoria liberada: ' + r.freed_mb + ' MB') : 'Memoria liberada', 'ok');
    } catch (err) {
      toast('No se pudo liberar: ' + err.message, 'err');
    }
    a.style.opacity = '';
  };
  const classic = sidebar.querySelector('a.nav-btn[href="/classic"], a.nav-btn[href="/"]');
  if (classic) sidebar.insertBefore(a, classic); else sidebar.append(a);
  if (typeof hydrateIcons === 'function') hydrateIcons();
})();

/* ==============================================================================
   Nube: Google Drive (listar, miniaturas, NSFW, borrar, subida automatica)
   Backend: scripts/drive.py -> /studio/api/drive/*  +  /studio/api/nsfw*
   ============================================================================== */
const DRV = { path: '', busy: false, nsfw: { blur: true, items: {} }, revealed: new Set() };

function hxDriveEnsureUI() {
  const sidebar = document.querySelector('.sidebar');
  if (sidebar && !document.getElementById('hx-drive-btn')) {
    const b = el('button', 'nav-btn');
    b.id = 'hx-drive-btn';
    b.dataset.view = 'drive';
    b.title = 'Google Drive: lo que ya subiste y subida automatica';
    b.innerHTML = '<span data-icon="images"></span><small>Nube</small>';
    b.onclick = () => { hxDriveOpen(); };
    const classic = sidebar.querySelector('a.nav-btn[href="/classic"], a.nav-btn[href="/"]');
    if (classic) sidebar.insertBefore(b, classic); else sidebar.append(b);
  }
  if (!document.getElementById('view-drive')) {
    const v = el('main', 'view');
    v.id = 'view-drive';
    v.style.cssText = 'overflow:auto;flex:1;min-width:0';
    v.innerHTML = `
      <section style="max-width:1180px;margin:0 auto;padding:18px 22px">
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">
          <h2 style="margin:0;font-size:18px">Nube · Google Drive</h2>
          <span id="drv-status" class="sub">…</span>
          <div style="margin-left:auto;display:flex;gap:8px;align-items:center">
            <label class="chip" style="cursor:pointer;display:flex;gap:6px;align-items:center">
              <input type="checkbox" id="drv-blur"> Difuminar NSFW
            </label>
            <label class="chip" style="cursor:pointer;display:flex;gap:6px;align-items:center">
              <input type="checkbox" id="drv-auto"> Auto
            </label>
            <button class="chip" id="drv-upload" type="button">Subir ahora</button>
            <button class="chip" id="drv-refresh" type="button">Refrescar</button>
          </div>
        </div>
        <div id="drv-crumbs" style="margin:14px 0 10px;display:flex;gap:6px;flex-wrap:wrap"></div>
        <div id="drv-grid" class="card-grid"></div>
      </section>`;
    (document.querySelector('.app') || document.body).append(v);
    $('#drv-refresh').onclick = () => { hxDriveStatus(); hxDriveFiles(DRV.path, true); };
    $('#drv-upload').onclick = () => hxDriveUploadNow();
    $('#drv-auto').onchange = (e) => hxDriveAuto(e.target.checked);
    $('#drv-blur').onchange = (e) => hxDriveBlur(e.target.checked);
  }
}

function hxDriveOpen() {
  hxDriveEnsureUI();
  if (typeof showView === 'function') showView('drive');
  else {
    document.querySelectorAll('.view').forEach((x) => x.classList.toggle('active', x.id === 'view-drive'));
    document.querySelectorAll('.nav-btn[data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === 'drive'));
  }
  hxDriveStatus();
  hxDriveFiles(DRV.path, true);
}

async function hxDriveStatus() {
  const line = document.getElementById('drv-status');
  if (!line) return;
  try {
    const s = await api('/studio/api/drive/status');
    const parts = [];
    if (!s.remote_ok) parts.push('⚠ remoto ' + s.remote + ' no responde');
    else parts.push('conectado · ' + s.remote + s.base);
    parts.push(s.pending + ' pendiente(s)');
    if (s.running) parts.push('subiendo…');
    else if (s.last_run) parts.push('última subida: ' + (s.last_uploaded || 0) + ' archivo(s)');
    if (s.last_error) parts.push('error: ' + s.last_error.slice(0, 60));
    line.textContent = parts.join(' · ');
    line.style.color = s.remote_ok ? '' : '#ff6b6b';
    const chk = document.getElementById('drv-auto');
    if (chk) chk.checked = !!s.auto;
  } catch (e) {
    line.textContent = 'Drive no disponible: ' + e.message;
    line.style.color = '#ff6b6b';
  }
}

async function hxDriveNsfwLoad() {
  try {
    const st = await api('/studio/api/nsfw');
    DRV.nsfw = { blur: st.blur !== false, items: st.items || {} };
  } catch (e) { /* sin estado: todo visible */ }
  const chk = document.getElementById('drv-blur');
  if (chk) chk.checked = !!DRV.nsfw.blur;
}

async function hxDriveFiles(path, fresh) {
  DRV.path = path || '';
  DRV.revealed.clear();
  const grid = document.getElementById('drv-grid');
  const crumbs = document.getElementById('drv-crumbs');
  if (!grid) return;
  if (!grid.dataset.loaded || grid.dataset.path !== DRV.path || fresh) {
    grid.innerHTML = '<div class="muted">Cargando…</div>';
  }
  if (!DRV.nsfwLoaded) { await hxDriveNsfwLoad(); DRV.nsfwLoaded = true; }
  try {
    const r = await api('/studio/api/drive/files?path=' + encodeURIComponent(DRV.path));
    if (crumbs) {
      crumbs.innerHTML = '';
      const root = el('button', 'chip' + (DRV.path ? '' : ' active'), 'SD Generadas');
      root.type = 'button'; root.onclick = () => hxDriveFiles('', true);
      crumbs.append(root);
      let acc = '';
      (DRV.path ? DRV.path.split('/') : []).forEach((part) => {
        acc = acc ? acc + '/' + part : part;
        const target = acc;
        const b = el('button', 'chip active', esc(part));
        b.type = 'button'; b.onclick = () => hxDriveFiles(target, true);
        crumbs.append(b);
      });
      (r.dirs || []).forEach((d) => {
        const b = el('button', 'chip', '📁 ' + esc(d.name));
        b.type = 'button'; b.onclick = () => hxDriveFiles(d.path, true);
        crumbs.append(b);
      });
    }
    grid.innerHTML = '';
    grid.dataset.path = DRV.path;
    grid.dataset.loaded = '1';
    if (!r.files.length) {
      grid.append(el('div', 'muted', 'No hay imagenes en esta carpeta.'));
      return;
    }
    r.files.forEach((f) => grid.append(hxDriveCard(f)));
  } catch (e) {
    grid.innerHTML = '';
    grid.append(el('div', 'muted', 'No pude listar Drive: ' + e.message));
  }
}

function hxDriveCard(f) {
  const flagged = !!DRV.nsfw.items[f.path];
  const hidden = flagged && DRV.nsfw.blur && !DRV.revealed.has(f.path);
  const url = '/studio/api/drive/file?path=' + encodeURIComponent(f.path);
  const thumb = '/studio/api/drive/thumb?path=' + encodeURIComponent(f.path);

  const box = el('div', 'm-card');
  box.style.cssText = 'padding:0;overflow:hidden;position:relative';

  const holder = el('div');
  holder.style.cssText = 'position:relative;cursor:pointer';

  const img = el('img');
  img.loading = 'lazy';
  img.decoding = 'async';
  img.style.cssText = 'width:100%;display:block;aspect-ratio:1;object-fit:cover';
  if (hidden) img.style.filter = 'blur(18px)';
  img.src = thumb;
  holder.append(img);

  if (hidden) {
    const ov = el('div', '', '🔞 NSFW<br><span style="font-size:10px;opacity:.8">clic para ver</span>');
    ov.style.cssText = 'position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;'
      + 'background:rgba(6,8,12,.35);color:#fff;font-size:12px;text-align:center;letter-spacing:.5px';
    holder.append(ov);
  }

  holder.onclick = () => {
    if (hidden && !DRV.revealed.has(f.path)) {
      DRV.revealed.add(f.path);
      render();
      return;
    }
    window.open(url, '_blank');
  };

  const cap = el('div');
  cap.style.cssText = 'display:flex;align-items:center;gap:4px;padding:5px 6px';
  const nm = el('div', 'sub', esc(f.name));
  nm.style.cssText = 'font-size:10px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1';
  const bNsfw = el('button', 'chip', flagged ? '🔞' : '🔓');
  bNsfw.type = 'button';
  bNsfw.title = flagged ? 'Quitar marca NSFW' : 'Marcar como NSFW';
  bNsfw.style.cssText = 'padding:2px 6px;font-size:11px;min-width:0';
  if (flagged) bNsfw.style.borderColor = '#ff6b6b';
  bNsfw.onclick = async (ev) => {
    ev.stopPropagation();
    try {
      const r = await api('/studio/api/nsfw/flag', { path: f.path, on: !flagged });
      DRV.nsfw.items = r.items || {};
      DRV.revealed.delete(f.path);
      render();
      toast(flagged ? 'NSFW desmarcado' : 'Marcado como NSFW', 'ok');
    } catch (e) { toast('No se pudo marcar: ' + e.message, 'err'); }
  };
  const bDel = el('button', 'chip', '🗑');
  bDel.type = 'button';
  bDel.title = 'Borrar local y en Drive';
  bDel.style.cssText = 'padding:2px 6px;font-size:11px;min-width:0';
  bDel.onclick = (ev) => { ev.stopPropagation(); hxDriveDelete(f); };
  cap.append(nm, bNsfw, bDel);

  box.append(holder, cap);
  function render() {
    box.replaceWith(hxDriveCard(f));
  }
  return box;
}

async function hxDriveDelete(f) {
  const ok = confirm('¿Borrar "' + f.name + '"?\n\nSe elimina del Google Drive y también el archivo local.\nNo se puede deshacer.');
  if (!ok) return;
  try {
    const r = await api('/studio/api/drive/delete', { path: f.path, cloud: true, local: true });
    toast('Borrada: ' + f.name + ' (local: ' + (r.local || []).length + ')', 'ok');
    hxDriveFiles(DRV.path, true);
  } catch (e) {
    toast('No se pudo borrar: ' + e.message, 'err');
  }
}

async function hxDriveBlur(on) {
  try {
    const r = await api('/studio/api/nsfw/blur', { on: !!on });
    DRV.nsfw.blur = !!r.blur;
    DRV.revealed.clear();
    hxDriveFiles(DRV.path);
    toast('Difuminado NSFW: ' + (DRV.nsfw.blur ? 'activado' : 'desactivado'), 'ok');
  } catch (e) { toast('No se pudo cambiar el difuminado: ' + e.message, 'err'); }
}

async function hxDriveUploadNow() {
  if (DRV.busy) return;
  DRV.busy = true;
  toast('Subiendo lo nuevo a Drive…', 'ok');
  try {
    await api('/studio/api/drive/upload', {});
    const t0 = Date.now();
    const tick = setInterval(async () => {
      const s = await api('/studio/api/drive/status').catch(() => null);
      if (!s) return;
      if (!s.running) {
        clearInterval(tick);
        DRV.busy = false;
        toast('Drive: ' + (s.last_uploaded || 0) + ' archivo(s) subidos', 'ok');
        hxDriveStatus();
        hxDriveFiles(DRV.path, true);
      } else if (Date.now() - t0 > 180000) {
        clearInterval(tick);
        DRV.busy = false;
        toast('La subida sigue en segundo plano', '');
      }
    }, 2500);
  } catch (e) {
    DRV.busy = false;
    toast('No se pudo subir: ' + e.message, 'err');
  }
}

async function hxDriveAuto(on) {
  try {
    const r = await api('/studio/api/drive/auto', { enabled: !!on });
    toast('Subida automatica: ' + (r.auto ? 'activada' : 'desactivada'), 'ok');
    hxDriveStatus();
  } catch (e) {
    toast('No se pudo cambiar el modo automatico: ' + e.message, 'err');
  }
}

setTimeout(() => { try { hxDriveEnsureUI(); hxDriveNsfwLoad().then(() => { DRV.nsfwLoaded = true; }); } catch (e) { console.warn('[hermes] drive ui', e); } }, 600);
