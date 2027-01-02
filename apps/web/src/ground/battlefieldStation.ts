// The space station: metal decks cut into rooms by bulkheads, over a hull with its ring, arms and panels, a planet and stars below.
import * as THREE from 'three';
import type { GroundMap, Tile } from '@xw/ground';
import { hot } from '../visuals';
import { T, add, box, deck as platform, dome, dressing, mat, materials, merge, mottle, rnd, ladder, type Place } from './battlefieldKit';

// The deck stays a middling grey-blue, so the dark enemies, the pale team and the move outlines all read on it.
const steel = mat(0x8793a6, 0.55, 0.45), dark = mat(0x2c3442, 0.6, 0.5), hull = mat(0x56627a, 0.6, 0.5), white = mat(0xb4bfce, 0.5, 0.3), amber = mat(0xc98d2c, 0.6, 0.3), copper = mat(0x9a5f45, 0.45, 0.6), green = mat(0x4f7d68, 0.55, 0.4), solar = mat(0x1c3a7a, 0.3, 0.7), ink = mat(0x151a24, 0.7, 0.3);
/** The bright cut edge along the top of every wall, which reads as a cutaway. */
const cut = new THREE.MeshBasicMaterial({ color: 0xc3d2e6 });
const glow = (c: number, k: number) => new THREE.MeshBasicMaterial({ color: hot(c, k) });
const strip = glow(0x6fd6ff, 1.4), warm = glow(0xffb45a, 1.7), red = glow(0xff4a3a, 2), lime = glow(0x72ffb0, 1.6), core = glow(0x6fffd2, 2.2), guide = new THREE.MeshBasicMaterial({ color: 0x3f8fb8 });
const PAINT = { ink, amber, guide };
const glass = new THREE.MeshStandardMaterial({ color: 0x9fd0ff, roughness: 0.08, metalness: 0.6, transparent: true, opacity: 0.13, depthWrite: false });

/** Walls are cut off here, and are this thin, though each still fills its tile in the rules. */
export const HIGH = 1.85, THICK = 0.72;
/** Every bulkhead stands this far to the south of its tiles' middles, so more shows of whoever is just north of one. */
export const BACK = 0.2;
export const SIDES: Tile[] = [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }];
const walls = new WeakMap<GroundMap, Set<number>>();
export function isWall(m: GroundMap, x: number, y: number) {
  let s = walls.get(m);
  if (!s) {
    s = new Set();
    for (const p of m.pieces) if (p.look === 'wall') for (let i = 0; i < p.w; i++) for (let j = 0; j < p.h; j++) s.add((p.y + j) * 100 + p.x + i);
    walls.set(m, s);
  }
  return s.has(y * 100 + x);
}
/** A wall tile that stops at a doorway: a wall on one side of it and open deck on the other. `into` points into the opening. */
function jambs(m: GroundMap) {
  const out: { x: number; y: number; into: Tile }[] = [];
  for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) if (isWall(m, x, y)) for (const d of SIDES) {
    const ahead = { x: x + d.x, y: y + d.y };
    if (ahead.x >= 0 && ahead.y >= 0 && ahead.x < m.w && ahead.y < m.h && !isWall(m, ahead.x, ahead.y) && (isWall(m, x - d.x, y - d.y) || x - d.x < 0 || x - d.x >= m.w) && !isWall(m, x + d.y, y + d.x) && !isWall(m, x - d.y, y - d.x)) out.push({ x, y, into: d });
  }
  return out;
}
/** Whether the boarding craft is docked to the west. */
export const docksWest = (m: GroundMap) => m.evac[0].x < m.w / 2;
/** A tile's middle, in metres from the middle of the field. */
export const at = (m: GroundMap, x: number, y: number): [number, number] => [(x - (m.w - 1) / 2) * T, ((m.h - 1) / 2 - y) * T];

/** A run of bulkhead from (x0,z0) to (x1,z1), along one axis: plinth, panel, light strip and the bright cut edge. */
function run(o: THREE.Object3D, x0: number, z0: number, x1: number, z1: number) {
  const along = Math.abs(x1 - x0) > Math.abs(z1 - z0), len = along ? Math.abs(x1 - x0) : Math.abs(z1 - z0), x = (x0 + x1) / 2, z = (z0 + z1) / 2;
  const part = (thick: number, h: number, y: number, k: THREE.Material, l = len) => box(o, along ? l : thick, h, along ? thick : l, x, y, z, k);
  part(THICK, HIGH, HIGH / 2, steel); part(THICK + 0.14, 0.24, 0.12, dark); part(THICK + 0.08, 0.14, HIGH - 0.14, dark);
  part(THICK + 0.04, 0.05, 0.42, strip, len * 0.7); part(THICK + 0.05, 0.5, 1.15, hull, len * 0.62);
  part(THICK + 0.1, 0.07, HIGH + 0.035, cut);
}

