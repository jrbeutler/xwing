// What the detailed battlefields are made of: scanned surfaces and modelled pieces (tools/ground), and the wear and dust laid over them.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { GroundMap } from '@xw/ground';
import { bytes } from '../shipAsset';
import { T, rnd } from './battlefieldKit';

/** One surface of a modelled piece: which material it wants, and its shape. */
export interface Part { slot: string; geo: THREE.BufferGeometry }
const kit = new Map<string, Part[]>(), images = new Map<string, THREE.Texture>();
/** Every texture handed out, copies included, so that they can all be let go of with the renderer that used them. */
const out = new Set<THREE.Texture>();
export const part = (name: string) => kit.get(name) ?? [];

const loaded = new Map<string, Promise<void>>();
/** Load models and pictures: each only once. */
export const loadScans = (files: Record<string, string>) => Promise.all(Object.entries(files).map(([path, url]) => {
  const had = loaded.get(path); if (had) return had;
  const p = path.endsWith('.glb') ? model(url) : image(path.slice(path.lastIndexOf('/') + 1, -5), url);
  loaded.set(path, p); p.catch(() => loaded.delete(path));
  return p;
}));
async function model(url: string) {
  const loader = new GLTFLoader(), found = new Map<string, Part[]>();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const { scene } = await loader.parseAsync(await bytes(url), '');
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    // The packer stores small whole numbers and scales them back on the node.
    const geo = new THREE.BufferGeometry(), n = m.geometry.attributes.position.count;
    const floats = (from: string, size: number) => { const a = m.geometry.attributes[from], f = new Float32Array(n * size); if (a) for (let i = 0; i < n; i++) for (let k = 0; k < size; k++) f[i * size + k] = a.getComponent(i, k); return new THREE.BufferAttribute(f, size); };
    geo.setAttribute('position', floats('position', 3)); geo.setAttribute('normal', floats('normal', 3)); geo.setAttribute('uv', floats('uv', 2)); geo.setAttribute('worn', floats('color', 2));
    geo.setIndex(new THREE.BufferAttribute(new Uint32Array(m.geometry.index!.array), 1));
    geo.applyMatrix4(m.matrixWorld);
    let name = '';
    for (let p: THREE.Object3D | null = m; p && p !== scene; p = p.parent) if (p.name) name = p.name;
    found.set(name, [...(found.get(name) ?? []), { slot: (m.material as THREE.Material).name, geo }]);
    m.geometry.dispose();
  });
  for (const [name, parts] of found) kit.set(name, parts);
}
async function image(name: string, url: string) {
  const t = new THREE.Texture(await createImageBitmap(new Blob([await bytes(url)], { type: 'image/webp' }), { premultiplyAlpha: 'none' }));
  // The models count from the top of a picture, as their file format does.
  t.flipY = false; t.needsUpdate = true;
  images.set(name, t);
}

/** A copy of a texture, laid `per` times to a metre (or once over the model it was scanned with). */
export function scan(name: string, per = 1, color = false) {
  const t = images.get(name)!.clone();
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(per, per); t.anisotropy = 8;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true; out.add(t);
  return t;
}
/** Have a texture made elsewhere let go of with the rest. */
export const keep = (t: THREE.Texture) => { out.add(t); return t; };
const made = new Set<THREE.Material>();
/** Everything here outlives the battle it was drawn in, and holds on to that battle's renderer until it is disposed of. */
export function releaseScans() {
  for (const t of [...out, ...made]) t.dispose();
  for (const ps of kit.values()) for (const { geo } of ps) geo.dispose();
  out.clear(); made.clear(); noise = undefined;
}

