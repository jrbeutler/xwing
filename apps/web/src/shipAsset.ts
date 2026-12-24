// Loads the ship models once and hands out per-team clones.
// Until a model has loaded (or if it fails) the procedural model in visuals.ts stands in.
//
// Team colours (passed to build()):
// - The Sculta-built ships: generated hull textures, with an accent mask saying where the team paint wears to silver.
// - Library models: baked in palette groups; the trim group takes the team colour.
// Lights and glows shine in the team or exhaust colour too.
import * as THREE from 'three';
// Original models (assets/<ship>/<ship>_hull.py and the Sculta kits): packed by scripts/pack-models.mjs,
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
import anvilUrl from './assets/anvil/anvil.bin?url';
import anvilDetail from './assets/anvil/anvil_hull_detail.png?url';
import anvilAccent from './assets/anvil/anvil_hull_accent.png?url';
import anvilOrm from './assets/anvil/anvil_hull_orm.png?url';
import anvilNormal from './assets/anvil/anvil_hull_normal.png?url';
import bulwarkUrl from './assets/bulwark/bulwark.bin?url';
import bulwarkDetail from './assets/bulwark/bulwark_hull_detail.png?url';
import bulwarkAccent from './assets/bulwark/bulwark_hull_accent.png?url';
import bulwarkOrm from './assets/bulwark/bulwark_hull_orm.png?url';
import bulwarkNormal from './assets/bulwark/bulwark_hull_normal.png?url';
import wayfarerUrl from './assets/wayfarer/wayfarer.bin?url';
import wayfarerDetail from './assets/wayfarer/wayfarer_hull_detail.png?url';
import wayfarerAccent from './assets/wayfarer/wayfarer_hull_accent.png?url';
import wayfarerOrm from './assets/wayfarer/wayfarer_hull_orm.png?url';
import wayfarerNormal from './assets/wayfarer/wayfarer_hull_normal.png?url';
import medicUrl from './assets/medic/medic.bin?url';
import medicDetail from './assets/medic/medic_hull_detail.png?url';
import medicAccent from './assets/medic/medic_hull_accent.png?url';
import medicOrm from './assets/medic/medic_hull_orm.png?url';
import medicNormal from './assets/medic/medic_hull_normal.png?url';
import lancerUrl from './assets/lancer/lancer.bin?url';
import lancerDetail from './assets/lancer/lancer_hull_detail.png?url';
import lancerAccent from './assets/lancer/lancer_hull_accent.png?url';
import lancerOrm from './assets/lancer/lancer_hull_orm.png?url';
import lancerNormal from './assets/lancer/lancer_hull_normal.png?url';
import wardenUrl from './assets/warden/warden.bin?url';
import wardenDetail from './assets/warden/warden_hull_detail.png?url';
import wardenAccent from './assets/warden/warden_hull_accent.png?url';
import wardenOrm from './assets/warden/warden_hull_orm.png?url';
import wardenNormal from './assets/warden/warden_hull_normal.png?url';
import tyrantUrl from './assets/tyrant/tyrant.bin?url';
import tyrantDetail from './assets/tyrant/tyrant_hull_detail.png?url';
import tyrantAccent from './assets/tyrant/tyrant_hull_accent.png?url';
import tyrantOrm from './assets/tyrant/tyrant_hull_orm.png?url';
import tyrantNormal from './assets/tyrant/tyrant_hull_normal.png?url';
import bastionUrl from './assets/bastion/bastion.bin?url';
import bastionDetail from './assets/bastion/bastion_hull_detail.png?url';
import bastionAccent from './assets/bastion/bastion_hull_accent.png?url';
import bastionOrm from './assets/bastion/bastion_hull_orm.png?url';
import bastionNormal from './assets/bastion/bastion_hull_normal.png?url';
import marauderUrl from './assets/marauder/marauder.bin?url';
import marauderDetail from './assets/marauder/marauder_hull_detail.png?url';
import marauderAccent from './assets/marauder/marauder_hull_accent.png?url';
import marauderOrm from './assets/marauder/marauder_hull_orm.png?url';
import marauderNormal from './assets/marauder/marauder_hull_normal.png?url';
import cutterUrl from './assets/cutter/cutter.bin?url';
import cutterDetail from './assets/cutter/cutter_hull_detail.png?url';
import cutterAccent from './assets/cutter/cutter_hull_accent.png?url';
import cutterOrm from './assets/cutter/cutter_hull_orm.png?url';
import cutterNormal from './assets/cutter/cutter_hull_normal.png?url';
/** The model library (scripts/bake-palette-fbx.mjs): capital-ship models not yet tied to a ship type, by id. */
const libraryUrls = Object.fromEntries(Object.entries(import.meta.glob('./assets/library/*.bin', { eager: true, query: '?url', import: 'default' }) as Record<string, string>)
  .map(([path, url]) => [/([^/]+)\.bin$/.exec(path)![1], url]));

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

