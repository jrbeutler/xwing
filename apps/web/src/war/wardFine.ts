// The med bay in detail: modelled walls, stores and healing beds (tools/ground/kit_med.py) in worn enamel, steel and linen, under clinical light. Loaded only when wanted (ward.ts).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import kit from '../assets/med/kit.glb?url';
import { graphics } from '../graphics';
import { loadScans, part, releaseScans, surface, type Surface } from '../ground/battlefieldScans';
import { loadFine, tailor } from '../ground/soldierFine';

const SCANS = import.meta.glob<string>('../assets/battlefield/paint_*.webp', { eager: true, query: '?url', import: 'default' });
export const load = () => Promise.all([loadScans({ ...SCANS, '../assets/med/kit.glb': kit }), loadFine()]);

let mats: Record<string, THREE.Material> | null = null, cloths: ReturnType<typeof tailor> | undefined;
function palette() {
  if (mats) return mats;
  const s = (tint: number, o: Partial<Surface> = {}) => surface({ scan: 'paint', per: 0.45, tint, sand: 0x6a7276, dust: 0.02, rust: 0, grime: 0.1, wear: 0.06, rough: 0.85, bump: 0.5, metal: 0.25, ...o });
  const lit = (c: number, k: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k) });
  const plain = (color: number, roughness: number, metalness = 0, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...o });
  cloths ??= tailor(0x6a7276);
  const linen = cloths.make({ pic: 'linen', per: 5, lean: 0.5, grain: 0.35, rough: 0.95, metal: 0, dust: 0 }); linen.color.set(0x8ea0a4);
  return (mats = {
    resin: s(0x35434a, { per: 0.3, rough: 0.5, bump: 0.25, grime: 0.22, wear: 0.02 }), enamel: s(0x7d898c), panel: s(0x5d6f74, { rough: 1.1, bump: 0.35 }), teal: s(0x17504f, { wear: 0.12 }), trim2: s(0x23292e, { metal: 1.2, wear: 0.16 }), dark: s(0x0e1216, { rough: 1.1 }),
    steel: s(0x9aa2a6, { per: 0.9, metal: 2.6, rough: 0.6, wear: 0, bump: 0.3 }), bare: s(0x9aa2a6, { metal: 2.6, rough: 0.5, wear: 0 }), bronze: s(0x7c5a26, { per: 0.9, metal: 2.5, rough: 0.7, wear: 0.1 }), linen,
    gasblue: s(0x1d4674), gaswhite: s(0x98a0a0), gasgreen: s(0x1f5c42), cross: s(0x8c1414, { wear: 0.02 }), label: plain(0xc9cbbf, 0.85), rubber: plain(0x15181a, 0.6),
    amber: plain(0x5a2707, 0.12, 0.1, { transparent: true, opacity: 0.88 }), fluid: plain(0xbfe0e4, 0.15, 0, { transparent: true, opacity: 0.55 }), clearhose: plain(0xcfe6ea, 0.2, 0, { transparent: true, opacity: 0.6 }),
    glassy: plain(0x9fc0c6, 0.08, 0.1, { transparent: true, opacity: 0.22, depthWrite: false }), clear: plain(0xbfd8de, 0.04, 0.3, { transparent: true, opacity: 0.1, depthWrite: false }),
    pane: lit(0xe9f6ff, 1.25), lamp: lit(0x45e8c6, 0.75), warm: lit(0xffa75a, 2), led: lit(0x58c8ff, 1), amberled: lit(0xffa53a, 1), greenled: lit(0x59e0a0, 0.9),
  });
}

/** Everything of one surface in one go. */
class Pile {
  private of = new Map<string, THREE.BufferGeometry[]>();
  lay(name: string, x = 0, y = 0, z = 0, turn = 0) {
    const m = new THREE.Matrix4().makeRotationY(turn).setPosition(x, y, z);
    for (const { slot, geo } of part(name)) this.of.set(slot, [...(this.of.get(slot) ?? []), geo.clone().applyMatrix4(m)]);
    return this;
  }
  into(g: THREE.Object3D, throws = true) {
    const k = palette();
    for (const [slot, geos] of this.of) { const o = new THREE.Mesh(mergeGeometries(geos)!, k[slot] ?? k.trim2), n = o.geometry.attributes.position.count; if (slot === 'linen') { o.geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3)); const w = o.geometry.attributes.worn; for (let i = 0; i < n; i++) w.setXY(i, 0, 1); }
      const thin = (o.material as THREE.Material).transparent || (o.material as THREE.MeshBasicMaterial).isMeshBasicMaterial; for (const x of geos) x.dispose(); o.castShadow = throws && !thin; o.receiveShadow = true; g.add(o); }
    return g;
  }
}