let noise: THREE.DataTexture | undefined;
/** Soft noise that tiles: blotches in red, and finer ones in green. */
export function blotches() {
  if (noise) return noise;
  const n = 256, data = new Uint8Array(n * n * 4), r = rnd(77);
  for (const [k, first] of [[0, 4], [1, 16]] as const) {
    const sum = new Float32Array(n * n);
    for (let cells = first, amp = 0.5; cells <= 128; cells *= 2, amp *= 0.55) {
      const g = Float32Array.from({ length: cells * cells }, r), ease = (t: number) => t * t * (3 - 2 * t);
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const u = x / n * cells, v = y / n * cells, i = Math.floor(u), j = Math.floor(v), a = ease(u - i), b = ease(v - j), at = (p: number, q: number) => g[(q % cells) * cells + (p % cells)];
        sum[y * n + x] += amp * ((at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b);
      }
    }
    let lo = Infinity, hi = -Infinity;
    for (const v of sum) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    for (let i = 0; i < n * n; i++) { data[i * 4 + k] = ((sum[i] - lo) / (hi - lo)) * 255; data[i * 4 + 3] = 255; }
  }
  noise = new THREE.DataTexture(data, n, n);
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping; noise.magFilter = THREE.LinearFilter; noise.minFilter = THREE.LinearMipmapLinearFilter; noise.generateMipmaps = true; noise.needsUpdate = true;
  out.add(noise);
  return noise;
}

/** A scanned surface, worn at its edges, streaked, and with the dust of the place settled on it. */
export interface Surface {
  scan: string;
  /** How many times the texture is laid to a metre; for a scanned model, 1 (its own). */
  per?: number;
  /** The colour of a grey surface, or a cast over one that has its own. */
  tint?: number; cast?: number;
  /** How far paint has gone from the edges, and rust has come through, 0 to 1. */
  wear?: number; rust?: number;
  /** How much dust lies on top and is thrown up from the ground. */
  dust?: number; sand: number;
  grime?: number; rough?: number; metal?: number; bump?: number;
  /** Snow or moss lying thick on top, with an edge to it: how much, 0 to 1, and its colour. */
  lie?: number; lies?: number;
  /** Where the ground is, and how many units there are to a metre, if not the world's own (the bridge is drawn at the star map's scale). */
  unit?: THREE.Vector4;
}
export function surface(o: Surface) {
  const per = o.per ?? 1, arm = scan(`${o.scan}_arm`, per), k = new THREE.MeshStandardMaterial({
    map: scan(`${o.scan}_color`, per, true), normalMap: scan(`${o.scan}_normal`, per), aoMap: arm, roughnessMap: arm, metalnessMap: arm,
    roughness: o.rough ?? 1, metalness: o.metal ?? 1, color: o.tint ?? o.cast ?? 0xffffff,
  });
  // A tinted surface is a grey one of middling brightness.
  if (o.tint !== undefined) k.color.multiplyScalar(2);
  // Down the picture is up its bumps.
  k.normalScale.set(o.bump ?? 1, -(o.bump ?? 1));
  const own = { uNoise: { value: blotches() }, uSand: { value: new THREE.Color(o.sand) }, uWear: { value: new THREE.Vector4(o.wear ?? 0, o.rust ?? 0, o.dust ?? 0.6, o.grime ?? 0.5) }, uLies: { value: new THREE.Color(o.lies ?? 0) }, uLie: { value: o.lie ?? 0 }, uUnit: { value: o.unit ?? new THREE.Vector4(0, 0, 0, 1) } };
  k.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, own);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 worn; uniform vec4 uUnit; varying vec2 vWorn; varying vec3 vAt; varying float vUp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorn = worn; vAt = ((modelMatrix * vec4(position, 1.)).xyz - uUnit.xyz) / uUnit.w; vUp = normalize(mat3(modelMatrix) * normal).y;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform sampler2D uNoise; uniform vec3 uSand; uniform vec4 uWear; uniform vec3 uLies; uniform float uLie; float lain; varying vec2 vWorn; varying vec3 vAt; varying float vUp;')
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
      {
        vec2 q = vec2(vAt.x + vAt.z * .73, vAt.y + (vAt.x - vAt.z) * .31);
        vec4 broad = texture2D(uNoise, q * .11), close = texture2D(uNoise, q * .52 + .37), fine = texture2D(uNoise, q * 1.9 + .11);
        float streak = texture2D(uNoise, vec2((vAt.x + vAt.z) * .55, vAt.y * .035)).g;
        // Each part came from its own batch, and has weathered by its own amount.
        diffuseColor.rgb *= .88 + .24 * vWorn.y;
        float dirt = uWear.w * clamp((1. - broad.r) * .75 + (streak - .45) * 1.1 * (1. - abs(vUp)), 0., 1.);
        diffuseColor.rgb *= mix(vec3(1.), vec3(.42, .36, .31), dirt);
        roughnessFactor = mix(roughnessFactor, .9, dirt * .6);
        float rust = uWear.y * smoothstep(.66, .9, broad.r * .42 + fine.g * .34 + streak * .3 + vWorn.x * .1);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.16, .078, .04) * (.5 + fine.r), rust * .75);
        roughnessFactor = mix(roughnessFactor, .93, rust); metalnessFactor *= 1. - rust * .7;
        float chip = uWear.x * smoothstep(.61, .74, vWorn.x * .3 + close.g * .22 + fine.g * .42 - .06);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.38, .36, .34), chip);
        roughnessFactor = mix(roughnessFactor, .42, chip); metalnessFactor = mix(metalnessFactor, .85, chip);
        // Dust lies on top, and is thrown up the foot of things; on a roof it starts again.
        float h = vAt.y > 2.5 ? vAt.y - 2.5 : max(vAt.y, 0.);
        float dust = clamp(smoothstep(.4, .95, vUp) * (.25 + .75 * close.r) + exp(-h * 3.2) * (.35 + .6 * broad.r), 0., 1.) * uWear.z;
        diffuseColor.rgb = mix(diffuseColor.rgb, uSand * (.8 + .4 * close.g), dust);
        roughnessFactor = mix(roughnessFactor, .97, dust); metalnessFactor *= 1. - dust;
        lain = uLie > 0. ? smoothstep(.5, .66, vUp * .62 + broad.r * .22 + close.g * .2 + fine.g * .12 - .3 + uLie * .24) * smoothstep(.3, .6, vUp) : 0.;
        diffuseColor.rgb = mix(diffuseColor.rgb, uLies * (.72 + .36 * close.g + .2 * fine.g), lain);
        roughnessFactor = mix(roughnessFactor, .92, lain); metalnessFactor *= 1. - lain;
      }`).replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      normal = normalize(mix(normal, nonPerturbedNormal, lain * .85));`);
  };
  k.customProgramCacheKey = () => 'battlefield-surface';
  made.add(k);
  return k;
}

