// The ice outpost in detail: wind-packed snow and bare blue ice, pressure ridges, drifted-in habitats, and a sun that barely clears the horizon.
import * as THREE from 'three';
import type { GroundMap } from '@xw/ground';
import { hot } from '../visuals';
import { ICE } from './battlefieldIce';
import { T, ladder, type Fine, type Place } from './battlefieldKit';
import { made, yard } from './battlefieldMade';
import { ROCKS } from './battlefieldRocks';
import { nearness, put, scan, surface, worldly, type Surface } from './battlefieldScans';

const SNOW = 0xb4bfcb, HAZE = new THREE.Color(0x6f8cae).multiplyScalar(0.62), SUN = new THREE.Vector3(-34, 15, 10).normalize();
/** Where the brightest part of the sky's picture is, as a share of the way round. */
const SKY_SUN = 0.6;

/** Snow, as the ground and everything heaped on it is: `p` a point in metres. Packed by the wind into long low ridges, crusted in places. */
const SNOWY = `uniform sampler2D snowC, snowN, crustN, crackN;
  vec3 snowTone(vec3 p, vec3 w, float mid) { return mix(vec3(.72, .78, .86), laid(snowC, p * .5, w) * vec3(1.06, 1.1, 1.15), .5) * mix(.88, 1.08, mid); }
  vec3 iceTone(vec3 p, vec3 w, vec3 n, float much, out vec3 lean) {
    lean = leans(crackN, p * .55, w); vec3 fine = leans(crackN, p.yzx * 1.7 + .3, w.yzx);
    float crack = smoothstep(.25, .75, length(lean)), vein = smoothstep(.35, .8, length(fine));
    float cloud = texture2D(uNoise, p.xz * .21 + p.y * .33).r, milk = texture2D(uNoise, p.xy * .47 + p.z * .29).g;
    // Deep and clear in some places, full of air in others, with white fractures through it.
    vec3 c = mix(vec3(.035, .15, .22), vec3(.15, .36, .46), smoothstep(.3, .75, cloud * .6 + milk * .4));
    return mix(c, vec3(.48, .65, .74), clamp(crack * .55 + vein * .22 + much, 0., 1.));
  }`;
const pictures = () => ({ snowC: { value: scan('snow_color', 1, true) }, snowN: { value: scan('snow_normal') }, crustN: { value: scan('crust_normal') }, crackN: { value: scan('crack_normal') } });

