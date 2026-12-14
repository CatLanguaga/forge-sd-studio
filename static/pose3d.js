/* SD Studio — "Escena 3D": pose 1-4 mannequins (+ body pieces, ghost props), frame the camera and photograph a Maniquí 3D control map for the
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
/**
 * Finger bones (both rigs have them: thumb/index/middle/ring/pinky _01.._03 per side). They are posed only through
 * hand presets (HAND_PRESETS), never with joint handles, so the view stays readable. Their frame (see makeChar) is
 * built from the hand: doblar + = curl toward the palm, separar + = toward the thumb side, on both hands.
 */
const FINGER_NAMES = ['thumb', 'index', 'middle', 'ring', 'pinky'];
const FINGERS = FINGER_NAMES.flatMap((f) => ['l', 'r'].flatMap((sd) => [1, 2, 3].map((k) => `${f}_0${k}_${sd}`)));
const isFinger = (name) => FINGER_NAMES.some((f) => name.startsWith(f + '_'));
/** Next joint of a finger bone (its direction); _03 ends at the _04_leaf tip. */
const fingerChild = (name) => name.replace(/_0(\d)_/, (m, k) => `_0${+k + 1}${+k === 3 ? '_leaf' : ''}_`);
/**
 * Hand presets: per finger, [doblar of _01, _02, _03, separar of _01] in degrees (thumb: its own curl toward the palm
 * centre). The "Cerrar" slider scales the doblar values (0 = open hand, 1 = the preset).
 */
const HAND_PRESETS = {
  open: { label: 'Abierta', f: { thumb: [0, 0, 0, 0], index: [0, 0, 0, 8], middle: [0, 0, 0, 0], ring: [0, 0, 0, -6], pinky: [0, 0, 0, -12] } },
  relaxed: { label: 'Relajada', f: { thumb: [10, 12, 10, 0], index: [12, 18, 10, 4], middle: [16, 22, 12, 0], ring: [20, 24, 14, -4], pinky: [24, 26, 16, -8] } },
  fist: { label: 'Puño', f: { thumb: [30, 35, 35, 0], index: [85, 95, 65, 0], middle: [88, 95, 65, 0], ring: [88, 95, 65, 0], pinky: [88, 95, 65, 0] } },
  point: { label: 'Señalar', f: { thumb: [30, 35, 35, 0], index: [0, 0, 0, 4], middle: [88, 95, 65, 0], ring: [88, 95, 65, 0], pinky: [88, 95, 65, 0] } },
  peace: { label: 'Paz (V)', f: { thumb: [35, 40, 35, 0], index: [0, 0, 0, 12], middle: [0, 0, 0, -10], ring: [88, 95, 65, 0], pinky: [88, 95, 65, 0] } },
  thumbsup: { label: 'Pulgar arriba', f: { thumb: [-10, 0, 0, 0], index: [85, 95, 65, 0], middle: [88, 95, 65, 0], ring: [88, 95, 65, 0], pinky: [88, 95, 65, 0] } },
  grip: { label: 'Agarrar', f: { thumb: [20, 20, 20, 0], index: [45, 55, 40, 0], middle: [50, 55, 40, 0], ring: [52, 55, 40, 0], pinky: [55, 55, 40, 0] } },
  pinch: { label: 'Pinza', f: { thumb: [28, 30, 30, 0], index: [40, 45, 30, 4], middle: [20, 25, 15, 0], ring: [24, 26, 16, -4], pinky: [28, 28, 18, -8] } },
};
/** Person colours (shaded body) — saturated mid tones like the dataset; the outline is the complementary hue. */
const COLORS = ['#71b84a', '#c8507e', '#4f86cf', '#d0a13a'];
/** Most mannequins in one scene (one colour each; the id pass in photograph() decodes up to 8). */
const MAX_CHARS = COLORS.length;
const HEIGHTS = { female: 1.68, male: 1.8 };
/**
 * Body sliders (1 = the model as is). height scales the root; hips inflates the bind geometry (applyBody);
 * head scales the Head bone; shoulders lengthens the clavicles and legs the thighs and shins (child bone offsets).
 */
const BODY_DEFAULT = { height: 1, hips: 1, head: 1, shoulders: 1, legs: 1 };
/** Bones whose rest offset from the parent is stretched by a body slider: bone -> slider. */
const BODY_OFFSETS = { upperarm_l: 'shoulders', upperarm_r: 'shoulders', calf_l: 'legs', calf_r: 'legs', foot_l: 'legs', foot_r: 'legs' };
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
  // Asymmetric presets (different values per side): symmetric poses read as stiff / "AI-made".
  contra: { label: 'De pie, contrapposto', bones: { upperarm_l: [0, 0, -76], upperarm_r: [12, 0, -62], lowerarm_l: [10, 0, 0], lowerarm_r: [70, 0, 0], pelvis: [0, 0, 5], spine_02: [0, 0, -4], spine_03: [0, 0, -3], thigh_r: [10, 0, 6], calf_r: [-18, 0, 0], thigh_l: [0, 0, 3], neck_01: [0, 0, 4], Head: [-4, 10, 8] } },
  walk: { label: 'Caminando (paso)', bones: { thigh_l: [26, 0, 3], calf_l: [-12, 0, 0], thigh_r: [-16, 0, 3], calf_r: [-28, 0, 0], foot_r: [-15, 0, 0], upperarm_l: [-22, 0, -74], upperarm_r: [26, 0, -74], lowerarm_l: [12, 0, 0], lowerarm_r: [30, 0, 0], pelvis: [0, 6, 0], spine_03: [0, -9, 0], Head: [0, 6, 4] } },
  lean_wall: { label: 'Apoyada en la pared', root: [-7, 0, 0], bones: { upperarm_l: [10, 0, 62], lowerarm_l: [125, 0, 0], upperarm_r: [0, 0, -74], lowerarm_r: [14, 0, 0], thigh_r: [32, 0, 8], calf_r: [-55, 0, 0], thigh_l: [0, 0, 4], pelvis: [0, 0, 4], spine_03: [0, 0, -3], Head: [-6, 12, 10] } },
  kneel_one: { label: 'Una rodilla en el piso', bones: { thigh_l: [88, 0, 8], calf_l: [-92, 0, 0], thigh_r: [-8, 0, 5], calf_r: [-95, 0, 0], foot_r: [-35, 0, 0], spine_01: [6, 0, 0], upperarm_l: [40, 0, -50], lowerarm_l: [40, 0, 0], upperarm_r: [0, 0, -72], lowerarm_r: [15, 0, 0], Head: [4, -8, 5] } },
  sit_knee: { label: 'Sentada, una rodilla arriba', bones: { thigh_l: [86, 0, 10], calf_l: [-8, 0, 0], thigh_r: [122, 0, 14], calf_r: [-132, 0, 0], upperarm_l: [-28, 0, -68], upperarm_r: [62, 0, -28], lowerarm_r: [38, 0, 0], spine_01: [-6, 0, 0], Head: [0, 10, 6] } },
  side_lie: { label: 'Acostada de costado', root: [0, 0, 90], bones: { thigh_l: [38, 0, 0], calf_l: [-62, 0, 0], thigh_r: [18, 0, 0], calf_r: [-28, 0, 0], upperarm_r: [95, 0, 30], lowerarm_r: [110, 0, 0], upperarm_l: [20, 0, -70], lowerarm_l: [25, 0, 0], spine_02: [8, 0, 0], neck_01: [0, 0, -12] } },
  squat: { label: 'En cuclillas', bones: { thigh_l: [100, 0, 18], thigh_r: [100, 0, 18], calf_l: [-125, 0, 0], calf_r: [-125, 0, 0], foot_l: [25, 0, 0], foot_r: [25, 0, 0], spine_01: [15, 0, 0], upperarm_l: [50, 0, -40], upperarm_r: [50, 0, -40] } },
};

