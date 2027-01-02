// What every battlefield is built from: seeded noise, painted textures, simple solid shapes, and the shared cover.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GroundMap, Piece } from '@xw/ground';
import { hot } from '../visuals';

/** Metres to a tile. */
export const T = 1.5;
/** How high a roof is, in metres. */
export const RISE = 2.6;
/** Ladders, in metres: how far the rungs are from the wall, half their width, the space between them (the last is level with the roof), and
 *  how far the rails go on above it. */
export const RUNGS = { out: 0.17, half: 0.29, count: 7, gap: RISE / 7, rail: 1.1 };
export const rnd = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
export const mat = (color: number, rough = 0.8, metal = 0.1) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });

/** A tiling ground texture: a base colour, soft blotches of two tones, then small specks drawn by `speck`. */
export function mottle(o: { seed: number; base: string; tones: [string, string]; alpha?: number; specks: number; speck: (g: CanvasRenderingContext2D, x: number, y: number, r: () => number) => void }) {
  const c = document.createElement('canvas'), n = 1024, r = rnd(o.seed);
  c.width = c.height = n;
  const g = c.getContext('2d')!;
  g.fillStyle = o.base; g.fillRect(0, 0, n, n);
  for (let i = 0; i < 900; i++) {
    const x = r() * n, y = r() * n, s = 12 + r() * 90, a = (0.03 + r() * 0.06) * (o.alpha ?? 1), q = g.createRadialGradient(x, y, 0, x, y, s);
    const tone = r() < 0.5 ? o.tones[0] : o.tones[1];
    q.addColorStop(0, `rgba(${tone},${a})`); q.addColorStop(1, `rgba(${tone},0)`);
    g.fillStyle = q; for (const dx of [-n, 0, n]) for (const dy of [-n, 0, n]) { g.setTransform(1, 0, 0, 1, dx, dy); g.fillRect(x - s, y - s, s * 2, s * 2); }
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
  for (let i = 0; i < o.specks; i++) o.speck(g, r() * n, r() * n, r);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

export function add(into: THREE.Object3D, geo: THREE.BufferGeometry, k: THREE.Material, x = 0, y = 0, z = 0) {
  const b = new THREE.Mesh(geo, k);
  b.position.set(x, y, z); b.castShadow = b.receiveShadow = true; into.add(b);
  return b;
}
export const box = (into: THREE.Object3D, w: number, h: number, d: number, x: number, y: number, z: number, k: THREE.Material) => add(into, new THREE.BoxGeometry(w, h, d), k, x, y, z);
/** A lumpy stone, `w` by `d` across and `h` high above the ground. */
export function boulder(into: THREE.Object3D, r: () => number, k: THREE.Material, w: number, h: number, d: number, x: number, z: number, detail = 2, lumps = 0.16) {
  const q = new THREE.IcosahedronGeometry(1, detail), p = q.attributes.position, a = r() * 9, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const s = 1 + lumps * Math.sin(v.x * 4 + a) * Math.cos(v.y * 3 + v.z * 5 + a); p.setXYZ(i, v.x * s, v.y * s, v.z * s); }
  q.computeVertexNormals();
  const b = add(into, q, k, x, 0, z); b.scale.set(w / 2, h, d / 2);
  return b;
}
/** Flat where the battle is (`W` by `H` metres), rising further out by `rise`. */
export function terrain(W: number, H: number, rise: (x: number, z: number, out: number) => number, k: THREE.Material, seg = 120) {
  const size = 400, geo = new THREE.PlaneGeometry(size, size, seg, seg).rotateX(-Math.PI / 2), pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setY(i, rise(x, z, Math.max(0, Math.hypot(Math.max(0, Math.abs(x) - W / 2 - 5), Math.max(0, Math.abs(z) - H / 2 - 5)))));
  }
  geo.computeVertexNormals();
  const ground = new THREE.Mesh(geo, k);
  ground.receiveShadow = true;
  return ground;
}
/** Join every mesh under `from` into one per material, put in `into`; the originals are removed. For things that never move. */
export function merge(from: THREE.Object3D[], into: THREE.Object3D) {
  const by = new Map<THREE.Material, { geos: THREE.BufferGeometry[]; cast: boolean; receive: boolean }>(), gone: THREE.Mesh[] = [];
  for (const o of from) {
    o.updateMatrixWorld(true);
    o.traverse((c) => {
      const m = c as THREE.Mesh;
      if (!m.isMesh) return;
      const k = m.material as THREE.Material, had = by.get(k) ?? { geos: [], cast: m.castShadow, receive: m.receiveShadow };
      had.geos.push(m.geometry.clone().applyMatrix4(m.matrixWorld));
      by.set(k, had); gone.push(m);
    });
  }
  for (const m of gone) { m.removeFromParent(); m.geometry.dispose(); }
  for (const [k, v] of by) {
    // Either all of them share corners between triangles, or none do.
    if (!v.geos.every((g) => g.index)) v.geos = v.geos.map((g) => (g.index ? g.toNonIndexed() : g));
    const m = new THREE.Mesh(mergeGeometries(v.geos), k);
    m.castShadow = v.cast; m.receiveShadow = v.receive; into.add(m);
    for (const g of v.geos) g.dispose();
  }
}

