// The jungle ruin: humid green, great snapped trunks and their roots, fallen logs, mossy stonework, mist and shafts of light.
import * as THREE from 'three';
import { RISE, T, add, boulder, box, deck, dome, dressing, mat, materials, merge, mottle, rnd, ladder, type Place } from './battlefieldKit';

const bark = mat(0x5a4632, 0.95, 0), heart = mat(0x9a7a4c, 0.9, 0), moss = mat(0x4f7a2e, 1, 0), stone = mat(0x8b8a76, 0.95, 0), stoneDark = mat(0x605f52, 0.95, 0), vine = mat(0x35561f, 0.95, 0);
const leaves = [0x2f6b2a, 0x47862f, 0x66973a].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, metalness: 0, side: THREE.DoubleSide }));

/** One broad leaf: a creased diamond from its stalk at the origin, pointing along x. */
function leaf(length: number, width: number) {
  const g = new THREE.BufferGeometry(), l = length, w = width / 2;
  const p = [0, 0, 0, l * 0.45, 0.06 * l, w, l, -0.12 * l, 0, 0, 0, 0, l, -0.12 * l, 0, l * 0.45, 0.06 * l, -w];
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(12), 2));
  g.computeVertexNormals();
  return g;
}
/** A rosette of leaves round a point. */
function tuft(o: THREE.Object3D, r: () => number, x: number, y: number, z: number, size: number, n: number, lift = 0.35, k = leaves[Math.floor(r() * 3)]) {
  const turn = r() * 6;
  for (let i = 0; i < n; i++) {
    const a = turn + (i / n) * Math.PI * 2 + (r() - 0.5) * 0.5, m = add(o, leaf(size * (0.75 + r() * 0.5), size * 0.45), k, x, y, z);
    m.rotation.set(0, a, lift + (r() - 0.5) * 0.5, 'YZX');
  }
}
/** A limb from one point to another, thinner at its end. */
function limb(o: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, ra: number, rb: number, k: THREE.Material, sides = 7) {
  const m = add(o, new THREE.CylinderGeometry(rb, ra, a.distanceTo(b), sides), k);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return m;
}
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** A trunk with buttress roots. */
function trunk(o: THREE.Object3D, r: () => number, h: number, R: number) {
  limb(o, v(0, 0, 0), v((r() - 0.5) * 0.15, h, (r() - 0.5) * 0.15), R, R * 0.72, bark, 10);
  const turn = r() * 6;
  for (let i = 0; i < 5; i++) { const a = turn + i * 1.257 + (r() - 0.5) * 0.5, c = Math.cos(a), s = Math.sin(a); limb(o, v(c * R * 0.55, 0.85 + r() * 0.35, s * R * 0.55), v(c * (R + 0.3 + r() * 0.15), -0.05, s * (R + 0.3 + r() * 0.15)), 0.14, 0.09, bark, 5); }
}