const P = {
  ready: false, loading: null,
  renderer: null, scene: null, camera: null, orbit: null, gizmo: null, gizmoHelper: null, grid: null, keyLight: null,
  templates: {},   // kind -> { scene, height } loaded glTF
  chars: [],       // see makeChar()
  sel: -1, bone: '', mode: 'pose',
  aspect: 3 / 4, roll: 0, props: null, selProp: -1, part: null, handles: null, raycaster: new THREE.Raycaster(), undo: [], restoring: false,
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
    P.props = new THREE.Group(); P.scene.add(P.props);
    P.orbit = new OrbitControls(P.camera, canvas);
    P.orbit.target.set(0, 0.9, 0); P.orbit.enableDamping = false; P.orbit.update();
    P.orbit.addEventListener('change', render);
    P.gizmo = new TransformControls(P.camera, canvas);
    P.gizmo.setSize(0.8);
    P.gizmoHelper = P.gizmo.getHelper();
    P.scene.add(P.gizmoHelper);
    P.ikTarget = new THREE.Object3D(); P.scene.add(P.ikTarget); // what the gizmo drags in "Alcanzar" (invisible)
    P.gizmo.addEventListener('dragging-changed', (e) => {
      P.orbit.enabled = !e.value;
      if (!e.value) { pushUndo(); if (P.mode === 'reach') attachGizmo(); } // target back on the (maybe clamped) hand
    });
    P.gizmo.addEventListener('objectChange', () => {
      if (P.mode === 'pose') syncBonePanel();
      if (P.mode === 'reach' && P.ikEnd && P.chars[P.sel]) solveIK(P.chars[P.sel], P.ikEnd, P.ikTarget.position);
      render();
    });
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
  // own copy of the geometry: SkeletonUtils.clone shares it with the template, and applyBody edits vertices in place
  // (shared, the hips of one mannequin leaked into every other of the same kind and into the next scene)
  mesh.geometry = mesh.geometry.clone();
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
  const c = { kind, color, root, holder, mesh, bones, rest: {}, euler: {}, body: { ...BODY_DEFAULT }, origPos: null, parts: [], anchors: {} };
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
    // qw / sw = the bone's rest orientation and scale in the character frame (anchors of the body parts, see anchorOf)
    const qw = new THREE.Quaternion(); b.getWorldQuaternion(qw); qw.premultiply(rootQinv);
    const sw = b.getWorldScale(new THREE.Vector3()).x;
    c.rest[name] = { q: b.quaternion.clone(), pw, F, qw, sw };
    c.euler[name] = [0, 0, 0];
  }
  // finger bones: y = finger direction; x = d × t so doblar + curls toward t (palm normal; thumb: palm centre),
  // z = t's part across the finger -> separar + = toward the thumb (the side sign mirrors it like the other bones)
  const cp = (n) => { const v = new THREE.Vector3(); bones[n].getWorldPosition(v); return root.worldToLocal(v); };
  for (const sd of ['l', 'r']) {
    if (!bones[`middle_01_${sd}`] || !bones[`index_01_${sd}`] || !bones[`pinky_01_${sd}`]) continue;
    const hand = cp(`hand_${sd}`), h = cp(`middle_01_${sd}`).sub(hand).normalize();
    const across = cp(`index_01_${sd}`).sub(cp(`pinky_01_${sd}`)).normalize();
    const palm = new THREE.Vector3().crossVectors(h, across).normalize().multiplyScalar(sd === 'r' ? -1 : 1);
    for (const name of FINGERS.filter((n) => n.endsWith('_' + sd))) {
      const b = bones[name], chn = bones[fingerChild(name)]; if (!b || !chn) continue;
      const pw = new THREE.Quaternion(); b.parent.getWorldQuaternion(pw); pw.premultiply(rootQinv);
      const y = cp(fingerChild(name)).sub(cp(name)).normalize();
      const t = name.startsWith('thumb') ? cp(`middle_01_${sd}`).sub(cp(name)).normalize().addScaledVector(palm, 0.8).normalize() : palm.clone();
      const x = new THREE.Vector3().crossVectors(y, t);
      if (x.lengthSq() < 1e-6) continue;
      x.normalize();
      const z = new THREE.Vector3().crossVectors(x, y).normalize();
      const F = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
      const qw = new THREE.Quaternion(); b.getWorldQuaternion(qw); qw.premultiply(rootQinv);
      c.rest[name] = { q: b.quaternion.clone(), pw, F, qw, sw: b.getWorldScale(new THREE.Vector3()).x, finger: true };
      c.euler[name] = [0, 0, 0];
    }
  }
  c.hands = {};
  c.restPos = Object.fromEntries(Object.keys(BODY_OFFSETS).filter((n) => bones[n]).map((n) => [n, bones[n].position.clone()]));
  c.headScale = bones.Head ? bones.Head.scale.clone() : null;
  return c;
}
/**
 * Sets one hand from a preset (HAND_PRESETS key, '' = flat rest hand) and a closing amount k (0..1, scales doblar).
 * Writes the finger eulers (saved in "bones" like any other) and remembers {p, k} in c.hands for the UI.
 */
function applyHand(c, sd, preset, k = 1) {
  const pr = HAND_PRESETS[preset];
  for (const f of FINGER_NAMES) {
    const v = pr ? pr.f[f] : [0, 0, 0, 0];
    [1, 2, 3].forEach((j) => {
      const n = `${f}_0${j}_${sd}`; if (!c.euler[n]) return;
      c.euler[n] = [Math.round(v[j - 1] * k * 10) / 10, 0, j === 1 ? v[3] : 0];
      applyBone(c, n);
    });
  }
  if (pr) c.hands[sd] = { p: preset, k }; else delete c.hands[sd];
  c.root.updateMatrixWorld(true);
}
/**
 * "Alcanzar" (IK): end effector -> [upper, lower] bones. Dragging a hand or foot moves its two-bone chain so the
 * effector lands on the target, keeping the elbow / knee in its current bend plane.
 */
const IK_CHAINS = { hand_l: ['upperarm_l', 'lowerarm_l'], hand_r: ['upperarm_r', 'lowerarm_r'], foot_l: ['thigh_l', 'calf_l'], foot_r: ['thigh_r', 'calf_r'] };
/** Rotates a bone in world space by q (world rotation), keeping its parent. */
function rotateBoneWorld(b, q) {
  const pw = new THREE.Quaternion(), bw = new THREE.Quaternion();
  b.parent.getWorldQuaternion(pw); b.getWorldQuaternion(bw);
  b.quaternion.copy(pw.invert().multiply(q.clone().multiply(bw)));
  b.updateMatrixWorld(true);
}
/**
 * Two-bone IK (law of cosines). A = upper joint, B = elbow/knee, C = effector; the target is clamped to the reachable
 * shell. The new elbow / knee goes toward an anatomical pole: knee forward, elbow back (rest pose, character frame),
 * turned with the upper bone's current rotation. Then upper is aimed at the new elbow and lower at
 * the target, and both eulers are read back (eulerFromBone) so undo, JSON and the bone sliders keep working.
 * @param c character; @param end effector bone (IK_CHAINS key); @param target world position (THREE.Vector3)
 * @param poleHint optional world direction for the elbow / knee (scripts: arms reaching around another body, where
 *   the anatomical "elbow back" would send the forearm through her); the UI does not pass it.
 */
