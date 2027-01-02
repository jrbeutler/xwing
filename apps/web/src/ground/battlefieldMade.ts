// The made things of a detailed place, the same everywhere but for their colours: walls, crates, tanks, buildings and paving from the shared kit.
import * as THREE from 'three';
import { T, TOWARD, type Dressing } from './battlefieldKit';
import { put } from './battlefieldScans';

type Mats = (crate?: number) => (slot: string) => THREE.Material;
export const made = {
  /** Once for each tile of a piece `w` by `d` metres, at its middle. */
  cells(w: number, d: number, f: (x: number, z: number) => void) { for (let i = 0; i < Math.round(w / T); i++) for (let j = 0; j < Math.round(d / T); j++) f((i + 0.5) * T - w / 2, (j + 0.5) * T - d / 2); },
  /** Slabs two tiles across. */
  slabs(into: THREE.Group, k: (slot: string) => THREE.Material, w: number, d: number, x: number, z: number, name = 'slab') {
    const X = Math.ceil(w / (2 * T)), Z = Math.ceil(d / (2 * T)), a = w / X, b = d / Z;
    for (let i = 0; i < X; i++) for (let j = 0; j < Z; j++) put(into, name, k, { x: x - w / 2 + (i + 0.5) * a, z: z - d / 2 + (j + 0.5) * b, size: [a / (2 * T), 1, b / (2 * T)] });
  },
};
export function yard(r: () => number, mats: Mats) {
  const k = mats(), pick = <X,>(a: X[]) => a[Math.floor(r() * a.length)], { cells } = made;
  return {
    wall: (o, w, d) => cells(w, d, (x, z) => put(o, pick(['wall_a', 'wall_a', 'wall_b', 'wall_c', 'wall_c']), k, { x, z, turn: Math.floor(r() * 4) * Math.PI / 2 })),
    barrier: (o, w, d) => cells(w, d, (x, z) => put(o, 'barrier', k, { x, z, turn: (r() < 0.5 ? 0 : Math.PI) + (r() - 0.5) * 0.07, size: [0.93, 0.9, 1.5] })),
    crates: (o, w, d) => cells(w, d, (x, z) => {
      const n = r(), turn = Math.floor(r() * 4) * Math.PI / 2 + (r() - 0.5) * 0.1;
      if (n < 0.74) put(o, pick(['crate_a', 'crate_b']), mats(pick([0, 0, 1, 2])), { x, z, turn });
      else if (n < 0.91) for (const [i, j] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) put(o, 'barrel', k, { x: x + i * 0.33 + (r() - 0.5) * 0.04, z: z + j * 0.33 + (r() - 0.5) * 0.04, turn: r() * 6 });
      else put(o, 'generator', k, { x, z, turn: (r() < 0.5 ? 0 : Math.PI) + (r() - 0.5) * 0.1, size: [1.62, 1.62, 1.75] });
    }),
    stack: (o, w, d) => put(o, 'container', mats(pick([0, 1, 1, 2])), { turn: (w > d ? 0 : Math.PI / 2) + (r() < 0.5 ? 0 : Math.PI), size: [Math.max(w, d) / (2 * T), 1, Math.min(w, d) / T] }),
    tank: (o, w, d) => { const s = Math.min(w, d) / (3 * T); put(o, 'tank', k, { size: [s, s, s] }); },
    machine: (o, w, d) => put(o, 'machine', k, { turn: w > d ? Math.PI / 2 : 0, size: [Math.min(w, d) / T, 1, Math.max(w, d) / (2 * T)] }),
    console: (o, w, d) => put(o, 'console', k, { size: [w / (2 * T), 1, Math.min(1, d / T)] }),
    reactor: (o) => { put(o, 'reactor', k); const l = new THREE.PointLight(0x6fffd2, 16, 12, 1.8); l.position.y = 2; o.add(l); },
    roof: (o, w, d, p, m) => {
      cells(w, d, (x, z) => put(o, 'deck', k, { x, z }));
      for (const x of [-1, 1]) for (const z of [-1, 1]) put(o, 'post', k, { x: x * (w / 2 - 0.08), z: z * (d / 2 - 0.08) });
      // A wall for each tile round the edge; plain behind a ladder, and a shutter only where there is room to use it.
      const X = Math.round(w / T), Z = Math.round(d / T), used = (x: number, y: number) => m.pieces.find((q) => x >= q.x && x < q.x + q.w && y >= q.y && y < q.y + q.h);
      for (let i = 0; i < X; i++) for (let j = 0; j < Z; j++) TOWARD.forEach((v) => {
        const a = i + v.x, b = j + v.z;
        if (a >= 0 && a < X && b >= 0 && b < Z) return;
        const by = used(p.x + a, p.y + p.h - 1 - b), n = r();
        put(o, by || n < 0.45 ? 'edge_a' : n < 0.68 ? 'edge_b' : 'edge_c', k, { x: (i + 0.5) * T - w / 2, z: (j + 0.5) * T - d / 2, turn: Math.atan2(v.x, v.z) });
      });
    },
  } satisfies Partial<Dressing>;
}
