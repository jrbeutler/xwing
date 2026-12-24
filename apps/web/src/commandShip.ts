// The command ship: the campaign's home screen. One fixed view into the hangar, the biggest room, where the
// squadron's ships stand on their pads (one of each hull the squadron has). The smaller rooms look onto the
// hangar through lit windows in a row above the bay door: crew quarters, the command center and the med bay.
// Clicking a ship or a window opens that room's menu, which campaign.ts fills. Loaded on demand (its own
// renderer and scene are built the first time it opens, then kept, and stop drawing while it is closed).
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { SHIP_TYPES, type HangarShip } from '@xw/engine';
import { buildShip } from './visuals';
import { shipModelsReady } from './shipAsset';
import { DeckLife, type DeckCrew, type HangarFloor, type RoomSlots } from './deckLife';
import './commandShip.css';

export type Room = 'crew' | 'med' | 'cmd' | 'bay';
const TEAM = 0x57c7ff;

export type { DeckCrew, DeckPerson } from './deckLife';
/** What the ship shows: its header, the squadron's ships, the count on each room's tag, and who is aboard (the crew quarters'
 *  pilots and the med bay's patients; absent: the rooms keep whoever they showed). */
export interface DeckView { title: string; sub: string; /** What the way out is called (default: Menu). */ back?: string; ships: HangarShip[]; badges: Partial<Record<Exclude<Room, 'bay'>, string>>; crew?: DeckCrew }
/** The rooms' menus (filled by the campaign), and the way off the ship. */
export interface DeckMenus {
  /** Fill a room's panel; `hull` is the ship type, for the hangar's pads. */
  render(room: Room, hull: string | undefined, body: HTMLElement): void;
  /** Fill the overlay drawn over the 3D view while a hangar pad is open (the ship's stats). */
  overlay?(hull: string, el: HTMLElement): void;
  back(): void;
}
/** Build the ship: its renderer, scene, rooms, walk graph and people. Only on first open (memoized below), so that
 *  importing this module has no side effects: the single-chunk artifact build inlines it into the start-up bundle. */
