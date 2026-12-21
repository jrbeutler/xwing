// The hangar droids: original Sculta models (assets/droids/<id>/<id>.sculta), baked at real size (1 unit = 1 m) by
// scripts/bake-glb.mjs --scale 1 --parts … and packed by scripts/pack-models.mjs. Not ships: they have no ship type
// and no hull textures; every part takes a fixed material by name (scultaFixed in shipAsset.ts), and team/hull_trim
// parts take the team colour.
//
//   await loadDroids(renderer);           // once
//   const d = makeDroid('tinker');        // a fresh droid standing on y = 0, facing +X, centred on its wheels / neck
//   scene.add(d);
//   d.update(dt, speed);                  // every frame: speed in m/s along +X (negative backs up)
//
// The bake re-centres the model, so the pivots are found from anchor parts (see each script's header):
//   head    <id>_head*     swivels about the vertical axis through <id>_neck (its bounding-box centre)
//   arms    <id>_arm_l*/_r* pitch about the axle through <id>_shoulder_l/_r (glTF Z, across the droid)
//   wheels  <id>_wheel_*   each spins about its own centre (axle along glTF Z); rolling radius = axle height
// Lights blink by material: beacon (amber strobe), nav_red (short flash), nav_green (slow pulse).
import * as THREE from 'three';
import tinkerUrl from './assets/droids/tinker/tinker.bin?url';
import muleUrl from './assets/droids/mule/mule.bin?url';
import menderUrl from './assets/droids/mender/mender.bin?url';
import { bytes, castShadows, parsePacked, scultaFixed, scultaTeam } from './shipAsset';

export type DroidId = 'tinker' | 'mule' | 'mender';
/** tinker: tracked maintenance droid; mule: six-wheeled cargo hauler; mender: hovering medical droid. */
export const DROID_IDS: readonly DroidId[] = ['tinker', 'mule', 'mender'];

/** Default team colour for team / hull_trim parts (the player's blue). */
const DEFAULT_TEAM = 0x3f8cff;

interface DroidSpec {
  url: string;
  /** Head idle: 'look' turns to a new random bearing every few seconds; 'spin' sweeps round steadily (a lidar puck). */
  head: 'look' | 'spin';
  /** Largest look-around angle either side (radians), or the spin rate (rad/s). */
  headRange: number;
  /** Idle arm sway amplitude (radians). */
  armSway: number;
  /** Hovers: bobs up and down and leans into its motion instead of rolling. */
  hover: boolean;
}
const SPECS: Record<DroidId, DroidSpec> = {
  tinker: { url: tinkerUrl, head: 'look', headRange: 1.1, armSway: 0.06, hover: false },
  mule: { url: muleUrl, head: 'spin', headRange: 0.9, armSway: 0, hover: false },
  mender: { url: menderUrl, head: 'look', headRange: 0.9, armSway: 0.1, hover: true },
};

export interface DroidTemplate {
  id: DroidId;
  /** Real size in metres: length (X), height (Y), width (Z). */
  size: { length: number; height: number; width: number };
  /** A fresh droid; team / hull_trim parts in `color`. */
  build(color?: number): Droid;
}

const templates: Partial<Record<DroidId, DroidTemplate>> = {};
let loading: Promise<Record<DroidId, DroidTemplate>> | null = null;

/** Load every droid model (once; later calls share the same promise). Rejects only if a model fails to load. */
export function loadDroids(_renderer?: THREE.WebGLRenderer): Promise<Record<DroidId, DroidTemplate>> {
  loading ??= Promise.all(DROID_IDS.map(async (id) => {
    templates[id] = makeTemplate(id, parsePacked(await bytes(SPECS[id].url)));
  })).then(() => templates as Record<DroidId, DroidTemplate>);
  return loading;
}

/** A new droid of this kind, or null until loadDroids has finished. */
export function makeDroid(id: DroidId, color = DEFAULT_TEAM): Droid | null {
  return templates[id]?.build(color) ?? null;
}

