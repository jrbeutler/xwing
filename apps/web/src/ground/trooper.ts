// A soldier for ground missions: a dressed model, the clip that suits what they are doing, both hands kept on the gun and both
// feet kept where they were put down.
import * as THREE from 'three';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { CLASSES, type ClassId, type GearId } from '@xw/ground';
import { kitPieces } from './kit';
import { gunParts, holder, loadSoldiers, outfit, soldiers, type GunKind, type Prop } from './soldierAsset';

export { CLASS_COLOR, loadSoldiers } from './soldierAsset';
export type Pose = 'ready' | 'aim' | 'kneel' | 'down';
/** What a soldier hides behind: how high (0 nothing, 1 low, 2 high), which shoulder is to it, and whether they are right down. The
 *  cover is straight ahead of the trooper (+z); `l` looks along it to their right. */
export interface Hiding { cover: number; shoulder: 'l' | 'r'; tight: boolean }
/** A ladder being climbed: the ground under its rungs, the way to the wall, half its width, the space between rungs, and how many there are. */
export interface Climb { at: THREE.Vector3; way: THREE.Vector3; half: number; gap: number; count: number }
/** Single actions. The first three take the whole body; the rest only the arms, over whatever stance they are in. */
export type Deed = 'treat' | 'plant' | 'lift' | 'reload' | 'signal' | 'alert' | 'heal' | 'heal_self' | 'draw';

const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion();
/** Clips without the left hand on the gun. */
const LOOSE = new Set(['throw', 'fall_back', 'fall_front', 'wounded', 'dead', 'carried', 'carried_low', 'treat', 'plant', 'lift', 'carry', 'carry_low', 'carry_run']);
/** Clips in which the feet go where they like; in all others they stay down, and step when they have to. */
const FOOTLOOSE = new Set(['run', 'carry_run', 'fall_back', 'fall_front', 'wounded', 'dead', 'carried', 'carried_low']);
const FADE: Record<string, number> = { run: 0.2, carry_run: 0.2, aim: 0.24, aim_low: 0.26, throw: 0.12, fall_back: 0.1, fall_front: 0.1, wounded: 0.25, dead: 0.25, carried: 0.35, treat: 0.16, plant: 0.16, lift: 0.16 };
/** Milliseconds from the start of a throw until the grenade leaves the hand. */
const RELEASE = 590;
const RELOAD: Record<GunKind, { clip: string; prop: Prop }> = { rifle: { clip: 'reload', prop: 'mag' }, sniper: { clip: 'reload', prop: 'mag' }, pistol: { clip: 'reload', prop: 'mag' }, shotgun: { clip: 'reload_shell', prop: 'shell' }, cannon: { clip: 'reload_drum', prop: 'drum' } };
let serial = 0;

export class Trooper extends THREE.Group {
  /** What they are doing; `hiding` says how, when they are not aiming. */
  pose: Pose = 'ready';
  hiding: Hiding = { cover: 0, shoulder: 'l', tight: false };
  /** Over a comrade's shoulder: hangs folded about its own origin. `folded` when that comrade kneels. */
  carried = false;
  folded = false;
  /** Has someone over the left shoulder. */
  laden = false;
  /** Firing from behind something low: crouched, the gun over its top. */
  low = false;
  /** Set to keep firing: wide and leaning into it. */
  braced = false;
  /** On a ladder: hands and feet go from rung to rung as the body is moved up or down it, and the gun is on the back. */
  ladder: Climb | null = null;
  private speed = 0;
  private dead = false;
  private shot = '';
  private shotLeft = 0;
  private body: Body | null = null;
  private gone = false;
  constructor(readonly type: ClassId, readonly side: string, readonly female = false) {
    super();
    if (soldiers()) this.body = new Body(this); else void loadSoldiers().then(() => { if (!this.gone) this.body = new Body(this); }, (e) => console.warn('soldiers not loaded', e));
  }
  /** Stands there at once if the models are loaded, and otherwise appears when they are. */
  static make(type: ClassId, side: string, female = false) { return new Trooper(type, side, female); }
  /** False until the models have loaded. */
  get ready() { return !!this.body; }

  /** Kit on show, on the body and the gun. */
  gear: GearId[] = [];
  wear(gear: GearId[]) { if (gear.join() === this.gear.join()) return; this.gear = [...gear]; this.body?.wear(gear); }

