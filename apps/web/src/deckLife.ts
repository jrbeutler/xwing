// The people and droids aboard the command ship (commandShip.ts builds the rooms; this fills them):
// - the rooms behind the windows: pilots in the crew quarters (the squadron's fit pilots, one resting on a bunk),
//   the injured lying in the med bay's beds (a third in a bacta pod) with the medic and a medical droid beside them,
//   and the watch in the command center;
// - the hangar floor: deck crew and pilots walking between the ships, crates and each other, a cargo hauler shuttling
//   between the crate stacks and the pads, a maintenance droid working on the ships, a medical droid passing by.
// Hangar agents walk a visibility graph over the floor that keeps clear of the pads (rebuilt whenever the pads move),
// crates, tanks and the fuel line, turn smoothly, play the walk clip at their ground speed (no foot sliding), keep
// apart from each other, and stop at points of interest to idle or talk. Nothing here knows about the campaign:
// commandShip passes who is fit and who is hurt as plain ids.
//
// Clearance: the graph keeps PAD_MARGIN from every obstacle; agents themselves may be pushed (by each other, or by a
// pad moving under them) closer, down to their own radius (+5 cm), so they can squeeze past one another. A route from
// such a spot starts with a short escape step straight out to the graph's clearance (Nav.path), so nobody is stranded
// where the graph can't reach; someone deeper than that (a pad put down on them) is set down on the nearest node.
//
// Cost: under reduced motion nothing animates (everyone is posed once). Otherwise a crew member's mixer only runs
// while they are in view (a frustum test per room, per hangar agent), and room occupants seen from afar (the home
// view) animate at half rate. Phones get fewer people in the hangar and in the rooms.
import * as THREE from 'three';
import { loadCrew, spawnCrew, type CrewClip, type CrewId, type CrewMember } from './crewAsset';
import { loadDroids, makeDroid, type Droid, type DroidId } from './droidAsset';

/** Someone aboard: a stable id (for their suit colour and build) and whether the body should be a woman's (standing
 *  pilots only: the patient model, used for anyone lying down or in the bacta pod, is a man's body). */
export interface DeckPerson { id: string; female?: boolean; /** Off duty, in the army's green. */ soldier?: boolean }
/** Who is aboard: pilots fit to fly (the quarters show up to three) and the injured (the med bay's beds). */
export interface DeckCrew { fit: DeckPerson[]; hurt: DeckPerson[] }

/** A place in a room (the room group's coordinates, floor y = 0); `face` is the rotation about Y of a model facing +Z. */
export interface Slot { x: number; y: number; z: number; face: number }
export interface RoomSlots {
  crew: { group: THREE.Group; /** a pair at the table */ stand: Slot[]; /** lying on a bunk (head to -Z) */ rest: Slot[] };
  med: { group: THREE.Group; /** on the mattress (head to -Z) */ beds: Slot[]; /** standing in a bacta pod */ pod: Slot[]; medic: Slot; droid: Slot };
  cmd: { group: THREE.Group; /** [0] at a console, [1] and [2] facing each other over the holo table */ crew: Slot[] };
}
/** An axis-aligned box on the hangar floor (x0 < x1, z0 < z1) agents keep out of. */
export interface FloorBox { x0: number; z0: number; x1: number; z1: number }
export interface HangarFloor {
  /** Where agents may walk. */
  bounds: FloorBox;
  /** Crates, tanks, the fuel line... (not inflated). */
  blocks: FloorBox[];
  /** Points of interest beside the crate stacks; `face` is the heading (radians, x→z) to face while there. */
  crates: { x: number; z: number; face: number }[];
}
export interface LifeOptions {
  scene: THREE.Scene;
  rooms: RoomSlots;
  floor: HangarFloor;
  /** Phones: fewer people (hangar and rooms), no character shadows. */
  handheld: boolean;
  /** Reduced motion: everyone is posed once and stays so (no walking, no animation, no blinking lights). */
  still: boolean;
  /** The models could not be loaded (the caller shows its stand-ins). */
  onFail?: (e: unknown) => void;
}

const hashStr = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0) / 4294967296; };
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)];
const pick1 = (xs: readonly number[], id: string) => xs[Math.floor(hashStr(id) * xs.length)];
const pathLength = (x: number, z: number, p: number[]) => { let l = 0; for (let i = 0; i < p.length; i += 2) { l += Math.hypot(p[i] - x, p[i + 1] - z); x = p[i]; z = p[i + 1]; } return l; };
/** Smallest signed difference b - a between two angles. */
const angDiff = (a: number, b: number) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };

// suit colours (sRGB)
const PILOT_SUITS = [0xb85a28, 0x2f3d5c, 0x5c6040, 0x60656d, 0xb85a28];
const DECK_SUITS = [0xcfa43a, 0xc4602a, 0x6f757c, 0x3e5a8a, 0x62663f];

/** Give a crew member a realistic height: the model's own, varied a little per person, kept within 1.6–1.84 m. */
function sizeUp(m: CrewMember, seed: number, lo = 1.6, hi = 1.84) {
  const h = m.template.height;
  const s = THREE.MathUtils.clamp(h * (0.97 + 0.07 * seed), lo, hi) / h;
  m.scale.setScalar(s);
  return s;
}
/** A soft dark disc on the floor under someone: grounds them where no shadow-casting light reaches (one shared texture,
 *  one material per strength, both kept for good). */
const blobMats = new Map<number, THREE.MeshBasicMaterial>();
const blobGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
function blob(parent: THREE.Object3D, w: number, d = w, strength = 1) {
  let mat = blobMats.get(strength);
  if (!mat) {
    const base = blobMats.get(1);
    if (base) mat = Object.assign(base.clone(), { opacity: strength }); // shares the texture
    else {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d')!, gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(0,0,0,0.7)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
      const one = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, fog: false });
      blobMats.set(1, one);
      mat = strength === 1 ? one : Object.assign(one.clone(), { opacity: strength });
    }
    blobMats.set(strength, mat);
  }
  const m = new THREE.Mesh(blobGeo, mat);
  m.scale.set(w, 1, d);
  m.position.y = 0.012;
  m.renderOrder = 1;
  parent.add(m);
  return m;
}
const shadows = (o: THREE.Object3D, cast: boolean) => o.traverse((n) => { if ((n as THREE.Mesh).isMesh) n.castShadow = cast; });

