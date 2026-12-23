// Generate a ship's hull textures from its Sculta-exported GLB (no dependencies beyond Node).
//
//   node apps/web/scripts/gen-hull-textures.mjs <ship> <ship.glb> <outDir> [--size 1024] [--preview preview.glb]
//
// <ship> picks the per-ship settings in SHIPS below (engine scorch, where the paint wears): javelin, kestrel, wasp, anvil, bulwark, wayfarer, medic, lancer, cutter, warden, marauder, bastion, tyrant.
//
// The "hull" primitive must carry TEXCOORD_0 (Sculta `unwrap()`). Every texel of the UV atlas is mapped
// back to its 3D point on the hull, and the surface detail is computed procedurally in model space, so
// panel lines run straight across UV seams. Model space is glTF: +X nose, +Y up, Z across the wings.
//
// Outputs (in outDir), matching teamPaint() in shipAsset.ts:
//   <ship>_hull_detail.png  greyscale shading (seams, plates, grime, scorch) — the material's `map`
//   <ship>_hull_accent.png  greyscale paint coverage: 1 = team colour, 0 = bare silver (chips, worn edges)
//   <ship>_hull_orm.png     R = 1, G = roughness, B = metalness (three.js / glTF channel convention)
//   <ship>_hull_normal.png  object-space normals (THREE.ObjectSpaceNormalMap)
// With --preview, also writes a copy of the GLB with blue-team textures embedded on the hull, for viewers.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { join } from 'node:path';

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : def; };
const [ship, src, outDir] = args.filter((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));

