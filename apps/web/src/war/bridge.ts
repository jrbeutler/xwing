// The bridge of the Long Watch, built round the war map's hologram so that opening the map is one camera move toward
// the table. Five people stand in it, each with a job (briefing.ts): look at one and they turn and talk. It is drawn at the map's scale: the table is about 5 m across, so a metre is `M` map units.
import * as THREE from 'three';
import { CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { loadCrew, spawnCrew, type CrewId, type CrewMember } from '../crewAsset';
import type { Detail } from '../graphics';
import { loadSoldiers, Trooper } from '../ground/trooper';
import type { Voice } from './attention';
import { neatPilot, wholeMedic } from './crewTrim';
import { isWorld, Planet } from '../planet';
import { buildShip } from '../visuals';

export const METRE = 330;
const M = METRE;
/** The table's top, just under the hologram, and the deck a metre below it. */
const TOP = -60, DECK = TOP - M * 0.95;
const BACK = -M * 8, HALF = M * 8.5, CEIL = DECK + M * 4.6;
const TEAM = 0x57c7ff;
/** What the camera looks at: the whole room, someone, the fleet through the window, or the log on a console. */
export type BridgeView = 'all' | 'window' | 'log' | Voice;
/** Where each stands (metres from the table's middle), and which way: 0 is toward the camera. The Admiral has the window behind them. */
type Posts = Record<Voice, [x: number, z: number, face: number]>;
const WIDE: Posts = { engineer: [-3.95, -0.7, 0.5], ace: [-1.5, 3.25, 0.2], admiral: [0, -3.5, 0], general: [1.5, 3.25, -0.2], medic: [3.95, -0.7, -0.5] };
/** Closer together, for a narrow picture. */
const NARROW: Posts = { engineer: [-2.3, -2.4, 0.4], ace: [-1.25, 3.25, 0.15], admiral: [0, -3.5, 0], general: [1.25, 3.25, -0.15], medic: [2.3, -2.4, -0.4] };
/** A tag over someone's head. */
export interface Tag { who: Voice; html: string; label: string; cls: string }
interface Person { g: THREE.Group; man: CrewMember | Trooper; face: number; tag: CSS2DObject; el: HTMLButtonElement }

/** A console's screen: a dark ground with a trace or a scope, and columns of readouts. */
function display(kind: number) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 320;
  const g = c.getContext('2d')!;
  g.fillStyle = '#0b1a24'; g.fillRect(0, 0, 512, 320);
  g.strokeStyle = '#ffffff30'; g.lineWidth = 1.5;
  for (let x = 24; x <= 344; x += 40) { g.beginPath(); g.moveTo(x, 24); g.lineTo(x, 296); g.stroke(); }
  for (let y = 24; y <= 296; y += 34) { g.beginPath(); g.moveTo(24, y); g.lineTo(344, y); g.stroke(); }
  g.strokeStyle = '#ffffff'; g.lineWidth = 4; g.beginPath();
  if (kind) { for (const r of [40, 80, 120]) { g.moveTo(184 + r, 160); g.arc(184, 160, r, 0, Math.PI * 2); } g.moveTo(184, 160); g.lineTo(272, 78); }
  else for (let x = 24; x <= 344; x += 4) g.lineTo(x, 160 + Math.sin(x / 23) * 52 + Math.sin(x / 7.3) * 22);
  g.stroke();
  for (let i = 0; i < 13; i++) { g.fillStyle = i % 4 ? '#ffffff90' : '#ffffff'; g.fillRect(372, 28 + i * 21, 36 + ((i * 47 + kind * 31) % 80), 9); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class Bridge {
  readonly group = new THREE.Group();
  private people = new Map<Voice, Person>();
  private extras: CrewMember[] = [];
  private tags: Tag[] = [];
  private looking: BridgeView = 'all';
  private posts = WIDE;
  /** 0 for a narrow picture, 1 for a wide one. */
  private spread = 1;
  /** The warm light from behind the camera, turned up on a face. */
  private key = new THREE.DirectionalLight(0xffe2c0, 1.9);
  private keyed = 1.9;
  private lit = 1;
  /** The detailed room's ways with things, once it is in (bridgeFine.ts, crewFine.ts). */
  private fine: { smart<X>(make: () => X): X; undress(): void; dressCrew(man: CrewMember): void } | null = null;
  private furnished: Promise<void>;
  /** How far the lights have come up since the room was ready. */
  private rise = 0;
  private gone = false;
  private air: THREE.WebGLRenderTarget | null = null;
  /** Raiders are attacking: the lights turn red. */
  private red = false;
  /** Someone's tag was pressed. */
  onPerson: (who: Voice) => void = () => {};
  private outside = new THREE.Group();
  private planet = new Planet(3600, 'haven', { sun: new THREE.Vector3(0.8, 0.5, 0.25), gain: 0.72 });
  private lights: { l: THREE.Light; full: number }[] = [];
  /** Unlit strips and screens, which have to be dimmed by hand. */
  private glows: { m: THREE.MeshBasicMaterial; full: THREE.Color; /** A light, not a screen. */ lamp: boolean }[] = [];
  private wanted = false;
  private seen = '';
  private level = -1;

  constructor(private calm: boolean, readonly detail: Detail, private renderer: THREE.WebGLRenderer, private world: THREE.Scene) {
    this.sky();
    renderer.shadowMap.enabled = detail > 0; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // Until the detailed room is in, only what is outside shows; then the lights come up. Without it there is always the plain one.
    this.furnished = (detail ? Promise.all([import('./bridgeFine'), import('./crewFine')]).then(async ([f, c]) => {
      await f.load(); if (this.gone) return;
      const room = f.room(new THREE.Vector4(0, DECK, 0, M), (color, k, map) => this.glow(color, k, map));
      room.scale.setScalar(M); room.position.y = DECK; this.group.add(room);
      this.air = f.around(renderer); world.environment = this.air.texture;
      this.fine = { smart: f.smart, undress: f.undress, dressCrew: c.dressCrew }; this.brighten();
    }).catch((e) => { console.warn('the detailed bridge failed to load', e); if (!this.gone) this.plain(); }) : Promise.resolve(this.plain())).then(() => { if (detail && !calm) return; this.rise = 1; this.shine(); });
    this.dim(0);
  }
  /** The detailed room's lights: lamps overhead, the hologram from below, the world outside, and warm strips down the sides. */
  private brighten() {
    const k = this.key, c = k.shadow.camera, n = this.detail > 1 ? 2048 : 1024;
    k.color.set(0xffe6cc); k.intensity = this.keyed = 2.3; k.castShadow = true; k.shadow.mapSize.set(n, n); k.shadow.radius = 5; k.shadow.bias = -0.0008; k.shadow.normalBias = M * 0.02;
    Object.assign(c, { left: -M * 6.5, right: M * 6.5, top: M * 6.5, bottom: -M * 6.5, near: M, far: M * 22 }); c.updateProjectionMatrix();
    this.lamp(new THREE.HemisphereLight(0xbcd4ea, 0x2c323a, 0.75));
    this.lamp(new THREE.PointLight(0x6fcaff, 520, M * 9, 1), 0, 1.7, 0);
    this.lamp(new THREE.PointLight(0xe6f0ff, 620, M * 12, 1), 0, 4.1, -0.6);
    this.lamp(new THREE.DirectionalLight(0xa9ccf2, 1.1), 3, 4.5, -9);
    for (const s of [-1, 1]) this.lamp(new THREE.PointLight(0xffa75a, 420, M * 7, 1), s * 7.1, 3.3, -0.5);
    this.lamp(k, -3.6, 5.4, 8.5);
  }
  private lamp(l: THREE.Light, x = 0, y = 0, z = 0) { l.position.set(x * M, DECK + y * M, z * M); this.group.add(l); this.lights.push({ l, full: l.intensity }); }

  /** The simple room: bare boxes in flat colours. */
  private plain() {
    const dark = new THREE.MeshStandardMaterial({ color: 0x141a22, roughness: 0.55, metalness: 0.6 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x38424f, roughness: 0.5, metalness: 0.6 });
    const deck = new THREE.MeshStandardMaterial({ color: 0x10151c, roughness: 0.35, metalness: 0.5 });
    const strip = this.glow(TEAM, 0.75), warm = this.glow(0xffb36b, 0.7), screen = this.glow(0x4fb4e0, 0.8, display(0)), teal = this.glow(0x45d8c2, 0.75, display(1));
    const g = this.group;
    const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, ry = 0, into: THREE.Object3D = g) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w * M, h * M, d * M), m);
      b.position.set(x * M, DECK + y * M, z * M); b.rotation.y = ry; into.add(b); return b;
    };
    const disc = (r0: number, r1: number, h: number, m: THREE.Material, y: number) => {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(r0 * M, r1 * M, h * M, 72), m);
      c.position.y = DECK + y * M; g.add(c); return c;
    };
    const hoop = (r: number, tube: number, m: THREE.Material, y: number) => {
      const t = new THREE.Mesh(new THREE.TorusGeometry(r * M, tube * M, 8, 96), m);
      t.rotation.x = Math.PI / 2; t.position.y = DECK + y * M; g.add(t);
    };

    // The deck, a step round the table, and the table: a dark drum with a lit rim.
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(HALF * 2, M * 26), deck);
    floor.rotation.x = -Math.PI / 2; floor.position.set(0, DECK, M * 5); g.add(floor);
    disc(4.1, 4.2, 0.12, dark, 0.06); hoop(4.12, 0.018, strip, 0.13);
    disc(2.72, 2.2, 0.8, dark, 0.52);
    const rim = new THREE.Mesh(new THREE.RingGeometry(2.6 * M, 2.8 * M, 96), steel);
    rim.rotation.x = -Math.PI / 2; rim.position.y = TOP + 4; g.add(rim);
    hoop(2.8, 0.022, strip, 0.93); hoop(2.3, 0.015, strip, 0.2);

    // The window: a sill, a header, slanted posts, and side walls with screens.
    box(17, 0.9, 0.5, dark, 0, 0.45, -8); box(17, 0.05, 0.1, strip, 0, 0.93, -7.72);
    box(17, 0.7, 0.6, dark, 0, 4.4, -8); box(17, 0.04, 0.1, strip, 0, 4.03, -7.7);
    for (const x of [-5.4, -1.8, 1.8, 5.4]) box(0.16, 3.4, 0.3, steel, x, 2.5, -8).rotation.z = x * 0.02;
    for (const s of [-1, 1]) {
      box(0.4, 4.8, 24, dark, s * 8.5, 2.3, 4);
      for (const z of [-6, -2.6, 0.8, 4.2]) {
        box(0.5, 4.8, 0.35, steel, s * 8.25, 2.3, z - 1.7);
        box(0.06, 1.3, 2.1, z === -2.6 ? teal : screen, s * 8.26, 2.3, z);
        box(0.08, 0.05, 2.6, warm, s * 8.25, 3.6, z);
      }
      // Two stations by the window, their screens facing the room.
      for (const x of [3.3, 6]) {
        box(1.9, 0.95, 0.8, dark, s * x, 0.48, -6.1); box(1.9, 0.04, 0.05, strip, s * x, 0.9, -5.68);
        box(1.5, 0.6, 0.04, x > 4 ? teal : screen, s * x, 1.4, -6.4).rotation.x = -0.25;
      }
    }
    // The ceiling is open over the table, which is the way the camera goes to the map.
    const ceil = new THREE.Shape([new THREE.Vector2(-HALF, -M * 8), new THREE.Vector2(HALF, -M * 8), new THREE.Vector2(HALF, M * 9), new THREE.Vector2(-HALF, M * 9)]);
    ceil.holes.push(new THREE.Path().absarc(0, -M * 0.6, M * 5.4, 0, Math.PI * 2, true));
    const top = new THREE.Mesh(new THREE.ShapeGeometry(ceil, 48), new THREE.MeshStandardMaterial({ color: 0x0d1218, roughness: 0.8, metalness: 0.4, side: THREE.DoubleSide }));
    top.rotation.x = Math.PI / 2; top.position.y = CEIL; g.add(top);

    // Light: the hologram from below, a cool wash from the window, a little warmth behind.
    this.lamp(new THREE.HemisphereLight(0x9cc4ea, 0x1a2634, 2.2));
    this.lamp(new THREE.PointLight(0x6fcaff, 900, M * 11, 1), 0, 1.9, 0);
    this.lamp(new THREE.DirectionalLight(0x9cc8ff, 0.9), 2, 6, -9);
    this.lamp(this.key, -4, 5, 9);
  }

  private sky() {
    // Outside: stars, the planet of the system the fleet is at, and the fleet's own ships.
    const n = 900, p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) p.set([(Math.random() - 0.5) * 24000, (Math.random() - 0.35) * 11000, -9500 - Math.random() * 800], i * 3);
    const stars = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(p, 3)), new THREE.PointsMaterial({ color: 0x9fb4d8, size: 17 }));
    this.planet.group.position.set(-2900, -2300, -8600);
    this.outside.add(stars, this.planet.group);
    this.group.add(this.outside);
    this.outside.add(this.ships);
  }
  private ships = new THREE.Group();

  private glow(color: number, k: number, map?: THREE.Texture) {
    const full = new THREE.Color(color).multiplyScalar(k), m = new THREE.MeshBasicMaterial({ color: full.clone(), map: map ?? null });
    this.glows.push({ m, full, lamp: !map });
    return m;
  }

  /** Where the fleet is and what is in it: what shows through the window. Ships appear once their models have loaded. */
  scene(at: string, types: string[], ready: boolean) {
    const key = `${at}/${types.join()}/${ready}`;
    if (key === this.seen) return;
    this.seen = key;
    if (isWorld(at)) this.planet.become(at);
    this.ships.clear();
    if (!ready) return;
    const spots = [[1500, 760, -5600, 2500], [3500, 260, -7600, 2100], [-600, 1150, -8200, 1700]];
    types.slice(0, spots.length).forEach((t, i) => {
      const { model } = buildShip(`fleet-${t}`, TEAM, 'blue'), [x, y, z, len] = spots[i];
      const b = new THREE.Box3().setFromObject(model), c = b.getCenter(new THREE.Vector3()), k = len / Math.max(1e-3, b.max.x - b.min.x);
      model.scale.multiplyScalar(k); model.position.sub(c.multiplyScalar(k));
      const ship = new THREE.Group(); ship.add(model); ship.position.set(x, y, z); ship.rotation.y = 0.35;
      this.ships.add(ship);
    });
  }

  /** People come aboard the first time the bridge is shown. */
  private board() {
    if (this.wanted) return;
    this.wanted = true;
    void Promise.all([this.furnished, Promise.allSettled([loadCrew(), loadSoldiers()])]).then(() => {
      if (this.gone) return;
      const fine = this.fine, armed = () => Trooper.make('assault', 'p1');
      const bodies: Record<Voice, CrewMember | Trooper | null> = {
        admiral: spawnCrew('pilot_m', { tint: 0x26364f }), ace: spawnCrew('pilot_f', { tint: 0xb5552a }), general: fine ? fine.smart(armed) : armed(),
        engineer: spawnCrew('deck_a', { tint: 0x8a6a2c }), medic: spawnCrew('medic', { tint: 0x8d959d }),
      };
      for (const who of Object.keys(WIDE) as Voice[]) {
        const man = bodies[who], [x, z, face] = this.posts[who];
        if (!man) continue;
        if (who === 'medic') wholeMedic(man as CrewMember, 0x8d959d); else if (who === 'admiral' || who === 'ace') neatPilot(man as CrewMember);
        if (fine) { if (who !== 'general') fine.dressCrew(man as CrewMember); man.traverse((o) => { o.castShadow = o.receiveShadow = true; }); }
        const g = new THREE.Group(), el = document.createElement('button'), tag = new CSS2DObject(el);
        el.onclick = () => this.onPerson(who);
        g.scale.setScalar(M); g.position.set(x * M, DECK + 0.12 * M, z * M); g.rotation.y = face;
        tag.position.set(0, 1.95, 0); tag.center.set(0.5, 1);
        g.add(man, tag); this.group.add(g);
        this.people.set(who, { g, man, face, tag, el });
      }
      // Two more at the stations by the window, with their backs to the room.
      for (const [id, x] of [['deck_b', 3.4], ['deck_b', -6]] as [CrewId, number][]) {
        const c = spawnCrew(id, { tint: 0x3b4656 });
        if (!c) continue;
        if (fine) { fine.dressCrew(c); c.traverse((o) => { o.castShadow = o.receiveShadow = true; }); }
        c.scale.setScalar(M); c.position.set(x * M, DECK, -5.1 * M); c.rotation.y = Math.PI;
        this.extras.push(c); this.group.add(c);
      }
      for (const c of [...this.extras, ...[...this.people.values()].map((p) => p.man)]) c.update(Math.random() * 2);
      // Past the blend into their first pose: with reduced motion nothing moves them on.
      for (const { man } of this.people.values()) for (let i = 0; i < 30; i++) man.update(0.05);
      this.tag(this.tags);
    }, (e) => console.warn('the bridge crew failed to load', e));
  }

  /** What floats over each head. */
  tag(tags: Tag[]) {
    this.tags = tags;
    for (const [who, p] of this.people) p.tag.visible = tags.some((t) => t.who === who);
    for (const t of tags) { const p = this.people.get(t.who); if (!p) continue; p.el.className = `br-tag ${t.cls}`; p.el.innerHTML = t.html; p.el.setAttribute('aria-label', t.label); }
  }
  /** Stand closer together or further apart, for a picture this wide for its height. */
  gather(aspect: number) {
    const k = THREE.MathUtils.clamp((aspect - 0.55) / 1.05, 0, 1);
    if (Math.abs(k - this.spread) < 0.02) return;
    this.spread = k;
    const posts = this.posts = Object.fromEntries((Object.keys(WIDE) as Voice[]).map((who) => [who, NARROW[who].map((n, i) => THREE.MathUtils.lerp(n, WIDE[who][i], k))])) as Posts;
    for (const [who, p] of this.people) { const [x, z, face] = posts[who]; p.g.position.set(x * M, p.g.position.y, z * M); p.face = face; }
  }
  alert(on: boolean) { this.red = on; }

  /** Look at something: whoever it is turns and talks. */
  look(v: BridgeView) {
    if (v === this.looking) return;
    this.looking = v;
    for (const [who, { man }] of this.people) {
      if (man instanceof Trooper) { if (who === v && !this.calm) man.act('signal'); } else man.play(who === v ? 'talk' : 'idle', 0.4);
    }
  }
  /** What is under a point of the picture (-1 to 1 each way): a person, by how near their middle is, or the window. */
  under(x: number, y: number, camera: THREE.PerspectiveCamera): Voice | 'window' | null {
    const v = new THREE.Vector3(), from = new THREE.Vector3(), ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(x, y), camera);
    let best: { who: Voice; d: number } | null = null;
    for (const [who, { g }] of this.people) {
      // How far the line of sight passes from the line up the middle of them, in metres.
      const d = Math.sqrt(ray.ray.distanceSqToSegment(v.copy(g.position).setY(g.position.y + 0.3 * M), from.copy(g.position).setY(g.position.y + 1.6 * M))) / M;
      if (d < 0.42 && (!best || g.position.distanceTo(camera.position) < this.people.get(best.who)!.g.position.distanceTo(camera.position))) best = { who, d };
    }
    if (best) return best.who;
    const k = (-8 * M - ray.ray.origin.z) / ray.ray.direction.z, high = ray.ray.origin.y + ray.ray.direction.y * k;
    return k > 0 && high > DECK + M && high < DECK + 4 * M ? 'window' : null;
  }

  /** Where to stand to see it, for a picture whose free part is `wide` by `high` (tangents of half its angles). */
  stand(v: BridgeView, wide: number, high: number): { pos: THREE.Vector3; at: THREE.Vector3 } {
    const m = (x: number, y: number, z: number) => new THREE.Vector3(x * M, DECK + y * M, z * M);
    // All of it: far enough back for the two nearest and their names, and high enough for the heads behind to clear them.
    if (v === 'all') { const near = this.posts.general, d = near[1] + Math.max(4.9, (near[0] + 0.6) / wide); return { pos: m(0, 3.3 - this.spread * 0.3, d), at: m(0, 1.15 + this.spread * 0.1, -1.5) }; }
    if (v === 'window') return { pos: m(0, 1.9, -6.7), at: m(3.5, 2.9, -15) };
    if (v === 'log') return { pos: m(-3.5, 1.75, -3.4 + Math.max(0, 0.45 / wide - 1)), at: m(-3.3, 1.35, -6.4) };
    // Head to hips, from a little to one side.
    const [x, z, face] = this.posts[v], d = THREE.MathUtils.clamp(Math.max(0.52 / high, 0.5 / wide), 1.3, 2.9), a = face + (x < 0 ? 0.25 : x > 0 ? -0.25 : 0.12);
    return { pos: m(x + Math.sin(a) * d, 1.72, z + Math.cos(a) * d), at: m(x, 1.42, z) };
  }

  /** The house lights: 1 on the bridge, 0 once the camera is at the map (nothing is drawn then). */
  dim(k: number) {
    if (k === this.level) return;
    this.level = k;
    this.group.visible = k > 0.01;
    if (k > 0.01) this.board();
    this.outside.visible = k > 0.35;
    this.shine();
  }
  private shine() {
    const k = this.level * this.rise;
    for (const { l, full } of this.lights) l.intensity = full * k;
    if (this.air) this.world.environmentIntensity = 0.85 * k;
    this.glowing(0);
  }
  /** Soft shade in corners is only worth having in the detailed room, with its lights on. */
  get shaded() { return this.fine && this.detail > 1 ? this.level * this.rise : 0; }
  get lively() { return this.fine ? this.level : 0; }
  /** Let the graphics card forget it all while nobody is here. It comes back by itself when it is next drawn. */
  rest() {
    this.fine?.undress();
    this.group.traverse((o) => {
      const m = o as THREE.SkinnedMesh; if (!m.isMesh && !(o as THREE.Points).isPoints) return;
      m.geometry.dispose(); m.skeleton?.dispose();
      for (const k of [m.material].flat()) { for (const v of Object.values(k)) if ((v as THREE.Texture | null)?.isTexture) (v as THREE.Texture).dispose(); k.dispose(); }
    });
  }
  /** Gone for good: another takes its place. */
  dispose() {
    this.gone = true; this.rest(); this.key.shadow.dispose();
    for (const { tag } of this.people.values()) tag.element.remove();
    for (const c of [...this.extras, ...[...this.people.values()].map((p) => p.man)]) c.dispose();
    if (this.air) { this.world.environment = null; this.air.dispose(); }
    this.group.removeFromParent();
  }
  private static RED = new THREE.Color(1.1, 0.12, 0.1);
  /** The strips and screens. In an alert the strips pulse red. */
  private glowing(t: number) {
    const beat = this.calm ? 0.8 : 0.55 + 0.45 * Math.sin(t * 3.2);
    for (const { m, full, lamp } of this.glows) { if (this.red && lamp) m.color.copy(Bridge.RED).multiplyScalar(this.level * this.rise * beat); else m.color.copy(full).multiplyScalar(this.level * this.rise); }
  }

  update(dt: number, t: number, camera: THREE.Vector3) {
    if (!this.group.visible) return;
    if (this.fine && this.rise < 1 && this.people.size) { this.rise = Math.min(1, this.rise + dt / 0.9); this.shine(); }
    this.glowing(t);
    this.lit += ((this.looking === 'medic' ? 1.15 : this.people.has(this.looking as Voice) ? 2.1 : 1) - this.lit) * (this.calm ? 1 : 1 - Math.exp(-dt * 4));
    this.key.intensity = this.keyed * this.level * this.rise * this.lit;
    for (const [who, p] of this.people) {
      // Whoever is looked at faces the camera.
      const to = who === this.looking ? Math.atan2(camera.x - p.g.position.x, camera.z - p.g.position.z) : p.face;
      p.g.rotation.y += THREE.MathUtils.clamp(to - p.g.rotation.y, -1, 1) * (this.calm ? 1 : 1 - Math.exp(-dt * 4));
      if (!this.calm) p.man.update(dt);
    }
    if (this.calm) return;
    this.planet.update(dt);
    for (const c of this.extras) c.update(dt);
    this.ships.children.forEach((s, i) => { s.position.y += Math.sin(t * 0.4 + i * 2) * 0.12; });
  }
}
