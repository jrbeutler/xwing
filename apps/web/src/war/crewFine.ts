// The crew in detail (models and pictures: tools/characters/fullbody/fine.py): skin that light sinks into, strands of hair, clothes of woven stuff with real folds,
// and faces that blink and talk. Loaded only when wanted (people.ts).
import * as THREE from 'three';
import { PORTRAITS_BY_SEX } from '@xw/engine';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { CrewMember, type CrewClip, type CrewId, type CrewMeta, type CrewTemplate } from '../crewAsset';
import { bytes } from '../shipAsset';
import { wearing, type Wardrobe } from '../ground/soldierAsset';
import { headOf, loadHeads, restHeads, type Head } from './pilotHeads';
import { loadFine, makeFine, tailor, weave, type Stuff } from '../ground/soldierFine';

export type FineId = CrewId | 'admiral';
const FILES = import.meta.glob<string>('../assets/crew/fine/*.*', { eager: true, query: '?url', import: 'default' });
const IDS: FineId[] = ['pilot_m', 'pilot_f', 'admiral', 'medic', 'deck_a', 'deck_b', 'patient'];

/** What each of Blender's materials is made of here, and its colour. The suit and what is sewn from the same cloth take the tint. */
const MADE: Record<string, [string, number]> = {
  suit: ['suit', 0xffffff], sewn: ['sewn', 0xffffff], vest: ['cloth', 0x3b4046], badge: ['cloth', 0x3a5f8a], sash: ['cloth', 0x93261c], white: ['cloth', 0xd8d8d2], cross: ['cloth', 0xa81616], bright: ['cloth', 0xc9ccbc], navy: ['cloth', 0x1a2336], cap: ['cloth', 0x2c3440], stitch: ['cloth', 0x17191c],
  web: ['web', 0x55554a], pad: ['hide', 0x2c2e30], hide: ['hide', 0x2b2724], dark: ['hide', 0x1b1d20], rubber: ['hide', 0x202326], steel: ['metal', 0xa6abb0], gold: ['metal', 0xc79a3c], paint: ['metal', 0xb9bcb6], glass: ['glass', 0x0c1a22], lamp: ['lamp', 0x57c7ff], warn: ['lamp', 0xffa53a],
  skin: ['skin', 0xffffff], eye: ['eye', 0xffffff], hair: ['hair', 0xffffff], brow: ['brow', 0xffffff], lash: ['brow', 0xffffff],
};
const STUFF: Record<string, Stuff> = {
  suit: { pic: 'linen', per: 5.5, lean: 1, grain: 0.8, soft: true, rough: 0.9, metal: 0, dust: 0.16 }, sewn: { pic: 'linen', per: 5.5, lean: 1, grain: 0.8, soft: true, rough: 0.9, metal: 0, dust: 0.16 }, cloth: { soft: true, pic: 'linen', per: 8, lean: 0.6, grain: 0.5, rough: 0.92, metal: 0, dust: 0.1 },
  web: { soft: true, pic: 'webbing', per: 10, lean: 0.9, grain: 0.7, rough: 0.9, metal: 0, dust: 0.15 }, hide: { pic: 'hide', per: 6, lean: 0.9, grain: 0.7, rough: 0.74, metal: 0, dust: 0.2 },
  metal: { pic: 'coat', per: 4, lean: 0.15, grain: 0.25, rough: 0.34, metal: 0.85, chip: 0.15, dust: 0.05 }, glass: { pic: 'coat', per: 1, lean: 0, grain: 0.05, rough: 0.1, metal: 0.6, dust: 0 },
};

interface Model { t: CrewTemplate; tone: number[]; hair: number[]; skin: THREE.Texture; face: THREE.Texture; folds: THREE.Texture }
const models = new Map<FineId, Model>();
let loading: Promise<unknown> | undefined, sewing: ReturnType<typeof tailor>, pores: THREE.Texture, common: Record<string, THREE.Material>, armour: Wardrobe;

