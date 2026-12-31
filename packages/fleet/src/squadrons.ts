// Squadrons: round-based fighter groups. Geometry (bases, distance bands), engagement, movement, attack options,
// the Squadron order's reach, and how damage lands on a squadron.
import { dist, pointInPolygon, polygonDistance, polygonsOverlap, segmentIntersectsPolygon, vec, type Polygon, type Pose, type Vec2 } from '@xw/core';
import { DEPLOY_DEPTH, DISTANCE, FACE_DAMAGE, SQUADRONS, SQUADRON_RADIUS, TABLE } from './content';
import { commandReach, obstruct, orderedShot } from './effects';
import { clipToArc, poolSize, rangeBand, shipPolygon, targetPoint, zonePolygon } from './geometry';
import type { AttackInProgress, DicePool, DieColor, Face, FleetShip, FleetSquadron, FleetState, Keyword, RangeBand, SquadronDef, Spend, Table, Zone } from './types';
import { ZONES } from './types';

export const sqDefOf = (s: Pick<FleetSquadron, 'typeId'>): SquadronDef => SQUADRONS[s.typeId];
/** From this initiative a leader is an ace. */
export const VETERAN = 4;
export const isVeteran = (q: Pick<FleetSquadron, 'leader'>) => (q.leader?.initiative ?? 0) >= VETERAN;
/** A squadron's full hull: a leader adds one. */
export const squadronHull = (q: Pick<FleetSquadron, 'typeId' | 'leader'>) => sqDefOf(q).hull + (q.leader ? 1 : 0);
export const hasKeyword = (s: Pick<FleetSquadron, 'typeId'>, k: Keyword) => sqDefOf(s).keywords.includes(k);
export const liveSquadrons = (s: FleetState, owner?: string) => s.squadrons.filter((q) => !q.destroyed && (owner === undefined || q.owner === owner));
export const isSquadronId = (s: FleetState, id: string) => s.squadrons.some((q) => q.id === id);
export function squadronById(s: FleetState, id: string) {
  const q = s.squadrons.find((x) => x.id === id);
  if (!q) throw new Error(`no squadron ${id}`);
  return q;
}

/** A squadron's round base as a 16-sided polygon (CCW), for measuring against ships and arcs. */
export function squadronPolygon(p: Vec2, r = SQUADRON_RADIUS): Polygon {
  return Array.from({ length: 16 }, (_, i) => {
    const a = (i / 16) * Math.PI * 2;
    return vec(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r);
  });
}

/** Base-to-base distance between two squadrons. */
export const squadronGap = (a: Vec2, b: Vec2) => Math.max(0, dist(a, b) - 2 * SQUADRON_RADIUS);
/** Base-to-base distance from a squadron to a ship. */
export const squadronToShip = (q: Vec2, ship: FleetShip) => polygonDistance(squadronPolygon(q), shipPolygon(ship, ship.pose)).d;

/** The distance band (1-5) of a base-to-base distance, or null beyond 5. */
export function distanceBand(d: number): number | null {
  for (let b = 1; b < DISTANCE.length; b++) if (d <= DISTANCE[b]) return b;
  return null;
}

/** Enemy squadrons engaging this one: within distance 1, and not Heavy. */
export function engagedBy(s: FleetState, q: FleetSquadron): FleetSquadron[] {
  return liveSquadrons(s).filter((e) => e.owner !== q.owner && !hasKeyword(e, 'heavy') && squadronGap(e.pose, q.pose) <= DISTANCE[1]);
}
export const isEngaged = (s: FleetState, q: FleetSquadron) => engagedBy(s, q).length > 0;

/** Whether a squadron base fits at `p`: on the table, clear of ships and other squadrons. */
export function squadronFits(s: FleetState, q: FleetSquadron, p: Vec2): boolean {
  const table: Table = s.table ?? TABLE;
  const r = SQUADRON_RADIUS;
  if (p.x < r || p.y < r || p.x > table.w - r || p.y > table.h - r) return false;
  const poly = squadronPolygon(p);
  if (s.ships.some((sh) => !sh.destroyed && polygonsOverlap(poly, shipPolygon(sh, sh.pose)))) return false;
  return !s.squadrons.some((o) => o.id !== q.id && !o.destroyed && dist(o.pose, p) < 2 * r - 0.01);
}

/** How far a squadron may move (centre to centre): its speed's distance band. */
export const moveReach = (q: FleetSquadron) => DISTANCE[Math.min(DISTANCE.length - 1, sqDefOf(q).speed)];

export function legalSquadronMove(s: FleetState, q: FleetSquadron, x: number, y: number): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  if (dist(q.pose, { x, y }) > moveReach(q) + 1e-6) return false;
  return squadronFits(s, q, { x, y });
}

