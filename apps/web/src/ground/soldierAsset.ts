// The soldiers' models: a man's and a woman's body with armour on one skeleton, a kit for each class, and the guns.
// Built by tools/characters/soldier (Blender) with no textures: each vertex has its shading, and the colours are put on here,
// so one file serves both sides. A dressed soldier is six draws, a gun up to four. Where the place is drawn in detail, they wear
// another set of finishes (soldierFine.ts).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ClassId, Weapon } from '@xw/ground';
import manUrl from '../assets/soldier/soldier_m.glb?url';
import womanUrl from '../assets/soldier/soldier_f.glb?url';
import gunsUrl from '../assets/soldier/guns.glb?url';
import { loadAttachments } from '../attachments';
import { bytes } from '../shipAsset';

export type GunKind = Weapon['kind'];
/** Where a gun's muzzle and fore grip are, from the pistol grip (x left, y up, z ahead). */
export interface GunInfo { muzzle: THREE.Vector3; fore: THREE.Vector3 }
export type Prop = 'mag' | 'shell' | 'drum' | 'injector' | 'charge';
/** `over`: only for the arms, on top of any stance, with the back and head moved from where they are. `marks`: when things happen in
 *  it, in seconds. `off`: from when to when the left hand is away from the gun. */
export interface ClipInfo { duration: number; loop: boolean; rate: number; speed?: number; over?: boolean; marks?: Record<string, number>; off?: [number, number] }
export interface Grip { at: THREE.Vector3; turn: THREE.Quaternion }

/** Class colours, on shoulders, crests and knees. */
export const CLASS_COLOR: Partial<Record<ClassId, number>> = { assault: 0xe0483e, heavy: 0xf0b93a, sharpshooter: 0x9a6bf0, medic: 0xf2f5fa, comms: 0x2fbf7f, raider: 0xb3262c, captain: 0xffc64a };
type Paint = Record<string, number>;
const SIDES: Record<string, Paint> = {
  p1: { suit: 0x4c6480, glove: 0x20242b, armour: 0x9db8d2, accent: 0x3d9be0, trim: 0xd5e2ee, dark: 0x2a2f38, gun: 0x4a5058, steel: 0x9aa2ac, visor: 0x123a58, cross: 0xd01f1f, lamp: 0x57c7ff, web: 0x2a2f38 },
  p2: { suit: 0x332c2a, glove: 0x231f1e, armour: 0x655b58, accent: 0xe07a28, trim: 0xc9662a, dark: 0x302c2a, gun: 0x423e3c, steel: 0x8c8580, visor: 0x2a1408, cross: 0xd01f1f, lamp: 0xff8a30, web: 0x302c2a },
};
/** Which of the five finishes each of Blender's materials gets. */
const FINISH: Record<string, string> = { suit: 'cloth', armour: 'paint', accent: 'paint', sash: 'paint', trim: 'paint', cross: 'paint', glove: 'dark', dark: 'dark', web: 'dark', gun: 'dark', steel: 'shiny', visor: 'shiny', lamp: 'lamp' };

/** A set of finishes: its materials, which of them each of Blender's gets, and the sides' colours in it. A finish may have one of its own for
 *  each body, as cloth_m and cloth_f. */
export interface Wardrobe { name: string; finish: Record<string, THREE.Material>; of: Record<string, string>; sides: Record<string, Paint>; release(): void }
let wardrobe: Wardrobe | null = null;
/** What soldiers made from now on wear: these finishes, or the plain ones. The last set is let go of. */
export function dressSoldiers(w: Wardrobe | null) {
  for (const [key, ps] of dressed) if (wardrobe && key.startsWith(wardrobe.name)) { for (const p of ps.parts) p.geo.dispose(); ps.all.dispose(); dressed.delete(key); }
  wardrobe?.release(); wardrobe = w;
}

