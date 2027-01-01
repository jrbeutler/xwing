// A new battlefield for every mission. Each place has a recipe that keeps its character (the yard and hall, the long lanes, the thickets,
// the rooms) and leaves the rest to chance: where you land, where the objective and the way out are, every piece of cover, and who waits
// where. A layout that isn't fair is thrown away and another is made. The same place and seed always give the same map.
import { nextFloat, nextInt } from '@xw/core';
import { layer, MAPS, zone } from './content';
import { cell, key, range, sees, walk } from './grid';
import type { ClassId, GroundMap, GroundState, Look, Piece, Theme, Tile, Unit } from './types';

type Box = { x: number; y: number; w: number; h: number };
type Plan = Omit<GroundMap, 'id' | 'name' | 'blurb' | 'theme'>;
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

/** A map being laid out, always landing on the left; half of them are mirrored at the end. */
class Draft {
  pieces: Piece[] = [];
  private piece = layer();
  /** 1: something stands there. 2: to be left open. */
  private used: Uint8Array;
  constructor(readonly w: number, readonly h: number, private r: { rng: number }) { this.used = new Uint8Array(w * h); }
  int(a: number, b: number) { return a + nextInt(this.r, b - a + 1); }
  chance(p: number) { return nextFloat(this.r) < p; }
  pick<V>(a: readonly V[]): V { return a[nextInt(this.r, a.length)]; }
  mix<V>(a: readonly V[]): V[] { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = nextInt(this.r, i + 1); [b[i], b[j]] = [b[j], b[i]]; } return b; }
  inside(x: number, y: number) { return x >= 0 && y >= 0 && x < this.w && y < this.h; }
  at(x: number, y: number) { return this.inside(x, y) ? this.used[y * this.w + x] : 0; }
  open(t: Tile) { return this.inside(t.x, t.y) && this.at(t.x, t.y) !== 1; }
  /** Nothing may be built on these. */
  keep(...all: Tile[]) { for (const t of all) if (this.inside(t.x, t.y) && !this.at(t.x, t.y)) this.used[t.y * this.w + t.x] = 2; }
  /** Whether a piece fits, with `gap` clear tiles between it and any other. */
  fits(x: number, y: number, w: number, h: number, gap: number) {
    if (!this.inside(x, y) || !this.inside(x + w - 1, y + h - 1)) return false;
    for (let i = -gap; i < w + gap; i++) for (let j = -gap; j < h + gap; j++) {
      const u = this.at(x + i, y + j);
      if (u === 1 || (u === 2 && i >= 0 && j >= 0 && i < w && j < h)) return false;
    }
    return true;
  }
  put(look: Look, x: number, y: number, w = 1, h = 1, gap = 0) {
    if (!this.fits(x, y, w, h, gap)) return false;
    this.pieces.push(this.piece(look, x, y, w, h));
    for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) this.used[(y + j) * this.w + x + i] = 1;
    return true;
  }
  /** A building with a flat roof to stand on: steps up one side, or two if it is big, and something to hide behind at the top. */
  building(x: number, y: number, w: number, h: number, rail: readonly Look[]) {
    if (!this.fits(x - 1, y - 1, w + 2, h + 2, 1)) return false;
    // Steps are two tiles long and run along a wall, or straight up to one where there is room.
    const ways = this.mix([0, 1, 2, 3]).flatMap((up) => {
      const along = up < 2 ? this.int(0, h - 1) : this.int(0, w - 1);
      const s = [{ x: x - 2, y: y + along, w: 2, h: 1 }, { x: x + w, y: y + along, w: 2, h: 1 }, { x: x + along, y: y - 2, w: 1, h: 2 }, { x: x + along, y: y + h, w: 1, h: 2 }][up];
      const foot = [{ x: s.x - 1, y: s.y }, { x: s.x + 2, y: s.y }, { x: s.x, y: s.y - 1 }, { x: s.x, y: s.y + 2 }][up], top = [{ x, y: s.y }, { x: x + w - 1, y: s.y }, { x: s.x, y }, { x: s.x, y: y + h - 1 }][up];
      return this.fits(s.x, s.y, s.w, s.h, 0) && this.open(foot) ? [{ s, up, foot, top }] : [];
    }).slice(0, w * h > 9 ? 2 : 1);
    if (!ways.length || !this.put('roof', x, y, w, h)) return false;
    for (const { s, up, foot } of ways) { this.put('steps', s.x, s.y, s.w, s.h); this.pieces.at(-1)!.up = up; this.keep(foot); }
    const edge = this.mix(Array.from({ length: w * h }, (_, i) => ({ x: x + (i % w), y: y + Math.floor(i / w) })).filter((t) => t.x === x || t.y === y || t.x === x + w - 1 || t.y === y + h - 1)).filter((t) => ways.every((k) => range(k.top, t) > 1.1));
    // Never so much that part of the roof is cut off: a few single pieces, apart from each other.
    const rails: Tile[] = [];
    for (const t of edge) if (rails.length < Math.ceil((w * h) / 6) && rails.every((o) => range(o, t) >= 2)) { rails.push(t); this.pieces.push({ ...this.piece(this.pick(rail), t.x, t.y), on: true }); }
    return true;
  }
  /** How far a tile is from anything built, up to 9. */
  room(x: number, y: number) { for (let r = 0; r < 9; r++) for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) if (Math.max(Math.abs(i), Math.abs(j)) === r && this.at(x + i, y + j) === 1) return r; return 9; }
  /** Puts down `n` of something, each in the emptiest of a few random spots, so cover is spread out but never regular. */
  scatter(n: number, b: Box, make: (x: number, y: number) => boolean) {
    for (let k = 0, tries = 0; k < n && tries < n * 12; tries++) {
      const spots = Array.from({ length: 4 }, () => ({ x: this.int(b.x, b.x + b.w - 1), y: this.int(b.y, b.y + b.h - 1) })).map((t) => ({ t, v: this.room(t.x, t.y) })).sort((p, q) => q.v - p.v);
      if (spots.some(({ t }) => make(t.x, t.y))) k++;
    }
  }
  /** A straight wall with doorways in it, given as how far along each begins. Doorways are two tiles wide and stay open. */
  wall(look: Look, x: number, y: number, len: number, doors: number[], up = false) {
    const t = (k: number, off = 0) => (up ? { x: x + off, y: y + k } : { x: x + k, y: y + off }), gone = new Set(doors.flatMap((d) => [d, d + 1]));
    for (const d of gone) for (const off of [-1, 0, 1]) this.keep(t(d, off));
    for (let a = 0; a < len; a++) {
      const shut = (k: number) => k < len && !gone.has(k) && this.at(t(k).x, t(k).y) !== 1;
      if (!shut(a)) continue;
      let b = a; while (shut(b + 1)) b++;
      const at = t(a); for (let k = a; k <= b; k++) { const q = t(k); this.used[q.y * this.w + q.x] = 0; }
      this.put(look, at.x, at.y, up ? 1 : b - a + 1, up ? b - a + 1 : 1); a = b;
    }
  }
  /** `n` places for two-tile doorways along a wall between `a` and `b`, with at least two tiles of wall from one to the next. */
  doors(n: number, a: number, b: number) {
    const out: number[] = [];
    for (const d of this.mix(Array.from({ length: Math.max(0, b - a) }, (_, i) => a + i))) if (out.length < n && out.every((o) => Math.abs(o - d) >= 4)) out.push(d);
    return out;
  }
}
const around = (t: Tile, r = 1) => Array.from({ length: (2 * r + 1) ** 2 }, (_, i) => ({ x: t.x - r + (i % (2 * r + 1)), y: t.y - r + Math.floor(i / (2 * r + 1)) }));
/** Landing and way out, left open. */
function shore(d: Draft, deck = false) {
  const x = d.int(3, 7), starts = [{ x, y: 2 }, { x: x + 2, y: 1 }, { x: x - 2, y: 1 }, { x, y: 0 }];
  // Most often the far corner; now and then part of the way up the far side.
  const evac = deck || d.chance(0.6) ? zone(d.w - (deck ? 6 : d.int(5, 6)), 1, 4, 3) : zone(d.w - 5, d.int(4, 8), 4, 3);
  d.keep(...starts, ...evac);
  return { starts, evac };
}
/** Two or three pieces of cover round a corner. */
const corner = (d: Draft, looks: readonly Look[]) => (x: number, y: number) => {
  const s = d.pick([0, 1]), up = d.pick([-1, 1]);
  return d.fits(x, Math.min(y, y + up), 2, 2, 1) && d.put(d.pick(looks), x, y, 2) && d.put(d.pick(looks), x + s, y + up);
};
const one = (d: Draft, looks: readonly Look[], sizes: readonly (readonly [number, number])[] = [[2, 1]], gap = 1) => (x: number, y: number) => { const [w, h] = d.pick(sizes); return d.put(d.pick(looks), x, y, w, h, gap); };
const FLAT = [[1, 1], [2, 1]] as const, EITHER = [[2, 1], [1, 2]] as const;