function solveIK(c, end, target, poleHint = null) {
  const [un, ln] = IK_CHAINS[end] || []; if (!un) return;
  const ub = c.bones[un], lb = c.bones[ln], eb = c.bones[end];
  c.root.updateMatrixWorld(true);
  const A = ub.getWorldPosition(new THREE.Vector3()), B = lb.getWorldPosition(new THREE.Vector3()), C = eb.getWorldPosition(new THREE.Vector3());
  const l1 = A.distanceTo(B), l2 = B.distanceTo(C);
  const toT = target.clone().sub(A);
  const d = Math.min(Math.max(toT.length(), Math.abs(l1 - l2) + 1e-3), l1 + l2 - 1e-4);
  const dir = toT.lengthSq() > 1e-10 ? toT.normalize() : C.clone().sub(A).normalize();
  // anatomical pole: knee forward / elbow back in the rest pose (character frame), carried by the upper bone's current
  // rotation (so twisting the thigh or arm swings the knee or elbow); the old elbow only if that is along A->T
  const rq = c.root.getWorldQuaternion(new THREE.Quaternion());
  const delta = ub.getWorldQuaternion(new THREE.Quaternion()).multiply(rq.clone().multiply(c.rest[un].qw).invert());
  let pole = poleHint ? poleHint.clone() : new THREE.Vector3(0, 0, un.startsWith('thigh') ? 1 : -1).applyQuaternion(rq).applyQuaternion(delta);
  pole.addScaledVector(dir, -pole.dot(dir));
  if (pole.length() < 0.15) { pole = B.clone().sub(A); pole.addScaledVector(dir, -pole.dot(dir)); }
  pole.normalize();
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const B2 = A.clone().addScaledVector(dir, a).addScaledVector(pole, h), T2 = A.clone().addScaledVector(dir, d);
  rotateBoneWorld(ub, new THREE.Quaternion().setFromUnitVectors(B.clone().sub(A).normalize(), B2.clone().sub(A).normalize()));
  const B3 = lb.getWorldPosition(new THREE.Vector3()), C3 = eb.getWorldPosition(new THREE.Vector3());
  rotateBoneWorld(lb, new THREE.Quaternion().setFromUnitVectors(C3.sub(B3).normalize(), T2.clone().sub(B3).normalize()));
  eulerFromBone(c, un); eulerFromBone(c, ln);
}
function removeChar(i) {
  const c = P.chars[i]; if (!c) return;
  if (P.gizmo.object && (P.gizmo.object === c.root || Object.values(c.bones).includes(P.gizmo.object) || c.parts.includes(P.gizmo.object))) P.gizmo.detach();
  c.parts.slice().forEach((g) => removePart(c, g));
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
  // proportions: offsets of the child bones (clavicle, thigh, shin length) and the head bone's scale
  Object.entries(c.restPos || {}).forEach(([n, p0]) => c.bones[n].position.copy(p0).multiplyScalar(c.body[BODY_OFFSETS[n]] ?? 1));
  if (c.headScale) c.bones.Head.scale.copy(c.headScale).multiplyScalar(c.body.head ?? 1);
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
    camera: { pos: P.camera.position.toArray(), target: P.orbit.target.toArray(), fov: P.camera.fov, ...(P.roll ? { roll: P.roll } : {}) },
    chars: P.chars.map((c) => ({
      kind: c.kind, color: c.color, body: { ...c.body },
      root: { p: c.root.position.toArray(), q: c.root.quaternion.toArray() },
      bones: Object.fromEntries(Object.entries(c.euler).filter(([, e]) => e.some((x) => Math.abs(x) > 0.05))),
      ...(Object.keys(c.hands).length ? { hands: JSON.parse(JSON.stringify(c.hands)) } : {}),
      ...(c.parts.length ? { parts: c.parts.map((g) => ({ kind: g.userData.kind, bone: g.userData.bone, p: g.position.toArray(), q: g.quaternion.toArray(),
        s: g.scale.toArray(), prm: { ...g.userData.prm }, ...(g.userData.inMap ? {} : { map: false }) })) } : {}),
    })),
    ...(P.views.length ? { views: JSON.parse(JSON.stringify(P.views)) } : {}),
    ...(P.props.children.length ? { props: P.props.children.map((g) => ({ kind: g.userData.kind, p: g.position.toArray(), q: g.quaternion.toArray(), s: g.scale.toArray() })) } : {}),
  };
}
function deserialize(s) {
  P.restoring = true;
  P.gizmo.detach();
  while (P.chars.length) removeChar(0);
  (s.chars || []).forEach((d) => {
    const c = makeChar(d.kind === 'male' ? 'male' : 'female', d.color || COLORS[P.chars.length % COLORS.length]);
    c.body = { ...BODY_DEFAULT, ...(d.body || {}) };
    // hands: {l: 'peace'} (hand-written) or {l: {p, k}} (saved); the finger eulers in "bones" then win
    Object.entries(d.hands || {}).forEach(([sd, h]) => { if (sd === 'l' || sd === 'r') applyHand(c, sd, typeof h === 'string' ? h : h.p, typeof h === 'string' ? 1 : h.k ?? 1); });
    Object.entries(d.bones || {}).forEach(([n, e]) => { if (c.rest[n]) c.euler[n] = e.slice(0, 3); });
    if (d.naturalize != null) naturalize(c, +d.naturalize); // hand-written scenes: "naturalize": <seed>
    applyBody(c); applyAllBones(c);
    (d.parts || []).forEach((pd) => makePart(c, pd.kind, pd));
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
  // props: q = quaternion (saved), r = euler degrees YXZ (hand-written); s = scale (number or [x, y, z])
  clearProps();
  (s.props || []).forEach((d) => {
    const g = makeProp(d.kind); if (!g) return;
    if (d.p) g.position.fromArray(d.p);
    if (d.q) g.quaternion.fromArray(d.q);
    else if (d.r) g.quaternion.setFromEuler(new THREE.Euler(d.r[0] * DEG, d.r[1] * DEG, d.r[2] * DEG, 'YXZ'));
    if (d.s != null) Array.isArray(d.s) ? g.scale.fromArray(d.s) : g.scale.setScalar(+d.s);
  });
  if (s.aspect) setAspect(s.aspect);
  setRoll(s.camera?.roll || 0);
  P.views = Array.isArray(s.views) ? s.views.filter((v) => v && v.name && v.pos && v.target) : []; fillViews();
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
  P.sel = P.chars.length ? 0 : -1; P.bone = ''; P.selProp = -1; P.part = null;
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
  if (P.mode === 'reach') { // "Alcanzar": only the hands and feet of the selected character, in orange
    const c = P.chars[P.sel];
    if (c) Object.keys(IK_CHAINS).forEach((name) => {
      const m = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8),
        new THREE.MeshBasicMaterial({ color: name === P.ikEnd ? 0xffd400 : 0xff8a1f, depthTest: false, transparent: true, opacity: 0.95 }));
      m.renderOrder = 10; m.userData = { ci: P.sel, name }; P.handles.add(m);
    });
    placeHandles(); return;
  }
  P.chars.forEach((c, ci) => Object.keys(c.rest).filter((n) => !c.rest[n].finger).forEach((name) => {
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
  // handles can outlive their character while a scene with fewer people loads (rebuilt right after)
  P.handles.children.forEach((m) => { const b = P.chars[m.userData.ci]?.bones[m.userData.name]; if (!b) return; b.getWorldPosition(v); m.position.copy(v); });
  P.handles.visible = P.mode === 'pose' || P.mode === 'reach';
}
function attachGizmo() {
  P.gizmo.detach();
  // a selected prop or body piece takes the gizmo outside "Posar" (move = world axes, turn/scale = its own)
  const g = P.mode === 'pose' ? null : P.part && partOwner(P.part) ? P.part : P.selProp >= 0 ? P.props.children[P.selProp] : null;
  if (g) {
    P.gizmo.setMode({ move: 'translate', scale: 'scale' }[P.mode] || 'rotate'); P.gizmo.setSpace(P.mode === 'move' ? 'world' : 'local');
    P.gizmo.attach(g); return;
  }
  if (P.mode === 'scale') return; // "Escalar" is for props and pieces only
  const c = P.chars[P.sel]; if (!c) return;
  if (P.mode === 'reach') {
    if (!P.ikEnd || !c.bones[P.ikEnd]) return;
    c.bones[P.ikEnd].getWorldPosition(P.ikTarget.position); P.ikTarget.updateMatrixWorld();
    P.gizmo.setMode('translate'); P.gizmo.setSpace('world'); P.gizmo.attach(P.ikTarget); return;
  }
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
  if (P.mode === 'pose' || P.mode === 'reach') {
    const h = P.raycaster.intersectObjects(P.handles.children, false)[0];
    if (h) { P.sel = h.object.userData.ci; P[P.mode === 'reach' ? 'ikEnd' : 'bone'] = h.object.userData.name; refreshUI(); return; }
  }
  const hit = P.raycaster.intersectObjects(P.chars.map((c) => c.mesh), false)[0];
  // props and pieces are only pickable outside "Posar" (they must not steal clicks meant for joints); a piece half
  // sunk in its body still wins a near tie with the body (2 cm)
  const pp = P.mode === 'pose' ? null : P.raycaster.intersectObjects(P.chars.flatMap((c) => c.parts), true)[0];
  const ph = P.mode === 'pose' ? null : P.raycaster.intersectObjects(P.props.children, true)[0];
  if (pp && (!hit || pp.distance < hit.distance + 0.02) && (!ph || pp.distance <= ph.distance)) {
    const g = pp.object.parent, c = partOwner(g);
    P.part = g; P.selProp = -1; P.sel = P.chars.indexOf(c); P.bone = ''; refreshUI(); return;
  }
  if (ph && (!hit || ph.distance < hit.distance)) {
    let g = ph.object; while (g.parent && g.parent !== P.props) g = g.parent;
    P.selProp = P.props.children.indexOf(g); P.part = null; refreshUI(); return;
  }
  if (hit) {
    P.selProp = -1; P.part = null;
    const ci = P.chars.findIndex((c) => c.mesh === hit.object);
    if (ci !== P.sel) { P.sel = ci; P.bone = ''; P.ikEnd = ''; }
    if (P.mode === 'pose') P.bone = nearestBone(P.chars[ci], hit.point);
    refreshUI();
  }
}
/** Controllable bone whose segment (joint -> child joint) is closest to a world point. */
function nearestBone(c, p) {
  let best = '', bd = Infinity; const a = new THREE.Vector3(), b = new THREE.Vector3(), cp = new THREE.Vector3();
  for (const name of Object.keys(c.rest)) {
    if (c.rest[name].finger) continue;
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
  const th = $('#p3d-thirds'); if (th) { th.style.width = Math.floor(w) + 'px'; th.style.height = Math.floor(h) + 'px'; }
  P.camera.aspect = P.aspect; P.camera.updateProjectionMatrix();
  render();
}
function sceneBox() {
  const box = new THREE.Box3();
  P.chars.forEach((c) => box.expandByObject(c.mesh, true));
  if (box.isEmpty()) box.set(new THREE.Vector3(-0.5, 0, -0.5), new THREE.Vector3(0.5, 1.7, 0.5));
  return box;
}
/** FOV from code (presets, lenses, "Variar cámara"), keeping the FOV slider in sync. */
function setFov(f) {
  P.camera.fov = Math.round(f * 10) / 10; P.camera.updateProjectionMatrix();
  const inp = document.getElementById('p3d-fov'), out = document.getElementById('p3d-fov-o');
  if (inp) inp.value = P.camera.fov;
  if (out) out.textContent = Math.round(P.camera.fov);
}
/** Character closest to character i (pelvis to pelvis), or null when it is alone. */
function otherChar(i) {
  const c = P.chars[i]; if (!c) return null;
  const a = c.bones.pelvis.getWorldPosition(new THREE.Vector3());
  let best = null, bd = Infinity;
  P.chars.forEach((o, j) => { if (j === i) return; const d = o.bones.pelvis.getWorldPosition(new THREE.Vector3()).distanceTo(a); if (d < bd) { bd = d; best = o; } });
  return best;
}
/**
 * Camera placed on a character (the selected one, or the first):
 *   pov      -> at its eyes looking at the closest other character (its body centre), wide lens (70°);
 *   shoulder -> over its shoulder on the other's side (90 cm behind the head, 35 cm out) looking at the other's head (40°).
 * Alone, it looks at the scene centre. Returns false when there are no characters.
 */
function camFromChar(kind) {
  const c = P.chars[P.sel] || P.chars[0]; if (!c) return false;
  const o = otherChar(P.chars.indexOf(c));
  const wp = (ch, n) => ch.bones[n].getWorldPosition(new THREE.Vector3());
  const head = wp(c, 'Head');
  let tgt;
  if (!o) tgt = sceneBox().getCenter(new THREE.Vector3());
  else if (kind === 'pov') tgt = new THREE.Box3().setFromObject(o.mesh, true).getCenter(new THREE.Vector3());
  else tgt = wp(o, 'Head');
  let pos;
  if (kind === 'pov') {
    // the Head joint sits at the base of the skull: eyes ~9 cm above it; then 12 cm towards the target so the
    // character's own face stays behind the near plane
    const eye = head.clone().add(new THREE.Vector3(0, 0.09 * c.body.height, 0));
    pos = eye.clone().addScaledVector(tgt.clone().sub(eye).normalize(), 0.12);
    setFov(70);
  } else {
    // Classic over-the-shoulder: 0.9 m behind the head on the line head -> target and 0.35 m to the side (towards
    // the shoulder closer to the target), slightly above. The line of sight then clears the own head by ~20 cm and
    // the head/shoulder sits at the frame edge as a foreground mass.
    const fwd = tgt.clone().sub(head).setY(0); if (fwd.lengthSq() < 1e-6) fwd.set(0, 0, 1); fwd.normalize();
    let side = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), fwd).normalize();
    const shL = wp(c, 'clavicle_l'), shR = wp(c, 'clavicle_r');
    const near = shL.distanceTo(tgt) < shR.distanceTo(tgt) ? shL : shR;
    if (near.clone().sub(head).dot(side) < 0) side.negate();
    pos = head.clone().addScaledVector(fwd, -0.9).addScaledVector(side, 0.35).add(new THREE.Vector3(0, 0.06, 0));
    setFov(40);
  }
  P.orbit.target.copy(tgt); P.camera.position.copy(pos); P.camera.up.set(0, 1, 0);
  P.orbit.update(); render();
  return true;
}
/** Camera presets around the characters' bounding box (plus pov / shoulder, placed on a character). */
function camPreset(kind) {
  if (kind === 'pov' || kind === 'shoulder') { camFromChar(kind); return; }
  const box = sceneBox(), c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
  // q34l/q34r = three-quarter view 40° to each side; worm = worm's-eye, the camera almost on the floor looking up
  const dirs = { front: [0, 0.15, 1], side: [1, 0.15, 0], back: [0, 0.15, -1], above: [0, 1.1, 1], below: [0, -0.45, 1], top: [0, 1, 0.02],
    q34l: [-0.64, 0.25, 0.77], q34r: [0.64, 0.25, 0.77], worm: [0, -0.75, 1] };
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
  if (kind === 'worm' && P.camera.position.y < 0.05) P.camera.position.y = 0.05; // never under the floor
  P.camera.up.set(0, 1, 0);
  P.orbit.update(); render();
}
/** Focal lengths (mm, full-frame 24 mm sensor height) -> vertical FOV; changing lens keeps the framing (dolly zoom). */
const LENSES = [24, 35, 50, 85];
function setLens(mm) {
  const f = Math.round(((2 * Math.atan(12 / mm)) / DEG) * 10) / 10, tgt = P.orbit.target; // rounded like setFov, so the dolly matches
  const off = P.camera.position.clone().sub(tgt).multiplyScalar(Math.tan((P.camera.fov * DEG) / 2) / Math.tan((f * DEG) / 2));
  P.camera.position.copy(tgt).add(off);
  setFov(f); P.orbit.update(); render();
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
/** Same pass for rigid meshes (body parts): a separate material so each keeps its own (non-)skinning program. */
const DEPTH_MAT_RIGID = DEPTH_MAT.clone();
function readPass(w, h, samples, srgb, setup) {
  applyRoll();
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
async function photograph(opts = {}) {
  const [w, h] = outSize();
  const keep = { grid: P.grid.visible, handles: P.handles.visible, giz: P.gizmoHelper.visible, props: P.props.visible };
  P.grid.visible = false; P.handles.visible = false; P.gizmoHelper.visible = false; P.props.visible = false; // ghost props never reach the map
  // every mesh of each person: the body plus its pieces that go in the map; the others are hidden like props
  const meshes = [], ghosts = [];
  P.chars.forEach((c, i) => {
    meshes.push([c.mesh, i]);
    c.parts.forEach((g) => { if (!g.userData.inMap) { if (g.visible) { g.visible = false; ghosts.push(g); } } else g.children.forEach((m) => meshes.push([m, i])); });
  });
  const mats = meshes.map(([m]) => m.material), restore = () => meshes.forEach(([m], k) => { m.material = mats[k]; });
  const camAspect = P.camera.aspect; P.camera.aspect = w / h; P.camera.updateProjectionMatrix();
  const color = readPass(w, h, 4, true, null);
  const idMats = P.chars.map((c, i) => ID_MAT(i));
  const id = readPass(w, h, 0, false, () => { meshes.forEach(([m, i]) => { m.material = idMats[i]; }); return () => { restore(); idMats.forEach((m) => m.dispose()); }; });
  DEPTH_MAT.uniforms.uFar.value = DEPTH_MAT_RIGID.uniforms.uFar.value = P.camera.far;
  const dep = readPass(w, h, 0, false, () => { meshes.forEach(([m]) => { m.material = m.isSkinnedMesh ? DEPTH_MAT : DEPTH_MAT_RIGID; }); return restore; });
  const pose2d = opts.extras ? openposePoints(w, h) : null; // projected with the map's camera (aspect + roll)
  ghosts.forEach((g) => { g.visible = true; });
  Object.assign(P.grid, { visible: keep.grid }); P.handles.visible = keep.handles; P.gizmoHelper.visible = keep.giz; P.props.visible = keep.props;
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
  // visible height of each person (fraction of the frame): the adapter loses grip on small figures (< ~18 %)
  const top = new Array(P.chars.length).fill(h), bot = new Array(P.chars.length).fill(-1);
  for (let p = 0; p < n; p++) { const i = ids[p]; if (i < 0) continue; const y = (p / w) | 0; if (y < top[i]) top[i] = y; if (y > bot[i]) bot[i] = y; }
  const area = new Array(P.chars.length).fill(0);
  for (let p = 0; p < n; p++) if (ids[p] >= 0) area[ids[p]]++;
  // area: visible share of the frame; a person under ~5 % (mostly hidden behind another) is the one that fails
  const figures = P.chars.map((c, i) => ({ i, frac: bot[i] < 0 ? 0 : (bot[i] - top[i] + 1) / h, cut: bot[i] >= h - 2 || top[i] <= 1, area: area[i] / n }));
  const out = { map: await toBlob(map), regional: await toBlob(reg), w, h, figures };
  if (opts.extras) {
    // depth: white = near, over the people only (background black); masks: one white silhouette per person
    let dmin = Infinity, dmax = 0;
    for (let p = 0; p < n; p++) if (ids[p] >= 0) { if (depth[p] < dmin) dmin = depth[p]; if (depth[p] > dmax) dmax = depth[p]; }
    const dimg = new ImageData(w, h), span = Math.max(1e-3, dmax - dmin);
    const masks = P.chars.map(() => new ImageData(w, h));
    for (let p = 0; p < n; p++) {
      const o = p * 4, i = ids[p];
      const v = i < 0 ? 0 : Math.round(40 + 215 * (1 - (depth[p] - dmin) / span));
      dimg.data[o] = dimg.data[o + 1] = dimg.data[o + 2] = v; dimg.data[o + 3] = 255;
      masks.forEach((m, k) => { const mv = i === k ? 255 : 0; m.data[o] = m.data[o + 1] = m.data[o + 2] = mv; m.data[o + 3] = 255; });
    }
    out.depth = await toBlob(dimg);
    out.masks = await Promise.all(masks.map(toBlob));
    out.openpose = await drawOpenpose(pose2d, w, h);
    // third value = visibility (COCO style): 2 = that person's own pixels around the joint, 1 = in frame but hidden
    // behind someone, 0 = out of frame / behind the camera. The pose check (Studio, pose_check.py) only asks for v=2.
    const vr = Math.max(2, Math.round(0.01 * Math.min(w, h)));
    const vis = (q, k) => {
      if (!q) return 0;
      const x = Math.round(q[0]), y = Math.round(q[1]);
      if (x < 0 || y < 0 || x >= w || y >= h) return 0;
      for (let dy = -vr; dy <= vr; dy++) for (let dx = -vr; dx <= vr; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx >= 0 && yy >= 0 && xx < w && yy < h && ids[yy * w + xx] === k) return 2;
      }
      return 1;
    };
    out.openposeJson = { canvas_width: w, canvas_height: h, people: pose2d.map((pts, k) => ({ pose_keypoints_2d: pts.flatMap((q) => (q ? [Math.round(q[0] * 10) / 10, Math.round(q[1] * 10) / 10, vis(q, k)] : [0, 0, 0])), facing: pts.facing, kind: pts.kind })) };
  }
  return out;
}
/**
 * OpenPose COCO-18 keypoints of every person, projected with the current camera (call with the map aspect set):
 * joints from the bones (person's right = _r), face points from offsets on the head (rest pose, character frame:
 * x = her left, y = up, z = forward) turned with the head. Points behind the camera are null.
 * Each array also carries .facing (cosine between where the face points and the camera: 1 = looking at it,
 * -1 = back of the head) and .kind, for the pose check (a head seen from behind has no face to find).
 */
const OP_FACE = { nose: [0, 0.075, 0.105], eye_l: [0.032, 0.105, 0.085], eye_r: [-0.032, 0.105, 0.085], ear_l: [0.075, 0.085, 0.005], ear_r: [-0.075, 0.085, 0.005] };
function openposePoints(w, h) {
  applyRoll();
  return P.chars.map((c) => {
    c.root.updateMatrixWorld(true);
    const wp = (n) => c.bones[n].getWorldPosition(new THREE.Vector3());
    const rq = c.root.getWorldQuaternion(new THREE.Quaternion());
    const hd = c.bones.Head.getWorldQuaternion(new THREE.Quaternion()).multiply(rq.clone().multiply(c.rest.Head.qw).invert()).multiply(rq);
    const k = c.body.height * (c.body.head ?? 1), head = wp('Head');
    const face = (n) => head.clone().add(new THREE.Vector3(...OP_FACE[n]).multiplyScalar(k).applyQuaternion(hd));
    const sl = wp('upperarm_l'), sr = wp('upperarm_r');
    const pts = [face('nose'), sl.clone().lerp(sr, 0.5), sr, wp('lowerarm_r'), wp('hand_r'), sl, wp('lowerarm_l'), wp('hand_l'),
      wp('thigh_r'), wp('calf_r'), wp('foot_r'), wp('thigh_l'), wp('calf_l'), wp('foot_l'), face('eye_r'), face('eye_l'), face('ear_r'), face('ear_l')];
    const out = pts.map((v) => {
      const cs = v.clone().applyMatrix4(P.camera.matrixWorldInverse); if (cs.z > -P.camera.near) return null;
      const q = v.project(P.camera); return [(q.x + 1) / 2 * w, (1 - q.y) / 2 * h];
    });
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(hd), toCam = P.camera.position.clone().sub(head).normalize();
    return Object.assign(out, { facing: Math.round(fwd.dot(toCam) * 100) / 100, kind: c.kind });
  });
}
/** controlnet_aux palette and limbs (0-based COCO-18): sticks at 60 % over black, then the joint dots. */
const OP_COLORS = [[255, 0, 0], [255, 85, 0], [255, 170, 0], [255, 255, 0], [170, 255, 0], [85, 255, 0], [0, 255, 0], [0, 255, 85], [0, 255, 170], [0, 255, 255], [0, 170, 255], [0, 85, 255], [0, 0, 255], [85, 0, 255], [170, 0, 255], [255, 0, 255], [255, 0, 170], [255, 0, 85]];
const OP_LIMBS = [[1, 2], [1, 5], [2, 3], [3, 4], [5, 6], [6, 7], [1, 8], [8, 9], [9, 10], [1, 11], [11, 12], [12, 13], [1, 0], [0, 14], [14, 16], [0, 15], [15, 17]];
function drawOpenpose(people, w, h) {
  const cv = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = cv.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
  const sw = Math.max(2, Math.round(4 * Math.min(w, h) / 512));
  g.lineCap = 'round';
  people.forEach((pts) => {
    g.globalAlpha = 0.6; g.lineWidth = sw * 2;
    OP_LIMBS.forEach(([a, b], k) => {
      if (!pts[a] || !pts[b]) return;
      g.strokeStyle = `rgb(${OP_COLORS[k].join(',')})`; g.beginPath(); g.moveTo(...pts[a]); g.lineTo(...pts[b]); g.stroke();
    });
    g.globalAlpha = 1;
    pts.forEach((q, k) => { if (!q) return; g.fillStyle = `rgb(${OP_COLORS[k].join(',')})`; g.beginPath(); g.arc(q[0], q[1], sw, 0, Math.PI * 2); g.fill(); });
  });
  return new Promise((res) => cv.toBlob(res, 'image/png'));
}
/** "Exportar": downloads map, regional, depth, one mask per person, OpenPose PNG + JSON (for other ControlNets). */
async function exportMaps() {
  if (!P.chars.length) return;
  const r = await photograph({ extras: true });
  const base = ($('#p3d-name')?.value.trim() || 'escena3d').replace(/\s+/g, '_');
  const files = [['map', r.map], ['regional', r.regional], ['depth', r.depth], ['openpose', r.openpose],
    ...r.masks.map((b, i) => [`mask_${i + 1}`, b]), ['openpose', new Blob([JSON.stringify(r.openposeJson)], { type: 'application/json' }), 'json']];
  for (const [n, b, ext] of files) {
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(b), download: `${base}_${n}.${ext || 'png'}` });
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    await new Promise((ok) => setTimeout(ok, 150)); // browsers drop bursts of downloads
  }
}
/** Warns (does not block) when a person is small in the frame; a cut-off person (POV hips) is fine. */
function warnSmall(figures) {
  const small = (figures || []).filter((f) => f.frac > 0 && f.frac < 0.18 && !f.cut);
  // mostly hidden behind someone: the adapter places the main person and this one often comes out elsewhere
  const hidden = (figures || []).filter((f) => f.area > 0 && f.area < 0.05);
  const msg = [];
  if (small.length) msg.push(small.map((f) => `Personaje ${f.i + 1}: ${Math.round(f.frac * 100)} % del alto`).join(' · ') + '. Con menos de ~18 % el control 3D pierde fuerza: acerca la cámara.');
  if (hidden.length) msg.push(hidden.map((f) => `Personaje ${f.i + 1}: solo ${Math.max(1, Math.round(f.area * 100))} % visible`).join(' · ') + '. Casi tapado: suele salir en otro lugar. Genera varias y quédate con las Pose ✓.');
  if (msg.length) toast(msg.join(' '), 'err');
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
  showShots(shots.map((s, k) => ({ ...s, label: k ? `+${k * 45}°` : 'actual' })));
}
/**
 * Shows photographed shots in the overlay grid; clicking one restores its camera (position, and roll/FOV when the
 * shot has them) and uses that map. Shared by "8 ángulos" and "Variar cámara".
 */
function showShots(shots) {
  const grid = $('#p3d-orbit-grid');
  grid.innerHTML = '';
  shots.forEach((s) => {
    const b = document.createElement('button'); b.type = 'button';
    const img = new Image(); img.src = URL.createObjectURL(s.map);
    b.append(img, Object.assign(document.createElement('span'), { textContent: s.label }));
    b.onclick = async () => {
      P.camera.position.copy(s.pos);
      if (s.fov != null) setFov(s.fov);
      if (s.roll != null) setRoll(s.roll);
      P.orbit.update(); render(); grid.hidden = true; pushUndo();
      // photographed again from the restored camera with extras: depth, OpenPose and the keypoints of the pose check
      const r = await photograph({ extras: true });
      warnSmall(r.figures);
      $('#p3d').hidden = true;
      await window.studioP3D?.apply({ ...r, scene: serialize() });
    };
    grid.append(b);
  });
  grid.hidden = false;
}
/**
 * "Variar cámara": 8 shots for the same scene — the current one plus 7 random variations around the orbit target:
 * heading ±60°, height −25…+35° (absolute), roll ±12° and FOV 35–60° (distance adjusted so the framing holds).
 * Breaks the frontal, centred, level default framing.
 */
async function varyCamera() {
  const grid = $('#p3d-orbit-grid');
  if (!grid.hidden) { grid.hidden = true; return; }
  if (!P.chars.length) return;
  const btn = $('#p3d-vary'); btn.disabled = true;
  const pos0 = P.camera.position.clone(), tgt = P.orbit.target.clone(), fov0 = P.camera.fov, roll0 = P.roll;
  const sph0 = new THREE.Spherical().setFromVector3(pos0.clone().sub(tgt));
  const rnd = (a, b) => a + (b - a) * Math.random();
  const shots = [];
  try {
    for (let k = 0; k < 8; k++) {
      let cfg;
      if (!k) cfg = { pos: pos0.clone(), fov: fov0, roll: roll0, label: 'actual' };
      else {
        const daz = Math.round(rnd(-60, 60)), el = Math.round(rnd(-25, 35)), fov = Math.round(rnd(35, 60)), roll = Math.round(rnd(-12, 12));
        const r = (sph0.radius * Math.tan((fov0 * DEG) / 2)) / Math.tan((fov * DEG) / 2);
        const pos = new THREE.Vector3().setFromSpherical(new THREE.Spherical(r, (90 - el) * DEG, sph0.theta + daz * DEG)).add(tgt);
        if (pos.y < 0.05) pos.y = 0.05;
        cfg = { pos, fov, roll, label: `${daz >= 0 ? '+' : ''}${daz}° · alt ${el}° · giro ${roll}° · FOV ${fov}` };
      }
      P.camera.position.copy(cfg.pos); P.camera.fov = cfg.fov; P.camera.updateProjectionMatrix(); P.roll = cfg.roll;
      const r = await photograph();
      shots.push({ ...r, ...cfg });
    }
  } finally {
    P.camera.position.copy(pos0); setFov(fov0); setRoll(roll0); P.orbit.update(); render(); btn.disabled = false;
  }
  showShots(shots);
}

/* ------------------------------------------------------------------ UI */
/**
 * Camera roll (dutch angle): OrbitControls only aims the camera (lookAt, horizon level), so the roll is re-applied
 * on top before every draw. Idempotent: it always starts from lookAt, so repeated calls do not accumulate.
 * Positive P.roll (degrees) turns the image counter-clockwise (a level horizon rises to the right).
 */
function applyRoll() {
  P.camera.lookAt(P.orbit.target);
  if (P.roll) P.camera.rotateZ(-P.roll * DEG);
  P.camera.updateMatrixWorld();
}
P.views = [];
function fillViews() {
  const sel = $('#p3d-views'); if (!sel) return;
  sel.innerHTML = ''; sel.append(new Option(P.views.length ? 'Vistas…' : 'Sin vistas', ''));
  P.views.forEach((v) => sel.append(new Option(v.name, v.name)));
}
function applyView(v) {
  P.camera.position.fromArray(v.pos); P.orbit.target.fromArray(v.target);
  setFov(v.fov || P.camera.fov); setRoll(v.roll || 0); P.orbit.update(); render(); pushUndo();
}
/** Set the roll from code (scene load) and sync the "Giro" slider when the UI exists (headless render has it too). */
function setRoll(deg) {
  P.roll = +deg || 0;
  const inp = document.getElementById('p3d-roll'), out = document.getElementById('p3d-roll-o');
  if (inp) inp.value = P.roll;
  if (out) out.textContent = Math.round(P.roll);
}
function render() {
  if (!P.ready) return;
  applyRoll();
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
    b.onclick = () => { P.sel = i; P.bone = ''; P.selProp = -1; P.part = null; refreshUI(); };
    list.append(b);
  });
  if (!P.chars.length) list.innerHTML = '<p class="tip">Agrega un maniquí con <b>+ Mujer</b> o <b>+ Hombre</b>.</p>';
  $('#p3d-add-f').disabled = $('#p3d-add-m').disabled = P.chars.length >= MAX_CHARS;
  const c = P.chars[P.sel];
  $('#p3d-char-panel').hidden = !c;
  if (c) {
    $('#p3d-height').value = c.body.height; $('#p3d-height-o').textContent = c.body.height.toFixed(2);
    for (const k of ['hips', 'head', 'shoulders', 'legs']) { $('#p3d-' + k).value = c.body[k]; $('#p3d-' + k + '-o').textContent = c.body[k].toFixed(2); }
    for (const sd of ['l', 'r']) {
      const h = c.hands[sd];
      $('#p3d-hand-' + sd).value = h ? h.p : '';
      $('#p3d-hand-' + sd + '-k').value = h ? h.k : 1; $('#p3d-hand-' + sd + '-k').disabled = !h;
    }
  }
  // pieces of the selected character: chips to select them, and the panel of the selected one
  if (P.part && !partOwner(P.part)) P.part = null;
  const pl = $('#p3d-parts'); pl.innerHTML = '';
  (c?.parts || []).forEach((g) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'chip' + (g === P.part ? ' active' : ''); b.textContent = PART_KINDS[g.userData.kind].label;
    b.onclick = () => { P.part = g; P.selProp = -1; if (P.mode === 'pose') P.mode = 'move'; refreshUI(); };
    pl.append(b);
  });
  const pg = P.part && partOwner(P.part) === c ? P.part : null;
  $('#p3d-part-panel').hidden = !pg;
  if (pg) { $('#p3d-part-bone').value = pg.userData.bone; $('#p3d-part-map').checked = pg.userData.inMap; renderPartParams(pg); }
  $$('[data-p3d-mode]').forEach((b) => b.classList.toggle('active', b.dataset.p3dMode === P.mode));
  const pd = $('#p3d-prop-del'); if (pd) pd.disabled = P.selProp < 0;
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
/* "Mis poses": the selected character's pose saved by name on the server (/studio/api/poses3d-user). */
P.userPoses = {};
async function loadUserPoses() {
  try { const r = await fetch('/studio/api/poses3d-user'); P.userPoses = r.ok ? (await r.json()).poses || {} : {}; } catch { P.userPoses = {}; }
  fillPresetSelect();
}
function fillPresetSelect() {
  const ps = $('#p3d-preset'); ps.innerHTML = '';
  ps.append(new Option('Aplicar una pose…', ''));
  Object.entries(PRESETS).forEach(([k, v]) => ps.append(new Option(v.label, k)));
  const names = Object.keys(P.userPoses).sort((a, b) => a.localeCompare(b));
  if (names.length) {
    const g = document.createElement('optgroup'); g.label = 'Mías';
    names.forEach((n) => g.append(new Option(n, 'u:' + n)));
    ps.append(g);
  }
}
/** Pose of a character as a preset: bones (fingers included), hands and the body tilt without the heading. */
function poseOf(c) {
  const e = new THREE.Euler().setFromQuaternion(c.root.quaternion, 'YXZ');
  return { bones: JSON.parse(JSON.stringify(Object.fromEntries(Object.entries(c.euler).filter(([, v]) => v.some((x) => Math.abs(x) > 0.05))))),
    hands: JSON.parse(JSON.stringify(c.hands)), root: [e.x / DEG, 0, e.z / DEG].map((v) => Math.round(v * 10) / 10) };
}
async function saveUserPose() {
  const c = P.chars[P.sel]; if (!c) return;
  const name = (prompt('Nombre de la pose:') || '').trim(); if (!name) return;
  const r = await fetch('/studio/api/poses3d-user', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, data: poseOf(c) }) });
  if (!r.ok) { alert(r.status === 404 ? 'Reinicia Forge para activar "Mis poses".' : 'No se pudo guardar la pose.'); return; }
  await loadUserPoses();
}
async function deleteUserPose() {
  const names = Object.keys(P.userPoses); if (!names.length) { alert('No hay poses guardadas.'); return; }
  const name = (prompt('Pose a borrar:\n' + names.join('\n')) || '').trim(); if (!name || !P.userPoses[name]) return;
  await fetch('/studio/api/poses3d-user/' + encodeURIComponent(name), { method: 'DELETE' });
  await loadUserPoses();
}
function applyPreset(key) {
  const c = P.chars[P.sel];
  const pr = key.startsWith('u:') ? P.userPoses[key.slice(2)] : PRESETS[key]; if (!c || !pr) return;
  if (key.startsWith('u:')) { // a saved pose brings its hands too
    Object.keys(c.euler).forEach((n) => { c.euler[n] = [0, 0, 0]; }); c.hands = {};
    Object.entries(pr.hands || {}).forEach(([sd, h]) => applyHand(c, sd, h.p, h.k ?? 1));
  }
  Object.keys(c.euler).forEach((n) => { if (!c.rest[n].finger) c.euler[n] = [0, 0, 0]; }); // hands stay as they are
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
  c.hands = { ...(c.hands.r ? { l: c.hands.r } : {}), ...(c.hands.l ? { r: c.hands.l } : {}) };
  applyAllBones(c); pushUndo(); refreshUI();
}
/** Small seeded PRNG (mulberry32): the same seed gives the same "Naturalizar" result. */
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const NAT_PAIRS = ['clavicle', 'upperarm', 'lowerarm', 'hand', 'thigh', 'calf', 'foot'];
/**
 * Breaks a pose's left/right symmetry in place (adds to c.euler; call applyAllBones after):
 *  - every _l/_r pair drifts apart 6–16° in doblar and separar (half each way);
 *  - head tilts 8–18° to a side and turns 6–18°, neck follows a little;
 *  - contrapposto: hips roll ~4°, upper spine counter-rolls, the free leg's knee softens (8–15°).
 * @param c character; @param seed integer, deterministic.
 */