/** Make or change soldiers in a set of finishes of their own, whatever the others wear. Its name must not begin like another's. */
export function wearing<X>(w: Wardrobe, make: () => X): X { const was = wardrobe; wardrobe = w; try { return make(); } finally { wardrobe = was; } }

/** Fine detail for close views, drawn here: woven cloth, and the scuffs of used paint. */
function canvas(n: number, draw: (x: number, y: number) => [number, number, number]) {
  const c = document.createElement('canvas'), g = (c.width = c.height = n, c.getContext('2d')!), d = g.createImageData(n, n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) d.data.set([...draw(x, y), 255], (y * n + x) * 4);
  g.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}
function finishes(): Record<string, THREE.Material> {
  const n = 256, TAU = Math.PI * 2, seed = new Float32Array(64 * 64).map((_, i) => { const s = Math.sin(i * 127.1) * 43758.5453; return s - Math.floor(s); });
  /** Smooth noise that repeats after `k` cells. */
  const noise = (x: number, y: number, k: number) => { const u = x / n * k, v = y / n * k, i = Math.floor(u), j = Math.floor(v), s = (q: number) => q * q * (3 - 2 * q), at = (a: number, b: number) => seed[((b % k) * 64 + (a % k)) % 4096], fx = s(u - i), fy = s(v - j); return (at(i, j) * (1 - fx) + at(i + 1, j) * fx) * (1 - fy) + (at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx) * fy; };
  const high = (x: number, y: number) => 0.5 * Math.sin((x + y) / n * TAU * 32) * Math.sin((x - y) / n * TAU * 32) + 3.5 * noise(x, y, 6) + 1.4 * noise(x, y, 14);
  const weave = canvas(n, (x, y) => { const dx = (high(x + 1, y) - high((x + n - 1) % n, y)) * 0.5, dy = (high(x, y + 1) - high(x, (y + n - 1) % n)) * 0.5, l = Math.hypot(dx, dy, 1); return [127 - dx / l * 127, 127 + dy / l * 127, 127 + 128 / l]; });
  const scuff = canvas(n, (x, y) => { const g = 0.62 * noise(x, y, 8) + 0.38 * noise(x, y, 32), r = 150 + 105 * g; return [255, r, 255]; });
  const m = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ vertexColors: true, ...o });
  return {
    cloth: m({ roughness: 0.92, metalness: 0, normalMap: weave, normalScale: new THREE.Vector2(0.8, 0.8) }),
    paint: m({ roughness: 0.62, metalness: 0.18, roughnessMap: scuff }),
    dark: m({ roughness: 0.68, metalness: 0.25, roughnessMap: scuff }),
    shiny: m({ roughness: 0.3, metalness: 0.75, envMapIntensity: 2.2 }),
    lamp: new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(2.2, 2.2, 2.2) }),
  };
}

type Pieces = Map<string, { mat: string; geo: THREE.BufferGeometry }[]>;
interface Loaded {
  man: Pieces; woman: Pieces; guns: Pieces; finish: Record<string, THREE.Material>;
  rig: THREE.Object3D; bones: string[]; inverses: THREE.Matrix4[];
  clips: Map<string, THREE.AnimationClip>; info: Record<string, ClipInfo>; gun: Record<GunKind, GunInfo>;
  /** The left hand's place on the rifle, and round a pistol, in the gun's space. */
  grip: Grip; wrap: Grip;
  /** The right hand's, round a rifle's pistol grip. */
  hold: Grip;
}
let loaded: Loaded | null = null, loading: Promise<Loaded> | null = null;
export const soldiers = () => loaded;

