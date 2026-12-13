/* SD Studio — "Escena 3D": pose 1-3 mannequins, frame the camera and photograph a Maniquí 3D control map for the
 * Anima LLLite anima_3dpose_outline_7000 (shaded body, one colour per person, complementary outline ~4 px per 768 px,
 * black background; format of toyxyz/boorupose_outline_10k, see docs/ANIMA_SKILLS.md §21).
 *
 * ES module (loaded after studio.js). Talks to Studio only through window.studioP3D (defined in studio.js):
 *   studioP3D.size()            -> [w, h] current generation size (default framing)
 *   studioP3D.apply({map, regional, scene, w, h}) -> sets the map as the Referencia with type '3d'
 * and exposes window.P3D.open(scene?) for the "Escena 3D" buttons.
 *
 * Posing model: every controllable bone stores an euler [doblar, torcer, inclinar] in degrees, expressed in a frame
 * built from the character's axes at rest (X = character's left, Y = up, Z = forward) and the bone direction, so
 * "doblar" bends forward/back, "torcer" twists around the bone and "inclinar" moves it sideways, the same for every
 * bone. The rotation is carried along by the parent (FK): bone.quaternion = Wp⁻¹ · F·E·F⁻¹ · Wp · rest, with Wp the
 * parent's rest orientation in the character frame and F the bone frame. The gizmo edits the bone directly and the
 * euler is recovered from it (eulerFromBone).
 *
 * Mannequins: vendor/mannequin/{female,male}.glb (Quaternius Universal Base Characters, CC0), UE bone names.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const DEG = Math.PI / 180;

/** Bones the user can pose: UE name -> label. _l/_r = the character's left/right. */
const BONES = {
  pelvis: 'Cadera', spine_01: 'Columna baja', spine_02: 'Columna media', spine_03: 'Pecho', neck_01: 'Cuello', Head: 'Cabeza',
  clavicle_l: 'Hombro izq.', upperarm_l: 'Brazo izq.', lowerarm_l: 'Antebrazo izq.', hand_l: 'Mano izq.',
  clavicle_r: 'Hombro der.', upperarm_r: 'Brazo der.', lowerarm_r: 'Antebrazo der.', hand_r: 'Mano der.',
  thigh_l: 'Muslo izq.', calf_l: 'Pierna izq.', foot_l: 'Pie izq.', thigh_r: 'Muslo der.', calf_r: 'Pierna der.', foot_r: 'Pie der.',
};
/** Child used to get each bone's direction (rest frame). */
const BONE_CHILD = {
  pelvis: 'spine_01', spine_01: 'spine_02', spine_02: 'spine_03', spine_03: 'neck_01', neck_01: 'Head', Head: null,
  clavicle_l: 'upperarm_l', upperarm_l: 'lowerarm_l', lowerarm_l: 'hand_l', hand_l: 'middle_01_l',
  clavicle_r: 'upperarm_r', upperarm_r: 'lowerarm_r', lowerarm_r: 'hand_r', hand_r: 'middle_01_r',
  thigh_l: 'calf_l', calf_l: 'foot_l', foot_l: 'ball_l', thigh_r: 'calf_r', calf_r: 'foot_r', foot_r: 'ball_r',
};
/** Person colours (shaded body) — saturated mid tones like the dataset; the outline is the complementary hue. */
const COLORS = ['#71b84a', '#c8507e', '#4f86cf', '#d0a13a'];
/** Most mannequins in one scene (one colour each; the id pass in photograph() decodes up to 8). */
const MAX_CHARS = COLORS.length;
const HEIGHTS = { female: 1.68, male: 1.8 };
const ASPECTS = [['3:4', 3 / 4], ['2:3', 2 / 3], ['9:16', 9 / 16], ['1:1', 1], ['4:3', 4 / 3], ['3:2', 3 / 2], ['16:9', 16 / 9]];
const UNDO_MAX = 60;

/**
 * Single-character pose presets: bone eulers (degrees, see header) + optional root rotation (degrees, character
 * frame) . After applying, the character is dropped to the floor (lowest point at y = 0) unless keepY.
 * Built and checked with screenshots of the mannequins (docs/POSE_CONTROLNET.md, Escena 3D).
 */
const ARMS_DOWN = { upperarm_l: [0, 0, -72], upperarm_r: [0, 0, -72], lowerarm_l: [12, 0, 0], lowerarm_r: [12, 0, 0] };
const PRESETS = {
  stand: { label: 'De pie', bones: ARMS_DOWN },
  tpose: { label: 'Brazos en cruz (T)', bones: {} },
  sit: { label: 'Sentada en el piso', bones: { thigh_l: [88, 0, 6], thigh_r: [88, 0, 6], upperarm_l: [-25, 0, -70], upperarm_r: [-25, 0, -70], spine_01: [-8, 0, 0] } },
  kneel: { label: 'De rodillas', bones: { ...ARMS_DOWN, calf_l: [-90, 0, 0], calf_r: [-90, 0, 0], thigh_l: [0, 0, 6], thigh_r: [0, 0, 6] } },
  fours: { label: 'En cuatro patas', root: [90, 0, 0], bones: { thigh_l: [90, 0, 6], thigh_r: [90, 0, 6], calf_l: [-90, 0, 0], calf_r: [-90, 0, 0], upperarm_l: [90, 0, -8], upperarm_r: [90, 0, -8], neck_01: [-30, 0, 0], Head: [-20, 0, 0], foot_l: [-40, 0, 0], foot_r: [-40, 0, 0] } },
  supine: { label: 'Acostada boca arriba', root: [-90, 0, 0], bones: { upperarm_l: [0, 0, -70], upperarm_r: [0, 0, -70] } },
  prone: { label: 'Acostada boca abajo', root: [90, 0, 0], bones: { upperarm_l: [0, 0, -70], upperarm_r: [0, 0, -70] } },
  squat: { label: 'En cuclillas', bones: { thigh_l: [100, 0, 18], thigh_r: [100, 0, 18], calf_l: [-125, 0, 0], calf_r: [-125, 0, 0], foot_l: [25, 0, 0], foot_r: [25, 0, 0], spine_01: [15, 0, 0], upperarm_l: [50, 0, -40], upperarm_r: [50, 0, -40] } },
};

