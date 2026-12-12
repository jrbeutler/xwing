// Generate a ship's hull textures from its Sculta-exported GLB (no dependencies beyond Node).
//
//   node apps/web/scripts/gen-hull-textures.mjs <ship> <ship.glb> <outDir> [--size 1024] [--preview preview.glb]
//
// <ship> picks the per-ship settings in SHIPS below (engine scorch, where the paint wears): javelin, kestrel, wasp.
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
const SHIPS = {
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
const I = prim.indices !== undefined ? accessor(prim.indices) : Float64Array.from({ length: P.length / 3 }, (_, i) => i);

// ---------- rasterise: texel -> model-space position + normal ----------
const pos = new Float32Array(W * H * 3), nrm = new Float32Array(W * H * 3), filled = new Uint8Array(W * H);
for (let t = 0; t < I.length; t += 3) {
  const ids = [I[t], I[t + 1], I[t + 2]];
  const px = ids.map((i) => UV[i * 2] * W - 0.5), py = ids.map((i) => UV[i * 2 + 1] * H - 0.5);
  const area = (px[1] - px[0]) * (py[2] - py[0]) - (px[2] - px[0]) * (py[1] - py[0]);
  if (Math.abs(area) < 1e-12) continue;
  const x0 = Math.max(0, Math.floor(Math.min(...px)) - 1), x1 = Math.min(W - 1, Math.ceil(Math.max(...px)) + 1);
  const y0 = Math.max(0, Math.floor(Math.min(...py)) - 1), y1 = Math.min(H - 1, Math.ceil(Math.max(...py)) + 1);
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
    filled[y * W + x] = 1;
  }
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

const ROW = 0.55, COL = 0.7, GROOVE = 0.014;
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

const shade = new Float32Array(W * H), metal = new Float32Array(W * H), rough = new Float32Array(W * H), metalness = new Float32Array(W * H);
const outN = new Float32Array(W * H * 3);
for (let i = 0; i < W * H; i++) {
  if (!filled[i]) continue;
  const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
  let nx = nrm[i * 3], ny = nrm[i * 3 + 1], nz = nrm[i * 3 + 2];
  const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;

  const p = panel(x, z);
  const groove = 1 - smooth(0, GROOVE, p.d);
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
  shade[i] = s;
  metal[i] = chip * (1 - scorch);
  rough[i] = Math.min(1, 0.38 + (p.id - 0.5) * 0.1 + 0.18 * grime + 0.25 * groove + 0.35 * scorch - 0.15 * metal[i]);
  metalness[i] = 0.25 + 0.65 * metal[i];

  // perturb the normal by the gradient of the height field, projected onto the surface
  const eps = 0.004, k = 0.006;
  const gx = (height(x + eps, y, z) - height(x - eps, y, z)) / (2 * eps);
  const gy = (height(x, y + eps, z) - height(x, y - eps, z)) / (2 * eps);
  const gz = (height(x, y, z + eps) - height(x, y, z - eps)) / (2 * eps);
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
dilate([{ data: shade, stride: 1 }, { data: metal, stride: 1 }, { data: rough, stride: 1 }, { data: metalness, stride: 1 }, { data: outN, stride: 3 }]);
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
  [`${ship}_hull_accent`]: png(1, (i) => [1 - metal[i]]),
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
  const base = png(3, (i) => team.map((c, k) => (c + (bare[k] - c) * metal[i]) * shade[i]));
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