/** An open yard of tanks and crates, then a walled hall with the reactor in it. */
function dust(d: Draft): Omit<Plan, 'pods' | 'drops'> {
  const { starts, evac } = shore(d), w = d.int(13, 17), h = d.int(9, 11), x = d.int(2, d.w - w - 2), y = d.h - h;
  const reactor = { x: x + Math.floor(w / 2) + d.int(-2, 2), y: y + Math.floor(h / 2) + d.int(0, 1) };
  d.keep(...around(reactor)); d.put('reactor', reactor.x, reactor.y);
  d.wall('wall', x, d.h - 1, w, []);
  d.wall('wall', x, y, w, d.doors(d.int(2, 3), 2, w - 3));
  for (const side of [x, x + w - 1]) d.wall('wall', side, y + 1, h - 2, d.doors(1, 1, h - 4), true);
  const hall = { x: x + 2, y: y + 2, w: w - 4, h: h - 4 };
  d.scatter(d.int(1, 3), hall, one(d, ['machine'], [[1, 2]])); d.scatter(d.int(3, 4), hall, one(d, ['console'])); d.scatter(d.int(4, 6), hall, one(d, ['crates', 'console'], [[1, 1]]));
  // The landing ground, then the yard. Corners give cover from two sides.
  d.scatter(d.int(7, 9), { x: 1, y: 3, w: d.w - 3, h: 5 }, one(d, ['rock', 'crates', 'barrier'])); d.scatter(d.int(1, 2), { x: 2, y: 4, w: d.w - 4, h: 4 }, one(d, ['stack'], EITHER));
  const yard = { x: 1, y: 8, w: d.w - 3, h: y - 9 };
  d.scatter(d.int(1, 2), { ...yard, y: 9, h: yard.h - 2 }, (a, b) => d.building(a, b, d.int(3, 4), d.int(2, 3), ['barrier', 'crates']));
  d.scatter(d.int(1, 2), yard, one(d, ['tank'], [[3, 3]])); d.scatter(d.int(5, 7), yard, corner(d, ['crates', 'barrier'])); d.scatter(d.int(3, 5), yard, one(d, ['stack'], EITHER)); d.scatter(d.int(11, 14), yard, one(d, ['crates', 'barrier', 'rock'], FLAT));
  for (const b of [{ x: 0, y, w: x - 1, h: h - 1 }, { x: x + w + 1, y, w: d.w - x - w - 1, h: h - 1 }]) if (b.w > 0) d.scatter(d.int(1, 2), b, one(d, ['rock', 'crates'], [[1, 1]]));
  return { w: d.w, h: d.h, floors: [{ x, y, w, h }], pieces: d.pieces, reactor, starts, evac };
}