/** A sky dome drawn by a fragment shader, given the direction `d` and the time `t`. */
export function dome(body: string) {
  const t = { value: 0 };
  const m = new THREE.Mesh(new THREE.SphereGeometry(600, 32, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { t },
    vertexShader: 'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: `uniform float t; varying vec3 d; void main(){ ${body} }`,
  }));
  m.onBeforeRender = () => { t.value = performance.now() / 1000; };
  return m;
}
export function stars(seed: number, count: number, color: number, opacity: number) {
  const r = rnd(seed), p = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) { const a = r() * 6.283, h = 0.18 + r() * 0.8, k = Math.sqrt(1 - h * h); p.set([Math.cos(a) * k * 570, h * 570, Math.sin(a) * k * 570], i * 3); }
  return new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(p, 3)), new THREE.PointsMaterial({ color, size: 1.6, sizeAttenuation: false, transparent: true, opacity, fog: false }));
}

export interface Palette { wall: number; dark: number; trim: number; rock: number; crateA: number; crateB: number; white: number; lamp: number; warm: number }
export function materials(c: Palette) {
  return {
    wall: mat(c.wall, 0.6, 0.35), dark: mat(c.dark, 0.6, 0.4), trim: mat(c.trim, 0.6, 0.2), rock: mat(c.rock, 0.95, 0), crateA: mat(c.crateA), crateB: mat(c.crateB), white: mat(c.white, 0.55, 0.2),
    lamp: new THREE.MeshBasicMaterial({ color: hot(c.lamp, 1.8) }), warm: new THREE.MeshBasicMaterial({ color: hot(c.warm, 2) }),
  };
}
/** A flat-topped building to stand on, with a bright band round its edge so that it reads as a place to go. */
export function deck(o: THREE.Object3D, w: number, d: number, k: { side: THREE.Material; post: THREE.Material; top: THREE.Material; edge: THREE.Material; light?: THREE.Material }) {
  box(o, w * 0.97, RISE - 0.1, d * 0.97, 0, (RISE - 0.1) / 2, 0, k.side); box(o, w, 0.22, d, 0, 0.11, 0, k.post);
  box(o, w, 0.1, d, 0, RISE - 0.06, 0, k.edge); box(o, w - 0.22, 0.1, d - 0.22, 0, RISE - 0.05, 0, k.top);
  for (const [long, deep, turn] of [[w, d, 0], [d, w, 1]] as const) for (const s of [-1, 1]) {
    const part = (at: number, y: number, l: number, h: number, t: number, m: THREE.Material) => box(o, turn ? t : l, h, turn ? l : t, turn ? s * deep * 0.487 : at, y, turn ? at : s * deep * 0.487, m);
    for (let x = -long / 2 + 0.1; x <= long / 2; x += (long - 0.2) / Math.round(long / T)) part(x, RISE / 2, 0.16, RISE - 0.1, 0.07, k.post);
    if (k.light) part(0, RISE * 0.66, long * 0.7, 0.07, 0.05, k.light);
  }
}
/** The way each `up` leads: east, west, north, south. */
export const TOWARD = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 0, 1)];
/** A ladder up the wall of a roof, from the open tile at its foot. Its rails go on past the top and over the edge, to step off between them. */
export function ladder(o: THREE.Object3D, up: number, k: { rail: THREE.Material; rung: THREE.Material }) {
  const g = new THREE.Group(), z = T / 2 - RUNGS.out, { half, gap, count, rail } = RUNGS, top = RISE + rail;
  g.rotation.y = Math.atan2(TOWARD[up].x, TOWARD[up].z); o.add(g);
  for (const s of [-1, 1]) {
    box(g, 0.06, top, 0.06, s * half, top / 2, z, k.rail); box(g, 0.06, 0.06, 0.52, s * half, top, z + 0.23, k.rail); box(g, 0.06, rail, 0.06, s * half, RISE + rail / 2, z + 0.46, k.rail);
    for (const y of [0.5, RISE - 0.35]) box(g, 0.05, 0.05, RUNGS.out, s * half, y, z + RUNGS.out / 2, k.rail);
  }
  for (let i = 1; i <= count; i++) add(g, new THREE.CylinderGeometry(0.024, 0.024, half * 2, 8).rotateZ(Math.PI / 2), k.rung, 0, i * gap, z);
}
/** Dresses a piece `w` by `d` metres; `p` and `m` say where it stands, for those that join their neighbours. */
export type Dress = (o: THREE.Group, w: number, d: number, p: Piece, m: GroundMap) => void;
export type Dressing = Record<Piece['look'], Dress>;
/**
 * The made things every place has, in that place's colours. `cap` lays snow or moss on a flat top. The natural looks
 * (ice, tree and so on) are plain blocks here; the place that uses them dresses them properly.
 */