function palette() {
  const pics = pictures(), s = (o: Omit<Surface, 'sand'>) => surface({ sand: SNOW, lies: SNOW, lie: 0.5, dust: 0.45, ...o }), glow = (c: number, k: number) => new THREE.MeshBasicMaterial({ color: hot(c, k) });
  const snow = worldly('snow', pics, SNOWY, `
    vec3 w = sides(up); float mid = texture2D(uNoise, vAt.xz * .17 + vAt.y * .2).r;
    tone = snowTone(vAt, w, mid); rough = .88; bump = leans(snowN, vAt * .6, w) * .45 + leans(crustN, vAt * .33, w) * .12;`);
  const ice = worldly('ice', pics, SNOWY, `
    vec3 w = sides(up), lean; float fine = texture2D(uNoise, vAt.xz * 1.3 + vAt.y * .9).g, broad = texture2D(uNoise, vAt.xz * .31 + .2).r;
    float edge = vWorn.x * .55; tone = iceTone(vAt, w, up, edge, lean);
    vec3 eye = normalize(cameraPosition - vAt); float skim = pow(1. - abs(dot(eye, up)), 3.);
    tone = mix(tone, vec3(.30, .50, .60), skim * .5) * (.7 + .5 * vWorn.y) * mix(.55, 1.15, smoothstep(.1, 2., vAt.y + (broad - .5)));
    // Rime on top and up the weather side.
    float rime = smoothstep(.56, .8, up.y * .6 + fine * .25 + broad * .3); rough = mix(.16 + .25 * fine, .9, max(rime, edge)); bump = mix(lean * .8 + leans(crustN, vAt * .5, w) * .3, leans(snowN, vAt * .7, w) * .5, rime);
    tone = mix(tone, vec3(.62, .70, .79), rime);
    // Light gets into it, and comes out blue.
    glowing = vec3(.006, .045, .07) * (1. - rime) * (.5 + broad);`, new THREE.MeshStandardMaterial({ envMapIntensity: 1.3 }));
  const fixed: Record<string, THREE.Material> = {
    snow, ice,
    paint: s({ scan: 'paint', per: 0.4, tint: 0x6a7780, wear: 0.7, rust: 0.25, grime: 0.55, rough: 1.4 }),
    white: s({ scan: 'paint', per: 0.33, tint: 0xa3a9ab, wear: 0.7, rust: 0.4, grime: 0.5, rough: 1.4 }),
    hull: s({ scan: 'paint', per: 0.45, tint: 0x8f4a2c, wear: 0.9, rust: 0.45, grime: 0.7, rough: 1.4, lie: 0.62 }),
    trim: s({ scan: 'paint', per: 0.6, tint: 0xc2641c, wear: 0.9, rust: 0.3, grime: 0.45, rough: 1.4 }),
    trim2: s({ scan: 'paint', per: 0.6, tint: 0x30383f, wear: 0.9, rust: 0.25, grime: 0.3, rough: 1.4 }),
    bare: s({ scan: 'paint', per: 0.8, tint: 0x75797b, rust: 0.35, grime: 0.5, metal: 2.2, rough: 1.3 }),
    dark: s({ scan: 'paint', per: 0.6, tint: 0x15181b, rust: 0.1, rough: 1.7 }),
    concrete: s({ scan: 'concrete', per: 0.34, tint: 0x6a7076, dust: 0.75, grime: 0.5, lie: 0.55 }),
    tread: s({ scan: 'tread', per: 0.9, tint: 0x565c61, rust: 0.2, dust: 0.3, grime: 0.4, lie: 0.3 }),
    lamp: glow(0x9fe0ff, 2), warm: glow(0xff9a48, 2.8), pane: glow(0xffa24e, 1.5), screen: glow(0x4fb4d8, 1.2), glow: glow(0x6fffd2, 2.4), beacon: glow(0xff3a2a, 3),
    rail: s({ scan: 'paint', per: 1, tint: 0xc2641c, rust: 0.2, lie: 0.2, rough: 1.4 }), rung: s({ scan: 'paint', per: 1, tint: 0x8a8d90, rust: 0.2, lie: 0.3, rough: 1.4 }),
  };
  for (const k of ['barrier', 'barrel', 'generator']) fixed[k] = s({ scan: k, grime: 0.4, lie: 0.6 });
  for (const k of ['a', 'b', 'c']) fixed[`boulder_${k}`] = s({ scan: `boulder_${k}`, cast: 0x6d7880, grime: 0.2, lie: 0.75 });
  const crates = [0x7a3f28, 0x46565c, 0x5c5f55].map((tint) => s({ scan: 'paint', per: 0.5, tint, wear: 0.8, rust: 0.35, grime: 0.5, rough: 1.4, lie: 0.55 }));
  return (crate = 0) => (slot: string) => slot === 'crate' ? crates[crate] : fixed[slot] ?? fixed.paint;
}
let mats: ReturnType<typeof palette>;

/** Smooth noise, for the lie of the land. */
function hills(x: number, z: number) {
  const at = (i: number, j: number) => { const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return s - Math.floor(s); }, e = (t: number) => t * t * (3 - 2 * t), i = Math.floor(x), j = Math.floor(z), a = e(x - i), b = e(z - j);
  return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
}
const rise = (x: number, z: number, out: number) => {
  let peak = 0, amp = 1, f = 0.016;
  for (let k = 0; k < 5; k++) { peak += amp * (1 - Math.abs(hills(x * f + k * 7.3 + 3, z * f + k * 3.1 + 40) * 2 - 1)) ** 2; amp *= 0.46; f *= 2.1; }
  // Peaks all round but to the south, where the camera is.
  const far = Math.max(0, Math.min(1, (out - 42) / 75)), open = 1 - 0.85 * Math.max(0, Math.min(1, (z - 5) / 70));
  return Math.min(1, out / 30) * (hills(x * 0.06, z * 0.06) * 2.6 + hills(x * 0.19, z * 0.15) * 0.7) + far * far * open * peak * 27;
};