/** Long lanes and views, with little cover but solid. */
function ice(d: Draft): Omit<Plan, 'pods' | 'drops'> {
  const { starts, evac } = shore(d), reactor = { x: d.int(7, d.w - 8), y: d.int(d.h - 7, d.h - 5) };
  d.keep(...around(reactor)); d.put('reactor', reactor.x, reactor.y);
  // The outpost: a wall of ice at its back, and habitats to the sides.
  d.put('ice', reactor.x - d.int(2, 4), reactor.y + 3, 7);
  for (const s of [-1, 1]) { const [w, h] = d.pick([[2, 3], [3, 2]]); d.put('module', s < 0 ? reactor.x - d.int(4, 6) - w : reactor.x + d.int(5, 7), reactor.y - d.int(1, 3), w, h); }
  const post = { x: reactor.x - 4, y: reactor.y - 3, w: 8, h: 6 };
  d.scatter(1, post, one(d, ['console'], [[1, 1]])); d.scatter(d.int(4, 5), post, one(d, ['crates', 'drift', 'barrier'], FLAT));
  // One or two buried habitats split the flats into lanes, with ridges between.
  const flats = { x: 1, y: 8, w: d.w - 3, h: reactor.y - 12 };
  d.scatter(1, { x: 3, y: 10, w: d.w - 8, h: 9 }, (a, b) => d.building(a, b, d.int(3, 4), d.int(2, 3), ['drift', 'crates']));
  d.scatter(d.int(0, 1), { x: 6, y: 10, w: d.w - 14, h: 9 }, one(d, ['module'], [[3, 2], [2, 2], [2, 3]], 2));
  d.scatter(d.int(2, 3), { x: 2, y: 4, w: d.w - 5, h: 3 }, one(d, ['ice'])); d.scatter(d.int(5, 6), { x: 1, y: 3, w: d.w - 3, h: 5 }, one(d, ['drift', 'drift', 'crates'], FLAT));
  d.scatter(d.int(7, 9), flats, one(d, ['ice'], EITHER)); d.scatter(d.int(10, 13), flats, one(d, ['drift', 'drift', 'drift', 'crates'], FLAT));
  d.scatter(d.int(3, 4), { x: 0, y: reactor.y - 5, w: d.w - 1, h: 9 }, one(d, ['drift'], FLAT, 2));
  return { w: d.w, h: d.h, floors: [{ x: reactor.x - 4, y: reactor.y - 4, w: 9, h: 7 }], pieces: d.pieces, reactor, starts, evac };
}

