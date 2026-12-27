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
import { Bridge } from './bridge';

export interface MapGroup { side: 'you' | 'enemy' | 'raiders'; /** Capital ships; null when nobody has looked. */ ships: string[] | null; squadrons: string[] }
export interface MapSystem { id: string; x: number; y: number; owner: 'you' | 'enemy'; known: boolean; picked: boolean; near: boolean; hit: boolean; label: string; groups: MapGroup[] }
/** `here`: the system the main fleet is at and its ships, for the bridge's window. */
export interface MapView { here: { at: string; ships: string[] }; systems: MapSystem[]; lanes: [string, string][]; /** Where each raiding group is heading. */ next: [string, string][] }

const COLOR = { you: 0x57c7ff, enemy: 0xff9f43, raiders: 0xff5a5a };
/** Map units per unit of a system's x/y. */
const K = 1.5;
const place = (s: { x: number; y: number }) => new THREE.Vector3((s.x - 360) * K, 0, (s.y - 200) * K * 1.12);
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

/** What the side panel covers of a view this wide (`.ix-panel`); on a phone it is a sheet below the map instead. */
const panelWidth = (w: number) => (w > 900 ? 420 : 0);

export class WarMap {
  readonly el = document.createElement('div');
  onPick: (id: string) => void = () => {};
  /** A press on the bridge's table. */
  onTable: () => void = () => {};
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
  private last = 0;
  private calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

