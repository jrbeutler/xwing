// A soldier's kit on their body: what each piece of `GroundGear` looks like, and the bone it hangs on. Made here, not in Blender.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { GearId } from '@xw/ground';

const mat = (color: number, metalness = 0.3, roughness = 0.6) => new THREE.MeshStandardMaterial({ color, metalness, roughness });
const glow = (color: number, k = 2.2) => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k) });
let mats: Record<string, THREE.Material> | null = null;
const M = () => (mats ??= { canvas: mat(0x3d4a3a, 0, 0.95), steel: mat(0x8f9aa6, 0.8, 0.35), dark: mat(0x20262e, 0.5, 0.5), armour: mat(0xb9cfe4, 0.3, 0.45), gold: mat(0xe0a63a, 0.85, 0.3), green: glow(0x35e08a), cyan: glow(0x57c7ff), red: glow(0xff4a3a) });

/** `bone`: what it hangs on. Places are in metres on the standing body (x left, y up, z ahead), or along the gun from its grip (z ahead). */
export interface KitPiece { bone: 'pelvis' | 'spine_03' | 'gun'; mesh: THREE.Mesh }
export function kitPieces(id: GearId): KitPiece[] {
  const m = M(), out: KitPiece[] = [];
  const put = (bone: KitPiece['bone'], geo: THREE.BufferGeometry, k: string, x: number, y: number, z: number, turn: [number, number, number] = [0, 0, 0]) => {
    const mesh = new THREE.Mesh(geo, m[k]); mesh.position.set(x, y, z); mesh.rotation.set(...turn); mesh.castShadow = true; mesh.renderOrder = 2; out.push({ bone, mesh });
  };
  const box = (w: number, h: number, d: number, r = 0.012) => new RoundedBoxGeometry(w, h, d, 2, r), rod = (r: number, l: number) => new THREE.CylinderGeometry(r, r, l, 14);
  if (id === 'pouch') { put('pelvis', box(0.07, 0.13, 0.13, 0.02), 'canvas', 0.215, 0.97, 0.03); for (const z of [-0.005, 0.065]) { put('pelvis', new THREE.SphereGeometry(0.03, 14, 10), 'dark', 0.225, 1.045, z); put('pelvis', rod(0.01, 0.03), 'gold', 0.225, 1.08, z); } }
  if (id === 'stims') { put('pelvis', box(0.05, 0.13, 0.13, 0.015), 'dark', 0.21, 0.97, 0.03); for (const z of [-0.01, 0.03, 0.07]) put('pelvis', rod(0.013, 0.12), 'green', 0.243, 0.985, z); }
  if (id === 'plates') { put('spine_03', box(0.27, 0.17, 0.045, 0.02), 'armour', 0, 1.36, 0.185, [-0.12, 0, 0]); put('spine_03', box(0.22, 0.09, 0.04, 0.018), 'armour', 0, 1.225, 0.185); put('spine_03', box(0.12, 0.014, 0.05, 0.005), 'gold', 0, 1.37, 0.19, [-0.12, 0, 0]); }
  if (id === 'scope') { put('gun', rod(0.022, 0.17), 'dark', 0, 0.155, 0.04, [Math.PI / 2, 0, 0]); put('gun', rod(0.029, 0.045), 'steel', 0, 0.155, 0.13, [Math.PI / 2, 0, 0]); put('gun', rod(0.024, 0.008), 'cyan', 0, 0.155, 0.156, [Math.PI / 2, 0, 0]); put('gun', box(0.018, 0.05, 0.07, 0.004), 'steel', 0, 0.12, 0.04); }
  if (id === 'rounds') { for (let i = 0; i < 5; i++) put('gun', rod(0.011, 0.06), 'gold', 0.045, 0.05, 0.02 + i * 0.027); put('gun', box(0.012, 0.03, 0.15, 0.004), 'dark', 0.04, 0.04, 0.074); }
  if (id === 'trigger') { put('gun', box(0.014, 0.026, 0.15, 0.005), 'red', 0.04, 0.06, 0.06); put('gun', box(0.02, 0.045, 0.18, 0.006), 'dark', 0.032, 0.06, 0.06); }
  return out;
}