/** A blinking or steaming thing is moved by the mesh it is in, as it is drawn. */
const each = (m: THREE.Mesh | THREE.Points, f: (t: number) => void) => { m.frustumCulled = false; m.onBeforeRender = () => f(performance.now() / 1000); };

export const STATION: Place = {
  dress(r) {
    const base = dressing(materials({ wall: 0x77839a, dark: 0x2c3442, trim: 0xd9a032, rock: 0x687387, crateA: 0x4e6e80, crateB: 0x8c6a3e, white: 0xb4bfce, lamp: 0x6fd6ff, warm: 0xffb468 }), r);
    /** Soft pieces keep their own meshes, to fly apart: one for each material. */
    const joined = (o: THREE.Object3D, build: (g: THREE.Group) => void) => { const g = new THREE.Group(); build(g); merge([g], o); for (const c of o.children as THREE.Mesh[]) if (c.material instanceof THREE.MeshBasicMaterial) c.castShadow = false; };
    return {
      ...base,
      wall(o, _w, _d, p, m) {
        o.position.z += BACK;
        // Tile by tile: a post, and an arm to each neighbouring wall (and out to the hull at the sides).
        for (let i = 0; i < p.w; i++) for (let j = 0; j < p.h; j++) {
          const tx = p.x + i, ty = p.y + j, x = (i - (p.w - 1) / 2) * T, z = ((p.h - 1) / 2 - j) * T, h = THICK / 2;
          const joins = SIDES.map((d) => isWall(m, tx + d.x, ty + d.y) || tx + d.x < 0 || tx + d.x >= m.w);
          box(o, THICK, HIGH, THICK, x, HIGH / 2, z, steel); box(o, THICK + 0.14, 0.24, THICK + 0.14, x, 0.12, z, dark); box(o, THICK + 0.1, 0.07, THICK + 0.1, x, HIGH + 0.036, z, cut);
          SIDES.forEach((d, k) => { if (!joins[k]) return; const far = tx + d.x < 0 || tx + d.x >= m.w ? T / 2 + 0.3 : T / 2; run(o, x + d.x * h, z - d.y * h, x + d.x * far, z - d.y * far); });
          // Where it stops at an opening: a door frame with a lamp.
          SIDES.forEach((d, k) => { if (joins[k] || !joins[k ^ 1] || joins[k ^ 2] || joins[k ^ 3]) return; const dx = x + d.x * 0.3, dz = z - d.y * 0.3; box(o, 0.34 + Math.abs(d.y) * 0.62, HIGH + 0.14, 0.34 + Math.abs(d.x) * 0.62, dx, (HIGH + 0.14) / 2, dz, dark); box(o, 0.14 + Math.abs(d.y) * 0.6, 0.04, 0.14 + Math.abs(d.x) * 0.6, dx, HIGH + 0.16, dz, amber); box(o, 0.06, 1.1, 0.06, x + d.x * 0.49, 1.05, z - d.y * 0.49, warm); });
        }
      },
      // A raised platform over a block of machinery.
      roof(o, w, d) { platform(o, w, d, { side: hull, post: dark, top: steel, edge: amber, light: strip }); },
      ladder(o, _w, _d, p) { ladder(o, p.up ?? 0, { rail: amber, rung: steel }); },
      pipes(o, w, d) {
        // A run of coolant pipes on saddles, waist high.
        const along = w >= d, long = Math.max(w, d) * 0.96, g = new THREE.Group(); g.rotation.y = along ? 0 : Math.PI / 2; o.add(g);
        const tube = (R: number, y: number, z: number, k: THREE.Material) => add(g, new THREE.CylinderGeometry(R, R, long, 12).rotateZ(Math.PI / 2), k, 0, y, z);
        tube(0.27, 0.34, 0.22, copper); tube(0.27, 0.34, -0.3, green); tube(0.2, 0.76, -0.04, white);
        for (let x = -long / 2 + 0.25; x <= long / 2; x += (long - 0.5) / Math.max(1, Math.round(long / 1.2))) { box(g, 0.16, 0.62, 1.12, x, 0.31, -0.04, dark); box(g, 0.12, 0.46, 0.46, x, 0.76, -0.04, dark); }
        box(g, 0.3, 0.12, 0.3, long * 0.18, 0.98, -0.04, amber); box(g, 0.08, 0.14, 0.4, long * 0.18, 1.06, -0.04, dark);
      },
      crates(o, w, d) {
        joined(o, (g) => {
          const n = Math.max(1, Math.round(w / T)), wide = w / n;
          for (let i = 0; i < n; i++) {
            const x = -w / 2 + wide * (i + 0.5), h = 0.84 + r() * 0.16, k = r() < 0.5 ? green : r() < 0.6 ? amber : hull;
            box(g, wide * 0.84, h, d * 0.8, x, h / 2, 0, k);
            for (const s of [-0.28, 0.28]) box(g, 0.1, h + 0.04, d * 0.84, x + s * wide, h / 2, 0, dark);
            box(g, wide * 0.9, 0.08, d * 0.86, x, h - 0.05, 0, dark); box(g, wide * 0.68, 0.06, d * 0.62, x, h + 0.02, 0, k); box(g, wide * 0.3, 0.06, 0.04, x, h * 0.62, d * 0.41, lime);
          }
        });
      },
      stack(o, w, d) {
        // Two shipping containers: full cover.
        joined(o, (g) => {
          [hull, amber].forEach((k, row) => {
            const y = 0.54 + row * 1.04;
            box(g, w * 0.9 - row * 0.1, 1, d * 0.9 - row * 0.1, 0, y, 0, k);
            for (let x = -w * 0.36; x <= w * 0.37; x += 0.36) box(g, 0.09, 0.86, d * 0.93 - row * 0.1, x, y, 0, dark);
            box(g, w * 0.95 - row * 0.1, 0.09, d * 0.95 - row * 0.1, 0, y + 0.5, 0, dark);
            if (row) for (let x = -w * 0.24; x <= w * 0.25; x += w * 0.24) box(g, w * 0.16, 0.06, d * 0.66, x, y + 0.57, 0, k);
          });
          box(g, 0.4, 0.07, 0.04, 0, 1.6, d * 0.42, warm);
        });
      },
      barrier(o, w, d) {
        joined(o, (g) => {
          const along = w >= d, long = Math.max(w, d) * 0.94;
          const part = (thick: number, h: number, y: number, k: THREE.Material, l = long) => box(g, along ? l : thick, h, along ? thick : l, 0, y, 0, k);
          part(0.8, 0.2, 0.1, dark); part(0.44, 0.7, 0.55, white); part(0.52, 0.1, 0.95, dark); part(0.46, 0.14, 0.72, amber, long * 0.8); part(0.47, 0.05, 0.42, strip, long * 0.5);
        });
      },
      console(o, w, d) {
        joined(o, (g) => {
          box(g, w * 0.86, 0.78, d * 0.5, 0, 0.39, -0.1, steel); box(g, w * 0.92, 0.09, d * 0.66, 0, 0.82, 0, dark);
          box(g, w * 0.8, 0.04, d * 0.34, 0, 0.89, 0.12, ink).rotation.x = 0.2;
          const n = Math.round(w / T) * 2;
          for (let i = 0; i < n; i++) { const x = -w * 0.4 + (w * 0.8 / n) * (i + 0.5); box(g, w * 0.64 / n, 0.3, 0.07, x, 1.07, -d * 0.2, dark); box(g, w * 0.54 / n, 0.22, 0.02, x, 1.08, -d * 0.2 + 0.045, i % 3 === 1 ? lime : strip); box(g, 0.1, 0.03, 0.08, x, 0.9, d * 0.16, i % 2 ? warm : red); }
        });
      },
      machine(o, w, d) {
        box(o, w * 0.9, 1.9, d * 0.94, 0, 0.95, 0, hull); box(o, w * 0.98, 0.3, d * 0.98, 0, 0.15, 0, dark); box(o, w * 0.94, 0.12, d * 0.96, 0, 1.92, 0, dark);
        for (const s of [-1, 1]) for (let k = 0; k < 4; k++) box(o, 0.03, 0.08, d * 0.6, s * w * 0.455, 0.6 + k * 0.28, 0, k % 2 ? strip : ink);
        for (const z of [-0.22, 0.22]) { add(o, new THREE.CylinderGeometry(0.3, 0.3, 0.14, 16), ink, 0, 2.02, z * d); add(o, new THREE.TorusGeometry(0.3, 0.04, 6, 20).rotateX(Math.PI / 2), white, 0, 2.1, z * d); }
        box(o, w * 0.5, 0.3, 0.03, 0, 1.4, d * 0.472, ink); box(o, w * 0.36, 0.06, 0.03, 0, 1.44, d * 0.485, lime);
      },
      reactor(o) {
        add(o, new THREE.CylinderGeometry(0.72, 0.82, 0.36, 8), dark, 0, 0.18);
        add(o, new THREE.CylinderGeometry(0.34, 0.34, 2.5, 20), core, 0, 1.55);
        for (const y of [0.5, 1.2, 1.9, 2.6]) add(o, new THREE.TorusGeometry(0.52, 0.09, 8, 28).rotateX(Math.PI / 2), steel, 0, y);
        add(o, new THREE.CylinderGeometry(0.6, 0.45, 0.3, 8), dark, 0, 2.92);
        for (let k = 0; k < 4; k++) { const a = k * 1.571 + 0.785; box(o, 0.14, 2.8, 0.14, Math.cos(a) * 0.66, 1.4, Math.sin(a) * 0.66, hull); }
        const l = new THREE.PointLight(0x6fffd2, 16, 13, 1.8); l.position.y = 2; o.add(l);
      },
    };
  },
  floor() {
    // Grated plate, in the holds and the core hall.
    const map = mottle({ seed: 8, base: '#566072', tones: ['18,24,36', '150,170,200'], specks: 0, speck: () => {} });
    const c = (map.image as HTMLCanvasElement).getContext('2d')!;
    c.fillStyle = 'rgba(12,16,26,.34)';
    for (let y = 10; y < 1024; y += 32) for (let x = 10; x < 1024; x += 64) c.fillRect(x, y, 46, 9);
    c.strokeStyle = 'rgba(12,16,26,.75)'; c.lineWidth = 7;
    for (let i = 0; i <= 1024; i += 256) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i, 1024); c.moveTo(0, i); c.lineTo(1024, i); c.stroke(); }
    return new THREE.MeshStandardMaterial({ map, roughness: 0.55, metalness: 0.35 });
  },
  scenery(g, r, W, H, m) {
    deck(g, W, H);
    markings(g, m);
    hullWall(g, W, H, docksWest(m) ? -1 : 1);
    below(g, r, W, H);
    craft(g, m, W);
  },
  weather(W, H, m) {
    const g = new THREE.Group();
    // Warning lamps on the door frames, blinking.
    const lamp = new THREE.MeshBasicMaterial(), dome_ = new THREE.SphereGeometry(0.07, 8, 6), ends = jambs(m);
    const lamps = new THREE.InstancedMesh(dome_, lamp, ends.length), q = new THREE.Matrix4();
    ends.forEach((e, i) => { const [x, z] = at(m, e.x, e.y); lamps.setMatrixAt(i, q.makeTranslation(x + e.into.x * 0.3, HIGH + 0.21, z - e.into.y * 0.3 + BACK)); });
    each(lamps, (t) => { lamp.color.copy(hot(0xff9a3a, 0.7 + 1.7 * Math.max(0, Math.sin(t * 3)))); });
    g.add(lamps);
    // Pulses of light climbing the core.
    const [rx, rz] = at(m, m.reactor.x, m.reactor.y);
    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.035, 6, 32).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: hot(0x6fffd2, 2), transparent: true, depthWrite: false }));
      ring.position.set(rx, 1, rz);
      each(ring, (t) => { const k = (t * 0.45 + i / 3) % 1; ring.position.y = 0.4 + k * 2.6; (ring.material as THREE.MeshBasicMaterial).opacity = 1 - k; });
      g.add(ring);
    }
    g.add(steam(m), navLights(W, H));
    return g;
  },
  edge: 0x8fc8ff,
  setting() {
    const sun = new THREE.DirectionalLight(0xe4ecff, 2.3);
    sun.position.set(-26, 36, 16);
    const sky = new THREE.Group(); sky.add(space());
    return { sky, fog: new THREE.Fog(0x070b18, 110, 420), sun, fill: new THREE.HemisphereLight(0xaac0ee, 0x3a3440, 1.45) };
  },
};

