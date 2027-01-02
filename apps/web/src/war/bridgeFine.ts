// The bridge in detail: modelled plating, desks and window frames (tools/ground/kit_bridge.py) in scanned paint and metal, with screens that say something,
// under its own lights. It is laid out in metres, and bridge.ts puts it at the star map's scale. Loaded only when it is wanted.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import kit from '../assets/bridge/kit.glb?url';
import { rnd } from '../ground/battlefieldKit';
import { loadScans, part, surface, type Surface } from '../ground/battlefieldScans';
import { loadFine, makeFine } from '../ground/soldierFine';
import { dressSoldiers, type Wardrobe } from '../ground/soldierAsset';

/** Only these of what the battlefields share. */
const SCANS = import.meta.glob<string>(['../assets/battlefield/paint_*.webp', '../assets/battlefield/tread_*.webp'], { eager: true, query: '?url', import: 'default' });
export const load = () => Promise.all([loadScans({ ...SCANS, '../assets/bridge/kit.glb': kit }), loadFine()]);
/** What is put on while `make` is run, for the General: the same armour as in a detailed battle, cleaned up. */
let worn: Wardrobe | null = null;
export function smart<X>(make: () => X): X { dressSoldiers(worn = makeFine(0x33363b)); try { return make(); } finally { dressSoldiers(null); } }

/** Let the graphics card forget what the General wears: its pictures are out of sight of the materials. */
export const undress = () => worn?.release();

/** A light or screen: `k` how bright, with a picture if it is a screen. Bridge dims them, and turns the lights red. */
export type Glow = (color: number, k: number, map?: THREE.Texture) => THREE.Material;
const WALL = 8.35, BACK = -8, Q = Math.PI / 2;

function palette(unit: THREE.Vector4, glow: Glow) {
  const s = (o: Omit<Surface, 'sand'>) => surface({ sand: 0x3c4046, dust: 0.06, rust: 0, grime: 0.2, wear: 0.2, unit, ...o }), paint = (tint: number, o: Partial<Surface> = {}) => s({ scan: 'paint', per: 0.5, tint, rough: 1.05, ...o });
  return {
    deck: paint(0x2f353c, { per: 0.55, wear: 0.1, grime: 0.4, rough: 0.72, metal: 1.4 }), wall: paint(0x6d757d, { wear: 0.16 }), navy: paint(0x24405e, { wear: 0.26 }), trim: paint(0xb3761c, { wear: 0.4 }),
    trim2: paint(0x2a2f36, { per: 0.6, wear: 0.34, metal: 1.6, rough: 0.9 }), dark: paint(0x111418, { per: 0.6, wear: 0.16, rough: 1.2 }), bare: paint(0x868b90, { per: 0.8, metal: 2.5, rough: 0.8 }), copper: paint(0x8a4f30, { metal: 2.5, rough: 0.9 }),
    tread: s({ scan: 'tread', per: 1.1, tint: 0x4d535a, rough: 0.85 }), pad: paint(0x34302c, { per: 1.4, wear: 0, rough: 1.5, metal: 0, grime: 0.3 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x0a1016, roughness: 0.08, metalness: 0.7, envMapIntensity: 1.5 }),
    clear: new THREE.MeshStandardMaterial({ color: 0x8fa4b4, roughness: 0.05, metalness: 0.2, envMapIntensity: 0.3, transparent: true, opacity: 0.035, depthWrite: false }),
    lamp: glow(0x57c7ff, 1.15), warm: glow(0xffa75a, 1.25), pane: glow(0xdcecff, 0.95), led: glow(0x58c8ff, 0.9), amberled: glow(0xffa53a, 0.9), greenled: glow(0x59e0a0, 0.8),
  } as Record<string, THREE.Material>;
}