// Per-ship settings, in glTF model space (+X nose, +Y up, Z across the wings; mirrored, so only |Z| matters).
//   engines   nozzle-side points the exhaust scorch spreads from
//   rim       paint wears off the wing's thin rim: side-facing faces within `y` (fade from..to) of the wing
//             plane, outboard of `out` (fade from..to) across the wings or past `noseX` toward the nose
//   noWear    1 where the rim rule should not apply (e.g. round engine nacelles out on the wing)
//   dark      0..1 extra darkening (e.g. the walls inside an intake mouth)
// Optional (the Bulwark uses them; ships without them are unchanged):
//   paint       (x,y,z) → 1 for team paint, 0 for an unpainted gunmetal zone (two-tone ships)
//   gunmetal    shade multiplier for that unpainted zone (default 0.45)
//   heightShade [y0, y1, low]: surfaces darken toward `low` below y0, full brightness above y1
//   ao          { radius, rays, strength }: bake ambient occlusion by ray casting against every mesh in the GLB
//   white       (x,y,z) → 1 for white paint inside a painted zone: no team colour (accent 0), not metallic, chips still
//               show bare metal (the medic ship: a white hospital ship with team colour only on the nose and drive)
//   vertexPaint take the paint zones from the hull's vertex colours instead of `paint` and `white`: red 1 = team colour,
//               0 = bare silver; green 1 = gunmetal (the Lancer, painted plate by plate in Blender). Blue and alpha are
//               the distance along and across each plate (÷ 16), so its panel lines follow the plate, not a straight grid
//   satin       the bare gunmetal zone is dull instead of polished (for ships that are mostly bare: polished plates glitter)
//   groove      width of the panel seams (default 0.014)
const SHIPS = {
  // Lancer Corvette (fleet battles): a silver capital ship with team colour on the plates that carry it. Scorch spreads
  // from the two nacelle nozzles and the pair on the stern.
  lancer: {
    engines: [[-9.5, 0, 3.04], [-9.5, 0, -3.04], [-9.5, 0.12, 0.8], [-9.5, 0.12, -0.8]],
    rim: { y: [100, 101], out: [100, 101], noseX: 100 }, // no rim wear: the plates' own edges show the structure
    vertexPaint: true,
    groove: 0.016,
    gunmetal: 0.5,
    heightShade: [-2.0, 0.6, 0.72],
    ao: { radius: 0.7, rays: 48, strength: 0.62 },
  },
  // Cutter Raider (fleet battles): bare gunmetal scales with blocks of team colour and honed silver claws. Scorch from
  // the big stern engine and the two outriggers.
  cutter: {
    engines: [[-8.4, 0.1, 0], [-8.4, 0.1, 0.5], [-8.4, 0.1, -0.5], [-8.4, -0.42, 2.44], [-8.4, -0.42, -2.44]],
    rim: { y: [100, 101], out: [100, 101], noseX: 100 },
    vertexPaint: true,
    groove: 0.016,
    gunmetal: 0.46,
    satin: true,
    heightShade: [-1.8, 0.8, 0.74],
    ao: { radius: 0.7, rays: 48, strength: 0.62 },
  },
  // Warden Frigate (fleet battles): silver like the Lancer, team colour on the twin bows, the bridge and the stern.
  // Scorch from the four stern engines.
  warden: {
    engines: [[-15.4, 0.3, 3.38], [-15.4, 0.3, -3.38], [-15.4, -0.86, 3.38], [-15.4, -0.86, -3.38]],
    rim: { y: [100, 101], out: [100, 101], noseX: 100 },
    vertexPaint: true,
    groove: 0.02,
    gunmetal: 0.5,
    heightShade: [-2.6, 0.6, 0.72],
    ao: { radius: 0.9, rays: 48, strength: 0.62 },
  },
  // Marauder Gunship (fleet battles): gunmetal like the Cutter, with a honed silver striking face, team bands on the head and
  // the stern, and a few salvaged plates that don't match. Scorch from the three stern engines.
  marauder: {
    engines: [[-13.2, 0.72, 0], [-13.2, -0.42, 1.52], [-13.2, -0.42, -1.52]],
    rim: { y: [100, 101], out: [100, 101], noseX: 100 },
    vertexPaint: true,
    groove: 0.02,
    gunmetal: 0.46,
    satin: true,
    heightShade: [-2.2, 1.0, 0.74],
    ao: { radius: 0.8, rays: 48, strength: 0.62 },
  },
  // Bastion Cruiser (fleet battles): silver, team colour on the spearhead bow, the ring's beam, the gun platforms, the crown
  // and the stern quarters. Scorch from the three stern engines.
  bastion: {
    engines: [[-23.2, 0.1, 0], [-23.2, 0, 2.34], [-23.2, 0, -2.34]],
    rim: { y: [100, 101], out: [100, 101], noseX: 100 },
    vertexPaint: true,
    groove: 0.024,
    gunmetal: 0.5,
    heightShade: [-3.4, 0.6, 0.72],
    ao: { radius: 1.0, rays: 48, strength: 0.62 },
  },
  // Tyrant Dreadnought (fleet battles): gunmetal like the Cutter; silver snout, teeth and horns, team colour on the frill, a
  // muzzle stripe, the shells and the stern. Scorch from the five engines.
  tyrant: {
    engines: [[-24.0, 0.16, 0], [-24.0, -0.1, 2.72], [-24.0, -0.1, -2.72], [-22.0, -0.3, 5.74], [-22.0, -0.3, -5.74]],
    rim: { y: [100, 101], out: [100, 101], noseX: 100 },
    vertexPaint: true,
    groove: 0.026,
    gunmetal: 0.46,
    satin: true,
    heightShade: [-3.4, 1.2, 0.74],
    ao: { radius: 1.0, rays: 48, strength: 0.62 },
  },
  // Medevac Tender (the campaign's medic ship): command section forward on a braced neck, the hospital section, a
  // drive-through rescue bay, four canted engines aft. White on the hospital and bay sections, team colour on the nose
  // and the drive section, bare gunmetal on the neck. No rim wear (no thin wings); scorch spreads from the four nozzles.
  medic: {
    engines: [[-8.3, 0.43, 0.66], [-8.3, 0.43, -0.66], [-8.3, -0.31, 0.89], [-8.3, -0.31, -0.89]],
    rim: { y: [100, 101], out: [100, 101], noseX: 100 }, // the band never reaches the hull: no rim wear
    paint: (x) => (x > 3.29 && x < 4.71 ? 0 : 1),     // the neck between the command and hospital sections is bare gunmetal
    gunmetal: 0.6,
    white: (x) => (x > -6.36 && x < 6.86 ? 1 : 0),    // white from the drive section forward to the canopy
    heightShade: [-1.1, 1.0, 0.8],
    ao: { radius: 0.9, rays: 40, strength: 0.8 },
  },
  // Bulwark gunship: beaked fuselage with a raised command bridge, angled wings down to two gun pods hung below it, one
  // engine per pod. Scorch spreads forward from the two nozzles; paint wears on the beak tip and the sponson prows; dark
  // missile bores in the beak and the loading-ramp recess in the tail.
  bulwark: {
    engines: [[-4.65, -0.88, 2.6], [-4.65, -0.88, -2.6]],
    rim: { y: [0.45, 0.6], out: [7.4, 7.8], noseX: 0 },
    dark: (x, y, z) => (x > 6.0 && x < 7.1 && Math.hypot(y + 0.1, Math.abs(z) - 0.2) < 0.12 ? 0.6
      : x < -4.25 && Math.abs(z) < 0.42 && y > -0.33 && y < 0.28 ? 0.3 : 0),
    // two-tone: 1 = team paint (the sponsons, their tail blades and the bridge), 0 = dark gunmetal (fuselage and wings)
    paint: (x, y, z) => (Math.abs(z) > 1.85 || (y > 0.86 && Math.abs(z) < 0.9 && x > -1.6 && x < 3.9) ? 1 : 0),
    gunmetal: 0.75,          // shade multiplier for the unpainted gunmetal zone
    heightShade: [-1.6, 1.4, 0.74], // y range (model space) and the shade at the bottom of it: low surfaces darker
    ao: { radius: 1.0, rays: 48, strength: 0.85 },
  },
  // Wayfarer light freighter, built as a troop-carrying light cruiser: a long lifting body, wide at the stern, with a
  // tapering bridge tower and a foredeck turret, two engine sponsons blended into the aft flanks, a booster on the stern, downswept stabilizers.
  // Two-tone: team paint above the chines, bare gunmetal on the belly and the stabilizers. Paint wears on the prow;
  // scorch spreads from the three nozzles; the missile and torpedo bores are dark.
  wayfarer: {
    engines: [[-5.15, -0.08, 2.2], [-5.15, -0.08, -2.2], [-5.05, 0.66, 0]],
    rim: { y: [100, 101], out: [100, 101], noseX: 6.0 },
    dark: (x, y, z) => (x > 4.9 && x < 5.7 && ((Math.abs(Math.abs(z) - 0.68) < 0.16 && Math.abs(y + 0.08) < 0.14) || (Math.abs(z) < 0.22 && Math.abs(y + 0.38) < 0.11)) ? 0.6 : 0),
    paint: (x, y, z) => (y < -0.42 || Math.abs(z) > 2.85 ? 0 : 1),
    gunmetal: 0.72,
    heightShade: [-1.0, 1.2, 0.78],
    ao: { radius: 1.0, rays: 48, strength: 0.85 },
  },
  javelin: {
    engines: [[-2.45, 0.05, 0]],
    rim: { y: [0.2, 0.26], out: [0.9, 1.2], noseX: 2.2 },
  },
  kestrel: {
    engines: [[-2.3, 0.05, 2.1], [-2.3, 0.05, -2.1]],
    rim: { y: [0.34, 0.4], out: [1.1, 1.4], noseX: 2.6 },
    noWear: (x, y, z) => (x > -2.2 && x < 0.35 && Math.hypot(y - 0.05, Math.abs(z) - 2.1) < 0.62 ? 1 : 0),
    dark: (x, y, z) => (x > -0.3 && x < 0.2 && Math.hypot((y - 0.05) / 0.9, Math.abs(z) - 2.1) < 0.29 ? 0.75 : 0),
  },
  // Wasp interceptor: a stingray planform, the rounded leading edge running from the nose to the wingtips, the
  // trailing edge cut forward to the wing roots; the cockpit at the back over twin engine nacelles; wingtips droop.
  // Paint wears along the wings' rims and the nose.
  wasp: {
    engines: [[-2.45, 0.02, 0.95], [-2.45, 0.02, -0.95]],
    rim: { y: [0.45, 0.55], out: [1.15, 1.4], noseX: 2.4 }, // the wingtips droop, so the band reaches down to them
  },
  // Anvil bomber: two-prong "tuning fork"; paint wears along the prongs' outer edges and tips, not the rear block.
  anvil: {
    engines: [[-4.75, 0.11, 0.75], [-4.75, 0.11, -0.75]],
    rim: { y: [0.34, 0.42], out: [1.1, 1.45], noseX: 5.2 },
    noWear: (x) => (x < 0.6 ? 1 : 0),
    dark: (x, y, z) => (x > 0.55 && x < 1.6 && Math.abs(z) < 0.92 && Math.abs(y) < 0.38 ? 0.25 : 0), // fork crotch wall
  },
};
const cfg = SHIPS[ship];
if (!cfg || !src || !outDir) {
  console.error(`usage: node gen-hull-textures.mjs <${Object.keys(SHIPS).join('|')}> <in.glb> <outDir> [--size 1024] [--preview out.glb]`);
  process.exit(1);
}
const W = Number(opt('size', 1024)), H = W;
const PREVIEW = opt('preview', null);