// ---------------------------------------------------------------- walkable floor

interface Disc { x: number; z: number; r: number }
/** A visibility graph over the hangar floor: inflated boxes and discs are blocked; nodes are a grid plus points round the obstacles. */
class Nav {
  boxes: FloorBox[] = [];
  discs: Disc[] = [];
  nx: number[] = []; nz: number[] = [];
  adj: number[][] = [];
  /** Each node's connected component, and the largest one's (the floor proper: the rest are pockets between pads). */
  comp: number[] = []; main = -1;
  /** The front edge in use (the camera sees less of the floor on a wide screen). */
  zMax = Infinity;
  /** Set by path(): the path's first point is an escape step out to the graph's clearance (to be walked exactly). */
  escaped = false;
  /** escape()'s result. */
  ex = 0; ez = 0;
  // scratch for path() (grown as needed, never shrunk): no allocation per query
  private px = new Float64Array(0); private pz = new Float64Array(0); private dist = new Float64Array(0);
  private prev = new Int32Array(0); private chain = new Int32Array(0);
  private done = new Uint8Array(0); private fromS = new Uint8Array(0); private toT = new Uint8Array(0);
  private readonly out: number[] = [];
  constructor(readonly floor: HangarFloor, readonly pad: number) {}

  private zTop() { return Math.min(this.floor.bounds.z1, this.zMax); }

