// Simplify and pack the heavy ship models into one compact binary format the game loads.
//
//   node apps/web/scripts/pack-models.mjs            # rewrites the *.bin files in apps/web/src/assets
//   node apps/web/scripts/pack-models.mjs javelin    # just the named model(s)
//
// Inputs are whatever is in assets now (earlier bakes); outputs:
//   javelin/javelin.bin, kestrel/kestrel.bin, wasp/wasp.bin, anvil/anvil.bin, bulwark/bulwark.bin, wayfarer/wayfarer.bin, medic/medic.bin, lancer/lancer.bin,
//   cutter/cutter.bin, warden/warden.bin, marauder/marauder.bin, bastion/bastion.bin
//   and the hangar droids droids/tinker/tinker.bin, droids/mule/mule.bin, droids/mender/mender.bin
//
// Simplification is vertex clustering (as in bake-glb.mjs): vertices merge when position, UV and normal
// fall in the same cell, so texture seams and hard creases survive. The cell size is searched per model
// to land near a triangle budget sized for ~4 cm ships on a phone.
//
// Format v2: u32 headerBytes, JSON header (space-padded to 4), then per group, each block 4-byte aligned:
//   i16 positions ×3 (× posScale)
//   [i8 normals ×3]            if group.normals
//   [u16 uvs ×2]               if group.uv (u = uvMin[0] + q/65535 × uvSize[0], same for v)
//   u16|u32 indices            (u32 when group.wide)
// header = { version: 2, posScale, groups: [{ name, material, vertices, indices, wide, normals, uv, uvMin, uvSize }] }
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { readBaked, simplify, write } from './model-pack-lib.mjs';

const ASSETS = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'assets');

// ---------------------------------------------------------------- models
const jobs = [
  // file in → file out, triangle budget, what to keep
  { name: 'javelin', src: 'javelin/javelin.bin', out: 'javelin/javelin.bin', read: readBaked, budget: 12000 }, // UVs carry its hull textures
  { name: 'kestrel', src: 'kestrel/kestrel.bin', out: 'kestrel/kestrel.bin', read: readBaked, budget: 14000 }, // UVs carry its hull textures
  { name: 'wasp', src: 'wasp/wasp.bin', out: 'wasp/wasp.bin', read: readBaked, budget: 14000 }, // UVs carry its hull textures
  { name: 'anvil', src: 'anvil/anvil.bin', out: 'anvil/anvil.bin', read: readBaked, budget: 16000 }, // UVs carry its hull textures
  { name: 'bulwark', src: 'bulwark/bulwark.bin', out: 'bulwark/bulwark.bin', read: readBaked, budget: 18000 }, // UVs carry its hull textures
  { name: 'wayfarer', src: 'wayfarer/wayfarer.bin', out: 'wayfarer/wayfarer.bin', read: readBaked, budget: 18000 }, // UVs carry its hull textures
  { name: 'medic', src: 'medic/medic.bin', out: 'medic/medic.bin', read: readBaked, budget: 24000 }, // UVs carry its hull textures; one per game, so a larger budget keeps the bay lettering
  { name: 'lancer', src: 'lancer/lancer.bin', out: 'lancer/lancer.bin', read: readBaked, budget: 56000 }, // UVs carry its hull textures. Above what it has, so nothing is merged: that would swallow its windows
  { name: 'cutter', src: 'cutter/cutter.bin', out: 'cutter/cutter.bin', read: readBaked, budget: 56000 }, // as the Lancer
  { name: 'warden', src: 'warden/warden.bin', out: 'warden/warden.bin', read: readBaked, budget: 90000 }, // as the Lancer
  { name: 'marauder', src: 'marauder/marauder.bin', out: 'marauder/marauder.bin', read: readBaked, budget: 56000 }, // as the Lancer
  { name: 'bastion', src: 'bastion/bastion.bin', out: 'bastion/bastion.bin', read: readBaked, budget: 130000 }, // as the Lancer; a flagship, one to a fleet
  { name: 'tyrant', src: 'tyrant/tyrant.bin', out: 'tyrant/tyrant.bin', read: readBaked, budget: 130000 }, // as the Bastion
  // hangar droids (not ships): fixed materials only, so no UVs; moving parts are separate named groups (bake-glb --parts).
  // Several share the screen on a phone, so a few thousand triangles each.
  { name: 'tinker', src: 'droids/tinker/tinker.bin', out: 'droids/tinker/tinker.bin', read: readBaked, budget: 4500, keep: { uv: false } },
  { name: 'mule', src: 'droids/mule/mule.bin', out: 'droids/mule/mule.bin', read: readBaked, budget: 5000, keep: { uv: false } },
  { name: 'mender', src: 'droids/mender/mender.bin', out: 'droids/mender/mender.bin', read: readBaked, budget: 4000, keep: { uv: false } },
];
const only = process.argv.slice(2); // optional model names, e.g. `pack-models.mjs javelin`
for (const j of jobs) {
  if (only.length && !only.includes(j.name)) continue;
  const src = join(ASSETS, j.src);
  if (!existsSync(src)) { console.log(`${j.name}: ${j.src} missing, skipped`); continue; }
  const buf = readFileSync(src);
  const groups = j.read(buf).map((g) => ({ ...g, uv: j.keep?.uv === false ? null : g.uv, nrm: j.keep?.normals === false ? null : g.nrm }));
  const t0 = groups.reduce((s, g) => s + g.idx.length / 3, 0);
  const simple = simplify(groups, j.budget);
  const t1 = simple.reduce((s, g) => s + g.idx.length / 3, 0);
  const bytes = write(join(ASSETS, j.out), simple, j.keep);
  console.log(`${j.name.padEnd(9)} ${String(t0).padStart(6)} → ${String(t1).padStart(6)} triangles   ${(buf.length / 1024) | 0} KB → ${(bytes / 1024) | 0} KB`);
}