function naturalize(c, seed) {
  const R = rng(seed), U = (a, b) => a + (b - a) * R(), S = () => (R() < 0.5 ? -1 : 1);
  const add = (n, k, d) => { if (c.euler[n]) c.euler[n][k] = Math.round((c.euler[n][k] + d) * 10) / 10; };
  for (const b of NAT_PAIRS) for (const k of [0, 2]) { const d = U(3, 8) * S(); add(b + '_l', k, d); add(b + '_r', k, -d); }
  add('Head', 2, U(8, 18) * S()); add('Head', 1, U(6, 18) * S()); add('neck_01', 2, U(3, 6) * S());
  const s = S();
  add('pelvis', 2, 5 * s); add('spine_02', 2, -4 * s); add('spine_03', 2, -3 * s);
  const free = s > 0 ? '_l' : '_r';
  add('calf' + free, 0, -U(8, 15)); add('thigh' + free, 0, U(3, 6));
}
/**
 * "Naturalizar" button: a new random variation of the selected character. Repeated clicks re-roll from the same base
 * pose (the one before the first click) instead of piling up; any manual edit in between becomes the new base.
 */
function naturalizeSel() {
  const c = P.chars[P.sel]; if (!c) return;
  const cur = JSON.stringify(c.euler);
  if (!c.natBase || c.natLast !== cur) c.natBase = cur;
  c.euler = JSON.parse(c.natBase);
  const seed = Math.floor(Math.random() * 1e6);
  naturalize(c, seed);
  applyAllBones(c); toFloorIfGrounded(c);
  c.natLast = JSON.stringify(c.euler);
  const o = $('#p3d-nat-o'); if (o) o.textContent = '#' + seed;
  pushUndo(); refreshUI();
}
/** Keeps a character standing on the floor after a pose change if it was on it (lowest point near y = 0). */
function toFloorIfGrounded(c) {
  const box = new THREE.Box3().setFromObject(c.mesh, true);
  if (Math.abs(box.min.y) < 0.08) toFloor(c);
}