/** Leaves, cut out of their picture and lit from both sides. `worn` is how far out into the light each one is. */
export function leafy(name: string, cast: number) {
  const k = new THREE.MeshStandardMaterial({ map: scan(`${name}_color`, 1, true), normalMap: scan(`${name}_normal`), color: cast, roughness: 0.62, metalness: 0, side: THREE.DoubleSide, alphaTest: 0.4, shadowSide: THREE.DoubleSide });
  k.normalScale.set(0.8, -0.8);
  k.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 worn; varying vec2 vWorn;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorn = worn;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vWorn;')
      .replace('#include <alphatest_fragment>', `
        // Leaves far off would thin out to nothing; keep as much of them as there is close to.
        diffuseColor.a = clamp((diffuseColor.a - .4) / max(fwidth(diffuseColor.a), .0001) + .5, 0., 1.) * step(.12, diffuseColor.a); if (diffuseColor.a < .5) discard; diffuseColor.a = 1.;
        diffuseColor.rgb *= mix(.34, 1.25, vWorn.x) * mix(vec3(.82, .95, .8), vec3(1.2, 1.06, .8), vWorn.y);`)
      // A leaf lights up from behind, and a mass of them is lit as one.
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normal + (viewMatrix * vec4(0., 1., 0., 0.)).xyz * .9);')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
          reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.1, 1.25, .5) * directionalLights[0].color * .045 * pow(max(dot(normalize(vViewPosition), -directionalLights[0].direction), 0.), 2.);
        #endif`);
  };
  k.customProgramCacheKey = () => 'battlefield-leafy';
  made.add(k);
  return k;
}
/** How near each bit of ground is to something standing on it, drawn from above with soft edges, and the size it covers in metres. North is up. */
export function nearness(m: GroundMap) {
  const px = 12, pad = 2, c = document.createElement('canvas');
  c.width = (m.w + pad * 2) * px; c.height = (m.h + pad * 2) * px;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
  for (const [blur, a] of [[9, 0.55], [3, 0.6]]) { g.filter = `blur(${blur}px)`; g.fillStyle = `rgba(255,255,255,${a})`; for (const p of m.pieces) if (!p.on && p.look !== 'ladder') g.fillRect((p.x + pad) * px, (m.h - p.y - p.h + pad) * px, p.w * px, p.h * px); }
  const t = new THREE.CanvasTexture(c); out.add(t);
  return { uNear: { value: t }, uSize: { value: new THREE.Vector2((m.w + pad * 2) * T, (m.h + pad * 2) * T) } };
}
/**
 * A material worked out from where it is in the world, for land and for things with no picture of their own. `colour` sets `tone`, `rough`, `glint` (how bright a reflection may be)
 * and the slope of the surface `bump` (in world space), from the point `vAt`, the normal `vFace`, and `vWorn`.
 */
