// The jungle ruin in detail: leaf litter and mud, great snapped trees, scanned ferns and broad leaves, weathered stone under moss, and sun through a canopy.
import * as THREE from 'three';
import type { GroundMap } from '@xw/ground';
import { hot } from '../visuals';
import { JUNGLE, air } from './battlefieldJungle';
import { RISE, T, TOWARD, ladder, merge, rnd, type Fine, type Place } from './battlefieldKit';
import { made, yard } from './battlefieldMade';
import { leafy, nearness, part, put, scan, surface, worldly, type Surface } from './battlefieldScans';

const MUD = 0x4a3c2a, MOSS = 0x2f3b17, HAZE = new THREE.Color(0x8ba583).multiplyScalar(0.5), SUN = new THREE.Vector3(15, 34, -11).normalize();
/** Where the sun stands in the picture of the forest, as a share of the way round. */
const SKY_SUN = 0.601;

function palette() {
  const s = (o: Omit<Surface, 'sand'>) => surface({ sand: MUD, lies: MOSS, lie: 0.35, dust: 0.5, ...o }), glow = (c: number, k: number) => new THREE.MeshBasicMaterial({ color: hot(c, k) });
  const old = (tint: number, o: Partial<Surface> = {}) => s({ scan: 'paint', per: 0.45, tint, wear: 0.8, rust: 0.95, grime: 0.9, rough: 1.5, ...o });
  const fixed: Record<string, THREE.Material> = {
    bark: s({ scan: 'bark', per: 0.5, cast: 0xc2b6a4, grime: 0.5, lie: 0.3, bump: 1.4 }),
    heart: s({ scan: 'bark', per: 1.1, cast: 0xffd9a0, grime: 0.5, lie: 0.12, dust: 0.2, bump: 0.6 }),
    stone: s({ scan: 'stone', per: 0.5, cast: 0xc4c2b0, grime: 0.8, lie: 0.42, dust: 0.7, bump: 1.5 }),
    earth: s({ scan: 'mud', per: 0.7, cast: 0x8a8a78, grime: 0.6, lie: 0.3 }),
    // Its scan has no metal map, only a grey one of how rough it is.
    mossrock: s({ scan: 'mossrock', metal: 0, grime: 0.4, lie: 0.5 }),
    fern: leafy('fern', 0xffffc4), broad: leafy('broad', 0xf4ffc8), palm: leafy('palm', 0xffffcc), sprig: leafy('sprig', 0xa9c47c),
    rail: old(0xb08430, { per: 1, rust: 0.5, lie: 0.1 }), rung: old(0x9a958a, { per: 1, rust: 0.5, lie: 0.1 }),
    paint: old(0x5e665a), white: old(0x8d8a78), trim: old(0x9a7426), trim2: old(0x34382f), bare: old(0x6d675b, { metal: 2 }), dark: old(0x161814, { rust: 0.3 }),
    concrete: s({ scan: 'concrete', per: 0.34, tint: 0x605f52, grime: 0.9 }), tread: s({ scan: 'tread', per: 0.9, tint: 0x4f5048, rust: 0.8, grime: 0.8 }),
    lamp: glow(0x8dffc8, 1.8), warm: glow(0xffb45a, 2.4), screen: glow(0x59d8a4, 1.1), glow: glow(0x6fffd2, 2.4),
  };
  for (const k of ['barrier', 'barrel', 'generator']) fixed[k] = s({ scan: k, grime: 0.8, lie: 0.5 });
  const crates = [0x474a2c, 0x5f4228, 0x454d48].map((tint) => old(tint, { per: 0.5 }));
  return (crate = 0) => (slot: string) => slot === 'crate' ? crates[crate] : fixed[slot] ?? fixed.paint;
}
let mats: ReturnType<typeof palette>;