/** Close and tangled: trunks and thickets cut every view, round a broken temple. */
function jungle(d: Draft): Omit<Plan, 'pods' | 'drops'> {
  const { starts, evac } = shore(d), w = d.int(8, 10), h = d.int(8, 9), x = d.int(2, d.w - w - 2), y = d.h - h - d.int(0, 2);
  const reactor = { x: x + Math.floor(w / 2) + d.int(-1, 1), y: y + Math.floor(h / 2) };
  d.keep(...around(reactor)); d.put('reactor', reactor.x, reactor.y);
  // What is left of the walls: more gap than stone in places, and always a way in on every side.
  const broken = (n: number) => d.doors(n, 1, n * 4).filter((k) => k < 12);
  for (const row of [y, y + h - 1]) d.wall('ruin', x, row, w, broken(2));
  for (const col of [x, x + w - 1]) d.wall('ruin', col, y + 1, h - 2, d.doors(1, 0, h - 3), true);
  const court = { x: x + 1, y: y + 1, w: w - 2, h: h - 2 };
  d.scatter(2, court, one(d, ['ruin'], [[1, 1]])); d.scatter(1, court, one(d, ['console'], [[1, 1]])); d.scatter(d.int(3, 4), court, one(d, ['crates', 'rubble', 'log'], [[1, 1]]));
  const wild = { x: 0, y: 3, w: d.w, h: d.h - 3 }, out = (f: (x: number, y: number) => boolean) => (a: number, b: number) => (a < x - 1 || a > x + w || b < y - 1 || b > y + h) && f(a, b);
  d.scatter(d.int(1, 2), { x: 2, y: 8, w: d.w - 5, h: y - 12 }, (a, b) => d.building(a, b, d.int(2, 4), d.int(2, 3), ['rubble', 'log']));
  d.scatter(d.int(11, 13), wild, out(one(d, ['log'], [[2, 1], [2, 1], [1, 1], [1, 2]]))); d.scatter(d.int(11, 14), wild, out(one(d, ['rubble'], [[1, 1]])));
  d.scatter(d.int(33, 38), wild, out(one(d, ['tree'], [[1, 1]])));
  // Thickets grow up against what is there.
  d.scatter(d.int(22, 27), wild, out((a, b) => d.room(a, b) >= 1 && d.put('brush', a, b)));
  return { w: d.w, h: d.h, floors: [{ x, y, w, h }], pieces: d.pieces, reactor, starts, evac };
}