/** The deck plating, a tile to a plate, running a tile past the field on every side, with the hull's thickness under it. */
function deck(g: THREE.Group, W: number, H: number) {
  const map = mottle({ seed: 19, base: '#6e7a8e', tones: ['30,40,60', '175,190,215'], specks: 1500, speck: (c, x, y, r) => { c.fillStyle = r() < 0.5 ? 'rgba(220,232,250,.16)' : 'rgba(20,28,44,.2)'; c.fillRect(x, y, 3 + r() * 16, 1.5); } });
  const c = (map.image as HTMLCanvasElement).getContext('2d')!, r = rnd(27);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const px = x * 128, py = y * 128;
    c.fillStyle = r() < 0.5 ? `rgba(20,30,50,${r() * 0.14})` : `rgba(200,215,240,${r() * 0.08})`; c.fillRect(px, py, 128, 128);
    c.strokeStyle = 'rgba(20,26,40,.6)'; c.lineWidth = 4; c.strokeRect(px, py, 128, 128);
    c.strokeStyle = 'rgba(215,228,250,.22)'; c.lineWidth = 2; c.strokeRect(px + 4, py + 4, 120, 120);
    c.fillStyle = 'rgba(25,32,48,.65)';
    for (const [dx, dy] of [[13, 13], [115, 13], [13, 115], [115, 115]]) { c.beginPath(); c.arc(px + dx, py + dy, 3.5, 0, 6.3); c.fill(); }
  }
  const w = W + 2 * T, h = H + 2 * T;
  map.repeat.set(w / (8 * T), h / (8 * T));
  const top = new THREE.Mesh(new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map, roughness: 0.6, metalness: 0.3 }));
  top.receiveShadow = true; g.add(top);
  box(g, w, 2.4, h, 0, -1.22, 0, hull); box(g, w + 0.3, 0.3, h + 0.3, 0, -0.2, 0, dark); box(g, w + 0.2, 0.2, h + 0.2, 0, -2.3, 0, dark);
  // Ribs and lit ports down the hull's sides.
  for (let x = -w / 2 + 1.5; x < w / 2; x += 3) for (const s of [-1, 1]) { box(g, 0.3, 2.3, 0.3, x, -1.2, s * h / 2, dark); if (r() < 0.75) box(g, 1.1, 0.28, 0.05, x + 1.5, -1.25, s * (h / 2 + 0.02), r() < 0.7 ? warm : strip); }
  for (let z = -h / 2 + 1.5; z < h / 2; z += 3) for (const s of [-1, 1]) { box(g, 0.3, 2.3, 0.3, s * w / 2, -1.2, z, dark); if (r() < 0.75) box(g, 0.05, 0.28, 1.1, s * (w / 2 + 0.02), -1.25, z + 1.5, r() < 0.7 ? warm : strip); }
}

