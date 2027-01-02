// The war map's hologram: the star systems over a projector table, with holograms of the ships known to be at each.
// No rules: it draws the MapView it is given. One renderer is kept for the visit (browsers limit WebGL contexts).
import * as THREE from 'three';
import { CSS2DObject, CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { FLEET_SHIPS, SQUADRONS } from '@xw/fleet';
import { cleanPass } from '../cleanPass';
import { TableControls } from '../tableControls';
import { loadFleetModels } from '../fleet/fleetScene';
import { shipModelsReady } from '../shipAsset';
import { buildShip, glowTexture, hot } from '../visuals';
import type { Voice } from './attention';
import { graphics } from '../graphics';
import { ContactShade } from '../ground/film';
import { Bridge, METRE, type BridgeView, type Tag } from './bridge';

export interface MapGroup { side: 'you' | 'enemy' | 'raiders'; /** Capital ships; null when nobody has looked. */ ships: string[] | null; squadrons: string[] }
export interface MapSystem { id: string; x: number; y: number; owner: 'you' | 'enemy'; known: boolean; picked: boolean; near: boolean; hit: boolean; label: string; groups: MapGroup[] }
/** `here`: the system the main fleet is at and its ships, for the bridge's window. */
export interface MapView { here: { at: string; ships: string[] }; systems: MapSystem[]; lanes: [string, string][]; /** Where each raiding group is heading. */ next: [string, string][]; /** Where your own fleets are advised to go. */ go: [string, string][] }

const COLOR = { you: 0x57c7ff, enemy: 0xff9f43, raiders: 0xff5a5a };
/** Map units per unit of a system's x/y. */
const K = 1.5;
/** Upright on a tall screen: home is at the bottom and the front is at the top. */
const place = (s: { x: number; y: number }, tall: boolean) => (tall ? new THREE.Vector3((s.y - 200) * K * 0.92, 0, (360 - s.x) * K * 1.02) : new THREE.Vector3((s.x - 360) * K, 0, (s.y - 200) * K * 1.12));
/** Seconds, shared by every hologram; whichever view is drawing moves it on. */
export const holoClock = { value: 0 };
const clock = holoClock;

/** Projected light: bright at the edges of the shape, scanlines running up it, and a slight flicker. */
const holoMaterials = new Map<string, THREE.ShaderMaterial>();
function holo(color: number, strength = 1) {
  const key = `${color}/${strength}`;
  let m = holoMaterials.get(key);
  if (!m) holoMaterials.set(key, m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uColor: { value: new THREE.Color(color) }, uK: { value: strength }, uTime: clock },
    vertexShader: /* glsl */ `
      varying vec3 vN; varying vec3 vV; varying float vY;
      void main() {
        vN = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vV = normalize(-mv.xyz);
        vY = (modelMatrix * vec4(position, 1.0)).y;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uK; uniform float uTime; varying vec3 vN; varying vec3 vV; varying float vY;
      void main() {
        float rim = pow(max(0.0, 1.0 - abs(dot(normalize(vN), vV))), 1.6); // multisampling can push the dot past 1
        float lines = 0.72 + 0.28 * sin(vY * 1.5 - uTime * 4.0);
        float sweep = smoothstep(0.96, 1.0, sin(vY * 0.06 - uTime * 1.1));
        float flicker = 0.95 + 0.05 * sin(uTime * 23.0 + vY);
        gl_FragColor = vec4(uColor * (0.17 + rim * 0.55 + sweep * 0.3) * lines * flicker * uK, 1.0);
      }`,
  }));
  return m;
}