const place: Place = {
  ...ICE,
  seg: 300,
  rise,
  ground: (m) => drifted(m),
  dress: (r) => {
    mats = palette();
    const k = mats(), pick = <X,>(a: X[]) => a[Math.floor(r() * a.length)], Y = yard(r, mats);
    /** Snow lying on a flat top. */
    const cap = (o: THREE.Object3D, w: number, d: number, y: number, x = 0, z = 0, deep = 0.09) => put(o, pick(['cap_a', 'cap_b']), k, { x, y, z, turn: pick([0, Math.PI]), size: [w, deep, d] });
    const heap = (o: THREE.Object3D, w: number, d: number, h: number, x: number, z: number) => put(o, pick(['heap_a', 'heap_b', 'heap_c']), k, { x, z, turn: r() * 6, size: [w, h, d] });
    return {
      ...ICE.dress(r), ...Y,
      crates: (o, w, d) => { Y.crates(o, w, d); if (r() < 0.8) heap(o, w * 1.15, d * 0.7, 0.22, 0, -d * 0.35); },
      barrier: (o, w, d) => { Y.barrier(o, w, d); heap(o, w * 1.1, d * 0.8, 0.26, 0, -d * 0.15); },
      ice: (o, w, d) => made.cells(w, d, (x, z) => { const s = 0.9 + r() * 0.14; put(o, pick(['ridge_a', 'ridge_b', 'ridge_c', 'ridge_d']), k, { x, z, turn: Math.floor(r() * 4) * Math.PI / 2 + (r() - 0.5) * 0.3, size: [s, 0.88 + r() * 0.14, s] }); }),
      drift: (o, w, d) => {
        made.cells(w, d, (x, z) => put(o, pick(['blocks_a', 'blocks_b', 'blocks_c']), k, { x, z, turn: (r() < 0.5 ? 0 : Math.PI) + (r() - 0.5) * 0.08, size: [0.97, 0.98, 0.9] }));
        if (r() < 0.5) put(o, 'splinter', k, { x: (r() - 0.5) * w * 0.5, z: 0.36, turn: (r() - 0.5) * 0.6 });
      },
      module: (o, w, d) => {
        const along = w >= d, long = Math.max(w, d), g = new THREE.Group(), n = Math.round(long / T) - 1, wide = Math.min(w, d) / (2 * T);
        g.rotation.y = along ? 0 : Math.PI / 2; o.add(g);
        for (const s of [-1, 1]) put(g, 'hab_end', k, { x: s * (long / 2 - 0.75), turn: s < 0 ? 0 : Math.PI, size: [1, 1, wide] });
        // The two ends reach 0.75 m in; lengths fill what is left between them.
        for (let i = 0; i < n - 1; i++) put(g, i % 2 ? 'hab_b' : pick(['hab_a', 'hab_a', 'hab_b']), k, { x: (i - (n - 2) / 2) * T, turn: r() < 0.5 ? 0 : Math.PI, size: [1, 1, wide] });
        cap(g, long * 0.84, 1.5, 2.1, 0, 0, 0.1);
        for (const s of [-1, 1]) { heap(g, long * (0.5 + r() * 0.3), 1, 0.45 + r() * 0.3, (r() - 0.5) * long * 0.4, s * (Math.min(w, d) / 2 - 0.1)); heap(g, 1.3, 0.9, 0.34, s * long * 0.3, -s * (Math.min(w, d) / 2)); }
      },
      roof: (o, w, d, p, m) => { Y.roof(o, w, d, p, m); for (const s of [-1, 1]) heap(o, w * 0.5, 0.7, 0.3, s * w * 0.26 * r(), s * d * 0.5); },
      ladder: (o, _w, _d, p) => ladder(o, p.up ?? 0, { rail: k('rail'), rung: k('rung') }),
    };
  },
  pave: (into, w, d, x, z) => made.slabs(into, mats(), w, d, x, z),
  scenery(g, r, W, H) {
    const k = mats(), name = (a: string, n = 3) => a + 'abcd'[Math.floor(r() * n)];
    const stand = (what: string, d: number, s: [number, number, number], sink = 0.1) => {
      const a = r() * Math.PI * 2, x = Math.cos(a) * (W / 2 + d), z = Math.sin(a) * (H / 2 + d), y = rise(x, z, Math.hypot(Math.max(0, Math.abs(x) - W / 2 - 5), Math.max(0, Math.abs(z) - H / 2 - 5)));
      if (z < H / 2 + 12) put(g, what, k, { x, y: y - sink * s[1], z, turn: r() * 6, size: s });
    };
    // Ice shoved up in lines across the plain, and rocks the wind has cleared.
    for (let i = 0; i < 60; i++) { const s = 0.9 + r() * 1.5; stand(name('ridge_', 4), 5 + r() * 38, [s * 1.2, s * (0.6 + r() * 0.7), s], 0.35); }
    for (let i = 0; i < 26; i++) { const s = 0.6 + r() * 1.8; stand(name('boulder_'), 6 + r() * 45, [s, s * 0.8, s], 0.5); }
    for (let i = 0; i < 40; i++) stand(name('heap_'), 2 + r() * 30, [3 + r() * 6, 0.4 + r() * 0.9, 2 + r() * 3], 0.1);
    for (const [x, z] of [[-W / 2 - 4, -H / 2 + 5], [W / 2 + 4, -H / 2 + 9], [W / 2 + 5, H / 6]]) put(g, 'mast', k, { x, z, y: 0.2, turn: r() * 6 });
    for (let i = 0; i < 46; i++) { const s = 0.5 + r() * 1.3; put(g, name('heap_'), k, { x: (r() - 0.5) * W, z: (r() - 0.5) * H, turn: 0.4 + (r() - 0.5) * 0.5, size: [s * 1.8, 0.05 + r() * 0.07, s * 0.8] }); }
  },
  edge: 0xcfe6ff,
  setting() {
    const sun = new THREE.DirectionalLight(0xffd9b8, 3.6);
    sun.position.copy(SUN).multiplyScalar(62);
    const sky = new THREE.Group(), env = new THREE.Scene();
    sky.add(twilight(true)); env.add(twilight(false));
    return { sky, env, film: 1, fog: new THREE.Fog(HAZE, 40, 330), sun, fill: new THREE.HemisphereLight(0xa5bce0, 0x8c9cb4, 2.1) };
  },
};
/** What it needs loaded, and the snow it leaves on a soldier. */
export const FINE: Fine = { place, dust: SNOW, files: { ...import.meta.glob<string>('../assets/battlefield/ice/*', { eager: true, query: '?url', import: 'default' }), ...ROCKS } };