  /** Is (x, z) clear, with `m` metres of extra margin (negative: a little slack for agents being pushed about)? */
  free(x: number, z: number, m = 0) {
    const b = this.floor.bounds;
    if (x < b.x0 || x > b.x1 || z < b.z0 || z > this.zTop()) return false;
    for (const o of this.boxes) if (x > o.x0 - m && x < o.x1 + m && z > o.z0 - m && z < o.z1 + m) return false;
    for (const d of this.discs) { const dx = x - d.x, dz = z - d.z, r = d.r + m; if (dx * dx + dz * dz < r * r) return false; }
    return true;
  }
  /** Is the straight line a→b clear (both ends within the graph's clearance, give or take 5 cm)? */
  clear(ax: number, az: number, bx: number, bz: number) {
    return this.free(ax, az, -0.05) && this.free(bx, bz, -0.05) && this.segClear(ax, az, bx, bz);
  }
  /** Does the segment a→b miss every inflated disc and box? (Scalar slab test: no allocation.) */
  private segClear(ax: number, az: number, bx: number, bz: number) {
    const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz || 1e-9;
    for (const d of this.discs) {
      const t = THREE.MathUtils.clamp(((d.x - ax) * dx + (d.z - az) * dz) / len2, 0, 1);
      const px = ax + dx * t - d.x, pz = az + dz * t - d.z;
      if (px * px + pz * pz < d.r * d.r) return false;
    }
    for (const o of this.boxes) {
      let t0 = 0, t1 = 1;
      if (Math.abs(dx) < 1e-9) { if (ax <= o.x0 || ax >= o.x1) continue; }
      else {
        let p = (o.x0 - ax) / dx, q = (o.x1 - ax) / dx;
        if (p > q) { const t = p; p = q; q = t; }
        if (p > t0) t0 = p;
        if (q < t1) t1 = q;
        if (t0 >= t1) continue;
      }
      if (Math.abs(dz) < 1e-9) { if (az <= o.z0 || az >= o.z1) continue; }
      else {
        let p = (o.z0 - az) / dz, q = (o.z1 - az) / dz;
        if (p > q) { const t = p; p = q; q = t; }
        if (p > t0) t0 = p;
        if (q < t1) t1 = q;
        if (t0 >= t1) continue;
      }
      return false;
    }
    return true;
  }
  /**
   * The nearest point (ex, ez) a short step from (x, z) that is clear by the graph's full clearance: out radially from
   * a pad, out through the nearest side of a box, back inside the floor. False if there is none within `reach` m.
   */
  escape(x: number, z: number, reach = 1.2) {
    const b = this.floor.bounds, x0 = x, z0 = z, e = 0.06;
    for (let it = 0; it < 6; it++) {
      x = THREE.MathUtils.clamp(x, b.x0 + e, b.x1 - e);
      z = THREE.MathUtils.clamp(z, b.z0 + e, this.zTop() - e);
      let moved = false;
      for (const d of this.discs) {
        let dx = x - d.x, dz = z - d.z, dd = Math.hypot(dx, dz);
        const r = d.r + e;
        if (dd >= r) continue;
        if (dd < 1e-6) { dx = 0; dz = 1; dd = 1; }
        x = d.x + (dx / dd) * r; z = d.z + (dz / dd) * r; moved = true;
      }
      for (const o of this.boxes) {
        if (!(x > o.x0 - e && x < o.x1 + e && z > o.z0 - e && z < o.z1 + e)) continue;
        const l = x - (o.x0 - e), r = o.x1 + e - x, n = z - (o.z0 - e), f = o.z1 + e - z, m = Math.min(l, r, n, f);
        if (m === l) x = o.x0 - e; else if (m === r) x = o.x1 + e; else if (m === n) z = o.z0 - e; else z = o.z1 + e;
        moved = true;
      }
      if (!moved) break;
    }
    if (!this.free(x, z, 0) || Math.hypot(x - x0, z - z0) > reach) return false;
    this.ex = x; this.ez = z;
    return true;
  }
  /** Rebuild for these pads (centres, radius already inflated by the caller's pad margin). */
  build(pads: [number, number][], inflate: number) {
    const f = this.floor;
    this.boxes = f.blocks.map((o) => ({ x0: o.x0 - inflate, z0: o.z0 - inflate, x1: o.x1 + inflate, z1: o.z1 + inflate }));
    this.discs = pads.map(([x, z]) => ({ x, z, r: this.pad + inflate }));
    const nx: number[] = [], nz: number[] = [];
    const add = (x: number, z: number) => { if (this.free(x, z, 0.05)) { nx.push(x); nz.push(z); } };
    const b = f.bounds;
    const z1 = this.zTop();
    for (let x = b.x0 + 0.5; x <= b.x1 - 0.5; x += 3.5) for (let z = b.z0 + 0.5; z <= z1 - 0.5; z += 3.5) add(x, z);
    for (let x = b.x0 + 0.5; x <= b.x1 - 0.5; x += 3.5) add(x, z1 - 0.3);
    for (const d of this.discs) for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2; add(d.x + Math.cos(a) * (d.r + 0.25), d.z + Math.sin(a) * (d.r + 0.25)); }
    for (const o of this.boxes) for (const [x, z] of [[o.x0, o.z0], [o.x1, o.z0], [o.x0, o.z1], [o.x1, o.z1]]) add(x + (x === o.x0 ? -0.3 : 0.3), z + (z === o.z0 ? -0.3 : 0.3));
    this.nx = nx; this.nz = nz;
    this.adj = nx.map(() => []);
    for (let i = 0; i < nx.length; i++) for (let j = i + 1; j < nx.length; j++) {
      const dx = nx[j] - nx[i], dz = nz[j] - nz[i];
      if (dx * dx + dz * dz < 81 && this.clear(nx[i], nz[i], nx[j], nz[j])) { this.adj[i].push(j); this.adj[j].push(i); }
    }
    // connected components: spots and rescues use only the largest
    this.comp = nx.map(() => -1);
    const sizes: number[] = [];
    for (let i = 0; i < nx.length; i++) {
      if (this.comp[i] >= 0) continue;
      const c = sizes.length, stack = [i];
      this.comp[i] = c; sizes.push(0);
      while (stack.length) { const u = stack.pop()!; sizes[c]++; for (const v of this.adj[u]) if (this.comp[v] < 0) { this.comp[v] = c; stack.push(v); } }
    }
    this.main = sizes.length ? sizes.indexOf(Math.max(...sizes)) : -1;
    const n = nx.length + 2;
    if (this.px.length < n) {
      this.px = new Float64Array(n); this.pz = new Float64Array(n); this.dist = new Float64Array(n);
      this.prev = new Int32Array(n); this.chain = new Int32Array(n);
      this.done = new Uint8Array(n); this.fromS = new Uint8Array(n); this.toT = new Uint8Array(n);
    }
  }
  /**
   * A path a→b as flat [x, z, x, z...] (excluding a), or null if b can't be reached. If a is closer to an obstacle
   * than the graph's clearance (pushed there), the path starts with an escape step out of it (`escaped` is set).
   * The array is scratch, overwritten by the next call: copy it.
   */
  path(ax: number, az: number, bx: number, bz: number): number[] | null {
    const out = this.out;
    out.length = 0;
    this.escaped = false;
    if (!this.free(bx, bz, -0.05)) return null;
    if (!this.free(ax, az, -0.05)) {
      if (!this.escape(ax, az)) return null;
      ax = this.ex; az = this.ez;
      out.push(ax, az);
      this.escaped = true;
    }
    if (this.segClear(ax, az, bx, bz)) { out.push(bx, bz); return out; }
    const n = this.nx.length, S = n, T = n + 1;
    const { px, pz, dist, prev, done, fromS, toT, chain } = this;
    for (let i = 0; i < n; i++) { px[i] = this.nx[i]; pz[i] = this.nz[i]; }
    px[S] = ax; pz[S] = az; px[T] = bx; pz[T] = bz;
    let anyS = false, anyT = false;
    for (let i = 0; i < n; i++) {
      fromS[i] = this.segClear(ax, az, px[i], pz[i]) ? 1 : 0;
      toT[i] = this.segClear(bx, bz, px[i], pz[i]) ? 1 : 0;
      anyS ||= !!fromS[i]; anyT ||= !!toT[i];
    }
    if (!anyS || !anyT) return null;
    dist.fill(Infinity, 0, n + 2); prev.fill(-1, 0, n + 2); done.fill(0, 0, n + 2);
    const len = (i: number, j: number) => Math.hypot(px[i] - px[j], pz[i] - pz[j]);
    const relax = (u: number, v: number, d0: number) => { const d = d0 + len(u, v); if (d < dist[v]) { dist[v] = d; prev[v] = u; } };
    dist[S] = 0;
    for (;;) {
      let u = -1, best = Infinity;
      for (let i = 0; i < n + 2; i++) if (!done[i] && dist[i] < best) { best = dist[i]; u = i; }
      if (u < 0 || u === T) break;
      done[u] = 1;
      if (u === S) { for (let v = 0; v < n; v++) if (fromS[v]) relax(S, v, best); }
      else {
        for (const v of this.adj[u]) relax(u, v, best);
        if (toT[u]) relax(u, T, best);
      }
    }
    if (prev[T] < 0) return null;
    let m = 0;
    for (let k = T; k !== S; k = prev[k]) chain[m++] = k;
    // string-pull (the chain is reversed: chain[m - 1] is the first point after a): from each point, jump to the farthest one still in sight
    let cx = ax, cz = az, i = m - 1;
    while (i >= 0) {
      let j = 0;
      while (j < i && !this.segClear(cx, cz, px[chain[j]], pz[chain[j]])) j++;
      cx = px[chain[j]]; cz = pz[chain[j]];
      out.push(cx, cz);
      i = j - 1;
    }
    return out;
  }
  /** Can (x, z) be walked to from the floor proper (it sees a node of the largest component)? */
  reachable(x: number, z: number) {
    if (!this.free(x, z, -0.05)) return false;
    for (let i = 0; i < this.nx.length; i++) if (this.comp[i] === this.main && this.segClear(x, z, this.nx[i], this.nz[i])) return true;
    return false;
  }
  /** The nearest node of the floor proper to (x, z) (to rescue an agent a new pad was put on, or who is stranded). */
  nearest(x: number, z: number, avoid: { x: number; z: number }[] = []): [number, number] {
    let best = -1, bd = Infinity;
    for (let i = 0; i < this.nx.length; i++) {
      if (this.comp[i] !== this.main) continue;
      const d = (this.nx[i] - x) ** 2 + (this.nz[i] - z) ** 2;
      if (d < bd && avoid.every((o) => Math.hypot(o.x - this.nx[i], o.z - this.nz[i]) > 1.6)) { bd = d; best = i; }
    }
    return best < 0 ? [x, z] : [this.nx[best], this.nz[best]];
  }
}

// ---------------------------------------------------------------- hangar agents

