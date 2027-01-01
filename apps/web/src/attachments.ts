// What bolts on, modelled and textured in Blender (tools/attachments): fighters' gear, capital ships' modules, and soldiers' kit.
// Each file holds one mesh for each upgrade, by its id, all sharing one worn-metal material.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import gearUrl from './assets/attachments/gear.glb?url';
import kitUrl from './assets/attachments/kit.glb?url';
import modulesUrl from './assets/attachments/modules.glb?url';
import { EmbeddedImages } from './crewAsset';
import { bytes } from './shipAsset';

export type AttachmentSet = 'gear' | 'modules' | 'kit';
const URLS: Record<AttachmentSet, string> = { gear: gearUrl, modules: modulesUrl, kit: kitUrl };
const loading: Partial<Record<AttachmentSet, Promise<void>>> = {};
const parts: Record<AttachmentSet, Map<string, THREE.Mesh>> = { gear: new Map(), modules: new Map(), kit: new Map() };

/** Load a set (once; later calls share the promise). */
export const loadAttachments = (set: AttachmentSet): Promise<void> => (loading[set] ??= (async () => {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  loader.register((p) => new EmbeddedImages(p));
  const { scene } = await loader.parseAsync(await bytes(URLS[set]), '');
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const mat = m.material as THREE.MeshStandardMaterial;
    mat.emissiveIntensity = 1.1;
    for (const t of [mat.map, mat.normalMap, mat.roughnessMap]) if (t) t.anisotropy = 4;
    // The packer stores small whole numbers and scales them back on the node.
    let n: THREE.Object3D = m;
    while (n.parent && n.parent !== scene) n = n.parent;
    const one = new THREE.Mesh(m.geometry, mat), g = new THREE.Group();
    m.matrixWorld.decompose(one.position, one.quaternion, one.scale);
    parts[set].set(n.name, one);
  });
})());

/** A copy of a piece, or null if there is none (or it has not loaded). Its geometry and material are shared: never dispose of them. */
export function attachment(set: AttachmentSet, id: string): THREE.Group | null {
  const m = parts[set].get(id);
  if (!m) return null;
  const g = new THREE.Group(), one = m.clone();
  one.castShadow = one.receiveShadow = true;
  g.add(one);
  return g;
}