/** The land: drifts and wind ridges, bare ice where the wind has scoured it, trodden round whatever stands there, and rock on the steep of the peaks. */
function drifted(m: GroundMap) {
  return worldly('snowfield', { ...pictures(), ...nearness(m), cragC: { value: scan('crag_color', 1, true) }, cragN: { value: scan('crag_normal') } }, `uniform sampler2D uNear, cragC, cragN; uniform vec2 uSize; ${SNOWY}`, `
    vec3 w = sides(up), flat_ = vec3(0., 1., 0.); vec2 p = vAt.xz; float away = length(vViewPosition);
    vec4 wide = texture2D(uNoise, p * .011 + .4), mid = texture2D(uNoise, p * .063 + .3), close = texture2D(uNoise, p * .31);
    vec2 nearAt = p / uSize + .5; float by = texture2D(uNear, vec2(nearAt.x, 1. - nearAt.y)).r;
    tone = snowTone(vAt, w, mid.r);
    bump = leans(snowN, vAt * .37, w) * .5 + leans(snowN, vAt.zyx * .113 + .2, w.zyx) * .4;
    // Ridges carved by the wind, all leaning one way.
    vec2 wind = vec2(.86, .51), q = vec2(dot(p, wind), dot(p, vec2(-wind.y, wind.x))) * vec2(.045, .24) + mid.g * .12;
    float h = texture2D(uNoise, q).r, carve = smoothstep(.35, .7, wide.g); vec2 e = vec2(.02, 0.);
    float hx = texture2D(uNoise, q + e.xy).r - h, hy = texture2D(uNoise, q + e.yx).r - h;
    bump.xz -= (wind * hx * .5 + vec2(-wind.y, wind.x) * hy * 1.7) * mix(.35, 1.3, carve) * (1. - smoothstep(60., 160., away));
    bump += leans(crustN, vAt * .21, w) * .28 * carve;
    tone *= mix(.86, 1.06, smoothstep(.3, .7, h)); rough = .86;
    // Scoured to the ice.
    float bare = smoothstep(.69, .77, wide.r * .62 + mid.g * .3 + (1. - h) * .28 - by * .25) * smoothstep(.93, .985, up.y); vec3 lean;
    vec3 ice = iceTone(vAt, w, up, 0., lean); tone = mix(tone, ice * .95, bare * .88); rough = mix(rough, .13 + close.g * .3, bare); bump = mix(bump, lean * .22, bare);
    // Trodden, and grey with it.
    float trod = smoothstep(.15, .7, by + (close.g - .5) * .4); tone *= mix(vec3(1.), vec3(.66, .68, .72), trod * .6); bump += leans(crustN, vAt * .9, w) * .5 * trod;
    // Too steep for snow to stay.
    float steep = smoothstep(.80, .66, up.y + (mid.r - .5) * .35 + (close.r - .5) * .18); vec3 rock = laid(cragC, vAt * .09, w) * 1.1 * (.6 + .8 * wide.g);
    tone = mix(tone, rock * vec3(.8, .9, 1.05), steep); rough = mix(rough, .95, steep); bump = mix(bump, leans(cragN, vAt * .09, w) * 1.3, steep);`);
}