// ---------- read GLB ----------
const glb = readFileSync(src);
if (glb.readUInt32LE(0) !== 0x46546c67) throw new Error('not a GLB');
const jsonLen = glb.readUInt32LE(12);
const gltf = JSON.parse(glb.toString('utf8', 20, 20 + jsonLen));
const binStart = 20 + jsonLen + 8, binLen = glb.readUInt32LE(20 + jsonLen);
const accessor = (i) => {
  const a = gltf.accessors[i], bv = gltf.bufferViews[a.bufferView];
  const n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
  const size = { 5126: 4, 5125: 4, 5123: 2, 5121: 1 }[a.componentType];
  const stride = bv.byteStride ?? n * size, base = binStart + (bv.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const out = new Float64Array(a.count * n);
  for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) {
    const off = base + k * stride + c * size;
    out[k * n + c] = a.componentType === 5126 ? glb.readFloatLE(off) : a.componentType === 5125 ? glb.readUInt32LE(off) : a.componentType === 5123 ? glb.readUInt16LE(off) : glb[off];
  }
  return out;
};
const hullMat = gltf.materials.findIndex((m) => m.name === 'hull');
const prim = gltf.meshes.flatMap((m) => m.primitives).find((p) => p.material === hullMat);
if (!prim?.attributes.TEXCOORD_0) throw new Error('hull primitive has no UVs: unwrap() it in the Sculta script');
const P = accessor(prim.attributes.POSITION), N = accessor(prim.attributes.NORMAL), UV = accessor(prim.attributes.TEXCOORD_0);
const VC = cfg.vertexPaint ? accessor(prim.attributes.COLOR_0) : null; // paint zones, per vertex
if (VC && gltf.accessors[prim.attributes.COLOR_0].componentType !== 5126) { const top = { 5123: 65535, 5121: 255 }[gltf.accessors[prim.attributes.COLOR_0].componentType]; VC.forEach((v, i) => { VC[i] = v / top; }); }
const vcN = VC ? VC.length / (P.length / 3) : 0;
const I = prim.indices !== undefined ? accessor(prim.indices) : Float64Array.from({ length: P.length / 3 }, (_, i) => i);