  /** Metres a second over the ground; 0 stops. The feet keep up. */
  walk(speed: number) { this.speed = speed; if (speed > 0) this.shot = ''; }
  get walking() { return this.speed > 0; }
  /** Falls: back, to lie wounded, or forward for good. */
  fall(dead = false) {
    if (this.pose === 'down' && this.dead === dead) return;
    const lying = this.pose === 'down';
    this.pose = 'down'; this.dead = dead; this.speed = 0; this.laden = false;
    this.body?.drop();
    // Someone wounded who dies just goes limp where they lie.
    if (!lying) this.once(dead ? 'fall_front' : 'fall_back');
  }
  rise() { if (this.pose === 'down') { this.pose = 'ready'; this.dead = false; this.shot = ''; } }
  /** The gun's kick, for one shot. */
  kick() { const k = this.body?.kind; this.body?.add(k === 'pistol' ? 'recoil_pistol' : k === 'cannon' ? 'recoil_hip' : 'recoil'); }
  /** Knocked by a hit. */
  flinch() { if (this.pose !== 'down') this.body?.add('hit'); }
  /** Straightens and breathes out, on being treated. */
  ease() { this.body?.add('relief'); }
  /** Throws with the left hand. Returns how many ms (at speed 1) until it lets go. */
  toss() { this.once('throw'); return RELEASE; }
  /** An overhand blow with a blade in the left hand. Returns how many ms (at speed 1) until it lands. */
  slash() { this.once('throw'); this.body?.blade(1.15); return RELEASE; }
  /** Does one thing. `to` is where the left hand has to get to, in the world. Returns the ms (at speed 1) at which each part of it
   *  happens, and `end`. */
  act(deed: Deed, to?: THREE.Vector3): Record<string, number> {
    const { clip: name, prop } = deed === 'reload' ? RELOAD[CLASSES[this.type].weapon.kind] : { clip: deed, prop: deed === 'heal' || deed === 'heal_self' || deed === 'treat' ? 'injector' as Prop : null };
    const low = `${name}_low`, clip = (this.hiding.cover === 1 || this.hiding.tight) && soldiers()?.info[low] ? low : name;
    const info = soldiers()?.info[clip], ms: Record<string, number> = { end: (info?.duration ?? 1) * 1000 };
    for (const [k, t] of Object.entries(info?.marks ?? {})) ms[k] = t * 1000;
    if (info?.over) this.body?.overlay(clip, prop, to); else { this.once(clip); this.body?.carryProp(clip, prop); }
    return ms;
  }
  /** Put another gun in their hands, or null for their own. A sidearm is drawn, with the long gun going to the back. Returns the ms it takes. */
  hold(kind: GunKind | null) { return this.body?.swap(kind ?? CLASSES[this.type].weapon.kind, this.visible && this.pose !== 'down') ?? 0; }
  private once(clip: string) { this.shot = clip; this.shotLeft = soldiers()?.info[clip]?.duration ?? 1; this.body?.restart(clip); }

  private clip() {
    const h = this.hiding, k = this.body?.wants;
    if (this.carried) return this.folded ? 'carried_low' : 'carried';
    if (this.shot) return this.shot;
    if (this.pose === 'down') return this.dead ? 'dead' : 'wounded';
    if (this.ladder) return 'idle';
    if (this.laden) return this.speed > 0 ? 'carry_run' : h.cover === 1 || h.tight ? 'carry_low' : 'carry';
    if (this.speed > 0) return 'run';
    if (this.pose === 'aim') {
      if (k === 'pistol') return this.low ? 'pistol_low' : 'pistol';
      if (k === 'cannon') return this.low ? 'aim_hip_low' : this.braced ? 'brace_hip' : 'aim_hip';
      return this.low ? 'aim_low' : this.braced ? 'brace' : 'aim';
    }
    if (h.cover === 2) return `${h.tight ? 'tight' : 'high'}_${h.shoulder}`;
    if (h.cover || h.tight || this.pose === 'kneel') return `${h.tight ? 'curl' : 'low'}_${h.shoulder}`;
    return 'idle';
  }
  update(dt: number) {
    if (this.shot && (this.shotLeft -= dt) <= 0.02) this.shot = '';
    this.body?.update(dt, this.clip(), this.speed);
  }
  /** The end of the barrel, in the world. */
  muzzle() { return this.body?.muzzle() ?? this.localToWorld(new THREE.Vector3(-0.1, 1.45, 0.9)); }
  /** A copy of what is in the left hand, where it is in the world: to be let go of. */
  shed() { return this.body?.shed() ?? null; }
  /** The throwing hand. */
  hand() { return this.body?.at('hand_l', new THREE.Vector3(0, 0.1, 0)) ?? this.localToWorld(new THREE.Vector3(0.3, 1.7, 0)); }
  /** Between the two hands. */
  hands() { return this.hand().lerp(this.body?.at('hand_r', new THREE.Vector3(0, 0.1, 0)) ?? this.hand(), 0.5); }
  /** The middle of the chest, however they stand or lie. */
  chest() { return this.body?.rest('spine_03', new THREE.Vector3(0, 1.3, 0.16)) ?? this.localToWorld(new THREE.Vector3(0, 1.3, 0.1)); }
  /** The rocket tubes on the heavy's back; the muzzle of anyone else. */
  tubes() { return this.type === 'heavy' && this.body ? this.body.rest('spine_03', new THREE.Vector3(-0.19, 1.63, 0.05)) : this.muzzle(); }
  /** The top of the left shoulder, for carrying someone. */
  shoulder() { return this.body?.at('clavicle_l', new THREE.Vector3(0, 0.14, 0)).add(new THREE.Vector3(0, 0.1, 0)) ?? this.localToWorld(new THREE.Vector3(0.2, 1.5, 0)); }
  dispose() { this.gone = true; this.body?.dispose(); this.removeFromParent(); }
}

