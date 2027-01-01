// The ground under a ground battle: the map's blocks dressed as cover, and the land, sky and light of its theme.
import * as THREE from 'three';
import type { GroundMap, Piece, Theme, Tile } from '@xw/ground';
import { RISE, T, merge, rnd, terrain, type Place } from './battlefieldKit';
import { DUST } from './battlefieldDust';
import { ICE } from './battlefieldIce';
import { JUNGLE } from './battlefieldJungle';
import { STATION } from './battlefieldStation';

export { T };
const PLACES: Record<Theme, Place> = { dust: DUST, ice: ICE, jungle: JUNGLE, station: STATION };
/** Tiles (y away from the player) to the scene: the player's edge is nearest the camera. */
export const place = (m: GroundMap, v: { x: number; y: number }, up = 0) => new THREE.Vector3((v.x - (m.w - 1) / 2) * T, up, ((m.h - 1) / 2 - v.y) * T);
export const tileAt = (m: GroundMap, p: THREE.Vector3) => ({ x: Math.round(p.x / T + (m.w - 1) / 2), y: Math.round((m.h - 1) / 2 - p.z / T) });

const raised = new WeakMap<GroundMap, Map<number, Piece>>();
/** The roof or steps on a tile. They can't be destroyed, so this holds for the whole mission. */
function roofAt(m: GroundMap, x: number, y: number) {
  let s = raised.get(m);
  if (!s) { s = new Map(); for (const p of m.pieces) if (p.look === 'roof' || p.look === 'steps') for (let i = 0; i < p.w; i++) for (let j = 0; j < p.h; j++) s.set((p.y + j) * 100 + p.x + i, p); raised.set(m, s); }
  return s.get(y * 100 + x);
}
export const isRaised = (m: GroundMap, t: Tile) => !!roofAt(m, t.x, t.y);
/** How high a tile is at a point of it, `dx` and `dy` tiles from its middle. */
export function rise(m: GroundMap, t: Tile, dx = 0, dy = 0) {
  const p = roofAt(m, t.x, t.y);
  if (!p) return 0;
  if (p.look === 'roof') return RISE;
  const east = (t.x + dx - p.x + 0.5) / p.w, north = (t.y + dy - p.y + 0.5) / p.h;
  return RISE * Math.min(1, Math.max(0, [east, 1 - east, north, 1 - north][p.up ?? 0]));
}
/** How high the ground is under a point of the scene. */
export function floorAt(m: GroundMap, p: THREE.Vector3) { const x = p.x / T + (m.w - 1) / 2, y = (m.h - 1) / 2 - p.z / T, t = { x: Math.round(x), y: Math.round(y) }; return rise(m, t, x - t.x, y - t.y); }
/** `place`, on whatever is there: a roof, steps or the ground. */
export const spot = (m: GroundMap, t: Tile, up = 0) => place(m, t, rise(m, t) + up);

/** The ground, and each piece on it by id. */
export function buildField(m: GroundMap): { field: THREE.Group; pieces: Map<string, THREE.Group> } {
  const g = new THREE.Group(), r = rnd(41), W = m.w * T, H = m.h * T, made = new Map<string, THREE.Group>(), look = PLACES[m.theme], dress = look.dress(r);
  if (look.ground && look.rise) g.add(terrain(W, H, look.rise, look.ground()));
  // What can be blown apart keeps its own parts; everything else is joined up, to save draw calls.
  const still: THREE.Object3D[] = [];
  for (const p of m.pieces) {
    const o = new THREE.Group();
    o.position.copy(place(m, { x: p.x + (p.w - 1) / 2, y: p.y + (p.h - 1) / 2 }, p.on ? RISE : 0));
    dress[p.look](o, p.w * T, p.h * T, p, m); g.add(o); made.set(p.id, o);
    if (!p.soft) still.push(o);
  }
  const rest = new THREE.Group(), floor = look.floor();
  for (const f of m.floors) { const k = new THREE.Mesh(new THREE.PlaneGeometry(f.w * T, f.h * T).rotateX(-Math.PI / 2), floor); k.position.copy(place(m, { x: f.x + (f.w - 1) / 2, y: f.y + (f.h - 1) / 2 }, 0.02)); k.receiveShadow = true; rest.add(k); }
  look.scenery(rest, r, W, H, m);
  g.add(rest);
  merge([...still, rest], g);
  if (look.weather) g.add(look.weather(W, H, m));
  // The edge of the field.
  g.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([[-0.5, -0.5], [m.w - 0.5, -0.5], [m.w - 0.5, m.h - 0.5], [-0.5, m.h - 0.5]].map(([x, y]) => place(m, { x, y }, 0.06))), new THREE.LineBasicMaterial({ color: look.edge, transparent: true, opacity: 0.35 })));
  return { field: g, pieces: made };
}

/** The sky, light and haze over a map. The sun casts the shadows. */
export const buildSetting = (m: GroundMap): { sky: THREE.Group; fog: THREE.Fog; sun: THREE.DirectionalLight; fill: THREE.HemisphereLight } => PLACES[m.theme].setting();
