// The 3D view of a ground mission: soldiers on their tiles, what the team can see, and every move, shot and blast.
import { spread, type Plate } from './spread';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { CSS2DObject, CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { CLASSES, same, STRIKE, WOMEN, type GroundMap, type Tile, type Unit } from '@xw/ground';
import { ShotFx } from '../shotFx';
import { TableControls } from '../tableControls';
import { onResize } from '../layout';
import { T, buildField, buildSetting, dressFor, floorAt, isRaised, place, releaseDetail, rise, spot, tileAt } from './battlefield';
import type { Detail } from '../graphics';
import { ContactShade, grade } from './film';
import { RISE, RUNGS } from './battlefieldKit';
import { Trooper, type Climb, type Pose } from './trooper';
import { dressSoldiers, gunParts, releaseSoldiers, soldiers } from './soldierAsset';
import { buildShip, glowTexture, hot } from '../visuals';

/** The corners of a tile's two triangles, in tiles from its middle. */
const QUAD = [[-0.5, 0.5], [-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, -0.5], [0.5, 0.5]];
const ZERO = new THREE.Vector3();
/** The sides of a tile in the order `cover` lists them: east, west, north (away from the player's edge), south. */
const SIDES = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 0, 1)];
/** The one to the right of someone facing each. */
const RIGHT = [3, 2, 0, 1];
/** Seconds a run takes to get up to speed, and to stop. */
const START = 0.22, STOP = 0.26;
/** The reactor charge's light, on and off. */
const LIVE = hot(0xff3b2a, 3), OFF = new THREE.Color(0x3a0806);
/** Who is a woman: the named soldiers, and some of the enemy. */
const woman = (u: Unit) => u.side === 'p1' ? WOMEN.includes(u.name.split(' ')[0]) : [...u.id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % 5 < 2;
const TEAM: Record<string, number> = { p1: 0x57c7ff, p2: 0xff9f43 };
/** `at`: the middle of their tile. `face`: the way to turn. The body eases after both: `yaw`, and `off` from the middle, toward
 *  what they hide behind or out past its corner to fire. */
interface View {
  u: Unit; at: THREE.Vector3; face: number; man: Trooper; tag: CSS2DObject; moving: boolean; shown: boolean;
  yaw: number; spin: number; off: THREE.Vector3; pace: THREE.Vector3; want: THREE.Vector3; cover: number[]; hides: number; aimAt: THREE.Vector3 | null; aimFor: number;
  /** Counts what they do; while `busy` they keep the place and stance it needs. */
  deed: number; busy: boolean;
  /** Whom they keep under fire. */
  pins: string | null;
  /** Someone on the way up to their shoulder: 0 where they lay, 1 there. */
  load: { id: string; k: number; from: THREE.Vector3; yaw: number } | null;
  /** How far up their name plate is moved, off another (px). */
  up: number;
}
/** `cover`: what stands on each side of the soldier (east, west, north, south; 1 low, 2 high), so they can hide against it. */
type Look = { pose: Pose; cover: number[]; html: string; cls: string; shown: boolean };

/** The colour of a move that takes 1, 2, 3 or (run and gun) 4 actions; `ground.css` has the same ones. */
const STEPS = [0x57c7ff, 0xffd166, 0xc98bff, 0xf4f7ff];
export class GroundScene {
  private renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  private labels = new CSS2DRenderer();
  private composer: EffectComposer;
  private shade: ContactShade | null = null;
  /** What lies over ground that nobody sees. */
  private dark = 'rgba(5,7,14,.62)';
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(42, 1, 0.3, 1500);
  controls: TableControls;
  private clock = new THREE.Clock();
  private views = new Map<string, View>();
  private pieces: Map<string, THREE.Group>;
  /** Where each piece stands, to lean on it. */
  private boxes = new Map<string, THREE.Box3>();
  private field: THREE.Group;
  private fx = new THREE.Group();
  private reach = new THREE.Group();
  private plan = new THREE.Group();
  /** Where air strikes are due. */
  private marks = new THREE.Group();
  private ring: THREE.Mesh;
  private evac: THREE.Mesh;
  private evacTag: CSS2DObject;
  private goalTag: CSS2DObject;
  private fog: { c: CanvasRenderingContext2D; t: THREE.CanvasTexture };
  private shots: ShotFx;
  private lights: THREE.PointLight[] = [];
  private lightAt = 0;
  private running = true;
  private unwatch: () => void;
  private blink: ((dt: number) => void) | null = null;
  private ray = new THREE.Raycaster();
  private glides = 0;
  private home: { target: THREE.Vector3; cam: THREE.Vector3 } | null = null;
  /** What the page's own bars cover at the top and bottom of the view (px). */
  bars = { top: 0, bottom: 0 };
  /** How far the picture is moved up to clear them (px). */
  private rise = 0;
  speed = 1;
  onTile: ((t: Tile, touch: boolean) => void) | null = null;
  onUnit: ((id: string) => void) | null = null;
  onHover: ((t: Tile | null) => void) | null = null;
  /** Units a tap can choose now; a tap by any other means the tile there. */
  choices = new Set<string>();

  constructor(private host: HTMLElement, private map: GroundMap, private goal = 'Reactor', detail: Detail = 0) {
    const { renderer, scene, camera } = this;
    dressFor(map, detail);
    const { sky, fog, sun, fill, env, film } = buildSetting(map, detail);
    renderer.setPixelRatio(Math.min(devicePixelRatio, film && detail < 2 ? 1.5 : 2));
    renderer.toneMapping = film ? THREE.ACESFilmicToneMapping : THREE.NeutralToneMapping;
    renderer.toneMappingExposure = film ?? 1;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.append(renderer.domElement);
    this.composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
    this.composer.addPass(new RenderPass(scene, camera));
    // Blue shade turns purple over sunlit sand.
    if (film) this.dark = 'rgba(0,0,0,.52)';
    if (film && detail > 1) { this.shade = new ContactShade(scene, camera, () => 1 / renderer.getPixelRatio()); this.composer.addPass(this.shade); }
    this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), film ? 0.3 : 0.45, 0.4, 1));
    this.composer.addPass(new OutputPass());
    if (film) this.composer.addPass(grade());
    const pm = new THREE.PMREMGenerator(renderer);
    scene.environment = pm.fromScene(env ?? new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = env ? 1.6 : 0.3;
    pm.dispose();
    Object.assign(this.labels.domElement.style, { position: 'absolute', inset: '0', pointerEvents: 'none' });
    host.append(this.labels.domElement);
    scene.fog = fog;
    sun.castShadow = true;
    sun.shadow.mapSize.setScalar(detail > 1 ? 4096 : 2048);
    Object.assign(sun.shadow.camera, { left: -32, right: 32, top: 32, bottom: -32, near: 1, far: 110 });
    sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03;
    const { field, pieces } = buildField(map, detail);
    this.field = field;
    this.pieces = pieces;
    for (const [id, o] of pieces) this.boxes.set(id, new THREE.Box3().setFromObject(o));
    scene.add(sun, fill, sky, field, this.reach, this.plan, this.marks, this.fx);
    for (let i = 0; i < 3; i++) { const l = new THREE.PointLight(0xffffff, 0, 14, 1.6); this.lights.push(l); scene.add(l); }
    this.shots = new ShotFx(this.fx, (ms, f) => this.tween(ms, f), (at, color, peak, ms) => {
      const l = this.lights[this.lightAt++ % 3];
      l.position.copy(at).y += 0.4; l.color.setHex(color);
      void this.tween(ms, (t) => { l.intensity = peak * 0.05 * (1 - t); }).then(() => { l.intensity = 0; });
    }, 0.045);
    // What nobody on the team can see is dimmed.
    const c = document.createElement('canvas'); c.width = map.w; c.height = map.h;
    const t = new THREE.CanvasTexture(c);
    this.fog = { c: c.getContext('2d')!, t };
    const all = Array.from({ length: map.w * map.h }, (_, i) => ({ x: i % map.w, y: Math.floor(i / map.w) })), sheet = this.sheet(all, 0.05);
    sheet.setAttribute('uv', new THREE.Float32BufferAttribute(all.flatMap(({ x, y }) => QUAD.flatMap(([i, j]) => [(x + 0.5 + i) / map.w, (y + 0.5 + j) / map.h])), 2));
    const dim = new THREE.Mesh(sheet, new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false }));
    dim.renderOrder = 1;
    this.ring = this.flat(new THREE.RingGeometry(0.58, 0.7, 40), 0x7cf0c5, 1); this.ring.visible = false;
    const [e0, e1] = [map.evac[0], map.evac.at(-1)!];
    this.evac = this.flat(new THREE.PlaneGeometry((e1.x - e0.x + 1) * T, (e1.y - e0.y + 1) * T), 0x4fd0ff, 0.14);
    this.evac.position.copy(place(map, { x: (e0.x + e1.x) / 2, y: (e0.y + e1.y) / 2 }, 0.07));
    const mark = (cls: string, text: string, at: THREE.Vector3) => { const el = document.createElement('div'); el.className = `xgoal ${cls}`; el.textContent = text; const o = new CSS2DObject(el); o.position.copy(at); scene.add(o); return o; };
    this.evacTag = mark('evac', 'Way out', this.evac.position.clone().setY(1.5));
    this.goalTag = mark('', this.goal, place(map, map.reactor, 3.6));
    scene.add(dim, this.ring, this.evac);

    this.controls = new TableControls(camera, renderer.domElement, host);
    Object.assign(this.controls, { minDistance: 7, maxDistance: 75, maxPolarAngle: 1.35, bounds: { x: map.w * T / 2, z: map.h * T / 2 } });
    this.controls.onMove = () => { this.glides++; this.home = null; };
    let down: PointerEvent | null = null;
    const dom = renderer.domElement;
    dom.addEventListener('pointerdown', (e) => { down = e; });
    dom.addEventListener('pointerup', (e) => { if (down && e.button === 0 && !this.controls.moved && Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) < 8) this.tap(e); down = null; });
    dom.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && !e.buttons) this.onHover?.(this.tile(e.clientX, e.clientY)); });
    dom.addEventListener('pointerleave', () => this.onHover?.(null));
    this.unwatch = onResize(host, () => this.resize());
    this.resize();
    const loop = () => {
      if (!this.running) return;
      requestAnimationFrame(loop);
      const gone = this.clock.getDelta(), dt = Math.min(0.05, gone);
      if (film) this.pace(gone);
      for (const v of this.views.values()) this.animate(v, dt * this.speed);
      for (const v of this.views.values()) if (v.load || v.u.carrying) this.shoulderLoad(v);
      this.blink?.(dt * this.speed);
      this.ring.rotation.y += dt * 0.8;
      this.controls.update(dt);
      this.clearBars(dt);
      this.composer.render();
      this.labels.render(scene, camera);
      this.spreadTags(dt);
      this.onFrame?.();
    };
    loop();
  }
  private frames = { n: 0, time: 0 };
  /** A detailed place that the graphics card can't keep up with (under 24 frames a second for a while) is drawn with less: first without the soft
   *  shade, then at fewer pixels. */
  private pace(gone: number) {
    const f = this.frames;
    // The first frames are slow for everyone. One long one, after coming back to the page, hardly counts.
    if (++f.n < 40) return;
    f.time += Math.min(gone, 0.5);
    if (f.n < 130) return;
    const slow = f.time / (f.n - 39) > 1 / 24, ratio = this.renderer.getPixelRatio();
    f.n = 0; f.time = 0;
    if (!slow) return;
    if (this.shade?.enabled) this.shade.enabled = false; else if (ratio > 0.8) { this.renderer.setPixelRatio(Math.max(0.75, ratio * 0.75)); this.resize(); }
  }
  /** Look from where another view of the same battle did. */
  lookFrom(o: GroundScene) { this.controls.target.copy(o.home?.target ?? o.controls.target); this.camera.position.copy(o.home?.cam ?? o.camera.position); }
  /** A sheet laid over tiles, `up` metres above them. */
  private sheet(tiles: Tile[], up: number) {
    return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(tiles.flatMap((t) => QUAD.flatMap(([i, j]) => { const p = place(this.map, { x: t.x + i, y: t.y + j }, rise(this.map, t) + up); return [p.x, p.y, p.z]; })), 3));
  }
  /** The tile under a point of the screen: on a roof if one is in the way, else on the ground. */
  private tile(x: number, y: number): Tile {
    const b = this.renderer.domElement.getBoundingClientRect(), m = this.map;
    this.ray.setFromCamera(new THREE.Vector2(((x - b.left) / b.width) * 2 - 1, 1 - ((y - b.top) / b.height) * 2), this.camera);
    const { origin: o, direction: d } = this.ray.ray;
    // Down the ray from roof height: the first place it is under what stands there.
    if (d.y < -0.01) for (let h = RISE; h > 0.05; h -= 0.06) { const p = o.clone().addScaledVector(d, (h - o.y) / d.y), t = tileAt(m, p); if (isRaised(m, t) && floorAt(m, p) >= h - 0.04) return t; }
    return tileAt(m, this.controls.ground(x, y));
  }
  private flat(g: THREE.BufferGeometry, color: number, opacity: number) { const m = new THREE.Mesh(g.rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false })); m.renderOrder = 2; return m; }
  private resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h); this.composer.setPixelRatio(this.renderer.getPixelRatio()); this.composer.setSize(w, h); this.labels.setSize(w, h);
    this.camera.setViewOffset(w, h, 0, this.rise, w, h);
  }
  /** Over a soldier's shoulder, move the picture up so that the middle of it is the middle of what the bars leave clear. */
  private clearBars(dt: number) {
    const w = this.host.clientWidth, h = this.host.clientHeight, to = this.home ? Math.max(0, this.bars.bottom - this.bars.top) / 2 : 0;
    if (!w || !h || Math.abs(to - this.rise) < 0.01) return;
    this.rise = Math.abs(to - this.rise) < 0.3 ? to : to + (this.rise - to) * Math.exp(-dt * 9);
    this.camera.setViewOffset(w, h, 0, this.rise, w, h);
  }
  tween(ms: number, f: (t: number) => void = () => {}): Promise<void> {
    return new Promise((done) => {
      let last = performance.now(), run = 0;
      const step = () => {
        if (!this.running) return done();
        const now = performance.now();
        run += (now - last) * this.speed; last = now;
        const t = Math.min(1, run / ms);
        f(t);
        if (t < 1) requestAnimationFrame(step); else done();
      };
      requestAnimationFrame(step);
    });
  }
  private tap(e: PointerEvent) {
    const r = this.renderer.domElement.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, mouse = e.pointerType === 'mouse';
    let best: string | null = null, near = mouse ? 24 : 30;
    // A plate with a chance to hit on it stands for its soldier; the nearest, where two are close.
    let off = Infinity;
    for (const [id, v] of this.views) {
      const el = v.tag.element;
      if (!this.choices.has(id) || !el.dataset.odds || !v.tag.visible || el.style.visibility) continue;
      const b = el.getBoundingClientRect(), pad = mouse ? 2 : 12, dx = Math.max(b.left - e.clientX, e.clientX - b.right, 0), dy = Math.max(b.top - e.clientY, e.clientY - b.bottom, 0), d = Math.hypot(dx, dy);
      if (d <= pad && d < off) { off = d; best = id; }
    }
    if (best) return this.onUnit?.(best);
    for (const [id, v] of this.views) if (v.shown && this.choices.has(id)) for (const up of [0.3, 0.9, 1.5]) {
      const p = v.at.clone().setY(v.at.y + up).project(this.camera), d = Math.hypot((p.x + 1) / 2 * r.width - x, (1 - p.y) / 2 * r.height - y);
      if (d < near) { near = d; best = id; }
    }
    if (best) this.onUnit?.(best); else this.onTile?.(this.tile(e.clientX, e.clientY), !mouse);
  }

  // ---- the camera ----
  private fly(target: THREE.Vector3, cam: THREE.Vector3, ms: number) {
    const mine = ++this.glides, a = this.controls.target.clone(), b = this.camera.position.clone();
    if (!ms) { this.controls.target.copy(target); this.camera.position.copy(cam); return Promise.resolve(); }
    return this.tween(ms, (t) => { if (mine !== this.glides) return; const k = t * t * (3 - 2 * t); this.controls.target.lerpVectors(a, target, k); this.camera.position.lerpVectors(b, cam, k); });
  }
  /** Keep the player's own angle and distance, and look at a new spot. The controls along the bottom cover part of the view. */
  look(t: Tile, o: { dist?: number; ms?: number } = {}) {
    this.lower();
    const from = this.home ?? { target: this.controls.target, cam: this.camera.position }, off = from.cam.clone().sub(from.target), at = place(this.map, t);
    this.home = null;
    let dist = o.dist ?? THREE.MathUtils.clamp(off.length(), 17, 46);
    if (off.length() < 1 || off.y < 4) off.set(0, 0.78, 0.63);
    if (this.camera.aspect < 0.8) dist = Math.max(dist, 26);
    off.setLength(dist);
    const flat = off.clone().setY(0).normalize().multiplyScalar(dist * 0.09);
    at.add(flat);
    return this.fly(at, at.clone().add(off), o.ms ?? 450);
  }
  /** From over a soldier's shoulder at what they aim at; `back` returns to where the camera was. */
  shoulder(a: string, b: THREE.Vector3 | string, ms = 420, lean?: Tile) {
    const v = this.views.get(a)!, to = typeof b === 'string' ? this.views.get(b)!.at.clone() : b.clone();
    this.lower(); this.raise(v, to, lean);
    // From where they will stand to fire: out past the corner, if they hide behind one.
    const at = v.at.clone().add(v.want), dir = to.clone().sub(at).setY(0), d = dir.length();
    dir.normalize();
    this.home ??= { target: this.controls.target.clone(), cam: this.camera.position.clone() };
    const narrow = this.camera.aspect < 0.8 ? 1.5 : 1, side = new THREE.Vector3(-dir.z, 0, dir.x);
    // Hold it low and close, but high enough to see over what they are hiding behind.
    const mid = at.clone().lerp(to, Math.min(0.75, 6 / d)); mid.y += 0.85;
    return this.fly(mid, at.clone().addScaledVector(dir, -3.5 * narrow).addScaledVector(side, 1.15).setY(at.y + 2.75 * narrow), ms);
  }
  back(ms = 420) { this.lower(); const h = this.home; this.home = null; return h ? this.fly(h.target, h.cam, ms) : Promise.resolve(); }

  // ---- soldiers ----
  sync(units: Unit[], look: (u: Unit) => Look) {
    for (const u of units) {
      let v = this.views.get(u.id);
      if (!v) {
        const el = document.createElement('div'), tag = new CSS2DObject(el), man = Trooper.make(u.cls, u.side, woman(u)), face = u.side === 'p1' ? Math.PI : 0;
        v = { u, at: spot(this.map, u), face, man, tag, moving: false, shown: false, yaw: face, spin: 0, off: new THREE.Vector3(), pace: new THREE.Vector3(), want: new THREE.Vector3(), cover: [0, 0, 0, 0], hides: -1, aimAt: null, aimFor: 0, deed: 0, busy: false, pins: null, load: null, up: 0 };
        this.views.set(u.id, v);
        this.scene.add(man, tag);
      }
      v.u = u;
      if (u.gear) v.man.wear(u.gear);
      const l = look(u), el = v.tag.element;
      v.shown = l.shown && u.status !== 'out';
      if (el.innerHTML !== l.html) el.innerHTML = l.html;
      el.className = `xtag ${u.side} ${l.cls}`;
      v.man.visible = v.shown; v.cover = l.cover;
      v.man.carried = u.status === 'carried'; v.man.laden = !!u.carrying;
      if (u.status === 'up') { if (v.man.pose === 'down') v.man.rise(); if (!v.aimAt && !v.busy) v.man.pose = l.pose; }
      else if (u.status !== 'out') { v.aimAt = null; v.man.fall(u.status === 'dead'); }
      v.tag.visible = v.shown && (u.status === 'up' || u.status === 'down');
      if (!v.moving && u.status !== 'carried') { v.at.copy(spot(this.map, u)); this.stand(v); }
    }
    for (const v of this.views.values()) if (!v.moving) this.settle(v);
  }
  /** Whoever is carried hangs over their comrade's left shoulder, head behind. */
  private shoulderLoad(v: View) {
    const l = v.load, c = this.views.get(l?.id ?? v.u.carrying!);
    if (!c || !v.shown) return;
    c.man.folded = !v.moving && !l && (v.man.hiding.cover === 1 || v.man.hiding.tight);
    const at = v.man.shoulder(), yaw = v.yaw + Math.PI;
    if (!l) { c.man.position.copy(at); c.man.rotation.y = yaw; return; }
    const k = l.k * l.k * (3 - 2 * l.k), d = yaw - l.yaw;
    c.man.position.lerpVectors(l.from, at, k); c.man.position.y += Math.sin(k * Math.PI) * 0.12;
    c.man.rotation.y = l.yaw + Math.atan2(Math.sin(d), Math.cos(d)) * k;
  }
  private stand(v: View) { if (v.u.status !== 'carried') { v.man.position.copy(v.at).add(v.off); v.man.position.y = v.moving ? v.at.y : floorAt(this.map, v.man.position); v.man.rotation.y = v.yaw; } v.tag.position.copy(v.at).addScaledVector(v.off, 0.6).setY(v.at.y + (v.u.status === 'down' ? 0.9 : 2.35)); }
  /** Every frame: turn and shift the body smoothly to where it should be, and play it. */
  private animate(v: View, dt: number) {
    if (v.aimAt && v.aimFor > 0 && (v.aimFor -= dt) <= 0 && !this.home) { v.aimAt = null; if (v.man.pose === 'aim') v.man.pose = 'ready'; this.settle(v); }
    if (!v.shown) { v.yaw = v.face; v.spin = 0; v.off.copy(v.want); v.pace.set(0, 0, 0); this.stand(v); return; }
    // The short way round.
    const d = v.face - v.yaw, turn = new THREE.Vector3(-Math.atan2(Math.sin(d), Math.cos(d)), 0, 0), spin = new THREE.Vector3(v.spin, 0, 0);
    glide(turn, ZERO, spin, dt, v.moving ? 0.07 : 0.1, 11);
    v.yaw = v.face + turn.x; v.spin = spin.x;
    glide(v.off, v.want, v.pace, dt);
    this.stand(v);
    v.man.update(dt);
  }
  /** How far the face of whatever stands on that side is from the middle of their tile (the poses lean on something 0.75 m away). */
  private gap(v: View, side: number) {
    const d = SIDES[side], x = v.at.x + d.x * T, z = v.at.z + d.z * T;
    const high = v.at.y > RISE / 2;
    for (const [id, b] of this.boxes) if (this.pieces.has(id) && b.max.y > v.at.y + 0.4 && (b.min.y > RISE / 2) === high && x > b.min.x - 0.2 && x < b.max.x + 0.2 && z > b.min.z - 0.2 && z < b.max.z + 0.2) return d.x ? (d.x > 0 ? b.min.x - v.at.x : v.at.x - b.max.x) : d.z > 0 ? b.min.z - v.at.z : v.at.z - b.max.z;
    return 0.75;
  }
  /** Get behind the cover that suits, facing it with a shoulder to it, or stand easy facing the enemy. */
  private settle(v: View) {
    const m = v.man, foes: THREE.Vector3[] = [];
    if (v.u.status !== 'up' || v.busy) return;
    if (v.pins) {
      const t = this.views.get(v.pins);
      if (t?.shown && t.u.suppressedBy === v.u.id) { this.raise(v, t.at); m.braced = true; return; }
      v.pins = v.aimAt = null; if (m.pose === 'aim') m.pose = 'ready';
    }
    if (v.aimAt) { this.raise(v, v.aimAt); return; }
    m.hold(null);
    for (const o of this.views.values()) if (o.u.side !== v.u.side && o.shown && o.u.status === 'up') foes.push(o.at.clone().sub(v.at).setY(0));
    // The nearest matter most.
    const toward = (d: THREE.Vector3) => foes.reduce((a, f) => a + Math.max(0, d.dot(f) / f.length()) / f.length(), 0) * 8, ahead = v.u.side === 'p1' ? 2 : 3;
    let best = -1, top = -1;
    SIDES.forEach((d, i) => { const k = v.cover[i] ? v.cover[i] * 0.25 + toward(d) + (i === ahead ? 0.2 : 0) + (i === v.hides ? 0.15 : 0) : -1; if (k > top) { top = k; best = i; } });
    v.hides = best;
    const tight = v.u.hunkered || !!v.u.stopped || !!v.u.suppressedBy;
    v.want.set(0, 0, 0); m.low = false;
    if (best < 0) {
      m.hiding = { cover: 0, shoulder: 'l', tight };
      if (foes.length) { const f = foes.reduce((a, b) => (b.length() < a.length() ? b : a)); v.face = Math.atan2(f.x, f.z); }
      return;
    }
    // Look along it toward the end that is open, and nearer the enemy.
    const d = SIDES[best], r = SIDES[RIGHT[best]], open = (i: number) => (v.cover[i] ? 0 : 1), right = open(RIGHT[best]) + toward(r) * 0.5 >= open(RIGHT[best] ^ 1) + toward(r.clone().negate()) * 0.5 - 0.01;
    m.hiding = { cover: v.cover[best], shoulder: right ? 'l' : 'r', tight };
    // With someone on the left shoulder: along it, the right one to it.
    if (v.u.carrying) { const f = SIDES[RIGHT.indexOf(best)]; v.face = Math.atan2(f.x, f.z); return; }
    v.face = Math.atan2(d.x, d.z);
    v.want.copy(d).multiplyScalar(THREE.MathUtils.clamp(this.gap(v, best) - 0.75, -0.1, 0.35));
  }
  /** Take aim at a spot: over something low, or a step out past the corner of something high. */
  private raise(v: View, to: THREE.Vector3, lean?: Tile) {
    const dir = to.clone().sub(v.at).setY(0).normalize();
    let side = -1, most = 0.35;
    SIDES.forEach((d, i) => { const k = d.dot(dir) + v.cover[i] * 0.05; if (v.cover[i] && k > most) { most = k; side = i; } });
    v.aimAt = to.clone(); v.aimFor = 0; v.want.set(0, 0, 0);
    v.man.pose = 'aim'; v.man.braced = false; v.man.low = side >= 0 && v.cover[side] === 1;
    if (v.man.low) v.want.copy(SIDES[side]).multiplyScalar(THREE.MathUtils.clamp(this.gap(v, side) - 0.75, 0, 0.3));
    // The rules say where a shot is taken from, so it never goes through the wall.
    if (lean) { if (!same(lean, v.u)) { v.man.low = false; v.want.copy(spot(this.map, lean)).sub(v.at).setY(0).multiplyScalar(0.95); } }
    else if (side >= 0 && v.cover[side] === 2) {
      const i = RIGHT[side], j = i ^ 1, a = v.cover[i] ? -2 : SIDES[i].dot(dir) + 0.1, b = v.cover[j] ? -2 : SIDES[j].dot(dir);
      if (Math.max(a, b) > -2) v.want.copy(SIDES[a >= b ? i : j]).multiplyScalar(0.95);
    }
    const from = v.at.clone().add(v.want);
    v.face = Math.atan2(to.x - from.x, to.z - from.z);
  }
  /** Everyone who was aiming goes back to hiding. */
  private lower() { for (const v of this.views.values()) if (v.aimAt) { v.aimAt = null; if (v.u.status === 'up') { v.man.pose = 'ready'; this.settle(v); } } }
  select(id: string | null) { const v = id ? this.views.get(id) : null; this.ring.visible = !!v; if (v) this.ring.position.copy(v.at).setY(v.at.y + 0.09); }
  async move(id: string, path: Tile[], seen: boolean[], quick = false) {
    const v = this.views.get(id)!, pts = path.map((p) => spot(this.map, p));
    if (!seen.some(Boolean)) { v.at.copy(pts.at(-1)!); this.stand(v); return; }
    v.deed++; v.busy = false; v.moving = true; v.aimAt = v.pins = null; v.want.set(0, 0, 0); v.hides = -1;
    v.man.pose = 'ready'; v.man.low = false;
    const show = (on: boolean) => { v.shown = v.man.visible = v.tag.visible = on; };
    // On foot from ladder to ladder. Each run begins and ends at the ladder itself, not in the middle of its tile.
    let leg = [{ p: pts[0], on: seen[0] }];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      if (a.y === b.y) { leg.push({ p: b, on: seen[i] }); continue; }
      const up = b.y > a.y, foot = up ? a : b, way = b.clone().sub(a).setY(0).normalize().multiplyScalar(up ? 1 : -1), wall = foot.clone().addScaledVector(way, T / 2);
      const hang = wall.clone().addScaledVector(way, -RUNGS.out - 0.4), from = up ? hang : wall.clone().addScaledVector(way, 0.42).setY(a.y);
      if (leg.length > 1) leg.pop();
      await this.run(v, [...leg, { p: from, on: seen[i - 1] }], show, quick);
      await this.climb(v, { at: wall.addScaledVector(way, -RUNGS.out), way, half: RUNGS.half, gap: RUNGS.gap, count: RUNGS.count }, from, hang, up, [seen[i - 1], seen[i]], show, quick);
      leg = [{ p: v.at.clone(), on: seen[i] }];
      // Out between the rails, or to the middle of the tile to stay there.
      if (up || i === pts.length - 1) leg.push({ p: b, on: seen[i] });
    }
    await this.run(v, leg, show, quick);
    v.moving = false;
  }
  /** Bring the ring round the chosen soldier along. */
  private follow(v: View) { if (this.ring.visible && this.picked === v.u.id) this.ring.position.copy(v.at).setY(v.at.y + 0.09); }
  /** Along some points on foot; `on` says where they can be seen. */
  private async run(v: View, leg: { p: THREE.Vector3; on: boolean }[], show: (on: boolean) => void, quick: boolean) {
    const pts = leg.map((x) => x.p), len = [0];
    for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + pts[i].distanceTo(pts[i - 1]));
    const all = len.at(-1)!;
    if (all < 0.02) return;
    // A step or two is no run.
    const short = all < 0.8, speed = Math.min(v.u.carrying ? 3.6 : quick ? 7.5 : 5.6, all * 2 / (START + STOP));
    const at = (d: number): [THREE.Vector3, number] => { let i = 1; while (i < pts.length - 1 && len[i] < d) i++; const k = Math.min(1, (d - len[i - 1]) / (len[i] - len[i - 1] || 1)); return [pts[i - 1].clone().lerp(pts[i], k), k < 0.5 ? i - 1 : i]; };
    // Up to speed, along, and to a stop; the feet follow the speed of the moment.
    const secs = all / speed + (START + STOP) / 2, gone = (x: number) => x < START ? speed * x * x / (2 * START) : x < secs - STOP ? speed * (x - START / 2) : all - speed * (secs - x) ** 2 / (2 * STOP);
    await this.tween(secs * 1000, (t) => {
      const x = t * secs, s = Math.max(0, gone(x)), [p, i] = at(s), [q] = at(Math.min(all, s + 0.7));
      if (!short) v.man.walk(speed * Math.max(0.4, Math.min(1, x / START, (secs - x) / STOP)));
      v.at.copy(p); show(leg[i].on);
      if (!short && q.distanceTo(p) > 0.05) v.face = Math.atan2(q.x - p.x, q.z - p.z);
      this.follow(v);
    });
    v.man.walk(0);
  }
  /** Up or down a ladder, facing it, from `from`. `hang` is where the body is over the ground while on it. */
  private async climb(v: View, l: Climb, from: THREE.Vector3, hang: THREE.Vector3, up: boolean, seen: boolean[], show: (on: boolean) => void, quick: boolean) {
    const high = hang.clone().setY(hang.y + RISE), pace = v.u.carrying ? 0.95 : quick ? 1.7 : 1.4;
    v.face = Math.atan2(l.way.x, l.way.z); show(seen[0]);
    // At the top: turn round on the edge, and step back on to the last rung.
    if (!up) { await this.tween(300); v.man.ladder = l; await this.tween(420, (t) => { v.at.lerpVectors(from, high, t * t * (3 - 2 * t)); this.follow(v); }); }
    else { v.man.ladder = l; await this.tween(160); }
    const [a, b] = up ? [hang, high] : [high, hang];
    // Steady, with a soft start and stop.
    await this.tween(RISE / pace * 1000, (t) => { const s = 0.12, k = (t < s ? t * t / (2 * s) : t > 1 - s ? 1 - s - (1 - t) ** 2 / (2 * s) : t - s / 2) / (1 - s); v.at.lerpVectors(a, b, k); show(seen[k < 0.5 ? 0 : 1]); this.follow(v); });
    v.man.ladder = null;
  }
  /** Where a soldier is on the view, in pixels from its top left (`up` metres above their feet); null if hidden. */
  screen(id: string, up = 1): { x: number; y: number } | null {
    const v = this.views.get(id);
    if (!v?.shown) return null;
    const p = v.at.clone().setY(v.at.y + up).project(this.camera);
    return p.z > 1 ? null : { x: (p.x + 1) / 2 * this.host.clientWidth, y: (1 - p.y) / 2 * this.host.clientHeight };
  }
  /** Hide name tags that would show through a round menu at `c` (pixels); null shows them all again. */
  clearTags(c: { x: number; y: number } | null, r = 0) {
    for (const [id, v] of this.views) {
      const p = c && this.screen(id, 2.35), half = v.tag.element.offsetWidth / 2;
      v.tag.element.style.visibility = p && Math.hypot(Math.max(0, Math.abs(p.x - c.x) - half), p.y - c.y) < r + 6 ? 'hidden' : '';
    }
  }
  /** Keep name plates off each other: the one aimed at stays by its soldier, then the nearest. */
  private spreadTags(dt: number) {
    const w = this.host.clientWidth, h = this.host.clientHeight, list: { v: View; far: number; p: Plate }[] = [];
    for (const v of this.views.values()) {
      const el = v.tag.element;
      if (!v.tag.visible || el.style.display === 'none' || !el.offsetWidth || getComputedStyle(el).visibility === 'hidden') { v.up = 0; continue; }
      const q = v.tag.position.clone().project(this.camera);
      list.push({ v, far: 'on' in el.dataset ? -1 : this.camera.position.distanceTo(v.tag.position), p: { x: (q.x + 1) / 2 * w, y: (1 - q.y) / 2 * h, w: el.offsetWidth, h: el.offsetHeight } });
    }
    list.sort((a, b) => a.far - b.far);
    spread(list.map((x) => x.p)).forEach((up, i) => {
      const { v } = list[i];
      v.up = Math.abs(up - v.up) < 0.5 ? up : up + (v.up - up) * Math.exp(-dt * 14);
      v.tag.element.style.translate = v.up ? `0 ${-v.up.toFixed(1)}px` : '';
    });
  }
  /** Called after every frame is drawn, for things on the page that follow a soldier. */
  onFrame: (() => void) | null = null;
  picked: string | null = null;
  face(id: string, to: THREE.Vector3 | string, lean?: Tile) {
    const v = this.views.get(id)!, b = typeof to === 'string' ? this.views.get(to)!.at : to;
    if (v.aimAt) this.raise(v, b, lean); else v.face = Math.atan2(b.x - v.at.x, b.z - v.at.z);
    return this.tween(180);
  }
  pose(id: string, p: Pose) { const m = this.views.get(id)?.man; if (m && m.pose !== 'down') m.pose = p; }
  /** A burst from one soldier at another: on target, or wide. */
  async fire(a: string, b: string, hit: boolean, crit: boolean, kind: 'rifle' | 'shotgun' | 'cannon' | 'sniper' | 'pistol', way: { from: Tile; to: Tile }) {
    const v = this.views.get(a)!, t = this.views.get(b)!;
    // Whoever is caught leaning out is out there to be hit.
    const out = !same(way.to, t.u), mark = (up = 0) => { const p = t.at.clone().add(t.off); p.y += up; return p; };
    if (out) this.raise(t, v.at, way.to);
    const near = !out && v.aimAt && v.man.pose === 'aim' && v.off.distanceTo(v.want) < 0.1;
    const draw = v.man.hold(kind === CLASSES[v.u.cls].weapon.kind ? null : kind);
    this.raise(v, out ? spot(this.map, way.to) : t.at, way.from);
    await this.tween(Math.max(near ? 220 : 560, draw && draw + 120));
    const n = { rifle: 3, shotgun: 6, cannon: 7, sniper: 1, pistol: 2 }[kind], gap = { rifle: 95, shotgun: 8, cannon: 70, sniper: 0, pistol: 150 }[kind], dir = mark().sub(v.at.clone().add(v.off)).setY(0).normalize();
    let struck = false;
    await Promise.all(Array.from({ length: n }, async (_, i) => {
      await this.tween(1 + i * gap);
      const end = mark(1.15), wild = (k: number) => (Math.random() - 0.5) * k, on = hit && (kind !== 'shotgun' || i < 4);
      if (on) end.add(new THREE.Vector3(wild(0.25), wild(0.4), wild(0.25))); else end.add(new THREE.Vector3(wild(2.4), 0.3 + wild(1.2), wild(2.4))).addScaledVector(dir, 3 + Math.random() * 5);
      if (kind !== 'shotgun' || !i) v.man.kick();
      if (on && !struck) { struck = true; void this.tween(90).then(() => t.man.flinch()); }
      await this.shots.shot('laser', () => v.man.muzzle(), end, TEAM[v.u.side], on, i);
    }));
    v.aimFor = 0.9; if (out) t.aimFor = 0.4;
    if (crit) void this.shots.impactAt(mark(1.1), 0xffd166, 2.4);
  }
  /** Hand to hand: steps in, and brings the blade down. */
  async strikeAt(a: string, b: string, hit: boolean) {
    const t = this.views.get(b)!, spot = t.at.clone().add(t.off).setY(t.at.y + 1.1), v = await this.ready(a, spot, 0.95);
    if (!v) return;
    const ms = v.man.slash();
    this.after(v, ms + 650);
    await this.tween(ms);
    if (hit) { t.man.flinch(); void this.shots.impactAt(t.man.chest(), 0x8fe4ff, 1.4); }
  }
  async blast(a: string, at: Tile, how: 'grenade' | 'rocket', radius: number, broken: string[]) {
    const v = this.views.get(a)!, end = spot(this.map, at, 0.2);
    this.raise(v, end);
    if (how === 'rocket') { await this.tween(520); v.man.kick(); await this.shots.shot('missile', () => v.man.tubes(), end, 0xffa040, true); }
    else {
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 10), new THREE.MeshStandardMaterial({ color: 0x3a424c, metalness: 0.5, roughness: 0.4, emissive: 0xff5a2a, emissiveIntensity: 0.25 }));
      // Step out of cover, wind up with it in the hand, let go.
      await this.tween(260);
      this.fx.add(ball); ball.position.copy(v.man.hand());
      await this.tween(v.man.toss(), () => { ball.position.copy(v.man.hand()); });
      const from = v.man.hand();
      // It glows and swells a little on its way, to be followed from far off.
      await this.tween(650, (t) => { const k = Math.min(1, t * 3); ball.scale.setScalar(1 + k); ball.material.emissiveIntensity = 0.25 + 1.75 * k; ball.position.lerpVectors(from, end, t); ball.position.y += Math.sin(t * Math.PI) * (1.2 + from.distanceTo(end) * 0.16); });
      ball.removeFromParent(); ball.geometry.dispose(); (ball.material as THREE.Material).dispose();
    }
    const k = radius * T * 0.75;
    void this.shots.fireballAt(end.clone().setY(end.y + 0.5), k); void this.shots.shockwaveAt(end.clone().setY(end.y + 0.1), 0xffa050, k * 0.8);
    for (const id of broken) this.shatter(id);
    for (const o of this.views.values()) if (o.shown && o.at.distanceTo(end) < (radius + 0.6) * T) o.man.flinch();
    v.aimFor = 0.5;
    await this.tween(550);
  }
  /** The height of the tallest roof within `n` tiles, so that what is drawn there lies over it. */
  private top(t: Tile, n: number) { let h = 0; for (let x = -Math.floor(n); x <= n; x++) for (let y = -Math.floor(n); y <= n; y++) h = Math.max(h, rise(this.map, { x: t.x + x, y: t.y + y })); return h; }
  /** The squares a strike covers. */
  private square(at: Tile, c: number, fill: number) {
    const p = place(this.map, at, this.top(at, STRIKE.reach)), n = (STRIKE.reach * 2 + 1) * T, g = new THREE.Group(), k = 0.09;
    const base = this.flat(new THREE.PlaneGeometry(n, n), c, fill); base.position.copy(p).setY(p.y + 0.1); g.add(base);
    for (const [x, z, w, h] of [[0, n / 2, n, k], [0, -n / 2, n, k], [n / 2, 0, k, n], [-n / 2, 0, k, n]]) { const e = this.flat(new THREE.PlaneGeometry(w, h), c, 1); e.position.copy(p).add(new THREE.Vector3(x, 0.11, z)); g.add(e); }
    return g;
  }
  showStrike(at: Tile | null, ok = true) { this.clearPlan(); if (at) this.plan.add(this.square(at, ok ? 0xff5a3a : 0x8a94a8, 0.28)); }
  /** Keep the places already marked in view until the fighters come. */
  marked(all: Tile[]) {
    this.wipe(this.marks);
    for (const at of all) { const el = document.createElement('div'), o = new CSS2DObject(el); el.className = 'xgoal strike'; el.textContent = 'Air strike'; o.position.copy(spot(this.map, at, 0.6)); this.marks.add(this.square(at, 0xff5a3a, 0.16), o); }
  }
  /** The fighters come in low from behind the camera, fire on the place, and climb away over it. */
  async strike(at: Tile, hulls: string[], broken: string[]) {
    const end = spot(this.map, at, 0), ahead = end.clone().sub(this.camera.position).setY(0).normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.5), side = new THREE.Vector3(-ahead.z, 0, ahead.x);
    const planes = hulls.slice(0, 3).map((h, i) => {
      const { model, engines } = buildShip(h, 0x57c7ff, 'blue'), size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3()), g = new THREE.Group();
      model.scale.setScalar(6.5 / Math.max(size.x, 1)); model.traverse((o) => { o.castShadow = (o as THREE.Mesh).isMesh; }); g.add(model); this.scene.add(g);
      return { g, engines, wide: [0, 5.5, -5.5][i], late: [0, 0.05, 0.09][i] };
    });
    // Level over the target at the middle of the run.
    const path = (t: number, wide: number) => { const u = t * 2 - 1; return end.clone().addScaledVector(ahead, u * 62).addScaledVector(side, wide * (1 + u * u * 0.6)).setY(6.5 + 15 * u * u); };
    const run = this.tween(2600, (t) => { for (const p of planes) { const k = t - p.late, a = path(k, p.wide), b = path(k + 0.01, p.wide); p.g.position.copy(a); p.g.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), b.sub(a).normalize()); for (const e of p.engines) e.material.opacity = 0.75 + Math.random() * 0.25; } });
    await this.tween(780);
    const spots = Array.from({ length: 12 }, (_, i) => end.clone().add(new THREE.Vector3(((i % 3) - 1) * T, 0.2, ((Math.floor(i / 3) % 3) - 1) * T)).add(new THREE.Vector3((Math.random() - 0.5) * T, 0, (Math.random() - 0.5) * T)));
    const guns = planes.map((p) => (s?: number) => p.g.position.clone().addScaledVector(side, (s ?? 0) * 0.9));
    await Promise.all(spots.map(async (to, i) => { await this.tween(i * 38); return this.shots.shot(i % 4 === 3 ? 'missile' : 'laser', guns[i % guns.length], to, 0x7fd8ff, true, i); }));
    this.marked([]);
    for (const id of broken) this.shatter(id);
    for (const o of this.views.values()) if (o.shown && o.at.distanceTo(end) < (STRIKE.reach + 2) * T) o.man.flinch();
    void this.shots.shockwaveAt(end.clone().setY(end.y + 0.3), 0xffa050, 3.2);
    await Promise.all([[0, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]].map(async ([x, z], i) => { await this.tween(i * 70); void this.shots.fireballAt(end.clone().add(new THREE.Vector3(x * T, 0.7, z * T)), 1.7); }));
    void run.then(() => { for (const p of planes) p.g.removeFromParent(); });
    await this.tween(650);
  }
  /** A piece of cover comes apart. */
  private shatter(id: string) {
    const o = this.pieces.get(id);
    if (!o) return;
    this.pieces.delete(id);
    const bits = o.children.map((c) => ({ c, v: new THREE.Vector3((Math.random() - 0.5) * 5, 2 + Math.random() * 3, (Math.random() - 0.5) * 5), s: c.scale.clone(), p: c.position.clone(), r: (Math.random() - 0.5) * 9 }));
    void this.tween(800, (t) => { for (const b of bits) { b.c.position.copy(b.p).addScaledVector(b.v, t); b.c.position.y -= t * t * 5; b.c.rotation.x = b.r * t; b.c.scale.copy(b.s).multiplyScalar(1 - t * 0.85); } }).then(() => o.removeFromParent());
    const scorch = this.flat(new THREE.CircleGeometry(0.8, 24), 0x120b08, 0.55); scorch.position.copy(o.position).setY(o.position.y + 0.04); this.scene.add(scorch);
  }

  // ---- single actions: each resolves when what it does has happened, and finishes by itself ----
  /** Take someone out of cover to do something facing `at`, with their feet `gap` metres short of it. Null if they can't be seen. */
  private async ready(id: string, at: THREE.Vector3 | null, gap = 0) {
    const v = this.views.get(id);
    if (!v?.shown) return null;
    v.busy = true; v.aimAt = v.pins = null; v.deed++;
    const m = v.man;
    m.pose = 'ready'; m.low = m.braced = false;
    if (at) {
      const dir = at.clone().sub(v.at).setY(0), d = dir.length();
      dir.normalize();
      m.hiding = { cover: 0, shoulder: 'l', tight: false };
      v.want.copy(dir).multiplyScalar(THREE.MathUtils.clamp(d - gap, -0.4, 1.1));
      v.face = Math.atan2(dir.x, dir.z);
      const turn = v.face - v.yaw;
      await this.tween(Math.max(v.want.distanceTo(v.off) * 260, Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) * 70));
    }
    return v;
  }
  /** Back to cover when it is over, unless they have begun something else. */
  private after(v: View, ms: number) { const mine = v.deed; void this.tween(ms).then(() => { if (v.deed === mine) { v.busy = false; this.settle(v); } }); }
  /** The medic goes to someone and treats them: standing, or kneeling over them if they lie or crouch. */
  async heal(id: string, target: string) {
    const c = this.views.get(target)!, self = id === target, low = c.u.status === 'down' || c.man.hiding.cover === 1 || c.man.hiding.tight, spot = c.man.chest();
    const v = await this.ready(id, self ? null : spot, c.u.status === 'down' ? 0.6 : low ? 0.82 : 0.84);
    if (!v) return;
    if (!self && !low && !c.man.hiding.cover) c.face = Math.atan2(v.at.x - c.at.x, v.at.z - c.at.z);
    const from = v.at.clone().add(v.want).sub(spot).setY(0).normalize(), t = v.man.act(self ? 'heal_self' : low ? 'treat' : 'heal', self || low ? undefined : c.man.chest().addScaledVector(from, 0.06));
    this.after(v, t.end);
    await this.tween(t.press + 60);
    c.man.ease();
    void this.shots.impactAt(c.man.chest(), 0x6fffb0, 1);
    await this.tween(t.done - t.press);
  }
  /** A raised hand, then forward. */
  async signal(id: string) { const v = this.views.get(id); if (v?.shown) await this.tween(v.man.act('signal').end * 0.75); }
  /** The first points, the rest start and bring their guns up. */
  alert(ids: string[]) { ids.filter((id) => this.views.get(id)?.shown).forEach((id, i) => void this.tween(1 + i * 90).then(() => this.views.get(id)!.man.act(i ? 'alert' : 'signal'))); }
  /** Braces and pours fire round someone, to keep their head down. */
  async suppress(id: string, target: string) {
    const v = this.views.get(id)!, t = this.views.get(target)!;
    if (!v.shown) return;
    v.pins = target; v.man.hold(null);
    this.raise(v, t.at); v.man.braced = true;
    await this.tween(v.off.distanceTo(v.want) < 0.1 ? 180 : 420);
    await Promise.all(Array.from({ length: 8 }, async (_, i) => {
      await this.tween(1 + i * 70);
      const wild = (k: number) => (Math.random() - 0.5) * k, end = t.at.clone().add(new THREE.Vector3(wild(1.8), 0.7 + wild(1), wild(1.8)));
      v.man.kick();
      if (i === 3) t.man.flinch();
      await this.shots.shot('laser', () => v.man.muzzle(), end, TEAM[v.u.side], false, i);
    }));
  }
  /** Kneels at the reactor and sets the charge, which stays there blinking. */
  async plant(id: string) {
    const v0 = this.views.get(id), mid = place(this.map, this.map.reactor, 0.6);
    if (!v0?.shown) return;
    // Where its side is, from here.
    const from = v0.at.clone().setY(0.6), dir = mid.clone().sub(from).normalize();
    this.ray.set(from, dir); this.ray.far = 3;
    const spot = this.ray.intersectObject(this.field, true)[0]?.point ?? mid.clone().addScaledVector(dir, -0.7);
    const v = await this.ready(id, spot, 0.62), l = soldiers();
    if (!v || !l) return;
    const o = new THREE.Group(), lit = new THREE.MeshBasicMaterial({ color: OFF }), glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xff4a30, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    for (const { geo, mat } of gunParts(l, 'charge', v.u.cls, v.u.side)) { const m = new THREE.Mesh(geo, mat); m.castShadow = true; o.add(m); }
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.024, 12, 8), lit);
    bulb.position.set(0, 0.135, -0.045); glow.position.copy(bulb.position); glow.scale.setScalar(0.7);
    o.add(bulb, glow); o.rotation.y = v.face;
    const t = v.man.act('plant'), held = () => v.man.hands().addScaledVector(dir, 0.06);
    this.after(v, t.end);
    await this.tween(t.take);
    o.position.copy(held()); this.scene.add(o);
    await this.tween(t.set - t.take, (k) => { o.scale.setScalar(Math.min(1, 0.3 + k * 4)); o.position.copy(held()).lerp(spot, Math.max(0, k * 2.5 - 1.5)); });
    await this.tween(t.live - t.set);
    let at = 0;
    this.blink = (dt) => { at = (at + dt) % 1; const on = at < 0.45; lit.color.copy(on ? LIVE : OFF); glow.material.opacity = on ? 0.9 : 0; };
    await this.tween(150);
  }
  /** Gets down to someone wounded and heaves them onto the left shoulder. */
  async lift(id: string, target: string) {
    const c = this.views.get(target)!, v = await this.ready(id, c.man.chest(), 0.55);
    if (!v) return;
    const t = v.man.act('lift');
    v.man.laden = true;
    this.after(v, t.end);
    await this.tween(t.grab);
    v.load = { id: target, k: 0, from: c.man.position.clone(), yaw: c.yaw };
    c.man.carried = true; c.tag.visible = false;
    await this.tween(t.up + 120 - t.grab, (k) => { if (v.load) v.load.k = k; });
    await this.tween(120);
    v.load = null; v.u = { ...v.u, carrying: target }; c.u = { ...c.u, status: 'carried' };
  }
  /** Waves the ship in, and is gone. */
  async leave(id: string) { const v = this.views.get(id); if (!v?.shown) return; await this.signal(id); void this.shots.impactAt(v.at.clone().setY(v.at.y + 1.1), 0x57c7ff, 2); }
  /** Words that float up from a soldier: damage, "Miss"... */
  float(id: string, text: string, cls = '') {
    const v = this.views.get(id);
    if (!v?.shown) return;
    const el = document.createElement('div'), o = new CSS2DObject(el), inner = document.createElement('span');
    el.className = `xfloat ${cls}`; inner.textContent = text; el.append(inner);
    const base = v.at.y + 2.2; o.position.copy(v.at).setY(base); this.scene.add(o);
    void this.tween(1300, (t) => { o.position.y = base + t * 1.1; inner.style.opacity = String(Math.min(1, (1 - t) * 2.5)); }).then(() => { o.removeFromParent(); el.remove(); });
  }

  // ---- the ground ----
  setFog(seen: Set<number>) {
    const { c, t } = this.fog, { w, h } = this.map;
    c.clearRect(0, 0, w, h); c.fillStyle = this.dark;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!seen.has(y * 100 + x)) c.fillRect(x, h - 1 - y, 1, 1);
    t.needsUpdate = true;
  }
  /** Taken, a command center stays the place to be: its label counts down, and there is no way out to run for. */
  hold(rounds: number | null) { this.goalTag.element.textContent = rounds === null ? this.goal : `Hold it: ${rounds}`; this.goalTag.element.classList.toggle('held', rounds !== null); if (rounds === null) this.blink = null; }
  showExit(on: boolean) { this.evac.visible = this.evacTag.visible = on; }
  goals(charge: boolean) { this.goalTag.visible = !charge; this.evacTag.element.classList.toggle('on', charge); (this.evac.material as THREE.MeshBasicMaterial).opacity = charge ? 0.32 : 0.12; }
  private wipe(g: THREE.Group) { g.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); const k = m.material as THREE.MeshBasicMaterial; k.map?.dispose(); k.dispose(); } }); for (const c of [...g.children]) { if (c instanceof CSS2DObject) c.element.remove(); g.remove(c); } }
  /** Where a soldier can go: the tiles one action reaches, then those that take two, and so on, each band in its colour. */
  showReach(bands: Tile[][]) {
    this.wipe(this.reach);
    const edge = (tiles: Tile[], color: number, y: number) => {
      if (!tiles.length) return;
      const has = new Set(tiles.map((t) => t.y * 100 + t.x)), pos: number[] = [], k = T / 2, r = 0.05;
      for (const t of tiles) {
        const p = place(this.map, t), up = y + rise(this.map, t);
        const quad = (x0: number, z0: number, x1: number, z1: number) => { for (const [x, z] of [[x0, z0], [x0, z1], [x1, z1], [x0, z0], [x1, z1], [x1, z0]]) pos.push(x, up, z); };
        if (!has.has(t.y * 100 + t.x + 1)) quad(p.x + k - r, p.z - k - r, p.x + k + r, p.z + k + r);
        if (!has.has(t.y * 100 + t.x - 1)) quad(p.x - k - r, p.z - k - r, p.x - k + r, p.z + k + r);
        if (!has.has((t.y + 1) * 100 + t.x)) quad(p.x - k - r, p.z - k - r, p.x + k + r, p.z - k + r);
        if (!has.has((t.y - 1) * 100 + t.x)) quad(p.x - k - r, p.z + k - r, p.x + k + r, p.z + k + r);
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide })); m.renderOrder = 3;
      this.reach.add(m);
    };
    const tint = (tiles: Tile[], color: number) => {
      if (!tiles.length) return;
      const g = this.sheet(tiles, 0.07);
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.13, depthWrite: false, side: THREE.DoubleSide })); m.renderOrder = 3;
      this.reach.add(m);
    };
    // Each outline goes round everything nearer too, and the nearer ones lie on top.
    for (let i = bands.length - 1; i >= 0; i--) if (bands[i].length) { tint(bands[i], STEPS[i]); edge(bands.slice(0, i + 1).flat(), STEPS[i], 0.09 - i * 0.004); }
  }
  /** A path as points to draw it through: each tile's middle, and where it passes from one to the next, straight up or down at a ladder. */
  private trail(path: Tile[]) {
    return path.flatMap((t, i) => { const n = path[i + 1], at = spot(this.map, t, 0.14); if (!n) return [at]; const to = spot(this.map, n, 0.14), mid = at.clone().lerp(to, 0.5); if (at.y === to.y) return [at, mid]; mid.lerp(at.y < to.y ? at : to, 0.5); return [at, mid.clone().setY(at.y), mid.clone().setY(to.y)]; });
  }
  /** The way to a tile and the actions it takes, with a shield on each side of it that has cover (east, west, north, south). */
  showPath(path: Tile[] | null, cover: number[] = [], used = 1, danger = false) {
    this.clearPlan();
    if (!path) return;
    const end = path.at(-1)!, at = spot(this.map, end), color = STEPS[used - 1];
    if (path.length > 1) { const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(this.trail(path), false, 'catmullrom', 0.15), path.length * 6, 0.06, 5), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, depthWrite: false })); m.renderOrder = 3; this.plan.add(m); }
    const box = this.flat(new THREE.PlaneGeometry(T * 0.92, T * 0.92), danger ? 0xff6a5a : color, 0.4); box.position.copy(at).setY(at.y + 0.1); this.plan.add(box);
    const cost = document.createElement('div'); cost.className = 'xcost'; cost.dataset.n = String(used); cost.textContent = `${used} ${used > 1 ? 'actions' : 'action'}`;
    const label = new CSS2DObject(cost); label.position.copy(at).setY(at.y + 1.5); this.plan.add(label);
    [[1, 0], [-1, 0], [0, -1], [0, 1]].forEach(([dx, dz], i) => {
      if (!cover[i]) return;
      const el = document.createElement('div'); el.className = `xshield ${cover[i] === 2 ? 'full' : 'half'}`;
      const o = new CSS2DObject(el); o.position.copy(at).add(new THREE.Vector3(dx * T * 0.5, 0.75, dz * T * 0.5)); this.plan.add(o);
    });
  }
  /** On each enemy's plate, the chance to hit them. Goes with whatever else is planned. `on` is the one aimed at. */
  showChances(list: { id: string; text: string; grade: string; on?: boolean }[]) {
    for (const { id, text, grade, on } of list) {
      const d = this.views.get(id)?.tag.element.dataset;
      if (!d) continue;
      d.odds = text; d.grade = grade;
      if (on) d.on = '';
    }
  }
  private clearPlan() {
    this.wipe(this.plan);
    for (const v of this.views.values()) { const d = v.tag.element.dataset; delete d.odds; delete d.grade; delete d.on; }
  }
  /** Where an explosion would reach. */
  showBlast(at: Tile | null, radius = 0, ok = true) {
    this.clearPlan();
    if (!at) return;
    const c = ok ? 0xff7a3a : 0x8a94a8, p = place(this.map, at, this.top(at, radius)), fill = this.flat(new THREE.CircleGeometry((radius + 0.35) * T, 48), c, 0.28), ring = this.flat(new THREE.RingGeometry((radius + 0.28) * T, (radius + 0.35) * T, 48), c, 1);
    fill.position.copy(p).setY(p.y + 0.1); ring.position.copy(p).setY(p.y + 0.11); this.plan.add(fill, ring);
  }
  dispose() {
    this.running = false;
    this.unwatch();
    this.wipe(this.reach); this.wipe(this.plan); this.wipe(this.marks);
    for (const v of this.views.values()) v.man.dispose();
    dressSoldiers(null); releaseSoldiers();
    this.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && !(m as THREE.SkinnedMesh).isSkinnedMesh) m.geometry.dispose(); });
    this.shade?.dispose(); releaseDetail();
    this.composer.dispose(); this.renderer.dispose();
  }
}
/** Move `x` to `to` as someone shifts their weight: a smooth start and stop, never faster than a quick step. `v` is its speed. */
function glide(x: THREE.Vector3, to: THREE.Vector3, v: THREE.Vector3, dt: number, smooth = 0.11, most = 2.8) {
  if (dt <= 0) return;
  const w = 2 / smooth, e = 1 / (1 + w * dt + 0.48 * (w * dt) ** 2 + 0.235 * (w * dt) ** 3), gap = x.clone().sub(to).clampLength(0, most * smooth), aim = x.clone().sub(gap), t = v.clone().addScaledVector(gap, w).multiplyScalar(dt);
  v.addScaledVector(t, -w).multiplyScalar(e);
  x.copy(aim).add(gap.add(t).multiplyScalar(e));
}
