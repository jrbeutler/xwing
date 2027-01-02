// The space station in detail: scuffed deck plate, panelled bulkheads and lit consoles under a hard sun, over its own great ring and a clouded world.
import * as THREE from 'three';
import type { GroundMap } from '@xw/ground';
import { hot } from '../visuals';
import { BACK, SIDES, STATION, at, docksWest, isWall, markings } from './battlefieldStation';
import { T, ladder, rnd, type Fine, type Place } from './battlefieldKit';
import { made, yard } from './battlefieldMade';
import { keep, put, scan, surface, type Surface } from './battlefieldScans';

/** The little dust there is, and what gathers in corners. */
const SOOT = 0x4a4c50, SUN = new THREE.Vector3(-26, 34, 17).normalize();

function palette() {
  const s = (o: Omit<Surface, 'sand'>) => surface({ sand: SOOT, dust: 0.12, rust: 0, grime: 0.5, wear: 0.34, ...o }), glow = (c: number, k: number) => new THREE.MeshBasicMaterial({ color: hot(c, k) });
  const paint = (tint: number, o: Partial<Surface> = {}) => s({ scan: 'paint', per: 0.45, tint, rough: 1.15, ...o });
  const fixed: Record<string, THREE.Material> = {
    deck: paint(0x59626c, { per: 0.55, wear: 0.16, grime: 0.85, rough: 1.05, metal: 1.6 }),
    white: paint(0x9ba1a5, { grime: 0.55, wear: 0.2 }), hullw: paint(0x8d9297, { per: 0.22, grime: 0.7, wear: 0.3 }), paint: paint(0x5f6b76), blue: paint(0x23507f, { per: 0.3 }),
    trim: paint(0xbb7d1a, { per: 0.6 }), trim2: paint(0x30353c, { per: 0.6, wear: 0.45 }), bare: paint(0x80858a, { per: 0.8, metal: 2.4, rough: 0.95 }), dark: paint(0x14171b, { per: 0.6, rough: 1.5, wear: 0.3 }),
    copper: paint(0x8a4f30, { metal: 2.4, rough: 1 }), green: paint(0x3f6a57), red: paint(0x8e2018),
    concrete: paint(0x4a4f56), tread: s({ scan: 'tread', per: 0.9, tint: 0x5f666d, grime: 0.55 }),
    solar: new THREE.MeshStandardMaterial({ color: 0x0c1c42, roughness: 0.22, metalness: 0.75, envMapIntensity: 1.6 }), visor: new THREE.MeshStandardMaterial({ color: 0x0c1116, roughness: 0.1, metalness: 0.9, envMapIntensity: 1.6 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x9fc4dd, roughness: 0.06, metalness: 0.5, transparent: true, opacity: 0.16, depthWrite: false }),
    cut: new THREE.MeshStandardMaterial({ color: 0xaab4bf, roughness: 0.5, metalness: 0.2, emissive: 0x8fa3b8, emissiveIntensity: 0.28 }),
    lamp: glow(0x8fdcff, 1.9), warm: glow(0xffa04a, 2.2), lime: glow(0x6dffae, 1.7), pane: glow(0xffc98a, 1.25), screen: display(0x4fb4e6, 5), screen2: display(0x55d69a, 9), glow: glow(0x6fffd2, 2.4),
    rail: paint(0xbb7d1a, { per: 1 }), rung: paint(0x989da2, { per: 1, metal: 2 }),
    ink: paint(0x15181c, { per: 1 }), amber: paint(0xb87c1c, { per: 1, wear: 0.9 }), guide: glow(0x3f9fc8, 0.8),
  };
  for (const k of ['barrel', 'generator']) fixed[k] = s({ scan: k, grime: 0.3 });
  const crates = [0x3d5a68, 0x7b5a2a, 0x66707a].map((tint) => paint(tint, { per: 0.5 }));
  return (crate = 0) => (slot: string) => slot === 'crate' ? crates[crate] : fixed[slot] ?? fixed.paint;
}
/** A screen: lines of figures, a graph and a plan, laid over and over so that every one shows a different part. */
function display(color: number, seed: number) {
  const c = document.createElement('canvas'), r = rnd(seed * 97); c.width = c.height = 512;
  const g = c.getContext('2d')!; g.fillStyle = '#0b1218'; g.fillRect(0, 0, 512, 512); g.strokeStyle = '#b9e6ff';
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const x = i * 128, y = j * 128, n = Math.floor(r() * 4); g.globalAlpha = 0.16; g.fillStyle = '#b9e6ff'; g.fillRect(x + 5, y + 5, 118, 118); g.globalAlpha = 0.9; g.lineWidth = 2; g.strokeRect(x + 5, y + 5, 118, 118); g.fillRect(x + 12, y + 12, 40 + r() * 40, 6);
    if (n < 2) for (let k = 0; k < 9; k++) { g.globalAlpha = 0.35 + r() * 0.6; g.fillRect(x + 12, y + 28 + k * 10, 20 + r() * 78, 4); }
    else if (n === 2) { g.beginPath(); for (let k = 0; k <= 20; k++) g.lineTo(x + 12 + k * 5, y + 75 + Math.sin(k * 0.7 + seed) * 18 * r() - k * 0.9); g.stroke(); g.globalAlpha = 0.3; for (let k = 0; k < 6; k++) g.fillRect(x + 12, y + 32 + k * 15, 104, 1); }
    else for (let k = 0; k < 5; k++) { g.globalAlpha = 0.3 + r() * 0.6; g.strokeRect(x + 14 + r() * 50, y + 28 + r() * 46, 14 + r() * 40, 10 + r() * 32); }
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(0.8, 0.8); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return new THREE.MeshBasicMaterial({ map: keep(t), color: hot(color, 1.9) });
}
let mats: ReturnType<typeof palette>;
/** Round `up` from a tile: which way a piece that looks along x has to turn. */
const TURN = [0, Math.PI, Math.PI / 2, -Math.PI / 2];

