// The shipyard's 3D view: Haven's orbital dock, with a berth for each capital ship. No rules: it draws the berths it
// is given and reports which one was chosen. Built on first use and kept (browsers limit WebGL contexts).
import '../commandShip.css';
import { SHEET, SQUAT } from '../layout';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { FLEET_SHIPS } from '@xw/fleet';
import { loadFleetModels } from '../fleet/fleetScene';
import { cleanPass } from '../cleanPass';
import { buildShip } from '../visuals';

/** `built`: 0 to 1 while on the slip. `away`: with the fleet, so its berth is empty. `note`: its state, under the name. */
export interface Berth { key: string; typeId: string | null; name: string; note: string; built?: number; away?: boolean }

const TEAM = 0x57c7ff, GAP = 24, SCALE = 0.1;
const lengthOf = (t: string | null) => (t ? FLEET_SHIPS[t].footprint.l * SCALE : 18);

class Dock {
  readonly root = document.createElement('div');
  onPick: (key: string) => void = () => {};
  private stage: HTMLElement;
  private tags: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(42, 1, 0.5, 1500);
  private berths = new THREE.Group();
  private items: { b: Berth; x: number; tag: HTMLButtonElement; ship: THREE.Object3D | null; sparks: THREE.Object3D[] }[] = [];
  private shown = '';
  private picked: string | null = null;
  private ready = false;
  private raf = 0;
  private last = 0;
  private yaw = 0;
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
    this.root.id = 'shipyard';
    this.root.innerHTML = `<div class="ix-stage"><div class="ix-tags"></div>
        <header class="ix-head"><div><h1>Haven Shipyard</h1><p></p></div></header><p class="ix-hint">Loading the dock…</p></div>
      <aside class="ix-panel"><div class="ix-body"></div></aside>`;
    this.stage = this.root.querySelector('.ix-stage')!;
    this.tags = this.root.querySelector('.ix-tags')!;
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

    // Drag to look round the ship; a press that doesn't move is left to the tags.
    let from: number | null = null;
    const el = r.domElement;
    el.style.touchAction = 'none';
    el.onpointerdown = (e) => { from = e.clientX; el.setPointerCapture(e.pointerId); };
    el.onpointermove = (e) => { if (from === null) return; this.yaw = THREE.MathUtils.clamp(this.yaw - (e.clientX - from) * 0.005, -1.5, 0.6); from = e.clientX; };
    el.onpointerup = el.onpointercancel = () => { from = null; };
    void Promise.race([loadFleetModels(), new Promise((ok) => setTimeout(ok, 10000))]).then(() => {
      this.ready = true;
      this.root.querySelector('.ix-hint')!.textContent = 'Drag to look around';
      const now = this.items.map((x) => x.b);
      this.shown = '';
      this.show(now, this.picked);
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

  /** Which berths there are, and which is chosen (null: the whole dock). */
  show(berths: Berth[], picked: string | null) {
    if (picked !== this.picked) this.yaw = 0;
    this.picked = picked;
    const sig = JSON.stringify(berths);
    if (sig !== this.shown) { this.shown = sig; this.rebuild(berths); }
    for (const i of this.items) { i.tag.classList.toggle('on', i.b.key === picked); i.tag.setAttribute('aria-pressed', String(i.b.key === picked)); }
  }

  private rebuild(berths: Berth[]) {
    // Ship models share their geometry; only the dock's own boxes are thrown away.
    this.berths.traverse((o) => { if (o.userData.own) (o as THREE.Mesh).geometry.dispose(); });
    this.berths.clear();
    this.tags.replaceChildren();
    const xs = berths.map((_, i) => (i - (berths.length - 1) / 2) * GAP);
    if (xs.length) this.frame3d(xs);
    this.items = berths.map((b, i) => {
      const tag = document.createElement('button');
      tag.className = `ix-tag yd-tag${b.built !== undefined ? ' building' : b.away || !b.typeId ? ' empty' : ''}`;
      tag.innerHTML = `<b>${b.name}</b><small>${b.note}</small>`;
      tag.onclick = () => this.onPick(b.key);
      this.tags.append(tag);
      const sparks: THREE.Object3D[] = [];
      const ship = b.typeId && this.ready && !b.away ? this.vessel(b, xs[i], sparks) : null;
      if (ship) { ship.position.x = xs[i]; ship.rotation.y = -Math.PI / 2; this.berths.add(ship); }
      return { b, x: xs[i], tag, ship, sparks };
    });
  }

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
  sub(text: string) { this.root.querySelector('.ix-head p')!.textContent = text; }
  get body() { return this.root.querySelector<HTMLElement>('.ix-body')!; }
  close() { cancelAnimationFrame(this.raf); this.root.remove(); }

  /** Move the camera toward the chosen berth (or a view of them all) by `k` of the way. */
  private aim(k: number) {
    const w = this.stage.clientWidth || 1, h = this.stage.clientHeight || 1, sheet = matchMedia(SHEET).matches;
    this.camera.aspect = w / h;
    // On a phone the menu covers the lower half, so the ship sits in the upper half.
    if (sheet) this.camera.setViewOffset(w, h, 0, h * (matchMedia(SQUAT).matches ? 0.28 : 0.22), w, h); else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    const it = this.items.find((x) => x.b.key === this.picked), tan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * Math.min(1, w / h);
    const at = new THREE.Vector3(it?.x ?? 0, 0, it ? 0 : -8);
    const len = it ? lengthOf(it.b.typeId) : this.items.length * GAP;
    const d = (len * (it ? 0.72 : 0.6)) / tan + (it ? len * 0.2 : 10);
    const a = (it ? 0.62 : 0.25) + this.yaw;
    const pos = new THREE.Vector3(Math.sin(a) * d * 0.92, d * 0.36, Math.cos(a) * d * 0.92).add(at);
    this.pos.lerp(pos, k);
    this.at.lerp(at, k);
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.at);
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
    this.aim(1 - Math.exp(-dt * (this.calm ? 50 : 3)));
    if (!this.calm) {
      for (const [i, x] of this.items.entries()) {
        if (x.ship) x.ship.position.y = Math.sin(t / 1700 + i * 1.7) * 0.15;
        x.sparks.forEach((s, j) => { s.visible = Math.sin(t / 37 + j * 9) * Math.sin(t / 410 + j * 2.1) > 0.35; });
      }
    }
    const v = new THREE.Vector3();
    for (const x of this.items) {
      v.set(x.x, 10.5, 7).project(this.camera);
      x.tag.style.visibility = v.z < 1 && Math.abs(v.x) < 0.86 ? '' : 'hidden';
      x.tag.style.transform = `translate(${((v.x + 1) / 2) * w}px, ${((1 - v.y) / 2) * h}px) translate(-50%, -100%)`;
    }
    this.composer.render(dt);
  };
}

let made: Dock | null = null;
export const dock = () => (made ??= new Dock());
