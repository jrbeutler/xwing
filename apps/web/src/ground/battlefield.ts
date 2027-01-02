// The ground under a ground battle: the map's blocks dressed as cover, and the land, sky and light of its theme.
import * as THREE from 'three';
import type { GroundMap, Theme, Tile } from '@xw/ground';
import { RISE, T, merge, rnd, terrain, type Fine, type Place, type Setting } from './battlefieldKit';
import { DUST } from './battlefieldDust';
import { ICE } from './battlefieldIce';
import { JUNGLE } from './battlefieldJungle';
import { STATION } from './battlefieldStation';
import type { Detail } from '../graphics';
import { dressSoldiers, type Wardrobe } from './soldierAsset';

export { T };
const PLACES: Record<Theme, Place> = { dust: DUST, ice: ICE, jungle: JUNGLE, station: STATION };
/** What every place in detail uses; each brings its own files as well. */
const SHARED = () => import('./battlefieldShared');
/** The same places in detail, each got only when it is wanted. */
const FINER: Record<Theme, () => Promise<{ FINE: Fine }>> = { dust: () => import('./battlefieldDustFine'), ice: () => import('./battlefieldIceFine'), jungle: () => import('./battlefieldJungleFine'), station: () => import('./battlefieldStationFine') };
const fine: Partial<Record<Theme, Fine>> = {};
let release = () => {}, makeFine: (dust: number) => Wardrobe | null = () => null;
/** Get ready to draw a place in detail. Resolves at once if it is plain, or ready already. */
export async function loadDetail(t: Theme, detail: Detail) {
  if (!detail || fine[t]) return;
  const [{ FINE }, { SHARED: shared }, scans, soldier] = await Promise.all([FINER[t](), SHARED(), import('./battlefieldScans'), import('./soldierFine')]);
  await Promise.all([scans.loadScans({ ...shared, ...FINE.files }), soldier.loadFine()]);
  makeFine = soldier.makeFine; release = scans.releaseScans; fine[t] = FINE;
}
export const releaseDetail = () => release();
/** Dress the soldiers of a battle to match how its place is drawn. */
export const dressFor = (m: GroundMap, detail: Detail) => { const f = fine[m.theme]; dressSoldiers(detail && f ? makeFine(f.dust) : null); };
const lookOf = (m: GroundMap, detail: Detail) => (detail && fine[m.theme]?.place) || PLACES[m.theme];
/** Tiles (y away from the player) to the scene: the player's edge is nearest the camera. */
export const place = (m: GroundMap, v: { x: number; y: number }, up = 0) => new THREE.Vector3((v.x - (m.w - 1) / 2) * T, up, ((m.h - 1) / 2 - v.y) * T);
export const tileAt = (m: GroundMap, p: THREE.Vector3) => ({ x: Math.round(p.x / T + (m.w - 1) / 2), y: Math.round((m.h - 1) / 2 - p.z / T) });

const raised = new WeakMap<GroundMap, Set<number>>();
/** The roofs, by tile. They can't be destroyed, so this holds for the whole mission. */
function roofs(m: GroundMap) {
  let s = raised.get(m);
  if (!s) { s = new Set(); for (const p of m.pieces) if (p.look === 'roof') for (let i = 0; i < p.w; i++) for (let j = 0; j < p.h; j++) s.add((p.y + j) * 100 + p.x + i); raised.set(m, s); }
  return s;
}
export const isRaised = (m: GroundMap, t: Tile) => roofs(m).has(t.y * 100 + t.x);
/** How high a tile is. */
export const rise = (m: GroundMap, t: Tile) => (isRaised(m, t) ? RISE : 0);
/** How high the ground is under a point of the scene. */
export const floorAt = (m: GroundMap, p: THREE.Vector3) => rise(m, tileAt(m, p));
/** `place`, on whatever is there: a roof or the ground. */
export const spot = (m: GroundMap, t: Tile, up = 0) => place(m, t, rise(m, t) + up);

/** The ground, and each piece on it by id. */
export function buildField(m: GroundMap, detail: Detail = 0): { field: THREE.Group; pieces: Map<string, THREE.Group> } {
  const g = new THREE.Group(), r = rnd(41), W = m.w * T, H = m.h * T, made = new Map<string, THREE.Group>(), look = lookOf(m, detail), dress = look.dress(r);
  if (look.ground && look.rise) g.add(terrain(W, H, look.rise, look.ground(m), look.seg));
  // What can be blown apart keeps its own parts; everything else is joined up, to save draw calls.
  const still: THREE.Object3D[] = [];
  for (const p of m.pieces) {
    const o = new THREE.Group();
    o.position.copy(place(m, { x: p.x + (p.w - 1) / 2, y: p.y + (p.h - 1) / 2 }, p.on ? RISE : 0));
    dress[p.look](o, p.w * T, p.h * T, p, m); g.add(o); made.set(p.id, o);
    if (!p.soft) still.push(o);
  }
  const rest = new THREE.Group(), floor = look.floor();
  for (const f of m.floors) { if (look.pave) { const at = place(m, { x: f.x + (f.w - 1) / 2, y: f.y + (f.h - 1) / 2 }); look.pave(rest, f.w * T, f.h * T, at.x, at.z); continue; } const k = new THREE.Mesh(new THREE.PlaneGeometry(f.w * T, f.h * T).rotateX(-Math.PI / 2), floor); k.position.copy(place(m, { x: f.x + (f.w - 1) / 2, y: f.y + (f.h - 1) / 2 }, 0.02)); k.receiveShadow = true; rest.add(k); }
  look.scenery(rest, r, W, H, m);
  g.add(rest);
  merge([...still, rest], g);
  if (look.weather) g.add(look.weather(W, H, m));
  // The edge of the field.
  g.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([[-0.5, -0.5], [m.w - 0.5, -0.5], [m.w - 0.5, m.h - 0.5], [-0.5, m.h - 0.5]].map(([x, y]) => place(m, { x, y }, 0.06))), new THREE.LineBasicMaterial({ color: look.edge, transparent: true, opacity: 0.35 })));
  return { field: g, pieces: made };
}

/** The sky, light and haze over a map. The sun casts the shadows. */
export const buildSetting = (m: GroundMap, detail: Detail = 0): Setting => lookOf(m, detail).setting();