// ---------- rasterise: texel -> model-space position + normal ----------
const pos = new Float32Array(W * H * 3), nrm = new Float32Array(W * H * 3), filled = new Uint8Array(W * H);
const zoneTeam = new Float32Array(W * H).fill(1), zoneBare = new Float32Array(W * H);
const along = new Float32Array(VC ? W * H * 8 : 0); // per texel: plate coordinates s, t, then their gradients in model space
for (let t = 0; t < I.length; t += 3) {
  const ids = [I[t], I[t + 1], I[t + 2]];
  const px = ids.map((i) => UV[i * 2] * W - 0.5), py = ids.map((i) => UV[i * 2 + 1] * H - 0.5);
  const area = (px[1] - px[0]) * (py[2] - py[0]) - (px[2] - px[0]) * (py[1] - py[0]);
  if (Math.abs(area) < 1e-12) continue;
  const x0 = Math.max(0, Math.floor(Math.min(...px)) - 1), x1 = Math.min(W - 1, Math.ceil(Math.max(...px)) + 1);
  const y0 = Math.max(0, Math.floor(Math.min(...py)) - 1), y1 = Math.min(H - 1, Math.ceil(Math.max(...py)) + 1);
  let grad = null;
  if (VC) { // gradients of the plate coordinates over this triangle
    const at = (k, a) => P[ids[k] * 3 + a], st = (k, c) => VC[ids[k] * vcN + 2 + c] * 16;
    const e1 = [0, 1, 2].map((a) => at(1, a) - at(0, a)), e2 = [0, 1, 2].map((a) => at(2, a) - at(0, a));
    const a11 = e1.reduce((q, v) => q + v * v, 0), a22 = e2.reduce((q, v) => q + v * v, 0), a12 = e1.reduce((q, v, a) => q + v * e2[a], 0);
    const det = a11 * a22 - a12 * a12;
    grad = [0, 1].flatMap((c) => {
      const d1 = st(1, c) - st(0, c), d2 = st(2, c) - st(0, c);
      const p = det > 1e-14 ? (d1 * a22 - d2 * a12) / det : 0, q = det > 1e-14 ? (d2 * a11 - d1 * a12) / det : 0;
      return e1.map((v, a) => p * v + q * e2[a]);
    });
  }
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const w0 = ((px[1] - x) * (py[2] - y) - (px[2] - x) * (py[1] - y)) / area;
    const w1 = ((px[2] - x) * (py[0] - y) - (px[0] - x) * (py[2] - y)) / area;
    const w2 = 1 - w0 - w1;
    const e = -0.02; // a hair of overlap so shared edges leave no cracks
    if (w0 < e || w1 < e || w2 < e) continue;
    const o = (y * W + x) * 3, ws = [w0, w1, w2];
    for (let c = 0; c < 3; c++) {
      pos[o + c] = ws.reduce((s, w, k) => s + w * P[ids[k] * 3 + c], 0);
      nrm[o + c] = ws.reduce((s, w, k) => s + w * N[ids[k] * 3 + c], 0);
    }
    if (VC) { zoneTeam[y * W + x] = VC[ids[0] * vcN]; zoneBare[y * W + x] = VC[ids[0] * vcN + 1];
      const q = (y * W + x) * 8;
      for (let c = 0; c < 2; c++) along[q + c] = ws.reduce((v, w, k) => v + w * VC[ids[k] * vcN + 2 + c], 0) * 16;
      along.set(grad, q + 2);
    }
    filled[y * W + x] = 1;
  }
}