/** Every mesh of a file as plain floats in the standing pose, in metres, by set ("kit_medic") and material. */
function pieces(root: THREE.Object3D): Pieces {
  const out: Pieces = new Map(), v = new THREE.Vector3(), c = new THREE.Color();
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isMesh) return;
    // The name is on the mesh or, when the packer moved it into a child, on what holds it.
    let named: THREE.Object3D | null = m;
    while (named && !named.name.includes('__')) named = named.parent;
    if (!named) return;
    const [set, tail] = named.name.split('__'), mat = tail.replace(/[^a-z].*$/, ''), g = m.geometry, p = g.attributes.position, n = g.attributes.normal, k = g.attributes.color, N = p.count;
    if (m.isSkinnedMesh) m.skeleton.update();
    const pos = new Float32Array(N * 3), nor = new Float32Array(N * 3), col = new Float32Array(N * 3), uv = new Float32Array(N * 2), own = new Float32Array(N * 2), laid = g.attributes.uv, si = new Uint16Array(N * 4), sw = new Float32Array(N * 4), nm = new THREE.Matrix3().getNormalMatrix(m.matrixWorld);
    for (let i = 0; i < N; i++) {
      v.fromBufferAttribute(p, i);
      if (m.isSkinnedMesh) m.applyBoneTransform(i, v);
      v.applyMatrix4(m.matrixWorld);
      v.toArray(pos, i * 3);
      const [x, y, z] = v;
      v.fromBufferAttribute(n, i); if (!m.isSkinnedMesh) v.applyMatrix3(nm);
      v.normalize().toArray(nor, i * 3);
      // Detail lies on from the nearest of three sides, 30 cm to a repeat.
      const [a, b, d] = [Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)];
      uv.set(a > b && a > d ? [z / 0.3, y / 0.3] : b > d ? [x / 0.3, z / 0.3] : [x / 0.3, y / 0.3], i * 2);
      if (laid) { own[i * 2] = laid.getX(i); own[i * 2 + 1] = laid.getY(i); }
      if (k) c.fromBufferAttribute(k, i); else c.setRGB(1, 1, 1);
      c.toArray(col, i * 3);
      if (m.isSkinnedMesh) for (let j = 0; j < 4; j++) { si[i * 4 + j] = g.attributes.skinIndex.getComponent(i, j); sw[i * 4 + j] = g.attributes.skinWeight.getComponent(i, j); }
    }
    const q = new THREE.BufferGeometry();
    q.setAttribute('position', new THREE.BufferAttribute(pos, 3)); q.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); q.setAttribute('color', new THREE.BufferAttribute(col, 3)); q.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); q.setAttribute('uv1', new THREE.BufferAttribute(own, 2));
    if (m.isSkinnedMesh) { q.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); q.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4)); q.userData.bones = m.skeleton.bones.map((x) => x.name); }
    q.setIndex(new THREE.BufferAttribute(new Uint32Array(g.index!.array), 1));
    if (!out.has(set)) out.set(set, []);
    out.get(set)!.push({ mat, geo: q });
  });
  return out;
}

