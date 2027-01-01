// Small repairs to the crew models for views close enough to show them (ward.ts, bridge.ts, quarters.ts).
import * as THREE from 'three';
import type { CrewMember } from '../crewAsset';

/** Models without some of their pieces, or with those in cloth of their own. `off` is given each loose piece's corners and a triangle's middle, in metres, standing. */
const trimmed = new Map<string, THREE.BufferGeometry>();
function trim(man: CrewMember, off: (piece: THREE.Box3, mid: THREE.Vector3) => boolean, cloth?: THREE.Material) {
  man.template.scene.updateMatrixWorld(true);
  const own = new Map<string, THREE.SkinnedMesh>();
  man.template.scene.traverse((o) => { const m = o as THREE.SkinnedMesh; if (m.isSkinnedMesh) own.set((m.material as THREE.Material).name, m); });
  man.traverse((o) => {
    const m = o as THREE.SkinnedMesh, from = m.isSkinnedMesh && m !== man.suit ? [...own.values()].find((x) => x.geometry === m.geometry) : undefined;
    if (!from) return;
    let g = trimmed.get(man.crewId);
    if (!g) {
      const old = from.geometry, ix = old.index!, at = Array.from({ length: old.attributes.position.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(old.attributes.position, i).applyMatrix4(from.matrixWorld));
      // Loose pieces: triangles joined by a corner in the same place.
      const up = at.map((_, i) => i), root = (i: number) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, first = new Map<string, number>(), box = new Map<number, THREE.Box3>();
      at.forEach((v, i) => { const k = v.toArray().map((x) => x.toFixed(3)).join(); if (first.has(k)) up[root(i)] = root(first.get(k)!); else first.set(k, i); });
      for (let i = 0; i < ix.count; i += 3) { up[root(ix.getX(i))] = root(ix.getX(i + 1)); up[root(ix.getX(i + 1))] = root(ix.getX(i + 2)); }
      at.forEach((v, i) => { const r = root(i); if (!box.has(r)) box.set(r, new THREE.Box3()); box.get(r)!.expandByPoint(v); });
      const keep: number[] = [], rest: number[] = [], mid = new THREE.Vector3();
      for (let i = 0; i < ix.count; i += 3) { const t = [0, 1, 2].map((k) => ix.getX(i + k)); mid.copy(at[t[0]]).add(at[t[1]]).add(at[t[2]]).divideScalar(3); (off(box.get(root(t[0]))!, mid) ? rest : keep).push(...t); }
      g = new THREE.BufferGeometry(); g.attributes = old.attributes; g.setIndex(cloth ? [...keep, ...rest] : keep); if (cloth) { g.addGroup(0, keep.length, 0); g.addGroup(keep.length, rest.length, 1); } g.boundingSphere = old.boundingSphere; g.boundingBox = old.boundingBox;
      trimmed.set(man.crewId, g);
    }
    m.geometry = g;
    if (cloth) m.material = [m.material as THREE.Material, cloth];
  });
}
/** Two cups and a band, and reflective strips. */
const gear = (b: THREE.Box3) => (b.max.z - b.min.z < 0.03 && b.max.x - b.min.x > 0.15) || (b.min.y > 1.38 && b.max.y < 1.5 && (b.min.x > 0.08 || b.max.x < -0.08)) || (b.max.y - b.min.y < 0.1 && b.max.y < 1.25);
/** The medic's suit has no shoulders of its own: the skin there is coloured as cloth. */
const shoulders = (b: THREE.Box3, mid: THREE.Vector3) => b.min.y > 1.28 && b.max.y > 1.6 && mid.y < 1.4 && Math.abs(mid.x) > 0.085;
/** Shoulder tabs that float clear of the pilots' suits. */
const tabs = (b: THREE.Box3) => b.min.y > 1.395 && b.max.x - b.min.x > 0.04 && (b.min.x > 0.165 || b.max.x < -0.165);
export const neatPilot = (man: CrewMember) => trim(man, tabs);
/** The deck crew's woman without her ear defenders and reflective strips. */
export const offDuty = (man: CrewMember) => trim(man, gear);
export const wholeMedic = (man: CrewMember, cloth = 0xdcdcd6) => trim(man, shoulders, new THREE.MeshStandardMaterial({ color: cloth, roughness: 0.9 }));
