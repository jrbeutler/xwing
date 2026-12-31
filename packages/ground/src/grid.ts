import { CLASSES, SIGHT } from './content';
import type { GroundState, Piece, Tile, Unit } from './types';

export const key = (t: Tile) => t.y * 100 + t.x;
export const same = (a: Tile, b: Tile) => a.x === b.x && a.y === b.y;
export const range = (a: Tile, b: Tile) => Math.hypot(a.x - b.x, a.y - b.y);
const DIRS = [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }] as const;

const grids = new WeakMap<Piece[], Uint8Array>();
/** 0 open, 1 half cover, 2 full cover; `at` beyond the edge is open ground nobody can stand on. */
export function cell(s: GroundState, x: number, y: number): number {
  let g = grids.get(s.pieces);
  if (!g) {
    g = new Uint8Array(s.map.w * s.map.h);
    for (const p of s.pieces) for (let i = 0; i < p.w; i++) for (let j = 0; j < p.h; j++) g[(p.y + j) * s.map.w + p.x + i] = p.high ? 2 : 1;
    grids.set(s.pieces, g);
  }
  return x < 0 || y < 0 || x >= s.map.w || y >= s.map.h ? 0 : g[y * s.map.w + x];
}
export const onMap = (s: GroundState, t: Tile) => t.x >= 0 && t.y >= 0 && t.x < s.map.w && t.y < s.map.h;
export const up = (s: GroundState, side?: string) => s.units.filter((u) => u.status === 'up' && (!side || u.side === side));
export const isFree = (s: GroundState, t: Tile, but?: Unit) => onMap(s, t) && !cell(s, t.x, t.y) && !s.units.some((u) => u !== but && (u.status === 'up' || u.status === 'down') && same(u, t));

/** Whether a straight line between two tiles' middles is clear of high pieces. Walls fill their tiles, so nothing slips between two that touch at a corner. */
export function clear(s: GroundState, a: Tile, b: Tile) {
  const n = Math.ceil(range(a, b) * 10);
  for (let i = 1; i < n; i++) {
    const x = a.x + ((b.x - a.x) * i) / n, y = a.y + ((b.y - a.y) * i) / n, tx = Math.round(x), ty = Math.round(y);
    if (cell(s, tx, ty) === 2 && Math.abs(x - tx) < 0.48 && Math.abs(y - ty) < 0.48 && !(tx === a.x && ty === a.y)) return false;
    const fx = Math.floor(x), fy = Math.floor(y), high = (i: number, j: number) => cell(s, fx + i, fy + j) === 2;
    if (Math.abs(x - fx - 0.5) < 0.06 && Math.abs(y - fy - 0.5) < 0.06 && ((high(0, 0) && high(1, 1)) || (high(1, 0) && high(0, 1)))) return false;
  }
  return true;
}
/** Where a soldier can lean to: a step to the side, at the end of the high piece they are behind. */
function leans(s: GroundState, t: Tile): Tile[] {
  const out: Tile[] = [];
  for (const d of DIRS) if (cell(s, t.x + d.x, t.y + d.y) === 2) for (const k of [1, -1]) {
    const v = { x: t.x + d.y * k, y: t.y + d.x * k };
    if (onMap(s, v) && !cell(s, v.x, v.y) && cell(s, v.x + d.x, v.y + d.y) !== 2 && !out.some((o) => same(o, v))) out.push(v);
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
export const faces = (s: GroundState, t: Tile): CoverKind[] => DIRS.map((d) => cell(s, t.x + d.x, t.y + d.y) as CoverKind);
/** The cover `t` has from someone at `from`: only pieces on the side the fire comes from count. 0 is flanked. */
export function coverFrom(s: GroundState, t: Tile, from: Tile): CoverKind {
  const d = range(t, from) || 1;
  let best: CoverKind = 0;
  DIRS.forEach((v, i) => { if (((from.x - t.x) * v.x + (from.y - t.y) * v.y) / d > 0.05) best = Math.max(best, faces(s, t)[i]) as CoverKind; });
  return best;
}

export interface Way { cost: number; from: number | null; t: Tile }
/** Where a unit can walk with `max` steps (diagonals count 1.5). It passes comrades but not enemies, and stops on free tiles only. */
export function walk(s: GroundState, u: Unit, max: number): Map<number, Way> {
  const out = new Map<number, Way>([[key(u), { cost: 0, from: null, t: { x: u.x, y: u.y } }]]), open = [key(u)];
  const pass = (t: Tile) => onMap(s, t) && !cell(s, t.x, t.y) && !s.units.some((o) => o.side !== u.side && o.status === 'up' && same(o, t));
  while (open.length) {
    let i = 0;
    for (let k = 1; k < open.length; k++) if (out.get(open[k])!.cost < out.get(open[i])!.cost) i = k;
    const k = open.splice(i, 1)[0], at = out.get(k)!;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      if (!dx && !dy) continue;
      const t = { x: at.t.x + dx, y: at.t.y + dy }, cost = at.cost + (dx && dy ? 1.5 : 1), had = out.get(key(t));
      if (cost > max || (had && had.cost <= cost) || !pass(t)) continue;
      if (dx && dy && (!pass({ x: t.x, y: at.t.y }) || !pass({ x: at.t.x, y: t.y }))) continue;
      out.set(key(t), { cost, from: k, t }); open.push(key(t));
    }
  }
  for (const [k, w] of out) if (w.cost > 0 && !isFree(s, w.t, u)) (w as Way & { shut?: boolean }).shut = true, out.set(k, w);
  return out;
}
export const canStop = (w: Way | undefined): w is Way => !!w && w.cost > 0 && !(w as Way & { shut?: boolean }).shut;
export function route(ways: Map<number, Way>, to: Tile): Tile[] { const out: Tile[] = []; for (let k: number | null = key(to); k !== null; k = ways.get(k)!.from) out.unshift(ways.get(k)!.t); return out; }
export const stride = (u: Unit) => CLASSES[u.cls].move - (u.carrying ? 2 : 0);