/** Bytes of an asset URL; inlined data: URLs are decoded directly (artifact sandboxes may block fetching them). */
export async function bytes(url: string): Promise<ArrayBuffer> {
  if (url.startsWith('data:')) {
    const bin = atob(url.slice(url.indexOf(',') + 1));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out.buffer;
  }
  return (await fetch(url)).arrayBuffer();
}

export const castShadows = (o: THREE.Object3D) => o.traverse((m) => {
  const mesh = m as THREE.Mesh;
  if (mesh.isMesh && !(mesh.material as THREE.Material).transparent) mesh.castShadow = true; // see-through parts (the medic's bay field) cast none
});

/** Hull silver (sRGB hex; three converts it to linear). */
const SILVER = 0xc6ccd5;

/**
 * Silver paint with team-coloured highlights. Where the accent is 1 the hull takes the team colour,
 * where it is 0 it stays silver; any detail map still shades both. The accent comes from a mask texture
 * (same UVs as the detail map) or from a per-vertex `accent` attribute.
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

export interface PackedPart { name: string; material: string; geometry: THREE.BufferGeometry; posScale: number }

/**
 * Read a model written by scripts/pack-models.mjs (format v2): per group int16 positions (× posScale),
 * optional int8 normals, optional uint16 UVs (expanded here to floats), uint16/uint32 indices.
 */