/* ------------------------------------------------------------------ props ("utilería fantasma") */
/**
 * Ghost props to place and lean bodies against. They are drawn in the editor (grey, translucent) but hidden in every
 * photograph: the 3D-pose LLLite was trained on people only, so the prompt names the object instead.
 * parts = boxes [w, h, d, x, y, z] in metres, origin on the floor.
 */
const PROP_KINDS = {
  bed: { label: 'Cama', parts: [[1.4, 0.5, 2.0, 0, 0.25, 0]] },
  wall: { label: 'Pared', parts: [[3, 2.5, 0.06, 0, 1.25, 0]] },
  chair: { label: 'Silla', parts: [[0.46, 0.45, 0.46, 0, 0.225, 0], [0.46, 0.5, 0.05, 0, 0.7, -0.205]] },
  counter: { label: 'Mesa / mostrador', parts: [[1.5, 0.95, 0.6, 0, 0.475, 0]] },
  step: { label: 'Escalón / banco', parts: [[0.8, 0.22, 0.4, 0, 0.11, 0]] },
};
let PROP_MAT = null;
function makeProp(kind) {
  const def = PROP_KINDS[kind]; if (!def) return null;
  PROP_MAT = PROP_MAT || new THREE.MeshStandardMaterial({ color: 0x8a8f9c, transparent: true, opacity: 0.45, roughness: 0.9 });
  const g = new THREE.Group(); g.userData.kind = kind;
  for (const [w, h, d, x, y, z] of def.parts) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), PROP_MAT); m.position.set(x, y, z); g.add(m); }
  P.props.add(g);
  return g;
}
function removeProp(i) {
  const g = P.props.children[i]; if (!g) return;
  if (P.gizmo.object === g) P.gizmo.detach();
  g.children.forEach((m) => m.geometry.dispose());
  P.props.remove(g); P.selProp = -1;
}
function clearProps() { while (P.props.children.length) removeProp(0); }
/** Adds a prop under the orbit target (on the floor), selects it and switches to "Mover". */
function addProp(kind) {
  const g = makeProp(kind); if (!g) return;
  g.position.set(P.orbit.target.x, 0, P.orbit.target.z);
  P.selProp = P.props.children.indexOf(g); P.mode = 'move';
  pushUndo(); refreshUI();
}