// ---------- ambient occlusion: rays from each texel against every mesh in the scene ----------
const ao = new Float32Array(W * H).fill(1);
if (cfg.ao) {
  const tris = [];
  for (const mesh of gltf.meshes) for (const pr of mesh.primitives) {
    if (gltf.materials[pr.material]?.name === 'field') continue; // force fields are see-through: they cast no occlusion
    const PP = accessor(pr.attributes.POSITION);
    const II = pr.indices !== undefined ? accessor(pr.indices) : Float64Array.from({ length: PP.length / 3 }, (_, i) => i);
    for (let t = 0; t < II.length; t += 3) tris.push([II[t], II[t + 1], II[t + 2]].map((i) => [PP[i * 3], PP[i * 3 + 1], PP[i * 3 + 2]]));
  }
  // BVH over triangles (median split)
  const T = tris.length, tb = new Float32Array(T * 9);
  tris.forEach((t, i) => t.forEach((v, k) => { tb[i * 9 + k * 3] = v[0]; tb[i * 9 + k * 3 + 1] = v[1]; tb[i * 9 + k * 3 + 2] = v[2]; }));
  const order = Array.from({ length: T }, (_, i) => i);
  const cent = (i, a) => (tb[i * 9 + a] + tb[i * 9 + 3 + a] + tb[i * 9 + 6 + a]) / 3;
  const nodes = [];
  function build(lo, hi) {
    const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (let k = lo; k < hi; k++) for (let v = 0; v < 3; v++) for (let a = 0; a < 3; a++) {
      const c = tb[order[k] * 9 + v * 3 + a]; if (c < mn[a]) mn[a] = c; if (c > mx[a]) mx[a] = c;
    }
    const id = nodes.length; nodes.push({ mn, mx, lo, hi, l: -1, r: -1 });
    if (hi - lo > 6) {
      const ax = [0, 1, 2].reduce((b, a) => (mx[a] - mn[a] > mx[b] - mn[b] ? a : b), 0);
      const part = order.slice(lo, hi).sort((p, q) => cent(p, ax) - cent(q, ax));
      for (let k = lo; k < hi; k++) order[k] = part[k - lo];
      const mid = (lo + hi) >> 1;
      nodes[id].l = build(lo, mid); nodes[id].r = build(mid, hi);
    }
    return id;
  }
  build(0, T);
  const stack = new Int32Array(128);
  function hit(ox, oy, oz, dx, dy, dz, tmax) {
    const ix = 1 / dx, iy = 1 / dy, iz = 1 / dz;
    let sp = 0; stack[sp++] = 0;
    while (sp) {
      const n = nodes[stack[--sp]];
      let t0 = ((ix >= 0 ? n.mn[0] : n.mx[0]) - ox) * ix, t1 = ((ix >= 0 ? n.mx[0] : n.mn[0]) - ox) * ix;
      const ty0 = ((iy >= 0 ? n.mn[1] : n.mx[1]) - oy) * iy, ty1 = ((iy >= 0 ? n.mx[1] : n.mn[1]) - oy) * iy;
      if (ty0 > t0) t0 = ty0; if (ty1 < t1) t1 = ty1;
      const tz0 = ((iz >= 0 ? n.mn[2] : n.mx[2]) - oz) * iz, tz1 = ((iz >= 0 ? n.mx[2] : n.mn[2]) - oz) * iz;
      if (tz0 > t0) t0 = tz0; if (tz1 < t1) t1 = tz1;
      if (t0 > t1 || t1 < 0 || t0 > tmax) continue;
      if (n.l < 0) {
        for (let k = n.lo; k < n.hi; k++) {
          const o = order[k] * 9;
          const e1x = tb[o + 3] - tb[o], e1y = tb[o + 4] - tb[o + 1], e1z = tb[o + 5] - tb[o + 2];
          const e2x = tb[o + 6] - tb[o], e2y = tb[o + 7] - tb[o + 1], e2z = tb[o + 8] - tb[o + 2];
          const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x;
          const det = e1x * px + e1y * py + e1z * pz; if (Math.abs(det) < 1e-12) continue;
          const inv = 1 / det, sx = ox - tb[o], sy = oy - tb[o + 1], sz = oz - tb[o + 2];
          const u = (sx * px + sy * py + sz * pz) * inv; if (u < 0 || u > 1) continue;
          const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
          const v = (dx * qx + dy * qy + dz * qz) * inv; if (v < 0 || u + v > 1) continue;
          const t = (e2x * qx + e2y * qy + e2z * qz) * inv; if (t > 1e-4 && t < tmax) return true;
        }
      } else { stack[sp++] = n.l; stack[sp++] = n.r; }
    }
    return false;
  }
  const { radius, rays, strength } = cfg.ao, STEP = 2; // trace every 2nd texel, fill the rest from its block
  const raw = new Float32Array(W * H).fill(-1);
  for (let y = 0; y < H; y += STEP) for (let x = 0; x < W; x += STEP) {
    let i = -1; // first filled texel in the 2x2 block
    for (let dy = 0; dy < STEP && i < 0; dy++) for (let dx = 0; dx < STEP && i < 0; dx++) if (filled[(y + dy) * W + x + dx]) i = (y + dy) * W + x + dx;
    if (i < 0) continue;
    let nx = nrm[i * 3], ny = nrm[i * 3 + 1], nz = nrm[i * 3 + 2]; const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
    const tx0 = Math.abs(nx) < 0.9 ? [0, -nz, ny] : [nz, 0, -nx]; const tl = Math.hypot(...tx0); const tx = tx0.map((c) => c / tl);
    const bx = [ny * tx[2] - nz * tx[1], nz * tx[0] - nx * tx[2], nx * tx[1] - ny * tx[0]];
    const ox = pos[i * 3] + nx * 0.006, oy = pos[i * 3 + 1] + ny * 0.006, oz = pos[i * 3 + 2] + nz * 0.006;
    let occ = 0; const rot = (Math.sin(x * 12.9898 + y * 78.233) * 43758.5453 % 1 + 1) * 6.2832;
    for (let r = 0; r < rays; r++) { // cosine-weighted, stratified spiral
      const u1 = (r + 0.5) / rays, phi = r * 2.39996 + rot, sr = Math.sqrt(u1), h = Math.sqrt(1 - u1);
      const a = sr * Math.cos(phi), b = sr * Math.sin(phi);
      const dx = tx[0] * a + bx[0] * b + nx * h, dy = tx[1] * a + bx[1] * b + ny * h, dz = tx[2] * a + bx[2] * b + nz * h;
      if (hit(ox, oy, oz, dx, dy, dz, radius)) occ++;
    }
    const v = 1 - strength * occ / rays;
    for (let dy = 0; dy < STEP; dy++) for (let dx = 0; dx < STEP; dx++) raw[(y + dy) * W + x + dx] = v;
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { // 5x5 blur within islands to hide ray noise
    const i = y * W + x; if (!filled[i]) continue;
    let s = 0, n = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
      const v = raw[yy * W + xx]; if (v >= 0 && filled[yy * W + xx]) { s += v; n++; }
    }
    ao[i] = n ? s / n : 1;
  }
  console.log(`ao: ${T} occluder triangles, ${rays} rays/texel`);
}