function build() {
  let view: DeckView = { title: '', sub: '', ships: [], badges: {} };
  let menus: DeckMenus | null = null;
  /** On the page and drawing. */
  let shown = false;

  // ---------------------------------------------------------------- renderer, camera, post

  const root = document.createElement('div');
  root.id = 'command-ship';
  root.innerHTML = `
    <div class="ix-stage"><div class="ix-tags"></div><div class="ix-over" hidden></div>
      <header class="ix-head"><div><h1></h1><p></p></div><button class="ix-back">Menu</button></header>
      <p class="ix-hint">Loading the hangar…</p>
    </div>
    <aside class="ix-panel" hidden><button class="ix-close" aria-label="Close">&times;</button><div class="ix-body"></div></aside>`;
  const stage = root.querySelector<HTMLElement>('.ix-stage')!;
  const tagsEl = root.querySelector<HTMLElement>('.ix-tags')!;
  const panel = root.querySelector<HTMLElement>('.ix-panel')!;
  const body = root.querySelector<HTMLElement>('.ix-body')!;
  const over = root.querySelector<HTMLElement>('.ix-over')!;
  const head = root.querySelector<HTMLElement>('.ix-head')!;

  const hint = root.querySelector<HTMLElement>('.ix-hint')!;
  // anything that goes wrong drawing the ship is shown on screen, so a blank view always says why
  const report = (what: unknown) => { hint.textContent = `Problem: ${what instanceof Error ? what.message : String(what)}`; hint.classList.add('bad'); };

  /** Phones and tablets: lighter shadows and a lower pixel ratio. */
  const handheld = matchMedia('(pointer: coarse)').matches || Math.min(window.screen.width, window.screen.height) < 600;
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, handheld ? 1.5 : 2));
  renderer.debug.onShaderError = () => report('a shader would not compile on this device');
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  stage.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x020308);
  scene.fog = new THREE.FogExp2(0x04070c, 0.003);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.22;
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 600);
  /** Where the camera rests, by the shape of the screen: wide, square-ish, or a phone held upright. */
  type Shape = 'wide' | 'square' | 'tall';
  const HOMES: Record<Shape, { pos: THREE.Vector3; at: THREE.Vector3; fov: number }> = {
    wide: { pos: new THREE.Vector3(0, 8, 34), at: new THREE.Vector3(0, 7, -20), fov: 50 },
    square: { pos: new THREE.Vector3(0, 10, 42), at: new THREE.Vector3(0, 6.5, -20), fov: 56 },
    tall: { pos: new THREE.Vector3(0, 12, 42), at: new THREE.Vector3(0, 6.5, -8), fov: 62 },
  };
  let shape: Shape = 'wide';
  const HOME = { pos: HOMES.wide.pos.clone(), at: HOMES.wide.at.clone() };

  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  // Clamp HDR and drop NaN/Inf before bloom (as the battle view does): on some GPUs one bad pixel otherwise
  // spreads through the bloom's downsampling until the whole frame is black.
  composer.addPass(new ShaderPass({
    uniforms: { tDiffuse: { value: null } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
      void main() { vec4 c = texture2D(tDiffuse, vUv); bool nan = !(c.r >= -1.0 && c.g >= -1.0 && c.b >= -1.0);
        gl_FragColor = vec4(nan ? vec3(0.0) : clamp(c.rgb, 0.0, 32.0), 1.0); }`,
  }));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.45, 0.4, 0.92);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  // ---------------------------------------------------------------- materials and textures

  /** A canvas texture, drawn once. */
  function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d')!);
    const t = new THREE.CanvasTexture(c);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  }
  const rand = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();

  /** Deck plating: square plates with seams, rivets and wear; the same canvas gives roughness. */
  function plating(base: string, seam: string, plates: number, wear: number) {
    const draw = (g: CanvasRenderingContext2D, rough: boolean) => {
      const S = 1024, p = S / plates;
      g.fillStyle = rough ? '#7a7a7a' : base; g.fillRect(0, 0, S, S);
      for (let i = 0; i < plates; i++) for (let j = 0; j < plates; j++) {
        const v = (rand() - 0.5) * 18;
        g.fillStyle = rough ? `rgb(${120 + v * 2},${120 + v * 2},${120 + v * 2})` : `rgba(${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${Math.abs(v) / 300})`;
        g.fillRect(i * p, j * p, p, p);
      }
      for (let k = 0; k < 2600 * wear; k++) {
        const x = rand() * S, y = rand() * S, r = rand() * 3;
        g.fillStyle = rough ? 'rgba(200,200,200,.25)' : 'rgba(0,0,0,.08)';
        g.fillRect(x, y, r * 4, r);
      }
      g.strokeStyle = rough ? '#d0d0d0' : seam; g.lineWidth = 3;
      for (let i = 0; i <= plates; i++) { g.beginPath(); g.moveTo(i * p, 0); g.lineTo(i * p, S); g.stroke(); g.beginPath(); g.moveTo(0, i * p); g.lineTo(S, i * p); g.stroke(); }
      g.fillStyle = rough ? '#999' : 'rgba(255,255,255,.14)';
      for (let i = 0; i < plates; i++) for (let j = 0; j < plates; j++) for (const [a, b] of [[8, 8], [p - 8, 8], [8, p - 8], [p - 8, p - 8]]) g.fillRect(i * p + a - 2, j * p + b - 2, 4, 4);
    };
    return { map: canvasTex(1024, 1024, (g) => draw(g, false)), rough: canvasTex(1024, 1024, (g) => draw(g, true), false) };
  }

  const deckTex = plating('#262c35', '#0d1117', 4, 1);
  deckTex.map.repeat.set(12, 10); deckTex.rough.repeat.set(12, 10);
  const deck = new THREE.MeshStandardMaterial({ map: deckTex.map, roughnessMap: deckTex.rough, roughness: 0.75, metalness: 0.7 });
  const wallTex = plating('#3a424e', '#151a22', 3, 0.6);
  const wallMat = (rx: number, ry: number) => {
    const m = wallTex.map.clone(), r = wallTex.rough.clone();
    m.repeat.set(rx, ry); r.repeat.set(rx, ry); m.needsUpdate = r.needsUpdate = true;
    return new THREE.MeshStandardMaterial({ map: m, roughnessMap: r, roughness: 0.8, metalness: 0.55 });
  };
  const steel = new THREE.MeshStandardMaterial({ color: 0x59606c, roughness: 0.45, metalness: 0.85 });
  const darkSteel = new THREE.MeshStandardMaterial({ color: 0x1b2028, roughness: 0.6, metalness: 0.8 });
  const hazard = new THREE.MeshStandardMaterial({
    map: canvasTex(256, 32, (g) => { g.fillStyle = '#e8a320'; g.fillRect(0, 0, 256, 32); g.fillStyle = '#16181c'; for (let x = -32; x < 256; x += 32) { g.beginPath(); g.moveTo(x, 32); g.lineTo(x + 16, 0); g.lineTo(x + 32, 0); g.lineTo(x + 16, 32); g.fill(); } }),
    roughness: 0.7, metalness: 0.2,
  });
  const glow = (c: number, k = 3) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k) });

  const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = scene) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    b.position.set(x, y, z); b.castShadow = b.receiveShadow = true; parent.add(b); return b;
  };
  const cyl = (r1: number, r2: number, h: number, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = scene, seg = 32) => {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg), m);
    c.position.set(x, y, z); c.castShadow = c.receiveShadow = true; parent.add(c); return c;
  };

  /** Stencilled sign text, glowing. */
  function sign(text: string, color: string, w: number, x: number, y: number, z: number, ry = 0) {
    const t = canvasTex(1024, 128, (g) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, 1024, 128);
      g.font = '700 78px "Oxanium", "Segoe UI", system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = color; g.fillText(text, 512, 68);
    });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 8), new THREE.MeshBasicMaterial({ map: t, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, color: new THREE.Color(1.6, 1.6, 1.6) }));
    m.position.set(x, y, z); m.rotation.y = ry; scene.add(m); return m;
  }

  // ---------------------------------------------------------------- the hangar shell

  const W = 24, BACK = -20, FRONT = 40, H = 27, DOOR = 19, DOOR_H = 13.5;

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W * 2, FRONT - BACK), deck);
  floor.rotation.x = -Math.PI / 2; floor.position.z = (FRONT + BACK) / 2; floor.receiveShadow = true; scene.add(floor);
  // painted lane to the bay door
  box(DOOR * 2 - 2, 0.02, 0.4, hazard, 0, 0.011, BACK + 3);
  for (const x of [-DOOR + 1, DOOR - 1]) box(0.4, 0.02, 20, glow(0xffb347, 0.9), x, 0.012, BACK + 13);

  // back wall, built around three openings: the bay door, and the crew and med bay windows; the command
  // center's window sits above the door
  const back = (x0: number, x1: number, y0: number, y1: number) =>
    box(x1 - x0, y1 - y0, 1.2, wallMat((x1 - x0) / 8, (y1 - y0) / 8), (x0 + x1) / 2, (y0 + y1) / 2, BACK);
  // all three rooms sit in a row above the bay door, which is as wide as the row
  const ROOMWIN = { x0: 11, x1: DOOR, y0: 16, y1: 22 }, CMD = { x0: -7, x1: 7, y0: 16, y1: 22 };
  back(-W, -DOOR, 0, H); back(DOOR, W, 0, H);
  back(-DOOR, DOOR, DOOR_H, ROOMWIN.y0); back(-DOOR, DOOR, ROOMWIN.y1, H);
  for (const s of [-1, 1]) back(s < 0 ? -ROOMWIN.x0 : CMD.x1, s < 0 ? -CMD.x1 : ROOMWIN.x0, ROOMWIN.y0, ROOMWIN.y1);

  // side walls and ceiling
  for (const s of [-1, 1]) {
    const sw = box(1.2, H, FRONT - BACK, wallMat((FRONT - BACK) / 8, H / 8), s * W, H / 2, (FRONT + BACK) / 2);
    sw.castShadow = false;
    for (let z = BACK + 7; z < FRONT; z += 9) {
      box(1.6, H, 1.4, steel, s * (W - 0.8), H / 2, z);
      box(0.25, 9, 0.3, glow(0x9fd8ff, 2.2), s * (W - 1.7), 6, z);
      box(1.5, 0.8, 1.6, darkSteel, s * (W - 1.2), 0.4, z);
    }
    // pipes running the length of the wall
    for (const [y, r] of [[10.5, 0.35], [11.4, 0.22], [12.1, 0.22]] as const) {
      const p = cyl(r, r, FRONT - BACK, steel, s * (W - 1.6), y, (FRONT + BACK) / 2, scene, 16);
      p.rotation.x = Math.PI / 2;
    }
  }
  const ceil = box(W * 2, 1, FRONT - BACK, wallMat(8, 8), 0, H, (FRONT + BACK) / 2);
  ceil.castShadow = false;
  for (let z = BACK + 12; z < FRONT; z += 8) {
    box(W * 2, 1.6, 1.2, darkSteel, 0, H - 1.2, z);
    for (const x of [-14, 0, 14]) box(9, 0.18, 0.7, glow(0xdfeaff, 1.7), x, H - 2.1, z);
  }
  // door frame: heavy pillars with beacon lights
  for (const s of [-1, 1]) {
    box(2.4, DOOR_H + 1, 2.4, steel, s * (DOOR + 0.6), (DOOR_H + 1) / 2, BACK + 0.8);
    for (let y = 1.5; y < DOOR_H; y += 2.4) box(0.3, 0.9, 0.2, glow(0xffb347, 2.5), s * (DOOR - 0.5), y, BACK + 2.05);
  }
  box(DOOR * 2 + 3.6, 1.6, 2.4, steel, 0, DOOR_H + 0.4, BACK + 0.8);
  box(DOOR * 2 - 1, 0.2, 0.2, glow(0x57c7ff, 2), 0, DOOR_H - 0.45, BACK + 2.05);

  // one catwalk under all three windows
  const walk = new THREE.Group(); scene.add(walk);
  {
    const len = DOOR * 2 + 2, y = ROOMWIN.y0;
    box(len, 0.35, 3.2, darkSteel, 0, y - 0.7, BACK + 1.8, walk);
    for (let x = -len / 2 + 0.6; x <= len / 2 - 0.6; x += 1.6) cyl(0.05, 0.05, 1.1, steel, x, y, BACK + 3.3, walk, 8);
    const rail = cyl(0.07, 0.07, len - 0.6, steel, 0, y + 0.55, BACK + 3.3, walk, 8); rail.rotation.z = Math.PI / 2;
    box(len - 0.6, 0.06, 0.06, glow(0x57c7ff, 2.2), 0, y - 0.5, BACK + 3.4, walk);
  }

  // ---------------------------------------------------------------- space beyond the bay door

  const space = new THREE.Group(); scene.add(space);
  {
    const n = 2500, p = new Float32Array(n * 3), c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      p.set([(rand() - 0.5) * 700, (rand() - 0.2) * 400, -150 - rand() * 250], i * 3);
      const k = 0.6 + rand() * 0.9, warm = rand() < 0.25;
      c.set([k * (warm ? 1.2 : 0.85), k, k * (warm ? 0.8 : 1.25)], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    space.add(new THREE.Points(g, new THREE.PointsMaterial({ size: 1.1, vertexColors: true, sizeAttenuation: true, fog: false })));
    // nebula: soft additive clouds
    const neb = canvasTex(512, 512, (g) => {
      for (let i = 0; i < 40; i++) {
        const x = 120 + rand() * 280, y = 140 + rand() * 230, r = 60 + rand() * 140;
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        const hue = rand() < 0.5 ? '90,70,200' : '40,140,220';
        gr.addColorStop(0, `rgba(${hue},.10)`); gr.addColorStop(1, `rgba(${hue},0)`);
        g.fillStyle = gr; g.fillRect(0, 0, 512, 512);
      }
    });
    const nm = new THREE.Mesh(new THREE.PlaneGeometry(520, 520), new THREE.MeshBasicMaterial({ map: neb, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    nm.position.set(-60, 40, -380); space.add(nm);
    // a planet with an atmosphere rim, lit from the left
    const planet = new THREE.Mesh(new THREE.SphereGeometry(60, 96, 64), new THREE.ShaderMaterial({
      fog: false,
      uniforms: { sun: { value: new THREE.Vector3(-0.8, 0.35, 0.5).normalize() } },
      vertexShader: `varying vec3 vN; varying vec3 vP; varying vec3 vV;
        void main(){ vN = normalize(normalMatrix*normal); vP = position; vec4 mv = modelViewMatrix*vec4(position,1.); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
      fragmentShader: `uniform vec3 sun; varying vec3 vN; varying vec3 vP; varying vec3 vV;
        float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719)))*43758.5453); }
        float n(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
          return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),
                     mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
        void main(){
          vec3 p = vP/60.;
          float b = n(vec3(p.x*2., p.y*9. + n(p*4.)*2.5, p.z*2.))*.65 + n(p*10.)*.35;
          vec3 col = mix(vec3(.10,.17,.30), vec3(.55,.42,.32), smoothstep(.35,.75,b));
          col = mix(col, vec3(.85,.80,.72), smoothstep(.78,.95,b));
          vec3 sv = normalize((viewMatrix*vec4(sun,0.)).xyz);
          float l = clamp(dot(vN, sv), 0., 1.);
          float rim = pow(1. - max(dot(vN, vV), 0.), 3.);
          gl_FragColor = vec4(col*(l*1.25 + .02) + vec3(.35,.6,1.)*rim*(l*1.6+.08), 1.);
        }`,
    }));
    planet.position.set(30, -32, -230); space.add(planet);
    // the force field across the door
    const field = new THREE.Mesh(new THREE.PlaneGeometry(DOOR * 2, DOOR_H), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { t: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `uniform float t; varying vec2 vUv;
        void main(){ float e = pow(max(abs(vUv.x-.5), abs(vUv.y-.5))*2., 6.);
          float s = .5+.5*sin(vUv.y*260. - t*2.); float w = .5+.5*sin(vUv.x*8. + vUv.y*5. + t*.7);
          gl_FragColor = vec4(vec3(.25,.6,1.)*(.015 + e*.3 + s*.008 + w*.012), 1.); }`,
    }));
    field.position.set(0, DOOR_H / 2, BACK - 0.3); scene.add(field);
    space.userData.field = field;
  }

  // ---------------------------------------------------------------- lights

  scene.add(new THREE.HemisphereLight(0x9ab4dc, 0x0a0c10, 0.35));
  const spaceLight = new THREE.DirectionalLight(0x8fb8ff, 0.9);
  spaceLight.position.set(-20, 30, -60); scene.add(spaceLight);
  for (const z of [BACK + 12, 20]) {
    const l = new THREE.PointLight(0xcfe0ff, 60, 50, 1.6);
    l.position.set(0, H - 4, z); scene.add(l);
  }

  // a soft cone of light under a spotlight
  const coneMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { c: { value: new THREE.Color(0xbcd7ff) } },
    vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main(){ vUv = uv; vN = normalize(normalMatrix*normal); vec4 mv = modelViewMatrix*vec4(position,1.); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform vec3 c; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main(){ float f = pow(abs(dot(vN, vV)), 2.5); gl_FragColor = vec4(c*f*pow(vUv.y, 1.6)*(1. - smoothstep(.55, .95, vUv.y))*.06, 1.); }`,
  });

  // ---------------------------------------------------------------- the rooms behind the windows

  interface Pickable { room: Room; hull?: string; anchor: THREE.Vector3; label: string; lift: () => void; drop: () => void; hit: THREE.Object3D[] }
  /** The rooms' windows, then the ships' pads. */
  const pickables: Pickable[] = [];
  /** Each room's group (its floor at y = 0, the window at z = 0, the back wall at z = -7). */
  const roomGroups: Partial<Record<Room, THREE.Group>> = {};

  function roomBehind(room: Room, win: { x0: number; x1: number; y0: number; y1: number }, light: number, label: string, dress: (g: THREE.Group, w: number, h: number) => void) {
    const w = win.x1 - win.x0, h = win.y1 - win.y0, d = 7;
    const g = new THREE.Group(); g.position.set((win.x0 + win.x1) / 2, win.y0, BACK - 0.6); scene.add(g);
    roomGroups[room] = g;
    const shell = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color: 0x1c222b, roughness: 0.8, metalness: 0.3, side: THREE.BackSide }));
    shell.position.set(0, h / 2, -d / 2); shell.receiveShadow = true; g.add(shell);
    const inner = new THREE.PointLight(light, 30, 14, 1.4); inner.position.set(0, h - 1, -d / 2 + 1); g.add(inner);
    box(w - 0.4, 0.12, 0.3, glow(light, 2.5), 0, h - 0.25, -d + 0.3, g);
    dress(g, w, h);
    // glass and a frame
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ color: 0x0c1824, metalness: 0, roughness: 0.1, transparent: true, opacity: 0.08, envMapIntensity: 0.15, depthWrite: false }));
    glass.position.set(0, h / 2, 0.1); g.add(glass);
    const frameM = steel;
    box(w + 0.8, 0.5, 0.8, frameM, 0, -0.1, 0.4, g); box(w + 0.8, 0.5, 0.8, frameM, 0, h + 0.1, 0.4, g);
    box(0.5, h, 0.8, frameM, -w / 2 - 0.15, h / 2, 0.4, g); box(0.5, h, 0.8, frameM, w / 2 + 0.15, h / 2, 0.4, g);
    for (let x = -w / 2 + w / 3; x < w / 2 - 0.1; x += w / 3) box(0.15, h, 0.2, frameM, x, h / 2, 0.15, g);
    const edge = box(w + 0.6, 0.08, 0.1, glow(light, 1.2), 0, -0.38, 0.82, g);
    pickables.push({
      room, label, hit: [glass], anchor: new THREE.Vector3(g.position.x, win.y1 + 1.6, BACK + 1),
      lift: () => { (edge.material as THREE.MeshBasicMaterial).color.set(light).multiplyScalar(2.5); inner.intensity = 42; },
      drop: () => { (edge.material as THREE.MeshBasicMaterial).color.set(light).multiplyScalar(1.2); inner.intensity = 30; },
    });
  }

  /** Simple stand-in people, shown only if the crew models fail to load (deckLife.ts fills the rooms). */
  const standIns: THREE.Object3D[] = [];
  const figure = (g: THREE.Group, x: number, y: number, z: number, c: number, ry = 0) => {
    const f = new THREE.Group(); f.position.set(x, y, z); f.rotation.y = ry; f.visible = false; standIns.push(f); g.add(f);
    const suit = new THREE.MeshStandardMaterial({ color: c, roughness: 0.7 });
    cyl(0.26, 0.3, 1.1, suit, 0, 0.55, 0, f, 12);
    cyl(0.14, 0.14, 0.2, suit, 0, 1.18, 0, f, 10);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.21, 16, 12), new THREE.MeshStandardMaterial({ color: 0xc9a88c, roughness: 0.6 }));
    head.position.y = 1.42; f.add(head);
    return f;
  };
  const screen = (g: THREE.Group, w: number, h: number, x: number, y: number, z: number, c: number, ry = 0) => {
    const s = new THREE.Mesh(new THREE.PlaneGeometry(w, h), glow(c, 1.6)); s.position.set(x, y, z); s.rotation.y = ry; g.add(s); return s;
  };

  // where the rooms' furniture stands (room coordinates), shared with the people placed in it below
  const BUNK_X = [-3.25, -1.6], BUNK_Z = -5.3, BED_X = [-3.0, -1.35], BED_Z = -3.6, POD_X = [2.5, 0.5], POD_Z = -4.8;
  roomBehind('crew', { x0: -ROOMWIN.x1, x1: -ROOMWIN.x0, y0: ROOMWIN.y0, y1: ROOMWIN.y1 }, 0xffc488, 'Crew quarters', (g, w) => {
    // two bunk beds against the back wall, head to the wall (real size: 2 m mattresses, the lower one at 0.65 m)
    const sheets = [0x3d5a78, 0x6a3f4c].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9 }));
    const pillow = new THREE.MeshStandardMaterial({ color: 0xd9dde2, roughness: 0.9 });
    for (const x of BUNK_X) {
      for (const [k, y] of [0.45, 1.8].entries()) {
        box(1, 0.12, 2.1, steel, x, y, BUNK_Z, g);
        box(0.92, 0.14, 2, sheets[k], x, y + 0.13, BUNK_Z, g);
        box(0.6, 0.08, 0.35, pillow, x, y + 0.24, BUNK_Z - 0.78, g);
      }
      for (const sx of [-0.47, 0.47]) for (const sz of [-1.02, 1.02]) box(0.06, 2.25, 0.06, steel, x + sx, 1.12, BUNK_Z + sz, g);
      box(1, 0.05, 0.05, steel, x, 2.25, BUNK_Z + 1.02, g); // the upper bunk's rail
    }
    for (let i = 0; i < 5; i++) box(0.75, 2.6, 0.6, new THREE.MeshStandardMaterial({ color: 0x40566a, roughness: 0.5, metalness: 0.6 }), 0.5 + i * 0.8, 1.3, -6.6, g);
    box(2.4, 0.1, 1.3, steel, 1.5, 1, -2.4, g); cyl(0.12, 0.12, 1, darkSteel, 1.5, 0.5, -2.4, g);
    figure(g, 0.8, 0, -1.6, 0x4f86ad, Math.PI * 0.9); figure(g, 2.3, 0, -1.7, 0xa9693e, -Math.PI * 0.9);
    screen(g, 2.2, 1.2, w / 2 - 0.05, 3, -3.5, 0xffb36b, -Math.PI / 2);
  });
  roomBehind('med', { x0: ROOMWIN.x0, x1: ROOMWIN.x1, y0: ROOMWIN.y0, y1: ROOMWIN.y1 }, 0xbff6ff, 'Med bay', (g, w) => {
    const tube = new THREE.MeshStandardMaterial({ color: 0x9ff5ea, transparent: true, opacity: 0.3, roughness: 0.05, metalness: 0.2 });
    // bacta pods: the fluid glows but is see-through, so a patient standing in one shows
    const fluid = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x37d8c2).multiplyScalar(0.55), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    for (const x of POD_X) {
      cyl(0.85, 0.95, 0.4, steel, x, 0.2, POD_Z, g); cyl(0.8, 0.8, 3.4, tube, x, 2.1, POD_Z, g); cyl(0.85, 0.85, 0.3, steel, x, 3.95, POD_Z, g);
      cyl(0.6, 0.6, 3.2, fluid, x, 2.1, POD_Z, g).castShadow = false;
    }
    figure(g, POD_X[0], 0.4, POD_Z, 0xdfe6ee);
    // two beds (0.95 x 2.1 m, mattress top at 0.64 m) with a headboard and a monitor
    const sheet = new THREE.MeshStandardMaterial({ color: 0xeef2f7, roughness: 0.9 });
    for (const x of BED_X) {
      box(0.95, 0.5, 2.1, steel, x, 0.25, BED_Z, g);
      box(0.9, 0.14, 2, sheet, x, 0.57, BED_Z, g);
      box(0.6, 0.08, 0.35, sheet, x, 0.68, BED_Z - 0.8, g);
      box(0.95, 1.3, 0.06, darkSteel, x, 0.65, BED_Z - 1.08, g);
      screen(g, 0.5, 0.3, x, 1.05, BED_Z - 1.04, 0x6ff0d8);
    }
    screen(g, 1.4, 0.9, -w / 2 + 2.6, 2.6, -6.9, 0x6ff0d8);
    screen(g, 0.9, 0.9, -w / 2 + 0.6, 3.3, -6.9, 0xff5d5d);
  });
  roomBehind('cmd', CMD, 0x4fe3d0, 'Command center', (g, w, h) => {
    cyl(1.7, 1.9, 1, darkSteel, 0, 0.5, -3.6, g); const holo = cyl(1.6, 1.6, 0.05, glow(0x4fe3d0, 2), 0, 1.03, -3.6, g);
    const map = new THREE.Group(); map.position.set(0, 2, -3.6); g.add(map);
    const hm = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x4fe3d0).multiplyScalar(1.8), wireframe: true, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false });
    map.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.55, 2), hm));
    for (const r of [1, 1.35]) { const t = new THREE.Mesh(new THREE.TorusGeometry(r, 0.02, 6, 64), hm); t.rotation.x = Math.PI / 2 + (r - 1.2); map.add(t); }
    holo.userData.map = map; scene.userData.holo = map;
    for (const x of [-w / 2 + 2, -w / 2 + 4.5, w / 2 - 4.5, w / 2 - 2]) { box(2, 1, 0.9, darkSteel, x, 0.5, -6.2, g); screen(g, 1.8, 1, x, 1.6, -6.55, x < 0 ? 0x4fe3d0 : 0x57c7ff); }
    screen(g, 6, 2.4, 0, h - 2, -6.95, 0x245c8a);
    figure(g, -3, 0, -5.4, 0x4f86ad); figure(g, 4, 0, -5.4, 0x5f9a62); figure(g, 0.4, 0, -1.8, 0xe0e6ef, Math.PI);
  });
  sign('CREW QUARTERS', '#ffc488', 8, -(ROOMWIN.x0 + ROOMWIN.x1) / 2, ROOMWIN.y1 + 0.9, BACK + 0.65);
  sign('MED BAY', '#bff6ff', 6, (ROOMWIN.x0 + ROOMWIN.x1) / 2, ROOMWIN.y1 + 0.9, BACK + 0.65);
  sign('COMMAND', '#4fe3d0', 7, 0, CMD.y1 + 1, BACK + 0.65);
  sign('BAY 1', '#57c7ff', 5, 0, DOOR_H + 0.45, BACK + 2.05);

  // ---------------------------------------------------------------- props on the deck

  {
    const crate = new THREE.MeshStandardMaterial({
      map: canvasTex(256, 256, (g) => {
        g.fillStyle = '#4a4f3e'; g.fillRect(0, 0, 256, 256); g.strokeStyle = '#2b2e24'; g.lineWidth = 10; g.strokeRect(6, 6, 244, 244);
        g.fillStyle = 'rgba(230,230,210,.6)'; g.font = '700 38px sans-serif'; g.fillText('SUPPLY', 58, 140);
      }), roughness: 0.85, metalness: 0.2,
    });
    const stack = (x: number, z: number, n: number, r = 0) => { for (let i = 0; i < n; i++) box(2, 2, 2, crate, x + (i === 2 ? 1 : 0), 1 + (i === 2 ? 2 : 0), z + (i === 1 ? 2.1 : 0), scene).rotation.y = r; };
    stack(-W + 3.5, -12, 3); stack(W - 4.5, 16, 2, 0.1); stack(-W + 3, 22, 2);
    for (const [x, z] of [[W - 7, -9], [W - 5.4, -9]]) { cyl(0.8, 0.8, 3.2, new THREE.MeshStandardMaterial({ color: 0x8c2f2a, roughness: 0.5, metalness: 0.5 }), x, 1.6, z); cyl(0.3, 0.3, 0.4, steel, x, 3.4, z); }
    // a fuel line snaking from the wall
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(-W + 1, 0.2, 26), new THREE.Vector3(-W + 5, 0.2, 27), new THREE.Vector3(-W + 8, 0.2, 24), new THREE.Vector3(-W + 9, 0.4, 21)]);
    scene.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 40, 0.18, 10), new THREE.MeshStandardMaterial({ color: 0x1a1c20, roughness: 0.6 })));
  }

  // ---------------------------------------------------------------- ships on their pads

  const shipGroups: { model: THREE.Object3D; y: number; phase: number }[] = [];
  /** Each hull's bay (pad, light, ship) and its label, moved as one when the screen changes shape. */
  const bays: { group: THREE.Group; holder: THREE.Object3D; pick: Pickable }[] = [];
  const R_PAD = 5.6;

  /** Where the pads go: a row across a wide screen; two rows, staggered, on a phone held upright. */
  function padSpots(n: number, s: Shape): [number, number][] {
    if (s === 'tall') return n === 1 ? [[0, 8]] : n === 2 ? [[0, 2], [0, 15]] : n === 3 ? [[-6, 2], [6, 2], [0, 15]] : [[-6, 1], [6, 1], [-6, 14], [6, 14]];
    return n === 1 ? [[0, 9]] : n === 2 ? [[-7, 9], [7, 9]] : n === 3 ? [[-12, 9], [0, 9], [12, 9]] : [[-16.5, 9], [-5.5, 9], [5.5, 9], [16.5, 9]];
  }
  function layoutBays() {
    const spots = padSpots(bays.length, shape).slice(0, bays.length);
    // the wide view's bottom edge meets the floor at z ≈ 17.6: walkers stay behind it, feet and all
    life.setPads(spots, shape === 'wide' ? 15.5 : 24);
    bays.forEach((b, i) => {
      const [x, z] = spots[i];
      b.group.position.set(x, 0, z);
      b.holder.rotation.y = -Math.PI / 2 + (x === 0 ? 0.6 : x < 0 ? 0.85 : -0.85);
      b.pick.anchor.set(x, 0.3, z + R_PAD + 0.4);
    });
  }

  /** Put one ship of each hull on a pad (at most four), replacing whatever stood there. */
  function placeShips(hulls: string[]) {
    for (const b of bays) { scene.remove(b.group); pickables.splice(pickables.indexOf(b.pick), 1); }
    bays.length = 0; shipGroups.length = 0;
    if (open?.room === 'bay') closeRoom();
    hulls.forEach((hull, i) => {
    const bay = new THREE.Group(); scene.add(bay);
    const pad = new THREE.Group(); bay.add(pad);
    cyl(R_PAD, R_PAD + 0.3, 0.3, darkSteel, 0, 0.15, 0, pad, 64);
    cyl(R_PAD - 1, R_PAD - 1, 0.04, steel, 0, 0.32, 0, pad, 64);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(R_PAD - 0.3, 0.07, 8, 96), glow(TEAM, 1.2)); ring.rotation.x = Math.PI / 2; ring.position.y = 0.32; pad.add(ring);
    for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; box(0.6, 0.06, 0.25, glow(0xffb347, 1.6), Math.cos(a) * (R_PAD - 0.7), 0.33, Math.sin(a) * (R_PAD - 0.7), pad).rotation.y = -a; }
    // docking cradle: two arms that hold the ship
    for (const s of [-1, 1]) { box(0.6, 1.8, 0.6, steel, s * 1.6, 1.2, 0, pad); box(0.5, 0.3, 1.8, darkSteel, s * 1.6, 2.1, 0, pad); }
    // the overhead light
    const spot = new THREE.SpotLight(0xe8f1ff, 420, 40, 0.42, 0.55, 1.4);
    spot.position.set(0, H - 2.5, 2); spot.target.position.set(0, 0, 0);
    spot.castShadow = true; spot.shadow.mapSize.setScalar(handheld ? 512 : 1024); spot.shadow.bias = -0.0004; spot.shadow.radius = 4;
    bay.add(spot, spot.target);
    box(2, 0.6, 2, darkSteel, 0, H - 2.4, 2, bay);
    cyl(0.8, 0.8, 0.05, glow(0xe8f1ff, 3), 0, H - 2.72, 2, bay);
    const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.8, R_PAD + 3, H - 3, 48, 1, true), coneMat);
    cone.position.set(0, (H - 3) / 2, 1.4); bay.add(cone);

    const { model } = buildShip(hull, TEAM, 'blue');
    model.traverse((o) => {
      const m = o as THREE.Mesh;
      if ((o as THREE.Sprite).isSprite) { o.visible = false; return; }
      if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; }
    });
    const holder = new THREE.Group(); holder.add(model);
    // scale to a hangar size from the hull's real length
    const box3 = new THREE.Box3();
    model.updateMatrixWorld(true);
    model.traverse((o) => { if ((o as THREE.Mesh).isMesh) box3.expandByObject(o); });
    const size = box3.getSize(new THREE.Vector3()), centre = box3.getCenter(new THREE.Vector3());
    const length = THREE.MathUtils.clamp(SHIP_TYPES[hull].lengthM * 0.7, 7.5, 11);
    const k = length / Math.max(size.x, 0.001);
    model.position.copy(centre).multiplyScalar(-k); model.scale.setScalar(k);
    const lift = 2.3 + size.y * k / 2;
    holder.position.set(0, lift, 0);
    bay.add(holder);
    shipGroups.push({ model: holder, y: lift, phase: i * 1.7 });

    const meshes: THREE.Object3D[] = [];
    holder.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o); });
    meshes.push(pad.children[0]);
    const pick: Pickable = {
      room: 'bay', hull, hit: meshes, label: SHIP_TYPES[hull].name,
      anchor: new THREE.Vector3(),
      lift: () => { (ring.material as THREE.MeshBasicMaterial).color.set(TEAM).multiplyScalar(2); spot.intensity = 470; },
      drop: () => { (ring.material as THREE.MeshBasicMaterial).color.set(TEAM).multiplyScalar(1.2); spot.intensity = 420; },
    };
    pickables.push(pick);
    bays.push({ group: bay, holder, pick });
    });
    layoutBays();
    placeTags();
  }
  /** The hulls on the pads now. */
  let padHulls = '';

  // ---------------------------------------------------------------- labels, hover and click

  /** Room names that fit three across an upright phone. */
  const SHORT: Partial<Record<Room, string>> = { crew: 'Crew', med: 'Med bay', cmd: 'Command' };
  let tagEls: HTMLElement[] = [];
  /** A tag's count: how many ships of the hull (two or more), or the room's own (pilots to train, in the med bay...). */
  function badgeOf(p: Pickable) {
    if (p.room !== 'bay') return p.room in view.badges ? esc(view.badges[p.room as Exclude<Room, 'bay'>] ?? '') : '';
    const n = view.ships.filter((s) => s.hull === p.hull).length;
    return n > 1 ? `&times;${n}` : '';
  }
  function placeTags() {
    tagsEl.innerHTML = pickables.map((p, i) => {
      const badge = badgeOf(p);
      return `<button class="ix-tag${p.room === 'bay' ? ' ship' : ''}${badge ? '' : ' solo'}" data-i="${i}"><b><span class="lg">${esc(p.label)}</span>${SHORT[p.room] && p.room !== 'bay' ? `<span class="sm">${SHORT[p.room]}</span>` : ''}</b>${badge ? `<i>${badge}</i>` : ''}</button>`;
    }).join('');
    tagEls = Array.from(tagsEl.children) as HTMLElement[];
  }

  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
  let hover: Pickable | null = null, open: Pickable | null = null;
  function pickAt(cx: number, cy: number): Pickable | null {
    const r = renderer.domElement.getBoundingClientRect();
    mouse.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(mouse, camera);
    let best: { p: Pickable; d: number } | null = null;
    for (const p of pickables) {
      const hit = ray.intersectObjects(p.hit, false)[0];
      if (hit && (!best || hit.distance < best.d)) best = { p, d: hit.distance };
    }
    return best?.p ?? null;
  }
  function setHover(p: Pickable | null) {
    if (p === hover) return;
    hover?.drop(); hover = p; hover?.lift(); if (open && open !== hover) open.lift();
    renderer.domElement.style.cursor = p ? 'pointer' : 'default';
  }
  const look = new THREE.Vector2();
  renderer.domElement.addEventListener('pointermove', (e) => {
    setHover(pickAt(e.clientX, e.clientY));
    const r = stage.getBoundingClientRect();
    look.set((e.clientX - r.left) / r.width - 0.5, (e.clientY - r.top) / r.height - 0.5);
  });
  renderer.domElement.addEventListener('pointerleave', () => { setHover(null); look.set(0, 0); });
  renderer.domElement.addEventListener('click', (e) => { const p = pickAt(e.clientX, e.clientY); if (p) openRoom(p); });
  tagsEl.addEventListener('click', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-i]'); if (b) openRoom(pickables[+b.dataset.i!]); });
  tagsEl.addEventListener('pointerover', (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-i]'); setHover(b ? pickables[+b.dataset.i!] : null); });
  root.querySelector('.ix-close')!.addEventListener('click', () => closeRoom());
  root.querySelector('.ix-back')!.addEventListener('click', () => { const m = menus; closeCommandShip(); m?.back(); });
  addEventListener('keydown', (e) => { if (shown && e.key === 'Escape' && !document.querySelector('dialog[open]')) closeRoom(); });

  // the camera eases toward whatever is open, and leans a little with the pointer
  const camAt = HOME.at.clone(), camPos = HOME.pos.clone();
  const goal = { pos: HOME.pos.clone(), at: HOME.at.clone() };
  // dev builds: screenshot scripts look closer through window.__deck (see tools/characters/out)
  if (import.meta.env.DEV) (window as unknown as { __deck?: unknown }).__deck = { life: () => life, renderer, scene, camera, goal, camPos, camAt, debug: () => life.debug(), ships: (hulls: string[]) => { padHulls = hulls.join(); placeShips(hulls); } };
  function openRoom(p: Pickable) {
    open?.drop(); open = p; p.lift();
    const a = p.anchor;
    const tall = shape === 'tall';
    if (p.room === 'bay') {
      const c = new THREE.Vector3(a.x, 0, a.z - R_PAD - 0.4);
      if (tall) { goal.at.set(c.x, -4, c.z + 5); goal.pos.set(c.x * 0.6, 14, c.z + 19); }
      else { goal.at.set(c.x + 3.5, 2.5, c.z - 1); goal.pos.set(c.x * 0.8 + 2, 7, c.z + 17); }
    } else if (tall) { goal.at.set(a.x, a.y - 10, BACK); goal.pos.set(a.x * 0.9, a.y - 2, BACK + 22); }
    else { goal.at.set(a.x, a.y - 3, BACK); goal.pos.set(a.x * 0.8, a.y + 0.5, BACK + 22); }
    panel.hidden = false; root.classList.add('open');
    fill();
  }
  /** Draw the open room's menu again (after something in it changed), keeping its scroll. */
  function fill() {
    if (!open || !menus) return;
    const y = panel.scrollTop;
    body.innerHTML = '';
    menus.render(open.room, open.hull, body);
    panel.scrollTop = y;
    fillOverlay();
  }
  /** The open pad's overlay sits over the 3D view, just under the header. */
  function fillOverlay() {
    const on = !!(open && open.room === 'bay' && open.hull && menus?.overlay);
    over.hidden = !on;
    if (!on) { over.innerHTML = ''; return; }
    over.innerHTML = '';
    menus!.overlay!(open!.hull!, over);
    placeOverlay();
  }
  /** The overlay sits at the bottom of the 3D view: just above the phone's sheet, or the screen's bottom edge beside the side panel. */
  function placeOverlay() {
    if (over.hidden) return;
    const sheet = matchMedia('(max-width: 760px)').matches;
    over.style.bottom = `${sheet ? panel.offsetHeight + 10 : 16}px`;
  }
  new ResizeObserver(placeOverlay).observe(panel);
  function closeRoom() {
    open?.drop(); open = null; panel.hidden = true; root.classList.remove('open');
    over.hidden = true; over.innerHTML = '';
    goal.pos.copy(HOME.pos); goal.at.copy(HOME.at);
  }

  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

  // ---------------------------------------------------------------- frame loop

  function resize() {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return; // not on the page
    renderer.setSize(w, h, false); composer.setSize(w, h); bloom.setSize(w, h);
    camera.aspect = w / h;
    const next: Shape = w / h < 0.8 ? 'tall' : w / h < 1.25 ? 'square' : 'wide';
    if (next !== shape) {
      shape = next;
      HOME.pos.copy(HOMES[shape].pos); HOME.at.copy(HOMES[shape].at);
      layoutBays();
      if (open) openRoom(open); else { goal.pos.copy(HOME.pos); goal.at.copy(HOME.at); }
    }
    camera.fov = HOMES[shape].fov;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(stage);

  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---------------------------------------------------------------- people and droids

  /** Where everyone stands in the rooms (room coordinates; `face` turns a model that faces +Z, toward the window). */
  const ROOM_SLOTS: RoomSlots = {
    crew: {
      group: roomGroups.crew!,
      stand: [{ x: -0.05, y: 0, z: -2.4, face: Math.PI / 2 }, { x: 3.05, y: 0, z: -2.35, face: -Math.PI / 2 }],
      rest: [{ x: BUNK_X[1], y: 0.65, z: BUNK_Z + 0.05, face: 0 }],
    },
    med: {
      group: roomGroups.med!,
      beds: [{ x: BED_X[1], y: 0.64, z: BED_Z + 0.05, face: 0 }, { x: BED_X[0], y: 0.64, z: BED_Z + 0.05, face: 0 }],
      pod: [{ x: POD_X[0], y: 0.4, z: POD_Z, face: 0 }],
      medic: { x: -0.45, y: 0, z: -3.2, face: -Math.PI / 2 },
      droid: { x: (BED_X[0] + BED_X[1]) / 2, y: 0, z: BED_Z + 1.55, face: Math.PI },
    },
    cmd: {
      group: roomGroups.cmd!,
      crew: [
        { x: -2.5, y: 0, z: -5.3, face: Math.PI },
        { x: -2.2, y: 0, z: -3.0, face: Math.atan2(2.2, -0.6) },
        { x: 2.2, y: 0, z: -3.2, face: Math.atan2(-2.2, -0.4) },
      ],
    },
  };
  /** The hangar floor people and droids may walk: clear of the walls, door, crates, tanks and fuel line (the pads come from layoutBays). */
  const FLOOR: HangarFloor = {
    bounds: { x0: -W + 3, x1: W - 3, z0: BACK + 4, z1: 24 },
    blocks: [
      { x0: -W + 2.5, z0: -13, x1: -W + 5.5, z1: -8.9 }, // crates
      { x0: W - 5.7, z0: 14.8, x1: W - 3.3, z1: 19.3 },
      { x0: -W + 2, z0: 21, x1: -W + 4, z1: 25.1 },
      { x0: W - 7.8, z0: -9.8, x1: W - 4.6, z1: -8.2 }, // tanks
      { x0: -W, z0: 20.6, x1: -W + 9.4, z1: 27.4 }, // fuel line
    ],
    crates: [
      { x: -W + 6.4, z: -10.5, face: Math.PI }, { x: W - 6.6, z: 17, face: 0 }, { x: W - 4.5, z: 13.6, face: Math.PI / 2 }, { x: -W + 10.4, z: 22.6, face: Math.PI }, { x: W - 8.8, z: -9, face: 0 },
    ],
  };
  const life: DeckLife = new DeckLife({
    scene, rooms: ROOM_SLOTS, floor: FLOOR, handheld, still: reduce,
    onFail: () => { for (const f of standIns) f.visible = true; },
  }, R_PAD + 0.3);
  layoutBays();
  const v = new THREE.Vector3(), lean = new THREE.Vector3();
  let last = 0;
  let raf = 0;
  function frame(t: number) {
    raf = 0;
    if (!shown) return;
    const dt = Math.min(0.05, (t - last) / 1000); last = t;
    const k = 1 - Math.exp(-dt * (reduce ? 50 : 3));
    camPos.lerp(v.copy(goal.pos).add(lean.set(look.x * 2.5, -look.y * 1.2, 0)), k);
    camAt.lerp(goal.at, k);
    camera.position.copy(camPos); camera.lookAt(camAt);
    camera.updateMatrixWorld(); // for the people's visibility test below
    if (!reduce) {
      for (const s of shipGroups) s.model.position.y = s.y + Math.sin(t / 1400 + s.phase) * 0.12;
      const holo = scene.userData.holo as THREE.Object3D | undefined; if (holo) holo.rotation.y = t / 1600;
    }
    if (!reduce) ((space.userData.field as THREE.Mesh).material as THREE.ShaderMaterial).uniforms.t.value = t / 1000;
    life.update(dt, camera);
    const w = stage.clientWidth, h = stage.clientHeight;
    tagEls.forEach((el, i) => {
      const p = pickables[i];
      if (!p) return;
      v.copy(p.anchor).project(camera);
      const half = el.offsetWidth / 2 + 6; // keep the whole label on screen
      el.style.transform = `translate(${THREE.MathUtils.clamp(((v.x + 1) / 2) * w, half, w - half)}px, ${((1 - v.y) / 2) * h}px) translate(-50%, ${p.room === 'bay' ? '-50%' : '-100%'})`;
      el.classList.toggle('on', p === hover || p === open);
      el.classList.toggle('picked', p === open);
      el.classList.toggle('dim', !!open); // an open room's name is on its menu; an open pad's stats strip replaces its tag
    });
    try { composer.render(dt); } catch (e) { report(e); renderer.render(scene, camera); }
    raf = requestAnimationFrame(frame);
  }

  // The ships go on their pads once the real models have loaded (at most ten seconds: then the built-in models stand in).
  let modelsIn = false;
  const modelsLoaded = Promise.race([shipModelsReady, new Promise<void>((r) => setTimeout(r, 10000))]).then(() => { modelsIn = true; });

  /** Show the squadron's ships (one per hull) and the rooms' counts, and redraw an open room's menu. */
  function refreshCommandShip(next: DeckView) {
    view = next;
    if (view.crew) life.setCrew(view.crew);
    root.querySelector('.ix-head h1')!.textContent = view.title;
    root.querySelector('.ix-head p')!.textContent = view.sub;
    root.querySelector('.ix-back')!.textContent = view.back ?? 'Menu';
    const hulls = [...new Set(view.ships.map((s) => s.hull))].filter((h) => SHIP_TYPES[h]).slice(0, 4);
    if (modelsIn && hulls.join() !== padHulls) {
      padHulls = hulls.join();
      try { placeShips(hulls); } catch (e) { report(e); }
    } else placeTags();
    fill();
  }

  /** Open the ship over everything else (optionally with a room open). */
  function openCommandShip(next: DeckView, rooms: DeckMenus, room?: Room) {
    menus = rooms;
    if (!shown) {
      document.body.appendChild(root);
      shown = true;
      resize();
      last = performance.now();
      if (!raf) raf = requestAnimationFrame(frame);
    }
    refreshCommandShip(next);
    closeRoom();
    if (room) { const p = pickables.find((x) => x.room === room); if (p) openRoom(p); }
    camPos.copy(goal.pos); camAt.copy(goal.at); // arrive at rest, not gliding in
    void modelsLoaded.then(() => {
      if (!shown) return;
      if (!hint.classList.contains('bad')) hint.textContent = 'Choose a ship or a lit window';
      refreshCommandShip(view);
    });
  }

  /** Leave the ship: it stops drawing until it opens again. */
  function closeCommandShip() {
    if (!shown) return;
    closeRoom();
    setHover(null);
    shown = false;
    menus = null;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    root.remove();
  }

  return { refreshCommandShip, openCommandShip, closeCommandShip };
}
let ship: ReturnType<typeof build> | null = null;
const ensure = () => (ship ??= build());

/** Show the squadron's ships (one per hull) and the rooms' counts, and redraw an open room's menu. */
export function refreshCommandShip(next: DeckView) { ensure().refreshCommandShip(next); }
/** Open the ship over everything else (optionally with a room open); the first time builds it. */
export function openCommandShip(next: DeckView, rooms: DeckMenus, room?: Room) { ensure().openCommandShip(next, rooms, room); }
/** Leave the ship: it stops drawing until it opens again. */
export function closeCommandShip() { ship?.closeCommandShip(); }
