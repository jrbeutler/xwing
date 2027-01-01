// A soldier's kit on their body: the piece for each `GroundGear` (modelled in tools/attachments), and the bone it hangs on.
import type * as THREE from 'three';
import type { GearId } from '@xw/ground';
import { attachment } from '../attachments';

/** `bone`: what it hangs on. Each piece is modelled where it sits on the standing body, or along the gun from its grip. */
export interface KitPiece { bone: 'pelvis' | 'spine_03' | 'gun'; mesh: THREE.Object3D }
const BONE: Record<GearId, KitPiece['bone']> = { pouch: 'pelvis', stims: 'pelvis', plates: 'spine_03', scope: 'gun', rounds: 'gun', trigger: 'gun' };
export function kitPieces(id: GearId): KitPiece[] {
  const mesh = attachment('kit', id);
  mesh?.traverse((o) => { o.renderOrder = 2; });
  return mesh ? [{ bone: BONE[id], mesh }] : [];
}