export const JUNGLE: Place = {
  ground() {
    const map = mottle({ seed: 31, base: '#596b39', tones: ['34,50,22', '132,112,66'], alpha: 2, specks: 5200, speck: (g, x, y, r) => {
      // Leaf litter and blades of grass.
      g.fillStyle = ['rgba(150,120,55,.55)', 'rgba(120,150,60,.55)', 'rgba(30,45,20,.5)', 'rgba(170,175,90,.35)'][Math.floor(r() * 4)];
      g.beginPath(); g.ellipse(x, y, 1.5 + r() * 5, 0.8 + r() * 1.8, r() * 3.14, 0, 6.3); g.fill();
    } });
    map.repeat.set(20, 20);
    return new THREE.MeshStandardMaterial({ map, roughness: 0.95, metalness: 0 });
  },
  rise: (x, z, out) => Math.min(1, out / 40) * (Math.sin(x * 0.08) * Math.cos(z * 0.06) * 1.6 + Math.sin(x * 0.031 - z * 0.022) * 2 + 2) + Math.max(0, out - 75) * 0.14 * (1 + Math.sin(x * 0.05) * Math.cos(z * 0.04)),
  dress(r) {
    const cap = (o: THREE.Object3D, w: number, d: number, x: number, y: number) => { box(o, w * (0.5 + r() * 0.3), 0.07, d * 0.8, x + (r() - 0.5) * w * 0.2, y + 0.02, 0, moss); };
    const base = dressing(materials({ wall: 0x77766a, dark: 0x3a3d34, trim: 0xb99a45, rock: 0x77766a, crateA: 0x6d6b45, crateB: 0x80603a, white: 0xa9a993, lamp: 0x8dffc8, warm: 0xffc46a }), r, cap);
    return {
      ...base,
      tree(o) {
        // snapped off just above head height, so it hides little from above; a few thin sprays high up.
        const h = 1.95 + r() * 0.35;
        trunk(o, r, h, 0.5);
        for (let i = 0; i < 6; i++) { const a = r() * 6, q = r() * 0.28; add(o, new THREE.ConeGeometry(0.1, 0.3 + r() * 0.45, 4), heart, Math.cos(a) * q, h + 0.1, Math.sin(a) * q); }
        boulder(o, r, moss, 0.78, 0.1, 0.78, 0, 0, 1).position.y = h;
        const a = r() * 6, end = v(Math.cos(a) * 0.85, h + 0.35, Math.sin(a) * 0.85);
        limb(o, v(0, h - 0.5, 0), end, 0.12, 0.06, bark, 5);
        tuft(o, r, end.x, end.y, end.z, 0.6, 6, 0.1);
        for (let i = 0; i < 3; i++) { const b = r() * 6, len = 0.8 + r() * 1.4; box(o, 0.05, len, 0.05, Math.cos(b) * 0.48, h - 0.2 - len / 2, Math.sin(b) * 0.48, vine); }
        for (let i = 0; i < 3; i++) { const b = r() * 6; tuft(o, r, Math.cos(b) * 0.55, 0.1, Math.sin(b) * 0.55, 0.45, 4, 0.5); }
      },
      brush(o, w, d) {
        // A thicket of canes and broad leaves, grown in three clumps that fly apart when blown.
        for (let c = 0; c < 3; c++) {
          const a = c * 2.09 + r(), x = Math.cos(a) * w * 0.22, z = Math.sin(a) * d * 0.22, clump = new THREE.Group(), green = leaves[c];
          for (let i = 0; i < 4; i++) { const px = x + (r() - 0.5) * 0.5, pz = z + (r() - 0.5) * 0.5, h = 1.5 + r() * 0.8; limb(clump, v(px, 0, pz), v(px + (r() - 0.5) * 0.3, h, pz + (r() - 0.5) * 0.3), 0.05, 0.035, green, 5); tuft(clump, r, px, h, pz, 0.5, 5, 0.2, green); }
          for (let i = 0; i < 4; i++) tuft(clump, r, x * 0.8 + (r() - 0.5) * 0.3, 0.2 + i * 0.4, z * 0.8 + (r() - 0.5) * 0.3, 0.68, 6, 0.3, green);
          merge([clump], o);
        }
      },
      ruin(o, w, d) {
        // Courses of fitted stone, broken unevenly along the top.
        const along = w >= d, long = Math.max(w, d), thick = Math.min(w, d) * 0.82, n = Math.round(long / 0.75), len = long / n;
        const at = (s: number, y: number, l: number, h: number, t: number, k: THREE.Material) => box(o, along ? l : t, h, along ? t : l, along ? s : 0, y, along ? 0 : s, k);
        at(0, 0.14, long, 0.28, Math.min(w, d) * 0.96, stoneDark);
        for (let i = 0; i < n; i++) {
          const s = -long / 2 + (i + 0.5) * len, high = 1.9 + r() * 0.55;
          at(s, 0.71, len * 0.96, 0.86, thick * (0.94 + r() * 0.08), stone);
          at(s, 1.2, len * 1.01, 0.12, thick * 1.06, stoneDark);
          at(s + (r() - 0.5) * 0.06, (1.26 + high) / 2, len * 0.95, high - 1.26, thick * (0.86 + r() * 0.1), stone);
          if (r() < 0.65) at(s, high + 0.03, len * (0.6 + r() * 0.4), 0.09, thick * 0.9, moss);
        }
        for (let i = 0; i < n / 2; i++) { const s = (r() - 0.5) * long * 0.8, side = r() < 0.5 ? -1 : 1, l = 0.5 + r() * 0.9; box(o, along ? 0.16 : 0.05, l, along ? 0.05 : 0.16, along ? s : side * thick * 0.51, 2 - l / 2, along ? side * thick * 0.51 : s, vine); }
      },
      // A temple terrace, still whole enough to stand on.
      roof(o, w, d) {
        deck(o, w, d, { side: stone, post: stoneDark, top: stoneDark, edge: stone });
        for (let i = 0; i < w * d / 3; i++) boulder(o, r, moss, 0.5 + r() * 0.9, 0.03, 0.4 + r() * 0.7, (r() - 0.5) * (w - 1.2), (r() - 0.5) * (d - 1.2), 1).position.y = RISE;
        for (let i = 0; i < w; i++) { const l = 0.5 + r() * 1.1; box(o, 0.16, l, 0.05, (r() - 0.5) * w * 0.9, RISE - l / 2, d * 0.5, vine); }
      },
      ladder(o, _w, _d, p) { ladder(o, p.up ?? 0, { rail: bark, rung: heart }); },
      rubble(o, w, d) {
        for (let i = 0; i < Math.round(w / T) * 3; i++) {
          const k = i % 3, x = -w / 2 + T * (Math.floor(i / 3) + 0.5) + [-0.28, 0.32, 0.02][k], y = [0.28, 0.24, 0.66][k];
          const b = box(o, 0.72 + r() * 0.2, 0.48 + r() * 0.12, 0.62 + r() * 0.3, x, y, (r() - 0.5) * d * 0.3, k === 1 ? stoneDark : stone);
          b.rotation.set((r() - 0.5) * 0.25, r() * 1.5, (r() - 0.5) * 0.25);
        }
        boulder(o, r, moss, w * 0.6, 0.18, d * 0.6, 0, 0, 1).position.y = 0.75;
      },
      log(o, w, d) {
        const along = w >= d, long = Math.max(w, d) * 0.98, g = new THREE.Group(); g.rotation.y = along ? 0 : Math.PI / 2;
        add(g, new THREE.CylinderGeometry(0.42, 0.47, long, 11).rotateZ(Math.PI / 2), bark, 0, 0.45);
        for (const s of [-1, 1]) add(g, new THREE.CircleGeometry(s < 0 ? 0.4 : 0.34, 11).rotateY(s * Math.PI / 2), heart, s * (long / 2 + 0.01), 0.45);
        box(g, long * 0.6, 0.09, 0.45, (r() - 0.5) * long * 0.25, 0.88, 0, moss);
        limb(g, v(long * 0.15, 0.7, 0), v(long * 0.3, 1.2, 0.25), 0.11, 0.07, bark, 5);
        for (const s of [-1, 1]) tuft(g, r, s * long * 0.3, 0.1, s * 0.45, 0.45, 5, 0.6, leaves[1]);
        merge([g], o);
      },
    };
  },
  floor() {
    const map = mottle({ seed: 13, base: '#6c6b5a', tones: ['40,48,28', '170,168,140'], alpha: 2, specks: 1400, speck: (g, x, y, r) => { g.fillStyle = 'rgba(70,105,40,.45)'; g.beginPath(); g.arc(x, y, 1 + r() * 6, 0, 6.3); g.fill(); } });
    const c = (map.image as HTMLCanvasElement).getContext('2d')!, r = rnd(17);
    c.strokeStyle = 'rgba(30,40,20,.7)';
    for (let y = 0; y < 1024; y += 128) for (let x = (y / 128) % 2 * 64 - 128; x < 1024; x += 160) { c.lineWidth = 3 + r() * 5; c.strokeRect(x, y, 160, 128); }
    return new THREE.MeshStandardMaterial({ map, roughness: 0.9, metalness: 0 });
  },
  scenery(g, r, W, H) {
    // Grass and low ferns underfoot, none as high as cover.
    for (let i = 0; i < 230; i++) tuft(g, r, (r() - 0.5) * (W + 6), 0.03, (r() - 0.5) * (H + 6), 0.2 + r() * 0.18, 5, 0.7);
    // The forest around: full crowns, but none south of the field, where they would stand between it and the camera.
    for (let i = 0; i < 190; i++) {
      const x = (r() - 0.5) * (W + 110), z = (r() - 0.62) * (H + 110), outX = Math.abs(x) - W / 2, outZ = Math.abs(z) - H / 2;
      if (outX < 4 && outZ < 4) continue;
      const tree = new THREE.Group(), near = z < H / 2, h = near ? 6 + r() * 7 : 1 + r(), y = near ? h : 0.6; tree.position.set(x, 0, z); g.add(tree);
      if (!near) { if (outZ < 34) for (let k = 0; k < 4; k++) tuft(tree, r, (r() - 0.5) * 2, 0.3, (r() - 0.5) * 2, 0.9, 6); continue; }
      trunk(tree, r, h, 0.45 + r() * 0.5);
      for (let k = 0; k < 4; k++) boulder(tree, r, leaves[Math.floor(r() * 3)], 3.5 + r() * 4, 0.9 + r() * 1.2, 3.5 + r() * 4, (r() - 0.5) * 3, (r() - 0.5) * 3, 1, 0.45).position.y = y + (r() - 0.3) * 1.8;
    }
    for (let i = 0; i < 40; i++) { const a = r() * Math.PI * 2, x = Math.cos(a) * (W / 2 + 3 + r() * 14), z = Math.sin(a) * (H / 2 + 3 + r() * 14), s = 0.8 + r() * 2.4; boulder(g, r, i % 3 ? stone : moss, s, s * 0.45, s * 0.8, x, z, 1); }
  },
  weather: (W, H) => air(W, H, 0.2, 0.5, 0.11),
  edge: 0xc8e8a8,
  setting() {
    const sun = new THREE.DirectionalLight(0xffe6ae, 3.1);
    sun.position.set(16, 34, -9);
    const sky = new THREE.Group();
    sky.add(dome('float h = max(0., d.y); vec3 c = mix(vec3(.20,.30,.21), vec3(.22,.34,.34), smoothstep(0.,.3,h)); c = mix(c, vec3(.07,.15,.20), smoothstep(.3,.9,h)); c += vec3(.6,.5,.2) * pow(max(0., dot(d, normalize(vec3(.4,.35,-.85)))), 12.) * .6; gl_FragColor = vec4(c,1.);'));
    return { sky, fog: new THREE.Fog(0x44604a, 55, 190), sun, fill: new THREE.HemisphereLight(0xbfe0c8, 0x3a3a1c, 1.35) };
  },
};