async function picture(name: string, color: boolean) {
  const small = matchMedia('(pointer: coarse)').matches, blob = new Blob([await bytes(FILES[`../assets/crew/fine/${name}.webp`])], { type: 'image/webp' });
  const t = new THREE.Texture(await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none', ...(small ? { resizeWidth: 512, resizeHeight: 512, resizeQuality: 'high' as const } : {}) }));
  t.flipY = false; t.anisotropy = 8; if (color) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true;
  return t;
}
export const load = () => (loading ??= (async () => {
  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
  // Without their own heads, pilots have the two that come with the bodies.
  await Promise.all([loadFine(), loadHeads().catch((e) => console.warn("the pilots' own heads failed to load", e)), ...IDS.map(async (id) => {
    const [g, skin, face, folds] = await Promise.all([bytes(FILES[`../assets/crew/fine/${id}.glb`]).then((b) => loader.parseAsync(b, '')), picture(`${id}_skin`, true), picture(`${id}_face`, true), picture(`${id}_folds`, false)]);
    const meta = g.scene.userData.crew as CrewMeta & { tone: number[]; hair: number[]; tall: number };
    models.set(id, { t: { id: id as CrewId, scene: rebuild(g.scene), clips: new Map(g.animations.map((a) => [a.name, a])), meta, height: meta.tall }, tone: meta.tone, hair: meta.hair, skin, face, folds });
  })]);
  sewing = tailor(0x3c4046); pores = weave('hide'); pores.repeat.set(1, 1);
  common = { lamp: new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(2, 2, 2) }) };
  for (const k of ['cloth', 'web', 'hide', 'metal', 'glass']) common[k] = sewing.make(STUFF[k]);
  armour = { ...makeFine(0x33363b), name: 'crew-armour' };
})().catch((e) => { loading = undefined; throw e; }));

/** Every mesh as plain numbers, in metres and standing, joined with the others of its stuff; what can come off stays apart. */
function rebuild(from: THREE.Group) {
  from.updateMatrixWorld(true);
  const found = new Map<string, THREE.BufferGeometry[]>(), meshes: THREE.SkinnedMesh[] = [], v = new THREE.Vector3(), w = new THREE.Vector3(), c = new THREE.Color();
  from.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(o as THREE.SkinnedMesh); });
  const bones = meshes[0].skeleton.bones, turn = new THREE.Matrix4();
  for (const m of meshes) {
    let named: THREE.Object3D | null = m; while (named && !(named.name.split('-')[0] in MADE)) named = named.parent;
    if (!named) continue;
    const [slot, piece] = named.name.split('-'), [stuff, colour] = MADE[slot], g = m.geometry, n = g.attributes.position.count, k = g.attributes.color, uv = g.attributes.uv, to = m.skeleton.bones.map((b) => bones.indexOf(b));
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), worn = new Float32Array(n * 2), own = new Float32Array(n * 2), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), moves = (g.morphAttributes.position ?? []).map(() => new Float32Array(n * 3));
    m.skeleton.update();
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(g.attributes.position, i); w.copy(v);
      m.applyBoneTransform(i, v); v.applyMatrix4(m.matrixWorld).toArray(pos, i * 3);
      moves.forEach((d, j) => { const q = new THREE.Vector3().fromBufferAttribute(g.morphAttributes.position![j], i); if (g.morphTargetsRelative) q.add(w); m.applyBoneTransform(i, q); q.applyMatrix4(m.matrixWorld).sub(v).toArray(d, i * 3); });
      w.fromBufferAttribute(g.attributes.normal, i).normalize().toArray(nor, i * 3);
      if (uv) own.set([uv.getX(i), uv.getY(i)], i * 2);
      const open = k ? k.getZ(i) : 1, lit = stuff === 'lamp' || stuff === 'glass' ? 1 : 0.35 + 0.65 * open;
      worn.set([k ? (stuff === 'skin' ? k.getX(i) : k.getY(i)) : 0, open], i * 2);
      c.setHex(colour); col.set([c.r * lit, c.g * lit, c.b * lit], i * 3);
      for (let j = 0; j < 4; j++) { si[i * 4 + j] = to[g.attributes.skinIndex.getComponent(i, j)]; sw[i * 4 + j] = g.attributes.skinWeight.getComponent(i, j); }
    }
    const q = new THREE.BufferGeometry(), put = (name: string, a: Float32Array | Uint16Array, size: number) => q.setAttribute(name, new THREE.BufferAttribute(a, size));
    put('position', pos, 3); put('normal', nor, 3); put('color', col, 3); put('worn', worn, 2); put('uv', own, 2); put('skinIndex', si, 4); put('skinWeight', sw, 4);
    q.setIndex(new THREE.BufferAttribute(new Uint32Array(g.index!.array), 1));
    if (moves.length) { q.morphAttributes.position = moves.map((d) => new THREE.BufferAttribute(d, 3)); q.morphTargetsRelative = true; }
    const key = `${stuff}${piece ? `-${piece}` : ''}`; found.set(key, [...(found.get(key) ?? []), q]);
  }
  // The bones without the packer's scaling, and new meshes on them.
  const out = new THREE.Group(); let rig: THREE.Object3D = bones[0]; while (rig.parent && rig.parent !== from) rig = rig.parent;
  for (const m of meshes) m.removeFromParent();
  out.add(rig); out.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones, bones.map((b) => turn.copy(b.matrixWorld).invert().clone()));
  for (const [key, gs] of found) {
    const m = new THREE.SkinnedMesh(gs.length > 1 ? mergeGeometries(gs)! : gs[0]); m.name = key;
    if (gs.length > 1 && gs[0].morphTargetsRelative) m.geometry.morphTargetsRelative = true;
    m.updateMorphTargets(); m.bind(skeleton, new THREE.Matrix4()); m.frustumCulled = false; m.castShadow = key !== 'brow' && key !== 'eye'; m.receiveShadow = true; out.add(m);
  }
  return out;
}