// ---------- procedural detail (model units: the ship is ~6 wide) ----------
const fract = (x) => x - Math.floor(x);
const hash3 = (x, y, z) => fract(Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453);
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function noise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const u = smooth(0, 1, x - xi), v = smooth(0, 1, y - yi), w = smooth(0, 1, z - zi);
  const l = (a, b, t) => a + (b - a) * t;
  const h = (dx, dy, dz) => hash3(xi + dx, yi + dy, zi + dz);
  return l(l(l(h(0, 0, 0), h(1, 0, 0), u), l(h(0, 1, 0), h(1, 1, 0), u), v), l(l(h(0, 0, 1), h(1, 0, 1), u), l(h(0, 1, 1), h(1, 1, 1), u), v), w);
}
const fbm = (x, y, z, oct = 4) => { let s = 0, a = 0.5, f = 1; for (let i = 0; i < oct; i++) { s += a * noise(x * f, y * f, z * f); f *= 2.03; a *= 0.5; } return s / (1 - 0.5 ** oct); };

const ROW = 0.55, COL = 0.7, GROOVE = cfg.groove ?? 0.014;
/** Panel layout in plan view (X fore-aft, |Z| across, mirrored left/right): staggered rows of plates. */
function panel(x, z) {
  const az = Math.abs(z);
  const row = Math.floor(az / ROW), rz = az - row * ROW;
  const xo = x + hash3(row, 3, 7) * COL, col = Math.floor(xo / COL), rx = xo - col * COL;
  const dz = Math.min(rz, ROW - rz), dx = Math.min(rx, COL - rx);
  // fasteners: small studs just inside each plate corner
  const cx = Math.min(rx, COL - rx), cz = Math.min(rz, ROW - rz);
  const stud = Math.hypot(cx - 0.045, cz - 0.045);
  return { d: Math.min(dz, dx), id: hash3(row, col, 1), stud };
}
/** Surface height: seams are recessed grooves, fasteners are small raised studs. */
function height(x, y, z) {
  const p = panel(x, z);
  return -(1 - smooth(0, GROOVE, p.d)) + 0.6 * (1 - smooth(0.006, 0.014, p.stud));
}

/** The same on a ship that carries plate coordinates: fine panels laid out along each armour plate. */
function platePanel(s, t) {
  const row = Math.floor(t / 0.31), rt = t - row * 0.31;
  const len = 0.42 + 0.3 * hash3(row, 5, 2), so = s + hash3(row, 3, 7) * len, col = Math.floor(so / len), rs = so - col * len;
  const dt = Math.min(rt, 0.31 - rt), ds = Math.min(rs, len - rs);
  return { d: Math.min(dt, ds), id: hash3(row, col, 1), stud: Math.hypot(ds - 0.05, dt - 0.05) };
}
const relief = (p) => -(1 - smooth(0, GROOVE, p.d)) + 0.6 * (1 - smooth(0.006, 0.014, p.stud));