/** Paint on the deck: stripes across each doorway, guide lights down the long corridor, the core's ring and the docking marks. */
export function markings(g: THREE.Group, m: GroundMap, { ink, amber, guide }: Record<'ink' | 'amber' | 'guide', THREE.Material> = PAINT) {
  const flat = (w: number, d: number, x: number, z: number, k: THREE.Material, y = 0.03) => { const q = add(g, new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), k, x, y, z); q.castShadow = false; return q; };
  // A doorway: one or two open tiles in the line of a wall, which carries on beyond them on both sides.
  const side = (x: number, y: number, dx: number, dy: number) => { for (let i = 1; i <= 2; i++) if (isWall(m, x + dx * i, y + dy * i)) { const bx = x + dx * (i + 1), by = y + dy * (i + 1); return isWall(m, bx, by) || bx < 0 || bx >= m.w ? i : 9; } return 9; };
  for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
    const [px, pz] = at(m, x, y);
    for (const along of [true, false]) {
      const dx = along ? 1 : 0, dy = along ? 0 : 1;
      if (isWall(m, x, y) || side(x, y, dx, dy) + side(x, y, -dx, -dy) > 3) continue;
      flat(along ? T : 0.56, along ? 0.56 : T, px, pz, ink, 0.028);
      for (let k = -2; k <= 2; k++) flat(0.14, 0.4, px + (along ? k * 0.3 : 0), pz + (along ? 0 : k * 0.3), amber, 0.033).rotation.y = along ? 0.6 : 2.17;
    }
  }
  // The long corridor, between its two walls.
  const mid = at(m, 0, m.corridor ?? 0)[1] - T / 2;
  if (m.corridor !== undefined) for (let x = 0; x < m.w; x++) { const [px] = at(m, x, 0); flat(0.8, 0.07, px, mid, guide); for (const s of [-1, 1]) flat(0.22, 0.09, px, mid + s * (T - 0.14), guide); }
  const [rx, rz] = at(m, m.reactor.x, m.reactor.y);
  for (const [a, b, k] of [[1.35, 1.6, ink], [1.6, 1.72, amber], [1.2, 1.3, guide]] as const) add(g, new THREE.RingGeometry(a, b, 48).rotateX(-Math.PI / 2), k, rx, 0.034, rz).castShadow = false;
  // Chevrons pointing into the docking collar.
  const last = m.evac.at(-1)!, first = m.evac[0], [, za] = at(m, 0, first.y), [, zb] = at(m, 0, last.y), zm = (za + zb) / 2;
  const west = docksWest(m);
  for (let x = west ? 0 : first.x; x < (west ? last.x + 1 : m.w); x++) { const [px] = at(m, x, 0); for (const s of [-1, 1]) flat(0.8, 0.16, px, zm + s * 0.27, amber).rotation.y = s * (west ? -0.72 : 0.72); }
  for (const z of [za + T / 2, zb - T / 2]) for (let x = first.x; x <= last.x; x++) flat(T * 0.6, 0.14, at(m, x, 0)[0], z, amber);
}