  private bridge = new Bridge(this.calm);
  private at: 'bridge' | 'map' = 'map';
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
    this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(512, 512), 0.55, 0.5, 0.35));
    this.composer.addPass(new OutputPass());
    this.controls = new TableControls(this.camera, this.renderer.domElement, this.el);
    Object.assign(this.controls, { minDistance: 260, maxDistance: 2600, maxPolarAngle: 1.3, bounds: { x: 520, z: 320 } });
    this.controls.onMove = () => { this.touched = true; };
    this.renderer.domElement.addEventListener('click', (e) => {
      if (this.trip) { this.trip.k = 1; return; } // a press ends the camera's move
      if (this.at === 'bridge') { this.onTable(); return; }
      if (this.controls.moved) return;
      const p = this.controls.ground(e.clientX, e.clientY);
      const hit = this.targets.map((t) => ({ t, d: t.at.distanceTo(p) })).sort((a, b) => a.d - b.d)[0];
      if (hit && hit.d < 105) this.onPick(hit.t.id);
    });
    this.el.addEventListener('pointermove', (e) => { const r = this.el.getBoundingClientRect(); this.lean.set((e.clientX - r.left) / r.width - 0.5, (e.clientY - r.top) / r.height - 0.5); });
    this.scene.add(this.table(), this.content, this.bridge.group);
    void Promise.all([loadFleetModels(), shipModelsReady]).then(() => { this.ready = true; this.drawn = ''; if (this.view) this.show(this.view); });
    const frame = (t: number) => { requestAnimationFrame(frame); if (this.el.isConnected) this.frame(t); };
    requestAnimationFrame(frame);
  }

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

  show(v: MapView) {
    this.view = v;
    this.bridge.scene(v.here.at, v.here.ships, this.ready);
    // Picking a system or opening a menu redraws the screen; the holograms are rebuilt only when they change.
    const key = JSON.stringify([v, this.ready]);
    if (key === this.drawn) return;
    this.drawn = key;
    this.content.traverse((o) => { if (o instanceof CSS2DObject) o.element.remove(); if (o.userData.own) (o as THREE.Mesh).geometry.dispose(); });
    this.content.clear();
    this.spin.length = 1; this.bob = []; this.targets = [];
    const at = new Map(v.systems.map((s) => [s.id, place(s)]));
    for (const [a, b] of v.lanes) this.lane(at.get(a)!, at.get(b)!, 0x3f9fd8, 0.55);
    for (const [a, b] of v.next) this.lane(at.get(a)!, at.get(b)!, COLOR.raiders, 1, true);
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
    tag.center.set(0.5, 0);
    tag.position.set(0, -30, 92);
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

  /** Fit the five systems into the part of the screen the panels leave free. */
  private fit(w: number, h: number) {
    const right = panelWidth(w), wide = right > 0, up = wide ? 45 : 0;
    this.camera.aspect = w / h;
    this.camera.setViewOffset(w, h, right / 2, up, w, h);
    if (this.touched || this.trip || this.at === 'bridge') return;
    const g = this.goal(w, h);
    this.controls.target.copy(g.at);
    this.camera.position.copy(g.pos);
  }

  /** Where the camera rests, on the bridge or over the map, for a view of this size. */
  private goal(w: number, h: number) {
    const wide = panelWidth(w) > 0, free = w - panelWidth(w);
    if (this.at === 'bridge') {
      // Eye height, behind the table: back far enough to see all of it.
      const fov = free / h < 1 ? 56 : 44, half = Math.tan(THREE.MathUtils.degToRad(fov / 2)), d = Math.max(2500, 1150 / (half * (free / h)));
      return { pos: new THREE.Vector3(this.leaned.x * 260, 470 - this.leaned.y * 120, d), at: new THREE.Vector3(0, 90, -500), fov };
    }
    const fov = 38, half = Math.tan(THREE.MathUtils.degToRad(fov / 2)), d = Math.max(530 / (half * (free / h)), 330 / half * (wide ? 1.12 : 1));
    // A short view keeps room under the nearest system for its label.
    const z = h < 300 ? 75 : 0;
    return { pos: new THREE.Vector3(0, d * 0.7, d * 0.714 + z), at: new THREE.Vector3(0, 0, z), fov };
  }

  /** The bridge's camera, and the move between it and the map. The house lights go down as the camera leans in. */
  private steer(dt: number, w: number, h: number) {
    this.leaned.lerp(this.lean, 1 - Math.exp(-dt * 3));
    if (!this.trip && this.at === 'map') return;
    if (this.calm) this.leaned.set(0, 0);
    const g = this.goal(w, h);
    let k = 1;
    if (this.trip) {
      this.trip.k = Math.min(1, this.trip.k + dt / 1.1);
      k = this.trip.k * this.trip.k * (3 - 2 * this.trip.k);
      g.pos.lerpVectors(this.trip.from.pos, g.pos, k); g.at.lerpVectors(this.trip.from.at, g.at, k);
      g.fov = THREE.MathUtils.lerp(this.trip.from.fov, g.fov, k);
      if (this.trip.k === 1) { this.trip = null; this.controls.enabled = this.at === 'map'; }
    }
    this.camera.position.copy(g.pos); this.controls.target.copy(g.at);
    if (this.camera.fov !== g.fov) { this.camera.fov = g.fov; this.camera.updateProjectionMatrix(); }
    this.bridge.dim(this.at === 'bridge' ? k : 1 - k);
  }

  private frame(t: number) {
    const dt = Math.min(0.05, (t - this.last) / 1000);
    this.last = t;
    const w = this.el.clientWidth, h = this.el.clientHeight;
    if (!w || !h) return;
    if (this.size !== `${w}x${h}`) {
      this.size = `${w}x${h}`;
      this.renderer.setSize(w, h);
      this.composer.setSize(w, h);
      this.labels.setSize(w, h);
      this.fit(w, h);
    }
    if (!this.calm) {
      clock.value += dt;
      for (const s of this.spin) s.o.rotation.y += s.rate * dt;
      for (const b of this.bob) b.o.position.y = b.y + Math.sin(clock.value * 1.1 + b.phase) * 1.8;
    }
    this.steer(dt, w, h);
    this.bridge.update(dt, clock.value);
    this.controls.update(dt);
    this.composer.render();
    this.labels.render(this.scene, this.camera);
  }
}

let map: WarMap | null = null;
export const warMap = () => (map ??= new WarMap());