export function dressing(k: ReturnType<typeof materials>, r: () => number, cap: (o: THREE.Object3D, w: number, d: number, x: number, y: number) => void = () => {}): Dressing {
  const { wall, dark, trim, rock, crateA, crateB, white, lamp, warm } = k;
  const block = (h: number) => (o: THREE.Group, w: number, d: number) => { box(o, w * 0.9, h, d * 0.9, 0, h / 2, 0, rock); };
  return {
    wall(o, w, d) {
      box(o, w, 2.3, d, 0, 1.15, 0, wall); box(o, w + 0.12, 0.3, d + 0.12, 0, 0.15, 0, dark); box(o, w + 0.14, 0.16, d + 0.14, 0, 2.36, 0, dark);
      const along = w >= d, long = Math.max(w, d);
      for (let k = -long / 2 + 0.75; k < long / 2; k += 1.5) box(o, along ? 0.18 : w + 0.1, 2.2, along ? d + 0.1 : 0.18, along ? k : 0, 1.1, along ? 0 : k, dark);
      box(o, along ? long * 0.85 : w + 0.06, 0.06, along ? d + 0.06 : long * 0.85, 0, 1.9, 0, lamp);
      cap(o, w, d, 0, 2.44);
    },
    barrier(o, w, d) { box(o, w * 0.96, 0.45, d * 0.7, 0, 0.22, 0, wall); box(o, w * 0.94, 0.5, d * 0.38, 0, 0.68, 0, white); box(o, w * 0.96, 0.07, d * 0.44, 0, 0.95, 0, trim); cap(o, w * 0.9, d * 0.36, 0, 0.99); },
    crates(o, w, d) {
      const n = Math.max(1, Math.round(w / T)), each = w / n;
      for (let k = 0; k < n; k++) { const x = -w / 2 + each * (k + 0.5), h = 0.82 + r() * 0.2, c = r() < 0.55 ? crateA : crateB; box(o, each * 0.86, h, d * 0.84, x, h / 2, 0, c); box(o, each * 0.9, 0.07, d * 0.88, x, h * 0.72, 0, dark); box(o, each * 0.25, 0.05, 0.03, x, h * 0.45, d * 0.43, warm); cap(o, each * 0.8, d * 0.78, x, h); }
    },
    stack(o, w, d) { box(o, w * 0.9, 1.15, d * 0.9, 0, 0.58, 0, crateB); box(o, w * 0.82, 1.0, d * 0.84, 0, 1.66, 0, crateA); box(o, w * 0.94, 0.08, d * 0.94, 0, 1.14, 0, dark); box(o, w * 0.86, 0.08, d * 0.88, 0, 2.1, 0, dark); box(o, 0.3, 0.05, 0.03, 0, 1.6, d * 0.43, warm); cap(o, w * 0.8, d * 0.8, 0, 2.18); },
    tank(o, w, d) {
      const R = Math.min(w, d) / 2 * 0.96;
      add(o, new THREE.CylinderGeometry(R, R, 3.6, 30), white, 0, 1.8);
      add(o, new THREE.SphereGeometry(R, 30, 10, 0, Math.PI * 2, 0, Math.PI / 2), white, 0, 3.6).scale.y = 0.35;
      for (const y of [0.4, 1.9, 3.4]) { const b = new THREE.Mesh(new THREE.TorusGeometry(R, 0.08, 6, 34).rotateX(Math.PI / 2), y === 1.9 ? trim : dark); b.position.y = y; o.add(b); }
      box(o, w * 0.98, 0.25, d * 0.98, 0, 0.12, 0, dark);
    },
    rock(o, w, d) { boulder(o, r, rock, w * 0.95, 0.95, d * 0.9, 0, 0); if (w > T) boulder(o, r, rock, w * 0.4, 0.6, d * 0.7, w * 0.28, 0.1); },
    machine(o, w, d) { box(o, w * 0.92, 2, d * 0.95, 0, 1, 0, dark); box(o, w * 0.96, 0.5, d * 0.6, 0, 1.4, 0, wall); for (const k of [-0.3, 0, 0.3]) box(o, w * 0.97, 0.08, d * 0.16, 0, 0.75, k * d, lamp); box(o, w * 0.5, 0.3, d * 0.5, 0, 2.1, 0, trim); },
    console(o, w, d) { box(o, w * 0.92, 0.8, d * 0.6, 0, 0.4, 0, wall); box(o, w * 0.86, 0.06, d * 0.55, 0, 0.88, 0.04, lamp).rotation.x = 0.35; box(o, w * 0.96, 0.08, d * 0.66, 0, 0.78, 0, dark); },
    reactor(o) {
      box(o, 1.4, 0.4, 1.4, 0, 0.2, 0, dark);
      const core = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 2.6, 20), new THREE.MeshBasicMaterial({ color: hot(0x6fffd2, 2.2) })); core.position.y = 1.6; o.add(core);
      for (const y of [0.55, 1.3, 2.05, 2.8]) { const b = new THREE.Mesh(new THREE.TorusGeometry(0.58, 0.11, 8, 28).rotateX(Math.PI / 2), wall); b.position.y = y; b.castShadow = true; o.add(b); }
      for (let k = 0; k < 4; k++) box(o, 0.12, 2.9, 0.12, Math.cos(k * 1.571 + 0.785) * 0.7, 1.45, Math.sin(k * 1.571 + 0.785) * 0.7, dark);
      const l = new THREE.PointLight(0x6fffd2, 14, 12, 1.8); l.position.y = 2; o.add(l);
    },
    roof(o, w, d) { deck(o, w, d, { side: wall, post: dark, top: dark, edge: trim, light: lamp }); cap(o, w * 0.7, d * 0.6, 0, RISE - 0.075); },
    ladder(o, _w, _d, p) { ladder(o, p.up ?? 0, { rail: trim, rung: white }); },
    pipes: block(0.9), ice: block(2.1), module: block(2.2), drift: block(0.85), tree: block(3), brush: block(2), ruin: block(2.1), rubble: block(0.8), log: block(0.8),
  };
}