export interface SquadronAttackOption {
  target: string;
  /** The ship's hull zone attacked, or null for a squadron. */
  zone: Zone | null;
  pool: DicePool;
  obstructed: boolean;
  /** Gear of the ship that ordered it into action that adds to this attack. */
  gear: string[];
}

/** Whether the line between two points passes through a ship other than those listed (one die fewer). */
function obstructedBy(s: FleetState, a: Vec2, b: Vec2, except: string[]) {
  return s.ships.some((o) => !o.destroyed && !except.includes(o.id) && segmentIntersectsPolygon(a, b, shipPolygon(o, o.pose)))
    || (s.obstacles ?? []).some((o) => segmentIntersectsPolygon(a, b, o.polygon));
}

/**
 * What a squadron can attack: enemies at distance 1. Engaged, it may attack only the squadrons engaging it (only
 * Escorts, if any of them is one), and no ships. Squadrons use their anti-squadron guns; ships take the battery,
 * against a hull zone in reach whose line of sight doesn't cross the ship's other zones.
 */
export function squadronAttackOptions(s: FleetState, q: FleetSquadron): SquadronAttackOption[] {
  const def = sqDefOf(q);
  const out: SquadronAttackOption[] = [];
  // Ordered into action by a ship: that ship's gear may add guns.
  const by = s.activeSquadron?.id === q.id && s.activeSquadron.commanded ? s.ships.find((x) => x.id === s.squadronOrder?.shipId) : undefined;
  // An ace adds a blue shot to every attack.
  const guns = (p: DicePool) => { const led = isVeteran(q) ? { ...p, blue: (p.blue ?? 0) + 1 } : p; return by ? orderedShot(by, led) : { pool: led, gear: [] }; };
  const engaging = engagedBy(s, q);
  let targets: FleetSquadron[] = engaging.length
    ? engaging
    : liveSquadrons(s).filter((e) => e.owner !== q.owner && squadronGap(e.pose, q.pose) <= DISTANCE[1]);
  const escorts = engaging.filter((e) => hasKeyword(e, 'escort'));
  if (escorts.length) targets = escorts;
  if (poolSize(def.antiSquadron)) for (const t of targets) {
    const ob = obstructedBy(s, q.pose, t.pose, []);
    const { pool: full, gear } = guns(def.antiSquadron);
    const pool = ob ? obstruct(full) : full;
    if (poolSize(pool)) out.push({ target: t.id, zone: null, pool, obstructed: ob, gear });
  }
  if (engaging.length || !poolSize(def.battery)) return out;
  const me = squadronPolygon(q.pose);
  for (const sh of s.ships) {
    if (sh.destroyed || sh.owner === q.owner) continue;
    for (const zone of ZONES) {
      const zp = zonePolygon(sh, sh.pose, zone);
      if (zp.length < 3 || polygonDistance(me, zp).d > DISTANCE[1]) continue;
      // Line of sight to the zone's targeting point must not cross the ship's other zones.
      const tp = targetPoint(sh, sh.pose, zone);
      const others = ZONES.filter((z) => z !== zone).map((z) => zonePolygon(sh, sh.pose, z));
      let blocked = false;
      for (let i = 1; i < 32 && !blocked; i++) {
        const t = i / 32;
        const pt = vec(q.pose.x + (tp.x - q.pose.x) * t, q.pose.y + (tp.y - q.pose.y) * t);
        if (pointInPolygon(pt, zp)) continue;
        if (others.some((o) => o.length >= 3 && pointInPolygon(pt, o))) blocked = true;
      }
      if (blocked) continue;
      const ob = obstructedBy(s, q.pose, tp, [sh.id]);
      const { pool: full, gear } = guns(def.battery);
      const pool = ob ? obstruct(full) : full;
      if (poolSize(pool)) out.push({ target: sh.id, zone, pool, obstructed: ob, gear });
    }
  }
  return out;
}

/** A ship zone's attack on a squadron: in its arc and range (normal rules), with the ship's anti-squadron guns. */
export function measureShipToSquadron(s: FleetState, ship: FleetShip, from: Zone, q: FleetSquadron): { range: RangeBand; obstructed: boolean } | null {
  const target = clipToArc(ship, ship.pose, from, squadronPolygon(q.pose));
  if (target.length < 3) return null;
  const range = rangeBand(polygonDistance(zonePolygon(ship, ship.pose, from), target).d);
  if (!range) return null;
  const obstructed = obstructedBy(s, targetPoint(ship, ship.pose, from), q.pose, [ship.id]);
  return { range, obstructed };
}