/** A real twilight sky, turned so that its glow is where the sun is, with the aurora over it. */
function twilight(seen: boolean) {
  const sky = scan('ice_sky'), t = { value: 0 };
  sky.wrapT = THREE.ClampToEdgeWrapping; sky.generateMipmaps = false; sky.minFilter = THREE.LinearFilter;
  const m = new THREE.Mesh(new THREE.SphereGeometry(600, 48, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { sky: { value: sky }, haze: { value: HAZE }, sun: { value: SUN }, seen: { value: seen ? 1 : 0 }, t },
    vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `uniform sampler2D sky; uniform vec3 haze, sun; uniform float seen, t; varying vec3 d;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      float n1(float x) { float i = floor(x), f = fract(x); f = f * f * (3. - 2. * f); return mix(hash(vec2(i, 1.)), hash(vec2(i + 1., 1.)), f); }
      void main() {
        vec3 v = normalize(d); float turn = atan(v.z, v.x);
        float round = fract((turn - ${Math.atan2(SUN.z, SUN.x).toFixed(4)}) / 6.28318 + ${SKY_SUN});
        vec3 c = texture2D(sky, vec2(round, clamp(1. - asin(clamp(v.y, 0., 1.)) / 1.5708, .002, .998))).rgb;
        c = min(c * c * 9., vec3(4.));
        float facing = max(0., dot(v, normalize(vec3(sun.x, .04, sun.z))));
        c *= mix(vec3(.95, .9, .92), vec3(.30, .34, .48), smoothstep(.02, .6, v.y));
        c += (vec3(1., .42, .16) * pow(facing, 9.) * .9 + vec3(.5, .25, .3) * pow(facing, 2.5) * .22) * exp(-max(v.y, 0.) * 6.);
        if (seen > .5) {
          c += vec3(1., .8, .55) * smoothstep(.9993, .9998, dot(v, sun)) * 6.;
          // Stars where it is darkest.
          vec2 cell = vec2(turn * 140., v.y * 190.), id = floor(cell); float s = hash(id); c += vec3(.8, .9, 1.) * step(.992, s) * smoothstep(.32, .05, length(fract(cell) - .5)) * smoothstep(.25, .7, v.y) * .55 * (.7 + .3 * sin(t * 2. + s * 900.));
        }
        // Curtains of light, folded, with rays up them, fading upward from a sharp foot.
        for (int i = 0; i < 2; i++) {
          float k = float(i), a = turn * (1.6 + k * .7) + k * 2.4, fold = n1(a * 1.7 + t * .03 + k * 9.) + .5 * n1(a * 4.3 - t * .05) + .16 * n1(a * 15. + t * .12);
          float foot = .16 + k * .13 + .16 * (fold - .8), up = v.y - foot, rays = .45 + .75 * n1(a * 34. + fold * 9. + t * .25) * (.5 + .5 * n1(a * 110. + t * .5));
          float veil = smoothstep(-.012, .02, up) * exp(-max(up, 0.) * 7.) * rays * smoothstep(.35, .75, n1(a * 1.1 + t * .02 + k * 5.));
          c += mix(vec3(.08, .62, .34), vec3(.34, .20, .58), smoothstep(.02, .24, up)) * veil * (.62 - k * .2) * (1. - .7 * pow(facing, 3.));
        }
        c = mix(haze * (1. + .9 * vec3(1., .5, .25) * pow(facing, 4.)), c, smoothstep(-.02, .13, v.y));
        if (seen < .5) c = mix(c * 1.35, vec3(.48, .54, .63), smoothstep(0., -.08, v.y));
        gl_FragColor = vec4(c, 1.);
      }`,
  }));
  m.onBeforeRender = () => { t.value = performance.now() / 1000; };
  return m;
}