/** `env` is what the place's own light comes from all round, and `film` how bright the picture is exposed: only a detailed place has them. */
export interface Setting { sky: THREE.Group; fog: THREE.Fog; sun: THREE.DirectionalLight; fill: THREE.HemisphereLight; env?: THREE.Scene; film?: number }
/** One kind of place: its ground, how its cover looks, what lies around it, and its sky and light. */
export interface Place {
  /** The land under and around the field. A place with none (out in space) builds its own deck in `scenery`. */
  ground?: (m: GroundMap) => THREE.Material;
  /** How finely the land is divided. */
  seg?: number;
  rise?: (x: number, z: number, out: number) => number;
  dress: (r: () => number) => Dressing;
  floor: () => THREE.Material;
  /** Lays a floor itself, `w` by `d` metres around `x`, `z`. */
  pave?: (into: THREE.Group, w: number, d: number, x: number, z: number) => void;
  /** Things that stand still, off the field or too small to matter. `W` and `H` are the field's size in metres. */
  scenery: (g: THREE.Group, r: () => number, W: number, H: number, m: GroundMap) => void;
  /** Weather and light effects, which move by themselves. */
  weather?: (W: number, H: number, m: GroundMap) => THREE.Object3D;
  edge: number;
  setting: () => Setting;
}
/** A place drawn in detail: the files it needs, and the colour of the dust (or snow, or mud) it leaves on a soldier. */
export interface Fine { place: Place; files: Record<string, string>; dust: number }
