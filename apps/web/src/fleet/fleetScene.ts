// Three.js view of a fleet battle: open space, capital ships with hull zones and shields, the tactical map,
// arcs, the maneuver tool, and the animations for moves and shots. No rules: it draws what the engine says.
import { PANEL_UNDER, SQUAT, onResize } from '../layout';
import * as THREE from 'three';
import { TableControls } from '../tableControls';
import { CSS2DObject, CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  DEPLOY_ZONE, FLEET_SHIPS, RANGE, SPEED_SEGMENT, SQUADRON_RADIUS, YAW_CLICK, TABLE, ZONES, sqDefOf, type FleetObstacle, type FleetShipDef, type FleetSquadron, type Table, arcAngles, baseOf, defOf, shipPolygon, targetPoint, zonePolygon,
  type DieColor, type FleetShip, type Zone,
  shipHull,
  squadronHull,
} from '@xw/fleet';
import { pointInPolygon, type Pose, type Vec2 } from '@xw/core';
import { loadFleetModel } from '../shipAsset';
import type { RadialItem } from '../scene';
import { ION, SHOT_TIMING, ShotFx } from '../shotFx';
import type { ShotLook } from '@xw/engine';
import { lanesOf, pastBow } from './launch';
import { GHOST_BLUE, buildAsteroid, buildDebris, buildShip, buildSky, glowTexture, hologram, hot } from '../visuals';

let W: number = TABLE.w, H: number = TABLE.h;
/** Set the table size before building a FleetScene (one battle at a time). */
export function setTableSize(t: Table) { W = t.w; H = t.h; }
export const toV3 = (x: number, y: number, z = 0) => new THREE.Vector3(x - W / 2, z, -(y - H / 2));
export const TEAM: Record<string, number> = { p1: 0x57c7ff, p2: 0xff9f43 };
/** Laser colours by side, as in the squadron game: red for the first player, green for the second. */
const LASER: Record<string, number> = { p1: 0xff4d4d, p2: 0x52ff7a };
const SHIP_HEIGHT = 14;
/** Glows in a launching fighter's trail. */
const TRAIL = 20;
/** How long a hull's model is drawn: exactly the space the rules give it, so what you see is what collides. */
export const modelLength = (d: FleetShipDef) => d.footprint.l;

/** Register the fleet hulls' models (their own, or the library's), sized to their footprints. */
let modelsReady: Promise<unknown> | null = null;
export function loadFleetModels() {
  modelsReady ??= Promise.allSettled(Object.values(FLEET_SHIPS).map((d) => loadFleetModel(d.id, d.model, modelLength(d))));
  return modelsReady;
}

/** Something on the table: a capital ship or a squadron. */
export type Unit = FleetShip | FleetSquadron;
const isShip = (u: Unit): u is FleetShip => 'shields' in u;
/** Where shots leave or land: a hull zone's targeting point, or a squadron's centre. */
const aimPoint = (u: Unit, zone: Zone | null): Vec2 => (isShip(u) && zone ? targetPoint(u, u.pose, zone) : { x: u.pose.x, y: u.pose.y });

interface ShipView {
  root: THREE.Group;
  model: THREE.Group;
  base: THREE.Group;
  label: CSS2DObject;
  shields: Partial<Record<Zone, CSS2DObject>>;
  /** The selection ring under the unit (green: yours to choose or acting; red: a target), as in the squadron game. */
  ring: THREE.Mesh;
  phase: number;
  /** How high the model floats (its underside clear of the table), and the height of its middle. */
  lift: number;
  mid: number;
  /** Half the model's length, for picking. */
  reach: number;
  /** The shield bubble: one curved slice per hull zone, shown while aimed at or hit. */
  bubble?: Record<Zone, THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>>;
}

const flatShape = (pts: Vec2[], y: number, mat: THREE.Material) => {
  const shape = new THREE.Shape(pts.map((p) => new THREE.Vector2(p.x - W / 2, p.y - H / 2)));
  const m = new THREE.Mesh(new THREE.ShapeGeometry(shape), mat);
  m.rotation.x = -Math.PI / 2;
  m.position.y = y;
  return m;
};
const lineLoop = (pts: Vec2[], y: number, color: number, opacity = 1) => {
  const g = new THREE.BufferGeometry().setFromPoints(pts.map((p) => toV3(p.x, p.y, y)));
  return new THREE.LineLoop(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity }));
};
/** A flat ring under a unit, hidden until a colour is set (see setRings). */
const unitRing = (r: number) => {
  const ring = new THREE.Mesh(new THREE.RingGeometry(r, r + 3.5, 56), new THREE.MeshBasicMaterial({ color: 0x7cf0c5, side: THREE.DoubleSide, transparent: true, opacity: 0.95, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 1;
  ring.visible = false;
  return ring;
};
const label = (cls: string, html = '') => {
  const el = document.createElement('div');
  el.className = cls;
  el.innerHTML = html;
  return new CSS2DObject(el);
};

/** A station: a hub with a spinning-wheel ring and docking arms, fitted to the obstacle's footprint. */
function buildStation(poly: { x: number; z: number }[]): THREE.Group {
  const c = poly.reduce((a, p) => ({ x: a.x + p.x / poly.length, z: a.z + p.z / poly.length }), { x: 0, z: 0 });
  const r = poly.reduce((a, p) => a + Math.hypot(p.x - c.x, p.z - c.z), 0) / poly.length;
  const g = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0x9aa4b5, metalness: 0.6, roughness: 0.4 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2b3342, metalness: 0.5, roughness: 0.5 });
  const lights = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x7cf0c5).multiplyScalar(1.6) });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 0.78, r * 0.12, 8, 40), metal);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 14;
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.28, r * 0.34, 22, 16), dark);
  hub.position.y = 14;
  g.add(ring, hub);
  for (let k = 0; k < 4; k++) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(r * 0.8, 3, 4), metal);
    arm.position.set(Math.cos((k * Math.PI) / 2) * r * 0.4, 14, Math.sin((k * Math.PI) / 2) * r * 0.4);
    arm.rotation.y = -(k * Math.PI) / 2;
    g.add(arm);
  }
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(2.4, 10, 8), lights);
  beacon.position.y = 27;
  g.add(beacon);
  // Its footprint, faintly, so you can see where it repairs.
  const shape = new THREE.Shape(poly.map((p) => new THREE.Vector2(p.x, -p.z)));
  const floor = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({ color: 0x7cf0c5, transparent: true, opacity: 0.1, depthWrite: false }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0.4;
  const hold = new THREE.Group();
  hold.add(floor);
  g.position.set(c.x, 0, c.z);
  hold.add(g);
  return hold;
}