const place: Place = {
  ...JUNGLE,
  seg: 260,
  ground: (m) => floored(m),
  dress: (r) => {
    mats = palette();
    const k = mats(), pick = <X,>(a: X[]) => a[Math.floor(r() * a.length)], q = () => Math.floor(r() * 4) * Math.PI / 2, Y = yard(r, mats);
    const fern = (o: THREE.Object3D, x: number, z: number, s = 0.7 + r() * 0.5) => put(o, pick(['fern_a', 'fern_b', 'fern_c']), k, { x, z, turn: r() * 6, size: [s, s, s] });
    return {
      ...JUNGLE.dress(r), ...Y,
      tree: (o) => {
        put(o, pick(['stump_a', 'stump_b', 'stump_c']), k, { turn: r() * 6, size: [1.08, 0.94, 1.08] });
        for (let i = 0; i < 2; i++) { const a = r() * 6; fern(o, Math.sin(a) * 0.66, Math.cos(a) * 0.66, 0.55 + r() * 0.35); }
        for (let i = 0; i < 2; i++) { const a = r() * 6; put(o, pick(['vine_a', 'vine_b']), k, { x: Math.sin(a) * 0.5, y: 1.95, z: Math.cos(a) * 0.5, turn: a, size: [0.9, 1, 1] }); }
        if (r() < 0.6) { const s = 0.5 + r() * 0.3; put(o, 'fern_b', k, { y: 1.9, turn: r() * 6, size: [s, s, s] }); }
      },
      brush: (o, w, d) => {
        // Three clumps, each of which flies off on its own when it is blown.
        for (let c = 0; c < 3; c++) {
          const clump = new THREE.Group(), a = c * 2.09 + r() * 0.6, x = Math.sin(a) * w * 0.24, z = Math.cos(a) * d * 0.24, t = r() * 6, tall = [1.24, 1.12, 1.18][c];
          if (c < 2) put(clump, 'palm_b', k, { x, z, turn: t, size: [1.25, tall, 1.25] }); else put(clump, 'palm_a', k, { x, z, turn: t, size: [1.5, 1.75, 1.5] });
          if (!c) put(clump, 'bush_a', k, { x, z, y: 0.55, turn: t, size: [0.72, 0.9, 0.72] });
          const s = 1.15 + r() * 0.4; put(clump, pick(['broad_a', 'broad_b']), k, { x: x * 1.5, z: z * 1.5, turn: r() * 6, size: [s, s * 1.3, s] });
          merge([clump], o);
        }
      },
      ruin: (o, w, d) => {
        const along = w >= d;
        made.cells(w, d, (x, z) => put(o, pick(['ruin_a', 'ruin_b', 'ruin_c', 'ruin_d']), k, { x, z, turn: (along ? 0 : Math.PI / 2) + (r() < 0.5 ? 0 : Math.PI), size: [1, 0.94 + r() * 0.06, 0.96] }));
        for (let i = 0; i < Math.max(w, d) / T; i++) {
          const s = (r() - 0.5) * (Math.max(w, d) - 0.7), side = r() < 0.6 ? 1 : -1, t = (along ? 0 : Math.PI / 2) + (side > 0 ? 0 : Math.PI), e = Math.min(w, d) * 0.42 * side;
          put(o, pick(['vine_a', 'vine_b']), k, { x: along ? s : e, z: along ? e : s, y: 1.95, turn: t, size: [1.2, 1.1, 1] });
          if (r() < 0.7) fern(o, along ? s * 0.9 : e * 1.25, along ? e * 1.25 : s * 0.9, 0.6 + r() * 0.3);
        }
      },
      rubble: (o, w, d) => made.cells(w, d, (x, z) => { const s = 0.9 + r() * 0.1; if (r() < 0.75) put(o, pick(['rubble_a', 'rubble_b', 'rubble_c']), k, { x, z, turn: q(), size: [s, 0.95, s] }); else put(o, pick(['mossrock_a', 'mossrock_b']), k, { x, z, turn: q(), size: [0.85, 1.35, 1] }); if (r() < 0.4) fern(o, x + 0.5, z + 0.45, 0.5); }),
      log: (o, w, d) => {
        const along = w >= d, long = Math.max(w, d), t = (along ? 0 : Math.PI / 2) + (r() < 0.5 ? 0 : Math.PI);
        put(o, long > T * 1.5 ? 'log_long' : pick(['log_a', 'log_b']), k, { turn: t });
        fern(o, along ? long * 0.25 : 0.45, along ? 0.45 : long * 0.25, 0.55);
      },
      roof: (o, w, d, p, m) => {
        made.cells(w, d, (x, z) => put(o, 'top_a', k, { x, z, turn: q() }));
        const X = Math.round(w / T), Z = Math.round(d / T);
        for (let i = 0; i < X; i++) for (let j = 0; j < Z; j++) TOWARD.forEach((v) => {
          if (i + v.x >= 0 && i + v.x < X && j + v.z >= 0 && j + v.z < Z) return;
          const x = (i + 0.5) * T - w / 2, z = (j + 0.5) * T - d / 2, turn = Math.atan2(v.x, v.z), climbs = m.pieces.some((q) => q.look === 'ladder' && q.x === p.x + i + v.x && q.y === p.y + p.h - 1 - j - v.z);
          put(o, pick(['terrace_a', 'terrace_b', 'terrace_c']), k, { x, z, turn });
          if (!climbs && r() < 0.6) put(o, pick(['vine_a', 'vine_b']), k, { x: x + v.x * 0.78, z: z + v.z * 0.78, y: RISE - 0.05, turn, size: [1.6, 1.3, 1] });
          if (!climbs && r() < 0.5) fern(o, x + v.x * 0.95, z + v.z * 0.95, 0.6);
        });
        for (let i = 0; i < w * d / 5; i++) { const s = 0.25 + r() * 0.2; put(o, 'fern_a', k, { x: (r() - 0.5) * (w - 0.5), z: (r() - 0.5) * (d - 0.5), y: RISE, turn: r() * 6, size: [s, s, s] }); }
      },
      ladder: (o, _w, _d, p) => ladder(o, p.up ?? 0, { rail: k('rail'), rung: k('rung') }),
    };
  },
  pave: (into, w, d, x, z) => { const k = mats(), r = rnd(Math.round(w * 7 + d * 3)); made.slabs(into, k, w, d, x, z, r() < 0.5 ? 'flags_a' : 'flags_b'); },
  scenery(g, r, W, H) {
    const k = mats(), at = (x: number, z: number) => JUNGLE.rise!(x, z, Math.hypot(Math.max(0, Math.abs(x) - W / 2 - 5), Math.max(0, Math.abs(z) - H / 2 - 5)));
    for (let i = 0; i < 44; i++) { const a = r() * Math.PI * 2, x = Math.cos(a) * (W / 2 + 2.5 + r() * 16), z = Math.sin(a) * (H / 2 + 2.5 + r() * 16), s = 0.6 + r() * 1.5; put(g, `mossrock_${'abc'[i % 3]}`, k, { x, z, y: at(x, z) - 0.1 * s, turn: r() * 6, size: [s, s, s] }); }
    for (let i = 0; i < 16; i++) { const a = r() * Math.PI * 2, x = Math.cos(a) * (W / 2 + 4 + r() * 14), z = Math.sin(a) * (H / 2 + 4 + r() * 14), s = 1 + r() * 0.8; put(g, 'log_long', k, { x, z, y: at(x, z) - 0.05, turn: r() * 6, size: [s * 1.6, s, s] }); }
  },
  weather(W, H, m) {
    const g = new THREE.Group(), r = rnd(613), k = mats(), o = new THREE.Object3D();
    const land = (x: number, z: number) => JUNGLE.rise!(x, z, Math.hypot(Math.max(0, Math.abs(x) - W / 2 - 5), Math.max(0, Math.abs(z) - H / 2 - 5)));
    /** Many of one thing, wherever `where` puts them. It may turn a place down. */
    const many = (name: string, n: number, where: (i: number) => [x: number, y: number, z: number, size: number] | null, mat = k, seen = true, casts = true) => {
      const spots: THREE.Matrix4[] = [];
      for (let i = 0; i < n; i++) { const p = where(i); if (!p) continue; o.position.set(p[0], p[1], p[2]); o.rotation.set(0, r() * 6.28, 0); o.scale.setScalar(p[3]); o.updateMatrix(); spots.push(o.matrix.clone()); }
      for (const { slot, geo } of part(name)) { const q = new THREE.InstancedMesh(geo, mat(slot), spots.length); spots.forEach((x, i) => q.setMatrixAt(i, x)); q.castShadow = casts; q.receiveShadow = seen; q.frustumCulled = false; g.add(q); }
    };
    const taken = (x: number, z: number, by: number, floors: boolean) => { const tx = x / T + (m.w - 1) / 2, ty = (m.h - 1) / 2 - z / T; return (floors ? [...m.pieces, ...m.floors] : m.pieces).some((p) => tx > p.x - 0.5 - by && tx < p.x + p.w - 0.5 + by && ty > p.y - 0.5 - by && ty < p.y + p.h - 0.5 + by); };
    // Underfoot: small ferns and seedlings on the field, never as high as cover; thick beyond it.
    const low = (most: number, floors = true) => (): [number, number, number, number] | null => { const x = (r() - 0.5) * (W + 4), z = (r() - 0.5) * (H + 4), s = most * (0.4 + r() ** 2 * 0.6); return taken(x, z, 0.1, floors) ? null : [x, land(x, z), z, s]; };
    many('fern_a', 220, low(0.75), k, true, false); many('fern_b', 80, low(0.6), k, true, false); many('broad_c', 90, low(0.7), k, true, false);
    const beyond = (far: number, size: number, near = 1) => (): [number, number, number, number] | null => { const a = r() * 6.283, d = near + r() ** 1.4 * far, x = Math.max(-W / 2 - d, Math.min(W / 2 + d, Math.cos(a) * (W + d * 2))), z = Math.max(-H / 2 - d, Math.min(H / 2 + d, Math.sin(a) * (H + d * 2))); return z > H / 2 + 16 ? null : [x, land(x, z) - 0.03, z, size * (0.6 + r() * 0.7)]; };
    many('fern_b', 140, beyond(24, 1.5), k, true, false); many('fern_c', 140, beyond(24, 1.6), k, true, false); many('broad_a', 90, beyond(18, 1.7)); many('palm_b', 50, beyond(22, 1.7)); many('bush_a', 130, (i) => { const p = beyond(30, 1.5, 2)(); return p && [p[0], p[1] + 0.5 * p[3], p[2], p[3] * (i % 4 ? 1 : 1.8)]; });
    // The forest: tall trunks with their heads in the haze. None to the south, between the field and the camera.
    const trees: [number, number, number, number][] = [];
    for (let i = 0; i < 620 && trees.length < 120; i++) {
      const x = (r() - 0.5) * (W + 130), z = (r() - 0.66) * (H + 120), outX = Math.abs(x) - W / 2, outZ = Math.abs(z) - H / 2;
      if ((outX < 4 && outZ < 4) || z > H / 2 - 2 || trees.some((t) => Math.hypot(t[0] - x, t[2] - z) < 4.5)) continue;
      trees.push([x, land(x, z) - 0.1, z, 0.7 + r() * 0.5]);
    }
    for (const [n, name] of ['tall_a', 'tall_b'].entries()) many(name, trees.length, (i) => i % 2 === n ? trees[i] : null, k, true, false);
    const crown = (i: number): [number, number, number, number] => { const t = trees[i % trees.length], top = (i % trees.length) % 2 ? 16 : 13, a = i * 2.4; return [t[0] + Math.cos(a) * 2.3 * t[3], t[1] + top * t[3] * (0.78 + r() * 0.24), t[2] + Math.sin(a) * 2.3 * t[3], t[3] * (0.85 + r() * 0.4)]; };
    many('crown_a', trees.length * 2, crown, k, false, false); many('crown_b', trees.length, crown, k, false, false);
    // The same leaves over the field as well, which nobody sees but for the shade they throw.
    const unseen = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), shade = k('sprig') as THREE.MeshStandardMaterial;
    unseen.map = shade.map; unseen.alphaTest = 0.4; unseen.side = THREE.DoubleSide;
    many('shade', 11, () => { const x = (r() - 0.5) * (W + 6), z = (r() - 0.5) * (H + 6); return [x + SUN.x * 17, 15, z + SUN.z * 17, 0.8 + r() * 0.5]; }, () => unseen, false);
    g.add(air(W, H, 0.015, 0.2, 0.05));
    return g;
  },
  edge: 0xd8f0b8,
  setting() {
    const sun = new THREE.DirectionalLight(0xffedc4, 5.2);
    sun.position.copy(SUN).multiplyScalar(56);
    const sky = new THREE.Group(), env = new THREE.Scene();
    sky.add(forest(true)); env.add(forest(false));
    return { sky, env, film: 1.05, fog: new THREE.Fog(HAZE, 16, 120), sun, fill: new THREE.HemisphereLight(0xc4d8b4, 0x787252, 4.4) };
  },
};
/** What it needs loaded, and the mud it leaves on a soldier. */
export const FINE: Fine = { place, dust: MUD, files: import.meta.glob<string>('../assets/battlefield/jungle/*', { eager: true, query: '?url', import: 'default' }) };

