// Loads the imported ship models once and hands out per-team clones.
// Until a model has loaded (or if it fails) the procedural model in visuals.ts stands in.
//
// Team colours: hulls are silver with highlights in the team colour (passed to build()).
// - Textured models: greyscale detail maps (scripts/shrink-textures.py) shade the paint, and an accent
//   mask (scripts/make-accent-masks.py, from the original colour maps) says where the team colour goes.
// - Untextured models: a named part, or a region of the hull (wing tips, nose), carries the accent.
// Lights and glow maps shine in the team colour too.
import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import wayfarerUrl from './assets/wayfarer/wayfarer.fbx?url';
import wayfarerBase from './assets/wayfarer/base.jpg?url';
import wayfarerEmissive from './assets/wayfarer/emissive.jpg?url';
// Original models built with Sculta (assets/<ship>/<ship>.sculta): packed by scripts/pack-models.mjs,
// hull textures from scripts/gen-hull-textures.mjs.
import javelinUrl from './assets/javelin/javelin.bin?url';
import javelinDetail from './assets/javelin/javelin_hull_detail.png?url';
import javelinAccent from './assets/javelin/javelin_hull_accent.png?url';
import javelinOrm from './assets/javelin/javelin_hull_orm.png?url';
import javelinNormal from './assets/javelin/javelin_hull_normal.png?url';
import kestrelUrl from './assets/kestrel/kestrel.bin?url';
import kestrelDetail from './assets/kestrel/kestrel_hull_detail.png?url';
import kestrelAccent from './assets/kestrel/kestrel_hull_accent.png?url';
import kestrelOrm from './assets/kestrel/kestrel_hull_orm.png?url';
import kestrelNormal from './assets/kestrel/kestrel_hull_normal.png?url';
import waspUrl from './assets/wasp/wasp.bin?url';
import waspDetail from './assets/wasp/wasp_hull_detail.png?url';
import waspAccent from './assets/wasp/wasp_hull_accent.png?url';
import waspOrm from './assets/wasp/wasp_hull_orm.png?url';
import waspNormal from './assets/wasp/wasp_hull_normal.png?url';
import bomberUrl from './assets/bomber/bomber.bin?url'; // packed by scripts/pack-models.mjs
const bomberMaps = import.meta.glob('./assets/bomber/*.jpg', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
import freighterUrl from './assets/freighter/freighter.bin?url'; // packed by scripts/pack-models.mjs
/** The model library (scripts/bake-palette-fbx.mjs): capital-ship models not yet tied to a ship type, by id. */
const libraryUrls = Object.fromEntries(Object.entries(import.meta.glob('./assets/library/*.bin', { eager: true, query: '?url', import: 'default' }) as Record<string, string>)
  .map(([path, url]) => [/([^/]+)\.bin$/.exec(path)![1], url]));

/** Freighter display length (procedural-model units; ships are drawn at MODEL_SCALE = 1.3×, so 78 ≈ 101 mm). */
const FREIGHTER_LENGTH = 78;

export type Skin = 'blue' | 'red';

/** Engine exhaust per side: the glow and the hot core of the nozzle (blue for the player, orange for the opponent). */
export const EXHAUST: Record<Skin, { glow: number; core: number }> = {
  blue: { glow: 0x7fd8ff, core: 0xbdefff },
  red: { glow: 0xff8a2a, core: 0xffd2a0 },
};
export interface ShipTemplate {
  /** A fresh copy of the model, +X forward, centred, in procedural-model units. */
  build(skin: Skin, color: number): THREE.Object3D;
  /** Engine exhaust points (+X forward model space) for glow sprites. */
  engines: { x: number; y: number; z: number; r: number }[];
}

const templates: Record<string, ShipTemplate> = {};
export const shipTemplate = (typeId: string): ShipTemplate | null => templates[typeId] ?? null;

// The FBX files reference textures by paths on the author's machine; never fetch those.
const BLANK_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAoAAx9k7/gAAAAASUVORK5CYII=';
const manager = new THREE.LoadingManager();
manager.setURLModifier((url) => (/\.(png|jpe?g|tga|tiff?|bmp|dds)(\.\d+)?$/i.test(url) ? BLANK_PNG : url));

/**
 * Wrap a loaded model so it faces +X (after turning it `rotY` about Y), is centred on the origin,
 * and is `length` long nose to tail.
 */
function normalise(obj: THREE.Object3D, rotY: number, length: number) {
  const pivot = new THREE.Group();
  pivot.add(obj);
  pivot.rotation.y = rotY;
  const outer = new THREE.Group();
  outer.add(pivot);
  outer.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(outer);
  const c = box.getCenter(new THREE.Vector3());
  pivot.position.sub(c);
  const k = length / box.getSize(new THREE.Vector3()).x;
  outer.scale.setScalar(k);
  outer.updateMatrixWorld(true);
  return { outer, box: new THREE.Box3().setFromObject(outer) };
}

/** Bytes of an asset URL; inlined data: URLs are decoded directly (artifact sandboxes may block fetching them). */
async function bytes(url: string): Promise<ArrayBuffer> {
  if (url.startsWith('data:')) {
    const bin = atob(url.slice(url.indexOf(',') + 1));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out.buffer;
  }
  return (await fetch(url)).arrayBuffer();
}

const castShadows = (o: THREE.Object3D) => o.traverse((m) => { if ((m as THREE.Mesh).isMesh) m.castShadow = true; });

/** Hull silver (sRGB hex; three converts it to linear). */
const SILVER = 0xc6ccd5;

/**
 * Silver paint with team-coloured highlights. Where the accent is 1 the hull takes the team colour,
 * where it is 0 it stays silver; any detail map still shades both. The accent comes from a mask texture
 * (same UVs as the detail map) or from a per-vertex `accent` attribute (see markAccents).
 */
function teamPaint(team: number, params: THREE.MeshStandardMaterialParameters, accent: { map?: THREE.Texture | null; attribute?: boolean } = {}) {
  const m = new THREE.MeshStandardMaterial({ ...params, color: 0xffffff });
  const useMap = !!(accent.map && params.map), useAttr = !!accent.attribute;
  const source = useMap && useAttr ? 'both' : useMap ? 'map' : useAttr ? 'attr' : 'none';
  const uniforms = { uSilver: { value: new THREE.Color(SILVER) }, uTeam: { value: new THREE.Color(team) }, uAccentMap: { value: accent.map ?? null } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    if (useAttr) {
      sh.vertexShader = 'attribute float accent;\nvarying float vAccent;\n' +
        sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n\tvAccent = accent;');
    }
    const acc = source === 'both' ? 'max(texture2D(uAccentMap, vMapUv).r, vAccent)'
      : source === 'map' ? 'texture2D(uAccentMap, vMapUv).r' : source === 'attr' ? 'vAccent' : '0.0';
    sh.fragmentShader = `uniform vec3 uSilver;\nuniform vec3 uTeam;\n${useMap ? 'uniform sampler2D uAccentMap;\n' : ''}${useAttr ? 'varying float vAccent;\n' : ''}` +
      sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>\n\tdiffuseColor.rgb *= mix(uSilver, uTeam, clamp(${acc}, 0.0, 1.0));`);
  };
  m.customProgramCacheKey = () => `team-paint-${source}`;
  return m;
}

/**
 * Give an untextured model's meshes a per-vertex `accent` (1 = team colour) from where each vertex sits in
 * the finished model (+X forward, Z across): the outer part of the wings and the tip of the nose.
 */
function markAccents(outer: THREE.Object3D, { wing = 0.7, nose = 0.82 } = {}) {
  outer.updateMatrixWorld(true);
  // Work in the model's own frame (before its display scale), measuring the extent and the vertices alike.
  const inv = new THREE.Matrix4().copy(outer.matrixWorld).invert();
  const meshes: { mesh: THREE.Mesh; pts: THREE.Vector3[] }[] = [];
  const box = new THREE.Box3();
  outer.traverse((n) => {
    const mesh = n as THREE.Mesh;
    if (!mesh.isMesh) return;
    const toOuter = new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld);
    const pos = mesh.geometry.attributes.position;
    const pts = Array.from({ length: pos.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(toOuter));
    for (const p of pts) box.expandByPoint(p);
    meshes.push({ mesh, pts });
  });
  const zMax = Math.max(Math.abs(box.min.z), Math.abs(box.max.z)), xMax = box.max.x;
  for (const { mesh, pts } of meshes) {
    const a = Float32Array.from(pts, (p) => (Math.abs(p.z) > wing * zMax || p.x > nose * xMax ? 1 : 0));
    mesh.geometry.setAttribute('accent', new THREE.BufferAttribute(a, 1));
  }
}

/** Memoise one material (or set) per team colour. */
function perColor<T>(make: (color: number) => T): (color: number) => T {
  const cache = new Map<number, T>();
  return (color) => {
    let v = cache.get(color);
    if (!v) { v = make(color); cache.set(color, v); }
    return v;
  };
}

/** Swap every mesh's material in a cloned model (by mesh name when a ship has distinct parts). */
function paintClone(src: THREE.Object3D, pick: (mesh: THREE.Mesh) => THREE.Material | THREE.Material[]) {
  const o = src.clone(true);
  o.traverse((n) => { const m = n as THREE.Mesh; if (m.isMesh) m.material = pick(m); });
  return o;
}

interface PackedPart { name: string; material: string; geometry: THREE.BufferGeometry; posScale: number }

/**
 * Read a model written by scripts/pack-models.mjs (format v2): per group int16 positions (× posScale),
 * optional int8 normals, optional uint16 UVs (expanded here to floats), uint16/uint32 indices.
 */
function parsePacked(buf: ArrayBuffer): PackedPart[] {
  const headerLen = new DataView(buf).getUint32(0, true);
  const header: {
    posScale: number;
    groups: { name: string; material: string; vertices: number; indices: number; wide: boolean; normals: boolean; uv: boolean; uvMin?: [number, number]; uvSize?: [number, number] }[];
  } = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, headerLen)));
  let off = 4 + headerLen;
  const take = (bytes: number) => { const at = off; off += Math.ceil(bytes / 4) * 4; return at; };
  return header.groups.map((g) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Int16Array(buf, take(g.vertices * 6), g.vertices * 3), 3));
    if (g.normals) geo.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(buf, take(g.vertices * 3), g.vertices * 3), 3, true));
    if (g.uv && g.uvMin && g.uvSize) {
      const q = new Uint16Array(buf, take(g.vertices * 4), g.vertices * 2);
      const [u0, v0] = g.uvMin, [du, dv] = g.uvSize;
      geo.setAttribute('uv', new THREE.BufferAttribute(Float32Array.from(q, (x, i) => (i % 2 ? v0 + (x / 65535) * dv : u0 + (x / 65535) * du)), 2));
    }
    const idx = g.wide ? new Uint32Array(buf, take(g.indices * 4), g.indices) : new Uint16Array(buf, take(g.indices * 2), g.indices);
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeBoundingSphere();
    return { name: g.name, material: g.material, geometry: geo, posScale: header.posScale };
  });
}

/** One group holding a packed model's parts (positions are quantised, so each mesh carries posScale). */
function packedGroup(parts: PackedPart[], material: (p: PackedPart) => THREE.Material) {
  const g = new THREE.Group();
  for (const p of parts) {
    const mesh = new THREE.Mesh(p.geometry, material(p));
    mesh.name = p.name;
    mesh.scale.setScalar(p.posScale);
    g.add(mesh);
  }
  return g;
}

async function loadFreighter() {
  const parts = parsePacked(await bytes(freighterUrl));
  // No textures came with this model: a silver hull with its armour plating in the team colour,
  // flat-shaded to keep its hard-surface panelling crisp.
  const paint = perColor((color) => ({
    hull: teamPaint(color, { metalness: 0.6, roughness: 0.4, flatShading: true }),
    plate: new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(0.8), metalness: 0.5, roughness: 0.45, flatShading: true }),
  }));
  const pick = (color: number, name: string) => (name === 'plate' ? paint(color).plate : paint(color).hull);
  const outer = packedGroup(parts, (p) => pick(0xffffff, p.name));
  // Baked at 44 units long; shown bigger so the heavy, hard-to-kill ship looks the part next to the fighters
  // (it overhangs its 60 mm base, as the fighters overhang theirs; the base still defines the rules footprint).
  const k = FREIGHTER_LENGTH / 44;
  outer.scale.setScalar(k);
  castShadows(outer);
  const box = new THREE.Box3().setFromObject(outer);
  templates.bulwark = {
    build(_skin, color) { return paintClone(outer, (m) => pick(color, m.name)); },
    engines: [{ x: box.min.x + 1, y: 0, z: 0, r: 3 * k }],
  };
}

async function loadBomber(renderer: THREE.WebGLRenderer) {
  const tl = new THREE.TextureLoader();
  const map = (file: string, srgb = false) => {
    const url = bomberMaps[`./assets/bomber/${file}`];
    if (!url) return Promise.resolve(null);
    return tl.loadAsync(url).then((t) => {
      t.flipY = false; // glTF UV convention
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = renderer.capabilities.getMaxAnisotropy();
      return t;
    });
  };
  const parts = parsePacked(await bytes(bomberUrl));
  // Per source material: detail (greyscale), normal, roughness, metalness and glow maps; the team paints over them.
  const maps = new Map<string, Awaited<ReturnType<typeof map>>[]>();
  for (const p of parts) {
    const id = /Material\.(\d+)/.exec(p.material)?.[1] ?? '';
    if (!maps.has(id)) maps.set(id, await Promise.all([
      map(`m${id}_base.jpg`, true), map(`m${id}_normal.jpg`), map(`m${id}_rough.jpg`), map(`m${id}_metal.jpg`), map(`m${id}_emissive.jpg`, true),
      map(`m${id}_accent.jpg`),
    ]));
  }
  // The one untextured part is the canopy.
  const canopy = new THREE.MeshStandardMaterial({ color: 0x0b1626, metalness: 0.9, roughness: 0.1, emissive: 0x0c2f4a, emissiveIntensity: 0.6 });
  const paint = perColor((color) => new Map([...maps].map(([id, [base, normal, rough, metal, emissive, accent]]) => [id, base
    ? teamPaint(color, {
      map: base, normalMap: normal, roughnessMap: rough, metalnessMap: metal, roughness: 1, metalness: 0.8,
      emissiveMap: emissive, emissive: emissive ? color : 0x000000, emissiveIntensity: 2, side: THREE.DoubleSide,
    }, { map: accent, attribute: true })
    : canopy])));
  const pick = (color: number, material: string) => paint(color).get(/Material\.(\d+)/.exec(material)?.[1] ?? '') ?? canopy;
  const outer = packedGroup(parts, (p) => pick(0xffffff, p.material));
  outer.children.forEach((m, i) => { m.userData.material = parts[i].material; });
  markAccents(outer, { wing: 0.72, nose: 0.86 }); // its painted trim is thin, so the wing tips and nose carry the colour too
  castShadows(outer);
  const box = new THREE.Box3().setFromObject(outer);
  templates.anvil = {
    build(_skin, color) { return paintClone(outer, (m) => pick(color, m.userData.material)); },
    // twin engine nacelles at the tail
    engines: [-1, 1].map((s) => ({ x: box.min.x + 0.8, y: 0, z: s * box.max.z * 0.6, r: 2.2 })),
  };
}

type Engine = { x: number; y: number; z: number; r: number };

/**
 * An original Sculta-built ship (assets/<ship>/<ship>.sculta). Its hull is painted all over in the team colour,
 * worn to silver at the wing rims and a few chipped seams (the accent mask), with generated panel seams, grime
 * and engine scorch; guns, engines and fittings are bare metal in fixed colours, picked by material name.
 */
async function loadScultaShip(renderer: THREE.WebGLRenderer, id: string,
  urls: { model: string; detail: string; accent: string; orm: string; normal: string },
  engines: (outer: THREE.Group, box: THREE.Box3) => Engine[]) {
  const tl = new THREE.TextureLoader();
  const tex = (url: string, srgb = false) => tl.loadAsync(url).then((t) => {
    t.flipY = false; // glTF UV convention
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return t;
  });
  const [parts, detail, accent, orm, normal] = await Promise.all([
    bytes(urls.model).then(parsePacked), tex(urls.detail, true), tex(urls.accent), tex(urls.orm), tex(urls.normal),
  ]);
  const hull = perColor((color) => teamPaint(color, {
    map: detail, roughnessMap: orm, metalnessMap: orm, roughness: 1, metalness: 1, // orm: G = roughness, B = metalness
    normalMap: normal, normalMapType: THREE.ObjectSpaceNormalMap, // baked in the model's own frame
  }, { map: accent }));
  const pick = (skin: Skin, color: number, material: string): THREE.Material => {
    if (material === 'hull') return hull(color);
    if (material === 'glow') return scultaGlow[skin];
    if (material === 'intake_glow') return scultaIntakeGlow[skin];
    if (material === 'team') return scultaTeam(color).stripe;
    return scultaFixed[material] ?? scultaFixed.gunmetal;
  };
  const outer = packedGroup(parts, (p) => pick('blue', 0xffffff, p.material));
  outer.children.forEach((m, i) => { m.userData.material = parts[i].material; });
  castShadows(outer);
  templates[id] = {
    build(skin, color) { return paintClone(outer, (m) => pick(skin, color, m.userData.material)); },
    engines: engines(outer, new THREE.Box3().setFromObject(outer)),
  };
}

const metal = (color: number, roughness: number, metalness = 0.9) => new THREE.MeshStandardMaterial({ color, metalness, roughness });
/** Fixed (unpainted) materials of the Sculta ships, by material name in their scripts. */
const scultaFixed: Record<string, THREE.Material> = {
  steel: metal(0xb3b8bf, 0.28, 0.95),
  gunmetal: metal(0x3a3d45, 0.35, 0.85),
  darksteel: metal(0x5a5d66, 0.38),
  copper: metal(0xd9803f, 0.3, 0.95),
  rubber: new THREE.MeshStandardMaterial({ color: 0x141416, metalness: 0, roughness: 0.85 }),
  glass: new THREE.MeshStandardMaterial({ color: 0x0b1626, metalness: 0.9, roughness: 0.08, emissive: 0x0c2f4a, emissiveIntensity: 0.6 }),
  laser: new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff2a1a).multiplyScalar(2) }), // emitter crystals in the gun muzzles
  missile: new THREE.MeshStandardMaterial({ color: 0xebebe6, metalness: 0.1, roughness: 0.45 }),
  warhead: new THREE.MeshStandardMaterial({ color: 0xe65a1a, metalness: 0.3, roughness: 0.4 }),
  torpedo: new THREE.MeshStandardMaterial({ color: 0x5a8cf2, metalness: 0.4, roughness: 0.3, emissive: 0x1a4099, emissiveIntensity: 0.8 }),
  paint: new THREE.MeshStandardMaterial({ color: 0xf2f2eb, metalness: 0.2, roughness: 0.5 }), // wing and nose markings
  // lights: unlit, so they read at any distance
  lens: new THREE.MeshBasicMaterial({ color: new THREE.Color(0x3380ff).multiplyScalar(1.6) }),
  nav_red: new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff1a1a).multiplyScalar(1.8) }),
  nav_green: new THREE.MeshBasicMaterial({ color: new THREE.Color(0x1aff4d).multiplyScalar(1.6) }),
  light_white: new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfff8e6).multiplyScalar(1.6) }),
  beacon: new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff9a1a).multiplyScalar(1.8) }),
};
/** Team-coloured parts that carry no hull textures: a bright stripe. */
const scultaTeam = perColor((color) => ({
  stripe: new THREE.MeshStandardMaterial({ color, metalness: 0.3, roughness: 0.4, emissive: color, emissiveIntensity: 0.25 }),
}));
/** The glow disc inside a nozzle burns in the side's exhaust colour, like the engine glow sprite. */
const scultaGlow = { blue: new THREE.MeshBasicMaterial({ color: EXHAUST.blue.core }), red: new THREE.MeshBasicMaterial({ color: EXHAUST.red.core }) };
/** A glow that burns softer, in the exhaust's outer colour (e.g. the Wasp's stern thruster): not counted as a main engine. */
const scultaIntakeGlow = { blue: new THREE.MeshBasicMaterial({ color: EXHAUST.blue.glow }), red: new THREE.MeshBasicMaterial({ color: EXHAUST.red.glow }) };

/** One exhaust per side, at the back of the model, centred on that side's nozzle glow disc (the "glow" parts). */
function glowEngines(outer: THREE.Group, box: THREE.Box3): Engine[] {
  const discs = [-1, 1].map(() => new THREE.Box3());
  const v = new THREE.Vector3();
  outer.updateMatrixWorld(true);
  for (const m of outer.children) {
    if (m.userData.material !== 'glow' || !(m instanceof THREE.Mesh)) continue;
    const pos = m.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      discs[v.z < 0 ? 0 : 1].expandByPoint(v);
    }
  }
  const size = box.getSize(new THREE.Vector3());
  return discs.map((d) => {
    const c = d.getCenter(new THREE.Vector3());
    return { x: box.min.x + size.x * 0.02, y: c.y, z: c.z, r: (d.max.y - d.min.y) * 0.5 };
  });
}

/** The Javelin: small single-engine interceptor. */
const loadJavelin = (renderer: THREE.WebGLRenderer) => loadScultaShip(renderer, 'javelin',
  { model: javelinUrl, detail: javelinDetail, accent: javelinAccent, orm: javelinOrm, normal: javelinNormal },
  (_outer, box) => {
    const size = box.getSize(new THREE.Vector3());
    // one engine on the centreline; its nozzle sits 41% of the way up the model (see javelin.sculta)
    return [{ x: box.min.x + size.x * 0.02, y: box.min.y + size.y * 0.41, z: 0, r: size.x * 0.07 }];
  });

/** The Wasp: a stingray-shaped interceptor, its leading edge one rounded curve to the wingtips; cockpit at the back over twin engine nacelles. */
const loadWasp = (renderer: THREE.WebGLRenderer) => loadScultaShip(renderer, 'wasp',
  { model: waspUrl, detail: waspDetail, accent: waspAccent, orm: waspOrm, normal: waspNormal }, glowEngines);

/** The Kestrel: heavier fighter with an engine out on each wing. */
const loadKestrel = (renderer: THREE.WebGLRenderer) => loadScultaShip(renderer, 'kestrel',
  { model: kestrelUrl, detail: kestrelDetail, accent: kestrelAccent, orm: kestrelOrm, normal: kestrelNormal },
  (outer, box) => {
    // an exhaust at each nozzle mouth (the back of the model), centred on that side's glow disc
    const discs = [-1, 1].map(() => new THREE.Box3());
    const v = new THREE.Vector3();
    outer.updateMatrixWorld(true);
    for (const m of outer.children) {
      if (m.userData.material !== 'glow' || !(m instanceof THREE.Mesh)) continue;
      const pos = m.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
        discs[v.z < 0 ? 0 : 1].expandByPoint(v);
      }
    }
    const size = box.getSize(new THREE.Vector3());
    return discs.map((d) => {
      const c = d.getCenter(new THREE.Vector3());
      return { x: box.min.x + size.x * 0.02, y: c.y, z: c.z, r: (d.max.y - d.min.y) * 0.5 };
    });
  });

/** The Wayfarer: a small textured FBX whose separate gun mesh swivels with the turret arc. */
async function loadWayfarer(renderer: THREE.WebGLRenderer) {
  const tl = new THREE.TextureLoader();
  const tex = (url: string) => tl.loadAsync(url).then((t) => {
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return t;
  });
  const [fbx, base, emissive] = await Promise.all([
    bytes(wayfarerUrl).then((b) => new FBXLoader(manager).parse(b, '')), tex(wayfarerBase), tex(wayfarerEmissive),
  ]);
  // Its texture paints most of the hull, so a mask would make it mostly team colour: accent the
  // outer pods and the nose instead.
  const paint = perColor((color) => teamPaint(color, {
    map: base, emissiveMap: emissive, emissive: color, emissiveIntensity: 2, metalness: 0.6, roughness: 0.42,
  }, { attribute: true }));
  fbx.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.material = paint(0xffffff);
    if (/gun/i.test(m.name)) m.userData.turretGun = true; // swivels with the turret arc
  });
  const { outer, box } = normalise(fbx, Math.PI / 2, 58); // source nose points +Z; a medium ship, Bulwark-sized
  markAccents(outer, { wing: 0.7, nose: 0.82 });
  castShadows(outer);
  templates.wayfarer = {
    build(_skin, color) { const m = paint(color); return paintClone(outer, () => m); },
    engines: [-1, 1].map((sd) => ({ x: box.min.x + 0.8, y: 0, z: sd * box.max.z * 0.4, r: 3 })),
  };
}

/** Ids of the models in the library (e.g. 'destroyer-3', 'cruiser-4'). */
export const LIBRARY_MODELS = Object.keys(libraryUrls).sort();

/**
 * A library model as a ship template, `length` units long (the procedural-model scale: a small fighter is
 * about 38, a medium ship 58). Baked in four palette groups: the hull is silver, the trim takes the team
 * colour, and the dark panels and black vents stay dark. Flat-shaded, as the models were made.
 */
export async function libraryTemplate(id: string, length: number): Promise<ShipTemplate> {
  const url = libraryUrls[id];
  if (!url) throw new Error(`no library model ${id}`);
  const parts = parsePacked(await bytes(url));
  const dark = new THREE.MeshStandardMaterial({ color: 0x3b414c, metalness: 0.5, roughness: 0.55, flatShading: true });
  const black = new THREE.MeshStandardMaterial({ color: 0x0e1014, metalness: 0.3, roughness: 0.7, flatShading: true });
  const paint = perColor((color) => ({
    hull: teamPaint(color, { metalness: 0.6, roughness: 0.42, flatShading: true }),
    accent: new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(0.85), metalness: 0.45, roughness: 0.45, flatShading: true }),
  }));
  const pick = (color: number, group: string) => (group === 'accent' ? paint(color).accent : group === 'dark' ? dark : group === 'black' ? black : paint(color).hull);
  const outer = packedGroup(parts, (p) => pick(0xffffff, p.name));
  outer.scale.setScalar(length / 100); // baked 100 units long
  castShadows(outer);
  const box = new THREE.Box3().setFromObject(outer);
  return {
    build(_skin, color) { return paintClone(outer, (m) => pick(color, m.name)); },
    engines: [{ x: box.min.x + length * 0.02, y: 0, z: 0, r: length * 0.05 }],
  };
}

/** Use a library model for a ship type (e.g. a new hull before it has a model of its own). */
export async function useLibraryModel(typeId: string, id: string, length: number) {
  templates[typeId] = await libraryTemplate(id, length);
}

/** Load every imported model; each one that fails just leaves its procedural stand-in. */
let modelsLoaded!: () => void;
/** Resolves once every imported model has loaded or failed (other views, like previews, can then rebuild). */
export const shipModelsReady = new Promise<void>((r) => { modelsLoaded = r; });

export async function loadShipModels(renderer: THREE.WebGLRenderer): Promise<void> {
  const results = await Promise.allSettled([loadKestrel(renderer), loadFreighter(), loadWasp(renderer), loadBomber(renderer), loadJavelin(renderer), loadWayfarer(renderer),
    useLibraryModel('medic', 'destroyer-5', 64)]); // the campaign's medic ship: the ring amidships is its recovery bay
  for (const r of results) if (r.status === 'rejected') console.warn('ship model failed to load; using built-in model', r.reason);
  modelsLoaded();
}
