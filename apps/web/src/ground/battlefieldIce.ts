// The ice outpost: a polar night with a low pale sun, aurora, falling snow, ice ridges and half-buried habitats.
import * as THREE from 'three';
import { hot } from '../visuals';
import { T, add, boulder, box, dome, dressing, mat, materials, mottle, rnd, stars, type Place } from './battlefieldKit';

// Kept well short of white, so the move outlines and the dimming of unseen ground still read on it.
const snow = mat(0x9fb0c8, 0.9, 0), ice = new THREE.MeshStandardMaterial({ color: 0x5f9fc4, roughness: 0.18, metalness: 0.15, flatShading: true, emissive: 0x0d2c40 }), hull = mat(0x7d5448, 0.55, 0.35), band = mat(0x2b333f, 0.6, 0.4), pane = new THREE.MeshBasicMaterial({ color: hot(0xffb060, 1.8) }), beacon = new THREE.MeshBasicMaterial({ color: hot(0xff4a3a, 2.4) }), crag = mat(0x4a5873, 0.85, 0);

/** A cluster of standing shards. */
function shards(o: THREE.Object3D, r: () => number, x: number, z: number, h: number, wide: number) {
  const q = new THREE.CylinderGeometry(wide * (0.08 + r() * 0.2), wide, h, 5 + Math.floor(r() * 2), 1);
  const s = add(o, q, ice, x, h / 2 - 0.1, z);
  s.rotation.set((r() - 0.5) * 0.22, r() * 6, (r() - 0.5) * 0.22);
}

