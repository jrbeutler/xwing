// The dust moon in detail: scanned sand, rock and worn metal, modelled buildings and cover, and a low sun through the haze.
import * as THREE from 'three';
import type { GroundMap } from '@xw/ground';
import { hot } from '../visuals';
import { DUST } from './battlefieldDust';
import { RISE, T, TOWARD, ladder, rnd, type Place } from './battlefieldKit';
import { blotches, part, put, scan, surface, type Surface } from './battlefieldScans';

export const SAND = 0x8a7260;
const HAZE = new THREE.Color(0xa98672).multiplyScalar(0.7), SUN = new THREE.Vector3(-30, 23, 15).normalize();
/** Where the sun stands in the picture of the sky, as a share of the way round. */
const SKY_SUN = 0.604;

/** This battle's materials, by the name each part of a model asks for. `crate` comes in three colours. */
function palette() {
  const s = (o: Omit<Surface, 'sand'>) => surface({ ...o, sand: SAND }), glow = (c: number, k: number) => new THREE.MeshBasicMaterial({ color: hot(c, k) });
  const crates = [0x4d5638, 0x7a4630, 0x5d6468].map((tint) => s({ scan: 'paint', per: 0.5, tint, wear: 0.9, rust: 0.6, dust: 0.7, grime: 0.6, rough: 1.5 }));
  const fixed: Record<string, THREE.Material> = {
    paint: s({ scan: 'paint', per: 0.4, tint: 0x747a78, wear: 0.9, rust: 0.6, dust: 0.75, grime: 0.7, rough: 1.5 }),
    white: s({ scan: 'paint', per: 0.33, tint: 0xa59c8c, wear: 0.9, rust: 0.75, dust: 0.6, grime: 0.75, rough: 1.5 }),
    trim: s({ scan: 'paint', per: 0.6, tint: 0xb47a1c, wear: 1, rust: 0.55, dust: 0.45, grime: 0.55, rough: 1.5 }),
    trim2: s({ scan: 'paint', per: 0.6, tint: 0x393f42, wear: 1, rust: 0.45, dust: 0.6, grime: 0.4, rough: 1.5 }),
    bare: s({ scan: 'paint', per: 0.8, tint: 0x77746e, rust: 0.7, dust: 0.5, grime: 0.7, metal: 2.2, rough: 1.4 }),
    dark: s({ scan: 'paint', per: 0.6, tint: 0x16181a, rust: 0.2, dust: 0.5, rough: 1.8 }),
    concrete: s({ scan: 'concrete', per: 0.34, tint: 0x77716a, dust: 0.5, grime: 0.6 }),
    tread: s({ scan: 'tread', per: 0.9, tint: 0x5b5d5d, rust: 0.45, dust: 0.45, grime: 0.5 }),
    lamp: glow(0x9fe0ff, 1.9), warm: glow(0xff9a48, 2.6), screen: glow(0x4fb4d8, 1.1), glow: glow(0x6fffd2, 2.4),
    rail: s({ scan: 'paint', per: 1, tint: 0xb47a1c, rust: 0.4, dust: 0.2, rough: 1.5 }), rung: s({ scan: 'paint', per: 1, tint: 0x8a8883, rust: 0.3, dust: 0.2, rough: 1.5 }),
  };
  for (const k of ['barrier', 'barrel', 'generator']) fixed[k] = s({ scan: k, dust: 0.7, grime: 0.45 });
  for (const k of ['a', 'b', 'c']) fixed[`boulder_${k}`] = s({ scan: `boulder_${k}`, cast: 0xbfc6cc, dust: 0.8, grime: 0.2 });
  return (crate = 0) => (slot: string) => slot === 'crate' ? crates[crate] : fixed[slot] ?? fixed.paint;
}
/** Made when a battle is set up, and used for everything in it. */
let mats: ReturnType<typeof palette>;

