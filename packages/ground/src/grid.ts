import { CLASSES, SIGHT } from './content';
import type { GroundState, Piece, Tile, Unit } from './types';

export const key = (t: Tile) => t.y * 100 + t.x;
export const same = (a: Tile, b: Tile) => a.x === b.x && a.y === b.y;
export const range = (a: Tile, b: Tile) => Math.hypot(a.x - b.x, a.y - b.y);
const DIRS = [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }] as const;

const grids = new WeakMap<Piece[], Uint8Array>();
/** What is on a tile. A roof can be walked on; `RAIL` is something low standing on one. `LADDER` and up: open ground at the foot of a ladder, plus the way it leads (`Piece.up`). */
const OPEN = 0, HALF = 1, FULL = 2, ROOF = 3, RAIL = 4, TALL = 5, LADDER = 6;
/** What going up or down a ladder costs, in steps. */
export const CLIMB = 2;
function what(s: GroundState, x: number, y: number): number {
  let g = grids.get(s.pieces);
  if (!g) {
    g = new Uint8Array(s.map.w * s.map.h);
    for (const p of [...s.pieces].sort((a, b) => Number(!!a.on) - Number(!!b.on))) for (let i = 0; i < p.w; i++) for (let j = 0; j < p.h; j++) {
      g[(p.y + j) * s.map.w + p.x + i] = p.look === 'roof' ? ROOF : p.look === 'ladder' ? LADDER + (p.up ?? 0) : p.on ? RAIL : p.look === 'tank' ? TALL : p.high ? FULL : HALF;
    }
    grids.set(s.pieces, g);
  }
  return x < 0 || y < 0 || x >= s.map.w || y >= s.map.h ? OPEN : g[y * s.map.w + x];
}
/** What stops anyone standing there: 0 nothing, 1 something low, 2 something high. Beyond the edge is open ground nobody can stand on. */
export const cell = (s: GroundState, x: number, y: number) => [0, 1, 2, 0, 1, 2][what(s, x, y)] ?? 0;
/** How high a tile is: 0 the ground, 1 a roof. */
export const lift = (s: GroundState, t: Tile) => { const w = what(s, t.x, t.y); return w === ROOF || w === RAIL ? 1 : 0; };
/** Looking down on someone from a roof. */
export const above = (s: GroundState, a: Tile, b: Tile) => lift(s, a) > lift(s, b);
/** At the same height, to step across or to reach someone. */
export const level = (s: GroundState, a: Tile, b: Tile) => lift(s, a) === lift(s, b);
/** Whether a ladder joins two tiles: its foot, and the edge of the roof it leads to. */
export function climbs(s: GroundState, a: Tile, b: Tile) {
  const [foot, top] = lift(s, a) ? [b, a] : [a, b], d = DIRS[what(s, foot.x, foot.y) - LADDER];
  return !!d && foot.x + d.x === top.x && foot.y + d.y === top.y && lift(s, top) === 1;
}
/** The cover that what is on one tile gives someone on the tile beside it. A building is a wall to those below it, and nothing to those on it. */
function shield(s: GroundState, t: Tile, x: number, y: number): CoverKind {
  const w = what(s, x, y);
  if (lift(s, t)) return w === RAIL ? 1 : 0;
  return w >= LADDER ? 0 : w === ROOF || w === RAIL || w === TALL ? 2 : (w as CoverKind);
}
export const onMap = (s: GroundState, t: Tile) => t.x >= 0 && t.y >= 0 && t.x < s.map.w && t.y < s.map.h;
export const up = (s: GroundState, side?: string) => s.units.filter((u) => u.status === 'up' && (!side || u.side === side));
export const isFree = (s: GroundState, t: Tile, but?: Unit) => onMap(s, t) && !cell(s, t.x, t.y) && !s.units.some((u) => u !== but && (u.status === 'up' || u.status === 'down') && same(u, t));

/** Whether a straight line between two tiles' middles is clear of high pieces. From a roof it passes over those not too near whoever is below. Walls fill their tiles, so nothing slips between two that touch at a corner. */
export function clear(s: GroundState, a: Tile, b: Tile) {
  const n = Math.ceil(range(a, b) * 10), ha = lift(s, a) + 0.8, hb = lift(s, b) + 0.8;
  for (let i = 1; i < n; i++) {
    // In roof heights: a roof is 1, a wall a little more, and a tank is over everything.
    const z = ha + ((hb - ha) * i) / n, stops = (tx: number, ty: number) => { const w = what(s, tx, ty); return w === TALL || (w === FULL && z < 1.2) || ((w === ROOF || w === RAIL) && z < 1); };
    const x = a.x + ((b.x - a.x) * i) / n, y = a.y + ((b.y - a.y) * i) / n, tx = Math.round(x), ty = Math.round(y);
    if (stops(tx, ty) && Math.abs(x - tx) < 0.48 && Math.abs(y - ty) < 0.48 && !(tx === a.x && ty === a.y)) return false;
    const fx = Math.floor(x), fy = Math.floor(y), high = (i: number, j: number) => stops(fx + i, fy + j);
    if (Math.abs(x - fx - 0.5) < 0.06 && Math.abs(y - fy - 0.5) < 0.06 && ((high(0, 0) && high(1, 1)) || (high(1, 0) && high(0, 1)))) return false;
  }
  return true;
}
/** Where a soldier can lean to: a step to the side, at the end of the high piece they are behind. */
function leans(s: GroundState, t: Tile): Tile[] {
  const out: Tile[] = [];
  for (const d of DIRS) if (shield(s, t, t.x + d.x, t.y + d.y) === 2) for (const k of [1, -1]) {
    const v = { x: t.x + d.y * k, y: t.y + d.x * k };
    if (onMap(s, v) && !cell(s, v.x, v.y) && level(s, t, v) && shield(s, v, v.x + d.x, v.y + d.y) !== 2 && !out.some((o) => same(o, v))) out.push(v);
  }
  return out;
}
/**
 * The line a shot takes between two tiles, or null if walls or distance prevent it. One of the two may be leaning round a corner,
 * never both, so nobody is shot round two corners. It is the same both ways.
 */