const P = {
  ready: false, loading: null,
  renderer: null, scene: null, camera: null, orbit: null, gizmo: null, gizmoHelper: null, grid: null, keyLight: null,
  templates: {},   // kind -> { scene, height } loaded glTF
  chars: [],       // see makeChar()
  sel: -1, bone: '', mode: 'pose',
  aspect: 3 / 4, handles: null, raycaster: new THREE.Raycaster(), undo: [], restoring: false,
  down: null,      // pointerdown position (click vs drag)
};

/* ------------------------------------------------------------------ setup */
async function init() {
  if (P.ready) return;
  if (P.loading) return P.loading;
  P.loading = (async () => {
    const canvas = $('#p3d-canvas');
    P.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: false });
    P.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    P.renderer.outputColorSpace = THREE.SRGBColorSpace;
    P.scene = new THREE.Scene();
    P.scene.background = new THREE.Color(0x000000);
    P.camera = new THREE.PerspectiveCamera(35, P.aspect, 0.05, 100);
    P.camera.position.set(0, 1.2, 4.5);
    P.scene.add(P.camera);
    // Lighting: soft hemisphere + key light attached to the camera (upper left), so the shading follows the view
    // like the dataset renders (glossy bodies lit from the front).
    P.scene.add(new THREE.HemisphereLight(0xffffff, 0x303030, 1.1));
    P.keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
    P.keyLight.position.set(-1.5, 2, 1.5);
    P.camera.add(P.keyLight);
    P.camera.add(P.keyLight.target);
    P.keyLight.target.position.set(0, 0, -3);
    const fill = new THREE.DirectionalLight(0xffffff, 0.6); fill.position.set(2, 0.5, 1); P.camera.add(fill);
    P.grid = new THREE.GridHelper(10, 20, 0x3a3a50, 0x22222e);
    P.scene.add(P.grid);
    P.handles = new THREE.Group(); P.scene.add(P.handles);
    P.orbit = new OrbitControls(P.camera, canvas);
    P.orbit.target.set(0, 0.9, 0); P.orbit.enableDamping = false; P.orbit.update();
    P.orbit.addEventListener('change', render);
    P.gizmo = new TransformControls(P.camera, canvas);
    P.gizmo.setSize(0.8);
    P.gizmoHelper = P.gizmo.getHelper();
    P.scene.add(P.gizmoHelper);
    P.gizmo.addEventListener('dragging-changed', (e) => { P.orbit.enabled = !e.value; if (!e.value) pushUndo(); });
    P.gizmo.addEventListener('objectChange', () => { if (P.mode === 'pose') syncBonePanel(); render(); });
    P.gizmo.addEventListener('change', render);
    const loader = new GLTFLoader();
    const load = (kind) => new Promise((res, rej) => loader.load(`vendor/mannequin/${kind}.glb`, (g) => res(g), undefined, rej));
    const [f, m] = await Promise.all([load('female'), load('male')]);
    P.templates.female = f.scene; P.templates.male = m.scene;
    bindUI();
    P.ready = true;
  })();
  return P.loading;
}

/* ------------------------------------------------------------------ characters */
/**
 * Creates a posable character from a template: root (user transform: position, rotation, height) > holder
 * (normalises size, faces +Z, feet at y=0) > cloned glTF scene. Records each controllable bone's rest data.
 */
function makeChar(kind, color) {
  const root = new THREE.Group(), holder = new THREE.Group();
  const model = SkeletonUtils.clone(P.templates[kind]);
  holder.add(model); root.add(holder); P.scene.add(root);
  let mesh = null; const bones = {};
  model.traverse((o) => { if (o.isSkinnedMesh) mesh = o; if (o.isBone) bones[o.name] = o; });
  mesh.frustumCulled = false;
  mesh.material = new THREE.MeshPhongMaterial({ color, shininess: 55, specular: 0x3a3a3a });
  // Face +Z: the ball of the foot is in front of the ankle.
  root.updateMatrixWorld(true);
  const pf = new THREE.Vector3(), pb = new THREE.Vector3();
  bones.foot_l.getWorldPosition(pf); bones.ball_l.getWorldPosition(pb);
  const fwd = pb.sub(pf).setY(0).normalize();
  holder.rotation.y = Math.atan2(fwd.x, fwd.z) * -1;
  root.updateMatrixWorld(true);
  // Height -> HEIGHTS[kind]; feet on the floor.
  const box = new THREE.Box3().setFromObject(model, true);
  const k = HEIGHTS[kind] / Math.max(0.01, box.max.y - box.min.y);
  holder.scale.setScalar(k);
  root.updateMatrixWorld(true);
  box.setFromObject(model, true);
  holder.position.y = -box.min.y;
  root.updateMatrixWorld(true);
  const c = { kind, color, root, holder, mesh, bones, rest: {}, euler: {}, body: { height: 1, hips: 1 }, origPos: null };
  const rootQinv = new THREE.Quaternion();
  root.getWorldQuaternion(rootQinv).invert();
  for (const name of Object.keys(BONES)) {
    const b = bones[name]; if (!b) continue;
    const pw = new THREE.Quaternion(); b.parent.getWorldQuaternion(pw); pw.premultiply(rootQinv);
    // bone frame F: Y = bone direction, X = character X made orthogonal, Z = X × Y (character frame)
    const p0 = new THREE.Vector3(), p1 = new THREE.Vector3();
    b.getWorldPosition(p0);
    const ch = BONE_CHILD[name] && bones[BONE_CHILD[name]];
    if (ch) ch.getWorldPosition(p1); else p1.copy(p0).add(new THREE.Vector3(0, 0.1, 0));
    root.worldToLocal(p0); root.worldToLocal(p1);
    const y = p1.sub(p0).normalize();
    // Bend axis so that "doblar +" = forward for every limb: spine/neck +X, legs (pointing down) -X, arms (pointing
    // sideways) ∓Y — elbows then bend forward, like knees bend in the leg's plane.
    let x = Math.abs(y.x) > 0.7 ? new THREE.Vector3(0, -Math.sign(y.x), 0) : new THREE.Vector3(y.y < -0.7 ? -1 : 1, 0, 0);
    x.sub(y.clone().multiplyScalar(x.dot(y)));
    if (x.lengthSq() < 1e-4) x.set(0, 0, 1).sub(y.clone().multiplyScalar(y.z));
    x.normalize();
    const z = new THREE.Vector3().crossVectors(x, y).normalize();
    const F = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
    c.rest[name] = { q: b.quaternion.clone(), pw, F };
    c.euler[name] = [0, 0, 0];
  }
  return c;
}
function removeChar(i) {
  const c = P.chars[i]; if (!c) return;
  if (P.gizmo.object && (P.gizmo.object === c.root || Object.values(c.bones).includes(P.gizmo.object))) P.gizmo.detach();
  P.scene.remove(c.root); c.mesh.geometry.dispose(); c.mesh.material.dispose();
  P.chars.splice(i, 1);
  P.sel = Math.min(P.sel, P.chars.length - 1); P.bone = '';
}
/**
 * Right-side bones mirror torcer/abrir so a pose reads the same on both sides: abrir + = away from the body
 * (arm up/out, leg out), torcer + = outward rotation.
 */