export const DUST_FINE: Place = {
  ...DUST,
  seg: 260,
  ground: (m) => sandy(m),
  dress: (r) => {
    mats = palette();
    const k = mats(), pick = <X,>(a: X[]) => a[Math.floor(r() * a.length)];
    const cells = (w: number, d: number, f: (x: number, z: number) => void) => { for (let i = 0; i < Math.round(w / T); i++) for (let j = 0; j < Math.round(d / T); j++) f((i + 0.5) * T - w / 2, (j + 0.5) * T - d / 2); };
    const rock = (o: THREE.Object3D, w: number, h: number, d: number, x = 0, z = 0) => {
      const name = pick(['boulder_a', 'boulder_b', 'boulder_c']), g = part(name)[0].geo;
      g.computeBoundingBox();
      const s = g.boundingBox!.getSize(new THREE.Vector3()), along = (s.x > s.z) === (w > d), b = r() < 0.5 ? 0 : Math.PI;
      put(o, name, k, { x, z, turn: (along ? 0 : Math.PI / 2) + b, size: [(along ? w : d) / s.x, h / (s.y * 0.9), (along ? d : w) / s.z] });
    };
    return {
      ...DUST.dress(r),
      wall: (o, w, d) => cells(w, d, (x, z) => put(o, pick(['wall_a', 'wall_a', 'wall_b', 'wall_c', 'wall_c']), k, { x, z, turn: Math.floor(r() * 4) * Math.PI / 2 })),
      barrier: (o, w, d) => cells(w, d, (x, z) => put(o, 'barrier', k, { x, z, turn: (r() < 0.5 ? 0 : Math.PI) + (r() - 0.5) * 0.07, size: [0.93, 0.9, 1.5] })),
      crates: (o, w, d) => cells(w, d, (x, z) => {
        const n = r(), turn = Math.floor(r() * 4) * Math.PI / 2 + (r() - 0.5) * 0.1;
        if (n < 0.74) put(o, pick(['crate_a', 'crate_b']), mats(pick([0, 0, 1, 2])), { x, z, turn });
        else if (n < 0.91) for (const [i, j] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) put(o, 'barrel', k, { x: x + i * 0.33 + (r() - 0.5) * 0.04, z: z + j * 0.33 + (r() - 0.5) * 0.04, turn: r() * 6 });
        else put(o, 'generator', k, { x, z, turn: (r() < 0.5 ? 0 : Math.PI) + (r() - 0.5) * 0.1, size: [1.62, 1.62, 1.75] });
      }),
      stack: (o, w, d) => put(o, 'container', mats(pick([0, 1, 1, 2])), { turn: (w > d ? 0 : Math.PI / 2) + (r() < 0.5 ? 0 : Math.PI), size: [Math.max(w, d) / (2 * T), 1, Math.min(w, d) / T] }),
      tank: (o, w, d) => { const s = Math.min(w, d) / (3 * T); put(o, 'tank', k, { size: [s, s, s] }); },
      rock: (o, w, d) => { rock(o, w * 0.99, 1.1, d * 0.95); if (w > T) rock(o, w * 0.4, 0.7, d * 0.75, w * 0.27, 0.12); },
      machine: (o, w, d) => put(o, 'machine', k, { turn: w > d ? Math.PI / 2 : 0, size: [Math.min(w, d) / T, 1, Math.max(w, d) / (2 * T)] }),
      console: (o, w, d) => put(o, 'console', k, { size: [w / (2 * T), 1, Math.min(1, d / T)] }),
      reactor: (o) => { put(o, 'reactor', k); const l = new THREE.PointLight(0x6fffd2, 16, 12, 1.8); l.position.y = 2; o.add(l); },
      roof: (o, w, d, p, m) => {
        cells(w, d, (x, z) => put(o, 'deck', k, { x, z }));
        for (const x of [-1, 1]) for (const z of [-1, 1]) put(o, 'post', k, { x: x * (w / 2 - 0.08), z: z * (d / 2 - 0.08) });
        // A wall for each tile round the edge; plain behind a ladder, and a shutter only where there is room to use it.
        const X = Math.round(w / T), Z = Math.round(d / T), used = (x: number, y: number) => m.pieces.find((q) => x >= q.x && x < q.x + q.w && y >= q.y && y < q.y + q.h);
        for (let i = 0; i < X; i++) for (let j = 0; j < Z; j++) TOWARD.forEach((v) => {
          const a = i + v.x, b = j + v.z;
          if (a >= 0 && a < X && b >= 0 && b < Z) return;
          const by = used(p.x + a, p.y + p.h - 1 - b), n = r();
          put(o, by || n < 0.45 ? 'edge_a' : n < 0.68 ? 'edge_b' : 'edge_c', k, { x: (i + 0.5) * T - w / 2, z: (j + 0.5) * T - d / 2, turn: Math.atan2(v.x, v.z) });
        });
      },
      ladder: (o, _w, _d, p) => ladder(o, p.up ?? 0, { rail: k('rail'), rung: k('rung') }),
    };
  },
  /** Poured slabs, two tiles across. */
  pave(into, w, d, x, z) {
    const X = Math.ceil(w / (2 * T)), Z = Math.ceil(d / (2 * T)), a = w / X, b = d / Z;
    for (let i = 0; i < X; i++) for (let j = 0; j < Z; j++) put(into, 'slab', mats(), { x: x - w / 2 + (i + 0.5) * a, z: z - d / 2 + (j + 0.5) * b, size: [a / (2 * T), 1, b / (2 * T)] });
  },
  scenery(g, r, W, H) {
    const k = mats(), far = (s: number, d: number, sink: number) => {
      const a = r() * Math.PI * 2, x = Math.cos(a) * (W / 2 + d), z = Math.sin(a) * (H / 2 + d), y = DUST.rise!(x, z, Math.hypot(Math.max(0, Math.abs(x) - W / 2 - 5), Math.max(0, Math.abs(z) - H / 2 - 5)));
      put(g, `boulder_${'abc'[Math.floor(r() * 3)]}`, k, { x, y: y - sink * s * 1.3, z, turn: r() * 6, size: [s, s * (0.7 + r() * 0.7), s] });
    };
    for (let i = 0; i < 34; i++) far(0.5 + r() * 1.5, 9 + r() * 50, 0.7);
    // Buttes, out in the haze.
    for (let i = 0; i < 16; i++) far(5 + r() * 6, 110 + r() * 50, 0.45);
  },
  weather(W, H, m) {
    const g = new THREE.Group(), r = rnd(613), n = 1500, o = new THREE.Object3D(), k = mats();
    // Loose stones, more of them off the paving and the field.
    for (const [i, name] of ['stone_a', 'stone_b', 'stone_c'].entries()) {
      const { slot, geo } = part(name)[0], from = k(slot) as THREE.MeshStandardMaterial, mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ map: from.map, color: 0xffeedd, roughness: 1 }), n / 3);
      let at = 0;
      for (let tries = 0; at < n / 3 && tries < n * 4; tries++) {
        const x = (r() - 0.5) * (W + 26), z = (r() - 0.5) * (H + 26), tx = x / T + (m.w - 1) / 2, ty = (m.h - 1) / 2 - z / T, s = (i === 2 ? 0.3 : 0.09) * (0.3 + r() ** 9 * 2.6);
        if (m.floors.some((f) => tx > f.x - 0.6 && tx < f.x + f.w - 0.4 && ty > f.y - 0.6 && ty < f.y + f.h - 0.4)) continue;
        o.position.set(x, 0, z); o.rotation.set(0, r() * 6.28, 0); o.scale.set(s, s * 0.8, s * (0.7 + r() * 0.5)); o.updateMatrix(); mesh.setMatrixAt(at++, o.matrix);
      }
      mesh.count = at; mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; g.add(mesh);
    }
    return g;
  },
  edge: 0xffe0b8,
  setting() {
    const sun = new THREE.DirectionalLight(0xffd0a2, 4.2);
    sun.position.copy(SUN).multiplyScalar(62);
    const sky = new THREE.Group(), env = new THREE.Scene();
    sky.add(dusk(true)); env.add(dusk(false));
    return { sky, env, film: 1, fog: new THREE.Fog(HAZE, 26, 300), sun, fill: new THREE.HemisphereLight(0xaab4cc, 0x8a6a54, 1.4) };
  },
};