export function parsePacked(buf: ArrayBuffer): PackedPart[] {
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

type Engine = { x: number; y: number; z: number; r: number };

/**
 * An original ship (assets/<ship>/<ship>_hull.py). Its plates are team colour, silver or gunmetal (the accent mask says
 * which take the team colour), with generated panel seams, grime and engine scorch; guns, engines and fittings are bare metal in fixed colours, picked by material name.
 */
async function loadScultaShip(renderer: THREE.WebGLRenderer | null, id: string,
  urls: { model: string; detail: string; accent: string; orm: string; normal: string },
  engines: (outer: THREE.Group, box: THREE.Box3) => Engine[], opts: { turret?: boolean } = {}) {
  const tl = new THREE.TextureLoader();
  const tex = (url: string, srgb = false) => tl.loadAsync(url).then((t) => {
    t.flipY = false; // glTF UV convention
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = renderer?.capabilities.getMaxAnisotropy() ?? 16; // three clamps it to what the device has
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
    const name = material.replace(/^turret_/, ''); // turret parts reuse the ship's own materials
    if (name === 'hull') return material === 'hull' ? hull(color) : scultaTeam(color).paint; // the turret's housing has no UVs
    if (name === 'glow') return scultaGlow[skin];
    if (name === 'intake_glow') return scultaIntakeGlow[skin];
    if (name === 'team') return scultaTeam(color).stripe;
    if (name === 'hull_trim') return scultaTeam(color).trim;
    return scultaFixed[name] ?? scultaFixed.gunmetal;
  };
  const outer = packedGroup(parts, (p) => pick('blue', 0xffffff, p.material));
  outer.children.forEach((m, i) => { m.userData.material = parts[i].material; });
  if (opts.turret) groupTurret(outer);
  castShadows(outer);
  templates[id] = {
    build(skin, color) { return paintClone(outer, (m) => pick(skin, color, m.userData.material)); },
    engines: engines(outer, new THREE.Box3().setFromObject(outer)),
  };
}

const metal = (color: number, roughness: number, metalness = 0.9) => new THREE.MeshStandardMaterial({ color, metalness, roughness });
/** Fixed (unpainted) materials of the Sculta ships, by material name in their scripts. */
export const scultaFixed: Record<string, THREE.Material> = {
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
  bomb: metal(0x26272b, 0.45, 0.6),
  droid: new THREE.MeshStandardMaterial({ color: 0xebebe6, metalness: 0.2, roughness: 0.4 }),
  // lights: unlit, so they read at any distance
  lens: new THREE.MeshBasicMaterial({ color: new THREE.Color(0x3380ff).multiplyScalar(1.6) }),
  nav_red: new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff1a1a).multiplyScalar(1.8) }),
  nav_green: new THREE.MeshBasicMaterial({ color: new THREE.Color(0x1aff4d).multiplyScalar(1.6) }),
  light_white: new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfff8e6).multiplyScalar(1.6) }),
  beacon: new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff9a1a).multiplyScalar(1.8) }),
  bridge_glow: new THREE.MeshBasicMaterial({ color: new THREE.Color(0x99d9ff).multiplyScalar(1.4) }),
  conduit: new THREE.MeshBasicMaterial({ color: new THREE.Color(0x40b3ff).multiplyScalar(1.4) }), // power lines along the Anvil's prongs
  // the medic ship
  medic_red: new THREE.MeshStandardMaterial({ color: 0xd11414, metalness: 0.1, roughness: 0.4 }), // red crosses and lettering
  hazard: new THREE.MeshStandardMaterial({ color: 0xf2bf1a, metalness: 0.3, roughness: 0.5 }), // the rescue bay's deck markings and crane
  field: new THREE.MeshBasicMaterial({ color: 0x59b3ff, transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide }), // force field across the bay openings
};
/** Team-coloured parts that carry no hull textures: a darker trim plate, a bright stripe, and plain paint (the turret housing). */
export const scultaTeam = perColor((color) => ({
  trim: new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(0.55), metalness: 0.5, roughness: 0.45 }),
  stripe: new THREE.MeshStandardMaterial({ color, metalness: 0.3, roughness: 0.4, emissive: color, emissiveIntensity: 0.25 }),
  paint: new THREE.MeshStandardMaterial({ color, metalness: 0.45, roughness: 0.4 }),
}));
/** The glow disc inside a nozzle burns in the side's exhaust colour, like the engine glow sprite. */
const scultaGlow = { blue: new THREE.MeshBasicMaterial({ color: EXHAUST.blue.core }), red: new THREE.MeshBasicMaterial({ color: EXHAUST.red.core }) };
/** The rims inside the Kestrel's intakes glow softly in the same exhaust colour. */
const scultaIntakeGlow = { blue: new THREE.MeshBasicMaterial({ color: EXHAUST.blue.glow }), red: new THREE.MeshBasicMaterial({ color: EXHAUST.red.glow }) };

/**
 * Gather a Sculta ship's turret parts (every turret_* material) under one group pivoting on the turret dome's
 * centre, tagged so the scene swivels it with the turret arc (see findGun in scene.ts).
 */
function groupTurret(outer: THREE.Group) {
  const parts = outer.children.filter((m) => String(m.userData.material).startsWith('turret_'));
  const ring = parts.find((m) => m.userData.material === 'turret_hull') ?? parts[0]; // the dome sits on the turret's axis
  if (!ring) return;
  outer.updateMatrixWorld(true);
  const c = new THREE.Box3().setFromObject(ring).getCenter(new THREE.Vector3());
  const pivot = new THREE.Group();
  pivot.position.set(c.x, 0, c.z);
  pivot.userData.turretGun = true;
  for (const m of parts) { m.position.sub(pivot.position); pivot.add(m); }
  outer.add(pivot);
}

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