// ---- pictures on the screens
type Ink = CanvasRenderingContext2D;
const C = '#7fd4ff', DIM = '#2f6c8c', AMBER = '#ffb454', GREEN = '#6fe3b0', RED = '#ff6a55';
function sheet(w: number, h: number, draw: (g: Ink, r: () => number) => void, seed: number) {
  const c = document.createElement('canvas'), k = 1.5; c.width = w * k; c.height = h * k;
  const g = c.getContext('2d')!; g.scale(k, k);
  const back = g.createLinearGradient(0, 0, 0, h); back.addColorStop(0, '#08131c'); back.addColorStop(1, '#050b12'); g.fillStyle = back; g.fillRect(0, 0, w, h);
  g.lineWidth = 1.2; g.lineCap = 'round'; draw(g, rnd(seed));
  // The glass is darker toward its edges, and its rows just show.
  g.globalAlpha = 0.14; g.fillStyle = '#000'; for (let y = 0; y < h; y += 3) g.fillRect(0, y, w, 1); g.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
const say = (g: Ink, t: string, x: number, y: number, c = C, size = 13, bold = false) => { g.fillStyle = c; g.font = `${bold ? 700 : 500} ${size}px "Barlow", "Segoe UI", sans-serif`; g.fillText(t, x, y); };
const frame = (g: Ink, x: number, y: number, w: number, h: number, title = '') => { g.strokeStyle = DIM; g.globalAlpha = 0.8; g.strokeRect(x, y, w, h); g.globalAlpha = 1; if (title) { g.fillStyle = '#123246'; g.fillRect(x, y, w, 20); say(g, title, x + 8, y + 14.5, C, 12, true); } };
const bars = (g: Ink, r: () => number, x: number, y: number, n: number, w: number, names: string[] = []) => { for (let i = 0; i < n; i++) { const v = 0.3 + r() * 0.7, c = v < 0.42 ? AMBER : C; if (names[i]) say(g, names[i], x, y + i * 20 + 9, '#9fc3d6', 11); g.fillStyle = '#12303f'; g.fillRect(x + 74, y + i * 20, w - 74, 9); g.fillStyle = c; g.fillRect(x + 74, y + i * 20, (w - 74) * v, 9); } };

/** The space round the fleet, with what is known to be in it. */
const tactical = (seed: number) => sheet(960, 543, (g, r) => {
  const X = 335, Y = 282; frame(g, 14, 14, 640, 515, 'LONG WATCH  ·  LOCAL SPACE'); g.save(); g.beginPath(); g.rect(15, 35, 638, 493); g.clip();
  g.strokeStyle = DIM; for (let i = 1; i < 6; i++) { g.globalAlpha = 0.75 - i * 0.1; g.beginPath(); g.ellipse(X, Y, i * 72, i * 50, 0, 0, 7); g.stroke(); }
  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; g.globalAlpha = 0.3; g.beginPath(); g.moveTo(X + Math.cos(a) * 72, Y + Math.sin(a) * 50); g.lineTo(X + Math.cos(a) * 360, Y + Math.sin(a) * 250); g.stroke(); }
  g.globalAlpha = 1; const sweep = g.createLinearGradient(X, Y, X + 250, Y - 150); sweep.addColorStop(0, '#57c7ff55'); sweep.addColorStop(1, '#57c7ff08'); g.fillStyle = sweep; g.beginPath(); g.moveTo(X, Y); g.ellipse(X, Y, 360, 250, 0, -0.95, -0.35); g.fill();
  for (let i = 0; i < 9; i++) {
    const a = r() * 6.28, d = 90 + r() * 210, x = X + Math.cos(a) * d, y = Y + Math.sin(a) * d * 0.69, foe = i > 5, c = foe ? RED : GREEN;
    g.strokeStyle = g.fillStyle = c; g.beginPath(); if (foe) { g.moveTo(x, y - 8); g.lineTo(x + 8, y); g.lineTo(x, y + 8); g.lineTo(x - 8, y); g.closePath(); g.stroke(); } else { g.moveTo(x - 7, y + 6); g.lineTo(x, y - 8); g.lineTo(x + 7, y + 6); g.closePath(); g.fill(); }
    g.globalAlpha = 0.5; g.setLineDash([4, 5]); g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.3) * 90, y - r() * 50); g.stroke(); g.setLineDash([]); g.globalAlpha = 1; say(g, `${foe ? 'R' : 'W'}-${10 + Math.floor(r() * 80)}`, x + 12, y + 4, c, 11);
  }
  g.fillStyle = C; g.beginPath(); g.arc(X, Y, 6, 0, 7); g.fill(); g.restore();
  frame(g, 668, 14, 278, 250, 'CONTACTS'); for (let i = 0; i < 9; i++) { const foe = i > 5; say(g, `${foe ? 'R' : 'W'}-${10 + Math.floor(r() * 80)}`, 680, 56 + i * 23, foe ? RED : GREEN, 13, true); say(g, `${(r() * 90 + 4).toFixed(1)} km`, 752, 56 + i * 23, '#a9cfe2'); say(g, `${Math.floor(r() * 360)}°`, 838, 56 + i * 23, '#6e9db4'); say(g, foe ? 'HOSTILE' : 'FLEET', 882, 56 + i * 23, foe ? RED : DIM, 11); }
  frame(g, 668, 278, 278, 251, 'SENSORS'); bars(g, r, 682, 312, 10, 250, ['Forward', 'Port', 'Starboard', 'Aft', 'Thermal', 'Mass', 'Radio', 'Optical', 'Drift', 'Noise']);
}, seed);
/** The ship itself, deck by deck. */
const shipwise = (seed: number) => sheet(960, 543, (g, r) => {
  frame(g, 14, 14, 932, 300, 'HULL AND DECKS');
  g.strokeStyle = C; g.fillStyle = '#0f3247'; g.lineWidth = 2; g.beginPath(); g.moveTo(70, 190); g.lineTo(130, 128); g.lineTo(330, 112); g.lineTo(390, 76); g.lineTo(520, 76); g.lineTo(560, 112); g.lineTo(760, 124); g.lineTo(892, 172); g.lineTo(880, 196); g.lineTo(740, 226); g.lineTo(300, 244); g.lineTo(120, 232); g.closePath(); g.fill(); g.stroke(); g.save(); g.clip(); g.lineWidth = 1;
  for (let y = 92; y < 244; y += 19) { g.globalAlpha = 0.5; g.beginPath(); g.moveTo(60, y); g.lineTo(900, y); g.stroke(); let x = 80 + r() * 40; while (x < 880) { const w = 22 + r() * 62, v = r(); g.globalAlpha = 0.55; g.fillStyle = v > 0.94 ? AMBER : v > 0.6 ? '#2d7ea6' : '#16455f'; g.fillRect(x, y + 3, w, 13); x += w + 4; } }
  g.restore(); g.globalAlpha = 1; for (const [x, y, t] of [[450, 62, 'BRIDGE'], [92, 268, 'DRIVES'], [470, 268, 'HANGAR'], [800, 262, 'FORWARD GUNS']] as const) say(g, t, x, y, '#a9cfe2', 11, true);
  frame(g, 14, 328, 300, 201, 'POWER'); bars(g, r, 28, 362, 8, 272, ['Drive A', 'Drive B', 'Shields', 'Guns', 'Life', 'Sensors', 'Hangar', 'Reserve']);
  frame(g, 328, 328, 300, 201, 'REACTOR'); g.strokeStyle = GREEN; g.lineWidth = 2; g.beginPath(); for (let x = 0; x <= 270; x += 3) g.lineTo(343 + x, 430 + Math.sin(x / 17 + seed) * 24 + Math.sin(x / 5.1) * 9); g.stroke(); g.strokeStyle = AMBER; g.globalAlpha = 0.7; g.beginPath(); for (let x = 0; x <= 270; x += 3) g.lineTo(343 + x, 480 + Math.sin(x / 29) * 14); g.stroke(); g.globalAlpha = 1;
  frame(g, 642, 328, 304, 201, 'REPAIRS'); for (let i = 0; i < 7; i++) { say(g, `Frame ${20 + Math.floor(r() * 90)}`, 656, 368 + i * 22, '#a9cfe2'); say(g, ['plating', 'coolant', 'wiring', 'seals'][Math.floor(r() * 4)], 740, 368 + i * 22, '#6e9db4'); const ok = r() > 0.3; say(g, ok ? 'DONE' : 'OPEN', 890, 368 + i * 22, ok ? GREEN : AMBER, 12, true); }
}, seed);
/** Small ones: a list, a wave, a dial. */
const small = (seed: number) => sheet(420, 300, (g, r) => {
  const n = seed % 3; frame(g, 8, 8, 404, 284, ['COMMS', 'DRIVE', 'FLIGHT DECK'][n]);
  if (n === 0) { for (let i = 0; i < 5; i++) { g.strokeStyle = i === 2 ? AMBER : C; g.beginPath(); for (let x = 0; x < 250; x += 3) g.lineTo(20 + x, 58 + i * 46 + (r() - 0.5) * 24 * Math.exp(-(((x - 130 + i * 20) / 70) ** 2)) + Math.sin(x / 6) * 3); g.stroke(); say(g, `CH ${i + 1}`, 290, 62 + i * 46, '#a9cfe2', 13, true); say(g, r() > 0.4 ? 'CLEAR' : 'BUSY', 340, 62 + i * 46, r() > 0.4 ? GREEN : AMBER, 12); } }
  else if (n === 1) { for (const [x, v, c] of [[110, 0.72, C], [300, 0.55, GREEN]] as const) { g.lineWidth = 12; g.strokeStyle = '#12303f'; g.beginPath(); g.arc(x, 135, 62, 2.3, 7.1); g.stroke(); g.strokeStyle = c; g.beginPath(); g.arc(x, 135, 62, 2.3, 2.3 + 4.8 * v); g.stroke(); say(g, `${Math.round(v * 100)}%`, x - 20, 142, '#d5efff', 22, true); } g.lineWidth = 1.2; bars(g, r, 24, 222, 3, 370, ['Thrust', 'Heat', 'Trim']); }
  else for (let i = 0; i < 10; i++) { say(g, `${['Kestrel', 'Javelin', 'Anvil'][i % 3]} ${1 + Math.floor(i / 3)}`, 22, 54 + i * 24, '#a9cfe2', 14, true); g.fillStyle = '#12303f'; g.fillRect(130, 45 + i * 24, 160, 9); g.fillStyle = C; g.fillRect(130, 45 + i * 24, 60 + r() * 100, 9); say(g, r() > 0.3 ? 'READY' : 'FUELLING', 312, 54 + i * 24, r() > 0.3 ? GREEN : AMBER, 12); }
}, seed);