export function worldly(key: string, own: Record<string, THREE.IUniform>, head: string, colour: string, k = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 })) {
  const uniforms = { uNoise: { value: blotches() }, ...own };
  k.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 worn; varying vec2 vWorn; varying vec3 vAt, vFace;').replace('#include <begin_vertex>', `#include <begin_vertex>
      vWorn = worn; vec4 stood = vec4(position, 1.); vec3 facing = normal;
      #ifdef USE_INSTANCING
        stood = instanceMatrix * stood; facing = mat3(instanceMatrix) * facing;
      #endif
      vAt = (modelMatrix * stood).xyz; vFace = mat3(modelMatrix) * facing;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec2 vWorn; varying vec3 vAt, vFace; uniform sampler2D uNoise; vec3 tone, bump, glowing = vec3(0.); float rough = 1., glint = 1.;\n${TRI}\n${head}`)
      .replace('#include <map_fragment>', `{ vec3 up = normalize(vFace); ${colour} } diffuseColor.rgb *= tone;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(rough, .04, 1.);')
      .replace('#include <normal_fragment_maps>', 'normal = normalize(normal + (viewMatrix * vec4(bump, 0.)).xyz);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += glowing;')
      // Water and ice catch the sun, but not so as to blind.
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(.7 * glint)); reflectedLight.indirectSpecular = min(reflectedLight.indirectSpecular, vec3(.5 * glint));');
  };
  k.customProgramCacheKey = () => `battlefield-${key}`;
  made.add(k);
  return k;
}
/** A picture laid on from three sides, and the lean of its bumps. */
const TRI = `vec3 sides(vec3 n) { vec3 a = pow(abs(n), vec3(5.)); return a / (a.x + a.y + a.z); }
  vec3 laid(sampler2D t, vec3 p, vec3 w) { return texture2D(t, p.zy).rgb * w.x + texture2D(t, p.xz).rgb * w.y + texture2D(t, p.xy).rgb * w.z; }
  vec3 leans(sampler2D t, vec3 p, vec3 w) {
    vec2 x = (texture2D(t, p.zy).xy * 2. - 1.) * vec2(1., -1.), y = (texture2D(t, p.xz).xy * 2. - 1.) * vec2(1., -1.), z = (texture2D(t, p.xy).xy * 2. - 1.) * vec2(1., -1.);
    return vec3(0., x.yx) * w.x + vec3(y.x, 0., y.y) * w.y + vec3(z.xy, 0.) * w.z; }`;

/** Stand a modelled piece somewhere, a mesh for each of its materials. */
export function put(into: THREE.Object3D, name: string, mats: (slot: string) => THREE.Material, o: { x?: number; y?: number; z?: number; turn?: number; size?: [number, number, number] } = {}) {
  for (const { slot, geo } of part(name)) {
    const m = new THREE.Mesh(geo, mats(slot));
    m.position.set(o.x ?? 0, o.y ?? 0, o.z ?? 0); m.rotation.y = o.turn ?? 0; if (o.size) m.scale.set(...o.size);
    m.castShadow = slot !== 'glass'; m.receiveShadow = true; into.add(m);
  }
}