export function line(s: GroundState, a: Tile, b: Tile): { from: Tile; to: Tile } | null {
  if (range(a, b) > SIGHT) return null;
  const A = { x: a.x, y: a.y }, B = { x: b.x, y: b.y };
  if (clear(s, A, B)) return { from: A, to: B };
  const from = leans(s, a).find((p) => clear(s, p, B));
  if (from) return { from, to: B };
  const to = leans(s, b).find((q) => clear(s, A, q));
  return to ? { from: A, to } : null;
}
export const sees = (s: GroundState, a: Tile, b: Tile) => !!line(s, a, b);
/** Every tile the side can see, by key. */
export function vision(s: GroundState, side: string) {
  const out = new Set<number>(), eyes = up(s, side).flatMap((u) => [{ x: u.x, y: u.y }, ...leans(s, u)]);
  for (let y = 0; y < s.map.h; y++) for (let x = 0; x < s.map.w; x++) if (eyes.some((e) => range(e, { x, y }) <= SIGHT && clear(s, e, { x, y }))) out.add(key({ x, y }));
  return out;
}

export type CoverKind = 0 | 1 | 2;
/** Cover on a tile's four sides, in the order east, west, north, south. */
export const faces = (s: GroundState, t: Tile): CoverKind[] => DIRS.map((d) => shield(s, t, t.x + d.x, t.y + d.y));
/** The cover `t` has from someone at `from`: only pieces on the side the fire comes from count, and a roof's edge against those below. 0 is flanked. */
export function coverFrom(s: GroundState, t: Tile, from: Tile): CoverKind {
  const d = range(t, from) || 1;
  let best: CoverKind = above(s, t, from) ? 1 : 0;
  DIRS.forEach((v, i) => { if (((from.x - t.x) * v.x + (from.y - t.y) * v.y) / d > 0.05) best = Math.max(best, faces(s, t)[i]) as CoverKind; });
  return best;
}

export interface Way { cost: number; from: number | null; t: Tile }
/** Where a unit can walk with `max` steps (diagonals count 1.5, a ladder `CLIMB`). It passes comrades but not enemies, and stops on free tiles only. */
export function walk(s: GroundState, u: Unit, max: number): Map<number, Way> {
  const out = new Map<number, Way>([[key(u), { cost: 0, from: null, t: { x: u.x, y: u.y } }]]), open = [key(u)];
  const ok = (a: Tile, b: Tile) => level(s, a, b), pass = (t: Tile) => onMap(s, t) && !cell(s, t.x, t.y) && !s.units.some((o) => o.side !== u.side && o.status === 'up' && same(o, t));
  while (open.length) {
    let i = 0;
    for (let k = 1; k < open.length; k++) if (out.get(open[k])!.cost < out.get(open[i])!.cost) i = k;
    const k = open.splice(i, 1)[0], at = out.get(k)!;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      if (!dx && !dy) continue;
      const t = { x: at.t.x + dx, y: at.t.y + dy }, climb = !(dx && dy) && climbs(s, at.t, t), cost = at.cost + (climb ? CLIMB : dx && dy ? 1.5 : 1), had = out.get(key(t));
      if (cost > max || (had && had.cost <= cost) || !pass(t) || !(climb || ok(at.t, t))) continue;
      if (dx && dy && [{ x: t.x, y: at.t.y }, { x: at.t.x, y: t.y }].some((q) => !pass(q) || !ok(at.t, q) || !ok(q, t))) continue;
      out.set(key(t), { cost, from: k, t }); open.push(key(t));
    }
  }
  for (const [k, w] of out) if (w.cost > 0 && !isFree(s, w.t, u)) (w as Way & { shut?: boolean }).shut = true, out.set(k, w);
  return out;
}
export const canStop = (w: Way | undefined): w is Way => !!w && w.cost > 0 && !(w as Way & { shut?: boolean }).shut;
export function route(ways: Map<number, Way>, to: Tile): Tile[] { const out: Tile[] = []; for (let k: number | null = key(to); k !== null; k = ways.get(k)!.from) out.unshift(ways.get(k)!.t); return out; }
export const stride = (u: Unit) => CLASSES[u.cls].move - (u.carrying ? 2 : 0);