const shade = new Float32Array(W * H), metal = new Float32Array(W * H), rough = new Float32Array(W * H), metalness = new Float32Array(W * H);
const accent = new Float32Array(W * H); // 1 = team colour, 0 = silver (bare metal, or white paint)
const outN = new Float32Array(W * H * 3);
for (let i = 0; i < W * H; i++) {
  if (!filled[i]) continue;
  const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
  let nx = nrm[i * 3], ny = nrm[i * 3 + 1], nz = nrm[i * 3 + 2];
  const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;

  const ps = VC ? along[i * 8] : 0, pt = VC ? along[i * 8 + 1] : 0;
  const p = VC ? platePanel(ps, pt) : panel(x, z);
  const groove = (VC ? 0.6 : 1) * (1 - smooth(0, GROOVE, p.d));
  const grime = fbm(x * 2.2, y * 2.2, z * 2.2);
  const streak = fbm(x * 0.7, y * 5, z * 9, 3); // stretched fore-aft: dirt dragged back along the hull
  const near = Math.min(...cfg.engines.map((e) => Math.hypot(x - e[0], y - e[1], z - e[2])));
  const scorch = smooth(1.15, 0.25, near) * (0.55 + 0.45 * fbm(x * 6, y * 6, z * 6));
  // worn edges: only the wing's thin rim (side-facing, at wing height, outboard of the body),
  // plus rare chips along plate seams where maintenance crews pry panels open
  const R = cfg.rim;
  const rim = (1 - smooth(0.3, 0.6, Math.abs(ny))) * (1 - smooth(R.y[0], R.y[1], Math.abs(y))) * smooth(R.out[0], R.out[1], Math.abs(z) + Math.max(0, x - R.noseX))
    * (1 - (cfg.noWear?.(x, y, z) ?? 0));
  const chipNoise = fbm(x * 13, y * 13, z * 13, 3);
  const chip = Math.max(rim * smooth(0.5, 0.6, chipNoise), (1 - smooth(0.02, 0.05, p.d)) * smooth(0.74, 0.8, chipNoise));

  let s = 0.92 + (p.id - 0.5) * 0.08;      // each plate a slightly different paint batch
  s *= 1 - 0.14 * grime * grime;           // general grime
  s *= 1 - 0.08 * smooth(0.45, 0.8, streak);
  s *= 1 - 0.55 * groove;                  // dark seams
  s *= 1 - 0.75 * scorch;                  // engine scorch
  s *= 1 - (cfg.dark?.(x, y, z) ?? 0);     // shadowed recesses (intake walls)
  s *= ao[i];                              // baked ambient occlusion
  if (cfg.heightShade) { const [h0, h1, lo] = cfg.heightShade; s *= lo + (1 - lo) * smooth(h0, h1, y); }
  const painted = VC ? (zoneBare[i] > 0.5 ? 0 : 1) : cfg.paint ? cfg.paint(x, y, z) : 1;
  if (!painted) s *= cfg.gunmetal ?? 0.45;  // bare gunmetal zone: dark, no team paint
  shade[i] = s;
  metal[i] = painted ? chip * (1 - scorch) : 1;
  accent[i] = painted && (VC ? zoneTeam[i] < 0.5 : cfg.white?.(x, y, z)) ? 0 : 1 - metal[i];
  rough[i] = Math.min(1, 0.38 + (p.id - 0.5) * 0.1 + 0.18 * grime + 0.25 * groove + 0.35 * scorch - 0.15 * metal[i]);
  metalness[i] = 0.25 + 0.65 * metal[i];
  if (cfg.satin && !painted) { rough[i] = Math.min(1, rough[i] + 0.27); metalness[i] = 0.55; }

  // perturb the normal by the gradient of the height field, projected onto the surface
  const eps = 0.004, k = 0.006;
  let gx = (height(x + eps, y, z) - height(x - eps, y, z)) / (2 * eps);
  let gy = (height(x, y + eps, z) - height(x, y - eps, z)) / (2 * eps);
  let gz = (height(x, y, z + eps) - height(x, y, z - eps)) / (2 * eps);
  if (VC) {
    const hs = (relief(platePanel(ps + eps, pt)) - relief(platePanel(ps - eps, pt))) / (2 * eps);
    const ht = (relief(platePanel(ps, pt + eps)) - relief(platePanel(ps, pt - eps))) / (2 * eps);
    [gx, gy, gz] = [0, 1, 2].map((a) => hs * along[i * 8 + 2 + a] + ht * along[i * 8 + 5 + a]);
  }
  const gn = gx * nx + gy * ny + gz * nz;
  let qx = nx - k * (gx - gn * nx), qy = ny - k * (gy - gn * ny), qz = nz - k * (gz - gn * nz);
  const ql = Math.hypot(qx, qy, qz); qx /= ql; qy /= ql; qz /= ql;
  outN[i * 3] = qx; outN[i * 3 + 1] = qy; outN[i * 3 + 2] = qz;
}