/** The forest floor: dead leaves, mud showing through, moss in patches, and water standing in the lowest of it. */
function floored(m: GroundMap) {
  return worldly('forest', { ...nearness(m), leafC: { value: scan('litter_color', 1, true) }, leafN: { value: scan('litter_normal') }, mudC: { value: scan('mud_color', 1, true) }, mudN: { value: scan('mud_normal') }, mossC: { value: scan('moss_color', 1, true) } },
    'uniform sampler2D uNear, leafC, leafN, mudC, mudN, mossC; uniform vec2 uSize;', `
    vec2 p = vAt.xz; vec4 wide = texture2D(uNoise, p * .013 + .1), mid = texture2D(uNoise, p * .071 + .3), close = texture2D(uNoise, p * .37);
    vec2 nearAt = p / uSize + .5; float by = texture2D(uNear, vec2(nearAt.x, 1. - nearAt.y)).r;
    mat2 turn = mat2(.8, .6, -.6, .8); vec2 a = p * .46, b = turn * p * .29 + .31; float mixed = smoothstep(.35, .65, mid.g);
    vec3 leaf = mix(texture2D(leafC, a).rgb, texture2D(leafC, b).rgb, .3 + .4 * mixed), mud = mix(texture2D(mudC, a * .8).rgb, texture2D(mudC, b * .9).rgb, mixed);
    float muddy = smoothstep(.44, .60, wide.r * .5 + mid.r * .5 + (close.g - .5) * .2 - by * .12), mossy = smoothstep(.56, .70, wide.g * .5 + mid.g * .35 + close.r * .22 + by * .12 - muddy * .1);
    tone = mix(leaf * vec3(1.35, 1.2, .95), mud * vec3(.85, .82, .72), muddy);
    tone = mix(tone, texture2D(mossC, p * .8).rgb * vec3(.62, .68, .45) * (.55 + .8 * close.g), mossy * .8);
    tone *= mix(.72, 1.2, wide.g * .4 + mid.r * .6) * (1. - .45 * by);
    vec2 n1 = mix(texture2D(leafN, a).xy, texture2D(mudN, a * .8).xy, muddy) * 2. - 1., n2 = mix(texture2D(leafN, b).xy, texture2D(mudN, b * .9).xy, muddy) * 2. - 1.; n2 = n2 * turn;
    bump = vec3((n1.x + n2.x) * .6, 0., -(n1.y + n2.y) * .6); rough = mix(.92, .74, muddy);
    // Under the trees all round it is always shade, with flecks of sun.
    float under = smoothstep(0., 9., max(abs(p.x) - uSize.x * .5, abs(p.y) - uSize.y * .5) + 2.); tone *= mix(1., .34 + .5 * smoothstep(.55, .68, close.g * .5 + mid.g * .5), under);
    vec2 e = vec2(.3, 0.); bump.xz -= vec2(texture2D(uNoise, (p + e.xy) * .071 + .3).r - mid.r, texture2D(uNoise, (p + e.yx) * .071 + .3).r - mid.r) * 1.6;
    float wet = muddy * smoothstep(.60, .70, mid.r * .6 + wide.r * .45 - (close.r - .5) * .12); tone *= mix(1., .38, wet); rough = mix(rough, .2, smoothstep(.0, .25, wet)); bump *= 1. - .93 * wet; glint = .16;`, new THREE.MeshStandardMaterial({ envMapIntensity: 0.6 }));
}