/** Rooms and doorways: the docking deck, a row of compartments, a long corridor before or after them, and the core hall. */
function station(d: Draft): Omit<Plan, 'pods' | 'drops'> {
  const { starts, evac } = shore(d, true), deep = d.int(8, 10), first = d.int(6, 7), early = d.chance(0.35);
  const rooms = first + 1 + (early ? 3 : 0), corridor = early ? first + 1 : rooms + deep + 1, core = rooms + deep + (early ? 1 : 4), rows = early ? [first, first + 3, core - 1] : [first, rooms + deep, core - 1];
  if (d.h - core < 8) throw new Error('no room for the core');
  // The compartments' walls, and the core hall's.
  const cuts = d.chance(0.7) ? [d.int(6, 9), d.int(14, 17)] : [d.int(9, 14)], wide = d.int(11, 13), left = d.pick([-1, d.int(5, 7), d.w - wide + 1]), halls = [left, left + wide - 1].filter((x) => x > 0 && x < d.w - 1), tall = d.h - core;
  const reactor = { x: Math.max(1, left) + Math.floor(wide / 2) + d.int(-1, 0), y: core + Math.floor(tall / 2) };
  d.keep(...around(reactor)); d.put('reactor', reactor.x, reactor.y);
  for (const y of rows) {
    const near = [...(y === rooms - 1 || y === rooms + deep ? cuts : []), ...(y === core - 1 ? halls : [])], edges = [-1, ...[...new Set(near)].sort((a, b) => a - b), d.w];
    // Every room opens on to what is before it and after it: big ones twice.
    const doors = edges.slice(1).flatMap((b, i) => { const a = edges[i]; return b - a < 5 ? [] : d.doors(b - a > 9 ? 2 : 1, a + 2, b - 2); });
    d.wall('wall', 0, y, d.w, doors);
  }
  for (const x of cuts) d.wall('wall', x, rooms, deep, d.doors(2, 1, deep - 2), true);
  for (const x of halls) d.wall('wall', x, core, tall, d.doors(2, 1, tall - 2), true);
  const KINDS: [Look[], Look[]][] = d.mix([[['crates', 'barrier', 'crates'], ['stack']], [['console', 'barrier', 'crates'], ['console']], [['pipes', 'console', 'crates'], ['machine']]]), floors: Box[] = [];
  let raised = 0;
  [-1, ...cuts].forEach((a, i) => {
    const b = cuts[i] ?? d.w, room = { x: a + 1, y: rooms, w: b - a - 1, h: deep }, [low, big] = KINDS[i], size = room.w * room.h;
    if (i % 2 === 0) floors.push(room);
    if (room.w > 6 && raised < 2 && d.chance(raised ? 0.35 : 0.95)) { const was = d.pieces.length; for (let n = 0; n < 4 && d.pieces.length === was; n++) d.scatter(1, room, (x, y) => d.building(x, y, d.int(2, 3), 2, ['barrier', 'crates'])); if (d.pieces.length > was) raised++; }
    else if (d.chance(0.65) && room.w > 5) d.wall('wall', room.x, rooms + d.int(4, deep - 5), room.w, d.doors(room.w > 9 ? 2 : 1, 1, room.w - 2));
    d.scatter(Math.round(size / 30), room, one(d, big, big[0] === 'stack' ? EITHER : big[0] === 'machine' ? [[1, 2]] : [[2, 1]])); d.scatter(Math.round(size / 13), room, one(d, low, FLAT));
  });
  for (let x = d.int(1, 3); x < d.w; x += d.int(3, 5)) d.put(d.pick(['crates', 'barrier', 'pipes']), x, corridor + d.int(0, 1));
  const inner = { x: Math.max(0, left + 1), y: core, w: Math.min(d.w, left + wide - 1) - Math.max(0, left + 1), h: tall };
  floors.push(inner);
  d.scatter(2, inner, one(d, ['machine'], [[1, 2]])); d.scatter(d.int(2, 3), inner, one(d, ['console', 'pipes'])); d.scatter(d.int(4, 5), inner, one(d, ['crates', 'barrier'], [[1, 1]]));
  for (const b of [{ x: 0, y: core, w: left - 1, h: tall }, { x: left + wide, y: core, w: d.w - left - wide, h: tall }]) if (b.w > 1) { d.scatter(1, b, one(d, ['stack', 'machine'], [[1, 2]])); d.scatter(Math.round(b.w * b.h / 12), b, one(d, ['crates', 'barrier', 'console'], FLAT)); }
  const deck = { x: 0, y: 1, w: d.w - 1, h: first - 2 };
  d.scatter(1, deck, one(d, ['stack'], [[1, 1], [2, 1]])); d.scatter(d.int(6, 8), deck, one(d, ['crates', 'barrier', 'crates', 'pipes']));
  return { w: d.w, h: d.h, floors, corridor, pieces: d.pieces, reactor, starts, evac };
}