/** The ground: sand that turns to gravel in patches, with low ripples, and darker and stonier close to whatever stands on it. */
function sandy(m: GroundMap) {
  const k = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  // How near each bit of ground is to something standing on it, drawn from above with soft edges. North is up.
  const px = 12, pad = 2, c = document.createElement('canvas');
  c.width = (m.w + pad * 2) * px; c.height = (m.h + pad * 2) * px;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
  for (const [blur, a] of [[9, 0.55], [3, 0.6]]) { g.filter = `blur(${blur}px)`; g.fillStyle = `rgba(255,255,255,${a})`; for (const p of m.pieces) if (!p.on && p.look !== 'ladder') g.fillRect((p.x + pad) * px, (m.h - p.y - p.h + pad) * px, p.w * px, p.h * px); }
  const near = new THREE.CanvasTexture(c);
  const own = { uNear: { value: near }, uSize: { value: new THREE.Vector2((m.w + pad * 2) * T, (m.h + pad * 2) * T) }, uNoise: { value: blotches() }, sandC: { value: scan('sand_color', 1, true) }, sandN: { value: scan('sand_normal') }, rockC: { value: scan('gravel_color', 1, true) }, rockN: { value: scan('gravel_normal') } };
  k.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, own);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = (modelMatrix * vec4(position, 1.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vAt; uniform sampler2D uNear, uNoise, sandC, sandN, rockC, rockN; uniform vec2 uSize; vec3 bump;`)
      .replace('#include <map_fragment>', `
      vec2 p = vAt.xz; float away = length(vViewPosition);
      vec4 wide = texture2D(uNoise, p * .013), mid = texture2D(uNoise, p * .071 + .3);
      vec2 nearAt = p / uSize + .5; float by = texture2D(uNear, vec2(nearAt.x, 1. - nearAt.y)).r;
      // Each texture twice, at sizes and angles that never line up, so that no tile can be picked out.
      mat2 turn = mat2(.8, .6, -.6, .8); vec2 a = p * .42, b = turn * p * .137 + .31; float mixed = smoothstep(.35, .65, mid.g);
      vec3 sand = mix(texture2D(sandC, a).rgb, texture2D(sandC, b).rgb, .35 + .4 * mixed), rocky = mix(texture2D(rockC, a * .9).rgb, texture2D(rockC, b * 1.3).rgb, mixed);
      float stony = smoothstep(.5, .68, wide.r * .55 + mid.r * .4 + by * .22 + dot(rocky, vec3(.4)) * .25);
      vec3 ground = mix(mix(sand, vec3(dot(sand, vec3(.33))), .5) * vec3(1.2, 1.1, 1.05), mix(rocky, vec3(dot(rocky, vec3(.33))), .35) * vec3(1.12, 1.02, .98), stony);
      ground *= mix(.86, 1.14, wide.g * .5 + mid.r * .5);
      ground *= 1. - .5 * by;
      diffuseColor.rgb *= ground;
      vec3 n1 = mix(texture2D(sandN, a).xyz, texture2D(rockN, a * .9).xyz, stony) * 2. - 1.;
      vec3 n2 = mix(texture2D(sandN, b).xyz, texture2D(rockN, b * 1.3).xyz, stony) * 2. - 1.; n2.xy = n2.xy * turn;
      // Hollows, and ripples left by the wind where it is sandy.
      vec2 e = vec2(.35, 0.); float h0 = mid.r; vec2 slope = vec2(texture2D(uNoise, (p + e.xy) * .071 + .3).r - h0, texture2D(uNoise, (p + e.yx) * .071 + .3).r - h0) * 1.3;
      float wave = (p.x * .8 + p.y * .45 + mid.g * 2.2) * 9.; vec2 ripple = vec2(.8, .45) * cos(wave) * .17 * (1. - stony) * smoothstep(.4, .7, wide.g) * (1. - smoothstep(14., 40., away));
      bump = vec3((n1.xy * .75 + n2.xy * .6) * vec2(1., -1.) - slope - ripple, 1.);`)
      .replace('#include <normal_fragment_maps>', 'normal = normalize(normal + (viewMatrix * vec4(bump.x, 0., bump.y, 0.)).xyz);');
  };
  k.customProgramCacheKey = () => 'battlefield-sand';
  return k;
}

/** The sky: a real evening one, turned so that its sun is where the light comes from, with the ringed planet pale behind the haze. */
function dusk(seen: boolean) {
  const sky = scan('sky');
  sky.wrapT = THREE.ClampToEdgeWrapping; sky.generateMipmaps = false; sky.minFilter = THREE.LinearFilter;
  const to = new THREE.Vector3(0.2, 0.3, -0.93).normalize();
  return new THREE.Mesh(new THREE.SphereGeometry(600, 48, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { sky: { value: sky }, haze: { value: HAZE }, sand: { value: new THREE.Color(SAND) }, sun: { value: SUN }, to: { value: to }, seen: { value: seen ? 1 : 0 } },
    vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform sampler2D sky; uniform vec3 haze, sand, sun, to; uniform float seen; varying vec3 d;
      void main() {
        vec3 v = normalize(d);
        float round = fract((atan(v.z, v.x) - ${Math.atan2(SUN.z, SUN.x).toFixed(4)}) / 6.28318 + ${SKY_SUN});
        vec3 c = texture2D(sky, vec2(round, clamp(1. - asin(clamp(v.y, 0., 1.)) / 1.5708, .002, .998))).rgb;
        c = min(c * c * 9., vec3(4.));
        // A dustier air than Earth's: warmer, and deeper overhead.
        float grey = dot(c, vec3(.3, .55, .15));
        c = mix(vec3(grey), c, .75) * mix(vec3(.66, .48, .37), vec3(.40, .38, .44), smoothstep(0., .55, v.y));
        float facing = max(0., dot(v, normalize(vec3(sun.x, .1, sun.z))));
        c += vec3(.55, .25, .1) * pow(facing, 7.) * .55;
        if (seen > .5) {
          // The planet, lit by the same sun, and its ring.
          vec3 r = normalize(cross(to, vec3(.25, 1., 0.))), u = cross(r, to); vec2 q = vec2(dot(v, r), dot(v, u)) / .15;
          float ahead = step(0., dot(v, to)), l = length(q), disc = 1. - smoothstep(.985, 1.01, l);
          vec3 n = r * q.x + u * q.y - to * sqrt(max(0., 1. - l * l)); float day = smoothstep(-.1, .7, dot(n, normalize(sun + vec3(0., .25, .55))));
          float bands = .85 + .15 * sin(q.y * 17. + sin(q.x * 3.) * .8) * (1. - l * .4);
          vec2 f = vec2(q.x, q.y * 3.6 + q.x * .5); float e = length(f), ring = smoothstep(1.35, 1.4, e) * (1. - smoothstep(2.05, 2.1, e)) * (.55 + .45 * sin(e * 34.)) * (1. - step(0., f.y) * disc);
          float clear = smoothstep(.02, .3, v.y) * ahead;
          c *= .8; c += (disc * day * bands * vec3(.19, .165, .165) + ring * vec3(.12, .10, .09)) * clear;
        }
        // Into the haze at the horizon; the land bounces light from below.
        c = mix(haze + vec3(.5, .2, .06) * pow(facing, 5.) * .5, c, smoothstep(-.01, .16, v.y));
        if (seen < .5) c = mix(c, sand * vec3(1.2, 1.05, .95), smoothstep(.0, -.08, v.y));
        gl_FragColor = vec4(c, 1.);
      }`,
  }));
}