/** Skin: light goes a little way in and comes out red, pores show close to, and the scalp is dark under the hair. */
function flesh(m: Pick<Model, 'skin' | 'tone'>, tone: THREE.Vector3, hair: THREE.Color, own_?: Head) {
  const k = new THREE.MeshStandardMaterial({ map: m.skin, bumpMap: m.skin, bumpScale: 1.6, roughness: 0.5, metalness: 0, envMapIntensity: 0.8 });
  const own = { uTone: { value: tone.clone().multiply(even(m.tone)) }, uHair: { value: hair }, uPores: { value: pores }, ...(own_ && painted(own_)) };
  if (own_) k.defines = { ...k.defines, OWN: '' };
  k.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, own);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 worn; varying vec2 vWorn; varying vec3 vRest;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorn = worn; vRest = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uTone, uHair; uniform sampler2D uPores; varying vec2 vWorn; varying vec3 vRest;\n#ifdef OWN\nuniform sampler2D uMarks; uniform vec3 uBeard, uGrown; uniform vec4 uHas; uniform float uBuzz;\n#endif')
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec3 pore = texture2D(uPores, vRest.xy * 16.).xyz * .5 + texture2D(uPores, vRest.zy * 16. + .3).xyz * .5;
        diffuseColor.rgb *= .86 * uTone * (.93 + .14 * pore.z);
        #ifdef OWN
          // Beard, cropped hair and marks, as in the portraits (colour() in tools/characters/portraits/people.py).
          vec2 third = vec2(vMapUv.x / 3., vMapUv.y); vec3 grows = texture2D(uMarks, third).rgb, more = texture2D(uMarks, third + vec2(1. / 3., 0.)).rgb, cuts = texture2D(uMarks, third + vec2(2. / 3., 0.)).rgb, bare = diffuseColor.rgb;
          float thick = max(grows.r * uBeard.x, max(grows.g * uBeard.y, grows.b * uBeard.z)), hairs = .7 + .6 * pore.z, crop = more.r * uBuzz;
          diffuseColor.rgb = mix(bare * (1. - .5 * thick), uGrown * 1.1 * hairs, clamp(thick * 1.15, 0., .96));
          diffuseColor.rgb = mix(diffuseColor.rgb, uGrown * .88 * hairs + bare * .12, crop);
          diffuseColor.rgb *= 1. - uHas.x * more.g * vec3(.38, .55, .62);
          float scar = max(cuts.r * uHas.y, cuts.g * uHas.z) * .85, dark = smoothstep(.30, .16, dot(bare, vec3(.333)));
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(bare * vec3(.95, .56, .52), bare * 1.5 + .08, dark), scar);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.55, .03, .02), more.b * uHas.w * .9);
        #endif
        diffuseColor.rgb *= mix(vec3(.5, .42, .4), vec3(1.), smoothstep(.15, .8, vWorn.y));
        float scalp = smoothstep(.35, .95, vWorn.x) * .85;
        #ifdef OWN
          scalp *= more.r;
        #endif
        diffuseColor.rgb = mix(diffuseColor.rgb, uHair, scalp);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + (pore.z - .5) * .5, .3, .9);')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normal + vec3(pore.xy - .5, 0.) * .16);')
      .replace('#include <lights_physical_pars_fragment>', THREE.ShaderChunk.lights_physical_pars_fragment.replace('vec3 irradiance = dotNL * directLight.color;',
        'float raw = dot(geometryNormal, directLight.direction); vec3 sunk = clamp((vec3(raw) + vec3(.26, .09, .05)) / vec3(1.26, 1.09, 1.05), 0., 1.); vec3 irradiance = dotNL * directLight.color, through = sunk * directLight.color;')
        .replace('reflectedLight.directDiffuse += irradiance *', 'reflectedLight.directDiffuse += through *'));
  };
  k.customProgramCacheKey = () => (own_ ? 'crew-flesh-own' : 'crew-flesh');
  return k;
}
const rgb = (c: number[]) => new THREE.Color(c[0], c[1], c[2]);
const painted = ({ look: l, marks }: Head) => ({ uMarks: { value: marks }, uBeard: { value: new THREE.Vector3(...(l.beard as [number, number, number])) }, uGrown: { value: rgb(l.grown) }, uBuzz: { value: l.buzz }, uHas: { value: new THREE.Vector4(...(['freckles', 'slash', 'jaw', 'stripe'].map((m) => Number(l.marks.includes(m))) as [number, number, number, number])) } });
/** Some of the pictures are redder than anyone is. */
const even = ([r, g, b]: number[]) => new THREE.Vector3(1, Math.max(1, (r * 0.4) / g) ** 0.5, Math.max(1, (r * 0.25) / b) ** 0.6);
/** Hair, brows and lashes: strands cut out of their picture, with the sheen that runs across them. */
function strands(m: Pick<Model, 'face'>, hair: THREE.Color) {
  const k = new THREE.MeshStandardMaterial({ map: m.face, color: hair.clone().multiplyScalar(2.2), roughness: 0.46, metalness: 0, side: THREE.DoubleSide, alphaTest: 0.38, alphaToCoverage: true, envMapIntensity: 0.7 });
  k.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 worn; varying vec2 vWorn;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWorn = worn;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vWorn;')
      .replace('#include <map_fragment>', '#include <map_fragment>\nfloat strand = texture2D(map, vMapUv).g; diffuseColor.rgb *= mix(.35, 1.1, vWorn.y) * mix(.55, 1.35, strand);')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(.78, .36, strand);');
  };
  k.customProgramCacheKey = () => 'crew-strands';
  return k;
}