// ---------------------------------------------------------------- materials
const BLINK = new Set(['beacon', 'nav_red', 'nav_green']);
function pick(material: string, color: number): THREE.Material {
  if (material === 'team') return scultaTeam(color).stripe;
  if (material === 'hull_trim') return scultaTeam(color).trim;
  if (material === 'hull') return scultaTeam(color).paint;
  return scultaFixed[material] ?? scultaFixed.gunmetal;
}

// ---------------------------------------------------------------- template
/** Part prefix of a baked group: "tinker_arm_l:steel" → "tinker_arm_l"; static groups are named by material. */
const prefixOf = (name: string) => (name.includes(':') ? name.slice(0, name.indexOf(':')) : '');

function makeTemplate(id: DroidId, parts: ReturnType<typeof parsePacked>): DroidTemplate {
  const meshes = parts.map((p) => {
    const m = new THREE.Mesh(p.geometry, pick(p.material, DEFAULT_TEAM));
    m.name = p.name;
    m.userData.material = p.material;
    m.scale.setScalar(p.posScale);
    return m;
  });
  const boxOf = (ms: THREE.Mesh[]) => {
    const b = new THREE.Box3();
    for (const m of ms) {
      m.geometry.computeBoundingBox();
      const g = m.geometry.boundingBox!;
      b.expandByPoint(g.min.clone().multiplyScalar(m.scale.x)).expandByPoint(g.max.clone().multiplyScalar(m.scale.x));
    }
    return b;
  };
  const withPrefix = (pre: string) => meshes.filter((m) => prefixOf(m.name) === pre || prefixOf(m.name).startsWith(`${pre}_`));
  const all = boxOf(meshes);

  // the model: everything, shifted so the droid stands on y = 0 with its origin under the wheels' centroid (or the neck)
  const model = new THREE.Group();
  model.name = `${id}_model`;
  for (const m of meshes) model.add(m);
  const pivot = (name: string, at: THREE.Vector3, members: THREE.Mesh[]) => {
    const g = new THREE.Group();
    g.name = name;
    g.position.copy(at);
    for (const m of members) { m.position.sub(at); g.add(m); }
    model.add(g);
    return g;
  };

  const neck = withPrefix(`${id}_neck`);
  let headAt: THREE.Vector3 | null = null;
  if (neck.length) {
    const b = boxOf(neck), c = b.getCenter(new THREE.Vector3());
    headAt = new THREE.Vector3(c.x, b.max.y, c.z);
    pivot('head', headAt, withPrefix(`${id}_head`));
  }
  for (const side of ['l', 'r'] as const) {
    const shoulder = withPrefix(`${id}_shoulder_${side}`);
    if (shoulder.length) pivot(`arm_${side}`, boxOf(shoulder).getCenter(new THREE.Vector3()), withPrefix(`${id}_arm_${side}`));
  }
  const wheelNames = [...new Set(meshes.map((m) => prefixOf(m.name)).filter((p) => p.startsWith(`${id}_wheel_`)))].sort();
  const centroid = new THREE.Vector3();
  for (const w of wheelNames) {
    const members = meshes.filter((m) => prefixOf(m.name) === w);
    const c = boxOf(members).getCenter(new THREE.Vector3());
    const g = pivot(`wheel_${w.slice(`${id}_wheel_`.length)}`, c, members);
    g.userData.wheel = true;
    g.userData.radius = Math.max(0.02, c.y - all.min.y); // rolling radius = axle height above the floor
    centroid.add(c);
  }
  if (wheelNames.length) centroid.divideScalar(wheelNames.length);
  else if (headAt) centroid.copy(headAt);
  else all.getCenter(centroid);
  model.position.set(-centroid.x, -all.min.y, -centroid.z);
  castShadows(model);

  const size = all.getSize(new THREE.Vector3());
  return {
    id,
    size: { length: size.x, height: size.y, width: size.z },
    build(color = DEFAULT_TEAM) {
      const copy = model.clone(true);
      copy.traverse((n) => {
        const m = n as THREE.Mesh;
        if (m.isMesh && (m.userData.material === 'team' || m.userData.material === 'hull_trim' || m.userData.material === 'hull')) m.material = pick(m.userData.material, color);
      });
      return new Droid(id, SPECS[id], copy);
    },
  };
}