/** The room, in metres, the deck at 0 and the table in the middle. `unit`: where that is in the world, and its scale. */
export function room(unit: THREE.Vector4, glow: Glow) {
  const g = new THREE.Group(), mats = palette(unit, glow), r = rnd(11), still = new Map<string, THREE.BufferGeometry[]>(), tall = new Map<string, THREE.BufferGeometry[]>();
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
  // Everything of one surface is drawn in one go: what throws a shadow apart from what does not.
  const lay = (name: string, x = 0, y = 0, z = 0, turn = 0, wide = 1, into = still) => {
    m.compose(new THREE.Vector3(x, y, z), q.setFromAxisAngle(UP, turn), new THREE.Vector3(wide, 1, 1));
    for (const { slot, geo } of part(name)) { const c = geo.clone().applyMatrix4(m); into.set(slot, [...(into.get(slot) ?? []), c]); }
  };
  const show = (pic: THREE.Texture, w: number, h: number, x: number, y: number, z: number, turn = 0, tilt = 0, k = 0.85) => { const s = new THREE.Mesh(new THREE.PlaneGeometry(w, h), glow(0xffffff, k, pic)); s.rotation.set(tilt, turn, 0, 'YXZ'); s.position.set(x, y, z); g.add(s); return s; };

  for (let i = -6; i < 6; i++) for (let j = 0; j < 15; j++) { const x = (i + 0.5) * 1.5, z = -7.25 + j * 1.5, n = r(); if (Math.hypot(x, z) > 2.9) lay(n < 0.45 ? 'br_deck_a' : n < 0.86 ? 'br_deck_b' : 'br_deck_c', x, 0, z, Math.floor(r() * 4) * Q); }
  for (let i = 0; i < 24; i++) lay('br_step', 0, 0, 0, i / 12 * Math.PI);
  for (let i = 0; i < 12; i++) lay('br_table', 0, 0, 0, i / 6 * Math.PI, 1, tall);
  lay('br_lens', 0, 0, 0, 0, 1, tall);

  for (const [x, w] of [[-6.95, 3.1], [-3.6, 3.6], [0, 3.6], [3.6, 3.6], [6.95, 3.1]]) lay('br_window', x, 0, BACK, 0, w / 3.6);
  for (const x of [-8.45, -5.4, -1.8, 1.8, 5.4, 8.45]) lay('br_post', x, 0, BACK + 0.05);
  const plans = [tactical(3), shipwise(5)], minis = [6, 7, 8].map(small);
  for (const s of [-1, 1]) {
    const turn = -s * Q, x = s * WALL;
    for (let i = 0; i < 5; i++) {
      const z = -6 + i * 3.4, big = i % 2 === 0;
      lay(big ? 'br_wall_a' : 'br_wall_b', x, 0, z, turn); lay('br_rib', x, 0, z + 1.7, turn);
      if (big) show(plans[(i / 2 + (s > 0 ? 1 : 0)) % 2], 2.3, 1.3, x - s * 0.065, 2.15, z, turn); else show(minis[(i + (s > 0 ? 1 : 0)) % 3], 0.7, 0.45, x - s * 0.12, 2.45, z, turn);
    }
    for (const at of [3.3, 6]) {
      const X = s * at, Z = -6.1;
      lay('br_desk', X, 0, Z, 0, 1, tall);
      show(plans[at > 4 ? 0 : 1], 0.99, 0.56, X, 1.36, Z - 0.133, 0, -0.12, 0.75);
      for (const k of [-1, 1]) { const a = k * -0.42; show(minis[(at > 4 ? 1 : 0) + (k > 0 ? 1 : 0)], 0.46, 0.5, X + k * 0.78 + Math.sin(a) * 0.028, 1.36, Z - 0.06 + 0.028, a, -0.12, 0.75); }
    }
  }
  lay('br_chair', -3.1, 0, -5.0, -0.5, 1, tall); lay('br_chair', 6.15, 0, -5.05, 0.35, 1, tall);

  const MID = -0.6, OVER = 4.64;
  for (let i = 0; i < 24; i++) lay('br_halo', 0, OVER, MID, i / 12 * Math.PI);
  for (let i = -5; i < 5; i++) for (let j = 0; j < 10; j++) { const x = (i + 0.5) * 1.7, z = -7.15 + j * 1.7; if (Math.hypot(x, z - MID) > 6.4) lay(Math.abs(i + 0.5) === 2.5 ? 'br_ceil_b' : 'br_ceil_a', x, OVER + 0.16, z); }

  for (const [set, throws] of [[still, false], [tall, true]] as const) for (const [slot, geos] of set) {
    const mesh = new THREE.Mesh(mergeGeometries(geos)!, mats[slot] ?? mats.trim2); for (const x of geos) x.dispose();
    mesh.castShadow = throws; mesh.receiveShadow = true; g.add(mesh);
  }
  return g;
}