/** Mist, `over` the field and thicker `round` it, and shafts of light through the canopy. */
export function air(W: number, H: number, over: number, round: number, shafts: number) {
  const g = new THREE.Group(), t = { value: 0 }, tick = () => { t.value = performance.now() / 1000; };
  const noise = 'float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); float a = fract(sin(dot(i, vec2(12.9,78.2)))*43758.5), b = fract(sin(dot(i+vec2(1,0), vec2(12.9,78.2)))*43758.5), c = fract(sin(dot(i+vec2(0,1), vec2(12.9,78.2)))*43758.5), e = fract(sin(dot(i+vec2(1,1), vec2(12.9,78.2)))*43758.5); return mix(mix(a,b,f.x), mix(c,e,f.x), f.y); }';
  const vertexShader = 'varying vec2 u; varying vec3 w; void main(){ u = uv; vec4 q = modelMatrix * vec4(position,1.); w = q.xyz; gl_Position = projectionMatrix * viewMatrix * q; }';
  // Low mist, thick among the trees round the field and thin over it.
  [0.25, 0.7].forEach((y, i) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(W + 90, H + 90).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { t, edge: { value: new THREE.Vector2(W / 2, H / 2) } }, vertexShader,
      fragmentShader: `uniform float t; uniform vec2 edge; varying vec2 u; varying vec3 w; ${noise}
        void main(){ vec2 p = w.xz * .12 + vec2(t * .05, t * .02) * ${(1 + i * 0.6).toFixed(1)} + ${(i * 7.3).toFixed(1)}; float k = smoothstep(.45, .85, n(p) * .65 + n(p * 2.7) * .35);
          float out_ = smoothstep(-2., 14., max(abs(w.x) - edge.x, abs(w.z) - edge.y)); gl_FragColor = vec4(.50, .66, .55, k * mix(${over.toFixed(3)}, ${round.toFixed(3)}, out_)); }`,
    }));
    m.position.y = y; m.renderOrder = -1; m.onBeforeRender = tick; g.add(m);
  });
  // Shafts of light through the canopy, leaning the way the sun falls.
  const r = rnd(53), lean = v(16, 34, -9).normalize();
  for (let i = 0; i < 11; i++) {
    const R = 0.7 + r() * 1.3, len = 22;
    const m = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.6, R, len, 14, 1, true), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { t, seed: { value: r() * 20 } },
      vertexShader: 'varying vec2 u; varying float face; void main(){ u = uv; vec4 q = modelViewMatrix * vec4(position,1.); face = abs(dot(normalize(normalMatrix * normal), normalize(-q.xyz))); gl_Position = projectionMatrix * q; }',
      fragmentShader: `uniform float t, seed; varying vec2 u; varying float face; void main(){ float a = pow(clamp(face, .001, 1.), 2.5) * smoothstep(0., .25, u.y) * (1. - smoothstep(.35, 1., u.y)) * (.75 + .25 * sin(u.x * 38. + seed + t * .4) * sin(t * .3 + seed)); gl_FragColor = vec4(1., .9, .55, a * ${shafts.toFixed(3)}); }`,
    }));
    m.quaternion.setFromUnitVectors(v(0, 1, 0), lean);
    m.position.set((r() - 0.5) * W, 0, (r() - 0.5) * H).addScaledVector(lean, len / 2 - 0.5);
    m.renderOrder = 4; m.onBeforeRender = tick; g.add(m);
  }
  return g;
}