/** How long a shield hit ripples across its slice (seconds). */
const RIPPLE_S = 0.75;
/** A soft energy shell: brightest at its rim (fresnel), additive, seen from both sides. */
function bubbleMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(0x6fb8ff) }, uOpacity: { value: 0 }, uBoost: { value: 1 },
      // A shield hit, as in the squadron game: a bright spot where it struck and a ring rippling out (uT 0..1).
      uHit: { value: new THREE.Vector3(1, 0, 0) }, uT: { value: 0 }, uRipple: { value: 0 },
    },
    vertexShader: `attribute vec3 aDir; varying vec3 vN; varying vec3 vV; varying vec3 vD; varying vec3 vP;
      void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); vD = aDir; vP = position; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uColor; uniform float uOpacity; uniform float uBoost; uniform vec3 uHit; uniform float uT; uniform float uRipple;
      varying vec3 vN; varying vec3 vV; varying vec3 vD; varying vec3 vP;
      void main() {
        float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2);
        float a = uOpacity * (0.18 + rim * 0.82);
        vec3 c = uColor * (0.35 + rim * 1.4) * uBoost;
        if (uRipple > 0.5) {
          float ang = acos(clamp(dot(normalize(vD), normalize(uHit)), -1.0, 1.0)) / 3.14159;
          float fade = 1.0 - uT;
          float hex = 0.5 + 0.5 * sin(vP.x * 0.25) * sin(vP.y * 0.25) * sin(vP.z * 0.25);
          float ring = exp(-pow((ang - uT * 0.9) * 9.0, 2.0)) * fade;
          float spot = exp(-ang * ang * 90.0) * (1.0 - smoothstep(0.0, 0.5, uT)) * 2.5;
          float r = spot + ring * (0.5 + hex * 0.9) + rim * 0.3 * fade;
          a = max(a, r);
          c = uColor * 2.2;
        }
        gl_FragColor = vec4(c, min(1.0, a));
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
}
/**
 * One zone's slice of an ellipsoid shell around the ship (ship-local: +x forward, -z to its left), spanning the
 * zone's arc around the hull, from a little below the waist up over the top. Small gaps keep the four apart.
 */
function bubbleSlice(a1: number, a2: number, rx: number, ry: number, rz: number, cy: number) {
  const gap = 0.08, au = 18, ev = 10, e0 = -0.35, e1 = Math.PI / 2;
  const pos: number[] = [], dirs: number[] = [], idx: number[] = [];
  for (let j = 0; j <= ev; j++) {
    const e = e0 + ((e1 - e0) * j) / ev;
    for (let i = 0; i <= au; i++) {
      const a = a1 + gap + ((a2 - a1 - 2 * gap) * i) / au;
      pos.push(Math.cos(a) * Math.cos(e) * rx, cy + Math.sin(e) * ry, -Math.sin(a) * Math.cos(e) * rz);
      dirs.push(Math.cos(a) * Math.cos(e), Math.sin(e), -Math.sin(a) * Math.cos(e));
    }
  }
  for (let j = 0; j < ev; j++) for (let i = 0; i < au; i++) {
    const k = j * (au + 1) + i;
    idx.push(k, k + 1, k + au + 1, k + 1, k + au + 2, k + au + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aDir', new THREE.Float32BufferAttribute(dirs, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return new THREE.Mesh(g, bubbleMaterial());
}
/** Where a name plate can go when its own place is taken, nearest first (up is better than sideways, down is worst). */
const PLATE_SPOTS: [number, number][] = [];
for (let dx = -150; dx <= 150; dx += 10) for (let dy = -180; dy <= 90; dy += 6) PLATE_SPOTS.push([dx, dy]);
{ const far = ([dx, dy]: [number, number]) => Math.hypot(dx * 1.15, dy > 0 ? dy * 1.5 : dy); PLATE_SPOTS.sort((a, b) => far(a) - far(b)); }

/** Whether the bases (plate, zone lines, outline) are drawn: off unless turned on; the shield bubbles show the zones. */
export const basesShown = () => { try { return localStorage.getItem('xw-fleet-bases') === 'on'; } catch { return false; } };

/** Distance from a point to a polygon's edge; 0 inside it. */
function gapTo(p: Vec2, poly: Vec2[]) {
  if (pointInPolygon(p, poly)) return 0;
  return Math.min(...poly.map((a, i) => {
    const b = poly[(i + 1) % poly.length], dx = b.x - a.x, dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
  }));
}
/** Where a range ends at an angle off the bow, measured from the edge of the zone that fires that way, as the rules do. */
function reachPoint(s: FleetShip, a: number, range: number, zone?: Zone): Vec2 {
  const { arcs } = defOf(s), off = Math.abs(a);
  const poly = zonePolygon(s, s.pose, zone ?? (off <= arcs.front ? 'front' : off >= Math.PI - arcs.rear ? 'rear' : a > 0 ? 'left' : 'right'));
  const at = (d: number) => ({ x: s.pose.x + Math.cos(s.pose.h + a) * d, y: s.pose.y + Math.sin(s.pose.h + a) * d });
  let lo = 0, hi = range + baseOf(s).l;
  for (let k = 0; k < 16; k++) { const mid = (lo + hi) / 2; if (gapTo(at(mid), poly) < range + 0.01) lo = mid; else hi = mid; }
  return at(lo);
}

export class FleetScene {
  renderer = new THREE.WebGLRenderer({ antialias: true });
  labels = new CSS2DRenderer();
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(42, 1, 10, 30000);
  controls: TableControls;
  private composer: EffectComposer;
  private sky = buildSky();
  private clock = new THREE.Clock();
  private views = new Map<string, ShipView>();
  private overlay = new THREE.Group();
  private rulerGroup = new THREE.Group();
  private ghost = new THREE.Group();
  private fx = new THREE.Group();
  /** The squadron game's weapon effects, scaled up for capital ships. */
  /** Weapon effects by size: a capital ship's guns, its light guns against squadrons, and fighters' own weapons. */
  private shotFx!: ShotFx;
  private flakFx!: ShotFx;
  private fighterFx!: ShotFx;
  private flashes: THREE.PointLight[] = [];
  private flashIdx = 0;
  /** Briefly light up the surroundings from a point (pooled lights, held above the effect). */
  private flash(at: THREE.Vector3, color: number, peak: number, ms: number) {
    const l = this.flashes[this.flashIdx++ % this.flashes.length];
    if (!l) return;
    l.position.copy(at).y += 60;
    l.color.setHex(color);
    void this.frames(ms, (t) => { l.intensity = peak * 3 * (1 - t) * (1 - t); }).then(() => { l.intensity = 0; });
  }
  private running = true;
  speed = 1;
  onShip: ((id: string) => void) | null = null;
  /** The pointer moving over the table (board coordinates), when set. */
  onBoardHover: ((p: Vec2) => void) | null = null;
  private obstacleGroup = new THREE.Group();
  private zoneGroup = new THREE.Group();
  private edgeGroup = new THREE.Group();
  private tacGroup = new THREE.Group();
  /** A tap on empty table (board coordinates); when `boardFirst`, any tap goes here before ships. */
  onBoard: ((p: Vec2) => void) | null = null;
  boardFirst = false;
  private shipsForPick: FleetShip[] = [];
  private squadronsForPick: FleetSquadron[] = [];

  constructor(private host: HTMLElement) {
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    host.appendChild(this.renderer.domElement);
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.7, 0.45, 1.0));
    this.composer.addPass(new OutputPass());
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.5;
    pmrem.dispose();
    Object.assign(this.labels.domElement.style, { position: 'absolute', inset: '0', pointerEvents: 'none' });
    host.appendChild(this.labels.domElement);

    this.scene.background = new THREE.Color(0x03050a);
    this.controls = new TableControls(this.camera, this.renderer.domElement, host);
    this.controls.maxPolarAngle = 1.42;
    this.controls.minDistance = 120;
    this.controls.maxDistance = Math.max(W, H) * 2.5;
    this.controls.bounds = { x: W / 2 + 200, z: H / 2 + 200 };
    this.controls.onMove = () => { this.glideId++; this.setFree(true); };

    this.scene.add(new THREE.HemisphereLight(0x9bb7ff, 0x0b0b18, 0.8));
    const sun = new THREE.DirectionalLight(0xfff1dc, 2.2);
    sun.position.set(-500, 900, 300);
    this.scene.add(sun);
    const rim = new THREE.DirectionalLight(0x6f8cff, 0.9);
    rim.position.set(600, 300, -700);
    this.scene.add(rim);
    this.sky.scale.setScalar(4);
    this.buildDust();
    for (let k = 0; k < 4; k++) {
      const l = new THREE.PointLight(0xffffff, 0, 900, 1.6);
      this.scene.add(l);
      this.flashes.push(l);
    }
    this.shotFx = new ShotFx(this.fx, (ms, fn) => this.frames(ms, fn), (at, c, p, ms) => this.flash(at, c, p, ms), 2.6);
    this.flakFx = new ShotFx(this.fx, (ms, fn) => this.frames(ms, fn), (at, c, p, ms) => this.flash(at, c, p * 0.5, ms), 1);
    // A laser bolt about as long as the fighter that fires it.
    this.fighterFx = new ShotFx(this.fx, (ms, fn) => this.frames(ms, fn), (at, c, p, ms) => this.flash(at, c, p * 0.2, ms), 0.4);
    this.scene.add(this.sky, this.obstacleGroup, this.zoneGroup, this.edgeGroup, this.tacGroup, this.overlay, this.rulerGroup, this.ghost, this.fx, this.chips);

    this.renderer.domElement.addEventListener('pointerdown', (e) => this.down(e));
    this.renderer.domElement.addEventListener('pointerup', (e) => this.up(e));
    this.renderer.domElement.addEventListener('pointermove', (e) => this.move(e));
    this.unwatch = onResize(host, this.resize);
    this.resize();
    this.overview();
    const loop = () => {
      if (!this.running) return;
      requestAnimationFrame(loop);
      const dt = Math.min(0.05, this.clock.getDelta());
      const t = this.clock.elapsedTime;
      this.sky.rotation.y += dt * 0.004;
      for (const v of this.views.values()) v.model.position.y = v.lift + Math.sin(t * 0.7 + v.phase) * 2;
      this.controls.update(dt);
      this.drawBubbles(t);
      this.composer.render();
      this.labels.render(this.scene, this.camera);
      this.spreadLabels();
      // The label renderer stacks by distance: the action ring must stay above every name plate.
      for (const c of this.chips.children) (c as CSS2DObject).element.style.zIndex = '1000000';
    };
    loop();
  }

  /** Where the page covers the view (panel, top bar, log), measured a few times a second. */
  private blocked: { x: number; y: number; w: number; h: number }[] = [];
  private blockedAt = 0;
  /**
   * Keep name plates off each other and out from under the panels: each stays over its unit if it can, else takes the
   * nearest free spot, with a line back to the unit. The one acting, chosen or aimed at goes first. A plate already
   * moved stays where it is while that spot is free, so nothing flickers as the camera moves.
   */
  private spreadLabels() {
    const w = this.host.clientWidth, h = this.host.clientHeight, beside = this.camMode === 'tactical', at = new THREE.Vector3();
    if (performance.now() - this.blockedAt > 200) {
      this.blockedAt = performance.now();
      const o = this.host.getBoundingClientRect();
      this.blocked = Array.from(document.querySelectorAll('#fleet .fl-panel:not(.away), #fleet .fl-hud > *, #fleet .fl-log')).map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.height)
        .map((r) => ({ x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height }));
    }
    type Plate = { v: ShipView; el: HTMLElement; x: number; y: number; w: number; h: number; first: number };
    const plates: Plate[] = [];
    for (const v of this.views.values()) {
      const el = v.label.element;
      if (!v.label.visible || !v.root.visible || el.style.display === 'none' || el.style.visibility === 'hidden') continue;
      const pw = el.offsetWidth, ph = el.offsetHeight;
      if (!pw) continue;
      v.label.getWorldPosition(at).project(this.camera);
      const px = (at.x + 1) / 2 * w, py = (1 - at.y) / 2 * h, c = el.classList;
      // Its unit is off the view, or its plate wholly under a panel: leave it there.
      const lost = at.z > 1 || px < 0 || px > w || py < 0 || py > h + ph || this.blocked.some((b) => px - pw / 2 > b.x && px + pw / 2 < b.x + b.w && py - ph > b.y && py < b.y + b.h);
      if (lost) { this.movePlate(v, 0, 0, ph, beside); continue; }
      plates.push({ v, el, x: px - pw / 2 + (beside ? pw / 2 + 26 : 0), y: py - ph, w: pw, h: ph, first: c.contains('acting') ? 0 : c.contains('sel') ? 1 : c.contains('ready') ? 2 : 3 });
    }
    // Nearest the viewer first: those behind have room above them.
    plates.sort((a, b) => a.first - b.first || b.y - a.y || a.x - b.x);
    const put = [...this.blocked];
    for (const p of plates) {
      const free = (dx: number, dy: number, m = 3) => {
        const x = p.x + dx, y = p.y + dy;
        return x >= 2 && y >= 2 && x + p.w <= w - 2 && y + p.h <= h - 2 && !put.some((o) => x < o.x + o.w + m && o.x < x + p.w + m && y < o.y + o.h + m && o.y < y + p.h + m);
      };
      const was = p.v.root.userData.plate as [number, number] | undefined;
      // Back over the unit only once there is room to spare.
      const to = free(0, 0, was ? 7 : 3) ? [0, 0] as const : was && free(...was, 1) ? was : PLATE_SPOTS.find(([dx, dy]) => free(dx, dy)) ?? [0, 0] as const;
      this.movePlate(p.v, to[0], to[1], p.h, beside);
      put.push({ x: p.x + to[0], y: p.y + to[1], w: p.w, h: p.h });
    }
  }

  /** Set a name plate aside from its unit by some pixels, with a line from its near edge back to the unit. */
  private movePlate(v: ShipView, dx: number, dy: number, h: number, beside: boolean) {
    const el = v.label.element, aside = !!(dx || dy);
    v.root.userData.plate = aside ? [dx, dy] : undefined;
    const to = aside ? `${beside ? `calc(50% + ${26 + dx}px)` : `${dx}px`} ${dy}px` : '';
    if (el.style.translate !== to) el.style.translate = to;
    const below = dy > 0, y = below ? h - dy : -dy, long = Math.hypot(dx, y);
    el.classList.toggle('aside', aside && !beside && long > 6);
    el.classList.toggle('below', below);
    if (aside) { el.style.setProperty('--long', `${long}px`); el.style.setProperty('--turn', `${Math.atan2(dx, y)}rad`); }
  }

  dispose() {
    this.running = false;
    this.clearChips();
    this.tipEl?.remove();
    this.unwatch();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.labels.domElement.remove();
  }

  resize = () => {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
    this.labels.setSize(w, h);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    // Turned or unfolded: the panel may have moved, so frame the view again for what it leaves free.
    const { under, right } = this.covered, now = `${under} ${right.toFixed(1)} ${this.camera.aspect.toFixed(1)}`, moved = !!this.framedFor && now !== this.framedFor;
    this.framedFor = now;
    if (moved && !this.free) void this.lastFrame.again();
  };

  private unwatch: () => void;
  /** The layout the view was last framed for. */
  private framedFor = '';
  /** What the panel covers: the bottom of the view (`under`), or this share of its right side. */
  private get covered() {
    const under = matchMedia(PANEL_UNDER).matches;
    return { under, right: under ? 0 : THREE.MathUtils.clamp((Math.min(370, this.host.clientWidth * 0.48) + 24) / Math.max(1, this.host.clientWidth), 0.3, 0.55) };
  }
  /** How far right of a subject to look, from `dist` away, to put it in the middle of what the side panel leaves free. */
  private aside(dist: number) { return dist * Math.tan((this.camera.fov * Math.PI) / 360) * (this.camera.aspect || 1.6) * this.covered.right * 0.9; }

  /** Follow the action (glide to each ship as it activates, film attacks) or stay on the tactical map. */
  camMode: 'follow' | 'tactical' = 'follow';

  /** Every unit still fighting in view: from straight above on the tactical map, otherwise at an angle. */
  overview(animate = false): Promise<void> {
    const aspect = this.camera.aspect || 1.6;
    const tan = Math.tan((this.camera.fov * Math.PI) / 360);
    const units: Unit[] = [...this.shipsForPick, ...this.squadronsForPick];
    const xs = units.length ? units.map((u) => u.pose.x) : [W * 0.2, W * 0.8], ys = units.length ? units.map((u) => u.pose.y) : [H * 0.1, H * 0.9];
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const w = Math.max(900, x1 - x0 + 520), h = Math.max(800, y1 - y0 + 520);
    // Panels cover the right of a wide screen and the bottom of a phone: fit into what's left and shift to match.
    const { under, right } = this.covered;
    const short = !under && this.host.clientHeight < 600; // the top bar takes two rows there
    const useW = 1 - right, useH = under ? (matchMedia(SQUAT).matches ? 0.27 : 0.38) : short ? 0.62 : 0.74;
    // The top bar covers a strip above and the log or panel the bottom: the middle of what's free, from the top.
    const midH = (under ? 0.12 : short ? 0.2 : 0.07) + useH / 2;
    const top = this.camMode === 'tactical';
    const d = Math.max(w / (2 * tan * aspect * useW), h / (2 * tan * useH) * (top ? 1 : 0.85));
    const target = toV3((x0 + x1) / 2, (y0 + y1) / 2);
    target.x += d * tan * aspect * (1 - useW);
    target.z += d * tan * (1 - 2 * midH);
    const pos = target.clone().add(top ? new THREE.Vector3(0, d, d * 0.001) : new THREE.Vector3(0, d * 0.78, d * 0.62));
    if (!animate) this.framed('overview');
    return animate ? this.glide(pos, target, 700, `overview ${this.camMode}`, () => this.overview(true)) : (this.controls.target.copy(target), this.camera.position.copy(pos), this.controls.update(), Promise.resolve());
  }

  /** Glide close to a ship, low and from the near side, so it fills the view. */
  focusShip(s: Unit): Promise<void> {
    const { pos, target } = this.shipView(s);
    return this.glide(pos, target, 650, `ship ${s.id}`, () => this.focusShip(this.now(s)));
  }

  /** The player asks to see a unit: like moving the camera there themselves, so Recenter goes back to the game's view. */
  lookAt(s: Unit) {
    const back = this.lastFrame;
    this.setFree(false);
    void this.focusShip(s);
    this.lastFrame = back;
    this.setFree(true);
  }

  /** The unit as it stands now: a view asked for again later must not go back to where it was. */
  private now<T extends Unit>(s: T): T { return ([...this.shipsForPick, ...this.squadronsForPick].find((u) => u.id === s.id) as T | undefined) ?? s; }

  /** Where the camera goes for the close view of a unit. */
  private shipView(s: Pick<Unit, 'id' | 'pose'>) {
    const v = this.views.get(s.id);
    const size = v ? v.reach * 2 : 200;
    const d = 360 + size * 2.1;
    const target = toV3(s.pose.x, s.pose.y, (v?.mid ?? 10) * 0.5);
    // A wide screen keeps a panel on the right: look a little right of the ship so it sits left of centre.
    target.x += this.aside(d * 0.94);
    // A portrait phone keeps a panel along the bottom: aim below the ship so it (and its ring) sits above it.
    if (this.covered.under) target.z += d * 0.32;
    return { pos: target.clone().add(new THREE.Vector3(0, d * 0.5, d * 0.8)), target };
  }

  /**
   * Keep a moving unit in view: call the returned step on every frame of its move, after placing it. The camera travels
   * with it and settles into its close view. If the player has moved the camera, it travels at their own angle and zoom,
   * unless they are looking somewhere else. The tactical map already shows everything, so it stays still.
   */
  private ride(v: ShipView): (e: number) => void {
    const id = [...this.views].find(([, x]) => x === v)![0], root = v.root.position, last = root.clone();
    const seen = root.clone().project(this.camera);
    if (this.camMode === 'tactical' || (this.free && (Math.abs(seen.x) > 1 || Math.abs(seen.y) > 1 || seen.z > 1))) return () => {};
    const pos0 = this.camera.position.clone().sub(root), target0 = this.controls.target.clone().sub(root);
    const mine = this.free ? -1 : ++this.glideId;
    const unit = { id, pose: { x: 0, y: 0, h: 0 } };
    // Recenter goes to the unit wherever it has got to.
    if (!this.free) this.framed(`ship ${id}`, () => { const u = [...this.shipsForPick, ...this.squadronsForPick].find((x) => x.id === id); return u ? this.focusShip(u) : this.overview(true); });
    const origin = toV3(0, 0);
    const end = this.shipView(unit);
    end.pos.sub(origin); end.target.sub(origin);
    return (e) => {
      const by = root.clone().sub(last);
      last.copy(root);
      if (mine === this.glideId) {
        this.camera.position.lerpVectors(pos0, end.pos, e).add(root);
        this.controls.target.lerpVectors(target0, end.target, e).add(root);
      } else if (this.free && !this.controls.active) {
        this.camera.position.add(by);
        this.controls.target.add(by);
      }
    };
  }

  /**
   * Look down on a move from high above: the ship and room for its ruler at top speed, so bends are easy to read.
   * Portrait phones aim lower so the panel along the bottom doesn't cover it.
   */
  focusMove(s: FleetShip, reach: number): Promise<void> {
    const v = this.views.get(s.id);
    const size = (v ? v.reach * 2 : 200) + reach;
    const ahead = reach * 0.45;
    const target = toV3(s.pose.x + Math.cos(s.pose.h) * ahead, s.pose.y + Math.sin(s.pose.h) * ahead, 0);
    // A squat screen has less room over its panel: stand further back, and look lower.
    const squat = matchMedia(SQUAT).matches, d = (260 + size * 1.5) * (squat ? 1.25 : 1);
    target.x += this.aside(d);
    if (this.covered.under) target.z += d * (squat ? 0.24 : 0.2);
    const pos = target.clone().add(new THREE.Vector3(0, d * 0.92, d * 0.42));
    return this.glide(pos, target, 650, `move ${s.id}`, () => this.focusMove(this.now(s), reach));
  }

  /**
   * Frame an attack from high above: the attacker and its target both in view, from the near side, so the
   * shot reads like the table rather than a close-up.
   */
  frameAttack(a: Unit, b: Unit): Promise<void> {
    const va = this.views.get(a.id), vb = this.views.get(b.id);
    const pa = toV3(a.pose.x, a.pose.y, 0), pb = toV3(b.pose.x, b.pose.y, 0);
    const span = pa.distanceTo(pb) + (va?.reach ?? 60) + (vb?.reach ?? 60);
    const fov = (this.camera.fov * Math.PI) / 180;
    const aspect = this.camera.aspect || 1.6;
    // Fit the pair across the narrower of the view's width and height, with margin.
    const fit = (span * 0.65) / (Math.tan(fov / 2) * Math.min(aspect * (1 - this.covered.right), 1));
    const d = Math.max(520, fit);
    const target = pa.clone().lerp(pb, 0.5);
    target.x += this.aside(d);
    if (this.covered.under) target.z += d * 0.25;
    const pos = target.clone().add(new THREE.Vector3(0, d * 0.82, d * 0.6));
    return this.glide(pos, target, 600, `attack ${a.id} ${b.id}`, () => this.frameAttack(this.now(a), this.now(b)));
  }

  private glideId = 0;
  /** The player has moved the camera since the game last framed a view. */
  free = false;
  onFree: ((free: boolean) => void) | null = null;
  private setFree(free: boolean) { if (free !== this.free) { this.free = free; this.onFree?.(free); } }
  private lastFrame: { key: string; again: () => unknown } = { key: '', again: () => this.overview(true) };
  private framed(key: string, again: () => unknown = () => this.overview(true)) { this.lastFrame = { key, again }; this.setFree(false); }
  /** Back to the game's own view, after the player has looked around. */
  recenter() { this.setFree(false); this.lastFrame.again(); }

  /** Glide to a view, named by `key`. The player's own view is kept while they're moving it, or if this is the one they moved away from. */
  private glide(pos: THREE.Vector3, target: THREE.Vector3, ms: number, key: string, again: () => unknown) {
    if (this.controls.active) { this.lastFrame = { key, again }; return this.frames(ms, () => {}); }
    if (this.free && key === this.lastFrame.key) return Promise.resolve();
    this.framed(key, again);
    const id = ++this.glideId;
    const p0 = this.camera.position.clone(), t0 = this.controls.target.clone();
    return this.frames(ms, (t) => {
      if (id !== this.glideId) return;
      const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      this.camera.position.lerpVectors(p0, pos, e);
      this.controls.target.lerpVectors(t0, target, e);
    });
  }

  /** Faint dust through the battle, so movement and depth read in open space. */
  private buildDust() {
    const n = 900, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) pos.set([(Math.random() - 0.5) * W * 1.8, -40 - Math.random() * 700, (Math.random() - 0.5) * H * 1.8], i * 3);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.scene.add(new THREE.Points(geo, new THREE.PointsMaterial({ color: 0x8fb0e0, size: 5, map: glowTexture(), transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending })));
  }

  /** The edge of the field of battle: unseen until a move comes near it (amber) or crosses it (red). */
  showEdge(state: 'near' | 'out' | null) {
    for (const c of [...this.edgeGroup.children]) { c.removeFromParent(); (c as THREE.Mesh).geometry?.dispose(); }
    if (!state) return;
    const color = state === 'out' ? 0xff5a5a : 0xffc24a;
    const loop = [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 0, y: H }];
    this.edgeGroup.add(lineLoop(loop, 1, color, 0.9));
    const D = 60;
    for (const [x0, y0, x1, y1] of [[-D, -D, W + D, 0], [-D, H, W + D, H + D], [-D, 0, 0, H], [W, 0, W + D, H]]) {
      this.edgeGroup.add(flatShape([{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], 0.5, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.16, depthWrite: false })));
    }
  }

  /**
   * The tactical map's drawings: each ship's outline and heading, where each enemy could be after its next move, and
   * range bands around the ship being planned. Null clears them.
   */
  showTactical(units: { ship: FleetShip; reach: Vec2[] | null; focus: boolean }[] | null) {
    for (const c of [...this.tacGroup.children]) {
      if (c instanceof CSS2DObject) c.element.remove();
      else (c as THREE.Mesh).geometry?.dispose();
      c.removeFromParent();
    }
    this.host.classList.toggle('tactical', !!units);
    for (const { ship, reach, focus } of units ?? []) {
      const color = TEAM[ship.owner] ?? 0xffffff;
      this.tacGroup.add(lineLoop(shipPolygon(ship, ship.pose), 3, color, 1));
      const { l } = baseOf(ship);
      const at = (d: number) => toV3(ship.pose.x + Math.cos(ship.pose.h) * d, ship.pose.y + Math.sin(ship.pose.h) * d, 3);
      this.tacGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([at(l / 2), at(l / 2 + 90)]), new THREE.LineBasicMaterial({ color })));
      if (reach && reach.length >= 3) {
        this.tacGroup.add(flatShape(reach, 0.8, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.12, depthWrite: false })));
        this.tacGroup.add(lineLoop(reach, 1, color, 0.6));
      }
      if (!focus) continue;
      const def = defOf(ship);
      for (const [r, op, name] of [[RANGE.close, 0.75, 'close'], [RANGE.medium, 0.5, 'medium'], [RANGE.long, 0.35, 'long']] as const) {
        const at = (a: number) => reachPoint(ship, a, r), p0 = at(0.35), tag = label('fl-range', name);
        tag.position.copy(toV3(p0.x, p0.y, 1.2));
        this.tacGroup.add(tag);
        const ring = Array.from({ length: 120 }, (_, i) => at((i / 120) * Math.PI * 2 - Math.PI));
        this.tacGroup.add(lineLoop(ring, 1.2, 0xcfe3ff, op));
      }
      for (const a of [def.arcs.front, -def.arcs.front, Math.PI - def.arcs.rear, def.arcs.rear - Math.PI]) {
        const end = reachPoint(ship, a, RANGE.long);
        this.tacGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([toV3(ship.pose.x, ship.pose.y, 1.2), toV3(end.x, end.y, 1.2)]),
          new THREE.LineBasicMaterial({ color: 0xcfe3ff, transparent: true, opacity: 0.35 })));
      }
    }
  }

  /** A ship leaves the battle: it burns away along its heading and is gone. */
  async retreat(id: string) {
    const v = this.views.get(id);
    if (!v) return;
    v.root.userData.dying = true;
    const p0 = v.root.position.clone(), h = v.root.rotation.y;
    await this.frames(1300, (t) => { const d = t * t * t * 2600; v.root.position.set(p0.x + Math.cos(h) * d, p0.y, p0.z - Math.sin(h) * d); });
    this.removeView(id);
  }

  // ---------------- ships ----------------

  /** Build or update every ship's view from the state. */
  sync(ships: FleetShip[], opts: { active?: string | null; activated?: (s: FleetShip) => boolean; ready?: (s: FleetShip) => boolean; hidden?: Set<string> } = {}) {
    this.shipsForPick = ships.filter((s) => !s.destroyed && !opts.hidden?.has(s.id));
    for (const s of ships) {
      let v = this.views.get(s.id);
      if (s.destroyed) {
        // A retreating ship stays until `retreat` has flown it away.
        if (v && !v.root.userData.dying && !s.retreated) this.removeView(s.id);
        continue;
      }
      if (!v) v = this.addView(s);
      this.setVisible(v, !opts.hidden?.has(s.id));
      this.placeView(v, s.pose);
      this.updateLabels(v, s, opts.active === s.id, opts.activated?.(s) ?? false);
      v.label.element.classList.toggle('ready', !!opts.ready?.(s));
    }
  }

  private addView(s: FleetShip): ShipView {
    const root = new THREE.Group();
    root.userData.owner = s.owner;
    const color = TEAM[s.owner] ?? 0xffffff;
    const { model, engines } = buildShip(`fleet-${s.typeId}`, color, s.owner === 'p1' ? 'blue' : 'red');
    // The engine glow scales with model length: on capital ships keep it a glow, not a ball of light.
    for (const e of engines) { e.userData.base *= 0.4; e.scale.setScalar(e.userData.base); }
    // Float the model clear of the table: its underside a little above the board.
    const box = new THREE.Box3().setFromObject(model);
    const lift = -box.min.y + 6 + modelLength(defOf(s)) * 0.04;
    model.position.y = lift;
    root.add(model);
    const base = new THREE.Group();
    root.add(base);
    const { w, l } = baseOf(s);
    // The base: a dark plate, the zone lines, the team outline.
    const local = (pts: Vec2[]) => pts.map((p) => new THREE.Vector2(p.x, p.y));
    const plate = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(local([{ x: l / 2, y: w / 2 }, { x: -l / 2, y: w / 2 }, { x: -l / 2, y: -w / 2 }, { x: l / 2, y: -w / 2 }]))),
      new THREE.MeshBasicMaterial({ color: 0x0a1222, transparent: true, opacity: 0.85, depthWrite: false }));
    plate.rotation.x = -Math.PI / 2;
    plate.position.y = 0.8;
    base.add(plate);
    const outline = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([[l / 2, w / 2], [-l / 2, w / 2], [-l / 2, -w / 2], [l / 2, -w / 2]].map(([x, y]) => new THREE.Vector3(x, 1.2, -y))),
      new THREE.LineBasicMaterial({ color: hot(color, 1.6) }));
    base.add(outline);
    const def = defOf(s);
    for (const a of [def.arcs.front, -def.arcs.front, Math.PI - def.arcs.rear, -(Math.PI - def.arcs.rear)]) {
      // From the centre to where the arc line leaves the base.
      const dx = Math.cos(a), dy = Math.sin(a);
      const t = Math.min(Math.abs((l / 2) / (dx || 1e-9)), Math.abs((w / 2) / (dy || 1e-9)));
      const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 1.2, 0), new THREE.Vector3(dx * t, 1.2, -dy * t)]);
      base.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0x6f86b0, transparent: true, opacity: 0.8 })));
    }
    const lbl = label('label', '<div class="info"></div><div class="odds" hidden></div>');
    lbl.center.set(0.5, 1);
    lbl.position.set(0, lift + box.max.y + 6, 0);
    root.add(lbl);
    const ring = unitRing(Math.hypot(l, w) / 2 + 5);
    root.add(ring);
    const shields = Object.fromEntries(ZONES.map((z) => {
      const o = label('fl-shield');
      const p = { front: [l / 2 + 7, 0], rear: [-l / 2 - 7, 0], left: [0, w / 2 + 7], right: [0, -w / 2 - 7] }[z];
      o.position.set(p[0], 2, -p[1]);
      root.add(o);
      return [z, o];
    })) as Record<Zone, CSS2DObject>;
    // The shield bubble: a slice per zone, wrapped round the model (and at least the base).
    const rx = Math.max(l / 2, (box.max.x - box.min.x) / 2) * 1.12, rz = Math.max(w / 2, (box.max.z - box.min.z) / 2) * 1.35;
    const ry = (box.max.y - box.min.y) * 0.75 + 8, cy = lift + (box.min.y + box.max.y) / 2;
    const bubble = Object.fromEntries(ZONES.map((z) => {
      const [a1, a2] = arcAngles(def, z);
      const m = bubbleSlice(a1, a2, rx, ry, rz, cy);
      m.renderOrder = 5;
      root.add(m);
      return [z, m];
    })) as Record<Zone, THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>>;
    // Shield counts float just outside the bubble, level with the table.
    for (const z of ZONES) {
      const p = { front: [rx + 10, 0], rear: [-rx - 10, 0], left: [0, rz + 10], right: [0, -rz - 10] }[z];
      shields[z].position.set(p[0], 2, -p[1]);
    }
    base.visible = basesShown();
    root.userData.bubble = { rx, ry, rz, cy };
    this.scene.add(root);
    const v: ShipView = { root, model, base, label: lbl, shields, ring, phase: Math.random() * 6, lift, mid: lift + (box.min.y + box.max.y) / 2, reach: (box.max.x - box.min.x) / 2, bubble };
    this.views.set(s.id, v);
    return v;
  }

  /** Show or hide every ship's base (the shield bubble stays). */
  setBasesShown(on: boolean) {
    try { localStorage.setItem('xw-fleet-bases', on ? 'on' : 'off'); } catch { /* storage unavailable */ }
    for (const v of this.views.values()) v.base.visible = on;
  }

  /** Show or hide a unit, labels included (the label renderer ignores a hidden parent). */
  private setVisible(v: ShipView, on: boolean) {
    v.root.visible = on;
    v.root.traverse((o) => { if (o instanceof CSS2DObject) o.visible = on; });
  }

  private placeView(v: ShipView, p: Pose) {
    v.root.position.copy(toV3(p.x, p.y));
    v.root.rotation.y = p.h;
  }

  private updateLabels(v: ShipView, s: FleetShip, active: boolean, done: boolean) {
    const def = defOf(s);
    const left = shipHull(s) - s.damage;
    // The squadron game's name plate: name and a number (speed here, initiative there), shields ● and hull ■.
    const shields = ZONES.reduce((a, z) => a + s.shields[z], 0);
    const crits = s.cards.filter((c) => c.faceUp).length;
    v.label.element.classList.toggle('done', done);
    v.label.element.classList.toggle('acting', active);
    v.label.element.querySelector('.info')!.innerHTML =
      `<div class="${s.owner}"><span class="nm">${s.name}</span><span class="nms">${s.name.split(' ')[0]}${/ \d+$/.test(s.name) ? ` ${s.name.split(' ').pop()}` : ''}</span> <b title="Speed">⏵${s.speed}</b></div>` +
      // Capital ships carry too many shields and hull points for a row of pips: counts, in the same colours.
      `<div class="pips"><span class="sh" title="Shields">●${shields}</span> <span class="hu" title="Hull">■${left}</span>${crits ? `<span class="st" title="Critical damage"> ⚠${crits}</span>` : ''}</div>`;
    for (const z of ZONES) {
      const n = s.shields[z], el = v.shields[z];
      if (!el) continue;
      el.element.className = `fl-shield${n ? '' : ' down'}`;
      el.element.textContent = String(n);
    }
  }

  private removeView(id: string) {
    const v = this.views.get(id);
    if (!v) return;
    v.root.traverse((o) => { if (o instanceof CSS2DObject) o.element.remove(); });
    v.root.removeFromParent();
    this.views.delete(id);
  }

  clearShips() {
    for (const id of [...this.views.keys()]) this.removeView(id);
  }

  // ---------------- rings, odds, the action ring (as in the squadron game) ----------------

  /** Coloured rings under units: green for yours to choose or acting, red for targets. Others are cleared. */
  setRings(colors: Record<string, number>) {
    for (const [id, v] of this.views) {
      const c = colors[id];
      v.ring.visible = c !== undefined;
      v.label.element.classList.toggle('sel', c !== undefined);
      if (c !== undefined) (v.ring.material as THREE.MeshBasicMaterial).color.setHex(c);
    }
  }

  /** An odds line on units' name plates (attack targets), or none. */
  setOdds(odds: Record<string, string>) {
    for (const [id, v] of this.views) {
      const el = v.label.element.querySelector<HTMLElement>('.odds');
      if (!el) continue;
      const html = odds[id];
      el.hidden = !html;
      if (html) el.innerHTML = html;
    }
  }

  private chips = new THREE.Group();
  private chipsKey = '';
  clearChips() {
    for (const c of [...this.chips.children]) { if (c instanceof CSS2DObject) c.element.remove(); c.removeFromParent(); }
    this.chipsKey = '';
    if (this.hiddenLabel) { this.hiddenLabel.style.visibility = ''; this.hiddenLabel = null; }
    this.hideTip();
  }
  private hiddenLabel: HTMLElement | null = null;
  /** Hide a unit's name plate until the next clearChips (it would sit on the ghost or the ring). */
  hideLabelOf(id: string) {
    const v = this.views.get(id);
    if (!v) return;
    if (this.hiddenLabel && this.hiddenLabel !== v.label.element) this.hiddenLabel.style.visibility = '';
    v.label.element.style.visibility = 'hidden';
    this.hiddenLabel = v.label.element;
  }
  /** A point in the scene, in page pixels. */
  private screen(v: THREE.Vector3) {
    const p = v.clone().project(this.camera);
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: r.left + (p.x + 1) / 2 * r.width, y: r.top + (1 - p.y) / 2 * r.height };
  }

  /**
   * The squadron game's action ring: icon buttons around a unit, on the lower arc so its name plate stays clear.
   * Holding a button (or resting the mouse on it) shows what it does.
   */
  showRadial(pose: Pose, items: RadialItem[], opts: { key?: string; caption?: string; unitId?: string } = {}) {
    if (opts.key !== undefined && opts.key === this.chipsKey) return;
    this.clearChips();
    this.chipsKey = opts.key ?? '';
    if (!items.length) return;
    const el = document.createElement('div');
    el.className = 'radial';
    const n = items.length, from = 75, to = 285;
    const arc = ((to - from) * Math.PI) / 180;
    // Clear of the unit's hull on screen, so no button sits on the model; its name plate hides meanwhile.
    const view = opts.unitId ? this.views.get(opts.unitId) : undefined;
    let clear = 0;
    if (view) {
      const c = this.screen(toV3(pose.x, pose.y, 14));
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const q = this.screen(toV3(pose.x + dx * view.reach, pose.y + dy * view.reach, 14));
        clear = Math.max(clear, Math.hypot(q.x - c.x, q.y - c.y));
      }
      view.label.element.style.visibility = 'hidden';
      this.hiddenLabel = view.label.element;
    }
    const r = Math.min(Math.max(88, clear + 30, n > 1 ? (62 * (n - 1)) / arc : 0), Math.min(innerWidth, innerHeight) * 0.42);
    el.style.setProperty('--r', `${r.toFixed(0)}px`);
    items.forEach((it, i) => {
      const deg = it.angle ?? (n === 1 ? 180 : from + ((to - from) * i) / (n - 1));
      const rad = (deg * Math.PI) / 180;
      const b = this.radButton(it);
      b.style.setProperty('--x', `${Math.sin(rad).toFixed(3)}`);
      b.style.setProperty('--y', `${(-Math.cos(rad)).toFixed(3)}`);
      el.appendChild(b);
    });
    if (opts.caption) {
      const c = document.createElement('div');
      c.className = 'rad-caption';
      c.innerHTML = opts.caption + (n > 1 && items.some((it) => it.help) && matchMedia('(hover: none)').matches ? ' <span class="rad-help-hint">· hold a button for help</span>' : '');
      el.appendChild(c);
    }
    const obj = new CSS2DObject(el);
    obj.position.copy(toV3(pose.x, pose.y, 14));
    this.chips.add(obj);
  }

  /** One ring button; holding it (or resting the mouse on it) shows what it does. */
  private radButton(it: RadialItem): HTMLButtonElement {
    const b = document.createElement('button');
    b.className = `rad-item ${it.cls ?? ''}${it.active ? ' active' : ''}`;
    b.disabled = !!it.disabled;
    b.setAttribute('aria-label', it.title ?? it.label);
    b.innerHTML = `${it.icon}<span class="rad-label">${it.label}</span>${it.badge !== undefined ? `<span class="rad-badge">${it.badge}</span>` : ''}`;
    let held = false, timer = 0;
    const tip = () => this.showTip(b, it.title ?? it.label, it.help);
    b.addEventListener('pointerdown', (e) => { held = false; clearTimeout(timer); if (e.pointerType !== 'mouse') timer = window.setTimeout(() => { held = true; tip(); }, 450); });
    b.addEventListener('pointerup', () => { clearTimeout(timer); if (held) this.hideTip(2500); });
    b.addEventListener('pointercancel', () => { clearTimeout(timer); this.hideTip(held ? 2500 : 0); });
    b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { clearTimeout(timer); timer = window.setTimeout(tip, 350); } it.onHover?.(true); });
    b.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') { clearTimeout(timer); this.hideTip(); } it.onHover?.(false); });
    b.addEventListener('contextmenu', (e) => e.preventDefault());
    b.addEventListener('click', (e) => { e.stopPropagation(); if (held) { held = false; return; } this.hideTip(); if (!b.disabled) it.onClick(); });
    return b;
  }

  /** Which way a heading on the table points on screen, in degrees clockwise from screen-up (for placing ring buttons). */
  screenBearing(pose: Pose, h: number): number {
    const a = toV3(pose.x, pose.y, 14).project(this.camera);
    const b = toV3(pose.x + Math.cos(h) * 60, pose.y + Math.sin(h) * 60, 14).project(this.camera);
    // NDC x spans the width and y the height: scale x by the aspect to compare them in pixels.
    const dx = (b.x - a.x) * (this.camera.aspect || 1), dy = b.y - a.y;
    return ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
  }

  private tipEl: HTMLDivElement | null = null;
  private tipTimer = 0;
  showTip(anchor: HTMLElement, title: string, help?: string) {
    if (!help) return;
    clearTimeout(this.tipTimer);
    if (!this.tipEl) { this.tipEl = document.createElement('div'); this.tipEl.id = 'radtip'; document.body.appendChild(this.tipEl); }
    const t = this.tipEl;
    t.innerHTML = `<b>${title}</b><div>${help}</div>`;
    t.hidden = false;
    const r = anchor.getBoundingClientRect(), w = Math.min(280, innerWidth - 24);
    t.style.width = `${w}px`;
    t.style.left = `${Math.min(innerWidth - w - 12, Math.max(12, r.left + r.width / 2 - w / 2))}px`;
    const h = t.offsetHeight;
    t.style.top = `${r.top - h - 10 >= 8 ? r.top - h - 10 : Math.min(innerHeight - h - 8, r.bottom + 10)}px`;
  }
  hideTip(delay = 0) {
    clearTimeout(this.tipTimer);
    const go = () => { if (this.tipEl) this.tipEl.hidden = true; };
    if (delay) this.tipTimer = window.setTimeout(go, delay); else go();
  }

  // ---------------- obstacles and deployment ----------------

  /** Draw the obstacles: rock fields, debris and stations. */
  setObstacles(obstacles: FleetObstacle[]) {
    this.obstacleGroup.clear();
    obstacles.forEach((o, i) => {
      const poly = o.polygon.map((p) => { const v = toV3(p.x, p.y); return { x: v.x, z: v.z }; });
      const seed = i * 7.31 + 2.9;
      if (o.kind === 'asteroid') this.obstacleGroup.add(buildAsteroid(poly, seed));
      else if (o.kind === 'debris') this.obstacleGroup.add(buildDebris(poly, seed));
      else this.obstacleGroup.add(buildStation(poly));
    });
  }

  /** Light a player's deployment zone (a band along their edge), or clear it. */
  showDeployZone(near: boolean | null) {
    for (const c of [...this.zoneGroup.children]) { c.removeFromParent(); (c as THREE.Mesh).geometry?.dispose(); }
    if (near === null) return;
    const y0 = near ? 0 : H - DEPLOY_ZONE, y1 = near ? DEPLOY_ZONE : H;
    const color = near ? TEAM.p1 : TEAM.p2;
    const band = [{ x: 0, y: y0 }, { x: W, y: y0 }, { x: W, y: y1 }, { x: 0, y: y1 }];
    this.zoneGroup.add(flatShape(band, 0.4, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.1, depthWrite: false })));
    this.zoneGroup.add(lineLoop(band, 0.6, color, 0.6));
  }

  // ---------------- squadrons ----------------

  /** Build or update every squadron's view. */
  syncSquadrons(squadrons: FleetSquadron[], opts: { active?: string | null; activated?: (q: FleetSquadron) => boolean; ready?: (q: FleetSquadron) => boolean; hidden?: Set<string> } = {}) {
    this.squadronsForPick = squadrons.filter((q) => !q.destroyed && !opts.hidden?.has(q.id));
    for (const q of squadrons) {
      let v = this.views.get(q.id);
      if (q.destroyed) continue;
      if (!v) v = this.addSquadronView(q);
      this.setVisible(v, !opts.hidden?.has(q.id));
      // Still flying out of a carrier: its name plate waits until it's in place.
      if (this.launches.has(q.id)) v.label.visible = false;
      if (!v.root.userData.moving) this.placeView(v, q.pose);
      const def = sqDefOf(q);
      const left = squadronHull(q) - q.damage;
      v.label.element.classList.toggle('done', !!opts.activated?.(q) && opts.active !== q.id);
      v.label.element.classList.toggle('acting', opts.active === q.id);
      v.label.element.classList.toggle('ready', !!opts.ready?.(q));
      v.label.element.querySelector('.info')!.innerHTML =
        `<div class="${q.owner}">${q.leader ? `<span class="fl-lead" title="Led by ${q.leader.name.replace(/[<>"&]/g, '')}">★</span>` : ''}<span class="nm">${q.name.split(' ')[0]}</span><span class="nms">${q.name.split(' ')[0]}</span> <b title="Speed">${def.speed}</b></div><div class="pips"><span class="hu">${'■'.repeat(left)}</span></div>`;
    }
  }

  /** A squadron: three fighters in a V over a round base in the team colour. */
  private addSquadronView(q: FleetSquadron): ShipView {
    const def = sqDefOf(q);
    const color = TEAM[q.owner] ?? 0xffffff;
    const root = new THREE.Group();
    root.userData.owner = q.owner;
    const base = new THREE.Group();
    const disc = new THREE.Mesh(new THREE.CircleGeometry(SQUADRON_RADIUS, 32), new THREE.MeshBasicMaterial({ color: 0x0a1222, transparent: true, opacity: 0.8, depthWrite: false }));
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = 0.8;
    base.add(disc);
    const ring = new THREE.Mesh(new THREE.RingGeometry(SQUADRON_RADIUS - 1.6, SQUADRON_RADIUS, 40), new THREE.MeshBasicMaterial({ color: hot(color, 1.6), side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 1.2;
    base.add(ring);
    // A notch at the front so you can see which way it's flying.
    const notch = new THREE.Mesh(new THREE.CircleGeometry(2.2, 12), new THREE.MeshBasicMaterial({ color: hot(color, 2) }));
    notch.rotation.x = -Math.PI / 2;
    notch.position.set(SQUADRON_RADIUS - 3.5, 1.3, 0);
    base.add(notch);
    root.add(base);
    const model = new THREE.Group();
    const skin = q.owner === 'p1' ? 'blue' : 'red';
    const slots: [number, number][] = [[7, 0], [-5, 9], [-5, -9]];
    for (const [x, z] of slots) {
      const f = buildShip(def.model, color, skin).model;
      const box = new THREE.Box3().setFromObject(f);
      f.scale.setScalar(13 / Math.max(1, box.max.x - box.min.x));
      f.position.set(x, 0, z);
      model.add(f);
    }
    model.position.y = 16;
    root.add(model);
    const lbl = label('label sq', '<div class="info"></div><div class="odds" hidden></div>');
    lbl.center.set(0.5, 1);
    lbl.position.set(0, 30, 0);
    root.add(lbl);
    const selRing = unitRing(SQUADRON_RADIUS + 3);
    root.add(selRing);
    this.scene.add(root);
    const v: ShipView = { root, model, base, label: lbl, shields: {}, ring: selRing, phase: Math.random() * 6, lift: 16, mid: 16, reach: SQUADRON_RADIUS + 4 };
    this.views.set(q.id, v);
    return v;
  }

  /** A squadron flies straight to its new spot, turning to face the way it goes. */
  async animateSquadronMove(id: string, from: Pose, to: Pose) {
    const v = this.views.get(id);
    if (!v) return;
    await this.finishLaunch(id);
    v.root.userData.moving = true;
    const d = Math.hypot(to.x - from.x, to.y - from.y);
    const h = d > 1 ? Math.atan2(to.y - from.y, to.x - from.x) : to.h;
    this.placeView(v, from);
    const follow = this.ride(v);
    await this.frames(500 + d * 4, (t) => {
      const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      let dh = h - from.h;
      if (dh > Math.PI) dh -= 2 * Math.PI;
      if (dh < -Math.PI) dh += 2 * Math.PI;
      this.placeView(v, { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, h: from.h + dh * Math.min(1, t * 3) });
      follow(e);
    });
    v.root.userData.moving = false;
  }

  // ---------------- launching from a carrier ----------------

  /** The carrier's side a squadron leaves by: the one it's bound for; dead ahead, by turns (starboard first). */
  private launchSide(carrier: ShipView, q: FleetSquadron, turn: number): 1 | -1 {
    carrier.root.updateWorldMatrix(true, false);
    const across = carrier.root.worldToLocal(toV3(q.pose.x, q.pose.y)).z;
    return Math.abs(across) > 30 ? (across > 0 ? 1 : -1) : turn % 2 ? -1 : 1;
  }
  private launches = new Map<string, { skip: boolean; done: Promise<void> }>();
  /** How many squadrons are queued at each bay, so they leave one after another. */
  private bayQueue = new Map<string, number>();

  /** Put launching squadrons straight in their places (all of them, or one). Resolves once they're there. */
  async finishLaunch(id?: string) {
    const list = id ? [this.launches.get(id)] : [...this.launches.values()];
    for (const l of list) if (l) l.skip = true;
    await Promise.all(list.map((l) => l?.done));
  }

  /** Fly a squadron's fighters out of a carrier's bay to its place on the table (`pace` above 1: quicker, for a big wing). */
  launchSquadron(q: FleetSquadron, carrier: FleetShip, pace = 1): Promise<void> {
    const v = this.views.get(q.id), c = this.views.get(carrier.id);
    if (!v || !c || this.launches.has(q.id)) return Promise.resolve();
    const run = { skip: matchMedia('(prefers-reduced-motion: reduce)').matches, done: Promise.resolve() };
    this.launches.set(q.id, run);
    run.done = this.flyOut(q, carrier, v, c, run, pace).finally(() => this.launches.delete(q.id));
    return run.done;
  }

  private async flyOut(q: FleetSquadron, carrier: FleetShip, v: ShipView, c: ShipView, run: { skip: boolean }, pace: number) {
    this.setVisible(v, true);
    this.placeView(v, q.pose);
    v.label.visible = false;
    v.base.scale.setScalar(0.001);
    v.root.updateWorldMatrix(true, false);
    const turn = this.bayQueue.get(carrier.id) ?? 0;
    this.bayQueue.set(carrier.id, turn + 1);
    const side = this.launchSide(c, q, turn), lanes = lanesOf(carrier.typeId, side);
    const spot = c.root.worldToLocal(toV3(q.pose.x, q.pose.y)), bow = pastBow(carrier.typeId, side, spot.x, spot.z);
    const single = lanes.every((l) => l.gate[0] === lanes[0].gate[0]);
    // Everything is worked out in the squadron's own space, where its fighters live.
    const toLocal = (p: readonly [number, number, number]) => v.root.worldToLocal(c.root.localToWorld(new THREE.Vector3(p[0], p[1] + c.lift, p[2]))).setY(p[1] + c.lift - v.lift);
    const relH = carrier.pose.h - q.pose.h;
    const color = hot(TEAM[q.owner] ?? 0xffffff, 2.4);
    const fighters = v.model.children.slice(0, 3).map((f, i) => {
      const home = f.position.clone(), scale = f.scale.x, lane = lanes[i];
      const pts = lane.path.map(toLocal);
      const out = pts[pts.length - 1], far = out.distanceTo(home);
      const approach = home.clone().add(new THREE.Vector3(-Math.min(45, far * 0.35), 4, 0));
      // A long flight climbs a little on the way, clear of the ships it passes.
      if (bow) pts.push(toLocal(bow));
      else if (far > 160) pts.push(out.clone().lerp(approach, 0.5).setY(Math.max(out.y, 16) + Math.min(34, far * 0.08)));
      if (!bow) pts.push(approach);
      pts.push(home);
      const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
      const len = curve.getLength();
      const trail = Array.from({ length: TRAIL }, (_, k) => {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
        sp.scale.setScalar(5.5 - k * 0.2);
        sp.raycast = () => {};
        v.root.add(sp);
        return sp;
      });
      f.visible = false;
      return { f, home, scale, curve, len, trail, nose: lane.nose + relH, gate: lane.gate, gateY: toLocal(lane.gate), crossed: false, yaw: lane.nose + relH, bank: 0,
        start: turn * (single ? 1950 : 1300) + i * (single ? 650 : 130), ms: 1500 + len * 4.2 };
    });
    const total = Math.max(...fighters.map((x) => x.start + x.ms));
    const at = new THREE.Vector3(), tan = new THREE.Vector3();
    let clock = 0, last = performance.now();
    while (!run.skip && this.running && this.views.get(q.id) === v && clock < total) {
      await new Promise(requestAnimationFrame);
      const now = performance.now(), dt = Math.min(100, now - last) * this.speed * pace;
      last = now;
      clock += dt;
      const bob = c.model.position.y - c.lift - (v.model.position.y - v.lift);
      for (const x of fighters) {
        const t = THREE.MathUtils.clamp((clock - x.start) / x.ms, 0, 1);
        if (!t) continue;
        x.f.visible = true;
        // Eases off the deck, races away, and slows into formation.
        const e = t ** 1.3, u = e * e * (3 - 2 * e);
        x.curve.getPointAt(u, at);
        x.curve.getTangentAt(Math.min(0.999, u), tan);
        x.f.position.copy(at).y += bob * (1 - u);
        x.f.scale.setScalar(x.scale * Math.min(1, 0.3 + t * 7));
        // Nose along the flight path, but level while it rises out of a bay; it settles facing the squadron's way.
        const flat = Math.hypot(tan.x, tan.z);
        const want = flat > 0.35 ? Math.atan2(-tan.z, tan.x) : u < 0.5 ? x.nose : 0;
        const turnBy = Math.atan2(Math.sin(want - x.yaw), Math.cos(want - x.yaw)) * (1 - Math.exp(-dt / 90));
        x.yaw += turnBy;
        const settle = THREE.MathUtils.smoothstep(t, 0.86, 1);
        const yaw = x.yaw + Math.atan2(Math.sin(-x.yaw), Math.cos(-x.yaw)) * settle;
        x.bank += (THREE.MathUtils.clamp(-(turnBy / Math.max(1, dt)) * 260, -0.9, 0.9) - x.bank) * (1 - Math.exp(-dt / 140));
        x.f.rotation.set(x.bank * (1 - settle), yaw, flat > 0.35 ? Math.atan2(tan.y, flat) * 0.8 * (1 - settle) : 0, 'YZX');
        const burn = Math.sin(Math.PI * Math.min(1, t * 1.02)) ** 0.6;
        x.trail.forEach((sp, k) => {
          const back = u - (7 + k * 1.7) / x.len;
          sp.material.opacity = back > 0 ? burn * 0.34 * (1 - k / TRAIL) : 0;
          if (back > 0) { x.curve.getPointAt(back, sp.position); sp.position.y += v.model.position.y + bob * (1 - back); }
        });
        if (!x.crossed && at.distanceTo(x.gateY) < 14) { x.crossed = true; void this.gateFlash(c, x.gate, TEAM[q.owner] ?? 0xffffff); }
      }
      // The base lights up under them as they arrive.
      v.base.scale.setScalar(Math.max(0.001, THREE.MathUtils.smoothstep(clock, total - 550, total - 50)));
    }
    this.bayQueue.set(carrier.id, Math.max(0, (this.bayQueue.get(carrier.id) ?? 1) - 1));
    for (const x of fighters) {
      x.f.visible = true;
      x.f.position.copy(x.home);
      x.f.rotation.set(0, 0, 0, 'XYZ');
      x.f.scale.setScalar(x.scale);
      for (const sp of x.trail) { sp.removeFromParent(); sp.material.dispose(); }
    }
    v.base.scale.setScalar(1);
    v.label.visible = v.root.visible;
  }

  /** The bay's mouth or energy field lights up as a fighter goes through. */
  private async gateFlash(c: ShipView, gate: readonly [number, number, number], color: number) {
    const sp = this.shotFx.glow(this.shotFx.local(c.root.localToWorld(new THREE.Vector3(gate[0], gate[1] + c.lift, gate[2]))), hot(color, 1.6), 10, 0.8);
    await this.frames(420, (t) => { sp.scale.setScalar(6 + t * 9); sp.material.opacity = 0.8 * (1 - t) ** 2; });
    this.shotFx.drop(sp);
  }

  /** Cut to a carrier from off the side its first squadron leaves by, low enough to see into the bay, with room for where its squadrons go. */
  viewLaunch(carrier: FleetShip, squadrons: FleetSquadron[]) {
    const v = this.views.get(carrier.id);
    if (!v) return;
    this.glideId++;
    this.framed('launch');
    const p = toV3(carrier.pose.x, carrier.pose.y);
    const box = new THREE.Box3().setFromCenterAndSize(p, new THREE.Vector3(v.reach * 2, 0, v.reach * 2));
    // The nearest two: a far-off one would shrink the ship to a speck.
    const off = (q: FleetSquadron) => Math.hypot(q.pose.x - carrier.pose.x, q.pose.y - carrier.pose.y);
    for (const q of [...squadrons].sort((a, b) => off(a) - off(b)).slice(0, 2)) box.expandByPoint(toV3(q.pose.x, q.pose.y));
    const size = box.getSize(new THREE.Vector3()), target = box.getCenter(new THREE.Vector3()).lerp(p, 0.35).setY(v.mid * 0.6);
    const aspect = this.camera.aspect || 1.6;
    const d = Math.max(360, (Math.max(size.x, size.z) * 0.6) / (Math.tan((this.camera.fov * Math.PI) / 360) * Math.min(aspect, 1.5)));
    const h = carrier.pose.h, ahead = new THREE.Vector3(Math.cos(h), 0, -Math.sin(h)), right = new THREE.Vector3(-ahead.z, 0, ahead.x);
    this.controls.target.copy(target);
    this.camera.position.copy(target).addScaledVector(right, d * 0.8 * (squadrons[0] ? this.launchSide(v, squadrons[0], 0) : 1)).addScaledVector(ahead, d * 0.3).setY(d * 0.42);
    this.controls.update();
  }

  /** Where a squadron can move: a disc of its reach, and a ghost base at the chosen spot. */
  showReach(q: FleetSquadron, reach: number) {
    const color = TEAM[q.owner];
    const disc = new THREE.Mesh(new THREE.CircleGeometry(reach, 64), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.1, depthWrite: false }));
    disc.rotation.x = -Math.PI / 2;
    disc.position.copy(toV3(q.pose.x, q.pose.y, 0.5));
    this.overlay.add(disc);
    const edge = new THREE.Mesh(new THREE.RingGeometry(reach - 1.5, reach, 96), new THREE.MeshBasicMaterial({ color: hot(color, 1.4), transparent: true, opacity: 0.7, side: THREE.DoubleSide }));
    edge.rotation.x = -Math.PI / 2;
    edge.position.copy(toV3(q.pose.x, q.pose.y, 0.6));
    this.overlay.add(edge);
  }
  showSquadronGhost(p: Vec2 | null, ok = true, q?: FleetSquadron) {
    this.clearGhost();
    if (!p) return;
    const v = q ? this.views.get(q.id) : undefined;
    if (v && q && ok) {
      const copy = hologram(v.model);
      const holder = new THREE.Group();
      holder.add(copy);
      holder.position.copy(toV3(p.x, p.y));
      holder.rotation.y = Math.hypot(p.x - q.pose.x, p.y - q.pose.y) > 1 ? Math.atan2(p.y - q.pose.y, p.x - q.pose.x) : q.pose.h;
      this.ghost.add(holder);
    }
    const ring = new THREE.Mesh(new THREE.RingGeometry(SQUADRON_RADIUS - 2, SQUADRON_RADIUS, 40), new THREE.MeshBasicMaterial({ color: ok ? GHOST_BLUE : 0xff5a5a, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.copy(toV3(p.x, p.y, 2));
    this.ghost.add(ring);
  }

  /** Ring squadrons that can be chosen. */
  ringSquadrons(list: FleetSquadron[], color = 0x7cf0c5) {
    for (const q of list) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(SQUADRON_RADIUS + 3, SQUADRON_RADIUS + 5.5, 40), new THREE.MeshBasicMaterial({ color: hot(color, 1.5), side: THREE.DoubleSide }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.copy(toV3(q.pose.x, q.pose.y, 1.8));
      this.overlay.add(ring);
    }
  }

  /** Mark a squadron as a target (fill its base). */
  highlightSquadron(q: FleetSquadron, color: number, opacity = 0.45) {
    const disc = new THREE.Mesh(new THREE.CircleGeometry(SQUADRON_RADIUS + 2, 32), new THREE.MeshBasicMaterial({ color: hot(color, 1.3), transparent: true, opacity, depthWrite: false }));
    disc.rotation.x = -Math.PI / 2;
    disc.position.copy(toV3(q.pose.x, q.pose.y, 1.6));
    this.overlay.add(disc);
  }

  // ---------------- shield bubbles ----------------

  /** Lit slices: ship id → zone → colour (a target, or the zone a ship fires from). Cleared with the overlay. */
  private bubbleLit = new Map<string, Partial<Record<Zone, { color: number; strong: boolean }>>>();
  /** Slices rippling from a shield hit: until when (clock seconds), and where it struck (ship-local direction). */
  private bubbleFlash = new Map<string, Partial<Record<Zone, { until: number; dir: THREE.Vector3 }>>>();
  /** `strong`: a target (a bold pulse); otherwise the zone a ship fires from (a soft glow that doesn't fill the screen). */
  lightBubble(id: string, zone: Zone, color: number, strong = true) {
    this.bubbleLit.set(id, { ...this.bubbleLit.get(id), [zone]: { color, strong } });
  }
  /**
   * Slices only show while something is aimed at them (a strong pulse in the target or firing colour) or while
   * they flare from a shield hit. Shield counts on the far side of a ship hide unless the camera looks down.
   */
  private drawBubbles(t: number) {
    const cam = this.camera.position;
    for (const [id, v] of this.views) {
      if (!v.bubble) continue;
      const lit = this.bubbleLit.get(id), flash = this.bubbleFlash.get(id);
      for (const z of ZONES) {
        const m = v.bubble[z], u = m.material.uniforms;
        const f = flash?.[z];
        if (f && f.until > t) {
          u.uColor.value.setHex(0x5ab8ff);
          const left = (f.until - t) * this.speed / RIPPLE_S;
          u.uOpacity.value = 0.25 * left;
          u.uBoost.value = 1;
          u.uRipple.value = 1;
          u.uT.value = 1 - left;
          u.uHit.value.copy(f.dir);
          m.visible = true;
          continue;
        }
        u.uRipple.value = 0;
        const l = lit?.[z];
        if (l) {
          u.uColor.value.setHex(l.color);
          u.uOpacity.value = l.strong ? 0.95 + 0.35 * Math.sin(t * 5) : 0.28 + 0.06 * Math.sin(t * 3);
          u.uBoost.value = l.strong ? 1.8 : 0.8;
          m.visible = true;
          continue;
        }
        m.visible = false;
      }
      this.placeShieldNumbers(v, cam);
    }
  }
  /** Hide shield counts on the far side of a ship from the camera; looking down from above, show them all. */
  private placeShieldNumbers(v: ShipView, cam: THREE.Vector3) {
    const c = v.root.position;
    const to = new THREE.Vector3(cam.x - c.x, 0, cam.z - c.z);
    const flat = to.length();
    const pitch = Math.atan2(cam.y - c.y, flat); // 90°: straight down
    to.normalize();
    const p = new THREE.Vector3();
    for (const z of ZONES) {
      const o = v.shields[z];
      if (!o) continue;
      o.getWorldPosition(p);
      const dir = p.sub(c).setY(0).normalize();
      const show = pitch > 1.0 || dir.dot(to) > -0.25;
      o.element.style.opacity = show ? '' : '0';
    }
  }

  /** Highlight what an attack is aimed at: a hull zone, or a whole squadron. */
  highlightTarget(u: Unit, zone: Zone | null, color: number, opacity = 0.5) {
    if (isShip(u) && zone) this.highlightZone(u, zone, color, opacity);
    else if (!isShip(u)) this.highlightSquadron(u, color, opacity);
  }

  // ---------------- overlays ----------------

  clearOverlay() {
    this.bubbleLit.clear();
    for (const c of [...this.overlay.children]) { c.removeFromParent(); (c as THREE.Mesh).geometry?.dispose(); }
  }

  /** A zone's arc fanned out to long range, banded close / medium / long. */
  showArc(s: FleetShip, zone: Zone) {
    const [a1, a2] = arcAngles(defOf(s), zone);
    const bands: [number, number, number][] = [[0, RANGE.close, 0.16], [RANGE.close, RANGE.medium, 0.1], [RANGE.medium, RANGE.long, 0.06]];
    for (const [r0, r1, op] of bands) {
      const edge = (r: number) => Array.from({ length: 49 }, (_, i) => reachPoint(s, a1 + ((a2 - a1) * i) / 48, r, zone));
      this.overlay.add(flatShape([...edge(r1), ...edge(r0).reverse()], 0.4, new THREE.MeshBasicMaterial({ color: TEAM[s.owner], transparent: true, opacity: op, depthWrite: false, side: THREE.DoubleSide })));
    }
    this.highlightZone(s, zone, TEAM[s.owner], 0.45);
  }

  /** Fill one hull zone of a ship. */
  highlightZone(s: FleetShip, zone: Zone, color: number, opacity = 0.5) {
    // Bold for a target (drawn at 0.5 and up), soft for the zone a ship fires from.
    this.lightBubble(s.id, zone, hot(color, 1).getHex(), opacity >= 0.5);
    if (!basesShown()) return;
    const poly = zonePolygon(s, s.pose, zone);
    if (poly.length >= 3) this.overlay.add(flatShape(poly, 1.6, new THREE.MeshBasicMaterial({ color: hot(color, 1.3), transparent: true, opacity, depthWrite: false })));
  }

  /** A dashed line of sight between two zones. */
  showLine(a: Unit, az: Zone | null, b: Unit, bz: Zone | null, color = 0xffffff) {
    const p = aimPoint(a, az), q = aimPoint(b, bz);
    const g = new THREE.BufferGeometry().setFromPoints([toV3(p.x, p.y, 6), toV3(q.x, q.y, 6)]);
    const line = new THREE.Line(g, new THREE.LineDashedMaterial({ color, dashSize: 8, gapSize: 6, transparent: true, opacity: 0.9 }));
    line.computeLineDistances();
    this.overlay.add(line);
  }

  /** Ring the ships that can be chosen. */
  ringShips(ships: FleetShip[], color = 0x7cf0c5) {
    for (const s of ships) this.overlay.add(lineLoop(shipPolygon(s, s.pose).map((p, i, arr) => {
      // Push each corner out a little.
      const c = arr.reduce((a, q) => ({ x: a.x + q.x / 4, y: a.y + q.y / 4 }), { x: 0, y: 0 });
      return { x: p.x + (p.x - c.x) * 0.12 + Math.sign(p.x - c.x) * 4, y: p.y + (p.y - c.y) * 0.12 + Math.sign(p.y - c.y) * 4 };
    }), 2, hot(color, 1.5).getHex()));
  }

  // ---------------- the maneuver tool ----------------

  /**
   * The planned course from the ship's middle: one segment per point of speed,
   * bent at each numbered joint by its clicks. Faint whiskers at each joint show how far it may bend (`limits`).
   * Red when the move leaves the battle or ends on another ship.
   */
  showRuler(s: FleetShip, clicks: number[], limits: number[], bad = false) {
    this.clearRuler();
    // Amber, so it stands out against the blue ship models and the blue ghost.
    const col = bad ? 0xff5a5a : 0xffc24a;
    // Drawn over everything: ship models overhang their bases and would hide the tool.
    const strip = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.6, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
    const lineMat = (opacity: number) => new THREE.LineBasicMaterial({ color: col, transparent: true, opacity, depthTest: false, depthWrite: false });
    let h = s.pose.h;
    let f = { x: s.pose.x, y: s.pose.y };
    const half = 9;
    clicks.forEach((c, j) => {
      // How far this joint may bend, either way, from the heading it comes in on.
      const lim = limits[j] ?? 0;
      for (let k = -lim; k <= lim; k++) {
        const hk = h + k * YAW_CLICK;
        const g = new THREE.BufferGeometry().setFromPoints([toV3(f.x, f.y, 1.2), toV3(f.x + Math.cos(hk) * SPEED_SEGMENT * 0.55, f.y + Math.sin(hk) * SPEED_SEGMENT * 0.55, 1.2)]);
        const whisker = new THREE.Line(g, lineMat(k === 0 ? 0.45 : 0.8));
        whisker.renderOrder = 30;
        this.rulerGroup.add(whisker);
      }
      h += c * YAW_CLICK;
      const e = { x: f.x + Math.cos(h) * SPEED_SEGMENT, y: f.y + Math.sin(h) * SPEED_SEGMENT };
      const nx = -Math.sin(h) * half, ny = Math.cos(h) * half;
      const quad = [{ x: f.x + nx, y: f.y + ny }, { x: e.x + nx, y: e.y + ny }, { x: e.x - nx, y: e.y - ny }, { x: f.x - nx, y: f.y - ny }];
      const seg = flatShape(quad, 1.6, strip);
      const edge = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(quad.map((p) => toV3(p.x, p.y, 1.7))), lineMat(1));
      seg.renderOrder = edge.renderOrder = 31;
      this.rulerGroup.add(seg, edge);
      const tag = label(`fl-joint${c ? ' bent' : ''}${bad ? ' bad' : ''}`, String(j + 1));
      tag.position.copy(toV3(f.x, f.y, 3));
      this.rulerGroup.add(tag);
      f = e;
    });
  }
  clearRuler() {
    for (const c of [...this.rulerGroup.children]) {
      if (c instanceof CSS2DObject) c.element.remove();
      else (c as THREE.Mesh).geometry?.dispose();
      c.removeFromParent();
    }
  }
  /** Put away the tool and the ghost. */
  clearMove() { this.clearRuler(); this.clearGhost(); }

  /** A see-through copy of the ship at where a move ends, its base outline, and the path it flies there. */
  showGhost(s: FleetShip, pose: Pose, path: Pose[], bad = false) {
    this.clearGhost();
    const v = this.views.get(s.id);
    if (v) {
      const copy = hologram(v.model);
      copy.position.set(0, v.lift, 0);
      copy.rotation.set(0, 0, 0);
      const holder = new THREE.Group();
      holder.add(copy);
      holder.position.copy(toV3(pose.x, pose.y));
      holder.rotation.y = pose.h;
      this.ghost.add(holder);
    }
    // The ship stays tactical blue; a spot it can't use gets a red base outline.
    this.ghost.add(lineLoop(shipPolygon(s, pose), 2, bad ? 0xff5a5a : GHOST_BLUE, bad ? 1 : 0.7));
    const front = zonePolygon(s, pose, 'front');
    if (front.length >= 3) this.ghost.add(flatShape(front, 1.4, new THREE.MeshBasicMaterial({ color: GHOST_BLUE, transparent: true, opacity: 0.18, depthWrite: false })));
    const g = new THREE.BufferGeometry().setFromPoints(path.map((p) => toV3(p.x, p.y, 3)));
    this.ghost.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color: GHOST_BLUE, transparent: true, opacity: 0.85 })));
  }
  clearGhost() {
    for (const c of [...this.ghost.children]) {
      c.removeFromParent();
      // Ghost models share the live model's geometry: only dispose what the ghost itself built.
      if (!(c instanceof THREE.Group)) (c as THREE.Mesh).geometry?.dispose();
    }
  }

  // ---------------- input ----------------

  private downAt: { x: number; y: number } | null = null;
  private down(e: PointerEvent) { this.downAt = e.isPrimary && e.button === 0 ? { x: e.clientX, y: e.clientY } : null; }
  private up(e: PointerEvent) {
    if (!this.downAt || this.controls.moved) { this.downAt = null; return; }
    this.downAt = null;
    if (this.boardFirst && this.onBoard) {
      const p = this.boardPoint(e.clientX, e.clientY);
      if (p) { this.onBoard(p); return; }
    }
    const ship = this.shipAt(e.clientX, e.clientY);
    if (ship) { this.onShip?.(ship); return; }
    const p = this.boardPoint(e.clientX, e.clientY);
    if (p) this.onBoard?.(p);
  }
  private move(e: PointerEvent) {
    if (e.pointerType !== 'mouse' || this.downAt) return;
    if (this.onBoardHover) { const p = this.boardPoint(e.clientX, e.clientY); if (p) this.onBoardHover(p); }
  }
  private boardPoint(x: number, y: number): Vec2 | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1), this.camera);
    const hit = new THREE.Vector3();
    if (!ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -SHIP_HEIGHT / 2), hit)) return null;
    return { x: hit.x + W / 2, y: -hit.z + H / 2 };
  }
  private shipAt(x: number, y: number): string | null {
    const p = this.boardPoint(x, y);
    if (!p) return null;
    let best: string | null = null, bd = 40;
    // Squadrons first: they're small and often sit beside ships.
    for (const q of this.squadronsForPick) {
      const d = Math.hypot(q.pose.x - p.x, q.pose.y - p.y);
      if (d < SQUADRON_RADIUS + 6) return q.id;
    }
    for (const s of this.shipsForPick) {
      const d = Math.hypot(s.pose.x - p.x, s.pose.y - p.y);
      const reach = Math.max(baseOf(s).l * 0.6, 30);
      if (d < reach && d < bd + reach) { bd = d; best = s.id; }
    }
    return best;
  }

  // ---------------- animation ----------------

  private wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms / this.speed));
  private frames(ms: number, step: (t: number) => void) {
    return new Promise<void>((resolve) => {
      const start = performance.now(), dur = ms / this.speed;
      const tick = () => {
        const t = Math.min(1, (performance.now() - start) / dur);
        step(t);
        if (t < 1) requestAnimationFrame(tick); else resolve();
      };
      tick();
    });
  }

  /** Fly a ship along its path. */
  async animateMove(id: string, path: Pose[]) {
    const v = this.views.get(id);
    if (!v || path.length < 2) return;
    const lens = [0];
    for (let i = 1; i < path.length; i++) lens.push(lens[i - 1] + Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y));
    const total = lens[lens.length - 1] || 1;
    let lastH = path[0].h, bank = 0;
    this.placeView(v, path[0]);
    const follow = this.ride(v);
    await this.frames(900 + total * 5.5, (t) => {
      const e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      const d = e * total;
      let i = 1;
      while (i < path.length - 1 && lens[i] < d) i++;
      const a = path[i - 1], b = path[i], k = (d - lens[i - 1]) / Math.max(1e-6, lens[i] - lens[i - 1]);
      let dh = b.h - a.h;
      if (dh > Math.PI) dh -= 2 * Math.PI;
      if (dh < -Math.PI) dh += 2 * Math.PI;
      const h = a.h + dh * k;
      this.placeView(v, { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, h });
      follow(e);
      // Lean into the turn (heavy ships, gently), easing back level at the end.
      let turn = h - lastH;
      if (turn > Math.PI) turn -= 2 * Math.PI;
      if (turn < -Math.PI) turn += 2 * Math.PI;
      lastH = h;
      bank += (THREE.MathUtils.clamp(-turn * 18, -0.22, 0.22) - bank) * 0.12;
      v.model.rotation.x = bank * Math.sin(Math.PI * t);
    });
    v.model.rotation.x = 0;
  }

  private midOf(id: string) { return this.views.get(id)?.mid ?? SHIP_HEIGHT; }

  /**
   * The volley from one zone to another, with the squadron game's weapon effects: `looks` says each shot's
   * weapon (lasers in the firing side's colour, as in the squadron game; ion arcs; missiles; torpedoes).
   * Misses streak past the target. Shield and hull flashes come after, from `impact`.
   */
  async animateShots(a: Unit, az: Zone | null, b: Unit, bz: Zone | null, looks: ShotLook[], misses: boolean[] = []) {
    const p = aimPoint(a, az), q = aimPoint(b, bz);
    const from = toV3(p.x, p.y, this.midOf(a.id)), to = toV3(q.x, q.y, this.midOf(b.id));
    const dir = to.clone().sub(from).normalize();
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    const spread = Math.min(40, (this.views.get(a.id)?.reach ?? 30) * 0.3);
    const muzzle = (s = 0) => from.clone().addScaledVector(side, s * spread);
    const laser = LASER[a.owner] ?? 0xff4d4d;
    if (!isShip(a)) return this.fighterShots(a, b, to, looks, misses, laser);
    const fx = isShip(b) ? this.shotFx : this.flakFx;
    let delay = 0;
    await Promise.all(looks.map(async (look, i) => {
      const start = delay;
      delay += SHOT_TIMING[look].gap;
      await this.wait(start);
      const miss = !!misses[i];
      const jitter = new THREE.Vector3((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 14);
      const end = miss
        ? to.clone().addScaledVector(side, (i % 2 ? -1 : 1) * (30 + Math.random() * 30)).addScaledVector(dir, 120).add(jitter)
        : to.clone().add(jitter);
      await fx.shot(look, muzzle, end, look === 'ion' ? ION : laser, !miss, i);
    }));
  }

  /** A squadron attacks: its fighters fire in turn, one per die. A laser die is two pairs of bolts from the wing guns. */
  private async fighterShots(a: Unit, b: Unit, to: THREE.Vector3, looks: ShotLook[], misses: boolean[], laser: number) {
    const wing = this.views.get(a.id)?.model.children ?? [], prey = isShip(b) ? [] : this.views.get(b.id)?.model.children ?? [];
    let delay = 0;
    await Promise.all(looks.map(async (look, i) => {
      const start = delay;
      delay += look === 'laser' ? 260 : SHOT_TIMING[look].gap;
      await this.wait(start);
      const from = (wing[i % wing.length] ?? this.views.get(a.id)!.root).getWorldPosition(new THREE.Vector3());
      const at = prey.length ? prey[i % prey.length].getWorldPosition(new THREE.Vector3()) : to.clone();
      const dir = at.clone().sub(from).normalize(), side = new THREE.Vector3(-dir.z, 0, dir.x);
      const muzzle = (s = 0) => from.clone().addScaledVector(dir, 5).addScaledVector(side, s * 3);
      const miss = !!misses[i];
      if (miss) at.addScaledVector(side, (i % 2 ? -1 : 1) * (12 + Math.random() * 10)).addScaledVector(dir, 60);
      const spread = isShip(b) ? 12 : 4;
      const shots = look === 'laser' ? 4 : 1;
      await Promise.all(Array.from({ length: shots }, async (_, n) => {
        await this.wait(Math.floor(n / 2) * 110);
        const end = at.clone().add(new THREE.Vector3((Math.random() - 0.5) * spread, (Math.random() - 0.5) * spread * 0.5, (Math.random() - 0.5) * spread));
        await this.fighterFx.shot(look, muzzle, end, look === 'ion' ? ION : laser, !miss, shots > 1 ? n : i);
      }));
    }));
  }

  /**
   * Damage landing, as in the squadron game. Shields: that zone's slice of the bubble flares where the shot
   * struck (facing `from`) and a ring ripples across it, with sparks skittering off. Hull: a burst of sparks
   * and a flash on top of the hull, and the model jolts (`big` for heavy damage).
   */
  async impact(s: Unit, zone: Zone | null, hull: boolean, from?: Unit | null, big = false) {
    const v = this.views.get(s.id);
    if (!v) return;
    const bub = v.root.userData.bubble as { rx: number; ry: number; rz: number; cy: number } | undefined;
    // Sparks to suit the fight: small where fighters are hit, or do the hitting.
    const fx = !isShip(s) ? this.fighterFx : from && !isShip(from) ? this.flakFx : this.shotFx;
    if (!hull && zone && isShip(s) && bub) {
      // The struck point: towards the attacker (or the middle of the zone), on the bubble's surface.
      const [a1, a2] = arcAngles(defOf(s), zone);
      let dir = new THREE.Vector3(Math.cos((a1 + a2) / 2), 0.3, -Math.sin((a1 + a2) / 2));
      if (from) {
        const w = toV3(from.pose.x, from.pose.y, this.midOf(from.id));
        const loc = v.root.worldToLocal(w.clone()).sub(new THREE.Vector3(0, bub.cy, 0));
        dir = new THREE.Vector3(loc.x / bub.rx, Math.max(0.1, loc.y / bub.ry), loc.z / bub.rz);
      }
      dir.normalize();
      this.bubbleFlash.set(s.id, { ...this.bubbleFlash.get(s.id), [zone]: { until: this.clock.elapsedTime + RIPPLE_S / this.speed, dir } });
      const at = v.root.localToWorld(new THREE.Vector3(dir.x * bub.rx, bub.cy + dir.y * bub.ry, dir.z * bub.rz));
      this.flash(at, 0x5ab8ff, 300, 300);
      const pts = fx.burst(fx.local(at), hot(0x9fdcff, 2.6), 12, 26, 3.5);
      await this.frames(RIPPLE_S * 1000, (t) => pts.update(Math.min(1, t * 2)));
      pts.dispose();
      return;
    }
    // Hull: sparks on top of the hull (from the centre a big model would hide them), and a jolt.
    const top = v.root.position.clone().setY(v.lift + (v.mid - v.lift) * 2 - 4);
    if (zone && isShip(s)) {
      const q = aimPoint(s, zone);
      top.x = (top.x + toV3(q.x, q.y).x) / 2;
      top.z = (top.z + toV3(q.x, q.y).z) / 2;
    }
    const color = big ? 0xffd27a : 0xffa040;
    const lt = fx.local(top);
    const pts = fx.burst(lt, hot(color, 2.5), big ? 52 : 26, big ? 90 : 55, big ? 7 : 5);
    const flare = fx.glow(lt, hot(big ? 0xffe0a0 : color, big ? 4 : 3), big ? 40 : 22);
    this.flash(top, color, big ? 1100 : 500, big ? 500 : 300);
    void this.shake(s.id, big ? 450 : 300, (big ? 5 : 3) * Math.max(1, v.reach / 40));
    const size = big ? 40 : 22;
    await this.frames(big ? 650 : 480, (t) => {
      pts.update(t);
      flare.scale.setScalar(size * (1 + t * 2.5));
      flare.material.opacity = (1 - t) * (1 - t);
    });
    pts.dispose();
    fx.drop(flare);
  }

  /** Jolt a model (hull hit). The idle bob keeps its height. */
  async shake(id: string, ms = 300, amp = 3) {
    const v = this.views.get(id);
    if (!v || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    await this.frames(ms, (t) => {
      const k = amp * (1 - t);
      v.model.position.x = (Math.random() - 0.5) * k * 2;
      v.model.position.z = (Math.random() - 0.5) * k * 2;
    });
    v.model.position.x = v.model.position.z = 0;
  }

  /**
   * A unit blows up, as in the squadron game: for a ship, secondary blasts ripple across the hull first; then a
   * white-hot core, licks of fire, dark smoke, a ring racing out across the table, flying debris and a
   * shockwave, and wreckage that tumbles onto the table and fades.
   */
  async explode(id: string) {
    const v = this.views.get(id);
    if (!v) return;
    v.root.userData.dying = true;
    v.label.element.style.visibility = 'hidden';
    for (const z of ZONES) { const el = v.shields[z]?.element; if (el) el.style.visibility = 'hidden'; }
    const ship = !!v.root.userData.bubble;
    // Sized to the model: a fighter group's blast is a little wider than its base, capital ships' are far bigger.
    const k = ship ? Math.min(3, Math.max(1.2, v.reach / 45)) : 0.5;
    const at = v.root.position.clone().setY(v.mid);
    if (ship) {
      for (let i = 0; i < 3; i++) {
        const p = new THREE.Vector3((Math.random() - 0.5) * v.reach * 1.4, v.mid + 6, (Math.random() - 0.5) * v.reach * 0.4);
        void this.shotFx.fireballAt(v.root.localToWorld(p), 0.9 + k * 0.15);
        void this.shake(id, 260, 4 * k / 2);
        await this.wait(200);
      }
    }
    const tex = glowTexture();
    const sprite = (color: THREE.Color, blending: THREE.Blending = THREE.AdditiveBlending) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color, blending, depthWrite: false, transparent: true }));
      sp.position.copy(at);
      this.fx.add(sp);
      return sp;
    };
    const core = sprite(hot(0xfff2d0, 6));
    const fire = Array.from({ length: ship ? 9 : 6 }, () => {
      const sp = sprite(hot(Math.random() < 0.5 ? 0xff7a2a : 0xffb347, 3));
      sp.userData.off = new THREE.Vector3().randomDirection().multiplyScalar(14 * k);
      return sp;
    });
    const smoke = Array.from({ length: 5 }, () => {
      const sp = sprite(new THREE.Color(0x1a1a22), THREE.NormalBlending);
      sp.userData.off = new THREE.Vector3().randomDirection().multiplyScalar(22 * k).setY(Math.random() * 10 * k);
      return sp;
    });
    const wave = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 64), this.shotFx.additive(hot(0xffc27a, 2.5)));
    wave.rotation.x = -Math.PI / 2;
    wave.position.copy(at).setY(2);
    this.fx.add(wave);
    const debris = this.shotFx.burst(this.shotFx.local(at), hot(0xffd08a, 3), ship ? 120 : 70, (140 * k) / this.shotFx.scale, 6);
    this.flash(at, 0xff9944, 4000 * k, 900 * Math.min(k, 2));
    void this.wreckage(v, at, k);
    if (ship) void this.shotFx.shockwaveAt(at, 0xffffff, k / 2);
    await this.frames(1100 * (ship ? 1.45 : 1), (t) => {
      const e = 1 - Math.pow(1 - t, 3);
      core.scale.setScalar((30 + 90 * Math.min(1, t * 4)) * k);
      core.material.opacity = Math.max(0, 1 - t * 3);
      fire.forEach((f, i) => {
        f.position.copy(at).addScaledVector(f.userData.off, e * (1.5 + i * 0.2));
        f.scale.setScalar((20 + 70 * e) * k);
        f.material.opacity = (1 - t) * (1 - t);
      });
      smoke.forEach((sm) => {
        sm.position.copy(at).addScaledVector(sm.userData.off, e * 1.8);
        sm.scale.setScalar((30 + 90 * e) * k);
        sm.material.opacity = 0.7 * Math.sin(Math.min(1, t * 1.4) * Math.PI);
      });
      wave.scale.setScalar((10 + 130 * e) * k);
      (wave.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - t * 1.6);
      debris.update(t);
      v.root.scale.setScalar(Math.max(0.001, 1 - t * 2.5));
      v.model.rotation.y += 0.15;
    });
    for (const sp of [core, ...fire, ...smoke]) { sp.removeFromParent(); sp.material.dispose(); }
    wave.removeFromParent();
    wave.geometry.dispose();
    debris.dispose();
    this.removeView(id);
  }

  /**
   * Wreckage, as in the squadron game: hull fragments thrown out that tumble onto the table, skid, settle and
   * fade after a few seconds. Scenery: on its own clock, not awaited.
   */
  private async wreckage(v: ShipView, at: THREE.Vector3, k: number) {
    const n = Math.round(14 * Math.min(k, 3));
    const metal = new THREE.MeshStandardMaterial({ color: 0x8a909a, metalness: 0.7, roughness: 0.5, flatShading: true, transparent: true });
    const burnt = new THREE.MeshStandardMaterial({ color: 0x26262a, metalness: 0.4, roughness: 0.85, flatShading: true, transparent: true });
    const team = new THREE.MeshStandardMaterial({ color: TEAM[v.root.userData.owner as string] ?? 0xffffff, metalness: 0.4, roughness: 0.4, flatShading: true, transparent: true });
    const geos = [new THREE.TetrahedronGeometry(1), new THREE.BoxGeometry(1.6, 0.35, 1), new THREE.BoxGeometry(2.2, 0.5, 0.5)];
    const parts = Array.from({ length: n }, (_, i) => {
      const m = new THREE.Mesh(geos[i % geos.length], i % 5 === 0 ? team : i % 2 ? burnt : metal);
      const size = (2.5 + Math.random() * 4) * Math.sqrt(k) * 1.4;
      m.scale.setScalar(size);
      m.position.copy(at).add(new THREE.Vector3().randomDirection().multiplyScalar(4 * k));
      this.fx.add(m);
      const a = Math.random() * Math.PI * 2, sp = (40 + Math.random() * 90) * k;
      return {
        m, rest: size * 0.3,
        vel: new THREE.Vector3(Math.cos(a) * sp, 25 + Math.random() * 45 * k, Math.sin(a) * sp),
        spin: new THREE.Vector3().randomDirection().multiplyScalar(4 + Math.random() * 8),
      };
    });
    const life = 7, fadeFrom = 4.5;
    let last = performance.now(), age = 0;
    await new Promise<void>((done) => {
      const step = () => {
        const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        age += dt;
        for (const p of parts) {
          p.vel.y -= 160 * k * dt;
          p.m.position.addScaledVector(p.vel, dt);
          if (p.m.position.y < p.rest) {
            p.m.position.y = p.rest;
            p.vel.y = Math.abs(p.vel.y) > 20 ? -p.vel.y * 0.3 : 0;
            p.vel.x *= 0.6; p.vel.z *= 0.6;
            p.spin.multiplyScalar(0.5);
          }
          if (p.m.position.y <= p.rest + 0.01 && p.vel.y === 0) { p.vel.x *= 1 - 1.2 * dt; p.vel.z *= 1 - 1.2 * dt; p.spin.multiplyScalar(1 - 2.5 * dt); }
          p.m.rotation.x += p.spin.x * dt; p.m.rotation.y += p.spin.y * dt; p.m.rotation.z += p.spin.z * dt;
        }
        const fade = age < fadeFrom ? 1 : Math.max(0, 1 - (age - fadeFrom) / (life - fadeFrom));
        metal.opacity = burnt.opacity = team.opacity = fade;
        if (age < life) requestAnimationFrame(step); else done();
      };
      requestAnimationFrame(step);
    });
    for (const p of parts) p.m.removeFromParent();
    geos.forEach((g) => g.dispose());
    [metal, burnt, team].forEach((m) => m.dispose());
  }
}