/** Bones moved by hand after the clips have been played, put back before the next frame's. */
const MOVED = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'neck_01', 'head', 'gun', ...['clavicle', 'upperarm', 'lowerarm', 'hand', 'pad', 'elbow', 'thigh', 'calf', 'foot', 'knee'].flatMap((b) => [`${b}_l`, `${b}_r`])];
const ARMS = /^(clavicle|upperarm|lowerarm|hand|gun|pad|elbow)/;
interface Track { bone: THREE.Object3D; move: boolean; add: boolean; first: THREE.Quaternion; at: { evaluate(t: number): ArrayLike<number> } }
interface Overlay { name: string; tracks: Track[]; t: number; back: boolean; length: number; rate: number; w: number; prop: Prop | null; to: THREE.Vector3 | null; off: [number, number]; marks: Record<string, number>; swap: GunKind | null }
interface Foot { side: 'l' | 'r'; down: boolean; p: THREE.Vector3; q: THREE.Quaternion; want: THREE.Vector3; turn: THREE.Quaternion; gap: number; from: THREE.Vector3; to: THREE.Vector3; land: THREE.Vector3; t: number; time: number; high: number }

/** The model itself. */
const ghosts = new Map<string, THREE.Material>();
/**
 * A flat tint for whatever stands between a soldier and the camera. It is drawn after the scenery and before the soldiers
 * (`renderOrder`), only where something hides them by a hand's breadth or more, so uneven ground doesn't set it off.
 */