/** What shiny things on the bridge reflect: the room in rough, with its window, lamps and screens. */
export function around(renderer: THREE.WebGLRenderer) {
  const s = new THREE.Scene(), gen = new THREE.PMREMGenerator(renderer), plain = (c: number, k: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide });
  const put = (w: number, h: number, d: number, x: number, y: number, z: number, c: number, k: number) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), plain(c, k)); b.position.set(x, y, z); s.add(b); };
  put(18, 5, 26, 0, 1.2, 4, 0x1c242c, 0.55); put(16.6, 0.1, 24, 0, -1.1, 4, 0x1a2026, 0.5);
  put(16, 2.9, 0.1, 0, 1.6, -7.9, 0x24507c, 0.9); put(6, 2.4, 0.1, -4.5, 1.2, -7.8, 0x8fb8dc, 1.5);
  for (const x of [-8, 8]) { put(0.1, 0.12, 22, x, 2.6, 4, 0xffa75a, 9); for (let i = 0; i < 3; i++) put(0.1, 1.2, 2.2, x, 1, -6 + i * 6.8, 0x3a86ad, 1.6); }
  const ring = new THREE.Mesh(new THREE.TorusGeometry(5.4, 0.12, 6, 48).rotateX(Math.PI / 2), plain(0xdcecff, 9)); ring.position.set(0, 3.2, -0.6); s.add(ring);
  put(4, 0.05, 1, 0, 3.4, 9, 0xffe6c8, 5);
  const t = gen.fromScene(s, 0.02); gen.dispose();
  s.traverse((o) => { const k = o as THREE.Mesh; if (k.isMesh) { k.geometry.dispose(); (k.material as THREE.Material).dispose(); } });
  return t;
}