const SIDE = 5.5, Q = Math.PI / 2;
export function room(scene: THREE.Scene, renderer: THREE.WebGLRenderer, names: THREE.Texture, wall: number) {
  const flat = new Pile(), stood = new Pile();
  for (let i = -4; i < 4; i++) for (let j = 0; j < 9; j++) { const x = (i + 0.5) * 1.5, z = wall + 0.75 + j * 1.5; flat.lay(j === 3 && (i + 8) % 2 ? 'md_floor_c' : (i * 7 + j * 5 + 70) % 3 ? 'md_floor_a' : 'md_floor_b', x, 0, z); }
  for (let i = -4; i < 4; i++) flat.lay(Math.abs(i + 0.5) > 2 ? 'md_wall_b' : 'md_wall_a', (i + 0.5) * 1.5, 0, wall);
  for (const s of [-1, 1]) for (let j = 0; j < 5; j++) flat.lay(j % 2 ? 'md_wall_b' : 'md_wall_a', s * SIDE, 0, wall + 0.75 + j * 1.5, -s * Q);
  flat.lay('md_names', 0, 2.42, wall + 0.12).into(scene, false);
  for (const s of [-1, 1]) stood.lay('md_store', s * 3.45, 0, wall + 0.42);
  stood.lay('md_tank', -4.75, 0, wall + 0.3).lay('md_tank', 4.75, 0, wall + 0.3).lay('md_store', -SIDE + 0.45, 0, -0.6, Q).lay('md_store', SIDE - 0.45, 0, -0.6, -Q)
    .lay('md_trolley', -2.85, 0, -0.55, 0.25).lay('md_trolley', 2.75, 0, -1.5, -0.2).lay('md_stool', -2.75, 0, 0.5).lay('md_stool', 3.05, 0, 0.2).into(scene);
  const plaque = new THREE.Mesh(new THREE.PlaneGeometry(3.56, 1.5), new THREE.MeshStandardMaterial({ color: 0x555555, map: names, emissive: 0xffffff, emissiveMap: names, emissiveIntensity: 0.75, roughness: 0.35, metalness: 0.4 })); plaque.position.set(0, 2.42, wall + 0.14); scene.add(plaque);

  // Broad white light from over the aisle, cool from the left, warm on the names, and the cove washing down the wall.
  const key = new THREE.SpotLight(0xfff4e6, 105, 20, 0.62, 0.85), n = graphics() > 1 ? 2048 : 1024, fill = new THREE.DirectionalLight(0x9fd4ff, 0.6);
  key.position.set(2.8, 6.8, 3.2); key.target.position.set(0, 0.4, -0.2); key.castShadow = true; key.shadow.mapSize.set(n, n); key.shadow.radius = 4; key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02;
  fill.position.set(-5, 4, 4); scene.add(key, key.target, fill, new THREE.HemisphereLight(0xd6ecf4, 0x1b2a2c, 0.55));
  for (const [x, y, z, c, k] of [[-3.4, 3.5, wall + 0.9, 0xe6f4ff, 7], [3.4, 3.5, wall + 0.9, 0xe6f4ff, 7], [0, 3.6, wall + 1, 0xffdcb0, 6], [0, 1.3, wall + 0.6, 0xe6f4ff, 2.5]] as const) { const l = new THREE.PointLight(c, k, 6, 1.6); l.position.set(x, y, z); scene.add(l); }
  scene.environmentIntensity = 0.42; scene.background = new THREE.Color(0x0a1216); renderer.toneMappingExposure = 0.95;
}
/** A bed's fixed parts, and what stands by it. */
export function bed(g: THREE.Group, i: number) { const p = new Pile().lay('md_bed'); if (i % 3 !== 1) p.lay('md_drip', i % 3 ? 0.68 : -0.68, 0, -0.95, i % 3 ? -0.3 : 0.3); p.into(g); }
export function hoop() { return new Pile().lay('md_hoop').into(new THREE.Group()); }
export const canopy = () => new THREE.MeshStandardMaterial({ color: 0xb6f5ea, transparent: true, opacity: 0.1, roughness: 0.05, metalness: 0.2, envMapIntensity: 1.6, side: THREE.DoubleSide, depthWrite: false });
/** The renderer that used it all is gone. */
export function forget() { releaseScans(); cloths?.release(); for (const m of Object.values(mats ?? {})) m.dispose(); mats = null; }