/** Load the soldiers' models (once; later calls share the promise). */
export function loadSoldiers(): Promise<unknown> {
  if (loading) return loading;
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const get = async (url: string) => loader.parseAsync(await bytes(url), '');
  loading = Promise.all([get(manUrl), get(womanUrl), get(gunsUrl), loadAttachments('kit').catch(() => {})]).then(([m, f, g]) => {
    const extra = m.scene.userData.soldier as { clips: Record<string, ClipInfo> }, gx = g.scene.userData.soldier as { guns: Record<GunKind, { muzzle: number; up: number; fore: [number, number] }> };
    const man = pieces(m.scene), woman = pieces(f.scene);
    let skel: THREE.Skeleton | null = null;
    m.scene.traverse((o) => { const s = o as THREE.SkinnedMesh; if (s.isSkinnedMesh) skel ??= s.skeleton; });
    const bones = (skel as THREE.Skeleton | null)!.bones.map((b) => b.name);
    // Both files must number the bones alike.
    for (const set of [man, woman]) for (const ps of set.values()) for (const { geo } of ps) {
      const own = geo.userData.bones as string[];
      if (own.join() !== bones.join()) { const si = geo.attributes.skinIndex, to = own.map((b) => bones.indexOf(b)); for (let i = 0; i < si.count * 4; i++) si.array[i] = to[si.array[i]]; }
    }
    const top = m.scene.getObjectByName(bones[0])!;
    let rig: THREE.Object3D = top;
    while (rig.parent && rig.parent !== m.scene) rig = rig.parent;
    const meshes: THREE.Object3D[] = []; rig.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o); }); for (const o of meshes) o.removeFromParent();
    rig.updateWorldMatrix(true, true);
    const at = new Map<string, THREE.Object3D>(); rig.traverse((o) => at.set(o.name, o));
    // The rest pose without the packer's scaling.
    const inverses = bones.map((b) => at.get(b)!.matrixWorld.clone().invert());
    const gun = Object.fromEntries(Object.entries(gx.guns).map(([k, v]) => [k, { muzzle: new THREE.Vector3(0, v.up, v.muzzle), fore: new THREE.Vector3(0, v.fore[1], v.fore[0]) }])) as Record<GunKind, GunInfo>;
    const clips = new Map(m.animations.map((a) => [a.name, a]));
    // Where the left hand is on a rifle and on a pistol: read off the aiming poses.
    const held = (name: string, hand = 'hand_l'): Grip => {
      const mix = new THREE.AnimationMixer(rig); mix.clipAction(clips.get(name)!).play(); mix.update(0); rig.updateMatrixWorld(true);
      const rel = gunFrame(at.get('gun')!, inverses[bones.indexOf('gun')]).invert().multiply(at.get(hand)!.matrixWorld), g = { at: new THREE.Vector3(), turn: new THREE.Quaternion() };
      rel.decompose(g.at, g.turn, new THREE.Vector3());
      mix.stopAllAction(); mix.uncacheRoot(rig);
      return g;
    };
    const grip = held('aim'), wrap = held('pistol'), hold = held('aim', 'hand_r');
    // A knock moves the back and head only, and a shot's kick the arms, on top of whatever else they are doing.
    const over = (name: string, keep: RegExp) => { const a = clips.get(name)!.clone(); a.tracks = a.tracks.filter((t) => keep.test(t.name)); clips.set(name, THREE.AnimationUtils.makeClipAdditive(a)); };
    for (const n of ['hit', 'relief']) over(n, /^(spine|neck|head|clavicle)/);
    for (const n of ['recoil', 'recoil_hip', 'recoil_pistol']) over(n, /^(spine|clavicle|upperarm|lowerarm|hand|gun|pad|elbow)/);
    loaded = { man, woman, guns: pieces(g.scene), finish: finishes(), rig, bones, inverses, clips, info: extra.clips, gun, grip, wrap, hold };
    return loaded;
  });
  return loading;
}
/** The gun's own axes (z ahead, y up) in the world, from its bone. */
export function gunFrame(bone: THREE.Object3D, inverse: THREE.Matrix4) { return bone.matrixWorld.clone().multiply(holder(inverse)); }
/** From the gun's bone to the gun: undo how the bone lies in the standing pose. */
export const holder = (inverse: THREE.Matrix4) => new THREE.Matrix4().extractRotation(inverse);