function ghost(side: string) {
  let m = ghosts.get(side);
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color: side === 'p2' ? 0xff8a3c : 0x1f86f0, opacity: 0.55, depthFunc: THREE.GreaterDepth, depthWrite: false, blending: THREE.CustomBlending, fog: false });
    // Not `transparent`, which would draw it after the soldiers.
    m.onBeforeCompile = (s) => { s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', 'gl_FragColor = vec4(outgoingLight, opacity);'); s.vertexShader = s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvec4 nearer = projectionMatrix * (mvPosition + vec4(0.0, 0.0, 0.35, 0.0));\ngl_Position.z = nearer.z / nearer.w * gl_Position.w;'); };
    ghosts.set(side, m);
  }
  return m;
}
class Body {
  private ghosts: THREE.Mesh[] = [];
  private l = soldiers()!;
  private model = clone(this.l.rig);
  private bones = new Map<string, THREE.Object3D>();
  private skeleton: THREE.Skeleton;
  private mixer: THREE.AnimationMixer;
  private acts = new Map<string, { a: THREE.AnimationAction; w: number }>();
  private gun = new THREE.Group();
  /** What is fixed to their own gun; it goes with it. */
  private gunKit = new THREE.Group();
  /** The long gun when it is on the back, and whatever the left hand holds for a moment. */
  private back = new THREE.Group();
  private palm = new THREE.Group();
  /** A gun on its way between hand and back: which, from where in its holder's space, and how far. */
  private ferry: { g: THREE.Group; home: THREE.Matrix4; p: THREE.Vector3; q: THREE.Quaternion; t: number } | null = null;
  private inPalm: Prop | null = null;
  private withProp: { clip: string; prop: Prop; t: number } | null = null;
  /** The gun in hand; `wants` is ahead of it while one is being drawn. */
  kind: GunKind = 'rifle';
  wants: GunKind = 'rifle';
  private phase = (serial++ * 0.618) % 1;
  private started = false;
  private over: Overlay | null = null;
  private fading: Overlay | null = null;
  private saved: { b: THREE.Object3D; q: THREE.Quaternion }[];
  private gunAt = V();
  /** The ladder they are on or have just left, how firmly they hold it, and whether the gun is on the back for it. */
  private rungs: Climb | null = null;
  private grasp = 0;
  private slung = false;
  private feet: Foot[] = (['l', 'r'] as const).map((side) => ({ side, down: false, p: V(), q: Q(), want: V(), turn: Q(), gap: 0, from: V(), to: V(), land: V(), t: 1, time: 0.2, high: 0 }));
  constructor(private t: Trooper) {
    const { l, model } = this, woman = t.female ? 0.965 : 1;
    model.traverse((o) => this.bones.set(o.name, o));
    this.saved = MOVED.map((n) => ({ b: this.bones.get(n)!, q: this.bones.get(n)!.quaternion.clone() }));
    this.gunAt.copy(this.bones.get('gun')!.position);
    this.skeleton = new THREE.Skeleton(l.bones.map((b) => this.bones.get(b) as THREE.Bone), l.inverses);
    const root = new THREE.Group();
    root.scale.setScalar(woman);
    root.add(model);
    for (const { finish, geo } of outfit(l, t.type, t.side, t.female)) {
      const m = new THREE.SkinnedMesh(geo, l.finish[finish]);
      m.bind(this.skeleton, new THREE.Matrix4());
      m.castShadow = finish !== 'lamp'; m.receiveShadow = true;
      // Clips move them up to a metre from where they stand; the bounds of the standing pose are not enough.
      m.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.8, 0), 2);
      m.renderOrder = 2;
      root.add(m);
      if (finish === 'lamp') continue;
      const g = new THREE.SkinnedMesh(geo, ghost(t.side));
      g.bind(this.skeleton, new THREE.Matrix4()); g.boundingSphere = m.boundingSphere; g.renderOrder = 1;
      this.ghosts.push(g); root.add(g);
    }
    this.gun.applyMatrix4(holder(l.inverses[l.bones.indexOf('gun')]));
    this.bones.get('gun')!.add(this.gun);
    // Flat across the back, muzzle up behind the right shoulder.
    const along = new THREE.Vector3(-0.34, 0.94, 0).normalize(), flat = new THREE.Vector3(0, 0, 1);
    this.back.applyMatrix4(l.inverses[l.bones.indexOf('spine_03')].clone().multiply(new THREE.Matrix4().makeBasis(flat, along.clone().cross(flat), along).setPosition(0.13, 0.95, -0.275)));
    this.bones.get('spine_03')!.add(this.back);
    // The palm's axes are those of the gun it would be holding.
    const { at, turn } = l.grip;
    this.palm.applyMatrix4(new THREE.Matrix4().compose(at, turn, new THREE.Vector3(1, 1, 1)).invert().multiply(new THREE.Matrix4().makeTranslation(l.gun.rifle.fore.x, l.gun.rifle.fore.y, l.gun.rifle.fore.z)));
    this.bones.get('hand_l')!.add(this.palm);
    this.arm(CLASSES[t.type].weapon.kind);
    this.wants = this.kind;
    this.wear(t.gear);
    this.mixer = new THREE.AnimationMixer(model);
    t.add(root);
    this.update(0, 'idle', 0);
  }
  private knife: THREE.Group | null = null;
  private knifeFor = 0;
  /** A glowing blade in the left hand, for so many seconds. */
  blade(s: number) {
    if (!this.knife) {
      const edge = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.05, 0.42), new THREE.MeshStandardMaterial({ color: 0xbfefff, emissive: 0x57c7ff, emissiveIntensity: 1.6 })), grip = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.045, 0.14), new THREE.MeshStandardMaterial({ color: 0x20262e, roughness: 0.6 }));
      edge.position.z = 0.27; this.knife = new THREE.Group().add(edge, grip); this.knife.applyMatrix4(this.palm.matrix); this.bones.get('hand_l')!.add(this.knife);
    }
    this.knife.visible = true; this.knifeFor = s;
  }
  private fill(g: THREE.Group, kind: GunKind | Prop) {
    g.clear();
    for (const { finish, geo } of gunParts(this.l, kind, this.t.type, this.t.side)) { const m = new THREE.Mesh(geo, this.l.finish[finish]); m.castShadow = finish !== 'lamp'; m.renderOrder = 2; g.add(m); }
  }
  /** This gun in the hands; their own goes on the back if it is another. */
  private arm(kind: GunKind) {
    if (kind === this.kind && this.gun.children.length) return;
    const own = CLASSES[this.t.type].weapon.kind;
    this.kind = kind;
    this.fill(this.gun, kind);
    this.back.clear();
    if (kind !== own) this.fill(this.back, own);
    (kind === own ? this.gun : this.back).add(this.gunKit);
  }
  private worn: THREE.Object3D[] = [];
  wear(gear: GearId[]) {
    for (const o of this.worn) o.removeFromParent();
    this.worn = [];
    for (const { bone, mesh } of gear.flatMap(kitPieces)) {
      this.worn.push(mesh);
      if (bone === 'gun') { this.gunKit.add(mesh); continue; }
      mesh.applyMatrix4(this.l.inverses[this.l.bones.indexOf(bone)]);
      this.bones.get(bone)!.add(mesh);
    }
  }
  swap(kind: GunKind, act: boolean) {
    if (kind === this.wants) return 0;
    this.wants = kind;
    if (!act) { if (this.over?.swap) this.over = null; this.arm(kind); this.gun.visible = true; return 0; }
    this.overlay('draw', null, undefined, kind === CLASSES[this.t.type].weapon.kind, kind);
    return this.over!.length * 1000;
  }
  /** Hand the long gun over between the hands and the back, sliding it the last of the way. */
  private pass(from: THREE.Group, to: THREE.Group, change: () => void) {
    this.t.updateWorldMatrix(true, true);
    const home = to.matrix.clone(), m = to.parent!.matrixWorld.clone().invert().multiply(from.matrixWorld), p = V(), q = Q();
    m.decompose(p, q, V());
    change();
    this.ferry = { g: to, home, p, q, t: 0 };
  }
  private carryOver(dt: number) {
    const f = this.ferry;
    if (!f) return;
    f.t = Math.min(1, f.t + dt / 0.16);
    const p = V(), q = Q(), k = ease(f.t);
    f.home.decompose(p, q, V());
    f.g.position.lerpVectors(f.p, p, k); f.g.quaternion.slerpQuaternions(f.q, q, k);
    if (f.t >= 1) this.ferry = null;
  }
  private put(p: Prop | null) { if (p === this.inPalm) return; this.inPalm = p; this.palm.clear(); if (p) this.fill(this.palm, p); }
  shed() {
    if (!this.inPalm) return null;
    const g = this.palm.clone(); this.palm.updateWorldMatrix(true, false);
    this.palm.matrixWorld.decompose(g.position, g.quaternion, g.scale);
    return g;
  }
  /** Stop whatever the arms were at. */
  drop() { if (this.over?.swap) { this.arm(this.over.swap); this.gun.visible = true; } this.over = this.fading = this.withProp = null; this.put(null); }
  overlay(name: string, prop: Prop | null, to?: THREE.Vector3, back = false, swap: GunKind | null = null) {
    const clip = this.l.clips.get(name), i = this.l.info[name];
    if (!clip) return;
    if (this.over?.swap && !swap) { this.arm(this.over.swap); this.gun.visible = true; }
    if (this.over) this.fading = this.over;
    const tracks = clip.tracks.flatMap((t): Track[] => {
      const [bone, what] = t.name.split('.'), arm = ARMS.test(bone), b = this.bones.get(bone);
      if (!b || !(arm || /^(spine|neck|head)/.test(bone))) return [];
      return [{ bone: b, move: what === 'position', add: !arm, first: Q().fromArray(t.values).invert(), at: (t as unknown as { createInterpolant(): Track['at'] }).createInterpolant() }];
    });
    this.over = { name, tracks, t: 0, back, length: i.duration, rate: i.rate, w: 0, prop, to: to ?? null, off: i.off ?? [0, i.duration], marks: i.marks ?? {}, swap };
  }
  /** A thing in the left hand during a clip for the whole body. */
  carryProp(clip: string, prop: Prop | null) { this.withProp = prop ? { clip, prop, t: 0 } : null; }
  private act(name: string) {
    let x = this.acts.get(name);
    const clip = this.l.clips.get(name);
    if (!x && clip) {
      const a = this.mixer.clipAction(clip), i = this.l.info[name];
      if (!i.loop) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
      a.timeScale = i.rate; a.play(); a.time = i.loop ? this.phase * clip.duration : 0;
      a.setEffectiveWeight(0);
      this.acts.set(name, x = { a, w: 0 });
    }
    return x;
  }
  restart(name: string) { const x = this.act(name); if (x) { x.a.reset().play(); x.a.setEffectiveWeight(x.w); } }
  /** Play something on top of the rest. */
  add(name: string) { const clip = this.l.clips.get(name)!, a = this.mixer.clipAction(clip); a.setLoop(THREE.LoopOnce, 1); a.reset().play(); }

  update(dt: number, clip: string, speed: number) {
    if (this.knife?.visible && (this.knifeFor -= dt) <= 0) this.knife.visible = false;
    const now = this.act(clip);
    if (!now) return;
    for (const g of this.ghosts) g.visible = clip !== 'dead';
    // Each clip's share moves steadily to where it should be, so a change of mind half way never jumps.
    const by = this.started ? dt / (FADE[clip] ?? 0.3) : 1;
    this.started = true;
    let sum = 0, free = 0;
    for (const x of this.acts.values()) { x.w = x === now ? Math.min(1, x.w + by) : Math.max(0, x.w - by); sum += ease(x.w); }
    for (const [n, x] of this.acts) { const w = ease(x.w) / sum; x.a.enabled = w > 0; x.a.setEffectiveWeight(w); if (LOOSE.has(n)) free += w; }
    for (const n of ['run', 'carry_run']) {
      const run = this.acts.get(n);
      if (run && speed > 0) run.a.timeScale = this.l.info[n].rate * THREE.MathUtils.clamp(speed / (this.l.info[n].speed! * (this.t.female ? 0.965 : 1)), 0.45, 1.7);
    }
    const gun = this.bones.get('gun')!;
    for (const s of this.saved) s.b.quaternion.copy(s.q);
    gun.position.copy(this.gunAt);
    this.mixer.update(dt);
    for (const s of this.saved) s.q.copy(s.b.quaternion);
    this.gunAt.copy(gun.position);
    if (this.fading && (this.fading.w -= dt / 0.15) <= 0) this.fading = null;
    if (this.fading) this.lay(this.fading, 0);
    if (this.over) free = Math.max(free, this.lay(this.over, dt)); else if (this.withProp) this.handle(dt); else this.put(null);
    // The gun keeps to the hand unless it is over a comrade's shoulder.
    this.back.visible = true;
    // Back in the hands only once they have let go.
    this.sling(!!this.t.ladder || this.grasp > 0.35);
    if (clip === 'carried' || clip === 'carried_low' || this.slung) this.gun.visible = false; else if (!this.over?.swap) this.gun.visible = true;
    this.carryOver(dt);
    this.t.updateWorldMatrix(true, true);
    if (free < 0.99 && !this.slung) this.reach(1 - free);
    if (this.over?.to) this.touch(this.over);
    if (this.t.ladder) this.rungs = this.t.ladder;
    this.grasp = THREE.MathUtils.clamp(this.grasp + (this.t.ladder ? dt : -dt) / 0.22, 0, 1);
    this.walk(dt, FOOTLOOSE.has(clip) || this.grasp > 0);
    if (this.grasp > 0) this.climb(this.rungs!, ease(this.grasp)); else this.rungs = null;
  }
  /** The gun to the back to climb, and into the hands again after. */
  private sling(on: boolean) {
    if (on === this.slung) return;
    const own = CLASSES[this.t.type].weapon.kind;
    if (on) { this.drop(); this.arm(own); this.wants = own; this.pass(this.gun, this.back, () => { this.fill(this.back, own); this.back.add(this.gunKit); }); }
    else this.pass(this.back, this.gun, () => { this.back.clear(); this.gun.add(this.gunKit); });
    this.slung = on;
  }
  /**
   * Hands and feet on the rungs, `k` of the way from where the clip has them. Everything follows from how high the body is, so it is the
   * same going down. Each hand moves with the foot across from it, two rungs at a time, and holds still in between.
   */
  private climb(l: Climb, k: number) {
    const { grip, hold, gun } = this.l, { way, gap } = l, y = this.t.position.y - l.at.y, UP = new THREE.Vector3(0, 1, 0), left = UP.clone().cross(way), beat = y / (2 * gap), roof = l.count * gap;
    /** Where a limb is: the height it is at, and how far through a move to the next. */
    const step = (p: number, rung: number) => { const n = Math.floor(p), f = Math.min(1, (p - n) / 0.44), at = (i: number) => (2 * i + rung) * gap; return { from: at(n - 1), to: at(n), f: ease(f), lift: Math.sin(f * Math.PI) }; };
    // Square to the ladder, where they otherwise stand with one shoulder forward.
    for (const [b, share] of [['pelvis', 1], ['spine_01', 0.5], ['spine_02', 1]] as const) {
      const ahead = new THREE.Vector3(0, 0, 1).applyQuaternion(this.turned(b === 'pelvis' ? b : 'spine_03'));
      this.tip(this.bones.get(b)!, Q().setFromAxisAngle(UP, Math.atan2(ahead.dot(left), ahead.dot(way)) * -share * k));
    }
    // The chest leans in, rocks to the side that bears the weight, and the head looks where they are going.
    const sway = Math.sin(beat * Math.PI * 2);
    for (const [b, tip, roll] of [['spine_01', 0.07, 0.035], ['spine_02', 0.05, 0.035], ['spine_03', 0.02, 0.02], ['neck_01', -0.14, -0.04], ['head', -0.16, -0.04]] as const) this.tip(this.bones.get(b)!, Q().setFromAxisAngle(left, tip * k).multiply(Q().setFromAxisAngle(way, roll * sway * k)));
    this.t.updateWorldMatrix(true, true);
    for (const s of ['l', 'r'] as const) {
      const out = s === 'l' ? 1 : -1, off = s === 'l' ? 0 : 0.5;
      const h = step(beat - 0.3 + off, s === 'l' ? 6 : 5), own = s === 'l' ? grip : hold, hand = this.bones.get(`hand_${s}`)!;
      // As on a gun, turned so that the barrel lies along the rung: fingers over it, thumbs inward. Past the last rung there are the rails.
      const high = THREE.MathUtils.lerp(Math.min(h.from, roof + 1), Math.min(h.to, roof + 1), h.f), rail = THREE.MathUtils.smoothstep(high, roof, roof + gap * 0.6);
      const axes = s === 'l' ? new THREE.Matrix4().makeBasis(UP.clone().negate(), way, left.clone().negate()) : new THREE.Matrix4().makeBasis(way, left, UP);
      const turn = Q().setFromAxisAngle(way, rail * out * Math.PI / 2).multiply(Q().setFromRotationMatrix(axes)), bar = s === 'l' ? gun.rifle.fore : V();
      const to = l.at.clone().addScaledVector(left, out * THREE.MathUtils.lerp(l.half * 0.72, l.half, rail)).addScaledVector(way, -0.07 * h.lift).setY(l.at.y + high).add(own.at.clone().sub(bar).applyQuaternion(turn));
      const was = V().setFromMatrixPosition(hand.matrixWorld);
      this.limb(`upperarm_${s}`, `lowerarm_${s}`, `hand_${s}`, was.lerp(to, k), hand.getWorldQuaternion(Q()).slerp(turn.multiply(own.turn), k), left.clone().multiplyScalar(out * 0.7).addScaledVector(UP, -1).addScaledVector(way, -0.2), k);
      this.part(`pad_${s}`, `clavicle_${s}`, `upperarm_${s}`, 0.62); this.part(`elbow_${s}`, `upperarm_${s}`, `lowerarm_${s}`, 0.5);
    }
    for (const s of ['l', 'r'] as const) {
      const out = s === 'l' ? 1 : -1, f = step(beat + 0.28 * Math.min(1, y / gap) + (s === 'r' ? 0 : 0.5), s === 'r' ? 2 : 1), foot = this.bones.get(`foot_${s}`)!, was = V().setFromMatrixPosition(foot.matrixWorld), sole = was.y - this.t.position.y;
      const high = THREE.MathUtils.lerp(THREE.MathUtils.clamp(f.from, 0, roof), THREE.MathUtils.clamp(f.to, 0, roof), f.f), on = Math.min(1, high / gap);
      // The ball of the foot on the rung, or flat on the ground before the first one.
      const to = l.at.clone().addScaledVector(left, out * 0.13).addScaledVector(way, -0.15 - 0.1 * (1 - on) - 0.09 * f.lift).setY(l.at.y + high + sole + 0.02 * on);
      const turn = Q().setFromAxisAngle(left, 0.16 * on - 0.25 * f.lift * on).multiply(foot.getWorldQuaternion(Q()));
      this.limb(`thigh_${s}`, `calf_${s}`, `foot_${s}`, was.lerp(to, k), foot.getWorldQuaternion(Q()).slerp(turn, k), way.clone().addScaledVector(left, out * 0.55), k);
      this.part(`knee_${s}`, `thigh_${s}`, `calf_${s}`, 0.5);
    }
  }
  /** Armour over a joint turns part of the way from the bone above it to the one below, as in the clips. */
  private part(joint: string, above: string, below: string, k: number) {
    const b = this.bones.get(joint)!;
    b.quaternion.copy(b.parent!.getWorldQuaternion(Q()).invert().multiply(this.turned(above).slerp(this.turned(below), k)).multiply(this.unrest(joint).invert()));
    b.updateMatrixWorld(true);
  }
  /** Undoes how a bone lies in the standing pose. */
  private unrest(b: string) { return Q().setFromRotationMatrix(new THREE.Matrix4().extractRotation(this.l.inverses[this.l.bones.indexOf(b)])); }
  /** How far a bone is turned, in the world, from the standing pose facing +z. */
  private turned(b: string) { return this.bones.get(b)!.getWorldQuaternion(Q()).multiply(this.unrest(b)); }
  /** Turn a bone, and all that hangs on it, by a turn given in the world. */
  private tip(b: THREE.Object3D, by: THREE.Quaternion) { const p = b.parent!.getWorldQuaternion(Q()), w = b.getWorldQuaternion(Q()); b.quaternion.copy(p.invert().multiply(by).multiply(w)); b.updateWorldMatrix(false, true); }
  /** Lay an overlay on the pose: the arms as in the clip, the back and head turned by as much as they turn in it. Returns how free the
   *  left hand is. */
  private lay(o: Overlay, dt: number) {
    o.t += dt;
    const left = o.length - o.t, t = THREE.MathUtils.clamp(o.back ? left : o.t, 0, o.length), q = Q(), one = Q();
    if (o === this.over) o.w = Math.min(1, o.t / 0.16, Math.max(0, left / 0.14));
    const w = ease(THREE.MathUtils.clamp(o.w, 0, 1));
    for (const k of o.tracks) {
      const v = k.at.evaluate(t * o.rate);
      if (k.move) { k.bone.position.lerp(V().fromArray(v as number[]), w); continue; }
      q.fromArray(v as number[]);
      if (k.add) k.bone.quaternion.multiply(one.identity().slerp(k.first.clone().multiply(q), w)); else k.bone.quaternion.slerp(q, w);
    }
    if (o !== this.over) return 0;
    const m = o.marks;
    if (o.swap) {
      // Between the shoulder and the hip the hand is empty.
      const own = CLASSES[this.t.type].weapon.kind, armed = o.back ? o.swap : own, side = o.back ? this.kind : o.swap;
      if (o.back) { if (t < m.grab && t >= m.stow) this.gun.visible = false; else if (t < m.stow) { if (!this.gun.visible) { this.pass(this.back, this.gun, () => { this.arm(armed); this.gun.visible = true; }); } } }
      else if (t >= m.grab) { this.arm(side); this.gun.visible = true; } else if (t >= m.stow && !this.back.children.length) this.pass(this.gun, this.back, () => { this.gun.visible = false; this.fill(this.back, own); });
    }
    this.put(o.prop && ((t > m.take && t < m.give) || (t > (m.take2 ?? 9) && t < m.give2) || (t > (m.pull ?? 9) && t < m.drop)) ? o.prop : null);
    if (left <= 0) { if (o.swap) { this.arm(o.swap); this.gun.visible = true; } this.put(null); this.over = null; }
    const [a, b] = o.off, r = 0.1;
    return b > a ? THREE.MathUtils.clamp(Math.min((t - a) / r, (b - t) / r + 1), 0, 1) : 0;
  }
  private handle(dt: number) {
    const w = this.withProp!, i = this.l.info[w.clip], m = i.marks!;
    w.t += dt;
    this.put(w.t > m.take && w.t < m.give ? w.prop : null);
    if (w.t > i.duration) this.withProp = null;
  }
  /** Bring the left hand to this gun's fore grip: guns differ in length, and blending between clips pulls the hand off. */
  private reach(k: number) {
    const ha = this.bones.get('hand_l')!, { grip, wrap, gun } = this.l, pistol = this.kind === 'pistol';
    const at = pistol ? wrap.at.clone() : grip.at.clone().add(gun[this.kind].fore).sub(gun.rifle.fore);
    const H = V().setFromMatrixPosition(ha.matrixWorld), qh = ha.getWorldQuaternion(Q());
    this.limb('upperarm_l', 'lowerarm_l', 'hand_l', at.applyMatrix4(this.gun.matrixWorld).lerp(H, 1 - k), this.gun.getWorldQuaternion(Q()).multiply(pistol ? wrap.turn : grip.turn).slerp(qh, 1 - k));
  }
  /** Bring what the left hand holds to the place it is meant for. */
  private touch(o: Overlay) {
    const m = o.marks, w = ease(THREE.MathUtils.clamp(Math.min((o.t - m.take - 0.08) / 0.2, (m.done + 0.18 - o.t) / 0.18), 0, 1));
    if (w <= 0) return;
    const ha = this.bones.get('hand_l')!, H = V().setFromMatrixPosition(ha.matrixWorld), tip = this.palm.localToWorld(new THREE.Vector3(0, 0.03, 0.135)), want = H.clone().add(o.to!.clone().sub(tip).multiplyScalar(w));
    this.limb('upperarm_l', 'lowerarm_l', 'hand_l', want, ha.getWorldQuaternion(Q()));
  }
  /** Bend two bones so that the end of the second is at `want`, turned as given. The middle joint keeps to its side, or goes
   *  `k` of the way to `pole`. */
  private limb(a: string, b: string, c: string, want: THREE.Vector3, turn: THREE.Quaternion, pole?: THREE.Vector3, k = 1) {
    const up = this.bones.get(a)!, lo = this.bones.get(b)!, ha = this.bones.get(c)!;
    const S = V().setFromMatrixPosition(up.matrixWorld), E = V().setFromMatrixPosition(lo.matrixWorld), H = V().setFromMatrixPosition(ha.matrixWorld);
    const A = S.distanceTo(E), B = E.distanceTo(H), to = want.clone().sub(S), d = Math.min(to.length(), (A + B) * 0.998);
    to.normalize();
    const along = (A * A - B * B + d * d) / (2 * d), off = Math.sqrt(Math.max(0, A * A - along * along)), side = E.clone().sub(S);
    side.addScaledVector(to, -side.dot(to)).normalize();
    if (pole) { const p = pole.clone().addScaledVector(to, -pole.dot(to)).normalize(); side.lerp(p, k).normalize(); }
    const elbow = S.clone().addScaledVector(to, along).addScaledVector(side, off), end = S.clone().addScaledVector(to, d);
    aim(up, E.sub(S), elbow.clone().sub(S));
    aim(lo, V().setFromMatrixPosition(ha.matrixWorld).sub(V().setFromMatrixPosition(lo.matrixWorld)), end.sub(elbow));
    ha.quaternion.copy(lo.getWorldQuaternion(Q()).invert().multiply(turn));
    ha.updateMatrixWorld(true);
  }
  /** Keep each foot where it was put down while the body turns, shifts or changes stance, and take a step when it is too far from
   *  where it should be. */
  private walk(dt: number, loose: boolean) {
    const [one, two] = this.feet;
    for (const f of this.feet) {
      const foot = this.bones.get(`foot_${f.side}`)!;
      // Where a step comes down: as far on as the body will have moved by then.
      f.to.copy(f.want).negate();
      f.want.setFromMatrixPosition(foot.matrixWorld); foot.getWorldQuaternion(f.turn);
      f.to.add(f.want).multiplyScalar(dt > 0 && f.t < 1 ? 0.5 * (1 - f.t) * f.time / dt : 0).clampLength(0, 0.25).setY(0).add(f.want);
      f.gap = f.down ? Math.hypot(f.want.x - f.p.x, f.want.z - f.p.z) : 0;
    }
    for (const f of this.feet) {
      const { want, turn, gap } = f, other = f === one ? two : one;
      if (loose || !this.t.visible) { f.down = false; f.p.copy(want); f.q.copy(turn); f.t = 1; continue; }
      // Coming out of a run: from wherever it was, by way of a step.
      if (!f.down) { f.down = true; f.t = 1; }
      const twist = f.q.angleTo(turn);
      if (f.t >= 1 && (gap > 0.07 || twist > 0.45) && (other.t >= 0.75 || gap > 0.6) && !(other.t >= 1 && other.gap > gap + 0.02)) {
        f.t = 0; f.from.copy(f.p); f.land.copy(f.to); f.time = 0.17 + 0.12 * Math.min(1, gap); f.high = 0.035 + 0.12 * Math.min(0.6, gap);
      }
      if (f.t < 1) {
        f.t = Math.min(1, f.t + dt / f.time);
        const k = ease(f.t);
        if (f.t < 0.65) f.land.copy(f.to);
        f.p.lerpVectors(f.from, f.land.setY(want.y), k); f.p.y += Math.sin(f.t * Math.PI) * f.high;
        f.q.slerp(turn, Math.min(1, k + 0.15));
        if (f.t >= 1) f.q.copy(turn);
      } else {
        // It may roll on the ball, as the stance asks, but not slide.
        f.p.y += (want.y - f.p.y) * Math.min(1, dt * 14);
        f.q.slerp(turn, Math.min(1, dt * 5));
        if (gap < 0.002 && twist < 0.01 && Math.abs(f.p.y - want.y) < 0.002) continue;
      }
      this.limb(`thigh_${f.side}`, `calf_${f.side}`, `foot_${f.side}`, f.p, f.q);
    }
  }
  muzzle() { return this.gun.localToWorld(this.l.gun[this.kind].muzzle.clone()); }
  at(bone: string, off: THREE.Vector3) { const b = this.bones.get(bone)!; b.updateWorldMatrix(true, false); return b.localToWorld(off); }
  /** A point given where it is on the standing model, moved with a bone. */
  rest(bone: string, p: THREE.Vector3) { return this.at(bone, p.applyMatrix4(this.l.inverses[this.l.bones.indexOf(bone)])); }
  dispose() { this.knife?.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } }); this.wear([]); this.mixer.stopAllAction(); this.mixer.uncacheRoot(this.model); this.skeleton.dispose(); }
}
const ease = (w: number) => w * w * (3 - 2 * w);
/** Turn a bone so that what pointed along `from` points along `to` (world). */
function aim(b: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3) {
  const turn = Q().setFromUnitVectors(from.normalize(), to.normalize()), p = b.parent!.getWorldQuaternion(Q()), w = b.getWorldQuaternion(Q());
  b.quaternion.copy(p.invert().multiply(turn).multiply(w));
  b.updateMatrixWorld(true);
}