export const ICE: Place = {
  ground() {
    const map = mottle({ seed: 23, base: '#8495ae', tones: ['70,92,130', '190,205,225'], alpha: 1.2, specks: 3500, speck: (g, x, y, r) => {
      if (r() < 0.985) { g.fillStyle = r() < 0.6 ? 'rgba(235,244,255,.4)' : 'rgba(55,75,110,.25)'; const s = 0.6 + r() * 1.8; g.fillRect(x, y, s, s); return; }
      // Wind-carved ripples.
      g.strokeStyle = 'rgba(60,85,125,.16)'; g.lineWidth = 2 + r() * 3; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 50, y - 16, x + 90 + r() * 60, y - 4); g.stroke();
    } });
    map.repeat.set(16, 16);
    return new THREE.MeshStandardMaterial({ map, roughness: 0.82, metalness: 0 });
  },
  rise: (x, z, out) => {
    const roll = Math.sin(x * 0.055 + 2) * Math.cos(z * 0.07) * 1.4 + Math.sin(x * 0.02 + z * 0.035) * 2 + Math.abs(Math.sin(x * 0.11 - z * 0.08));
    return Math.min(1, out / 40) * (roll * 1.6 + 1.2) + Math.max(0, out - 85) * 0.22 * Math.abs(Math.sin(x * 0.043) + Math.cos(z * 0.057));
  },
  dress(r) {
    const cap = (o: THREE.Object3D, w: number, d: number, x: number, y: number) => { box(o, w, 0.09, d, x, y + 0.04, 0, snow); };
    const base = dressing(materials({ wall: 0x55687f, dark: 0x252f3e, trim: 0xd9772f, rock: 0x6f7f99, crateA: 0x8a4a34, crateB: 0x3f5566, white: 0xa8b4c4, lamp: 0x9fe0ff, warm: 0xffb468 }), r, cap);
    return {
      ...base,
      ice(o, w, d) {
        // A solid foot the width of the tiles, with tall shards out of it: full cover, and it looks it.
        boulder(o, r, ice, w * 0.98, 1.25, d * 0.94, 0, 0, 1, 0.12);
        const along = w >= d, long = Math.max(w, d), n = Math.round(long / T * 2);
        for (let k = 0; k < n; k++) { const at = -long / 2 + (k + 0.5) * (long / n) + (r() - 0.5) * 0.2, off = (r() - 0.5) * 0.35; shards(o, r, along ? at : off, along ? off : at, 1.6 + r() * 1, 0.4 + r() * 0.18); }
        boulder(o, r, snow, w * 1.02, 0.3, d * 1.02, 0, 0, 1);
      },
      module(o, w, d) {
        // A pressure hull lying along the longer side, sunk to its middle in the snow.
        const along = w >= d, long = Math.max(w, d) * 0.96, R = Math.min(w, d) / 2 * 0.94, tall = 2.15 / R;
        const hulls = new THREE.Group(); hulls.rotation.y = along ? 0 : Math.PI / 2; o.add(hulls);
        const tube = (len: number, radius: number, x: number, k: THREE.Material) => { const m = add(hulls, new THREE.CylinderGeometry(radius, radius, len, 20, 1, false, 0, Math.PI).rotateZ(Math.PI / 2), k, x); m.scale.y = tall * R / radius; return m; };
        tube(long * 0.92, R * 0.93, 0, hull);
        for (let k = -1; k <= 1; k++) tube(0.22, R, k * long * 0.36, band);
        for (const x of [-long / 2 + 0.12, long / 2 - 0.12]) tube(0.24, R * 0.8, x, band);
        for (const side of [-1, 1]) for (const k of [-0.18, 0.18]) box(hulls, long * 0.18, 0.24, 0.08, k * long, 1.05, side * R * 0.83, pane);
        box(hulls, long * 0.5, 0.14, R * 0.55, 0, 2.14, 0, snow);
        box(hulls, 0.07, 0.9, 0.07, long * 0.28, 2.5, 0, band); box(hulls, 0.14, 0.14, 0.14, long * 0.28, 3, 0, beacon);
        for (const k of [-1, 1]) boulder(hulls, r, snow, long * 0.55, 0.55, R * 0.8, k * long * 0.22, k * R * 0.72);
      },
      drift(o, w, d) {
        // A wall of cut snow blocks banked up by the wind, with a slab of ice leaning on it.
        const n = Math.round(w / T) * 2, each = w * 0.94 / n;
        for (let row = 0; row < 2; row++) for (let k = 0; k < n - row; k++) box(o, each * 0.93, 0.4, 0.55 - row * 0.08, -w * 0.47 + each * (k + 0.5 + row * 0.5), 0.2 + row * 0.42, (r() - 0.5) * 0.06, snow).rotation.y = (r() - 0.5) * 0.18;
        boulder(o, r, snow, w, 0.3, d * 0.92, 0, 0, 1);
        const s = box(o, 0.6, 0.6, 0.12, (r() - 0.5) * w * 0.4, 0.34, 0.42, ice); s.rotation.set(-0.45, (r() - 0.5) * 0.4, (r() - 0.5) * 0.6);
      },
    };
  },
  floor() {
    const map = mottle({ seed: 5, base: '#465164', tones: ['20,28,42', '170,190,215'], specks: 900, speck: (g, x, y, r) => { g.fillStyle = 'rgba(190,210,235,.3)'; g.fillRect(x, y, 2 + r() * 8, 1.5); } });
    const c = (map.image as HTMLCanvasElement).getContext('2d')!;
    c.strokeStyle = 'rgba(14,20,30,.65)'; c.lineWidth = 6;
    for (let i = 0; i <= 1024; i += 128) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i, 1024); c.moveTo(0, i); c.lineTo(1024, i); c.stroke(); }
    return new THREE.MeshStandardMaterial({ map, roughness: 0.55, metalness: 0.3 });
  },
  scenery(g, r, W, H) {
    // Peaks far off, then ice and drifts nearer in; nothing tall south of the field, where the camera is.
    for (let i = 0; i < 34; i++) { const a = r() * Math.PI * 2, d = 120 + r() * 60, h = 14 + r() * 30, R = h * (0.6 + r() * 0.5), turn = r() * 6, x = Math.cos(a) * d, z = Math.sin(a) * d; if (z > 60) continue; add(g, new THREE.ConeGeometry(R, h, 6), crag, x, h / 2 - 2, z).rotation.y = turn; add(g, new THREE.ConeGeometry(R * 0.32, h * 0.31, 6), snow, x, h * 0.855 - 1.9, z).rotation.y = turn; }
    for (let i = 0; i < 70; i++) {
      const a = r() * Math.PI * 2, d = 26 + r() * 55, x = Math.cos(a) * d, z = Math.sin(a) * d * 1.15;
      if (Math.abs(x) < W / 2 + 3 && Math.abs(z) < H / 2 + 3) continue;
      if (i % 2 && z < H / 2) for (let k = 0; k < 3; k++) shards(g, r, x + (r() - 0.5) * 3, z + (r() - 0.5) * 3, 1.5 + r() * 4, 0.6 + r() * 0.8);
      else boulder(g, r, snow, 3 + r() * 7, 0.6 + r() * 1.2, 2 + r() * 5, x, z, 1);
    }
    for (const [x, z] of [[-W / 2 - 4, -H / 2 + 5], [W / 2 + 4, -H / 2 + 9], [W / 2 + 5, H / 6]]) { box(g, 0.2, 7, 0.2, x, 3.5, z, band); box(g, 1.6, 0.08, 0.08, x, 5.6, z, band); box(g, 0.26, 0.26, 0.26, x, 7.1, z, beacon); }
    for (let i = 0; i < 70; i++) { const s = 0.25 + r() * 0.6; boulder(g, r, snow, s * 1.6, s * 0.18, s, (r() - 0.5) * W, (r() - 0.5) * H, 1); }
  },
  weather: snowfall,
  edge: 0xbfe6ff,
  setting() {
    const sun = new THREE.DirectionalLight(0xcfe0ff, 1.9);
    sun.position.set(-40, 24, 12);
    return { sky: polarNight(), fog: new THREE.Fog(0x172844, 70, 260), sun, fill: new THREE.HemisphereLight(0x5f8fd0, 0x2a3550, 1.05) };
  },
};