type Kind = 'crew' | DroidId;
interface Spot { x: number; z: number; face: number; kind: 'pad' | 'crate' | 'wander'; taken: Agent | null }
interface Agent {
  kind: Kind;
  obj: THREE.Object3D;
  crew: CrewMember | null;
  droid: Droid | null;
  /** Height scale (crew): the walk clip's natural speed scales with it. */
  scale: number;
  x: number; z: number;
  /** Heading: direction (cos, sin) in the x–z plane. */
  yaw: number;
  speed: number;
  vmax: number;
  radius: number;
  turnRate: number;
  path: number[]; pi: number;
  /** Index into `path` of an escape step (walked to within a few cm, not cut short), or -1. */
  exact: number;
  state: 'walk' | 'dwell';
  timer: number;
  /** Total time stuck (behind someone, or against an obstacle) on the current leg. */
  blocked: number;
  /** No new route before this time (DeckLife.time); and how many in a row could not be found. */
  replanAt: number;
  fails: number;
  /** Progress watch: where they were (px, pz) at time pt; legs given up without getting anywhere since arriving. */
  px: number; pz: number; pt: number;
  stalls: number;
  spot: Spot | null;
  /** Heading to turn to while dwelling (null: stay as is). */
  face: number | null;
  /** Talking with (both dwell facing each other). */
  partner: Agent | null;
  dwellClip: CrewClip;
  /** Mule: hauling a crate. */
  cargo: THREE.Object3D | null;
  loaded: boolean;
  id: number;
}

type RoomId = 'crew' | 'med' | 'cmd';
interface Person { m: CrewMember; room: RoomId; talkWith?: CrewMember; swap?: number; /** time not yet given to the mixer (half-rate updates) */ pend: number }

/** Clearance the walk graph keeps from obstacles: the widest agent's radius (the hauler) and a little. */
const PAD_MARGIN = 0.85;
/** Seconds between attempts at a new route for someone walking into something. */
const REPLAN_EVERY = 0.75;
/** Failed routes in a row before choosing somewhere else to go. */
const REPLAN_TRIES = 3;
/** A walker who hasn't got 20 cm further in this many seconds gives up the leg, waits a moment and goes elsewhere. */
const STALL_AFTER = 2;
/** Legs given up in a row (without arriving anywhere) before they are set down on the nearest clear node. */
const STALLS_MAX = 3;
/** Room occupants farther than this from the camera (metres: the home view) animate every other frame. */
const FAR = 32;

export class DeckLife {
  private readonly o: LifeOptions;
  private readonly nav: Nav;
  private pads: [number, number][] = [];
  private padKey = '';
  private spots: Spot[] = [];
  private agents: Agent[] = [];
  private readonly people: Person[] = [];
  private readonly roomDroids: Droid[] = [];
  /** The med bay's droid: built once, kept across fillRooms. */
  private mender: Droid | null = null;
  private crew: DeckCrew | null = null;
  private crewKey = '';
  private loaded = false;
  private talkT = 0;
  /** Seconds since the start (for replan cooldowns). */
  private time = 0;
  private frameNo = 0;
  // visibility (per frame, from the camera)
  private readonly frustum = new THREE.Frustum();
  private readonly projView = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere();
  private rooms: Record<RoomId, THREE.Sphere> | null = null;
  private readonly roomSeen: Record<RoomId, boolean> = { crew: true, med: true, cmd: true };
  private readonly roomFar: Record<RoomId, boolean> = { crew: false, med: false, cmd: false };

  constructor(o: LifeOptions, padRadius: number) {
    this.o = o;
    this.nav = new Nav(o.floor, padRadius);
    this.nav.build([], PAD_MARGIN);
    void Promise.all([loadCrew(), loadDroids().catch((e) => { console.warn('droids failed to load', e); return null; })])
      .then(() => {
        this.populateHangar();
        this.fillRooms();
        this.loaded = true;
      })
      .catch((e) => {
        console.warn('crew failed to load', e);
        this.teardown();
        o.onFail?.(e);
      });
  }

  /** Take everyone off the ship (after a failure: the caller's stand-ins show instead). */
  private teardown() {
    this.loaded = false;
    for (const p of this.people) { p.m.removeFromParent(); p.m.dispose(); }
    this.people.length = 0;
    for (const d of this.roomDroids) d.removeFromParent();
    this.roomDroids.length = 0;
    this.mender = null;
    for (const a of this.agents) { a.obj.removeFromParent(); a.crew?.dispose(); }
    this.agents = [];
    for (const s of this.spots) s.taken = null;
  }

  /**
   * The pads moved (ships changed, or the screen changed shape): reroute everyone around them. `zMax` keeps agents
   * behind the front edge of the floor the camera sees.
   */
  setPads(spots: [number, number][], zMax = Infinity) {
    const key = JSON.stringify([spots, zMax]);
    if (key === this.padKey) return;
    this.padKey = key;
    this.pads = spots.map(([x, z]) => [x, z]);
    this.nav.zMax = zMax;
    this.nav.build(this.pads, PAD_MARGIN);
    this.makeSpots();
    // Whoever can carry on does (a spot still clear is kept; a walk still possible is rerouted); the rest choose again.
    const again: Agent[] = [];
    for (const a of this.agents) {
      const old = a.spot;
      a.spot = null;
      a.replanAt = 0; a.fails = 0;
      // standing in something now (a pad put down on them, or off the floor): step out at once, or if that is too far,
      // set down on the nearest node. Merely inside the graph's clearance is fine: the next route starts with an escape step.
      if (!this.nav.free(a.x, a.z, a.radius + 0.05 - PAD_MARGIN)) {
        if (this.nav.escape(a.x, a.z)) { a.x = this.nav.ex; a.z = this.nav.ez; this.place(a); } else this.unstick(a);
        again.push(a);
        continue;
      }
      if (old && this.nav.free(old.x, old.z, 0.02) && this.nav.reachable(old.x, old.z)) { old.taken = a; a.spot = old; this.spots.push(old); }
      if (a.state === 'walk') {
        const n = a.path.length;
        if (n && this.setPath(a, a.path[n - 2], a.path[n - 1])) this.setOff(a); else again.push(a);
      }
    }
    for (const a of again) { this.release(a); this.choose(a); }
  }

