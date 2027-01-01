// Full-body animated crew (pilots, medic, deck crew, a patient) for the command ship's hangar / quarters / med bay.
// Generated offline by tools/characters/fullbody (Blender + MPFB → skinned GLB, meshopt + WebP); see build_crew.sh.
// Real size (1 unit = 1 m, ~1.6–1.85 m tall), standing on y = 0, facing +Z, origin between the feet.
//
//   await loadCrew();                                   // once
//   const c = spawnCrew('pilot_m', { tint: 0x2a4f9a });   // null until loaded; tint = suit colour (default per character)
//   scene.add(c);
//   c.play('walk');                                     // crossfades; clips: idle, walk, talk, lie (see CrewClip)
//   c.update(dt);                                       // every frame
//
// Clips are in place (no root motion) and loop. `walk` covers WALK_SPEED m/s at timeScale 1: move the group at
// that speed, or call c.setWalkSpeed(v) to match another speed. `lie` lies supine with the back on y = 0 and the head
// towards -Z (put the group on a bed top). Each character is two skinned meshes sharing one skeleton (23 bones):
// 'body' (skin, hair, gloves, boots, gear) and 'suit' (tintable: its texture is near-white, the colour is the
// material's color), one 512² WebP atlas → 2 draw calls.
import * as THREE from 'three';
import { GLTFLoader, type GLTFParser } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import pilotMUrl from './assets/crew/pilot_m.glb?url';
import pilotFUrl from './assets/crew/pilot_f.glb?url';
import medicUrl from './assets/crew/medic.glb?url';
import deckAUrl from './assets/crew/deck_a.glb?url';
import deckBUrl from './assets/crew/deck_b.glb?url';
import patientUrl from './assets/crew/patient.glb?url';
import { bytes, castShadows } from './shipAsset';

export type CrewId = 'pilot_m' | 'pilot_f' | 'medic' | 'deck_a' | 'deck_b' | 'patient';
/** pilot_m: pilot, no helmet; pilot_f: pilot in flight helmet; medic: white coverall, red crosses;
 *  deck_a / deck_b: deck crew coveralls with cap or ear defenders; patient: pilot undersuit (for med-bay beds). */
export const CREW_IDS: readonly CrewId[] = ['pilot_m', 'pilot_f', 'medic', 'deck_a', 'deck_b', 'patient'];
const URLS: Record<CrewId, string> = {
  pilot_m: pilotMUrl, pilot_f: pilotFUrl, medic: medicUrl, deck_a: deckAUrl, deck_b: deckBUrl, patient: patientUrl,
};

export type CrewClip = 'idle' | 'walk' | 'talk' | 'lie';
export const CREW_CLIPS: readonly CrewClip[] = ['idle', 'walk', 'talk', 'lie'];
/** Ground speed of the walk clip at timeScale 1 (m/s). */
export const WALK_SPEED = 1.25;

/** Build metadata baked into the GLB (scene extras). */
export interface CrewMeta {
  seed: number;
  outfit: 'pilot' | 'medic' | 'deckcrew' | 'undersuit';
  sex: 'male' | 'female';
  helmet: boolean;
  /** Default suit colour, linear RGB. */
  suitColor: [number, number, number];
  tris: number;
  bones: number;
}

export interface CrewTemplate {
  id: CrewId;
  /** The loaded scene (don't add it; spawn clones). */
  scene: THREE.Group;
  clips: Map<string, THREE.AnimationClip>;
  meta: CrewMeta | null;
  /** Standing height in metres. */
  height: number;
}

const templates: Partial<Record<CrewId, CrewTemplate>> = {};
let warned = false;
let loading: Promise<Record<CrewId, CrewTemplate>> | null = null;

/** Load every crew model (once; later calls share the promise). Rejects only if a model fails to load. */
export function loadCrew(): Promise<Record<CrewId, CrewTemplate>> {
  if (loading) return loading;
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  loader.register((parser) => new EmbeddedImages(parser));
  loading = Promise.all(CREW_IDS.map(async (id) => {
    const gltf = await loader.parseAsync(await bytes(URLS[id]), '');
    templates[id] = makeTemplate(id, gltf.scene, gltf.animations, (gltf.scene.userData?.crew as CrewMeta | undefined) ?? null);
  })).then(() => templates as Record<CrewId, CrewTemplate>);
  return loading;
}