/** The outer wall: glazed bays round the sides and back, and only a low rail to the south, where the camera looks in. */
function hullWall(g: THREE.Group, W: number, H: number, dock: number) {
  const bays = (len: number, place: (s: number) => [number, number], along: boolean) => {
    const n = Math.max(1, Math.round(len / 3)), each_ = len / n;
    const part = (s: number, y: number, l: number, h: number, t: number, k: THREE.Material) => { const [x, z] = place(s); return box(g, along ? l : t, h, along ? t : l, x, y, z, k); };
    part(0, 0.3, len, 0.6, 0.4, steel); part(0, 0.64, len, 0.08, 0.5, dark); part(0, HIGH - 0.08, len, 0.16, 0.34, steel); part(0, HIGH + 0.035, len, 0.07, 0.42, cut); part(0, 0.3, len * 0.99, 0.05, 0.43, strip);
    for (let i = 0; i <= n; i++) part(-len / 2 + i * each_, HIGH / 2, 0.26, HIGH, 0.5, dark);
    for (let i = 0; i < n; i++) { const q = part(-len / 2 + (i + 0.5) * each_, 1.32, each_ - 0.26, 1.28, 0.05, glass); q.castShadow = false; }
  };
  const x = W / 2 + 0.26, z = H / 2 + 0.26;
  bays(2 * x, (s) => [s, -z], true);
  // The wall on the docking side stops either side of the docking collar.
  const gapA = H / 2 - 5.6 * T, gapB = H / 2 - 0.4 * T;
  bays(2 * z, (s) => [-x * dock, s], false);
  bays(gapA + z, (s) => [x * dock, (gapA - z) / 2 + s], false);
  if (z - gapB > 0.5) bays(z - gapB, (s) => [x * dock, (gapB + z) / 2 + s], false);
  box(g, 2 * x, 0.16, 0.3, 0, 0.08, z, dark);
  for (let k = -x; k <= x + 0.01; k += (2 * x) / 12) { box(g, 0.12, 0.42, 0.12, k, 0.21, z + 0.5, steel); box(g, 0.14, 0.08, 0.14, k, 0.46, z + 0.5, strip); }
  box(g, 2 * x, 0.07, 0.07, 0, 0.36, z + 0.5, steel);
}