  /** Who is aboard: fills the crew quarters and the med bay (rebuilt only when it changes). */
  setCrew(c: DeckCrew) {
    const key = JSON.stringify(c);
    if (key === this.crewKey) return;
    this.crewKey = key;
    this.crew = c;
    if (this.loaded) this.fillRooms();
  }

  /** Advance everyone by `dt` seconds; with the camera, only what it can see animates (see the header). */
  update(dt: number, camera?: THREE.Camera) {
    if (!this.loaded || this.o.still) return; // reduced motion: posed once when placed, nothing moves
    this.time += dt;
    this.talkT += dt;
    this.frameNo++;
    const cam = camera ? this.see(camera) : null;
    for (let i = 0; i < this.people.length; i++) {
      const p = this.people[i];
      // pairs take turns talking
      if (p.talkWith && p.swap !== undefined && this.talkT > p.swap) {
        p.swap = this.talkT + rnd(4, 8);
        const speaking = p.m.clip === 'talk';
        p.m.play(speaking ? 'idle' : 'talk', 0.5);
        p.talkWith.play(speaking ? 'talk' : 'idle', 0.5);
      }
      if (!this.roomSeen[p.room]) continue; // out of view: the pose waits
      p.pend += dt;
      // seen from afar: every other frame (alternating between people, so the work is spread)
      if (this.roomFar[p.room] && (i + this.frameNo) % 2) continue;
      p.m.update(p.pend);
      p.pend = 0;
    }
    if (this.roomSeen.med) for (const d of this.roomDroids) d.update(dt, 0);
    for (const a of this.agents) this.step(a, dt);
    this.separate();
    for (const a of this.agents) {
      this.place(a);
      if (cam) {
        // a little beyond the body, so a shadow on screen from someone just off it still moves
        this.sphere.center.set(a.x, 1, a.z);
        this.sphere.radius = 2.5;
        if (!this.frustum.intersectsSphere(this.sphere)) continue;
      }
      if (a.crew) a.crew.update(dt);
      else a.droid?.update(dt, a.speed);
    }
  }