/**
 * The GLBs' textures are WebP images embedded in the file. GLTFLoader decodes those through a blob: URL (fetched by
 * ImageBitmapLoader, or set as an <img> src) and detects WebP support with a data: URL image; a page whose CSP
 * blocks blob: or data: URLs (the artifact host may) gets no textures at all, silently. This plugin decodes the
 * embedded bytes directly instead: createImageBitmap(new Blob(...)) involves no URL, so no CSP rule applies. It
 * replaces the built-in EXT_texture_webp handler (same name), so no support probe either: a browser that can't
 * decode WebP fails the decode, and makeTemplate's check falls back to plain colours. Without createImageBitmap
 * (very old browsers) the loader's own path is used.
 */
export class EmbeddedImages {
  readonly name = 'EXT_texture_webp';
  constructor(private readonly parser: GLTFParser) {
    if (typeof createImageBitmap !== 'function') return;
    const own = parser.loadImageSource.bind(parser);
    const cache = new Map<number, Promise<THREE.Texture>>();
    parser.loadImageSource = (sourceIndex: number, loader: THREE.Loader) => {
      const def = parser.json.images?.[sourceIndex];
      if (def?.bufferView === undefined) return own(sourceIndex, loader);
      let p = cache.get(sourceIndex);
      if (!p) {
        p = (parser.getDependency('bufferView', def.bufferView) as Promise<ArrayBuffer>)
          .then((buf) => createImageBitmap(new Blob([buf], { type: def.mimeType }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }))
          .then((bmp) => {
            const t = new THREE.Texture(bmp);
            t.userData.mimeType = def.mimeType;
            t.needsUpdate = true;
            return t;
          });
        cache.set(sourceIndex, p);
        return p;
      }
      return p.then((t) => t.clone()); // as the loader does for a second texture of the same image
    };
  }
  loadTexture(textureIndex: number) {
    const def = this.parser.json.textures?.[textureIndex];
    const ext = def?.extensions?.EXT_texture_webp as { source: number } | undefined;
    if (!ext) return null;
    return this.parser.loadTextureImage(textureIndex, ext.source, this.parser.textureLoader);
  }
}

export const crewTemplate = (id: CrewId): CrewTemplate | null => templates[id] ?? null;

function makeTemplate(id: CrewId, scene: THREE.Group, animations: THREE.AnimationClip[], meta: CrewMeta | null): CrewTemplate {
  const clips = new Map<string, THREE.AnimationClip>();
  for (const a of animations) clips.set(a.name, a);
  const box = new THREE.Box3();
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh) return;
    m.skeleton.update(); // bone matrices are only filled at the first render; the bounds below need them (bind pose)
    m.computeBoundingBox();
    box.union(m.boundingBox!.clone().applyMatrix4(m.matrixWorld));
    // The bind-pose bounds don't cover the lying pose (rotated 90° about the hips): pad the culling sphere by 0.5 m.
    // The sphere is in the mesh's own (meshopt-quantized) units: the node's matrix scales them to metres.
    m.computeBoundingSphere();
    m.boundingSphere!.radius += 0.5 / Math.max(1e-9, m.matrixWorld.getMaxScaleOnAxis());
    const mat = m.material as THREE.MeshStandardMaterial;
    mat.side = THREE.FrontSide; // the exporter marks everything double-sided; the meshes are closed
    mat.metalness = 0;
  });
  castShadows(scene);
  // Every material should have its atlas: if the images could not be decoded (see EmbeddedImages), plain colours
  // that read as a person at a distance rather than white mannequins (the suit keeps its tint, which is its colour).
  scene.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh) return;
    const mat = m.material as THREE.MeshStandardMaterial;
    if (mat.map) return;
    if (!warned) { warned = true; console.warn('crew textures could not be decoded: plain colours instead'); }
    if (mat.name !== 'suit') mat.color.set(0x4a4038);
    mat.roughness = 0.8;
    mat.needsUpdate = true;
  });
  return { id, scene, clips, meta, height: box.max.y - box.min.y };
}

/** A new crew member, or null until loadCrew has finished. `tint` overrides the suit colour (sRGB hex). */
export function spawnCrew(id: CrewId, opts: { tint?: THREE.ColorRepresentation; clip?: CrewClip } = {}): CrewMember | null {
  const t = templates[id];
  if (!t) return null;
  const m = new CrewMember(t, cloneSkinned(t.scene) as THREE.Group);
  if (opts.tint !== undefined) m.setTint(opts.tint);
  m.play(opts.clip ?? 'idle', 0);
  return m;
}

/** Alias of spawnCrew. */
export const spawn = spawnCrew;

let serial = 0;
const hash = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