const sideSign = (name) => (name.endsWith('_r') ? -1 : 1);
/** Sets one bone from its euler (degrees) — see header formula. */
function applyBone(c, name) {
  const r = c.rest[name], e = c.euler[name], s = sideSign(name); if (!r) return;
  const E = new THREE.Quaternion().setFromEuler(new THREE.Euler(e[0] * DEG, s * e[1] * DEG, s * e[2] * DEG, 'YXZ'));
  const Eq = r.F.clone().multiply(E).multiply(r.F.clone().invert());          // rotation in character axes
  const D = r.pw.clone().invert().multiply(Eq).multiply(r.pw);                 // same rotation in the parent's local space
  c.bones[name].quaternion.copy(D.multiply(r.q));
}
function applyAllBones(c) { for (const n of Object.keys(c.rest)) applyBone(c, n); c.root.updateMatrixWorld(true); }
/** Inverse of applyBone: euler from the bone's current quaternion (after a gizmo drag). */
function eulerFromBone(c, name) {
  const r = c.rest[name]; if (!r) return;
  const D = c.bones[name].quaternion.clone().multiply(r.q.clone().invert());
  const Eq = r.pw.clone().multiply(D).multiply(r.pw.clone().invert());
  const E = r.F.clone().invert().multiply(Eq).multiply(r.F);
  const eu = new THREE.Euler().setFromQuaternion(E, 'YXZ'), s = sideSign(name);
  c.euler[name] = [eu.x / DEG, s * eu.y / DEG, s * eu.z / DEG].map((v) => Math.round(v * 10) / 10);
}
/**
 * Body sliders: height scales the root; "Caderas y muslos" inflates the bind geometry around the pelvis and thighs
 * (vertices pushed away from the bone axis, by skin weight), so it bends without the shearing of non-uniform bone scale.
 */
