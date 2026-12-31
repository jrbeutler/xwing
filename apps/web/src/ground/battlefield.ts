// The ground under a ground battle: the map's blocks dressed as cover, and the land, sky and light of its theme.
import * as THREE from 'three';
import type { GroundMap, Theme } from '@xw/ground';
import { T, merge, rnd, terrain, type Place } from './battlefieldKit';
import { DUST } from './battlefieldDust';
import { ICE } from './battlefieldIce';
import { JUNGLE } from './battlefieldJungle';
import { STATION } from './battlefieldStation';

export { T };
const PLACES: Record<Theme, Place> = { dust: DUST, ice: ICE, jungle: JUNGLE, station: STATION };
/** Tiles (y away from the player) to the scene: the player's edge is nearest the camera. */
export const place = (m: GroundMap, v: { x: number; y: number }, up = 0) => new THREE.Vector3((v.x - (m.w - 1) / 2) * T, up, ((m.h - 1) / 2 - v.y) * T);
export const tileAt = (m: GroundMap, p: THREE.Vector3) => ({ x: Math.round(p.x / T + (m.w - 1) / 2), y: Math.round((m.h - 1) / 2 - p.z / T) });

/** The ground, and each piece on it by id. */
export function buildField(m: GroundMap): { field: THREE.Group; pieces: Map<string, THREE.Group> } {
  const g = new THREE.Group(), r = rnd(41), W = m.w * T, H = m.h * T, made = new Map<string, THREE.Group>(), look = PLACES[m.theme], dress = look.dress(r);
  if (look.ground && look.rise) g.add(terrain(W, H, look.rise, look.ground()));
  // What can be blown apart keeps its own parts; everything else is joined up, to save draw calls.
  const still: THREE.Object3D[] = [];
  for (const p of m.pieces) {
    const o = new THREE.Group();
    o.position.copy(place(m, { x: p.x + (p.w - 1) / 2, y: p.y + (p.h - 1) / 2 }));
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