// The squadron ships are made like the capital ships: hulls sculpted in Blender (<ship>_hull.py), guns, engines and fittings
// from Sculta (kestrel/fighter_kit.sculta, and the Lancer's or the Cutter's kit). All are modelled at one scale (about 3.2
// game units to a model unit), so plates and guns match from ship to ship. Coalition look: Javelin, Kestrel, Anvil,
// Wayfarer, Medevac. Syndicate look: Wasp, Bulwark.
/** The Javelin: a needle-nosed interceptor swept back round one big engine. */
const loadJavelin = (renderer: THREE.WebGLRenderer) => loadScultaShip(renderer, 'javelin',
  { model: javelinUrl, detail: javelinDetail, accent: javelinAccent, orm: javelinOrm, normal: javelinNormal },
  enginesAcross([]));

/** The Kestrel: the line fighter, an engine nacelle out on each wing, cannon at the wingtips. */
const loadKestrel = (renderer: THREE.WebGLRenderer) => loadScultaShip(renderer, 'kestrel',
  { model: kestrelUrl, detail: kestrelDetail, accent: kestrelAccent, orm: kestrelOrm, normal: kestrelNormal }, glowEngines);

/** The Wasp: a stingray of an interceptor in lapped gunmetal scales, tusked, the pilot far back between two burners. */
const loadWasp = (renderer: THREE.WebGLRenderer) => loadScultaShip(renderer, 'wasp',
  { model: waspUrl, detail: waspDetail, accent: waspAccent, orm: waspOrm, normal: waspNormal }, glowEngines);

/** The Anvil: a "tuning fork" bomber, bombs slung between its prongs, twin engines and a belly turret that swivels. */
const loadAnvil = (renderer: THREE.WebGLRenderer) => loadScultaShip(renderer, 'anvil',
  { model: anvilUrl, detail: anvilDetail, accent: anvilAccent, orm: anvilOrm, normal: anvilNormal }, glowEngines, { turret: true });

/**
 * The Bulwark: a gunship like a rhinoceros, a humped, scaled body behind a silver ram, two gun sponsons on stub wings, one
 * engine per sponson.
 * Baked 78 units long (ships are drawn at MODEL_SCALE = 1.3×, so ≈ 101 mm): bigger than its 60 mm base, as
 * the heavy, hard-to-kill ship should look next to the fighters; the base still defines the rules footprint.
 */
const loadBulwark = (renderer: THREE.WebGLRenderer) => loadScultaShip(renderer, 'bulwark',
  { model: bulwarkUrl, detail: bulwarkDetail, accent: bulwarkAccent, orm: bulwarkOrm, normal: bulwarkNormal }, glowEngines);

/**
 * The Wayfarer: a light freighter, containers racked in its open waist, a bridge tower, the main turret on the foredeck
 * (it swivels with the turret arc), two engine sponsons and a booster on the stern (three exhausts, so the glow discs are
 * split three ways rather than by side).
 * Baked 66 units long (≈ 86 mm at MODEL_SCALE): a medium ship, a little shorter than the Bulwark.
 */
const loadWayfarer = (renderer: THREE.WebGLRenderer) => loadScultaShip(renderer, 'wayfarer',
  { model: wayfarerUrl, detail: wayfarerDetail, accent: wayfarerAccent, orm: wayfarerOrm, normal: wayfarerNormal },
  (outer, box) => {
    const discs = [new THREE.Box3(), new THREE.Box3(), new THREE.Box3()]; // port nacelle (glTF -Z), main engine, starboard nacelle
    const third = (box.max.z - box.min.z) / 6, v = new THREE.Vector3();
    outer.updateMatrixWorld(true);
    for (const m of outer.children) {
      if (m.userData.material !== 'glow' || !(m instanceof THREE.Mesh)) continue;
      const pos = m.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
        discs[v.z < -third ? 0 : v.z > third ? 2 : 1].expandByPoint(v);
      }
    }
    const size = box.getSize(new THREE.Vector3());
    return discs.filter((d) => !d.isEmpty()).map((d) => {
      const c = d.getCenter(new THREE.Vector3());
      return { x: box.min.x + size.x * 0.02, y: c.y, z: c.z, r: (d.max.y - d.min.y) * 0.5 };
    });
  }, { turret: true });