function applyBody(c) {
  c.root.scale.setScalar(c.body.height);
  const geo = c.mesh.geometry, pos = geo.attributes.position;
  if (!c.origPos) c.origPos = pos.array.slice();
  pos.array.set(c.origPos);
  const s = c.body.hips;
  if (Math.abs(s - 1) > 1e-3) {
    const sk = c.mesh.skeleton, idx = geo.attributes.skinIndex, wt = geo.attributes.skinWeight;
    // bind-space segments (joint -> child joint) of the inflated bones
    const seg = {};
    const jointPos = (name) => { const i = sk.bones.findIndex((b) => b.name === name); return i < 0 ? null : new THREE.Vector3().setFromMatrixPosition(sk.boneInverses[i].clone().invert()); };
    for (const [n, ch, amt] of [['pelvis', 'spine_02', 1], ['thigh_l', 'calf_l', 1], ['thigh_r', 'calf_r', 1], ['calf_l', 'foot_l', 0.35], ['calf_r', 'foot_r', 0.35]]) {
      const i = sk.bones.findIndex((b) => b.name === n), a = jointPos(n), b = jointPos(ch);
      if (i >= 0 && a && b) seg[i] = { a, b, amt };
    }
    const v = new THREE.Vector3(), cp = new THREE.Vector3(), ab = new THREE.Vector3();
    for (let k = 0; k < pos.count; k++) {
      let push = 0; const dir = new THREE.Vector3();
      v.fromArray(c.origPos, k * 3);
      for (let j = 0; j < 4; j++) {
        const sg = seg[idx.getComponent(k, j)], w = wt.getComponent(k, j);
        if (!sg || w <= 0) continue;
        ab.subVectors(sg.b, sg.a);
        const t = Math.max(0, Math.min(1, v.clone().sub(sg.a).dot(ab) / ab.lengthSq()));
        cp.copy(sg.a).addScaledVector(ab, t);
        const off = v.clone().sub(cp);
        dir.addScaledVector(off, w * sg.amt); push += w * sg.amt;
      }
      if (push > 0) { v.addScaledVector(dir, (s - 1)); pos.setXYZ(k, v.x, v.y, v.z); }
    }
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
}
/** Drops the character so its lowest point touches the floor. */
function toFloor(c) {
  c.root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(c.mesh, true);
  c.root.position.y -= box.min.y;
  c.root.updateMatrixWorld(true);
}

/* ------------------------------------------------------------------ scene state (save / undo) */
function serialize() {
  return {
    v: 1, aspect: P.aspect,
    camera: { pos: P.camera.position.toArray(), target: P.orbit.target.toArray(), fov: P.camera.fov },
    chars: P.chars.map((c) => ({
      kind: c.kind, color: c.color, body: { ...c.body },
      root: { p: c.root.position.toArray(), q: c.root.quaternion.toArray() },
      bones: Object.fromEntries(Object.entries(c.euler).filter(([, e]) => e.some((x) => Math.abs(x) > 0.05))),
    })),
  };
}
function deserialize(s) {
  P.restoring = true;
  P.gizmo.detach();
  while (P.chars.length) removeChar(0);
  (s.chars || []).forEach((d) => {
    const c = makeChar(d.kind === 'male' ? 'male' : 'female', d.color || COLORS[P.chars.length % COLORS.length]);
    c.body = { height: 1, hips: 1, ...(d.body || {}) };
    Object.entries(d.bones || {}).forEach(([n, e]) => { if (c.rest[n]) c.euler[n] = e.slice(0, 3); });
    applyBody(c); applyAllBones(c);
    if (d.root) {
      if (d.root.p) c.root.position.fromArray(d.root.p);
      // q = quaternion (saved scenes); r = euler degrees [x, y, z], order YXZ (hand-written starters)
      if (d.root.q) c.root.quaternion.fromArray(d.root.q);
      else if (d.root.r) c.root.quaternion.setFromEuler(new THREE.Euler(d.root.r[0] * DEG, d.root.r[1] * DEG, d.root.r[2] * DEG, 'YXZ'));
    }
    c.root.updateMatrixWorld(true);
    // hand-written starters: at = pelvis world position ([x, null, z]: height from the floor), floor = drop to y 0, + lift
    if (d.at) {
      const pv = c.bones.pelvis.getWorldPosition(new THREE.Vector3());
      c.root.position.x += d.at[0] - pv.x; c.root.position.z += d.at[2] - pv.z;
      if (d.at[1] != null) c.root.position.y += d.at[1] - pv.y;
      c.root.updateMatrixWorld(true);
    }
    if (d.floor) toFloor(c);
    if (d.lift) c.root.position.y += d.lift;
    c.root.updateMatrixWorld(true);
    P.chars.push(c);
  });
  // floor: true -> lift/lower everybody together so the lowest point of the scene touches y = 0
  if (s.floor && P.chars.length) {
    const dy = -sceneBox().min.y;
    P.chars.forEach((c) => { c.root.position.y += dy; c.root.updateMatrixWorld(true); });
  }
  if (s.aspect) setAspect(s.aspect);
  if (s.camera?.preset) {
    P.camera.fov = s.camera.fov || 35; P.camera.updateProjectionMatrix(); camPreset(s.camera.preset);
    // zoom > 1 moves the camera closer than "fit" (cuts the bodies at the frame edge, like the dataset maps)
    if (s.camera.zoom && s.camera.zoom !== 1) {
      P.camera.position.sub(P.orbit.target).divideScalar(s.camera.zoom).add(P.orbit.target);
      P.orbit.update(); render();
    }
  }
  else if (s.camera) {
    P.camera.position.fromArray(s.camera.pos); P.orbit.target.fromArray(s.camera.target);
    P.camera.fov = s.camera.fov || 35; $('#p3d-fov').value = P.camera.fov; $('#p3d-fov-o').textContent = Math.round(P.camera.fov);
    P.camera.updateProjectionMatrix(); P.orbit.update();
  }
  P.sel = P.chars.length ? 0 : -1; P.bone = '';
  P.restoring = false;
  refreshUI();
}
function pushUndo() {
  if (P.restoring) return;
  if (P.mode === 'pose' && P.bone && P.chars[P.sel]) eulerFromBone(P.chars[P.sel], P.bone);
  const s = JSON.stringify(serialize());
  if (P.undo[P.undo.length - 1] !== s) P.undo.push(s);
  if (P.undo.length > UNDO_MAX) P.undo.shift();
}
function undo() {
  if (P.undo.length < 2) return;
  P.undo.pop();
  const sel = P.sel, bone = P.bone;
  deserialize(JSON.parse(P.undo[P.undo.length - 1]));
  P.sel = Math.min(sel, P.chars.length - 1); P.bone = bone;
  refreshUI();
}

/* ------------------------------------------------------------------ selection, handles, gizmo */
function buildHandles() {
  P.handles.clear();
  P.chars.forEach((c, ci) => Object.keys(c.rest).forEach((name) => {
    const big = ci === P.sel;
    const m = new THREE.Mesh(new THREE.SphereGeometry(big ? 0.028 : 0.018, 12, 8),
      new THREE.MeshBasicMaterial({ color: name === P.bone && big ? 0xffd400 : big ? 0xffffff : 0x9a9aa8, depthTest: false, transparent: true, opacity: big ? 0.95 : 0.55 }));
    m.renderOrder = 10; m.userData = { ci, name };
    P.handles.add(m);
  }));
  placeHandles();
}
function placeHandles() {
  const v = new THREE.Vector3();
  P.handles.children.forEach((m) => { const c = P.chars[m.userData.ci]; c.bones[m.userData.name].getWorldPosition(v); m.position.copy(v); });
  P.handles.visible = P.mode === 'pose';
}
function attachGizmo() {
  P.gizmo.detach();
  const c = P.chars[P.sel]; if (!c) return;
  if (P.mode === 'pose') {
    if (!P.bone || !c.bones[P.bone]) return;
    P.gizmo.setMode('rotate'); P.gizmo.setSpace('local'); P.gizmo.attach(c.bones[P.bone]);
  } else {
    P.gizmo.setMode(P.mode === 'move' ? 'translate' : 'rotate'); P.gizmo.setSpace(P.mode === 'move' ? 'world' : 'local');
    P.gizmo.attach(c.root);
  }
}
function pick(e) {
  const r = $('#p3d-canvas').getBoundingClientRect();
  const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  P.raycaster.setFromCamera(ndc, P.camera);
  if (P.mode === 'pose') {
    const h = P.raycaster.intersectObjects(P.handles.children, false)[0];
    if (h) { P.sel = h.object.userData.ci; P.bone = h.object.userData.name; refreshUI(); return; }
  }
  const hit = P.raycaster.intersectObjects(P.chars.map((c) => c.mesh), false)[0];
  if (hit) {
    const ci = P.chars.findIndex((c) => c.mesh === hit.object);
    if (ci !== P.sel) { P.sel = ci; P.bone = ''; }
    if (P.mode === 'pose') P.bone = nearestBone(P.chars[ci], hit.point);
    refreshUI();
  }
}
/** Controllable bone whose segment (joint -> child joint) is closest to a world point. */
function nearestBone(c, p) {
  let best = '', bd = Infinity; const a = new THREE.Vector3(), b = new THREE.Vector3(), cp = new THREE.Vector3();
  for (const name of Object.keys(c.rest)) {
    c.bones[name].getWorldPosition(a);
    const ch = BONE_CHILD[name] && c.bones[BONE_CHILD[name]];
    if (ch) ch.getWorldPosition(b); else b.copy(a);
    const ab = b.clone().sub(a), t = ab.lengthSq() ? Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / ab.lengthSq())) : 0;
    cp.copy(a).addScaledVector(ab, t);
    const d = cp.distanceTo(p);
    if (d < bd) { bd = d; best = name; }
  }
  return best;
}