// ---------------------------------------------------------------- the droid
/** Small seeded generator so each droid idles differently without allocating. */
const hash = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
let serial = 0;

/** One droid: a THREE.Group with named pivots (head, arm_l, arm_r, wheel_*) and an animation step. */
export class Droid extends THREE.Group {
  readonly droidId: DroidId;
  /** The whole model (bobs and leans for hovering droids). */
  readonly model: THREE.Object3D;
  /** Swivels about Y; null if the droid has none. */
  readonly head: THREE.Object3D | null;
  /** Pitch about Z (across the droid): [left, right], either may be missing. */
  readonly arms: THREE.Object3D[];
  /** Spin about Z; `userData.radius` is the rolling radius in metres. */
  readonly wheels: THREE.Object3D[];
  private readonly lights: { mesh: THREE.Object3D; kind: string; phase: number }[] = [];
  private readonly spec: DroidSpec;
  private readonly seed: number;
  private readonly baseY: number;
  private t = 0;
  private yaw = 0;
  private yawTarget = 0;
  private hold = 0;
  private picks = 0;
  private lean = 0;

  constructor(id: DroidId, spec: DroidSpec, model: THREE.Object3D) {
    super();
    this.name = `droid_${id}`;
    this.droidId = id;
    this.spec = spec;
    this.model = model;
    this.baseY = model.position.y;
    this.add(model);
    this.head = model.getObjectByName('head') ?? null;
    this.arms = ['arm_l', 'arm_r'].map((n) => model.getObjectByName(n)).filter((o): o is THREE.Object3D => !!o);
    this.wheels = model.children.filter((c) => c.userData.wheel);
    this.seed = ++serial;
    let i = 0;
    model.traverse((n) => {
      const kind = n.userData.material as string | undefined;
      if ((n as THREE.Mesh).isMesh && kind && BLINK.has(kind)) this.lights.push({ mesh: n, kind, phase: hash(this.seed * 7 + i++) });
    });
    this.t = hash(this.seed) * 10;
  }

  /** Advance the idle animation by `dt` seconds while moving forward at `speed` m/s (negative backs up). */
  update(dt: number, speed: number) {
    const s = this.spec;
    this.t += dt;
    const t = this.t;
    // wheels roll without slipping: forward along +X turns them clockwise seen from +Z
    for (const w of this.wheels) w.rotation.z -= (speed * dt) / (w.userData.radius as number);
    // head: idle look-around (glancing less while on the move), or a steady lidar sweep
    if (this.head) {
      if (s.head === 'spin') this.head.rotation.y += s.headRange * dt;
      else {
        this.hold -= dt;
        if (this.hold <= 0) {
          this.picks++;
          this.hold = 1.8 + 3.2 * hash(this.seed * 13 + this.picks);
          this.yawTarget = (hash(this.seed * 31 + this.picks) * 2 - 1) * s.headRange;
        }
        const target = this.yawTarget / (1 + Math.abs(speed) * 2);
        this.yaw += (target - this.yaw) * (1 - Math.exp(-dt * 2.2));
        this.head.rotation.y = this.yaw;
      }
    }
    // arms: a slow, out-of-step sway
    for (let i = 0; i < this.arms.length; i++) this.arms[i].rotation.z = s.armSway * Math.sin(t * 1.1 + i * 2.1 + this.seed);
    // hover: bob, and lean into the motion
    if (s.hover) {
      this.lean += (-THREE.MathUtils.clamp(speed * 0.1, -0.14, 0.14) - this.lean) * (1 - Math.exp(-dt * 3));
      this.model.position.y = this.baseY + 0.02 * Math.sin(t * 1.7);
      this.model.rotation.z = this.lean; // about the model's centre (mid-height), leaving the group's own rotation to the caller
    }
    // lights
    for (const l of this.lights) {
      const p = (t * (l.kind === 'beacon' ? 1.2 : l.kind === 'nav_red' ? 0.7 : 0.45) + l.phase) % 1;
      l.mesh.visible = l.kind === 'beacon' ? p < 0.5 : l.kind === 'nav_red' ? p < 0.12 : p < 0.7;
    }
  }
}
