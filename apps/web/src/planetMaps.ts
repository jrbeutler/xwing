// The two grey maps every world is drawn from (tools/ground/worlds.py), loaded once, apart from the rest: planet.ts shows a plain ball until they are in.
import * as THREE from 'three';
import land from './assets/space/land.webp?url';
import cloud from './assets/space/cloud.webp?url';
import { bytes } from './shipAsset';

/** Phones get them at half the size. */
const small = matchMedia('(pointer: coarse)').matches || Math.min(screen.width, screen.height) < 600;
async function grey(url: string) {
  const t = new THREE.Texture(await createImageBitmap(new Blob([await bytes(url)], { type: 'image/webp' }), small ? { resizeWidth: 2048, resizeHeight: 1024, resizeQuality: 'high' } : {}));
  // One number a point, so a quarter of the memory of a picture. The maps count from the top.
  t.format = THREE.RedFormat; t.flipY = false; t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.MirroredRepeatWrapping; t.anisotropy = 8; t.needsUpdate = true;
  return t;
}
export const maps = Promise.all([grey(land), grey(cloud)]);