/* ------------------------------------------------------------------ body parts ("piezas") */
/**
 * Pieces hung on a character's bone (penis, dildo, breasts): they follow the pose and, unlike props, belong to that
 * person in the map (same colour, id and outline) unless "Sale en el mapa" is off, in which case they are drawn
 * translucent and hidden in the photograph like props. The mannequins have no genitals and fixed breasts; these give
 * shape and placement the mesh cannot.
 * Every piece sits in an anchor group on its bone (anchorOf) whose axes, in the rest pose, are the character's
 * (X = its left, Y = up, Z = forward; metres at height 1), so `at` / `r` read the same on every bone.
 *   bone: default anchor; at: position [x, y, z] in that frame; r: euler degrees YXZ (default: points along +Z)
 *   params: key -> [label, min, max, step, default, unit ('cm' = metres shown in cm)]
 *   build(prm, kind) -> geometries, modelled from the origin along +Z.
 */
const PART_KINDS = {
  penis: { label: 'Pene', bone: 'pelvis', at: [0, -0.025, 0.115], r: [-20, 0, 0], build: (p, k) => shaftGeo(p, k),
    params: { len: ['Largo', 0.08, 0.35, 0.005, 0.17, 'cm'], thick: ['Grosor', 0.012, 0.05, 0.001, 0.021, 'cm'], curve: ['Curva', -45, 45, 1, 8, '°'] } },
  dildo: { label: 'Dildo', bone: 'hand_r', at: [-0.08, -0.03, -0.06], r: [0, 0, 0], build: (p, k) => shaftGeo(p, k),
    params: { len: ['Largo', 0.08, 0.4, 0.005, 0.2, 'cm'], thick: ['Grosor', 0.012, 0.05, 0.001, 0.02, 'cm'], curve: ['Curva', -45, 45, 1, 0, '°'] } },
  breasts: { label: 'Pechos', bone: 'spine_03', at: [0, 0, 0.06], r: [0, 0, 0], build: (p) => breastsGeo(p),
    params: { size: ['Tamaño', 0.04, 0.16, 0.002, 0.075, 'cm'], sep: ['Separación', 0.04, 0.24, 0.002, 0.17, 'cm'], sag: ['Caída', 0, 1, 0.01, 0.3, ''] } },
};
/** Arc of length len from the origin along +Z, bending towards +Y by curveDeg in total (negative = downwards). */
function arcPath(len, curveDeg) {
  const A = curveDeg * DEG, pts = [];
  for (let k = 0; k <= 8; k++) {
    const t = k / 8;
    if (Math.abs(A) < 1e-3) pts.push(new THREE.Vector3(0, 0, len * t));
    else { const R = len / A; pts.push(new THREE.Vector3(0, R * (1 - Math.cos(A * t)), R * Math.sin(A * t))); }
  }
  return new THREE.CatmullRomCurve3(pts);
}
/** Sphere of radius r scaled (sx, sy, sz) along its own axes, centred at pos, its Z axis turned to dir (optional). */
function blobGeo(r, sx, sy, sz, pos, dir) {
  const g = new THREE.SphereGeometry(r, 20, 14);
  const q = dir ? new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.clone().normalize()) : new THREE.Quaternion();
  g.applyMatrix4(new THREE.Matrix4().compose(pos, q, new THREE.Vector3(sx, sy, sz)));
  return g;
}
/**
 * Penis / dildo: a tube of radius thick along arcPath(len, curve), a round base that hides the tube's open end in the
 * body, and a tip. Penis: wider elongated glans + two testicles under the base. Dildo: plain rounded tip + flat flange.
 */