/** Brows and lashes are too fine to cut out: they are laid over the skin. */
function fringe(m: Pick<Model, 'face'>, hair: THREE.Color) { const k = strands(m, hair.clone().multiplyScalar(0.6)); k.alphaToCoverage = false; k.alphaTest = 0.02; k.transparent = true; k.depthWrite = false; return k; }

/** A body's skin below a height: its hands. */
const hands = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
function handsOnly(g: THREE.BufferGeometry, top: number) {
  let h = hands.get(g); if (h) return h;
  const i = g.index!.array, y = g.attributes.position, keep: number[] = [];
  for (let k = 0; k < i.length; k += 3) if (Math.max(y.getY(i[k]), y.getY(i[k + 1]), y.getY(i[k + 2])) < top) keep.push(i[k], i[k + 1], i[k + 2]);
  h = g.clone(); h.setIndex(keep); hands.set(g, h);
  return h;
}
const rest = (x: number) => x - Math.floor(x);
export class FineMember extends CrewMember {
  private mine: THREE.Material[] = [];
  private faces: THREE.SkinnedMesh[] = [];
  /** Everyone starts with their eyes open (and stays so, if nothing may move), and blinks in their own time. */
  private clock = Math.random() * 1.2;
  private every = 3.2 + Math.random() * 2;
  private mouth = 0;
  private look = new Map<string, THREE.MeshStandardMaterial>();
  constructor(private from: Model, tint: THREE.ColorRepresentation) {
    const model = cloneSkinned(from.t.scene); super(from.t, model);
    const sewn = sewing.make(STUFF.sewn), suit = sewing.make({ ...STUFF.suit, folds: from.folds }), eye = new THREE.MeshStandardMaterial({ map: from.face, color: 0xc4c0bc, roughness: 0.07, metalness: 0, envMapIntensity: 0.9 }), hair = new THREE.Color(...(from.hair as [number, number, number]));
    const all: Record<string, THREE.Material> = { ...common, suit, sewn, eye, skin: flesh(from, new THREE.Vector3(1, 1, 1), hair), hair: strands(from, hair), brow: fringe(from, hair) };
    for (const k of ['suit', 'sewn', 'eye', 'skin', 'hair', 'brow']) { this.mine.push(all[k]); this.look.set(k, all[k] as THREE.MeshStandardMaterial); }
    model.traverse((o) => { const m = o as THREE.SkinnedMesh; if (!m.isSkinnedMesh) return; m.material = all[m.name.split('-')[0]]; if (m.morphTargetInfluences?.length) { this.faces.push(m); m.morphTargetInfluences = m.morphTargetInfluences.slice(); } });
    this.setTint(tint);
  }
  override setTint(color: THREE.ColorRepresentation) { for (const k of ['suit', 'sewn']) this.look?.get(k)?.color.set(color); return this; }
  /** Skin of another tone, and hair to go with it. */
  override setSkin(color: THREE.ColorRepresentation) {
    const to = new THREE.Color(color), fair = new THREE.Color(0xa0765c), tone = new THREE.Vector3(Math.min(1.1, to.r / fair.r), Math.min(1.1, to.g / fair.g), Math.min(1.1, to.b / fair.b)), hair = new THREE.Color(...(this.from.hair as [number, number, number])).multiplyScalar(THREE.MathUtils.clamp(tone.y * 1.1, 0.25, 1));
    const was = [this.look.get('skin')!, this.look.get('hair')!, this.look.get('brow')!], now = [flesh(this.from, tone, hair), strands(this.from, hair), fringe(this.from, hair)];
    this.model.traverse((o) => { const m = o as THREE.SkinnedMesh, i = was.indexOf(m.material as THREE.MeshStandardMaterial); if (i >= 0) m.material = now[i]; });
    was.forEach((m, i) => { m.dispose(); this.mine[this.mine.indexOf(m)] = now[i]; }); ['skin', 'hair', 'brow'].forEach((k, i) => this.look.set(k, now[i]));
    return this;
  }
  /** The head of the pilot with this portrait, in place of the body's, its skin of that tone. Whatever body it is, the head sits on its neck. */
  wearHead(seed: number, skin: number) {
    let skeleton: THREE.Skeleton | undefined; const old: THREE.SkinnedMesh[] = [];
    this.model.traverse((o) => { const m = o as THREE.SkinnedMesh; if (!m.isSkinnedMesh) return; skeleton ??= m.skeleton; if (['skin', 'eye', 'hair', 'brow'].includes(m.name)) old.push(m); });
    const head = skeleton && headOf(seed, skeleton.bones.map((b) => b.name)); if (!skeleton || !head) return this;
    const neck = (s: THREE.Skeleton) => { const i = s.bones.findIndex((b) => b.name === 'neck_01'); return new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().copy(s.boneInverses[i]).invert()); };
    const suit = models.get(PORTRAITS_BY_SEX.female.includes(seed) ? 'pilot_f' : 'pilot_m')!; let worn: THREE.Skeleton | undefined; suit.t.scene.traverse((o) => { worn ??= (o as THREE.SkinnedMesh).skeleton; });
    const from = neck(worn!), at = neck(skeleton), set = new THREE.Matrix4().setPosition(at.clone().sub(from));
    for (const m of old) { if (m.name === 'skin') m.geometry = handsOnly(m.geometry, at.y - 0.1); else m.removeFromParent(); this.faces = this.faces.filter((f) => f !== m); }
    const fair = new THREE.Color(0xa0765c), to = new THREE.Color(skin), base = new THREE.Vector3(...(suit.tone as [number, number, number])).multiply(even(suit.tone)), own = even(head.tone), t = new THREE.Vector3(...(['r', 'g', 'b'] as const).map((k, i) => (Math.min(1.1, to[k] / fair[k]) * base.getComponent(i)) / head.tone[i] / own.getComponent(i)) as [number, number, number]);
    const add = (name: string, g: THREE.BufferGeometry, k: THREE.Material) => {
      const m = new THREE.SkinnedMesh(g, k); m.name = name; m.bind(skeleton!, set); m.frustumCulled = false; m.castShadow = name === 'skin' || name === 'hair'; m.receiveShadow = true; this.mine.push(k); this.model.add(m);
      if (g.morphAttributes.position) { m.updateMorphTargets(); this.faces.push(m); }
    };
    add('skin', head.skin, flesh({ skin: head.skinPic, tone: head.tone }, t, rgb(head.look.rgb), head));
    add('eye', head.eye, new THREE.MeshStandardMaterial({ map: head.fringe, color: 0xc4c0bc, roughness: 0.07, metalness: 0, envMapIntensity: 0.9 }));
    add('brow', head.brow, fringe({ face: head.fringe }, rgb(head.look.grown)));
    if (head.hair) add('hair', head.hair, strands({ face: head.hairPic! }, rgb(head.look.rgb)));
    return this;
  }
  /** Take pieces off: 'headset', 'belt', 'kit', 'bands', 'hat'. */
  without(...pieces: string[]) { this.model.traverse((o) => { if (pieces.includes(o.name.split('-')[1])) o.visible = false; }); return this; }
  override update(dt: number) {
    super.update(dt); this.clock += dt;
    // A blink every few seconds, sometimes two; asleep in bed; the mouth goes with the words.
    const t = this.clock, beat = rest(t / this.every), two = Math.sin(Math.floor(t / this.every) * 12.9) > 0.5, lid = (at: number) => Math.max(0, 1 - Math.abs(beat - at) / 0.022), says = this.clip === 'talk' ? Math.max(0, Math.sin(t * 11) * 0.5 + Math.sin(t * 7.3) * 0.4) * (Math.sin(t * 1.9) > -0.6 ? 1 : 0) : 0;
    this.mouth += (says - this.mouth) * Math.min(1, dt * 18);
    const shut = this.clip === 'lie' ? 1 : Math.max(lid(0.5), two ? lid(0.58) : 0), smile = this.clip === 'talk' ? 0.3 : 0.1;
    for (const m of this.faces) { const d = m.morphTargetInfluences!; d[0] = shut; d[1] = this.mouth * 0.5; d[2] = smile; }
  }
  override dispose() { super.dispose(); for (const m of this.mine) m.dispose(); }
}

const TINT: Record<FineId, number> = { pilot_m: 0x2f4f86, pilot_f: 0xb5552a, admiral: 0x1f2b42, medic: 0x8d979b, deck_a: 0x8a6a2c, deck_b: 0x44505e, patient: 0x7d8f9a };
export function person(id: FineId, o: { tint?: THREE.ColorRepresentation; clip?: CrewClip } = {}) { const m = new FineMember(models.get(id)!, o.tint ?? TINT[id]); m.play(o.clip ?? 'idle', 0); m.update(0); return m; }

/** Make or change a soldier in the armour of a detailed battle, cleaned up. */
export const smart = <X>(make: () => X): X => wearing(armour, make);
/** Let the graphics card forget all of their pictures; they come back when next drawn. */
export function undress() { restHeads(); sewing?.release(); armour?.release(); pores?.dispose(); for (const m of models.values()) for (const t of [m.skin, m.face, m.folds]) t.dispose(); }