/** A beam of open girders from one point to another. */
function truss(g: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, wide: number) {
  const o = new THREE.Group(), len = a.distanceTo(b);
  o.position.copy(a).add(b).multiplyScalar(0.5); o.lookAt(b.clone()); g.add(o);
  for (const x of [-1, 1]) for (const y of [-1, 1]) box(o, 0.24, 0.24, len, x * wide / 2, y * wide / 2, 0, steel);
  for (let z = -len / 2; z <= len / 2; z += wide * 1.4) { for (const s of [-1, 1]) { box(o, wide, 0.14, 0.14, 0, s * wide / 2, z, hull); box(o, 0.14, wide, 0.14, s * wide / 2, 0, z, hull); } box(o, 0.12, 0.12, wide * 1.7, 0, wide / 2, z + wide * 0.7, hull).rotation.y = 0.78; }
}

/** The rest of the station, all below the deck: a great ring, arms out to it, panels, tanks and a mast. */
function below(g: THREE.Group, r: () => number, W: number, H: number) {
  const y = -11, R = 46, v = (x: number, y_: number, z: number) => new THREE.Vector3(x, y_, z);
  add(g, new THREE.TorusGeometry(R, 2.3, 10, 120).rotateX(Math.PI / 2), hull, 0, y);
  for (const k of [-1.1, 1.1]) add(g, new THREE.TorusGeometry(R + k * 2.1, 0.3, 6, 120).rotateX(Math.PI / 2), dark, 0, y + 1.4);
  for (let i = 0; i < 130; i++) { const a = (i / 130) * Math.PI * 2; box(g, 1.1, 0.16, 0.45, Math.cos(a) * R, y + 2.3, Math.sin(a) * R, r() < 0.55 ? warm : r() < 0.3 ? strip : white).rotation.y = -a + Math.PI / 2; }
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; box(g, 4.4, 5, 6, Math.cos(a) * R, y, Math.sin(a) * R, dark).rotation.y = -a; }
  for (const a of [0.55, 2.59, 3.69, 5.73]) truss(g, v(Math.cos(a) * 8, -3, Math.sin(a) * 8), v(Math.cos(a) * (R - 2), y, Math.sin(a) * (R - 2)), 2.2);
  // Solar wings on booms to east and west, and north.
  for (const [sx, sz] of [[-1, 0], [1, 0], [0, -1]]) {
    const far = sx ? W / 2 + 22 : H / 2 + 24, end = v(sx * far, -6, sz * far);
    truss(g, v(sx * (W / 2 + 1), -1.6, sz * (H / 2 + 1)), end, 1.2);
    for (const side of [-1, 1]) for (let k = 0; k < 2; k++) {
      const wing = new THREE.Group(), near = (sx ? W / 2 : H / 2) + 6 + k * 9;
      wing.position.set(sx ? sx * near : side * 8, -4.3 - k, sx ? side * 8 : sz * near); wing.rotation.y = sx ? 0 : Math.PI / 2; g.add(wing);
      box(wing, 7.6, 0.12, 13, 0, 0, 0, steel);
      for (let i = -1.5; i <= 1.5; i++) for (let j = -3; j <= 3; j++) box(wing, 1.66, 0.08, 1.62, i * 1.84, 0.1, j * 1.8, solar);
    }
  }
  // Tanks, a lower deck and a keel slung beneath.
  box(g, W * 0.6, 3, H * 0.55, 0, -4, 0, dark);
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { add(g, new THREE.CylinderGeometry(3.2, 3.2, 12, 20).rotateX(Math.PI / 2), white, x * (W / 2 - 2), -5.4, z * (H / 4)); add(g, new THREE.TorusGeometry(3.3, 0.25, 6, 24), amber, x * (W / 2 - 2), -5.4, z * (H / 4)); }
  add(g, new THREE.CylinderGeometry(5, 3, 14, 12), hull, 0, -12); add(g, new THREE.CylinderGeometry(3.4, 3.4, 0.4, 12), strip, 0, -15);
  // A mast with its dish, off the north-east corner.
  const mx = W / 2 + 8, mz = -H / 2 - 6;
  truss(g, v(W / 2, -2, -H / 2), v(mx, -2, mz), 0.8); box(g, 0.3, 9, 0.3, mx, 1, mz, steel);
  const dish = add(g, new THREE.SphereGeometry(2.6, 24, 10, 0, Math.PI * 2, 0, 0.75), white, mx, 5.6, mz); dish.rotation.set(2.5, 0, 0.5); (dish.material as THREE.Material).side = THREE.DoubleSide;
}