/**
 * The Medevac Tender: the campaign's medic ship. A command section forward on a braced neck, the white hospital section with
 * a ward pod on each flank, a rescue bay open from side to side (energy fields across it, a crane holding a recovered escape
 * pod) and four canted engines, so four exhausts: the glow discs are split by side and by height.
 * Baked 72 units long (≈ 94 mm at MODEL_SCALE): between the Wayfarer and the Bulwark.
 */
const loadMedic = (renderer: THREE.WebGLRenderer) => loadScultaShip(renderer, 'medic',
  { model: medicUrl, detail: medicDetail, accent: medicAccent, orm: medicOrm, normal: medicNormal },
  (outer, box) => {
    const discs = [new THREE.Box3(), new THREE.Box3(), new THREE.Box3(), new THREE.Box3()]; // [low, high] × [-Z, +Z]
    const midY = (box.min.y + box.max.y) / 2, v = new THREE.Vector3();
    const all = new THREE.Box3();
    outer.updateMatrixWorld(true);
    const glow = outer.children.filter((m): m is THREE.Mesh => m.userData.material === 'glow' && m instanceof THREE.Mesh);
    for (const m of glow) all.expandByObject(m);
    const cy = all.isEmpty() ? midY : (all.min.y + all.max.y) / 2;
    for (const m of glow) {
      const pos = m.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
        discs[(v.y > cy ? 2 : 0) + (v.z > 0 ? 1 : 0)].expandByPoint(v);
      }
    }
    return discs.filter((d) => !d.isEmpty()).map((d) => {
      const c = d.getCenter(new THREE.Vector3());
      return { x: box.min.x + (box.max.x - box.min.x) * 0.02, y: c.y, z: c.z, r: (d.max.y - d.min.y) * 0.5 };
    });
  });

/**
 * Exhausts at a ship's nozzle glow discs, however many abreast: the discs are split where they cross `cuts` (fractions of
 * the beam from the centre line, port (glTF -Z) to starboard), and into an upper and a lower row if `stacked`.
 */
const enginesAcross = (cuts: number[], stacked = false) => (outer: THREE.Group, box: THREE.Box3): Engine[] => {
  const discs = Array.from({ length: (cuts.length + 1) * 2 }, () => new THREE.Box3());
  const beam = box.max.z - box.min.z, v = new THREE.Vector3(), all = new THREE.Box3();
  outer.updateMatrixWorld(true);
  for (const m of outer.children) if (m.userData.material === 'glow') all.expandByObject(m);
  const midY = (all.min.y + all.max.y) / 2;
  for (const m of outer.children) {
    if (m.userData.material !== 'glow' || !(m instanceof THREE.Mesh)) continue;
    const pos = m.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      discs[cuts.filter((c) => v.z > c * beam).length * 2 + (stacked && v.y > midY ? 1 : 0)].expandByPoint(v);
    }
  }
  return discs.filter((d) => !d.isEmpty()).map((d) => {
    const c = d.getCenter(new THREE.Vector3()), r = (d.max.y - d.min.y) * 0.5;
    return { x: d.min.x - r * 1.15, y: c.y, z: c.z, r }; // at the lip of its own nozzle: they needn't end in a line
  });
};

/**
 * The Lancer Corvette (fleet battles): hull sculpted in Blender (lancer_hull.py), guns, engines and sensors from Sculta
 * (lancer_kit.sculta). Baked 142 units long, its footprint in the rules. Four exhausts: one on each sponson's nacelle
 * and a pair on the stern.
 */
const loadLancer = () => loadScultaShip(null, 'fleet-lancer',
  { model: lancerUrl, detail: lancerDetail, accent: lancerAccent, orm: lancerOrm, normal: lancerNormal }, enginesAcross([-0.23, 0, 0.23]));