/* ------------------------------------------------------------------ camera & framing */
function setAspect(a) {
  P.aspect = a;
  const sel = $('#p3d-aspect');
  const best = ASPECTS.reduce((m, x) => (Math.abs(x[1] - a) < Math.abs(m[1] - a) ? x : m), ASPECTS[0]);
  sel.value = String(best[1]);
  fitCanvas();
}
function fitCanvas() {
  const stage = $('#p3d-frame'); if (!stage || !P.renderer) return;
  const W = Math.max(50, stage.clientWidth - 24), H = Math.max(50, stage.clientHeight - 24);
  let w = W, h = W / P.aspect; if (h > H) { h = H; w = H * P.aspect; }
  P.renderer.setSize(Math.floor(w), Math.floor(h), true);
  const pv = $('#p3d-preview'); pv.style.width = Math.floor(w) + 'px'; pv.style.height = Math.floor(h) + 'px';
  P.camera.aspect = P.aspect; P.camera.updateProjectionMatrix();
  render();
}
function sceneBox() {
  const box = new THREE.Box3();
  P.chars.forEach((c) => box.expandByObject(c.mesh, true));
  if (box.isEmpty()) box.set(new THREE.Vector3(-0.5, 0, -0.5), new THREE.Vector3(0.5, 1.7, 0.5));
  return box;
}
/** Camera presets around the characters' bounding box. */
function camPreset(kind) {
  const box = sceneBox(), c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
  const dirs = { front: [0, 0.15, 1], side: [1, 0.15, 0], back: [0, 0.15, -1], above: [0, 1.1, 1], below: [0, -0.45, 1], top: [0, 1, 0.02] };
  const d = new THREE.Vector3(...(dirs[kind] || dirs.front)).normalize();
  if (kind === 'fit') d.copy(P.camera.position).sub(P.orbit.target).normalize();
  // Tight framing: the smallest distance at which the 8 corners of the box fit in the frustum (+6 % margin).
  // The dataset maps fill the frame; with small figures Anima keeps the act but invents its own close-up.
  const tanY = Math.tan((P.camera.fov * DEG) / 2), tanX = tanY * P.aspect;
  const fwd = d.clone().negate(), right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0));
  if (right.lengthSq() < 1e-6) right.set(1, 0, 0);
  right.normalize();
  const up = new THREE.Vector3().crossVectors(right, fwd).normalize();
  let dist = 0.3; void size;
  for (let k = 0; k < 8; k++) {
    const q = new THREE.Vector3(k & 1 ? box.max.x : box.min.x, k & 2 ? box.max.y : box.min.y, k & 4 ? box.max.z : box.min.z).sub(c);
    const z = q.dot(fwd);
    dist = Math.max(dist, Math.abs(q.dot(right)) / tanX - z, Math.abs(q.dot(up)) / tanY - z);
  }
  dist *= 1.06;
  P.orbit.target.copy(c);
  P.camera.position.copy(c).addScaledVector(d, dist);
  P.camera.up.set(0, 1, 0);
  P.orbit.update(); render();
}

/* ------------------------------------------------------------------ map rendering */
/** Output size: framing aspect at ~1 MP, multiples of 16 (Anima LLLite needs it). */
function outSize() {
  const w = Math.round(Math.sqrt(1024 * 1024 * P.aspect) / 16) * 16;
  return [w, Math.round(w / P.aspect / 16) * 16];
}
const ID_MAT = (i) => new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB((i + 1) / 8, 0, 0, THREE.LinearSRGBColorSpace) });
/** Linear view depth (metres) packed in RGB 24 bit; skinning comes from three's chunks. */
const DEPTH_MAT = new THREE.ShaderMaterial({
  uniforms: { uFar: { value: 50 } },
  vertexShader: `#include <common>
#include <skinning_pars_vertex>
varying float vDepth;
void main() {
  #include <skinbase_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  #include <project_vertex>
  vDepth = -mvPosition.z;
}`,
  fragmentShader: `uniform float uFar; varying float vDepth;
void main() {
  float d = floor(clamp(vDepth / uFar, 0.0, 1.0) * 16777215.0);
  float r = floor(d / 65536.0); float g = floor((d - r * 65536.0) / 256.0); float b = d - r * 65536.0 - g * 256.0;
  gl_FragColor = vec4(r / 255.0, g / 255.0, b / 255.0, 1.0);
}`,
});
function readPass(w, h, samples, srgb, setup) {
  const rt = new THREE.WebGLRenderTarget(w, h, { samples, type: THREE.UnsignedByteType });
  if (srgb) rt.texture.colorSpace = THREE.SRGBColorSpace;
  const undo = setup ? setup() : null;
  P.renderer.setRenderTarget(rt); P.renderer.clear(); P.renderer.render(P.scene, P.camera); P.renderer.setRenderTarget(null);
  const buf = new Uint8Array(w * h * 4);
  P.renderer.readRenderTargetPixels(rt, 0, 0, w, h, buf);
  rt.dispose(); undo && undo();
  // flip rows (GL origin is bottom-left)
  const out = new Uint8ClampedArray(w * h * 4), row = w * 4;
  for (let y = 0; y < h; y++) out.set(buf.subarray((h - 1 - y) * row, (h - y) * row), y * row);
  return out;
}
function complement(hex) {
  const c = new THREE.Color(hex), hsl = {}; c.getHSL(hsl);
  return new THREE.Color().setHSL((hsl.h + 0.5) % 1, 1, 0.5);
}
/**
 * Photographs the scene: colour pass (shaded, antialiased), id pass and depth pass (no AA), then draws the
 * complementary outline on person/background, person/person (front body owns the edge) and self-overlap (depth jump)
 * boundaries, dilated to ~4 px per 768 px of short side. Returns {map, regional} PNG blobs and the size.
 */