/** One thing to draw: some of the triangles of a soldier or gun, and what they are made of. */
export interface Piece { finish: string; geo: THREE.BufferGeometry; mat: THREE.Material }
/** `all`: every triangle but the lamps', for drawing them in one go. It shares its points with the parts. */
export interface Dressed { parts: Piece[]; all: THREE.BufferGeometry }
const dressed = new Map<string, Dressed>();
/** Pieces painted, and sorted by finish. */
function paint(l: Loaded, key: string, from: { mat: string; geo: THREE.BufferGeometry }[], colours: Paint, body = ''): Dressed {
  key = `${wardrobe?.name ?? 'plain'} ${key}`;
  const had = dressed.get(key);
  if (had) return had;
  const mats = wardrobe?.finish ?? l.finish, of = wardrobe?.of ?? FINISH, by = new Map<string, THREE.BufferGeometry[]>(), c = new THREE.Color();
  for (const { mat, geo } of from) {
    const g = geo.clone(), k = g.attributes.color, f = of[mat] ?? 'dark', finish = `${f}_${body}` in mats ? `${f}_${body}` : f;
    c.setHex(colours[mat] ?? 0x808080);
    // Each point has its shading, how worn it is, and how open to the light.
    const clear = f === 'lamp' || f === 'glass';
    if (wardrobe) { const w = new Float32Array(k.count * 2); for (let i = 0; i < k.count; i++) { w[i * 2] = k.getY(i); w[i * 2 + 1] = clear ? 1 : k.getZ(i); } g.setAttribute('worn', new THREE.BufferAttribute(w, 2)); g.deleteAttribute('uv'); } else g.deleteAttribute('uv1');
    for (let i = 0; i < k.count; i++) { const s = clear ? 1 : wardrobe ? 0.3 + 0.7 * k.getZ(i) : k.getX(i); k.setXYZ(i, c.r * s, c.g * s, c.b * s); }
    g.userData = {};
    by.set(finish, [...(by.get(finish) ?? []), g]);
  }
  const sorted = [...by].sort(([a], [b]) => Number(a === 'lamp') - Number(b === 'lamp')), joined = mergeGeometries(sorted.flatMap(([, gs]) => gs))!, index = joined.index!.array as Uint32Array;
  const some = (a: number, b: number) => { const g = new THREE.BufferGeometry(); for (const [n, v] of Object.entries(joined.attributes)) g.setAttribute(n, v); g.setIndex(new THREE.BufferAttribute(index.slice(a, b), 1)); return g; };
  let at = 0, lit = index.length;
  const parts = sorted.map(([finish, gs]) => { const a = at; at += gs.reduce((n, g) => n + g.index!.count, 0); if (finish === 'lamp') lit = a; return { finish, mat: mats[finish], geo: some(a, at) }; });
  const out = { parts, all: some(0, lit) };
  dressed.set(key, out);
  return out;
}
const colours = (type: ClassId, side: string): Paint => { const all = wardrobe?.sides ?? SIDES, s = all[side] ?? all.p1; const accent = CLASS_COLOR[type] ?? s.accent; return { ...s, accent, sash: wardrobe ? new THREE.Color(accent).lerp(new THREE.Color(0x5f574b), 0.42).getHex() : accent }; };
const KITS: ClassId[] = ['assault', 'heavy', 'sharpshooter', 'medic', 'comms', 'trooper', 'raider', 'gunner', 'captain'];
export function outfit(l: Loaded, type: ClassId, side: string, female: boolean) {
  const s = side === 'p2' ? 'p2' : 'p1', own = female ? l.woman : l.man, kit = KITS.includes(type) ? type : s === 'p2' ? 'trooper' : 'assault';
  return paint(l, `${type} ${s} ${female}`, [...own.get('body')!, ...own.get('limbs')!, ...own.get(`chest_${s}`)!, ...l.man.get(`helm_${s}`)!, ...l.man.get(`kit_${kit}`)!], colours(type, side), female ? 'f' : 'm');
}
export const gunParts = (l: Loaded, kind: GunKind | Prop, type: ClassId, side: string) => paint(l, `gun ${kind} ${side} ${CLASS_COLOR[type] ?? ''}`, l.guns.get(`gun_${kind}`)!, colours(type, side)).parts;
/** Let go of what the graphics card holds. The models themselves are kept, and go back up if they are drawn again. */
export function releaseSoldiers() {
  for (const ps of dressed.values()) { for (const p of ps.parts) p.geo.dispose(); ps.all.dispose(); }
  for (const m of Object.values(loaded?.finish ?? {})) { const k = m as THREE.MeshStandardMaterial; k.normalMap?.dispose(); k.roughnessMap?.dispose(); k.dispose(); }
}