/**
 * The Cutter Raider (fleet battles): a stag beetle of a ship, two hooked claws round a maw of cannon. Made like the Lancer
 * (cutter_hull.py, cutter_kit.sculta); baked 137 units long. One big engine between two small ones.
 */
const loadCutter = () => loadScultaShip(null, 'fleet-cutter',
  { model: cutterUrl, detail: cutterDetail, accent: cutterAccent, orm: cutterOrm, normal: cutterNormal }, enginesAcross([-0.15, 0.15]));

/**
 * The Warden Frigate (fleet battles): a gatehouse, two axe-bowed hulls with an open flight deck between them and the
 * bridge arched over it. Made like the Lancer (warden_hull.py, warden_kit.sculta, and the Lancer's kit); baked 208 units
 * long. Two engines, one above the other, at the stern of each hull.
 */
const loadWarden = () => loadScultaShip(null, 'fleet-warden',
  { model: wardenUrl, detail: wardenDetail, accent: wardenAccent, orm: wardenOrm, normal: wardenNormal }, enginesAcross([0], true));

/**
 * The Marauder Gunship (fleet battles): a war hammer, a slab of a head with three great cannon in its face, a banded spine
 * turning a six-shot missile revolver, and a flared stern. Made like the Cutter (marauder_hull.py, marauder_kit.sculta, and
 * the Cutter's kit); baked 200 units long. One engine above and between two smaller ones.
 */
const loadMarauder = () => loadScultaShip(null, 'fleet-marauder',
  { model: marauderUrl, detail: marauderDetail, accent: marauderAccent, orm: marauderOrm, normal: marauderNormal }, enginesAcross([-0.095, 0.095]));

/**
 * The Bastion Cruiser (fleet battles): the Coalition's flagship, a star fort. A spearhead bow with the siege guns, a slim
 * keep through a great launch ring (the fighter bay: open wells spanned by energy fields), a citadel and spires. Made like
 * the Lancer (bastion_hull.py, bastion_kit.sculta, and the Lancer's and Warden's kits); baked 318 units long.
 */
const loadBastion = () => loadScultaShip(null, 'fleet-bastion',
  { model: bastionUrl, detail: bastionDetail, accent: bastionAccent, orm: bastionOrm, normal: bastionNormal }, enginesAcross([-0.065, 0.065]));

/**
 * The Tyrant Dreadnought (fleet battles): the Syndicate's flagship, an armoured leviathan. A horned head with three tiers
 * of cannon in its jaws, a broad body under two lapped shells (the slot below them is the fighter bay, open from side to
 * side) and a heavy stern.
 * Made like the Cutter (tyrant_hull.py, tyrant_kit.sculta, and the Cutter's and Marauder's kits); baked 357 units long.
 */
const loadTyrant = () => loadScultaShip(null, 'fleet-tyrant',
  { model: tyrantUrl, detail: tyrantDetail, accent: tyrantAccent, orm: tyrantOrm, normal: tyrantNormal }, enginesAcross([-0.27, -0.09, 0.09, 0.27]));

/** Fleet hulls with a model of their own, by fleet ship id; the rest use the library. */
const fleetModels: Record<string, () => Promise<void>> = { lancer: loadLancer, cutter: loadCutter, warden: loadWarden, marauder: loadMarauder, bastion: loadBastion, tyrant: loadTyrant };
/** Register a fleet hull's model as `fleet-<id>`: its own, or (without one, or if it fails to load) the library's. */
export async function loadFleetModel(id: string, libraryId: string, length: number) {
  try { if (fleetModels[id]) return await fleetModels[id](); } catch (e) { console.warn(`the ${id}'s model failed to load; using the library's`, e); }
  await useLibraryModel(`fleet-${id}`, libraryId, length);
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
  const results = await Promise.allSettled([loadKestrel(renderer), loadBulwark(renderer), loadWasp(renderer), loadAnvil(renderer), loadJavelin(renderer), loadWayfarer(renderer),
    loadMedic(renderer)]); // the campaign's medic ship
  for (const r of results) if (r.status === 'rejected') console.warn('ship model failed to load; using built-in model', r.reason);
  modelsLoaded();
}
