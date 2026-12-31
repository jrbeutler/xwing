// The capital ships' 3D view: Haven's orbital dock, with a berth for each ship. The chosen ship slides out in front to be
// turned by hand, with its upgrades as modules on the hull. No rules: it draws the berths it is given. Built on first use and kept (browsers limit WebGL contexts).
import '../commandShip.css';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { FLEET_SHIPS, type FleetUpgradeSlot } from '@xw/fleet';
import { loadFleetModels } from '../fleet/fleetScene';
import { cleanPass } from '../cleanPass';
import { buildShip } from '../visuals';

export type Mount = FleetUpgradeSlot | 'commander';
/** `built`: 0 to 1 while on the slip. `gear`: what is fitted, by slot. */
export interface Berth { key: string; typeId: string | null; built?: number; gear?: Partial<Record<Mount, string>> }

/** Where each slot sits on a hull: along its length (bow 0.5), across its width, and which way it faces. */
const MOUNTS: Record<Mount, { at: [number, number]; side?: boolean; turn: number }> = {
  commander: { at: [-0.2, 0], turn: 0.5 }, officer: { at: [-0.04, 0], turn: -0.6 }, weapon: { at: [0.24, 0.3], turn: 0.35 },
  gunnery: { at: [0.06, -0.3], turn: -0.9 }, hangar: { at: [0.02, 0.5], side: true, turn: -1.3 }, systems: { at: [-0.34, 0], turn: 2.5 },
};
const MOUNT_COLOR: Record<Mount, number> = { commander: 0xffd166, officer: 0x7cf0c5, gunnery: 0xff9a5c, weapon: 0xff6b6b, hangar: 0x57c7ff, systems: 0xb79cff };
interface Module { id: string; g: THREE.Group; t: number }
interface Item { b: Berth; x: number; ship: THREE.Group | null; hull: THREE.Group | null; out: number; mounts: Map<Mount, { p: THREE.Vector3; n: THREE.Vector3 }>; mods: Map<Mount, Module>; sparks: THREE.Object3D[] }
/** How far the chosen ship comes out of its berth. */
const OUT = 36;
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

const TEAM = 0x57c7ff, GAP = 24, SCALE = 0.1;
const lengthOf = (t: string | null) => (t ? FLEET_SHIPS[t].footprint.l * SCALE : 18);