const place: Place = {
  ...STATION,
  dress: (r) => {
    mats = palette();
    const k = mats(), pick = <X,>(a: X[]) => a[Math.floor(r() * a.length)], Y = yard(r, mats);
    return {
      ...STATION.dress(r), ...Y,
      wall: (o, _w, _d, p, m) => {
        o.position.z += BACK;
        const off = (x: number) => x < 0 || x >= m.w;
        for (let i = 0; i < p.w; i++) for (let j = 0; j < p.h; j++) {
          const tx = p.x + i, ty = p.y + j, x = (i - (p.w - 1) / 2) * T, z = ((p.h - 1) / 2 - j) * T;
          const joins = SIDES.map((d) => isWall(m, tx + d.x, ty + d.y) || off(tx + d.x)), along = joins[0] && joins[1] && !joins[2] && !joins[3], up = joins[2] && joins[3] && !joins[0] && !joins[1];
          if (along || up) put(o, pick(['run_a', 'run_a', 'run_b', 'run_c']), k, { x, z, turn: (up ? Math.PI / 2 : 0) + (r() < 0.5 ? 0 : Math.PI) }); else put(o, 'bulk_post', k, { x, z });
          SIDES.forEach((d, q) => {
            // At the sides of the field it goes on as far as the hull.
            const end = off(tx + d.x);
            if (joins[q] && (end || !(along || up))) put(o, 'arm', k, { x, z, turn: TURN[q], size: [end ? 1.13 : 1, 1, 1] });
            if (!joins[q] && joins[q ^ 1] && !joins[q ^ 2] && !joins[q ^ 3]) put(o, 'jamb', k, { x, z, turn: TURN[q] });
          });
        }
      },
      pipes: (o, w, d) => {
        const along = w >= d, turn = along ? 0 : Math.PI / 2;
        made.cells(w, d, (x, z) => put(o, 'pipes', k, { x, z, turn }));
        put(o, 'valve', k, { x: along ? (r() - 0.5) * (w - 1) : 0, z: along ? 0 : (r() - 0.5) * (d - 1), turn });
      },
      barrier: (o, w, d) => { const along = w >= d; made.cells(w, d, (x, z) => put(o, 'barricade', k, { x, z, turn: along ? 0 : Math.PI / 2 })); },
      console: (o, w, d) => made.cells(w, d, (x, z) => put(o, 'desk', k, { x, z })),
      // A single tile has two crates, one on the other.
      stack: (o, w, d) => { if (w * d > T * T * 1.5) { Y.stack(o, w, d); return; } put(o, 'crate_b', mats(pick([0, 1, 2])), {}); put(o, 'crate_a', mats(pick([0, 1, 2])), { y: 1.0, turn: 0.12, size: [0.92, 1.1, 0.92] }); },
      ladder: (o, _w, _d, p) => ladder(o, p.up ?? 0, { rail: k('rail'), rung: k('rung') }),
    };
  },
  pave: () => {},
  scenery(g, r, W, H, m) {
    const k = mats(), x1 = W / 2 + T, z1 = H / 2 + T;
    // The deck, a tile past the field on every side: grating in the holds and the core hall, plate everywhere else.
    for (let y = -1; y <= m.h; y++) for (let x = -1; x <= m.w; x++) {
      const [px, pz] = at(m, x, y), n = r(), grated = m.floors.some((f) => x >= f.x && x < f.x + f.w && y >= f.y && y < f.y + f.h);
      put(g, grated && (x + y * 3) % 5 ? 'grate' : n < 0.5 ? 'deck_a' : n < 0.78 ? 'deck_b' : n < 0.86 ? 'deck_c' : 'deck_d', k, { x: px, z: pz, turn: Math.floor(r() * 4) * Math.PI / 2 });
    }
    markings(g, m, { ink: k('ink'), amber: k('amber'), guide: k('guide') });
    hull(g, k, W, H, docksWest(m) ? -1 : 1);
    // The hull below the deck.
    for (const [long, far, turn] of [[x1 * 2, z1, 0], [x1 * 2, z1, Math.PI], [z1 * 2, x1, Math.PI / 2], [z1 * 2, x1, -Math.PI / 2]] as const) {
      const n = Math.round(long / 3), each = long / n, o = new THREE.Group(); o.rotation.y = turn; g.add(o);
      for (let i = 0; i < n; i++) put(o, 'side', k, { x: (i + 0.5) * each - long / 2, z: far, size: [each / 3, 1, 1] });
    }
    structure(g, k, W, H);
    // The boarding craft, clamped on where the way out is.
    const mid = (at(m, 0, m.evac[0].y)[1] + at(m, 0, m.evac.at(-1)!.y)[1]) / 2, c = new THREE.Group();
    c.position.z = mid; c.rotation.y = docksWest(m) ? Math.PI : 0; g.add(c);
    put(c, 'collar', k, { x: W / 2 + 0.06 }); put(c, 'craft', k, { x: W / 2 + 1.95 });
  },
  edge: 0x9fd0ff,
  setting() {
    const sun = new THREE.DirectionalLight(0xfff0dc, 3.6);
    sun.position.copy(SUN).multiplyScalar(58);
    const sky = new THREE.Group(), env = new THREE.Scene();
    sky.add(space());
    // What the metal reflects: dark all round, strips of light overhead, and the glow of the world below.
    env.add(new THREE.Mesh(new THREE.SphereGeometry(50, 24, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'varying vec3 d; void main(){ vec3 v = normalize(d); vec3 c = mix(vec3(.16, .19, .25), vec3(.05, .07, .12), smoothstep(-.1, .6, v.y)); c += vec3(.20, .32, .46) * smoothstep(.5, 1., dot(v, normalize(vec3(-.5, -.1, -.72)))); gl_FragColor = vec4(c, 1.); }' })));
    for (const [x, z, l, c, n] of [[-9, 0, 26, 0xdfeaff, 7], [9, 0, 26, 0xdfeaff, 7], [0, -16, 8, 0xffd9ad, 8], [0, 16, 8, 0xbfe0ff, 6]]) { const q = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.2, l), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(n) })); q.position.set(x, 13, z); env.add(q); }
    return { sky, env, film: 1, fog: new THREE.Fog(0x070b14, 130, 460), sun, fill: new THREE.HemisphereLight(0xa8bcdc, 0x454a54, 0.95) };
  },
};
/** What it needs loaded. Nothing here leaves much dust on anyone. */
export const FINE: Fine = { place, dust: SOOT, files: import.meta.glob<string>('../assets/battlefield/station/*', { eager: true, query: '?url', import: 'default' }) };