// ---------- bleed island edges outward so mipmaps/filtering never sample empty texels ----------
function dilate(chans, passes = 8) {
  const mask = filled.slice();
  for (let pass = 0; pass < passes; pass++) {
    const next = mask.slice();
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (mask[i]) continue;
      let n = 0; const acc = chans.map((c) => new Float32Array(c.stride));
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= W || yy >= H || !mask[yy * W + xx]) continue;
        n++;
        chans.forEach((c, ci) => { for (let s = 0; s < c.stride; s++) acc[ci][s] += c.data[(yy * W + xx) * c.stride + s]; });
      }
      if (!n) continue;
      chans.forEach((c, ci) => { for (let s = 0; s < c.stride; s++) c.data[i * c.stride + s] = acc[ci][s] / n; });
      next[i] = 1;
    }
    mask.set(next);
  }
}
dilate([{ data: shade, stride: 1 }, { data: metal, stride: 1 }, { data: accent, stride: 1 }, { data: rough, stride: 1 }, { data: metalness, stride: 1 }, { data: outN, stride: 3 }]);
for (let i = 0; i < W * H; i++) { // renormalise blended normals; give untouched texels a sane default
  const l = Math.hypot(outN[i * 3], outN[i * 3 + 1], outN[i * 3 + 2]);
  if (l < 1e-6) { outN[i * 3 + 1] = 1; continue; }
  for (let c = 0; c < 3; c++) outN[i * 3 + c] /= l;
}

// ---------- PNG writer ----------
const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const crc32 = (b) => { let c = -1; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]), crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};
function png(channels, pixel) {
  const raw = Buffer.alloc((W * channels + 1) * H);
  for (let y = 0; y < H; y++) {
    raw[y * (W * channels + 1)] = 0;
    for (let x = 0; x < W; x++) {
      const px = pixel(y * W + x);
      for (let c = 0; c < channels; c++) raw[y * (W * channels + 1) + 1 + x * channels + c] = Math.max(0, Math.min(255, Math.round(px[c] * 255)));
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = channels === 3 ? 2 : 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

mkdirSync(outDir, { recursive: true });
const files = {
  [`${ship}_hull_detail`]: png(1, (i) => [shade[i]]),
  [`${ship}_hull_accent`]: png(1, (i) => [accent[i]]),
  [`${ship}_hull_orm`]: png(3, (i) => [1, rough[i], metalness[i]]),
  [`${ship}_hull_normal`]: png(3, (i) => [outN[i * 3] * 0.5 + 0.5, outN[i * 3 + 1] * 0.5 + 0.5, outN[i * 3 + 2] * 0.5 + 0.5]),
};
for (const [name, buf] of Object.entries(files)) {
  writeFileSync(join(outDir, `${name}.png`), buf);
  console.log(`wrote ${name}.png (${(buf.length / 1024).toFixed(0)} KB)`);
}

// ---------- optional preview GLB (blue team) ----------
if (PREVIEW) {
  // Same compositing as teamPaint(): shade × mix(silver, team, accent), with the blue team colour.
  const team = [0x57 / 255, 0xc7 / 255, 0xff / 255], bare = [0xc6 / 255, 0xcc / 255, 0xd5 / 255];
  const base = png(3, (i) => team.map((c, k) => (bare[k] + (c - bare[k]) * accent[i]) * shade[i]));
  const images = [base, files[`${ship}_hull_orm`]];
  const bin = glb.subarray(binStart, binStart + binLen);
  const pad = (b) => Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]);
  let offset = bin.length + ((4 - (bin.length % 4)) % 4);
  const g = structuredClone(gltf);
  g.images = []; g.textures = []; g.samplers = [{ magFilter: 9729, minFilter: 9987 }];
  const parts = [pad(bin)];
  for (const img of images) {
    g.bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: img.length });
    g.images.push({ bufferView: g.bufferViews.length - 1, mimeType: 'image/png' });
    g.textures.push({ source: g.images.length - 1, sampler: 0 });
    parts.push(pad(img)); offset += pad(img).length;
  }
  for (const mesh of g.meshes) for (const pr of mesh.primitives) delete pr.attributes.COLOR_0; // paint zones, not a colour
  const m = g.materials[hullMat];
  m.pbrMetallicRoughness = { baseColorFactor: [1, 1, 1, 1], baseColorTexture: { index: 0 }, metallicRoughnessTexture: { index: 1 }, metallicFactor: 1, roughnessFactor: 1 };
  const newBin = Buffer.concat(parts);
  g.buffers = [{ byteLength: newBin.length }];
  let json = Buffer.from(JSON.stringify(g));
  json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
  const header = Buffer.alloc(12); header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4);
  const jh = Buffer.alloc(8); jh.writeUInt32LE(json.length, 0); jh.writeUInt32LE(0x4e4f534a, 4);
  const bh = Buffer.alloc(8); bh.writeUInt32LE(newBin.length, 0); bh.writeUInt32LE(0x004e4942, 4);
  const out = Buffer.concat([header, jh, json, bh, newBin]);
  out.writeUInt32LE(out.length, 8);
  writeFileSync(PREVIEW, out);
  console.log(`wrote preview ${PREVIEW} (${(out.length / 1024).toFixed(0)} KB)`);
}