function shaftGeo(p, kind) {
  const path = arcPath(p.len, p.curve), end = path.getPoint(1), tan = path.getTangent(1), r = p.thick;
  const out = [new THREE.TubeGeometry(path, 24, r, 14, false), blobGeo(r, 1, 1, 1, new THREE.Vector3(), null)];
  if (kind === 'penis') {
    out.push(blobGeo(r * 1.12, 1, 1, 1.35, end.clone().addScaledVector(tan, r * 0.2), tan));
    for (const s of [-1, 1]) out.push(blobGeo(r * 1.3, 1, 1.1, 1, new THREE.Vector3(s * r * 1.05, -r * 1.7, -r * 0.4), null));
  } else {
    out.push(blobGeo(r, 1, 1, 1.3, end, tan));
    const base = new THREE.CylinderGeometry(r * 1.7, r * 1.7, r * 0.5, 20); base.rotateX(Math.PI / 2); out.push(base);
  }
  return out;
}
/**
 * Breasts: two spheres of radius size, centres sep apart, pushed forward so the back half sinks into the chest.
 * sag 0..1 lowers the centres and stretches them downwards; each turns ~10° outwards.
 */
function breastsGeo(p) {
  return [-1, 1].map((s) => {
    const g = new THREE.SphereGeometry(p.size, 24, 18);
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3((s * p.sep) / 2, -p.size * 0.35 * p.sag, p.size * 0.45),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, s * 10 * DEG, 0)), new THREE.Vector3(1, 1 + 0.2 * p.sag, 0.95)));
    return g;
  });
}
/**
 * Anchor group on a bone, created once per character and bone: its local rotation / scale undo the bone's rest
 * orientation and scale (c.rest[bone].qw / sw), so in the rest pose its axes are the character's and 1 unit = 1 m.
 */
function anchorOf(c, bone) {
  if (c.anchors[bone]) return c.anchors[bone];
  const r = c.rest[bone], g = new THREE.Group();
  g.quaternion.copy(r.qw).invert(); g.scale.setScalar(1 / r.sw);
  c.bones[bone].add(g); c.anchors[bone] = g;
  return g;
}
/**
 * Creates a piece on character c. d (optional, from a saved scene): bone, p / q / s (local transform in the anchor),
 * r (euler degrees YXZ, hand-written scenes), prm (params), map (false = not in the map).
 */