const additive = (color: number, opacity: number) => ({ color, opacity, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
const ring = (r: number, color: number, opacity: number, width = 1) => {
  const m = new THREE.Mesh(new THREE.RingGeometry(r - width / 2, r + width / 2, 72), new THREE.MeshBasicMaterial({ ...additive(color, opacity), side: THREE.DoubleSide }));
  m.rotation.x = -Math.PI / 2;
  return m;
};
/** A hologram of a ship, `length` long, nose along +x, centred on its middle. */
export function shipHolo(typeId: string, length: number, color: number) {
  const { model } = buildShip(typeId, color, 'blue');
  const mat = holo(color);
  model.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) { (o as THREE.Mesh).material = mat; o.castShadow = false; }
    else if ((o as THREE.Sprite).isSprite || (o as THREE.Points).isPoints) o.visible = false;
  });
  const box = new THREE.Box3().setFromObject(model), c = box.getCenter(new THREE.Vector3());
  const g = new THREE.Group();
  model.position.sub(c);
  g.add(model);
  g.scale.setScalar(length / Math.max(1e-3, box.max.x - box.min.x));
  return g;
}

export class WarMap {
  readonly el = document.createElement('div');
  /** A world was pressed; '' for empty space. */
  onPick: (id: string) => void = () => {};
  /** Something on the bridge was pressed: a person, the window, or the table ('map'). */
  onBridge: (what: Voice | 'window' | 'map') => void = () => {};
  /** A flick sideways on the bridge: 1 for the next one along, -1 for the last. */
  onFlick: (way: 1 | -1) => void = () => {};
  private renderer = new THREE.WebGLRenderer({ antialias: true });
  private labels = new CSS2DRenderer();
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(38, 1, 5, 16000);
  private composer: EffectComposer;
  private controls: TableControls;
  private content = new THREE.Group();
  private spin: { o: THREE.Object3D; rate: number }[] = [];
  private bob: { o: THREE.Object3D; y: number; phase: number }[] = [];
  private targets: { id: string; at: THREE.Vector3 }[] = [];
  private view: MapView | null = null;
  private drawn = '';
  private ready = false;
  /** The player has moved the camera: leave it alone. */
  private touched = false;
  private size = '';
  /** What the controls cover of the view, in pixels, and the camera's offset for it. */
  private room = { top: 0, bottom: 0, right: 0 };
  private off = new THREE.Vector2();
  /** The world being looked at from close by. */
  private near: string | null = null;
  private tall = false;
  private last = 0;
  private calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