/** The forest itself, photographed all round, turned so that its light comes from where the sun is. */
function forest(seen: boolean) {
  const sky = scan('jungle_sky');
  sky.wrapT = THREE.ClampToEdgeWrapping; sky.generateMipmaps = false; sky.minFilter = THREE.LinearFilter;
  return new THREE.Mesh(new THREE.SphereGeometry(600, 48, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { sky: { value: sky }, haze: { value: HAZE }, seen: { value: seen ? 1 : 0 } },
    vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform sampler2D sky; uniform vec3 haze; uniform float seen; varying vec3 d;
      void main() {
        vec3 v = normalize(d); float round = fract((atan(v.z, v.x) - ${Math.atan2(SUN.z, SUN.x).toFixed(4)}) / 6.28318 + ${SKY_SUN});
        vec3 c = texture2D(sky, vec2(round, clamp(1. - asin(clamp(v.y, 0., 1.)) / 1.5708, .002, .998))).rgb; c = c * c * 9.;
        c = mix(vec3(dot(c, vec3(.3, .6, .1))), c, .8);
        if (seen > .5) c = mix(haze * 1.1, min(c, vec3(1.6)) * .8, .25 + .45 * smoothstep(.0, .5, v.y)); else c = mix(min(c, vec3(5.)), vec3(.10, .10, .05), smoothstep(.02, -.1, v.y));
        gl_FragColor = vec4(c, 1.);
      }`,
  }));
}