const RECIPES: Record<Theme, { make: (d: Draft) => Omit<Plan, 'pods' | 'drops'>; w: [number, number]; h: [number, number]; filler: Look }> = {
  dust: { make: dust, w: [23, 26], h: [30, 33], filler: 'crates' }, ice: { make: ice, w: [25, 28], h: [29, 32], filler: 'drift' },
  jungle: { make: jungle, w: [21, 24], h: [27, 30], filler: 'rubble' }, station: { make: station, w: [24, 24], h: [30, 32], filler: 'crates' },
};

/** Tiles that can be walked to from `from`. Diagonal steps need both sides open, so walking straight reaches just as far. */
function flood(d: Draft, from: Tile) {
  const seen = new Set([key(from)]), open = [from];
  for (let t = open.pop(); t; t = open.pop()) for (const [x, y] of DIRS) { const n = { x: t.x + x, y: t.y + y }; if (d.open(n) && !seen.has(key(n))) { seen.add(key(n)); open.push(n); } }
  return seen;
}
/** How many ways there are from one area to another that share no tile, counting no further than `most`: what one enemy, or one doorway, can't shut. */
function ways(d: Draft, from: Tile[], to: Tile[], most: number) {
  const goal = new Set(to.map(key)), flow = new Map<number, number>(), back = new Map<number, number>(), starts = from.filter((t) => d.open(t)).map(key);
  // Each tile is taken once: a search arrives on a used tile only to walk its route backwards.
  for (let n = 0; n < most; n++) {
    const prev = new Map<string, string | null>(), open: [number, boolean][] = [];
    for (const s of starts) if (!flow.has(s) && !back.has(s)) { open.push([s, true]); prev.set(`${s}o`, null); }
    let end: string | null = null;
    while (open.length && !end) {
      const [k, out] = open.shift()!, me = `${k}${out ? 'o' : 'i'}`, go = (q: number, o: boolean) => { const id = `${q}${o ? 'o' : 'i'}`; if (!prev.has(id)) { prev.set(id, me); open.push([q, o]); } };
      if (out && goal.has(k) && !flow.has(k) && !back.has(k)) { end = me; break; }
      const used = flow.has(k) || back.has(k);
      if (!out) { if (!used) go(k, true); else if (back.has(k)) go(back.get(k)!, true); continue; }
      if (used) go(k, false);
      for (const [x, y] of DIRS) { const t = { x: (k % 100) + x, y: Math.floor(k / 100) + y }, q = key(t); if (d.open(t) && flow.get(k) !== q) go(q, false); }
    }
    if (!end) return n;
    // Lay the new route, undoing any it walked backwards over.
    const path: string[] = []; for (let p: string | null = end; p; p = prev.get(p) ?? null) path.unshift(p);
    for (let i = 1; i < path.length; i++) {
      const a = parseInt(path[i - 1]), b = parseInt(path[i]);
      if (a === b) continue;
      if (path[i - 1].endsWith('i') && path[i].endsWith('o')) { if (flow.get(b) === a) flow.delete(b); if (back.get(a) === b) back.delete(a); } else { flow.set(a, b); back.set(b, a); }
    }
  }
  return most;
}