class Dock {
  readonly root = document.createElement('div');
  private stage: HTMLElement;
  private lines: SVGSVGElement;
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(42, 1, 0.5, 1500);
  private berths = new THREE.Group();
  private items: Item[] = [];
  private bursts: { o: THREE.Points; v: Float32Array; ring: THREE.Mesh; t: number }[] = [];
  private shown = '';
  private picked: string | null = null;
  private ready = false;
  private raf = 0;
  private last = 0;
  /** How the chosen ship has been turned by hand, and how fast it is still turning. */
  private yaw = 0.7;
  private pitch = 0;
  private speed = 0;
  private held = false;
  private slot: Mount | null = null;
  private shake = 0;
  private shift = 0;
  private pos = new THREE.Vector3(0, 30, 90);
  private at = new THREE.Vector3();
  private calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  private steel = new THREE.MeshStandardMaterial({ color: 0x4b5462, roughness: 0.5, metalness: 0.8 });
  private dark = new THREE.MeshStandardMaterial({ color: 0x1a2029, roughness: 0.65, metalness: 0.75 });
  private lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x9fd8ff).multiplyScalar(2) });
  private amber = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffb347).multiplyScalar(2) });
  private spark = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfff0c8).multiplyScalar(6) });

  /** A hull with no plating: the shape's cross-frames and a few stringers, in primer. */
  private ribs = (() => {
    const m = new THREE.MeshStandardMaterial({ color: 0xa8623a, roughness: 0.75, metalness: 0.35, side: THREE.DoubleSide });
    m.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRib;').replace('#include <project_vertex>', '#include <project_vertex>\nvRib = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vRib;')
        .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (fract(vRib.z / 0.9) > 0.2 && fract(vRib.x / 1.5 + 0.5) > 0.09) discard;');
    };
    return m;
  })();

  constructor() {
    this.root.className = 'sy-screen';
    this.root.innerHTML = `<div class="ix-stage"><svg class="sy-lines" aria-hidden="true"></svg><p class="ix-hint">Loading the dock…</p></div><div class="sy-ui"></div>`;
    this.stage = this.root.querySelector('.ix-stage')!;
    this.lines = this.root.querySelector('.sy-lines')!;
    const handheld = matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 600;
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(devicePixelRatio, handheld ? 1.5 : 2));
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.localClippingEnabled = true; // a hull on the slip is solid up to where it has been built
    this.stage.prepend(r.domElement);
    const pmrem = new THREE.PMREMGenerator(r);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.4;
    pmrem.dispose();
    this.scene.background = new THREE.Color(0x03060d);
    this.composer = new EffectComposer(r, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(cleanPass());
    this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.4, 0.4, 0.95));
    this.composer.addPass(new OutputPass());
    this.sky();
    this.scene.add(this.berths);

    // Drag to turn the ship; let go while moving and it keeps turning for a moment.
    let from: { x: number; y: number; t: number } | null = null;
    const el = r.domElement;
    el.style.touchAction = 'none';
    el.onpointerdown = (e) => { from = { x: e.clientX, y: e.clientY, t: e.timeStamp }; this.held = true; this.speed = 0; el.setPointerCapture(e.pointerId); };
    el.onpointermove = (e) => {
      if (!from) return;
      const d = (e.clientX - from.x) * 0.009, dt = Math.max(1, e.timeStamp - from.t) / 1000;
      this.yaw += d;
      this.pitch = THREE.MathUtils.clamp(this.pitch + (e.clientY - from.y) * 0.006, -0.5, 0.9);
      this.speed = THREE.MathUtils.clamp(this.speed * 0.6 + (d / dt) * 0.4, -7, 7);
      from = { x: e.clientX, y: e.clientY, t: e.timeStamp };
    };
    el.onpointerup = el.onpointercancel = (e) => { if (!from || e.timeStamp - from.t > 80) this.speed = 0; from = null; this.held = false; };
    void Promise.race([loadFleetModels(), new Promise((ok) => setTimeout(ok, 10000))]).then(() => {
      this.ready = true;
      this.root.querySelector('.ix-hint')!.remove();
      const now = this.items.map((x) => x.b);
      this.shown = '';
      this.show(now, this.picked, this.slot);
    });
  }

  private sky() {
    const n = 2200, p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, y = Math.random() * 1.6 - 0.8, k = Math.sqrt(1 - y * y) * 700;
      p.set([Math.cos(a) * k, y * 700, Math.sin(a) * k], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    this.scene.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0xcfe0ff, size: 1.6 })));
    const sun = new THREE.Vector3(0.7, 0.55, 0.5).normalize();
    const planet = new THREE.Mesh(new THREE.SphereGeometry(300, 96, 64), new THREE.ShaderMaterial({
      uniforms: { sun: { value: sun } },
      vertexShader: 'varying vec3 vN; varying vec3 vP; varying vec3 vV; void main(){ vN = normalize(mat3(modelMatrix)*normal); vec4 w = modelMatrix*vec4(position,1.); vV = normalize(cameraPosition - w.xyz); vP = position/300.; gl_Position = projectionMatrix*viewMatrix*w; }',
      fragmentShader: `uniform vec3 sun; varying vec3 vN; varying vec3 vP; varying vec3 vV;
        float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719)))*43758.5453); }
        float n(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
          return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y), mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
        void main(){ float a = n(vP*5.)*.6 + n(vP*13.)*.28 + n(vP*40.)*.12, c = n(vP*vec3(7.,18.,7.) + n(vP*9.)*2.);
          vec3 col = mix(vec3(.03,.10,.20), vec3(.16,.20,.15), smoothstep(.5,.58,a)); col = mix(col, vec3(.6,.68,.75), smoothstep(.55,.85,c)*.75);
          float l = clamp(dot(vN,sun)*1.2, 0., 1.), rim = pow(1. - clamp(dot(vN,vV),0.,1.), 3.);
          gl_FragColor = vec4(col*(l*.9+.03) + vec3(.2,.5,1.)*rim*(l*.8+.05), 1.); }`,
    }));
    planet.position.set(-60, -330, -260);
    this.scene.add(planet);
    this.scene.add(new THREE.HemisphereLight(0xa9c4ff, 0x101722, 0.7));
    const key = new THREE.DirectionalLight(0xfff0dc, 2.4);
    key.position.copy(sun).multiplyScalar(200);
    const fill = new THREE.DirectionalLight(0x6fa8ff, 0.8);
    fill.position.set(-120, 20, 60);
    this.scene.add(key, fill);
  }

  private box(g: THREE.Object3D, w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    b.position.set(x, y, z);
    b.userData.own = true;
    g.add(b);
  }

  /** The dock's own steelwork: the spine behind the berths, and an arch and a mooring arm for each. */
  private frame3d(xs: number[]) {
    const g = this.berths, x0 = xs[0] - GAP / 2, x1 = xs[xs.length - 1] + GAP / 2, w = x1 - x0, mid = (x0 + x1) / 2;
    this.box(g, w + 8, 5, 6, this.dark, mid, 0, -25);
    for (const y of [-2.7, 2.7]) this.box(g, w + 8, 0.6, 6.8, this.steel, mid, y, -25);
    this.box(g, w + 6, 0.25, 0.2, this.lamp, mid, 1.6, -21.9);
    for (let x = x0; x <= x1 + 0.1; x += GAP) {
      for (const z of [-15, -4, 7]) {
        this.box(g, 1, 17, 1.2, this.steel, x, 0, z);
        this.box(g, 0.2, 9, 0.2, this.lamp, x, 0, z + 0.7);
      }
      for (const y of [-8, 8]) this.box(g, 1.2, 1, 33, this.dark, x, y, -8);
      this.box(g, 0.5, 0.5, 0.3, this.amber, x, 8.6, 8.4);
    }
    for (const z of [-15, -4, 7]) this.box(g, w, 0.7, 0.9, this.steel, mid, 8.6, z);
    for (const x of xs) this.box(g, 1.4, 1.4, 6, this.steel, x, 0, -19.5);
  }

  /** Which berths there are, which is chosen (null: the whole dock), and the slot being looked at. */
  show(berths: Berth[], picked: string | null, slot: Mount | null = null) {
    if (picked !== this.picked) { this.yaw = 0.7; this.pitch = 0; this.speed = 0; }
    if (slot && slot !== this.slot) this.yaw = wrap(this.yaw);
    this.picked = picked;
    this.slot = slot;
    const sig = JSON.stringify(berths.map((b) => [b.key, b.typeId, b.built]));
    if (sig !== this.shown) { this.shown = sig; this.rebuild(berths); }
    berths.forEach((b, i) => { this.items[i].b = b; this.fit(this.items[i], true); });
  }

  private rebuild(berths: Berth[]) {
    // Ship models share their geometry; only the dock's own parts are thrown away.
    this.berths.traverse((o) => { if (o.userData.own) (o as THREE.Mesh).geometry.dispose(); });
    this.berths.clear();
    const was = new Map(this.items.map((i) => [i.b.key, i.out]));
    const xs = berths.map((_, i) => (i - (berths.length - 1) / 2) * GAP);
    if (xs.length) this.frame3d(xs);
    this.items = berths.map((b, i) => {
      const it: Item = { b, x: xs[i], ship: null, hull: null, out: was.get(b.key) ?? 0, mounts: new Map(), mods: new Map(), sparks: [] };
      if (b.typeId && this.ready) {
        it.hull = this.vessel(b, xs[i], it.sparks);
        if (b.built === undefined) this.findMounts(it);
        it.hull.rotation.y = -Math.PI / 2;
        it.ship = new THREE.Group();
        it.ship.position.x = xs[i];
        it.ship.add(it.hull);
        this.berths.add(it.ship);
        this.fit(it, false);
      }
      return it;
    });
  }

  /** Find the hull's surface at each mount, by looking down (or in from the side) at the model. */
  private findMounts(it: Item) {
    const hull = it.hull!, box = new THREE.Box3().setFromObject(hull), size = box.getSize(new THREE.Vector3()), mid = box.getCenter(new THREE.Vector3());
    const meshes: THREE.Object3D[] = [];
    hull.updateMatrixWorld(true);
    hull.traverse((o) => { if ((o as THREE.Mesh).isMesh && o.visible) meshes.push(o); });
    const ray = new THREE.Raycaster();
    for (const [k, m] of Object.entries(MOUNTS) as [Mount, (typeof MOUNTS)[Mount]][]) {
      const n = m.side ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
      const p = new THREE.Vector3(mid.x + m.at[0] * size.x, m.side ? mid.y : box.max.y, mid.z + m.at[1] * size.z);
      ray.set(p.clone().addScaledVector(n, 20), n.clone().negate());
      const hit = ray.intersectObjects(meshes, false)[0];
      it.mounts.set(k, { p: hit ? hit.point.clone() : p, n });
    }
  }

  /** Bring the modules on the hull in line with what is fitted; a new one flies in when `live`. */
  private fit(it: Item, live: boolean) {
    if (!it.hull) return;
    for (const [k, at] of it.mounts) {
      const id = it.b.gear?.[k], now = it.mods.get(k);
      if (now?.id === id) continue;
      if (now) { now.g.traverse((o) => { if (o.userData.own) (o as THREE.Mesh).geometry.dispose(); }); it.hull.remove(now.g); it.mods.delete(k); }
      if (!id) continue;
      const g = this.module(k, lengthOf(it.b.typeId) * 0.05);
      g.position.copy(at.p);
      if (MOUNTS[k].side) g.rotation.x = Math.PI / 2;
      it.hull.add(g);
      it.mods.set(k, { id, g, t: live && !this.calm ? 0 : 1 });
    }
  }

  /** What a slot's upgrade looks like on the hull, standing on +y with the bow along +x. */
  private module(k: Mount, s: number) {
    const g = new THREE.Group(), glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(MOUNT_COLOR[k]).multiplyScalar(1.15) });
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, rz = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x * s, y * s, z * s); o.rotation.z = rz; o.userData.own = true; g.add(o); };
    const cyl = (a: number, b: number, h: number) => new THREE.CylinderGeometry(a * s, b * s, h * s, 16);
    add(cyl(0.6, 0.72, 0.2), this.steel, 0, 0.1);
    if (k === 'weapon') for (const z of [-0.28, 0.28]) { add(cyl(0.13, 0.17, 2), this.steel, 0.7, 0.45, z, -Math.PI / 2); add(cyl(0.15, 0.15, 0.12), glow, 1.7, 0.45, z, -Math.PI / 2); }
    else if (k === 'gunnery') { add(new THREE.SphereGeometry(0.5 * s, 16, 10), this.steel, 0, 0.3); for (const z of [-0.2, 0.2]) add(cyl(0.08, 0.08, 1), glow, 0.55, 0.6, z, -1.1); }
    else if (k === 'hangar') { add(new THREE.BoxGeometry(1.5 * s, 0.35 * s, 0.7 * s), this.steel, 0, 0.2); add(new THREE.BoxGeometry(1.2 * s, 0.06 * s, 0.42 * s), glow, 0, 0.4); }
    else if (k === 'systems') { add(cyl(0.2, 0.3, 0.8), this.steel, 0, 0.5); const t = new THREE.TorusGeometry(0.5 * s, 0.08 * s, 8, 28); t.rotateX(Math.PI / 2); add(t, glow, 0, 0.8); }
    else { add(cyl(0.05, 0.09, k === 'commander' ? 1.7 : 1.1), this.steel, 0, 0.8); add(new THREE.SphereGeometry(0.2 * s, 12, 8), glow, 0, k === 'commander' ? 1.7 : 1.4); }
    return g;
  }

  /** Sparks and a ring where something was just fitted or mended. */
  private burst(it: Item, p: THREE.Vector3, color: number) {
    if (this.calm || !it.hull) return;
    const n = 60, v = new Float32Array(n * 3), pos = new Float32Array(n * 3), s = lengthOf(it.b.typeId) * 0.05;
    for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, k = (2 + Math.random() * 7) * s; v.set([Math.cos(a) * k, (1 + Math.random() * 5) * s, Math.sin(a) * k], i * 3); pos.set([p.x, p.y, p.z], i * 3); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const o = new THREE.Points(g, new THREE.PointsMaterial({ color: new THREE.Color(0xfff0c8).multiplyScalar(3), size: s * 0.28, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.85, 1, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2), transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    ring.position.copy(p);
    o.frustumCulled = false;
    it.hull.add(o, ring);
    this.bursts.push({ o, v, ring, t: 0 });
    this.shake = 1;
  }
  /** Sparks over the chosen ship's hull: it was repaired. */
  mend() { const it = this.items.find((x) => x.b.key === this.picked), at = [...(it?.mounts.values() ?? [])]; if (it && at.length) this.burst(it, at[Math.floor(Math.random() * at.length)].p, 0x7cf0c5); }

  /** The ship, nose along +x. On the slip it is plated up to where the work has reached, and bare frames beyond. */
  private vessel(b: Berth, x: number, sparks: THREE.Object3D[]) {
    const len = lengthOf(b.typeId), type = `fleet-${b.typeId}`, g = new THREE.Group();
    const { model } = buildShip(type, TEAM, 'blue');
    const size = new THREE.Box3().setFromObject(model), c = size.getCenter(new THREE.Vector3()), k = len / Math.max(1e-3, size.max.x - size.min.x);
    model.scale.multiplyScalar(k);
    model.position.sub(c.multiplyScalar(k));
    g.add(model);
    if (b.built !== undefined) {
      // Built from the stern forward; the ship points at +z once it is in its berth.
      const edge = -len / 2 + len * b.built, plane = new THREE.Plane(new THREE.Vector3(0, 0, -1), edge);
      const bare = model.clone(true);
      bare.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).material = this.ribs; else if ((o as THREE.Sprite).isSprite) o.visible = false; });
      g.add(bare);
      const cut = (m: THREE.Material) => { const n = m.clone(); n.clippingPlanes = [plane]; n.side = THREE.DoubleSide; return n; };
      model.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.material = Array.isArray(m.material) ? m.material.map(cut) : cut(m.material);
        else if ((o as THREE.Sprite).isSprite) o.visible = false;
      });
      for (let i = 0; i < 4; i++) {
        const s = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), this.spark);
        s.userData.own = true;
        s.position.set(x + (Math.random() - 0.5) * 5, (Math.random() - 0.5) * 3, edge);
        sparks.push(s);
        this.berths.add(s);
      }
    }
    return g;
  }

  open() {
    if (this.root.isConnected) return;
    document.body.append(this.root);
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.draw);
    this.aim(1);
    if (!this.calm) this.pos.lerp(this.at, -0.3); // settles in from a few steps back
  }
  get ui() { return this.root.querySelector<HTMLElement>('.sy-ui')!; }
  close() { cancelAnimationFrame(this.raf); this.root.remove(); }

  /** Move the camera toward the chosen ship, its open slot, or a view of the dock, by `k` of the way. */
  private aim(k: number) {
    const w = this.stage.clientWidth || 1, h = this.stage.clientHeight || 1;
    // The ship sits in the middle of what the controls leave free.
    const top = this.ui.querySelector<HTMLElement>('.sy-top')?.offsetHeight ?? 0, under = this.ui.querySelector<HTMLElement>('.sy-under')?.offsetHeight ?? 0;
    const free = Math.max(0.3, (h - top - under) / h);
    this.shift += ((under - top) / 2 - this.shift) * k;
    this.camera.aspect = w / h;
    this.camera.setViewOffset(w, h, 0, this.shift, w, h);
    this.camera.updateProjectionMatrix();
    const it = this.items.find((x) => x.b.key === this.picked), tv = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)), th = tv * w / h;
    const at = new THREE.Vector3(it?.x ?? 0, 0, it ? (it.b.built === undefined && it.b.typeId ? OUT : 0) : -8), len = it ? lengthOf(it.b.typeId) : this.items.length * GAP;
    let d = Math.max((len * 0.47) / th, (len * 0.3) / (tv * free)) + (it ? len * 0.1 : 14), a = it ? 0.12 : 0.25, up = 0.42;
    if (it && it.b.built !== undefined) a = 0.62 + THREE.MathUtils.clamp(-this.yaw + 0.7, -1.2, 0.5);
    const m = this.slot && it?.mounts.get(this.slot);
    if (m && it?.hull) { it.hull.updateWorldMatrix(true, false); at.copy(m.p).applyMatrix4(it.hull.matrixWorld); d = Math.max(d * 0.5, len * 0.75); up = 0.55; }
    const pos = new THREE.Vector3(Math.sin(a) * d, d * up, Math.cos(a) * d).add(at);
    this.pos.lerp(pos, k);
    this.at.lerp(at, k);
    this.camera.position.copy(this.pos);
    if (this.shake > 0.01) this.camera.position.y += Math.sin(this.shake * 40) * this.shake * 0.25;
    this.camera.lookAt(this.at);
  }

  /** A line from each slot's button to its place on the hull. */
  private wires(w: number, h: number) {
    const it = this.items.find((x) => x.b.key === this.picked), chips = this.slot || !it?.hull ? [] : Array.from(this.ui.querySelectorAll<HTMLElement>('[data-slot]'));
    const box = this.stage.getBoundingClientRect(), v = new THREE.Vector3();
    this.lines.innerHTML = chips.map((c) => {
      const k = c.dataset.slot as Mount, m = it!.mounts.get(k);
      if (!m) return '';
      v.copy(m.p).applyMatrix4(it!.hull!.matrixWorld).project(this.camera);
      const x = ((v.x + 1) / 2) * w, y = ((1 - v.y) / 2) * h, r = c.getBoundingClientRect(), l = r.left - box.left, t = r.top - box.top;
      // From the edge of the button that faces the hull.
      const cx = x < l ? l : x > l + r.width ? l + r.width : l + r.width / 2, cy = y > t + r.height ? t + r.height : y < t ? t : t + r.height / 2;
      return `<g class="${c.classList.contains('filled') ? 'on' : ''}"><line x1="${cx.toFixed(1)}" y1="${cy.toFixed(1)}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}"/><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4"/></g>`;
    }).join('');
  }

  /** The ships' own movement: out of the berth, turned by hand, modules landing, sparks dying down. */
  private move(t: number, dt: number) {
    const ease = 1 - Math.exp(-dt * (this.calm ? 50 : 4));
    if (this.slot && !this.held) this.yaw += wrap(MOUNTS[this.slot].turn - this.yaw) * ease;
    else if (!this.held) { this.yaw += this.speed * dt; this.speed *= Math.exp(-dt * 2.4); }
    this.shake *= Math.exp(-dt * 7);
    for (const [i, x] of this.items.entries()) {
      if (!this.calm) x.sparks.forEach((s, j) => { s.visible = Math.sin(t / 37 + j * 9) * Math.sin(t / 410 + j * 2.1) > 0.35; });
      if (!x.ship || !x.hull) continue;
      const on = x.b.key === this.picked && x.b.built === undefined;
      x.out += ((on ? 1 : 0) - x.out) * ease;
      x.ship.position.z = x.out * OUT;
      if (!this.calm) x.ship.position.y = Math.sin(t / 1700 + i * 1.7) * 0.15;
      if (on) { x.hull.rotation.y = -Math.PI / 2 + this.yaw * Math.min(1, x.out * 1.05); x.ship.rotation.x = this.pitch * x.out; }
      else { x.hull.rotation.y += wrap(-Math.PI / 2 - x.hull.rotation.y) * ease; x.ship.rotation.x *= 1 - ease; }
      for (const [k, m] of x.mods) {
        if (m.t >= 1) continue;
        m.t = Math.min(1, m.t + dt / 0.55);
        const at = x.mounts.get(k)!;
        m.g.position.copy(at.p).addScaledVector(at.n, (1 - m.t ** 3) * lengthOf(x.b.typeId) * 0.45);
        if (m.t === 1) this.burst(x, at.p, MOUNT_COLOR[k]);
      }
    }
    this.bursts = this.bursts.filter((b) => {
      b.t += dt;
      const p = b.o.geometry.getAttribute('position') as THREE.BufferAttribute, k = Math.max(0, 1 - b.t / 0.8);
      for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + b.v[i * 3] * dt * k, p.getY(i) + (b.v[i * 3 + 1] * k - b.t * 2) * dt, p.getZ(i) + b.v[i * 3 + 2] * dt * k);
      p.needsUpdate = true;
      (b.o.material as THREE.PointsMaterial).opacity = k;
      (b.ring.material as THREE.MeshBasicMaterial).opacity = k;
      b.ring.scale.setScalar(0.5 + b.t * 7);
      if (k > 0) return true;
      for (const o of [b.o, b.ring]) { o.removeFromParent(); o.geometry.dispose(); (o.material as THREE.Material).dispose(); }
      return false;
    });
  }

  private size = '';
  private draw = (t: number) => {
    this.raf = requestAnimationFrame(this.draw);
    const dt = Math.min(0.05, (t - this.last) / 1000), w = this.stage.clientWidth, h = this.stage.clientHeight;
    this.last = t;
    if (!w || !h) return;
    if (this.size !== `${w}x${h}`) {
      this.size = `${w}x${h}`;
      this.renderer.setSize(w, h);
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(w, h);
    }
    this.move(t, dt);
    this.aim(1 - Math.exp(-dt * (this.calm ? 50 : 3.5)));
    this.camera.updateMatrixWorld();
    this.wires(w, h);
    this.composer.render(dt);
  };
}

let made: Dock | null = null;
export const dock = () => (made ??= new Dock());