/** The outer wall: glazed bays round the sides and back, open where the craft is docked, and only a rail to the south, where the camera looks in. */
function hull(g: THREE.Group, k: (slot: string) => THREE.Material, W: number, H: number, dock: number) {
  const x = W / 2 + 0.26, z = H / 2 + 0.26;
  const row = (name: string, from: number, to: number, where: (s: number) => [number, number], turn: number) => {
    const n = Math.max(1, Math.round((to - from) / 3)), each = (to - from) / n;
    for (let i = 0; i < n; i++) { const [px, pz] = where(from + (i + 0.5) * each); put(g, name, k, { x: px, z: pz, turn, size: [each / 3, 1, 1] }); }
  };
  row('bay', -x, x, (s) => [s, -z], 0);
  row('bay', -z, z, (s) => [-x * dock, s], dock * Math.PI / 2);
  row('bay', -z, H / 2 - 5.6 * T, (s) => [x * dock, s], -dock * Math.PI / 2);
  if (z - (H / 2 - 0.4 * T) > 0.5) row('bay', H / 2 - 0.4 * T, z, (s) => [x * dock, s], -dock * Math.PI / 2);
  row('rail', -x, x, (s) => [s, z + 0.45], 0);
}

/** The rest of the station, below the deck: a great ring, girders out to it, solar wings, tanks and a keel, and a dish on a mast. */
function structure(g: THREE.Group, k: (slot: string) => THREE.Material, W: number, H: number) {
  const R = 46, y = -11, v = (x: number, h: number, z: number) => new THREE.Vector3(x, h, z);
  const solid = (geo: THREE.BufferGeometry, slot: string, x: number, h: number, z: number, laid = 6) => {
    const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * laid, uv.getY(i) * laid);
    geo.setAttribute('worn', new THREE.Float32BufferAttribute(new Float32Array(uv.count * 2).fill(0.3), 2));
    const q = new THREE.Mesh(geo, k(slot)); q.position.set(x, h, z); q.castShadow = q.receiveShadow = true; g.add(q);
  };
  const beam = (a: THREE.Vector3, b: THREE.Vector3, wide: number) => {
    const o = new THREE.Group(), n = Math.max(1, Math.round(a.distanceTo(b) / (3 * wide))), each = a.distanceTo(b) / n;
    o.position.copy(a); o.lookAt(b); g.add(o);
    for (let i = 0; i < n; i++) put(o, 'girder', k, { z: (i + 0.5) * each, turn: Math.PI / 2, size: [each / 3, wide, wide] });
  };
  for (let i = 0; i < 18; i++) put(g, 'ring', k, { y, turn: i * Math.PI / 9 });
  for (const a of [0.55, 2.59, 3.69, 5.73]) beam(v(Math.cos(a) * 8, -3, Math.sin(a) * 8), v(Math.cos(a) * (R - 2), y, Math.sin(a) * (R - 2)), 2);
  for (const [sx, sz] of [[-1, 0], [1, 0], [0, -1]]) {
    beam(v(sx * (W / 2 + 1), -1.9, sz * (H / 2 + 1)), v(sx * (W / 2 + 22), -6, sz * (H / 2 + 24)), 1.1);
    for (const side of [-1, 1]) for (let i = 0; i < 2; i++) { const near = (sx ? W / 2 : H / 2) + 6 + i * 9; put(g, 'wing', k, { x: sx ? sx * near : side * 8, y: -4.3 - i, z: sx ? side * 8 : sz * near, turn: sx ? 0 : Math.PI / 2 }); }
  }
  solid(new THREE.BoxGeometry(W + 2.4, 0.3, H + 2.4), 'dark', 0, -0.42, 0); solid(new THREE.BoxGeometry(W * 0.9, 3, H * 0.8), 'trim2', 0, -4, 0);
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) solid(new THREE.CapsuleGeometry(3, 8, 12, 32).rotateX(Math.PI / 2), 'hullw', x * (W / 2 - 2), -5.4, z * (H / 4), 4);
  solid(new THREE.CylinderGeometry(5, 3, 14, 24), 'hullw', 0, -12, 0);
  put(g, 'dish', k, { x: W / 2 + 8, y: -3, z: -H / 2 - 6, turn: 0.5 }); beam(v(W / 2, -2, -H / 2), v(W / 2 + 8, -2.4, -H / 2 - 6), 0.7);
}