async function photograph() {
  const [w, h] = outSize();
  const keep = { grid: P.grid.visible, handles: P.handles.visible, giz: P.gizmoHelper.visible };
  P.grid.visible = false; P.handles.visible = false; P.gizmoHelper.visible = false;
  const camAspect = P.camera.aspect; P.camera.aspect = w / h; P.camera.updateProjectionMatrix();
  const color = readPass(w, h, 4, true, null);
  const mats = P.chars.map((c) => c.mesh.material);
  const id = readPass(w, h, 0, false, () => { P.chars.forEach((c, i) => { c.mesh.material = ID_MAT(i); }); return () => P.chars.forEach((c, i) => { c.mesh.material.dispose(); c.mesh.material = mats[i]; }); });
  DEPTH_MAT.uniforms.uFar.value = P.camera.far;
  const dep = readPass(w, h, 0, false, () => { P.chars.forEach((c) => { c.mesh.material = DEPTH_MAT; }); return () => P.chars.forEach((c, i) => { c.mesh.material = mats[i]; }); });
  Object.assign(P.grid, { visible: keep.grid }); P.handles.visible = keep.handles; P.gizmoHelper.visible = keep.giz;
  P.camera.aspect = camAspect; P.camera.updateProjectionMatrix(); render();

  const n = w * h, ids = new Int8Array(n), depth = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = id[i * 4];
    ids[i] = r < 8 ? -1 : Math.round((r / 255) * 8) - 1;
    depth[i] = ((dep[i * 4] * 65536 + dep[i * 4 + 1] * 256 + dep[i * 4 + 2]) / 16777215) * P.camera.far;
  }
  // edge pixels and their owner
  const owner = new Int8Array(n).fill(-1);
  const jump = (a, b) => Math.abs(depth[a] - depth[b]) > 0.045 + 0.015 * Math.min(depth[a], depth[b]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const p = y * w + x, a = ids[p];
    for (const [dx, dy] of [[1, 0], [0, 1]]) {
      const qx = x + dx, qy = y + dy; if (qx >= w || qy >= h) continue;
      const q = qy * w + qx, b = ids[q];
      if (a === b && (a < 0 || !jump(p, q))) continue;
      if (a < 0) owner[q] = b; else if (b < 0) owner[p] = a;
      else if (a !== b) { if (depth[p] <= depth[q]) owner[p] = a; else owner[q] = b; }
      else { if (depth[p] <= depth[q]) owner[p] = a; else owner[q] = b; }
    }
  }
  // dilate (disk) and paint
  const t = Math.max(2, Math.round((4 * Math.min(w, h)) / 768)), rad = t / 2, R = Math.ceil(rad);
  const comp = P.chars.map((c) => complement(c.color)).map((c) => [Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255)]);
  const paint = new Int8Array(n).fill(-1);
  for (let p = 0; p < n; p++) {
    const o = owner[p]; if (o < 0) continue;
    const x = p % w, y = (p / w) | 0;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      if (dx * dx + dy * dy > rad * rad + 0.25) continue;
      const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const q = yy * w + xx;
      // the front person's line wins where two lines overlap
      if (paint[q] < 0 || depth[p] < depth[q]) paint[q] = o;
    }
  }
  const map = new ImageData(w, h), reg = new ImageData(w, h);
  const regCol = P.chars.map((c) => { const k = new THREE.Color(c.color), hsl = {}; k.getHSL(hsl); const v = new THREE.Color().setHSL(hsl.h, 1, 0.5); return [v.r * 255, v.g * 255, v.b * 255]; });
  for (let p = 0; p < n; p++) {
    const o = p * 4, pc = paint[p];
    if (pc >= 0) { map.data[o] = comp[pc][0]; map.data[o + 1] = comp[pc][1]; map.data[o + 2] = comp[pc][2]; }
    else if (ids[p] >= 0) { map.data[o] = color[o]; map.data[o + 1] = color[o + 1]; map.data[o + 2] = color[o + 2]; }
    map.data[o + 3] = 255;
    if (ids[p] >= 0) { const rc = regCol[ids[p]]; reg.data[o] = rc[0]; reg.data[o + 1] = rc[1]; reg.data[o + 2] = rc[2]; }
    reg.data[o + 3] = 255;
  }
  const toBlob = (img) => { const cv = Object.assign(document.createElement('canvas'), { width: w, height: h }); cv.getContext('2d').putImageData(img, 0, 0); return new Promise((res) => cv.toBlob(res, 'image/png')); };
  return { map: await toBlob(map), regional: await toBlob(reg), w, h };
}

/**
 * "8 ángulos": photographs the scene from 8 headings around the orbit target (same height and distance, 45° apart,
 * starting from the current view) and shows them; clicking one moves the camera there and uses that map.
 */
async function photographOrbit() {
  const grid = $('#p3d-orbit-grid');
  if (!grid.hidden) { grid.hidden = true; return; }
  if (!P.chars.length) return;
  const btn = $('#p3d-orbit'); btn.disabled = true;
  const pos0 = P.camera.position.clone(), tgt = P.orbit.target.clone();
  const off = pos0.clone().sub(tgt), shots = [];
  try {
    for (let k = 0; k < 8; k++) {
      P.camera.position.copy(tgt).add(off.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), (k * Math.PI) / 4));
      P.camera.lookAt(tgt);
      const r = await photograph();
      shots.push({ ...r, pos: P.camera.position.clone() });
    }
  } finally {
    P.camera.position.copy(pos0); P.orbit.update(); render(); btn.disabled = false;
  }
  grid.innerHTML = '';
  shots.forEach((s, k) => {
    const b = document.createElement('button'); b.type = 'button';
    const img = new Image(); img.src = URL.createObjectURL(s.map);
    b.append(img, Object.assign(document.createElement('span'), { textContent: k ? `+${k * 45}°` : 'actual' }));
    b.onclick = async () => {
      P.camera.position.copy(s.pos); P.orbit.update(); render(); grid.hidden = true;
      $('#p3d').hidden = true;
      await window.studioP3D?.apply({ map: s.map, regional: s.regional, w: s.w, h: s.h, scene: serialize() });
    };
    grid.append(b);
  });
  grid.hidden = false;
}