  private bridge!: Bridge;
  private bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.55, 0.5, 0.35);
  /** Soft shade in the detailed bridge's corners. */
  private shade: ContactShade | null = null;
  private plates: { tags: Tag[]; alert: boolean } | null = null;
  private at: 'bridge' | 'map' = 'map';
  private spot: BridgeView = 'all';
  private press: { x: number; y: number } | null = null;
  /** The camera on its way between the bridge and the map: where it left from, and how far it has come (0 to 1). */
  private trip: { from: { pos: THREE.Vector3; at: THREE.Vector3; fov: number }; k: number } | null = null;
  private lean = new THREE.Vector2();
  private leaned = new THREE.Vector2();

  constructor() {
    this.el.className = 'war-holo';
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.labels.domElement.className = 'war-tags';
    this.el.append(this.renderer.domElement, this.labels.domElement);
    this.scene.background = new THREE.Color(0x02060c);
    this.composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(cleanPass());
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.controls = new TableControls(this.camera, this.renderer.domElement, this.el);
    Object.assign(this.controls, { minDistance: 260, maxDistance: 2600, maxPolarAngle: 1.3, bounds: { x: 520, z: 320 } });
    this.controls.onMove = () => { this.touched = true; };
    this.renderer.domElement.addEventListener('click', (e) => {
      if (this.trip) { this.trip.k = 1; return; } // a press ends the camera's move
      if (this.at === 'bridge') {
        const was = this.press, r = this.el.getBoundingClientRect();
        if (was && Math.hypot(e.clientX - was.x, e.clientY - was.y) > 12) return;
        this.onBridge(this.bridge.under(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2, this.camera) ?? 'map');
        return;
      }
      if (this.controls.moved) return;
      const p = this.controls.ground(e.clientX, e.clientY);
      const hit = this.targets.map((t) => ({ t, d: t.at.distanceTo(p) })).sort((a, b) => a.d - b.d)[0];
      this.onPick(hit && hit.d < 105 ? hit.t.id : '');
    });
    this.renderer.domElement.addEventListener('pointerdown', (e) => { this.press = { x: e.clientX, y: e.clientY }; });
    this.renderer.domElement.addEventListener('pointerup', (e) => { const dx = this.press ? e.clientX - this.press.x : 0; if (this.at === 'bridge' && Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(e.clientY - this.press!.y) * 1.3) this.onFlick(dx < 0 ? 1 : -1); });
    this.el.addEventListener('pointermove', (e) => { const r = this.el.getBoundingClientRect(); this.lean.set((e.clientX - r.left) / r.width - 0.5, (e.clientY - r.top) / r.height - 0.5); });
    this.scene.add(this.table(), this.content);
    this.build();
    void Promise.all([loadFleetModels(), shipModelsReady]).then(() => { this.ready = true; this.drawn = ''; if (this.view) this.show(this.view); });
    const frame = (t: number) => { requestAnimationFrame(frame); if (this.el.isConnected) this.frame(t); };
    requestAnimationFrame(frame);
  }

  /** The bridge, in as much detail as is set. */
  private build() {
    const old = this.bridge; old?.dispose();
    const b = this.bridge = new Bridge(this.calm, graphics(), this.renderer, this.scene);
    b.onPerson = (who) => this.onBridge(who);
    this.scene.add(b.group);
    if (b.detail > 1 && !this.shade) { this.shade = new ContactShade(this.scene, this.camera, () => 1 / this.renderer.getPixelRatio(), METRE); this.shade.enabled = false; this.composer.insertPass(this.shade, 1); }
    if (!old) return;
    if (this.view) b.scene(this.view.here.at, this.view.here.ships, this.ready);
    if (this.plates) { b.tag(this.plates.tags); b.alert(this.plates.alert); b.look(this.spot); }
    b.dim(this.at === 'bridge' ? 1 : 0);
  }
  /** Draw the bridge again if it was asked for in more or less detail since. */
  refit() { if (graphics() !== this.bridge.detail) this.build(); }
  /** Nobody is looking, for a while. */
  rest() { this.bridge.rest(); }

  /** The projector: a gridded disc with ticks round its rim, and dust in the beam. */
  private table() {
    const g = new THREE.Group();
    const floor = new THREE.Mesh(new THREE.CircleGeometry(860, 96), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: clock },
      vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        uniform float uTime; varying vec2 vP;
        float line(float v, float w) { float d = abs(fract(v - 0.5) - 0.5) / fwidth(v); return 1.0 - smoothstep(0.0, w, d); }
        void main() {
          float r = length(vP), fade = 1.0 - smoothstep(300.0, 860.0, r);
          float grid = max(line(vP.x / 60.0, 1.2), line(vP.y / 60.0, 1.2)) * 0.10;
          float rings = line(r / 180.0, 1.4) * 0.16;
          float wave = exp(-pow((r - mod(uTime * 130.0, 1100.0)) / 26.0, 2.0)) * 0.10;
          gl_FragColor = vec4(vec3(0.25, 0.75, 1.0) * ((grid + rings) * fade + wave * fade + 0.018 * fade), 1.0);
        }`,
    }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -34;
    g.add(floor);
    const pos: number[] = [];
    for (let i = 0; i < 700; i++) { const a = i * 2.39996, r = 40 + 800 * Math.sqrt(i / 700); pos.push(Math.cos(a) * r, -30 + ((i * 73) % 260), Math.sin(a) * r); }
    const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const dust = new THREE.Points(geo, new THREE.PointsMaterial({ ...additive(0x6fc8ff, 0.5), size: 3, map: glowTexture() }));
    g.add(dust);
    this.spin.push({ o: dust, rate: 0.008 });
    return g;
  }

  /** Stand on the bridge, or lean in to the map. `glide`: move the camera there; otherwise cut. */
  look(at: 'bridge' | 'map', glide: boolean) {
    if (at === this.at && !this.trip) { if (!glide && at === 'map') { this.touched = false; this.size = ''; } return; }
    const from = { pos: this.camera.position.clone(), at: this.controls.target.clone(), fov: this.camera.fov };
    this.at = at;
    this.touched = false;
    this.size = '';
    this.trip = glide && !this.calm ? { from, k: 0 } : { from, k: 1 };
    this.controls.enabled = false;
    this.el.classList.toggle('on-bridge', at === 'bridge');
  }

  /** What to look at on the bridge, and what is over each head. */
  stand(v: BridgeView, tags: Tag[], alert: boolean) {
    this.spot = v; this.plates = { tags, alert };
    this.el.classList.toggle('on-spot', v !== 'all');
    this.bridge.tag(tags); this.bridge.alert(alert); this.bridge.look(v);
  }

  /** What covers the view, so the rest of it can be used. */
  clear(room: { top: number; bottom: number; right: number }) { this.room = room; }
  /** Fly in to a world, or back out to all of them (null). */
  focus(id: string | null) {
    this.el.classList.toggle('on-world', !!id);
    if (id !== this.near) { this.near = id; this.touched = false; }
  }

  show(v: MapView) {
    this.view = v;
    this.bridge.scene(v.here.at, v.here.ships, this.ready);
    // Picking a system or opening a menu redraws the screen; the holograms are rebuilt only when they change.
    const key = JSON.stringify([v, this.ready, this.tall]);
    if (key === this.drawn) return;
    this.drawn = key;
    this.content.traverse((o) => { if (o instanceof CSS2DObject) o.element.remove(); if (o.userData.own) (o as THREE.Mesh).geometry.dispose(); });
    this.content.clear();
    this.spin.length = 1; this.bob = []; this.targets = [];
    const at = new Map(v.systems.map((s) => [s.id, place(s, this.tall)]));
    for (const [a, b] of v.lanes) this.lane(at.get(a)!, at.get(b)!, 0x3f9fd8, 0.55);
    for (const [a, b] of v.next) this.lane(at.get(a)!, at.get(b)!, COLOR.raiders, 1, true);
    for (const [a, b] of v.go) this.lane(at.get(a)!, at.get(b)!, COLOR.you, 1, true);
    v.systems.forEach((s, i) => this.system(s, at.get(s.id)!, i));
  }

  private lane(a: THREE.Vector3, b: THREE.Vector3, color: number, opacity: number, arrow = false) {
    const dir = b.clone().sub(a).normalize(), p = a.clone().addScaledVector(dir, 88), q = b.clone().addScaledVector(dir, -88);
    const lift = arrow ? 46 : 0;
    const pts = new THREE.QuadraticBezierCurve3(p, p.clone().add(q).multiplyScalar(0.5).setY(lift * 2), q).getPoints(40);
    const mat = new THREE.LineDashedMaterial({ ...additive(color, opacity), dashSize: arrow ? 14 : 5, gapSize: arrow ? 9 : 7 });
    // Dashes run along the lane, toward b.
    mat.onBeforeCompile = (s) => { s.uniforms.uTime = clock; s.fragmentShader = s.fragmentShader.replace('uniform float dashSize;', 'uniform float dashSize; uniform float uTime;').replace('mod( vLineDistance, totalSize )', `mod( vLineDistance - uTime * ${arrow ? '40.0' : '7.0'} + 10000.0, totalSize )`); };
    mat.customProgramCacheKey = () => `lane-${arrow}`;
    const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat);
    l.computeLineDistances();
    l.userData.own = true;
    this.content.add(l);
    if (arrow) {
      const head = new THREE.Mesh(new THREE.ConeGeometry(9, 24, 12), holo(color, 2));
      head.position.copy(q);
      head.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), pts[40].clone().sub(pts[37]).normalize());
      head.userData.own = true;
      this.content.add(head);
    }
  }

  private system(s: MapSystem, at: THREE.Vector3, i: number) {
    const g = new THREE.Group(), color = COLOR[s.owner];
    g.position.copy(at);
    this.content.add(g);
    this.targets.push({ id: s.id, at });
    const add = (o: THREE.Object3D) => { o.userData.own = true; g.add(o); return o; };
    // The star, its glow, and planets on their orbits.
    add(new THREE.Mesh(new THREE.SphereGeometry(13, 32, 20), holo(color, 2.2)));
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), ...additive(0, 0.8), color: hot(color, 0.9) }));
    glow.scale.setScalar(74);
    g.add(glow);
    [30, 45, 62].slice(0, 2 + (i % 2)).forEach((r, k) => {
      const orbit = new THREE.Group();
      orbit.add(ring(r, color, 0.3, 0.8));
      const planet = new THREE.Mesh(new THREE.SphereGeometry(3 + ((i + k) % 3) * 1.6, 16, 12), holo(color, 1.8));
      planet.position.x = r;
      orbit.add(planet);
      orbit.rotation.y = i * 2 + k * 2.4;
      orbit.rotation.z = 0.08 * (k - 1);
      orbit.children.forEach((c) => { c.userData.own = true; });
      g.add(orbit);
      this.spin.push({ o: orbit, rate: 0.22 / (k + 1) });
    });
    const base = ring(80, s.hit ? COLOR.raiders : s.picked ? 0x7cf0c5 : s.near ? 0xffd166 : color, s.hit || s.picked ? 1 : s.near ? 0.6 : 0.22, s.hit || s.picked ? 3 : 1.5);
    base.position.y = -30;
    add(base);
    if (s.picked || s.hit) {
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(80, 80, 60, 64, 1, true), new THREE.MeshBasicMaterial({ ...additive(s.hit ? COLOR.raiders : 0x7cf0c5, 0.05), side: THREE.DoubleSide }));
      add(beam);
    }

    // Ships: yours on the near side, the enemy's on the far side, raiders above them.
    const lines = { you: 0, enemy: 0, raiders: 0 };
    for (const grp of s.groups) {
      const c = COLOR[grp.side], n = lines[grp.side]; // a second fleet or group floats above the first
      const z = (grp.side === 'you' ? 66 : grp.side === 'enemy' ? -50 : -78) - n * 12, y = (grp.side === 'raiders' ? 92 : 38) + n * 56;
      const nose = grp.side === 'you' ? 0 : Math.PI;
      if (!grp.ships) { this.unknown(g, y, z, c); continue; }
      const lens = grp.ships.map((t) => 44 + FLEET_SHIPS[t].footprint.l * 0.2);
      // A big fleet stacks in two ranks rather than spilling into the next system.
      const perRank = lens.length > 2 ? Math.ceil(lens.length / 2) : lens.length;
      for (let from = 0, rank = 0; from < lens.length; from += perRank, rank++) {
        const row = lens.slice(from, from + perRank);
        let x = -(row.reduce((a, l) => a + l + 10, -10)) / 2;
        row.forEach((l, k) => { this.floatShip(g, `fleet-${grp.ships![from + k]}`, l, c, x + l / 2 + rank * 14, y + rank * 26, z - rank * 26, nose); x += l + 10; });
      }
      grp.squadrons.forEach((t, k) => {
        const model = SQUADRONS[t].model, fx = (k - (grp.squadrons.length - 1) / 2) * 46;
        for (const [dx, dz] of [[7, 0], [-7, 10], [-7, -10]]) this.floatShip(g, model, 16, c, fx + (nose ? -dx : dx), y - 24, z + dz + (grp.side === 'you' ? 22 : 24), nose, k + lines[grp.side]);
      });
      lines[grp.side]++;
    }

    const el = document.createElement('button');
    el.className = `war-tag ${s.owner}${s.picked ? ' on' : ''}${s.hit ? ' hit' : ''}`;
    el.innerHTML = s.label;
    el.onclick = () => this.onPick(s.id);
    const tag = new CSS2DObject(el);
    // Upright, the worlds up the middle have theirs beside them, clear of the next one down.
    if (this.tall && Math.abs(at.x) < 1) { const left = s.id === 'haven'; tag.center.set(left ? 1 : 0, 0.5); tag.position.set(left ? -88 : 88, -30, 10); } else { tag.center.set(0.5, 0); tag.position.set(0, -30, 92); }
    g.add(tag);
  }

  private floatShip(g: THREE.Group, type: string, len: number, color: number, x: number, y: number, z: number, nose: number, phase = 0) {
    if (!this.ready) return;
    const o = shipHolo(type, len, color);
    o.position.set(x, y, z);
    o.rotation.y = nose;
    g.add(o);
    this.bob.push({ o, y, phase: phase + x * 0.05 });
  }

  /** Nobody has looked: a question mark where the fleet would be. */
  private unknown(g: THREE.Group, y: number, z: number, color: number) {
    const el = document.createElement('div');
    el.className = 'war-unknown';
    el.textContent = '?';
    const o = new CSS2DObject(el);
    o.position.set(0, y, z);
    const cage = new THREE.Mesh(new THREE.IcosahedronGeometry(24, 1), new THREE.MeshBasicMaterial({ ...additive(color, 0.3), wireframe: true }));
    cage.position.set(0, y, z);
    cage.userData.own = true;
    g.add(cage, o);
    this.spin.push({ o: cage, rate: 0.5 });
  }

  private get free() { const w = this.el.clientWidth || 1, h = this.el.clientHeight || 1, { top, bottom, right } = this.room; return { w, h, fw: Math.max(120, w - right), fh: Math.max(120, h - top - bottom - this.names) }; }
  /** Room under the nearest world for its name, in pixels: names keep their size however far away they are. */
  private get names() { return this.at === 'map' && !this.near ? (this.tall ? 14 : 62) : 0; }
  /** Centre the picture in what the controls leave free, by `k` of the way. */
  private centre(k: number) {
    const { w, h } = this.free, { top, bottom, right } = this.room;
    this.off.lerp(new THREE.Vector2(right / 2, (bottom + this.names - top) / 2), k);
    this.camera.aspect = w / h;
    this.camera.setViewOffset(w, h, this.off.x, this.off.y, w, h);
    const tall = w / h < 0.72;
    if (tall !== this.tall) { this.tall = tall; if (this.view) this.show(this.view); }
  }

  /** Where the camera rests, on the bridge, over the map or by a world. */
  private goal() {
    const { h, fw, fh } = this.free;
    if (this.at === 'bridge') {
      this.bridge.gather(fw / h);
      const fov = (this.spot === 'all' || this.spot === 'window') && fw / h < 1 ? 56 : 44, half = Math.tan(THREE.MathUtils.degToRad(fov / 2)), g = this.bridge.stand(this.spot, (half * fw) / h, (half * fh) / h), room = this.spot === 'all';
      g.pos.x += this.leaned.x * (room ? 260 : 40); if (room) g.pos.y -= this.leaned.y * 120;
      return { ...g, fov };
    }
    const fov = 38, half = Math.tan(THREE.MathUtils.degToRad(fov / 2)), s = this.near ? this.view?.systems.find((x) => x.id === this.near) : undefined;
    /** Far enough back for this much either side, and this much above and below. */
    const back = (x: number, y: number) => Math.max(x / (half * (fw / h)), (y * h) / (half * fh));
    if (s) { const at = place(s, this.tall).setY(18), d = back(135, 128); return { pos: at.clone().add(new THREE.Vector3(0, d * 0.5, d * 0.866)), at, fov }; }
    if (this.tall) { const d = back(265, 440); return { pos: new THREE.Vector3(0, d * 0.87, d * 0.49 + 20), at: new THREE.Vector3(0, 0, 20), fov }; }
    const d = back(530, 290);
    return { pos: new THREE.Vector3(0, d * 0.7, d * 0.714 + 40), at: new THREE.Vector3(0, 0, 40), fov };
  }

  /** The bridge's camera, and the move between it and the map. The house lights go down as the camera leans in. Over the map it eases to where it should be, until the player takes it. */
  private steer(dt: number, cut: boolean) {
    this.leaned.lerp(this.lean, 1 - Math.exp(-dt * 3));
    if (!this.trip && this.at === 'map') {
      if (this.touched) return;
      const g = this.goal(), k = cut || this.calm ? 1 : 1 - Math.exp(-dt * 4.5);
      this.camera.position.lerp(g.pos, k); this.controls.target.lerp(g.at, k);
      return;
    }
    if (this.calm) this.leaned.set(0, 0);
    const g = this.goal();
    let k = 1;
    const arrived = !!this.trip;
    if (this.trip) {
      this.trip.k = Math.min(1, this.trip.k + dt / 1.1);
      k = this.trip.k * this.trip.k * (3 - 2 * this.trip.k);
      g.pos.lerpVectors(this.trip.from.pos, g.pos, k); g.at.lerpVectors(this.trip.from.at, g.at, k);
      g.fov = THREE.MathUtils.lerp(this.trip.from.fov, g.fov, k);
      if (this.trip.k === 1) { this.trip = null; this.controls.enabled = this.at === 'map'; }
    }
    // Within the room it eases from one thing to the next.
    const ease = this.at === 'map' || this.trip || arrived || cut || this.calm ? 1 : 1 - Math.exp(-dt * 4.5);
    this.camera.position.lerp(g.pos, ease); this.controls.target.lerp(g.at, ease);
    const fov = THREE.MathUtils.lerp(this.camera.fov, g.fov, ease);
    if (this.camera.fov !== fov) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
    this.bridge.dim(this.at === 'bridge' ? k : 1 - k);
  }

  private frame(t: number) {
    const dt = Math.min(0.05, (t - this.last) / 1000);
    this.last = t;
    const w = this.el.clientWidth, h = this.el.clientHeight;
    if (!w || !h) return;
    const cut = this.size !== `${w}x${h}`;
    if (cut) {
      this.size = `${w}x${h}`;
      this.renderer.setSize(w, h);
      this.composer.setSize(w, h);
      this.labels.setSize(w, h);
    }
    if (!this.calm) {
      clock.value += dt;
      for (const s of this.spin) s.o.rotation.y += s.rate * dt;
      for (const b of this.bob) b.o.position.y = b.y + Math.sin(clock.value * 1.1 + b.phase) * 1.8;
    }
    this.centre(cut || this.calm ? 1 : 1 - Math.exp(-dt * 5));
    this.steer(dt, cut);
    this.bridge.update(dt, this.last / 1000, this.camera.position);
    this.controls.update(dt);
    // A room has bright things in it that are not lamps: only lamps should glow there.
    const room = this.bridge.lively;
    this.bloom.threshold = THREE.MathUtils.lerp(0.35, 0.82, room); this.bloom.strength = THREE.MathUtils.lerp(0.55, 0.32, room);
    if (this.shade) { this.shade.enabled = this.bridge.shaded > 0.02; this.shade.blendIntensity = this.bridge.shaded; }
    this.composer.render();
    this.labels.render(this.scene, this.camera);
  }
}

let map: WarMap | null = null;
export const warMap = () => (map ??= new WarMap());