/** Snow drifting down over the field, moved by its own shader. */
export function snowfall(W: number, H: number): THREE.Object3D {
  const n = 2200, r = rnd(61), p = new Float32Array(n * 3), t = { value: 0 };
  for (let i = 0; i < n; i++) p.set([(r() - 0.5) * (W + 24), r() * 16, (r() - 0.5) * (H + 24)], i * 3);
  const flakes = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(p, 3)), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { t },
    vertexShader: 'uniform float t; void main(){ vec3 q = position; float s = fract(q.x * 7.31 + q.z * 3.17); q.y = mod(q.y - t * (.9 + s * .8), 16.); q.x += sin(t * .6 + s * 40.) * .7 + q.y * .12; q.z += cos(t * .5 + s * 23.) * .5; vec4 v = modelViewMatrix * vec4(q,1.); gl_PointSize = clamp((45. + s * 40.) / -v.z, 1.2, 5.); gl_Position = projectionMatrix * v; }',
    fragmentShader: 'void main(){ float a = smoothstep(.5, .1, length(gl_PointCoord - .5)); gl_FragColor = vec4(.75, .83, .95, a * .7); }',
  }));
  flakes.frustumCulled = false; flakes.renderOrder = 4;
  flakes.onBeforeRender = () => { t.value = performance.now() / 1000; };
  return flakes;
}

/** A deep blue sky: the sun barely up, curtains of aurora and stars. */
function polarNight(): THREE.Group {
  const g = new THREE.Group();
  g.add(dome(`float h = max(0., d.y); vec3 c = mix(vec3(.09,.17,.30), vec3(.012,.025,.07), smoothstep(0.,.45,h));
    float a = atan(d.x, -d.z);
    for (int i = 0; i < 3; i++) { float k = float(i);
      float base = .07 + k * .09 + .045 * sin(a * (2. + k) + k * 2.1 + t * .09) + .02 * sin(a * (7. + k * 2.) - t * .17);
      float up = h - base, curtain = smoothstep(-.012, .012, up) * exp(-max(0., up) * (11. - k * 2.));
      float rays = .55 + .45 * sin(a * (60. + k * 23.) + sin(a * 9. + t * .3) * 4. + t * .5);
      c += mix(vec3(.05,.55,.30), vec3(.30,.16,.55), smoothstep(0.,.16,up) + k * .2) * curtain * rays * smoothstep(-.3,.6, sin(a * (1.3 + k * .4) + k * 3. + t * .05)) * .75; }
    float s = dot(d, normalize(vec3(-.55,.05,-.83))); c += vec3(.55,.62,.75) * pow(max(0., s), 40.) * .45 + vec3(.95,.93,.85) * smoothstep(.99935,.9996, s);
    gl_FragColor = vec4(c,1.);`), stars(12, 1300, 0xe6f0ff, 0.75));
  return g;
}