/* ------------------------------------------------------------------ UI */
function render() {
  if (!P.ready) return;
  placeHandles();
  P.renderer.render(P.scene, P.camera);
}
function refreshUI() {
  // characters list
  const list = $('#p3d-chars'); list.innerHTML = '';
  P.chars.forEach((c, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'p3d-char' + (i === P.sel ? ' active' : '');
    b.innerHTML = `<i style="background:${c.color}"></i><span>${c.kind === 'male' ? 'Hombre' : 'Mujer'} ${i + 1}</span>`;
    b.onclick = () => { P.sel = i; P.bone = ''; refreshUI(); };
    list.append(b);
  });
  if (!P.chars.length) list.innerHTML = '<p class="tip">Agrega un maniquí con <b>+ Mujer</b> o <b>+ Hombre</b>.</p>';
  $('#p3d-add-f').disabled = $('#p3d-add-m').disabled = P.chars.length >= MAX_CHARS;
  const c = P.chars[P.sel];
  $('#p3d-char-panel').hidden = !c;
  if (c) {
    $('#p3d-height').value = c.body.height; $('#p3d-height-o').textContent = c.body.height.toFixed(2);
    $('#p3d-hips').value = c.body.hips; $('#p3d-hips-o').textContent = c.body.hips.toFixed(2);
  }
  $$('[data-p3d-mode]').forEach((b) => b.classList.toggle('active', b.dataset.p3dMode === P.mode));
  syncBonePanel();
  buildHandles(); attachGizmo(); render();
}
function syncBonePanel() {
  const c = P.chars[P.sel], show = P.mode === 'pose' && c && P.bone && c.rest[P.bone];
  $('#p3d-bone-panel').hidden = !show;
  if (!show) return;
  if (P.gizmo.dragging) eulerFromBone(c, P.bone);
  $('#p3d-bone-name').textContent = BONES[P.bone] || P.bone;
  c.euler[P.bone].forEach((v, k) => { const ax = ['rx', 'ry', 'rz'][k]; $('#p3d-' + ax).value = v; $('#p3d-' + ax + '-o').textContent = Math.round(v) + '°'; });
}
function addChar(kind) {
  if (P.chars.length >= MAX_CHARS) return;
  const c = makeChar(kind, COLORS.find((col) => !P.chars.some((x) => x.color === col)) || COLORS[0]);
  c.root.position.x = P.chars.length ? (P.chars.length % 2 ? 0.7 : -0.7) * Math.ceil(P.chars.length / 2) : 0;
  Object.entries(ARMS_DOWN).forEach(([n, e]) => { if (c.euler[n]) c.euler[n] = e.slice(); }); // start relaxed, not in T
  applyBody(c); applyAllBones(c);
  P.chars.push(c); P.sel = P.chars.length - 1; P.bone = '';
  pushUndo(); refreshUI();
}
function applyPreset(key) {
  const c = P.chars[P.sel], pr = PRESETS[key]; if (!c || !pr) return;
  Object.keys(c.euler).forEach((n) => { c.euler[n] = [0, 0, 0]; });
  Object.entries(pr.bones).forEach(([n, e]) => { if (c.euler[n]) c.euler[n] = e.slice(); });
  applyAllBones(c);
  // the preset's body orientation, keeping the character's current heading (yaw)
  const yaw = new THREE.Euler().setFromQuaternion(c.root.quaternion, 'YXZ').y / DEG;
  const r = pr.root || [0, 0, 0];
  c.root.quaternion.setFromEuler(new THREE.Euler(r[0] * DEG, (r[1] + yaw) * DEG, r[2] * DEG, 'YXZ'));
  if (!pr.keepY) toFloor(c);
  pushUndo(); refreshUI();
}
/** Swaps left/right bones (angles are already mirror-symmetric, see sideSign) and mirrors the spine's twist/lean. */
function mirrorPose() {
  const c = P.chars[P.sel]; if (!c) return;
  const old = JSON.parse(JSON.stringify(c.euler));
  for (const n of Object.keys(c.euler)) {
    const m = n.endsWith('_l') ? n.slice(0, -2) + '_r' : n.endsWith('_r') ? n.slice(0, -2) + '_l' : n;
    const e = old[m] || [0, 0, 0];
    c.euler[n] = m === n ? [e[0], -e[1], -e[2]] : e.slice();
  }
  applyAllBones(c); pushUndo(); refreshUI();
}
async function refreshScenes() {
  const sel = $('#p3d-scenes');
  try {
    const r = await (await fetch('/studio/api/poses3d')).json();
    sel.innerHTML = '';
    (r.scenes || []).forEach((s) => sel.append(new Option(s.name.replace(/_/g, ' '), s.name)));
    if (!sel.options.length) sel.append(new Option('(ninguna)', ''));
  } catch { sel.innerHTML = ''; sel.append(new Option('(servidor sin rutas: reinicia Forge)', '')); }
}
function toast(msg, kind) { if (window.studioP3D?.toast) window.studioP3D.toast(msg, kind); else console.log(msg); }