/** One crew member: a THREE.Group holding the skinned model, with its own AnimationMixer. */
export class CrewMember extends THREE.Group {
  readonly crewId: CrewId;
  readonly template: CrewTemplate;
  readonly model: THREE.Object3D;
  readonly mixer: THREE.AnimationMixer;
  /** The tintable suit mesh (null if the model has none). */
  readonly suit: THREE.SkinnedMesh | null;
  private readonly actions = new Map<string, THREE.AnimationAction>();
  private current: THREE.AnimationAction | null = null;
  private currentName = '';
  private readonly seed = ++serial;

  constructor(t: CrewTemplate, model: THREE.Object3D) {
    super();
    this.name = `crew_${t.id}`;
    this.crewId = t.id;
    this.template = t;
    this.model = model;
    this.add(model);
    this.mixer = new THREE.AnimationMixer(model);
    let suit: THREE.SkinnedMesh | null = null;
    model.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (m.isSkinnedMesh && (m.material as THREE.Material).name === 'suit') suit = m;
    });
    this.suit = suit;
  }

  /** Name of the clip playing (or fading in). */
  get clip(): string { return this.currentName; }

  /** Crossfade to a clip over `fade` seconds (no-op if it's already playing). Unknown names are ignored. */
  play(name: CrewClip | string, fade = 0.3): this {
    if (name === this.currentName) return this;
    const clip = this.template.clips.get(name);
    if (!clip) return this;
    let a = this.actions.get(name);
    if (!a) {
      a = this.mixer.clipAction(clip);
      this.actions.set(name, a);
    }
    a.reset();
    a.enabled = true;
    a.setEffectiveWeight(1);
    // start loops at a per-character phase so a crowd doesn't move in lockstep
    a.time = hash(this.seed * 17 + this.actions.size) * clip.duration;
    a.play();
    if (this.current && fade > 0) a.crossFadeFrom(this.current, fade, false);
    else if (this.current) this.current.stop();
    this.current = a;
    this.currentName = name;
    return this;
  }

  /** Scale the walk clip so the feet match a ground speed of `v` m/s (other clips are unaffected). */
  setWalkSpeed(v: number): this {
    const a = this.actions.get('walk') ?? (this.template.clips.get('walk') ? this.mixer.clipAction(this.template.clips.get('walk')!) : null);
    if (a) {
      this.actions.set('walk', a);
      a.timeScale = Math.max(0, v) / WALK_SPEED;
    }
    return this;
  }

  /** Recolour the suit (sRGB colour); clones the material on first use so other characters are unaffected. */
  setTint(color: THREE.ColorRepresentation): this {
    const s = this.suit;
    if (!s) return this;
    let mat = s.material as THREE.MeshStandardMaterial;
    if (!s.userData.ownMaterial) {
      mat = mat.clone();
      s.material = mat;
      s.userData.ownMaterial = true;
    }
    mat.color.set(color);
    return this;
  }

  /** Skin of another tone (sRGB): the warm parts of the body's texture, which is of fair skin and brown hair, are shaded towards it. */
  setSkin(color: THREE.ColorRepresentation): this {
    this.model.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (!m.isSkinnedMesh || m === this.suit) return;
      const mat = (m.material as THREE.MeshStandardMaterial).clone(), to = new THREE.Color(color), fair = new THREE.Color(0xa0765c);
      const tone = new THREE.Vector3(Math.min(1.1, to.r / fair.r), Math.min(1.1, to.g / fair.g), Math.min(1.1, to.b / fair.b));
      mat.onBeforeCompile = (s) => {
        s.uniforms.tone = { value: tone };
        s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 tone;')
          .replace('#include <map_fragment>', '#include <map_fragment>\nfloat warm = smoothstep(1.25, 1.7, diffuseColor.r / max(0.002, diffuseColor.b)) * step(diffuseColor.b, diffuseColor.g);\ndiffuseColor.rgb *= mix(vec3(1.0), tone, warm);');
      };
      m.material = mat;
      this.own.push(mat);
    });
    return this;
  }
  private readonly own: THREE.Material[] = [];

  update(dt: number) {
    this.mixer.update(dt);
  }

  /** Free the per-character resources: the cloned skeletons' bone textures and the cloned suit material (geometry,
   *  the other materials and the atlas are the template's, shared). */
  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.model);
    const skeletons = new Set<THREE.Skeleton>();
    this.model.traverse((o) => { const m = o as THREE.SkinnedMesh; if (m.isSkinnedMesh) skeletons.add(m.skeleton); });
    for (const s of skeletons) s.dispose();
    for (const m of this.own) m.dispose();
    if (this.suit?.userData.ownMaterial) (this.suit.material as THREE.Material).dispose();
  }
}