  /** Work out which rooms the camera sees, and from how far. */
  private see(camera: THREE.Camera) {
    this.projView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.projView);
    if (!this.rooms) {
      const box = new THREE.Box3();
      const of = (g: THREE.Group) => { g.updateWorldMatrix(true, true); return box.setFromObject(g).getBoundingSphere(new THREE.Sphere()); };
      this.rooms = { crew: of(this.o.rooms.crew.group), med: of(this.o.rooms.med.group), cmd: of(this.o.rooms.cmd.group) };
    }
    const at = camera.getWorldPosition(this.sphere.center);
    for (const r of ['crew', 'med', 'cmd'] as const) {
      const s = this.rooms[r];
      this.roomSeen[r] = this.frustum.intersectsSphere(s);
      this.roomFar[r] = s.center.distanceTo(at) > FAR;
    }
    return camera;
  }

  // ---------------------------------------------------------------- the rooms

  private fillRooms() {
    for (const p of this.people) { p.m.removeFromParent(); p.m.dispose(); }
    this.people.length = 0;
    const hh = this.o.handheld, still = this.o.still;
    const { crew: cq, med, cmd } = this.o.rooms;
    const put = (room: RoomId, id: CrewId, group: THREE.Group, s: Slot, clip: CrewClip, seed: number, tint?: number, lo?: number, hi?: number) => {
      const m = spawnCrew(id, { clip, tint });
      if (!m) return null;
      sizeUp(m, seed, lo, hi);
      m.position.set(s.x, s.y, s.z);
      m.rotation.y = s.face;
      shadows(m, false); // the rooms have no shadow-casting lights
      if (clip !== 'lie' && s.y === 0) blob(m, 0.85);
      group.add(m);
      m.update(0); // posed now (under reduced motion, for good)
      const p: Person = { m, room, pend: 0 };
      this.people.push(p);
      return p;
    };
    const pair = (a: Person | null, b: Person | null) => {
      if (!a || !b) return;
      a.m.play('talk', 0); b.m.play('idle', 0);
      a.m.update(0); b.m.update(0);
      if (!still) { a.talkWith = b.m; a.swap = this.talkT + rnd(2, 5); }
    };
    const pilotBody = (p: DeckPerson): CrewId => (p.female ? 'pilot_f' : 'pilot_m');
    const c = this.crew ?? { fit: [], hurt: [] };

    // crew quarters: two at the table, a third resting on a bunk (in the flight undersuit; not on phones)
    const fit = c.fit.slice(0, hh ? 2 : 3);
    const standing = fit.slice(0, 2).map((p, i) => put('crew', pilotBody(p), cq.group, cq.stand[i], 'idle', hashStr(p.id), p.soldier ? 0x46543a : pick1(PILOT_SUITS, p.id)));
    if (standing.length === 2) pair(standing[0], standing[1]);
    if (fit[2] && cq.rest[0]) put('crew', 'patient', cq.group, cq.rest[0], 'lie', hashStr(fit[2].id), undefined, 1.62, 1.8);

    // med bay: the injured in the beds (then a bacta pod, not on phones), the medic and the medical droid at their side
    const hurt = c.hurt;
    hurt.slice(0, med.beds.length).forEach((p, i) => put('med', 'patient', med.group, med.beds[i], 'lie', hashStr(p.id), undefined, 1.62, 1.8));
    if (!hh && hurt.length > med.beds.length && med.pod[0]) put('med', 'patient', med.group, med.pod[0], 'idle', hashStr(hurt[med.beds.length].id), undefined, 1.62, 1.75);
    put('med', 'medic', med.group, med.medic, hurt.length ? 'talk' : 'idle', 0.4);
    if (!this.mender) {
      const mender = makeDroid('mender', 0x3fd0c0);
      if (mender) {
        mender.position.set(med.droid.x, med.droid.y, med.droid.z);
        mender.rotation.y = med.droid.face - Math.PI / 2; // droids face +X
        shadows(mender, false);
        blob(mender, 0.75, 0.75, 0.6);
        med.group.add(mender);
        mender.update(0, 0);
        this.roomDroids.push(mender);
        this.mender = mender;
      }
    }

    // command center: one at a console (not on phones), two over the holo table
    if (!hh) put('cmd', 'deck_b', cmd.group, cmd.crew[0], 'idle', 0.3, 0x3e5a8a);
    const a = put('cmd', 'pilot_m', cmd.group, cmd.crew[1], 'idle', 0.8, 0x34383f);
    const b = put('cmd', 'deck_a', cmd.group, cmd.crew[2], 'idle', 0.55, 0x6f757c);
    pair(a, b);
  }

  // ---------------------------------------------------------------- the hangar

  private makeSpots() {
    const keep = (s: Spot) => this.nav.free(s.x, s.z, 0.02) && this.nav.reachable(s.x, s.z);
    const spots: Spot[] = [];
    for (const [px, pz] of this.pads) {
      const r = this.nav.pad + PAD_MARGIN + 0.1;
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        spots.push({ x: px + Math.cos(a) * r, z: pz + Math.sin(a) * r, face: a + Math.PI, kind: 'pad', taken: null });
      }
    }
    for (const c of this.o.floor.crates) spots.push({ x: c.x, z: c.z, face: c.face, kind: 'crate', taken: null });
    const b = this.o.floor.bounds;
    for (let x = b.x0 + 2; x <= b.x1 - 2; x += 5) for (let z = b.z0 + 2; z <= Math.min(b.z1, this.nav.zMax) - 1; z += 5) spots.push({ x, z, face: Math.random() * Math.PI * 2, kind: 'wander', taken: null });
    // keep the old reservations' objects out: everyone re-chooses after a rebuild
    this.spots = spots.filter(keep);
  }

  private populateHangar() {
    const hh = this.o.handheld;
    const crewKinds: CrewId[] = hh ? ['deck_a', 'pilot_m', 'deck_b', 'pilot_f'] : ['deck_a', 'pilot_m', 'deck_b', 'pilot_f', 'deck_a', 'deck_b', 'pilot_m'];
    const droidKinds: DroidId[] = hh ? ['mule', 'tinker'] : ['mule', 'tinker', 'mender'];
    if (!this.spots.length) this.makeSpots();
    let n = 0;
    const base = (kind: Kind, obj: THREE.Object3D): Agent => ({
      kind, obj, crew: null, droid: null, scale: 1, x: 0, z: 0, yaw: Math.random() * Math.PI * 2, speed: 0, vmax: 1.2, radius: 0.3, turnRate: 3,
      path: [], pi: 0, exact: -1, state: 'dwell', timer: rnd(1, 9), blocked: 0, replanAt: 0, fails: 0, px: 0, pz: 0, pt: 0, stalls: 0, spot: null, face: null, partner: null,
      dwellClip: 'idle', cargo: null, loaded: false, id: n++,
    });
    crewKinds.forEach((id, i) => {
      const seed = (i * 0.618 + 0.13) % 1;
      const tint = id.startsWith('pilot') ? PILOT_SUITS[i % PILOT_SUITS.length] : DECK_SUITS[i % DECK_SUITS.length];
      const m = spawnCrew(id, { tint });
      if (!m) return;
      const a = base('crew', m);
      a.crew = m;
      a.scale = sizeUp(m, seed);
      a.vmax = rnd(1.1, 1.35) * a.scale; // a natural pace for their height
      a.turnRate = 3.2;
      shadows(m, !hh);
      blob(m, 0.85);
      this.agents.push(a);
    });
    for (const id of droidKinds) {
      const d = makeDroid(id);
      if (!d) continue;
      const a = base(id, d);
      a.droid = d;
      a.vmax = id === 'mule' ? 1.1 : id === 'tinker' ? 0.7 : 0.9;
      a.radius = id === 'mule' ? 0.75 : 0.45;
      a.turnRate = id === 'mule' ? 1.4 : 2;
      shadows(d, !hh);
      if (id === 'mule') blob(d, 2.0, 1.15); else if (id === 'tinker') blob(d, 1.1, 0.95); else blob(d, 0.8, 0.8, 0.6);
      if (id === 'mule') {
        const crate = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.5, 0.7), new THREE.MeshStandardMaterial({ color: 0x4a4f3e, roughness: 0.85, metalness: 0.2 }));
        crate.position.set(0, 0.74 + 0.25, 0);
        crate.castShadow = !hh;
        crate.visible = false;
        d.add(crate);
        a.cargo = crate;
      }
      this.agents.push(a);
    }
    // start everyone at a free point of interest, mid-task
    for (const a of this.agents) {
      const s = this.freeSpot(a, a.kind === 'mule' ? 'crate' : a.kind === 'tinker' ? 'pad' : undefined) ?? this.freeSpot(a);
      if (s) { a.x = s.x; a.z = s.z; a.face = s.face; a.yaw = s.face; this.take(a, s); }
      else [a.x, a.z] = this.nav.nearest(0, 20);
      this.place(a);
      if (a.crew) { a.crew.play('idle', 0); a.crew.update(0); } // posed now (under reduced motion, for good)
      else a.droid?.update(0, 0);
      this.o.scene.add(a.obj);
    }
  }

  private take(a: Agent, s: Spot) { this.release(a); s.taken = a; a.spot = s; }
  private release(a: Agent) { if (a.spot?.taken === a) a.spot.taken = null; a.spot = null; }
  /** A free spot (of a kind), not too close to anyone else's, preferring some distance from here. */
  private freeSpot(a: Agent, kind?: Spot['kind'], skip?: Set<Spot>): Spot | null {
    const ok = this.spots.filter((s) => !s.taken && !skip?.has(s) && (!kind || s.kind === kind) && Math.hypot(s.x - a.x, s.z - a.z) > 3
      && this.agents.every((b) => b === a || !b.spot || Math.hypot(b.spot.x - s.x, b.spot.z - s.z) > 1.6));
    // somewhere among the nearer half: shorter walks, and the floor's corners don't all get visited at once
    ok.sort((p, q) => Math.hypot(p.x - a.x, p.z - a.z) - Math.hypot(q.x - a.x, q.z - a.z));
    return ok.length ? ok[Math.floor(Math.random() * Math.max(1, Math.ceil(ok.length / 2)))] : null;
  }

  /** Route a walk from where `a` stands to (x, z) into a.path (reusing the array); false if there is none. */
  private setPath(a: Agent, x: number, z: number) {
    const p = this.nav.path(a.x, a.z, x, z);
    if (!p) return false;
    a.path.length = 0;
    for (const v of p) a.path.push(v);
    a.pi = 0;
    a.exact = this.nav.escaped ? 0 : -1;
    return true;
  }

  /** Someone too deep inside an obstacle's clearance for an escape step: set them down on the nearest free node. */
  private unstick(a: Agent) {
    [a.x, a.z] = this.nav.nearest(a.x, a.z, this.agents.filter((b) => b !== a));
    a.speed = 0;
    this.place(a);
  }

  /** Decide what to do next and set off (or stay put, under reduced motion). */
  private choose(a: Agent) {
    if (this.o.still) { this.rest(a, 1e9); return; }
    if (a.partner) { a.partner.partner = null; a.partner = null; }
    a.blocked = 0; a.fails = 0; a.replanAt = 0;
    if (!this.nav.free(a.x, a.z, -0.05) && !this.nav.escape(a.x, a.z)) this.unstick(a);
    let kind: Spot['kind'], dwellFor: (k: Spot['kind']) => number;
    const r = Math.random();
    if (a.kind === 'crew') {
      const other = r < 0.3 ? pick(this.agents.filter((b) => b !== a && b.kind === 'crew' && b.state === 'dwell' && !b.partner && b.timer > 3 && b.timer < 1e8)) as Agent | undefined : undefined;
      if (other) {
        // join someone standing about: stop facing them, a step away
        const ang = Math.atan2(a.z - other.z, a.x - other.x);
        for (const off of [0, 0.6, -0.6, 1.2, -1.2, Math.PI]) {
          const tx = other.x + Math.cos(ang + off) * 1.15, tz = other.z + Math.sin(ang + off) * 1.15;
          if (this.nav.free(tx, tz, 0) && this.agents.every((b) => b === a || b === other || Math.hypot(b.x - tx, b.z - tz) > 1)) {
            if (!this.setPath(a, tx, tz)) continue;
            this.release(a);
            a.partner = other; other.partner = a;
            this.setOff(a);
            a.face = null; a.dwellClip = 'talk'; a.timer = rnd(8, 12);
            other.timer = Math.max(other.timer, pathLength(a.x, a.z, a.path) / a.vmax + 3); // wait for them
            return;
          }
        }
      }
      kind = r < 0.6 ? 'pad' : r < 0.75 ? 'crate' : 'wander';
      dwellFor = (k) => (k === 'pad' ? rnd(8, 16) : k === 'crate' ? rnd(5, 9) : rnd(3, 6));
    } else if (a.kind === 'mule') {
      kind = a.loaded ? 'pad' : 'crate';
      dwellFor = () => rnd(3, 5);
    } else if (a.kind === 'tinker') {
      kind = r < 0.8 ? 'pad' : 'wander';
      dwellFor = (k) => (k === 'pad' ? rnd(6, 12) : rnd(1, 3));
    } else {
      kind = r < 0.3 ? 'pad' : 'wander';
      dwellFor = () => rnd(1.5, 3.5);
    }
    // somewhere they can get to: a few tries at the kind of place wanted, then anywhere; else stand a moment and think again
    const tried = new Set<Spot>();
    for (let k = 0; k < 6; k++) {
      const target = (k < 3 ? this.freeSpot(a, kind, tried) : null) ?? this.freeSpot(a, undefined, tried);
      if (!target) break;
      if (this.setPath(a, target.x, target.z)) {
        this.take(a, target);
        this.setOff(a);
        a.face = target.face; a.dwellClip = 'idle'; a.timer = dwellFor(target.kind);
        return;
      }
      tried.add(target);
    }
    // places to go but no way there (in a pocket the graph can't leave): after a few goes, set down on the floor proper
    if (tried.size && ++a.stalls >= STALLS_MAX) { a.stalls = 0; this.unstick(a); }
    this.rest(a, rnd(0.5, 1.5));
  }

  /** Start walking the path just set (and watch their progress along it). */
  private setOff(a: Agent) {
    a.state = 'walk';
    a.px = a.x; a.pz = a.z; a.pt = this.time;
  }

  /**
   * Give up a leg that isn't getting anywhere (someone standing in the way, a corner they can't get round): wait a
   * moment, then go somewhere else. After STALLS_MAX in a row without arriving anywhere, set them down on the nearest
   * clear node, so nobody is ever stranded.
   */
  private stall(a: Agent) {
    this.release(a);
    if (a.partner) { a.partner.partner = null; a.partner = null; }
    if (++a.stalls >= STALLS_MAX) { a.stalls = 0; this.unstick(a); }
    this.rest(a, rnd(0.6, 1.4));
  }

  /** Stand where they are for `t` seconds. */
  private rest(a: Agent, t: number) {
    a.state = 'dwell'; a.timer = t; a.speed = 0; a.face = null; a.dwellClip = 'idle';
    a.crew?.play('idle', 0.35);
  }

  /** Arrived: dwell (and for a pair, both face each other and talk). */
  private arrive(a: Agent) {
    a.state = 'dwell';
    a.speed = 0;
    a.stalls = 0;
    if (a.partner) {
      const o = a.partner;
      a.face = Math.atan2(o.z - a.z, o.x - a.x);
      o.face = Math.atan2(a.z - o.z, a.x - o.x);
      o.timer = a.timer + 0.5;
      o.dwellClip = 'idle';
      o.crew?.play('idle', 0.4);
      a.crew?.play('talk', 0.4);
    } else a.crew?.play(a.dwellClip, 0.35);
    if (a.kind === 'mule' && a.spot) {
      a.loaded = a.spot.kind === 'crate' ? true : a.spot.kind === 'pad' ? false : a.loaded;
      if (a.cargo) a.cargo.visible = a.loaded;
    }
  }

  private step(a: Agent, dt: number) {
    if (a.state === 'dwell') {
      a.speed = 0;
      if (a.face !== null) {
        const d = angDiff(a.yaw, a.face);
        a.yaw += THREE.MathUtils.clamp(d, -1.3 * dt, 1.3 * dt);
      }
      // partners: the listener answers halfway through
      if (a.partner && a.crew && a.partner.state === 'dwell' && Math.abs(a.timer - 4) < dt && a.crew.clip === 'talk') {
        a.crew.play('idle', 0.5); a.partner.crew?.play('talk', 0.5);
      }
      a.timer -= dt;
      if (a.timer <= 0) {
        const p = a.partner;
        this.choose(a);
        if (p && p.state === 'dwell') p.timer = Math.min(p.timer, rnd(0.5, 2));
      }
      return;
    }
    // walking: steer for the next point on the path, around other agents
    if (a.partner && a.partner.state !== 'dwell') { a.partner.partner = null; a.partner = null; a.dwellClip = 'idle'; }
    let tx = a.path[a.pi], tz = a.path[a.pi + 1];
    let dx = tx - a.x, dz = tz - a.z, dist = Math.hypot(dx, dz);
    const last = a.pi + 2 >= a.path.length;
    if (dist < (last ? 0.12 : a.pi === a.exact ? 0.25 : 0.6)) {
      if (last) { this.arrive(a); return; }
      a.pi += 2; tx = a.path[a.pi]; tz = a.path[a.pi + 1]; dx = tx - a.x; dz = tz - a.z; dist = Math.hypot(dx, dz);
    }
    let sx = dx / (dist || 1), sz = dz / (dist || 1);
    let block = 1;
    for (const b of this.agents) {
      if (b === a || (a.partner === b && last)) continue;
      const ox = b.x - a.x, oz = b.z - a.z, d = Math.hypot(ox, oz), near = a.radius + b.radius + 0.9;
      if (d > near || d < 1e-4) continue;
      const ahead = (ox * Math.cos(a.yaw) + oz * Math.sin(a.yaw)) / d; // 1: straight ahead
      if (ahead < 0.2) continue;
      // steer to the side (the same side for both, so two walkers pass each other), slow if very close
      const w = (1 - d / near) * ahead * 1.6;
      sx += (oz / d) * w; sz += (-ox / d) * w;
      const gap = d - a.radius - b.radius;
      if (gap < 0.35 && ahead > 0.7 && (b.state === 'dwell' || b.id < a.id)) block = Math.min(block, Math.max(0, gap / 0.35));
    }
    const want = Math.atan2(sz, sx), turn = angDiff(a.yaw, want);
    a.yaw += THREE.MathUtils.clamp(turn, -a.turnRate * dt, a.turnRate * dt);
    const align = Math.max(0, Math.cos(Math.min(Math.abs(turn), Math.PI / 2)));
    const brake = last || a.pi === a.exact ? THREE.MathUtils.clamp(dist / 0.8, 0.35, 1) : 1;
    const goal = a.vmax * Math.max(0.15, align * align) * brake * block;
    a.speed += THREE.MathUtils.clamp(goal - a.speed, -3 * dt, 1.5 * dt);
    if (block < 0.3) a.blocked += dt;
    // give up a jammed leg: stuck behind someone, or not getting anywhere
    if (Math.hypot(a.x - a.px, a.z - a.pz) > 0.2) { a.px = a.x; a.pz = a.z; a.pt = this.time; }
    if (a.blocked > 3 || this.time - a.pt > STALL_AFTER) { this.stall(a); return; }
    // Never step into anything: the agent's own radius (+5 cm) from the raw obstacles, closer than the graph's
    // clearance (steering round others may cut a corner a little; the next route starts with an escape step).
    const mx = Math.cos(a.yaw) * a.speed * dt, mz = Math.sin(a.yaw) * a.speed * dt, m = a.radius + 0.05 - PAD_MARGIN;
    if (this.nav.free(a.x + mx, a.z + mz, m)) { a.x += mx; a.z += mz; }
    else if (!this.nav.free(a.x, a.z, m)) { a.x += mx; a.z += mz; } // already inside: any way out
    else {
      // slide along whatever is in the way, slow down, and look for another route now and then
      if (this.nav.free(a.x + mx, a.z, m)) a.x += mx;
      else if (this.nav.free(a.x, a.z + mz, m)) a.z += mz;
      a.speed *= 0.5;
      a.blocked += dt;
      this.replan(a);
      if (a.state !== 'walk') return;
    }
    if (a.crew) {
      const walking = a.crew.clip === 'walk' ? a.speed > 0.08 : a.speed > 0.2;
      if (walking) { a.crew.play('walk', 0.25); a.crew.setWalkSpeed(a.speed / a.scale); }
      else a.crew.play('idle', 0.3);
    }
  }

  /** A new route to the same place (at most every REPLAN_EVERY seconds); after REPLAN_TRIES failures, go elsewhere. */
  private replan(a: Agent) {
    if (this.time < a.replanAt) return;
    a.replanAt = this.time + REPLAN_EVERY;
    const n = a.path.length;
    if (n && this.setPath(a, a.path[n - 2], a.path[n - 1])) { a.fails = 0; return; }
    if (++a.fails >= REPLAN_TRIES) { this.release(a); this.choose(a); }
  }

  /** Push apart anyone overlapping (never closer to an obstacle than their own radius: see step). */
  private separate() {
    const ag = this.agents;
    for (let i = 0; i < ag.length; i++) for (let j = i + 1; j < ag.length; j++) {
      const a = ag[i], b = ag[j];
      const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), min = a.radius + b.radius + 0.05;
      if (d >= min || d < 1e-5) continue;
      const push = (min - d) / 2, ux = dx / d, uz = dz / d;
      // whoever is walking gives way more than someone standing
      const ka = a.state === 'walk' ? (b.state === 'walk' ? 1 : 2) : b.state === 'walk' ? 0 : 1;
      const kb = 2 - ka;
      if (this.nav.free(a.x - ux * push * ka, a.z - uz * push * ka, a.radius + 0.05 - PAD_MARGIN)) { a.x -= ux * push * ka; a.z -= uz * push * ka; }
      if (this.nav.free(b.x + ux * push * kb, b.z + uz * push * kb, b.radius + 0.05 - PAD_MARGIN)) { b.x += ux * push * kb; b.z += uz * push * kb; }
    }
  }

  private place(a: Agent) {
    a.obj.position.set(a.x, 0, a.z);
    // crew face +Z, droids +X
    a.obj.rotation.y = a.crew ? Math.PI / 2 - a.yaw : -a.yaw;
  }

  /** For tests and screenshots: where everyone is. */
  debug() {
    return { pads: this.pads, agents: this.agents.map((a) => ({ kind: a.kind, x: +a.x.toFixed(2), z: +a.z.toFixed(2), state: a.state, clip: a.crew?.clip })) };
  }
}