/** The team's boarding craft, clamped to a collar off the side of the docking deck where the way out is. */
function craft(all: THREE.Group, m: GroundMap, W: number) {
  const first = m.evac[0], last = m.evac.at(-1)!, mid = (at(m, 0, first.y)[1] + at(m, 0, last.y)[1]) / 2, x = W / 2, z = 0, g = new THREE.Group();
  g.position.z = mid; g.rotation.y = docksWest(m) ? Math.PI : 0; all.add(g);
  const paint = mat(0xd5deea, 0.45, 0.35), blue = mat(0x2f74c8, 0.5, 0.3);
  // The collar: a frame at the hull, and a short tube.
  for (const s of [-1, 1]) { box(g, 0.6, 2.5, 0.4, x + 0.3, 1.25, z + s * 2.3, dark); box(g, 0.1, 2.1, 0.12, x + 0.02, 1.15, z + s * 2.1, lime); }
  box(g, 0.6, 0.22, 5, x + 0.3, 2.56, z, dark); box(g, 0.64, 0.07, 5.04, x + 0.3, 2.7, z, amber);
  box(g, 3, 0.18, 3.4, x + 1.8, -0.1, z, dark); for (let k = 0; k < 4; k++) box(g, 0.22, 0.3, 3.8, x + 0.8 + k * 0.7, 0.05, z, hull);
  const o = new THREE.Group(); o.position.set(x + 6.4, 0, z); g.add(o);
  box(o, 6, 1.7, 3.8, 0, 0.75, 0, paint); box(o, 4.4, 0.6, 3, -0.3, 1.9, 0, paint); box(o, 6.1, 0.28, 3.9, 0, 0.55, 0, blue); box(o, 4.5, 0.12, 0.5, -0.3, 2.24, 0, blue);
  const nose = add(o, new THREE.CylinderGeometry(0.55, 2.1, 2.8, 4, 1).rotateY(Math.PI / 4).rotateZ(-Math.PI / 2), paint, 4.4, 0.75, 0); nose.scale.set(1, 0.72, 1.25);
  box(o, 1.3, 0.14, 2, 3.5, 1.62, 0, ink).rotation.z = -0.36;
  for (const s of [-1, 1]) {
    box(o, 3, 0.2, 2.2, -1, 0.7, s * 2.8, paint); box(o, 3.02, 0.22, 0.4, -1, 0.7, s * 3.7, blue);
    add(o, new THREE.CylinderGeometry(0.55, 0.65, 3.4, 16).rotateZ(Math.PI / 2), hull, -1.6, 1, s * 2.4);
    add(o, new THREE.CircleGeometry(0.46, 16).rotateY(-Math.PI / 2), strip, -3.32, 1, s * 2.4);
    for (let k = -1; k <= 1; k++) box(o, 0.5, 0.24, 0.04, k * 1.1 + 0.4, 1.15, s * 1.92, warm);
  }
}

/** Puffs of steam venting from the pipes. */
function steam(m: GroundMap) {
  const from: number[] = [], seed: number[] = [], r = rnd(73), t = { value: 0 };
  for (const p of m.pieces) if (p.look === 'pipes') {
    const [x, z] = at(m, p.x + (p.w - 1) / 2, p.y + (p.h - 1) / 2), sx = (r() - 0.5) * (p.w - 1) * T, sz = (r() - 0.5) * (p.h - 1) * T;
    for (let i = 0; i < 14; i++) { from.push(x + sx, 0.95, z + sz); seed.push(r()); }
  }
  const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(from, 3)).setAttribute('seed', new THREE.Float32BufferAttribute(seed, 1));
  const puffs = new THREE.Points(geo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { t },
    vertexShader: 'uniform float t; attribute float seed; varying float a; void main(){ float k = fract(t * .35 + seed); vec3 q = position + vec3(sin(seed * 40.) * k * .5, k * 1.3, cos(seed * 27.) * k * .5); a = (1. - k) * smoothstep(0., .12, k) * step(fract(t * .11 + position.x * .37), .55); vec4 v = modelViewMatrix * vec4(q,1.); gl_PointSize = clamp((220. + k * 650.) / -v.z, 2., 90.); gl_Position = projectionMatrix * v; }',
    fragmentShader: 'varying float a; void main(){ float d = smoothstep(.5, .05, length(gl_PointCoord - .5)); gl_FragColor = vec4(.82, .88, .95, d * a * .2); }',
  }));
  puffs.renderOrder = 4; each(puffs, (s) => { t.value = s; });
  return puffs;
}