/** The same fighters as the place always has, in new groups: the captain's by the objective, the rest split two or three ways. */
function groups(d: Draft, all: ClassId[]): ClassId[][] {
  const rest = d.mix(all.filter((c) => c !== 'captain')), guard: ClassId[] = ['captain', ...rest.splice(0, 2)], n = rest.length;
  const sizes = d.pick(n > 6 ? [[4, n - 4], [n - 4, 4], [3, 2, n - 5], [2, 3, n - 5]] : [[3, n - 3], [2, n - 2], [2, 2, n - 4]]).filter((k) => k > 0);
  return [...sizes.map((k) => rest.splice(0, k)), guard];
}

/** One attempt at a place: null if it came out unfair. */
function attempt(base: GroundMap, r: { rng: number }): GroundMap | null {
  const recipe = RECIPES[base.theme], d = new Draft(...([recipe.w, recipe.h].map(([a, b]) => a + nextInt(r, b - a + 1)) as [number, number]), r), plan = recipe.make(d), { starts, evac, reactor } = plan;
  const front = { x: reactor.x, y: reactor.y - 1 };
  // No pockets nobody can get into.
  const reached = flood(d, starts[0]);
  let shut = 0;
  for (let y = 0; y < d.h; y++) for (let x = 0; x < d.w; x++) if (d.open({ x, y }) && !reached.has(key({ x, y }))) { if (++shut > 6 || d.at(x, y) === 2) return null; d.put(recipe.filler, x, y); }
  if (![front, ...evac, ...starts].every((t) => reached.has(key(t)))) return null;
  const land = around(starts[0], 2).filter((t) => t.y >= 0), goal = around(front, 2).filter((t) => t.y < reactor.y + 2);
  if (ways(d, land, goal, 3) < 3 || ways(d, goal, evac, 3) < 3) return null;
  // Neither walk is much longer or shorter than on the first maps.
  const bare = { map: { ...base, ...plan, pods: [], drops: [] }, pieces: plan.pieces, units: [] } as unknown as GroundState, far = (a: Tile, b: Tile) => walk(bare, { ...a, id: '', side: 'p1' } as Unit, 60).get(key(b))?.cost ?? 99;
  const climb = walk(bare, { ...starts[0], id: '', side: 'p1' } as Unit, 90);
  for (const p of plan.pieces) if (p.look === 'roof') for (let x = p.x; x < p.x + p.w; x++) for (let y = p.y; y < p.y + p.h; y++) if (!cell(bare, x, y) && !climb.has(key({ x, y }))) return null;
  const there = far(starts[0], front), home = far(front, evac[4]);
  if (there < 20 || there > 36 || home < 16 || home > 31) return null;
  // Who waits where: out of sight of the landing, each group a fair way from the next.
  const hidden = (t: Tile) => around(t, 2).every((q) => cell(bare, q.x, q.y) > 0 || starts.every((s) => !sees(bare, s, q))), roomy = (t: Tile) => d.open(t) && around(t).filter((q) => d.open(q)).length >= 6;
  const tile = (ok: (t: Tile) => boolean) => { for (let n = 0; n < 90; n++) { const t = { x: d.int(1, d.w - 2), y: d.int(8, d.h - 2) }; if (roomy(t) && ok(t) && hidden(t)) return t; } return null; };
  const roofs = plan.pieces.filter((p) => p.look === 'roof').flatMap((p) => Array.from({ length: p.w * p.h }, (_, i) => ({ x: p.x + (i % p.w), y: p.y + Math.floor(i / p.w) }))).filter((t) => !cell(bare, t.x, t.y));
  const pods: GroundMap['pods'] = [], all = groups(d, base.pods.flatMap((p) => p.cls)), close = base.theme === 'jungle' ? 12 : 14;
  for (const cls of [all.at(-1)!, ...all.slice(0, -1)]) {
    const guard = cls[0] === 'captain', at = tile((t) => (guard ? range(t, reactor) >= 1.5 && range(t, reactor) < 5 : range(t, starts[0]) >= close && range(t, reactor) > 5 && t.y < reactor.y + 2) && pods.every((p) => range(p.at, t) >= 7));
    // Some groups keep a roof as one end of their beat.
    const up = at && !guard && d.chance(0.4) ? d.mix(roofs).find((t) => range(t, at) <= 11 && range(t, starts[0]) >= close && hidden(t) && pods.every((p) => range(p.at, t) >= 5)) : null;
    const beat = up ?? (at && tile((t) => range(t, at) >= 3 && range(t, at) <= (guard ? 6 : 11) && range(t, starts[0]) >= close && (guard ? range(t, reactor) < 7 : pods.every((p) => range(p.at, t) >= 5))));
    if (!at || !beat) return null;
    pods.push({ cls, at, walk: beat });
  }
  // More land at the edges, from any side but yours.
  const drops: Tile[] = [], edge = d.mix([[0, 0.55], [0, 0.95], [1, 0.55], [1, 0.95]]);
  for (const [side, up] of edge) {
    const t = Array.from({ length: 30 }, () => ({ x: side ? d.w - 1 - d.int(0, 1) : d.int(0, 1), y: Math.min(d.h - 1, Math.round(d.h * up) + d.int(-3, 3)) })).find((q) => d.open(q) && reached.has(key(q)) && !evac.some((e) => range(e, q) < 4) && drops.every((o) => range(o, q) > 4));
    if (!t) return null;
    drops.push(t);
  }
  const map = { ...base, ...plan, pods: [...pods.slice(1), pods[0]], drops };
  return d.chance(0.5) ? mirror(map) : map;
}
/** The same map, left for right. */
function mirror(m: GroundMap): GroundMap {
  const t = (a: Tile) => ({ x: m.w - 1 - a.x, y: a.y }), b = <V extends Box>(a: V) => ({ ...a, x: m.w - a.x - a.w }), turn = (p: Piece) => (p.up === undefined ? b(p) : { ...b(p), up: [1, 0, 2, 3][p.up] });
  return { ...m, floors: m.floors.map(b), pieces: m.pieces.map(turn), reactor: t(m.reactor), starts: m.starts.map(t), drops: m.drops.map(t), evac: zone(m.w - 1 - m.evac.at(-1)!.x, m.evac[0].y, 4, 3), pods: m.pods.map((p) => ({ ...p, at: t(p.at), walk: t(p.walk) })) };
}

/** The battlefield for a mission: a new layout of one of `MAPS`. If chance never comes up with a fair one, the place as it was first drawn. */
export function makeMap(id: string, seed: number): GroundMap {
  const base = MAPS.find((m) => m.id === id) ?? MAPS[0], r = { rng: (Math.imul(seed, 0x9e3779b1) ^ Math.imul(MAPS.indexOf(base) + 1, 0x85ebca6b)) | 0 };
  for (let n = 0; n < 80; n++) { const m = attempt(base, r); if (m) return m; }
  return base;
}