/** Open space: stars, faint clouds of them, a clouded world below to the north-west with its thin air, a moon, and the sun's own glare. */
function space() {
  const t = { value: 0 }, map = scan('planet', 1, true);
  const m = new THREE.Mesh(new THREE.SphereGeometry(600, 48, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { t, map: { value: map }, sun: { value: new THREE.Vector3(-0.72, 0.42, 0.55).normalize() } },
    vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform float t; uniform sampler2D map; uniform vec3 sun; varying vec3 d;
      float h3(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
      float n3(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + 1.), f.x), f.y), f.z); }
      float clouds(vec3 p) { return n3(p) * .5 + n3(p * 2.1 + 7.) * .26 + n3(p * 4.3 + 3.) * .14 + n3(p * 9.1) * .1; }
      void main() {
        vec3 v = normalize(d); float across = dot(v, normalize(vec3(.5, .7, .3)));
        // The band of our own galaxy, with dark lanes through it.
        float band = exp(-across * across * 14.), c1 = clouds(v * 4. + 9.), lanes = smoothstep(.42, .62, clouds(v * 7. + 2.));
        vec3 c = vec3(.0022, .003, .006) + mix(vec3(.030, .027, .036), vec3(.055, .042, .034), c1) * band * (.25 + 1.2 * c1 * c1) * (1. - .75 * lanes * band);
        for (int i = 0; i < 3; i++) {
          float n = 95. + float(i) * 110.; vec3 q = v * n, id = floor(q), f = fract(q) - .5; float h = h3(id + float(i) * 31.);
          vec3 off = (vec3(h3(id + 5.), h3(id + 9.), h3(id + 13.)) - .5) * .5; float big = pow(h3(id + 21.), 7.);
          c += mix(vec3(.65, .78, 1.), vec3(1., .82, .62), h3(id + 3.)) * smoothstep(.10 + .16 * big, 0., length(f - off)) * step(.955 - band * .05, h) * (.18 + 2.2 * big);
        }
        vec3 P = normalize(vec3(-.50, -.43, -.72)); float R = .44, k = acos(clamp(dot(v, P), -1., 1.));
        if (k < R) {
          vec3 u = normalize(cross(P, vec3(0., 1., 0.))), w = cross(u, P); vec2 p = vec2(dot(v, u), dot(v, w)) / sin(R); vec3 N = vec3(p, sqrt(max(0., 1. - dot(p, p))));
          vec3 S = normalize(vec3(dot(sun, u), dot(sun, w), dot(sun, -P))), A = normalize(vec3(.2, .94, .28)), B = normalize(cross(A, vec3(0., 0., 1.))), C = cross(A, B);
          float lon = atan(dot(N, C), dot(N, B)) / 6.28318 + t * .0006, lat = .5 - asin(clamp(dot(N, A), -1., 1.)) / 3.14159;
          vec3 land = textureGrad(map, vec2(lon, lat), vec2(.0004, 0.), vec2(0., .0008)).rgb; // (its seam would show otherwise)
          float day = dot(N, S), lit = smoothstep(-.08, .55, day), rim = pow(1. - N.z, 2.6);
          float sea = smoothstep(.10, .02, land.r); vec3 half_ = normalize(S + vec3(0., 0., 1.));
          c = land * lit * 1.05 + vec3(1., .9, .75) * sea * pow(max(0., dot(N, half_)), 60.) * .5 * lit;
          c = mix(c, vec3(.16, .36, .72) * lit * 1.1, rim * .8); c += vec3(.8, .3, .1) * exp(-pow((day - .02) * 11., 2.)) * .05;
        } else c = c + vec3(.12, .30, .70) * exp(-(k - R) * 70.) * .6 * smoothstep(-.6, .5, dot(normalize(v - P * dot(v, P)), sun));
        vec3 M = normalize(vec3(-.30, .13, -.92)); float mr = .035, mk = acos(clamp(dot(v, M), -1., 1.));
        if (mk < mr) {
          vec3 u = normalize(cross(M, vec3(0., 1., 0.))), w = cross(u, M); vec2 p = vec2(dot(v, u), dot(v, w)) / sin(mr); vec3 N = vec3(p, sqrt(max(0., 1. - dot(p, p))));
          float a = clouds(N * 2.2 + 4.), b = clouds(N * 9.); c = vec3(.34, .33, .32) * (.45 + .6 * smoothstep(.35, .6, a) + .3 * b) * smoothstep(-.05, .5, dot(N + (b - .5) * .25, vec3(dot(sun, u), dot(sun, w), dot(sun, -M))));
        }
        gl_FragColor = vec4(c, 1.);
      }`,
  }));
  m.onBeforeRender = () => { t.value = performance.now() / 1000; };
  return m;
}