function bindUI() {
  const sel = $('#p3d-aspect');
  ASPECTS.forEach(([l, v]) => sel.append(new Option(l, String(v))));
  sel.onchange = () => { setAspect(+sel.value); pushUndo(); };
  const ps = $('#p3d-preset');
  ps.append(new Option('Aplicar una pose…', ''));
  Object.entries(PRESETS).forEach(([k, v]) => ps.append(new Option(v.label, k)));
  ps.onchange = () => { if (ps.value) applyPreset(ps.value); ps.value = ''; };
  $('#p3d-add-f').onclick = () => addChar('female');
  $('#p3d-add-m').onclick = () => addChar('male');
  $('#p3d-remove').onclick = () => { removeChar(P.sel); pushUndo(); refreshUI(); };
  $('#p3d-reset-pose').onclick = () => { const c = P.chars[P.sel]; if (!c) return; Object.keys(c.euler).forEach((n) => { c.euler[n] = [0, 0, 0]; }); applyAllBones(c); pushUndo(); refreshUI(); };
  $('#p3d-mirror-pose').onclick = mirrorPose;
  $$('[data-p3d-mode]').forEach((b) => b.onclick = () => { P.mode = b.dataset.p3dMode; refreshUI(); });
  $$('[data-p3d-cam]').forEach((b) => b.onclick = () => { camPreset(b.dataset.p3dCam); pushUndo(); });
  $('#p3d-fov').oninput = (e) => { P.camera.fov = +e.target.value; $('#p3d-fov-o').textContent = e.target.value; P.camera.updateProjectionMatrix(); render(); };
  $('#p3d-fov').onchange = pushUndo;
  const body = (key, out) => {
    const inp = $('#p3d-' + key);
    inp.oninput = () => { const c = P.chars[P.sel]; if (!c) return; c.body[key] = +inp.value; $(out).textContent = (+inp.value).toFixed(2); applyBody(c); render(); };
    inp.onchange = () => { const c = P.chars[P.sel]; if (c) { toFloor(c); render(); } pushUndo(); };
  };
  body('height', '#p3d-height-o'); body('hips', '#p3d-hips-o');
  ['rx', 'ry', 'rz'].forEach((ax, k) => {
    const inp = $('#p3d-' + ax);
    inp.oninput = () => { const c = P.chars[P.sel]; if (!c || !P.bone) return; c.euler[P.bone][k] = +inp.value; $('#p3d-' + ax + '-o').textContent = inp.value + '°'; applyBone(c, P.bone); c.root.updateMatrixWorld(true); render(); };
    inp.onchange = pushUndo;
  });
  $('#p3d-bone-reset').onclick = () => { const c = P.chars[P.sel]; if (!c || !P.bone) return; c.euler[P.bone] = [0, 0, 0]; applyBone(c, P.bone); pushUndo(); refreshUI(); };
  $('#p3d-undo').onclick = undo;
  const canvas = $('#p3d-canvas');
  canvas.addEventListener('pointerdown', (e) => { P.down = { x: e.clientX, y: e.clientY }; });
  canvas.addEventListener('pointerup', (e) => {
    const d = P.down; P.down = null;
    if (!d || e.button !== 0 || P.gizmo.dragging || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) return;
    if (P.gizmo.axis) return; // click on the gizmo itself
    pick(e);
  });
  $('#p3d-preview-btn').onclick = async () => {
    const pv = $('#p3d-preview');
    if (!pv.hidden) { pv.hidden = true; $('#p3d-preview-btn').textContent = 'Ver mapa'; return; }
    const r = await photograph();
    if (pv.src.startsWith('blob:')) URL.revokeObjectURL(pv.src);
    pv.src = URL.createObjectURL(r.map); pv.hidden = false; $('#p3d-preview-btn').textContent = 'Ocultar mapa';
  };
  $('#p3d-orbit').onclick = photographOrbit;
  $('#p3d-use').onclick = async () => {
    if (!P.chars.length) { toast('Agrega al menos un maniquí.', 'err'); return; }
    const r = await photograph();
    $('#p3d').hidden = true;
    await window.studioP3D?.apply({ ...r, scene: serialize() });
  };
  $('#p3d-save').onclick = async () => {
    const name = $('#p3d-name').value.trim(); if (!name) { toast('Ponle un nombre a la escena.', 'err'); return; }
    const r = await fetch('/studio/api/poses3d', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, data: serialize() }) });
    if (!r.ok) { toast('No se pudo guardar: ' + (await r.text()), 'err'); return; }
    toast('Escena guardada.', 'ok'); refreshScenes();
  };
  $('#p3d-load').onclick = async () => {
    const n = $('#p3d-scenes').value; if (!n) return;
    const r = await fetch('/studio/api/poses3d/' + encodeURIComponent(n));
    if (!r.ok) { toast('No se pudo abrir la escena.', 'err'); return; }
    deserialize(await r.json()); pushUndo(); $('#p3d-name').value = n.replace(/_/g, ' ');
  };
  $('#p3d-del').onclick = async () => {
    const n = $('#p3d-scenes').value; if (!n || !confirm(`¿Borrar la escena "${n}"?`)) return;
    await fetch('/studio/api/poses3d/' + encodeURIComponent(n), { method: 'DELETE' }); refreshScenes();
  };
  window.addEventListener('resize', () => { if (!$('#p3d').hidden) fitCanvas(); });
  document.addEventListener('keydown', (e) => {
    if ($('#p3d').hidden || e.target.matches('input, textarea, select')) return;
    if (e.key === 'Escape') { e.stopImmediatePropagation(); $('#p3d').hidden = true; return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); return; }
    const m = { p: 'pose', m: 'move', r: 'turn' }[e.key.toLowerCase()];
    if (m) { P.mode = m; refreshUI(); }
  }, true);
}

/**
 * Opens the editor. With a saved scene (from S.pose.scene3d) it is restored; otherwise a fresh scene starts with
 * one woman and one man side by side, framed for the current generation size.
 */
async function open(scene) {
  $('#p3d').hidden = false;
  try { await init(); } catch (e) { $('#p3d').hidden = true; toast('No se pudo cargar la Escena 3D: ' + e.message, 'err'); return; }
  if (scene) deserialize(scene);
  else if (!P.chars.length) {
    const [w, h] = window.studioP3D?.size?.() || [832, 1216];
    setAspect(w / h);
    addChar('female'); addChar('male');
    P.chars[1].root.position.x = 0.6; P.chars[0].root.position.x = -0.4;
    camPreset('front');
  }
  fitCanvas(); refreshScenes(); refreshUI();
  if (!P.undo.length) pushUndo();
}

window.P3D = { open, _THREE: THREE, _P: P, _cam: camPreset, _photograph: photograph, _serialize: serialize, _deserialize: deserialize, PRESETS };