function makePart(c, kind, d = {}) {
  const def = PART_KINDS[kind]; if (!def) return null;
  const prm = Object.fromEntries(Object.entries(def.params).map(([k, v]) => [k, d.prm?.[k] ?? v[4]]));
  const bone = c.rest[d.bone] ? d.bone : def.bone;
  const g = new THREE.Group();
  g.userData = { kind, bone, prm, inMap: d.map !== false, mat: new THREE.MeshPhongMaterial({ color: c.color, shininess: 55, specular: 0x3a3a3a }) };
  anchorOf(c, bone).add(g);
  g.position.fromArray(d.p || def.at);
  if (d.q) g.quaternion.fromArray(d.q);
  else { const r = d.r || def.r; g.quaternion.setFromEuler(new THREE.Euler(r[0] * DEG, r[1] * DEG, r[2] * DEG, 'YXZ')); }
  if (d.s != null) Array.isArray(d.s) ? g.scale.fromArray(d.s) : g.scale.setScalar(+d.s);
  buildPart(g);
  c.parts.push(g); c.root.updateMatrixWorld(true);
  return g;
}
/** (Re)builds a piece's meshes from its params; outside the map it is translucent. */
function buildPart(g) {
  g.children.slice().forEach((m) => { m.geometry.dispose(); g.remove(m); });
  const u = g.userData;
  u.mat.transparent = !u.inMap; u.mat.opacity = u.inMap ? 1 : 0.45; u.mat.needsUpdate = true;
  PART_KINDS[u.kind].build(u.prm, u.kind).forEach((geo) => { const m = new THREE.Mesh(geo, u.mat); m.frustumCulled = false; g.add(m); });
}
function removePart(c, g) {
  if (P.gizmo.object === g) P.gizmo.detach();
  g.children.forEach((m) => m.geometry.dispose()); g.userData.mat.dispose();
  g.parent?.remove(g);
  c.parts.splice(c.parts.indexOf(g), 1);
  if (P.part === g) P.part = null;
}
/** Character that owns a piece (or undefined once it was removed). */
const partOwner = (g) => P.chars.find((c) => c.parts.includes(g));
/** Moves a piece to another bone keeping where it is in the world. */
function reanchorPart(g, bone) {
  const c = partOwner(g); if (!c || !c.rest[bone]) return;
  c.root.updateMatrixWorld(true);
  anchorOf(c, bone).attach(g); g.userData.bone = bone;
}
/** Adds a piece to the selected character, selects it and switches to "Mover" (pieces are not posed with joints). */
function addPart(kind) {
  const c = P.chars[P.sel]; if (!c) return;
  P.part = makePart(c, kind); P.selProp = -1;
  if (P.mode === 'pose') P.mode = 'move';
  pushUndo(); refreshUI();
}
/** Sliders of the selected piece's params, built from PART_KINDS. */
function renderPartParams(g) {
  const box = $('#p3d-part-params'); box.innerHTML = '';
  Object.entries(PART_KINDS[g.userData.kind].params).forEach(([k, [label, min, max, step, , unit]]) => {
    const lab = document.createElement('label'); lab.className = 'p3d-slider';
    const out = document.createElement('output'), inp = document.createElement('input');
    const fmt = (v) => (unit === 'cm' ? (v * 100).toFixed(1) + ' cm' : unit === '°' ? Math.round(v) + '°' : (+v).toFixed(2));
    Object.assign(inp, { type: 'range', min, max, step, value: g.userData.prm[k] });
    out.textContent = fmt(g.userData.prm[k]);
    inp.oninput = () => { g.userData.prm[k] = +inp.value; out.textContent = fmt(+inp.value); buildPart(g); render(); };
    inp.onchange = pushUndo;
    lab.append(label + ' ', out, inp); box.append(lab);
  });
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
  fillPresetSelect(); loadUserPoses();
  $('#p3d-pose-save').onclick = saveUserPose;
  $('#p3d-pose-del').onclick = deleteUserPose;
  ps.onchange = () => { if (ps.value) applyPreset(ps.value); ps.value = ''; };
  $('#p3d-add-f').onclick = () => addChar('female');
  $('#p3d-add-m').onclick = () => addChar('male');
  $('#p3d-remove').onclick = () => { removeChar(P.sel); pushUndo(); refreshUI(); };
  $('#p3d-reset-pose').onclick = () => { const c = P.chars[P.sel]; if (!c) return; Object.keys(c.euler).forEach((n) => { c.euler[n] = [0, 0, 0]; }); c.hands = {}; applyAllBones(c); pushUndo(); refreshUI(); };
  $('#p3d-mirror-pose').onclick = mirrorPose;
  for (const sd of ['l', 'r']) {
    const hs = $('#p3d-hand-' + sd), hk = $('#p3d-hand-' + sd + '-k');
    hs.append(new Option('Plana (sin preset)', ''));
    Object.entries(HAND_PRESETS).forEach(([k, v]) => hs.append(new Option(v.label, k)));
    hs.onchange = () => { const c = P.chars[P.sel]; if (!c) return; applyHand(c, sd, hs.value, hs.value ? +hk.value || 1 : 1); pushUndo(); refreshUI(); render(); };
    hk.oninput = () => { const c = P.chars[P.sel], h = c?.hands[sd]; if (!h) return; applyHand(c, sd, h.p, +hk.value); render(); };
    hk.onchange = () => pushUndo();
  }
  $('#p3d-naturalize').onclick = naturalizeSel;
  const lens = $('#p3d-lens');
  lens.append(new Option('Lente…', ''));
  LENSES.forEach((mm) => lens.append(new Option(mm + ' mm', String(mm))));
  lens.onchange = () => { if (lens.value) { setLens(+lens.value); pushUndo(); } lens.value = ''; };
  $('#p3d-vary').onclick = varyCamera;
  $('#p3d-thirds-btn').onclick = () => { const t = $('#p3d-thirds'); t.hidden = !t.hidden; $('#p3d-thirds-btn').classList.toggle('active', !t.hidden); };
  const pa = $('#p3d-prop-add');
  pa.append(new Option('Agregar objeto…', ''));
  Object.entries(PROP_KINDS).forEach(([k, v]) => pa.append(new Option(v.label, k)));
  pa.onchange = () => { if (pa.value) addProp(pa.value); pa.value = ''; };
  $('#p3d-prop-del').onclick = () => { removeProp(P.selProp); pushUndo(); refreshUI(); };
  const pk = $('#p3d-part-add');
  pk.append(new Option('Agregar pieza…', ''));
  Object.entries(PART_KINDS).forEach(([k, v]) => pk.append(new Option(v.label, k)));
  pk.onchange = () => { if (pk.value) addPart(pk.value); pk.value = ''; };
  const pb = $('#p3d-part-bone');
  Object.entries(BONES).forEach(([k, v]) => pb.append(new Option(v, k)));
  pb.onchange = () => { if (!P.part) return; reanchorPart(P.part, pb.value); pushUndo(); refreshUI(); };
  $('#p3d-part-map').onchange = (e) => { if (!P.part) return; P.part.userData.inMap = e.target.checked; buildPart(P.part); pushUndo(); render(); };
  $('#p3d-part-del').onclick = () => { const g = P.part, c = g && partOwner(g); if (!c) return; removePart(c, g); pushUndo(); refreshUI(); };
  $$('[data-p3d-mode]').forEach((b) => b.onclick = () => { P.mode = b.dataset.p3dMode; refreshUI(); });
  $$('[data-p3d-cam]').forEach((b) => b.onclick = () => { camPreset(b.dataset.p3dCam); pushUndo(); });
  $('#p3d-fov').oninput = (e) => { P.camera.fov = +e.target.value; $('#p3d-fov-o').textContent = e.target.value; P.camera.updateProjectionMatrix(); render(); };
  $('#p3d-fov').onchange = pushUndo;
  $('#p3d-roll').oninput = (e) => { setRoll(e.target.value); render(); };
  $('#p3d-roll').onchange = pushUndo;
  const body = (key, out) => {
    const inp = $('#p3d-' + key);
    inp.oninput = () => { const c = P.chars[P.sel]; if (!c) return; c.body[key] = +inp.value; $(out).textContent = (+inp.value).toFixed(2); applyBody(c); render(); };
    inp.onchange = () => { const c = P.chars[P.sel]; if (c) { toFloor(c); render(); } pushUndo(); };
  };
  ['height', 'hips', 'head', 'shoulders', 'legs'].forEach((k) => body(k, `#p3d-${k}-o`));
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
  $('#p3d-export').onclick = exportMaps;
  // saved camera views of the scene ("Vistas"): name -> pos, target, fov, roll
  $('#p3d-view-save').onclick = () => {
    const name = (prompt('Nombre de la vista:', `Vista ${P.views.length + 1}`) || '').trim(); if (!name) return;
    P.views = P.views.filter((v) => v.name !== name).concat([{ name, pos: P.camera.position.toArray(), target: P.orbit.target.toArray(), fov: P.camera.fov, roll: P.roll }]);
    fillViews(); $('#p3d-views').value = name; pushUndo();
  };
  $('#p3d-views').onchange = () => { const v = P.views.find((x) => x.name === $('#p3d-views').value); if (v) applyView(v); };
  $('#p3d-view-del').onclick = () => { const n = $('#p3d-views').value; if (!n) return; P.views = P.views.filter((v) => v.name !== n); fillViews(); pushUndo(); };
  $('#p3d-use').onclick = async () => {
    if (!P.chars.length) { toast('Agrega al menos un maniquí.', 'err'); return; }
    const r = await photograph({ extras: true }); // + depth and OpenPose for the other Referencia types
    warnSmall(r.figures);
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
    const m = { p: 'pose', m: 'move', r: 'turn', s: 'scale', i: 'reach' }[e.key.toLowerCase()];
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

window.P3D = { open, _THREE: THREE, _P: P, _cam: camPreset, _photograph: photograph, _serialize: serialize, _deserialize: deserialize, _naturalize: naturalize, _hand: applyHand, _ik: solveIK, _export: exportMaps, _view: applyView, _warn: warnSmall, _rotWorld: (c, n, q) => { rotateBoneWorld(c.bones[n], q); eulerFromBone(c, n); }, HAND_PRESETS, _lens: setLens, _vary: varyCamera, PRESETS, PROP_KINDS, PART_KINDS };