/** Friendly squadrons a ship's Squadron order can activate: not yet activated, within close-medium range. */
export function commandableSquadrons(s: FleetState, ship: FleetShip): FleetSquadron[] {
  return liveSquadrons(s, ship.owner).filter((q) => !q.activated && squadronToShip(q.pose, ship) <= commandReach(ship));
}

/** Damage a face deals in this attack: a squadron without Bomber does no harm to ships with critical hits. */
export function faceDamageFor(s: FleetState, atk: Pick<AttackInProgress, 'attacker' | 'zone'>): (f: Face) => number {
  const sq = s.squadrons.find((q) => q.id === atk.attacker);
  if (sq && atk.zone && !hasKeyword(sq, 'bomber')) return (f) => (f === 'crit' ? 0 : f === 'hitcrit' ? 1 : FACE_DAMAGE[f]);
  return (f) => FACE_DAMAGE[f];
}

export interface SquadronDefenseResult {
  dice: AttackInProgress['dice'];
  spent: { token: number; kind: SquadronDef['defense'][number]; die?: number; reroll?: Face }[];
  total: number;
  hull: number;
}

/**
 * Damage on a squadron after its defense tokens: Scatter cancels the whole attack, Brace halves it (rounded up),
 * Evade cancels (long) or rerolls (medium) the heaviest die. Squadrons have no shields: it all goes on the hull.
 */
export function resolveSquadronDefense(q: FleetSquadron, atk: AttackInProgress, spend: Spend[], reroll: (c: DieColor) => Face, dmg: (f: Face) => number = (f) => FACE_DAMAGE[f]): SquadronDefenseResult {
  let dice = atk.dice.map((d) => ({ ...d }));
  const spent: SquadronDefenseResult['spent'] = [];
  let braced = false, scattered = false;
  for (const sp of spend) {
    const kind = q.tokens[sp.token].kind;
    if (kind === 'scatter') { scattered = true; spent.push({ token: sp.token, kind }); }
    else if (kind === 'brace') { braced = true; spent.push({ token: sp.token, kind }); }
    else if (kind === 'evade' && sp.die !== undefined && dice[sp.die]) {
      if (atk.range === 'long') { spent.push({ token: sp.token, kind, die: sp.die }); dice = dice.filter((_, i) => i !== sp.die); }
      else { const f = reroll(dice[sp.die].color); spent.push({ token: sp.token, kind, die: sp.die, reroll: f }); dice[sp.die] = { ...dice[sp.die], face: f }; }
    }
  }
  let total = scattered ? 0 : dice.reduce((a, d) => a + dmg(d.face), 0);
  if (braced) total = Math.ceil(total / 2);
  return { dice, spent, total, hull: total };
}

/** Where a player's squadrons start: a row just ahead of their ships. */
export function squadronDeployPoses(count: number, home: 'near' | 'far', table: Table = TABLE): Pose[] {
  const gap = Math.min(110, (table.w - 80) / Math.max(1, count));
  const y = DEPLOY_DEPTH + 215;
  return Array.from({ length: count }, (_, i) => {
    const x = table.w / 2 + (i - (count - 1) / 2) * gap;
    return home === 'near' ? { x, y, h: Math.PI / 2 } : { x: table.w - x, y: table.h - y, h: -Math.PI / 2 };
  });
}

/**
 * Push squadrons out from under a ship that ended its move on them: each to the nearest free spot (the tabletop has
 * the opponent place them; here the engine does). Returns the moves made.
 */
export function displaceSquadrons(s: FleetState, ship: FleetShip): { id: string; from: Pose; to: Pose }[] {
  const poly = shipPolygon(ship, ship.pose);
  const moves: { id: string; from: Pose; to: Pose }[] = [];
  for (const q of liveSquadrons(s)) {
    if (!polygonsOverlap(squadronPolygon(q.pose), poly)) continue;
    const from = { ...q.pose };
    let placed = false;
    for (let r = 10; r < 400 && !placed; r += 8) {
      for (let k = 0; k < 16 && !placed; k++) {
        const a = (k / 16) * Math.PI * 2;
        const p = { x: q.pose.x + Math.cos(a) * r, y: q.pose.y + Math.sin(a) * r };
        if (squadronFits(s, q, p)) { q.pose = { ...p, h: q.pose.h }; placed = true; }
      }
    }
    if (placed) moves.push({ id: q.id, from, to: { ...q.pose } });
  }
  return moves;
}

/** Face a squadron toward where it moved (for the models only). */
export const headingTo = (a: Vec2, b: Vec2, h: number) => (dist(a, b) > 1 ? Math.atan2(b.y - a.y, b.x - a.x) : h);