/** Red and white beacons out on the structure, winking in turn. */
function navLights(W: number, H: number) {
  const g = new THREE.Group(), R = 46, spots = [[W / 2 + 22, -5.4, 0], [-W / 2 - 22, -5.4, 0], [0, -5.4, -H / 2 - 24], [W / 2 + 8, 5.8, -H / 2 - 6], [R * 0.71, -7, R * 0.71], [-R * 0.71, -7, R * 0.71], [R * 0.71, -7, -R * 0.71], [-R * 0.71, -7, -R * 0.71]];
  const geo = new THREE.SphereGeometry(0.3, 8, 6);
  spots.forEach(([x, y, z], i) => {
    const k = new THREE.MeshBasicMaterial(), lamp = new THREE.Mesh(geo, k);
    lamp.position.set(x, y, z);
    each(lamp, (t) => { k.color.copy(hot(i % 2 ? 0xff4a3a : 0xdfe8ff, 0.4 + (Math.sin(t * 2.2 + i * 1.3) > 0.85 ? 3 : 0))); });
    g.add(lamp);
  });
  return g;
}

/** Open space all round, above and below: drifting stars, a band of dust, a sun's glare and a great planet under the north-west with its moon. */
function space() {
  return dome(`
    vec3 c = vec3(.006,.010,.028);
    float band = exp(-pow(dot(d, normalize(vec3(.5,.7,.3))) * 3.2, 2.));
    c += vec3(.045,.028,.085) * band * (.6 + .4 * sin(d.x * 9. + sin(d.z * 7.) * 2.) * sin(d.y * 8. + d.x * 5.));
    float a = t * .0035; vec3 s = vec3(cos(a) * d.x - sin(a) * d.z, d.y, sin(a) * d.x + cos(a) * d.z);
    for (int i = 0; i < 3; i++) {
      float n = 70. + float(i) * 55.; vec3 q = s * n, id = floor(q), f = fract(q) - .5;
      float h = fract(sin(dot(id, vec3(12.99, 78.23, 37.72))) * 43758.55);
      vec3 off = (vec3(fract(h * 17.), fract(h * 31.), fract(h * 53.)) - .5) * .5;
      float star = smoothstep(.2, 0., length(f - off)) * step(.93 - band * .04, h);
      c += mix(vec3(.75,.85,1.), vec3(1.,.85,.65), fract(h * 91.)) * star * (.35 + fract(h * 7.)) * (.85 + .15 * sin(t * (1. + fract(h * 13.) * 2.) + h * 90.));
    }
    // The planet: banded, lit from the west, with a thin blue air round it.
    vec3 P = normalize(vec3(-.50,-.46,-.72)); float R = .34, k = acos(clamp(dot(d, P), -1., 1.));
    if (k < R) {
      vec3 u = normalize(cross(P, vec3(0.,1.,0.))), v = cross(u, P); vec2 p = vec2(dot(d, u), dot(d, v)) / sin(R);
      vec3 N = vec3(p, sqrt(max(0., 1. - dot(p, p))));
      float lon = atan(N.x, N.z) + t * .004, lat = N.y + .05 * sin(lon * 5. + N.y * 9.) + .025 * sin(lon * 13. - N.y * 23.);
      vec3 land = mix(vec3(.10,.20,.34), vec3(.26,.40,.50), .5 + .5 * sin(lat * 15.));
      land = mix(land, vec3(.55,.40,.30), smoothstep(.55, .95, sin(lat * 6.5 + 1.3)));
      land += .09 * sin(lat * 47. + sin(lon * 4.) * 2.);
      float day = smoothstep(-.25, .65, dot(N, normalize(vec3(-.65,.35,.6))));
      c = land * (.06 + day * 1.) + vec3(.2,.45,.8) * pow(1. - N.z, 3.) * (.25 + day);
    } else c += vec3(.16,.38,.75) * exp(-(k - R) * 55.) * .7;
    // A small grey moon, low enough to hang over the bulkheads when looking along the deck.
    vec3 M = normalize(vec3(-.45,.10,-.89)); float mr = .045, mk = acos(clamp(dot(d, M), -1., 1.));
    if (mk < mr) {
      vec3 u = normalize(cross(M, vec3(0.,1.,0.))), v = cross(u, M); vec2 p = vec2(dot(d, u), dot(d, v)) / sin(mr);
      vec3 N = vec3(p, sqrt(max(0., 1. - dot(p, p))));
      c = vec3(.46,.47,.52) * (.8 + .2 * sin(p.x * 7. + sin(p.y * 9.) * 2.) * sin(p.y * 5.)) * (.06 + smoothstep(-.1, .6, dot(N, normalize(vec3(-.65,.35,.6)))));
    }
    float sun = dot(d, normalize(vec3(.75,.02,-.66)));
    c += vec3(1.,.86,.66) * (pow(max(0., sun), 220.) * .5 + smoothstep(.99965, .9999, sun));
    gl_FragColor = vec4(c,1.);`);
}
