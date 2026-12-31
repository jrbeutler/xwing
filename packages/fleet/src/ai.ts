// The fleet AI: picks which ship to activate, its attacks and its maneuver by scoring, and defends with the
// shared suggestion. Deterministic (no randomness of its own).
import { fwd } from '@xw/core';
import { DISTANCE, RANGE, SPEED_SEGMENT, topSpeed } from './content';
import { attackOptions, expectedDamage, faceDamage, suggestDefense, suggestLocks, type AttackOption, type Defender } from './combat';
import {
  commandableSquadrons, hasKeyword, isEngaged, legalSquadronMove, liveSquadrons, moveReach, sqDefOf, squadronAttackOptions, squadronHull,
  squadronById, squadronGap, squadronPolygon, type SquadronAttackOption,
} from './squadrons';
import { commandReach, gearNavigate, maxShields, shipHull, shipPoints, shipShot } from './effects';
import { polygonDistance } from '@xw/core';
import { nearestDeploySpot, obstaclesUnder } from './obstacles';
import { shipTopSpeed } from './damage';
import { FACES } from './content';
import { canBank, hasToken, navigateAllowance, repairPoints, suggestRepair, suggestReroll, dialsNeeded } from './commands';
import { defOf, measure, onTable, toolPath, zonePolygon, shipPolygon } from './geometry';
import { liveShips, maneuverOptions, resolveManeuver, shipById, type Nav } from './game';
import type { Command, DicePool, DieColor, FleetCommand, FleetShip, FleetSquadron, FleetState, RangeBand, Table, Zone } from './types';
import { ZONES } from './types';

/** How much an attack is worth: expected damage, more when it gets through shields or can finish the ship. */
export function attackValue(s: FleetState, o: AttackOption): number {
  if (o.zone === null) {
    const q = squadronById(s, o.target);
    const e = expectedDamage(o.pool, o.refires);
    const left = squadronHull(q) - q.damage;
    return e * 0.8 + (e >= left ? 2.5 : 0) + (hasKeyword(q, 'bomber') ? 0.6 : 0) + sqDefOf(q).points / 100;
  }
  const t = shipById(s, o.target);
  const e = expectedDamage(o.pool, o.refires);
  const through = Math.max(0, e - t.shields[o.zone]);
  const hullLeft = shipHull(t) - t.damage;
  return e + through * 1.5 + (through >= hullLeft ? 4 : 0) + shipPoints(t) / 200;
}

/** The best two attacks from different zones, and their total value. */
function bestPair(s: FleetState, opts: AttackOption[]): { first: AttackOption | null; value: number } {
  let best: { first: AttackOption | null; value: number } = { first: null, value: 0 };
  const sorted = [...opts].sort((a, b) => attackValue(s, b) - attackValue(s, a));
  for (const a of sorted.slice(0, 12)) {
    const second = sorted.find((b) => b.from !== a.from);
    const v = attackValue(s, a) + (second ? attackValue(s, second) * 0.9 : 0);
    if (v > best.value) best = { first: a, value: v };
  }
  return best;
}

/** Average damage of a hull zone's guns at a ship at this range, with the ship's gear. */
const shotDamage = (a: FleetShip, from: Zone, range: RangeBand) => {
  const shot = shipShot(a, defOf(a).zones[from].dice, range, 'ship', false);
  return expectedDamage(shot.pool, shot.refires);
};

/** The most dice a zone of `a` at `pose` could put on any zone of `b` (quick measure, no line of sight). */
function bestShot(a: FleetShip, pose: FleetShip['pose'], b: FleetShip, from: Zone): { value: number; zone: Zone | null } {
  let best = { value: 0, zone: null as Zone | null };
  for (const zone of ZONES) {
    const m = measure(a, pose, from, b, b.pose, zone, [], true);
    if (!m) continue;
    const e = shotDamage(a, from, m.range);
    const v = e + Math.max(0, e - b.shields[zone]) * 0.8;
    if (v > best.value) best = { value: v, zone };
  }
  return best;
}

/** How much the AI fears the enemy's guns against its own (they move too, so less than 1). */
export let AI_CAUTION = 0.35;
export const setCaution = (v: number) => { AI_CAUTION = v; };

/** Hulls nearer than this feel crowded: hard to see, and a turn away from a collision. */
const HULL_ROOM = 110;
/**
 * The hull-to-hull distance a ship wants from an enemy: inside the range band where its best guns out-damage the
 * enemy's by the most (long for the Bastion, close for brawlers). Ties go to the longer range.
 */
export function preferredRange(ship: FleetShip, enemy: FleetShip): number {
  const best = (a: FleetShip, r: RangeBand) => Math.max(...ZONES.map((z) => shotDamage(a, z, r)));
  let band: RangeBand = 'long', top = -Infinity;
  for (const r of ['long', 'medium', 'close'] as const) {
    const v = best(ship, r) - best(enemy, r) * 0.6;
    if (v > top + 0.01) { top = v; band = r; }
  }
  return { long: (RANGE.medium + RANGE.long) / 2, medium: (RANGE.close + RANGE.medium) / 2, close: RANGE.close * 0.7 }[band];
}

/** How good it is for `ship` to end at `pose` with `speed`: guns on targets, weak zones away from enemy guns, room to move. */
export function scorePose(s: FleetState, ship: FleetShip, pose: FleetShip['pose'], speed: number, navs: Nav[] = futureNavs(s, ship)): number {
  const enemies = liveShips(s).filter((e) => e.owner !== ship.owner);
  const at = { ...ship, pose, speed };
  let offense = 0;
  const zoneBest = ZONES.map((from) => Math.max(0, ...enemies.map((e) => bestShot(at, pose, e, from).value)));
  zoneBest.sort((a, b) => b - a);
  offense = zoneBest[0] + zoneBest[1] * 0.9;
  let threat = 0;
  for (const e of enemies) {
    let worst = 0;
    for (const from of ZONES) {
      for (const zone of ZONES) {
        const m = measure(e, e.pose, from, at, pose, zone, [], true);
        if (!m) continue;
        const dmg = shotDamage(e, from, m.range);
        worst = Math.max(worst, dmg + Math.max(0, dmg - ship.shields[zone]) * 1.2);
      }
    }
    threat += worst;
  }
  // Keep heading room: the table edge straight ahead within two moves is a trap for slow ships.
  const ahead = { x: pose.x + fwd(pose.h).x * SPEED_SEGMENT * Math.max(1, speed) * 2, y: pose.y + fwd(pose.h).y * SPEED_SEGMENT * Math.max(1, speed) * 2 };
  const margin = Math.min(ahead.x, s.table.w - ahead.x, ahead.y, s.table.h - ahead.y);
  const edge = margin < 0 ? margin / 40 : 0;
  // Close to the range that suits its guns against the nearest enemy, and no closer; and keep clear of every hull.
  const poly = shipPolygon(ship, pose);
  const gaps = enemies.map((e) => ({ e, d: polygonDistance(poly, shipPolygon(e, e.pose)).d }));
  const near = gaps.reduce((a, b) => (b.d < a.d ? b : a), gaps[0] ?? { e: ship, d: 0 });
  const want = gaps.length ? preferredRange(ship, near.e) : 0;
  const approach = near.d > want ? -(near.d - want) / (offense > 0 ? 500 : 250) : -(want - near.d) / 120;
  const crowd = -[...gaps.map((g) => g.d), ...liveShips(s, ship.owner).filter((o) => o.id !== ship.id).map((o) => polygonDistance(poly, shipPolygon(o, o.pose)).d)]
    .reduce((a, d) => a + Math.max(0, 1 - d / HULL_ROOM), 0) * 2.5;
  // The next move must be able to stay on the table.
  const next = staysOnTable(at, pose, navs, s.table);
  return offense - threat * AI_CAUTION + edge + approach + crowd + (next ? 0 : -50);
}

/**
 * Whether a ship at `pose` can keep flying without leaving the table for as many moves as `navs` lists (the
 * Navigate it will have for each). Only looks ahead near an edge; stops at the first way through.
 */
export function staysOnTable(ship: FleetShip, pose: FleetShip['pose'], navs: Nav[], table: Table): boolean {
  if (!navs.length) return true;
  const reach = SPEED_SEGMENT * (topSpeed(defOf(ship)) + 1) * navs.length + 20;
  if (Math.min(pose.x, table.w - pose.x, pose.y, table.h - pose.y) > reach) return true;
  for (const m of maneuverOptions({ ...ship, pose }, navs[0])) {
    const end = toolPath(ship, pose, m.clicks).final;
    if (onTable(ship, end, table) && staysOnTable({ ...ship, speed: m.speed }, end, navs.slice(1), table)) return true;
  }
  return false;
}

/** The Navigate a ship can count on for each of its next moves (up to three, and no more than rounds left). */
export function futureNavs(s: FleetState, ship: FleetShip, tokenSpent = false): Nav[] {
  const left = Math.min(3, s.maxRounds - s.round);
  let token = !tokenSpent && hasToken(ship, 'navigate');
  return Array.from({ length: left }, (_, k) => {
    const dial = ship.dials[k] === 'navigate';
    const gear = gearNavigate(ship, dial);
    const nav = { speed: (dial ? 1 : 0) + (token ? 1 : 0) + gear.speed, yaw: dial || gear.yaw };
    token = false;
    return nav;
  });
}

/**
 * How much better a move must score to spend a Navigate token, or to use the extra speed an order gets from gear.
 * Found by simulation (scripts/gear.ts): with less, the AI is worse off for having them.
 */
const NAVIGATE_MARGIN = 3;

/** The AI's move: the best-scoring maneuver, spending a Navigate token only when it's clearly worth it. */
export function chooseManeuver(s: FleetState, ship: FleetShip): { speed: number; clicks: number[]; useToken: boolean } {
  const pick = (useToken: boolean) => {
    let best = { speed: ship.speed, clicks: Array(ship.speed).fill(0) as number[] }, bestV = -Infinity;
    const next = futureNavs(s, ship, useToken);
    const allowance = navigateAllowance(s, ship, useToken);
    // Speed beyond the usual that gear adds to a Navigate order (gear that works on every move is used freely).
    const dial = s.active?.shipId === ship.id && s.active.dial === 'navigate';
    const usual = allowance.speed - (gearNavigate(ship, dial).speed - gearNavigate(ship, false).speed);
    for (const m of maneuverOptions(ship, allowance)) {
      const mv = resolveManeuver(s, ship, m.clicks);
      let v = mv.offTable ? -1000 : scorePose(s, ship, mv.final, m.speed, next);
      if (mv.collided) v -= 4;
      // Obstacles where it would end: rocks and debris hurt, a station mends.
      for (const o of obstaclesUnder(s, { ...ship, pose: mv.final })) v += o.kind === 'asteroid' ? -2.5 : o.kind === 'debris' ? -1.8 : ship.damage > 0 || ZONES.some((z) => ship.shields[z] < maxShields(ship, z)) ? 1.2 : 0;
      v -= Math.abs(m.speed - ship.speed) * 0.05 + m.clicks.reduce((a, c) => a + Math.abs(c), 0) * 0.01;
      v -= Math.max(0, Math.abs(m.speed - ship.speed) - usual) * NAVIGATE_MARGIN;
      if (v > bestV) { bestV = v; best = m; }
    }
    return { ...best, v: bestV };
  };
  const plain = pick(false);
  if (hasToken(ship, 'navigate')) {
    const withToken = pick(true);
    if (withToken.v > plain.v + NAVIGATE_MARGIN) return { speed: withToken.speed, clicks: withToken.clicks, useToken: true };
  }
  return { speed: plain.speed, clicks: plain.clicks, useToken: false };
}

// ---------------- commands ----------------

/**
 * The dial for a ship `ahead` rounds from now. Navigate when its course runs toward an edge (or it's slow and
 * far from the enemy), Repair when it's badly hurt, else Concentrate Fire once the enemy is near enough.
 */
export function chooseDial(s: FleetState, ship: FleetShip, ahead: number, planned: Command[]): Command {
  const def = defOf(ship);
  const travel = SPEED_SEGMENT * Math.max(1, ship.speed) * (ahead + 1.5);
  const f = fwd(ship.pose.h);
  const tip = { x: ship.pose.x + f.x * travel, y: ship.pose.y + f.y * travel };
  const margin = Math.min(tip.x, s.table.w - tip.x, tip.y, s.table.h - tip.y);
  const navSoon = planned.slice(-2).includes('navigate');
  if (margin < 200 && !navSoon) return 'navigate';
  const missing = ZONES.reduce((a, z) => a + maxShields(ship, z) - ship.shields[z], 0);
  if ((missing >= 3 || ship.damage >= 2) && !planned.slice(-1).includes('repair')) return 'repair';
  const enemies = liveShips(s).filter((e) => e.owner !== ship.owner);
  const nearest = Math.min(...enemies.map((e) => Math.hypot(e.pose.x - ship.pose.x, e.pose.y - ship.pose.y)));
  // A Squadron order when it has squadrons close by and the enemy is getting near.
  const wing = liveSquadrons(s, ship.owner).filter((q) => Math.hypot(q.pose.x - ship.pose.x, q.pose.y - ship.pose.y) < commandReach(ship) + 120).length;
  if (wing >= Math.min(2, defOf(ship).squadron) && ahead <= 1 && nearest < 1300 && planned.slice(-1)[0] !== 'squadron') return 'squadron';
  if (nearest < 850 + SPEED_SEGMENT * 3 * (ahead + 1)) return planned.slice(-1)[0] === 'concentrate' && ahead > 0 && margin < 450 ? 'navigate' : 'concentrate';
  return 'navigate';
}

/** Spend the revealed dial, or bank it: bank Concentrate Fire with nothing to shoot, Repair with nothing to fix. */
function revealChoice(s: FleetState, ship: FleetShip, c: Command): boolean {
  if (!canBank(ship, c)) return false;
  if (c === 'concentrate') return attackOptions(s, ship, []).length === 0;
  if (c === 'repair') return suggestRepair(s, ship, repairPoints(ship)).length === 0;
  if (c === 'squadron') return commandableSquadrons(s, ship).length === 0;
  return false;
}

/** The colour of die Concentrate Fire should add: black where it rolls, then blue, then red. */
export function concentrateColor(pool: Partial<Record<DieColor, number>>): DieColor | undefined {
  return (['black', 'blue', 'red'] as DieColor[]).find((c) => pool[c]);
}

// ---------------- squadrons ----------------

const unit = (s: FleetState, id: string): Defender => s.ships.find((x) => x.id === id) ?? squadronById(s, id);

/** Average damage of a pool against a ship from a squadron (crits count only for Bombers). */
function squadronPoolDamage(pool: DicePool, bomber: boolean) {
  const dmg = faceDamage({ weakCrits: !bomber });
  return (['red', 'blue', 'black'] as DieColor[]).reduce((a, c) => a + (pool[c] ?? 0) * FACES[c].reduce((x, f) => x + dmg(f), 0) / 8, 0);
}

/** How much a squadron attack is worth: kills and bombers among squadrons; damage through the shields on ships. */
export function squadronAttackValue(s: FleetState, q: FleetSquadron, o: SquadronAttackOption): number {
  if (o.zone === null) {
    const t = squadronById(s, o.target);
    const e = expectedDamage(o.pool);
    return e + (e >= squadronHull(t) - t.damage ? 2.5 : 0) + (hasKeyword(t, 'bomber') ? 1 : 0);
  }
  const t = shipById(s, o.target);
  const e = squadronPoolDamage(o.pool, hasKeyword(q, 'bomber'));
  const through = Math.max(0, e - t.shields[o.zone]);
  return e * 0.4 + through * 1.6;
}

/** How good a spot is for a squadron: something worth attacking from it next, or getting closer to it; bombers keep clear of fighters. */
function squadronSpotValue(s: FleetState, q: FleetSquadron, p: { x: number; y: number }): number {
  const def = sqDefOf(q);
  const bomber = def.keywords.includes('bomber');
  const me = squadronPolygon(p);
  let best = 0;
  let nearest = Infinity;
  const enemySq = liveSquadrons(s).filter((e) => e.owner !== q.owner);
  for (const e of enemySq) {
    const gap = squadronGap(e.pose, p);
    const want = (hasKeyword(e, 'bomber') ? 1.4 : 1) * (bomber ? 0.3 : 1);
    if (gap <= DISTANCE[1]) best = Math.max(best, expectedDamage(def.antiSquadron) * want);
    if (!bomber) nearest = Math.min(nearest, gap / want);
  }
  for (const sh of liveShips(s)) {
    if (sh.owner === q.owner) continue;
    for (const z of ZONES) {
      const zp = zonePolygon(sh, sh.pose, z);
      if (zp.length < 3) continue;
      const d = polygonDistance(me, zp).d;
      const e = squadronPoolDamage(def.battery, bomber);
      if (d <= DISTANCE[1]) best = Math.max(best, e * 0.4 + Math.max(0, e - sh.shields[z]) * 1.6);
      if (bomber || !enemySq.length) nearest = Math.min(nearest, d);
    }
  }
  // Bombers don't want to be tied up by enemy fighters.
  const engagers = enemySq.filter((e) => !hasKeyword(e, 'heavy') && squadronGap(e.pose, p) <= DISTANCE[1]).length;
  const danger = bomber ? engagers * 1.5 : 0;
  return best * 2 - danger - (Number.isFinite(nearest) ? nearest / 240 : 0);
}

/** Where to move a squadron: the best-scoring legal spot in reach (or null to stay). */
export function chooseSquadronMove(s: FleetState, q: FleetSquadron): { x: number; y: number } | null {
  const reach = moveReach(q);
  let best: { x: number; y: number } | null = null, bestV = squadronSpotValue(s, q, q.pose) + 0.05;
  for (let r = 15; r <= reach; r += 15) {
    const n = Math.max(8, Math.round((2 * Math.PI * r) / 25));
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const p = { x: q.pose.x + Math.cos(a) * r, y: q.pose.y + Math.sin(a) * r };
      if (!legalSquadronMove(s, q, p.x, p.y)) continue;
      const v = squadronSpotValue(s, q, p);
      if (v > bestV) { bestV = v; best = p; }
    }
  }
  return best;
}

function squadronDecision(s: FleetState, q: FleetSquadron, canMove: boolean, canAttack: boolean): FleetCommand {
  const player = q.owner;
  const opts = canAttack ? squadronAttackOptions(s, q) : [];
  const ranked = opts.map((o) => ({ o, v: squadronAttackValue(s, q, o) })).sort((a, b) => b.v - a.v);
  if (ranked.length && ranked[0].v > 0.3) {
    const { o } = ranked[0];
    return { type: 'squadronAttack', player, target: o.target, ...(o.zone ? { zone: o.zone } : {}) };
  }
  if (canMove) {
    const to = chooseSquadronMove(s, q);
    if (to) return { type: 'squadronMove', player, x: to.x, y: to.y };
  }
  return { type: 'squadronDone', player };
}

/** Which squadron to activate next: one with a good attack now, else one with somewhere to go. */
function pickSquadron(s: FleetState, list: FleetSquadron[]): FleetSquadron | null {
  let pick: FleetSquadron | null = null, pv = -Infinity;
  for (const q of list) {
    const atk = Math.max(0, ...squadronAttackOptions(s, q).map((o) => squadronAttackValue(s, q, o)));
    const v = atk * 2 + (isEngaged(s, q) ? 0 : 0.5) + (hasKeyword(q, 'bomber') ? 0.3 : 0);
    if (v > pv) { pv = v; pick = q; }
  }
  return pick;
}

export function fleetDecide(s: FleetState): FleetCommand {
  const p = s.pending;
  if (!p) throw new Error('nothing to decide');
  switch (p.kind) {
    case 'activate': {
      const mine = liveShips(s, p.player).filter((sh) => !sh.activated);
      let pick = mine[0], pv = -Infinity;
      for (const sh of mine) {
        const v = bestPair(s, attackOptions(s, sh, [])).value - defOf(sh).command * 0.01;
        if (v > pv) { pv = v; pick = sh; }
      }
      return { type: 'activate', player: p.player, shipId: pick.id };
    }
    case 'commands': {
      const player = p.players[0];
      const dials: Record<string, Command[]> = {};
      for (const sh of liveShips(s, player)) {
        const planned = sh.dials.filter((d): d is Command => d !== 'hidden');
        const set: Command[] = [];
        for (let k = 0; k < dialsNeeded(sh); k++) set.push(chooseDial(s, sh, planned.length + set.length, [...planned, ...set]));
        dials[sh.id] = set;
      }
      return { type: 'setDials', player, dials };
    }
    case 'reveal':
      return { type: 'reveal', player: p.player, bank: revealChoice(s, shipById(s, p.shipId), p.command) };
    case 'repair': {
      const ship = shipById(s, p.shipId);
      const dialPlan = suggestRepair(s, ship, p.points);
      const both = p.tokenPoints ? suggestRepair(s, ship, p.points + p.tokenPoints) : dialPlan;
      // The token only when the dial alone leaves real damage unfixed.
      const useToken = p.tokenPoints > 0 && (p.points === 0 ? both.length > 0 && (ship.damage > 0 || both.length >= 2) : both.length > dialPlan.length);
      return { type: 'repair', player: p.player, useToken, actions: useToken ? both : dialPlan };
    }
    case 'reroll': {
      const atk = s.attack!;
      const def = unit(s, atk.defender);
      const useful = def.tokens.some((t) => t.state !== 'discarded');
      return { type: 'reroll', player: p.player, die: suggestReroll(atk.dice, useful) };
    }
    case 'attack': {
      const ship = shipById(s, p.shipId);
      const { first } = bestPair(s, attackOptions(s, ship));
      if (!first) return { type: 'endAttacks', player: p.player };
      const cf = s.active?.dial === 'concentrate' && !s.active.concentrateDial ? concentrateColor(first.pool) : undefined;
      return { type: 'attack', player: p.player, from: first.from, target: first.target, zone: first.zone, ...(cf ? { concentrate: cf } : {}) };
    }
    case 'locks': {
      const atk = s.attack!;
      return { type: 'lock', player: p.player, tokens: suggestLocks(s, unit(s, atk.defender), atk, p.count) };
    }
    case 'defend': {
      const atk = s.attack!;
      return { type: 'defend', player: p.player, spend: suggestDefense(s, unit(s, atk.defender), atk) };
    }
    case 'maneuver': {
      const m = chooseManeuver(s, shipById(s, p.shipId));
      return { type: 'maneuver', player: p.player, speed: m.speed, clicks: m.clicks, ...(m.useToken ? { useToken: true } : {}) };
    }
    case 'squadronCommand': {
      const ship = shipById(s, p.shipId);
      const list = commandableSquadrons(s, ship).filter((q) => liveShips(s).some((e) => e.owner !== q.owner && Math.hypot(e.pose.x - q.pose.x, e.pose.y - q.pose.y) < RANGE.long * 2)
        || liveSquadrons(s).some((e) => e.owner !== q.owner && squadronGap(e.pose, q.pose) < DISTANCE[5] + DISTANCE[1]));
      const q = pickSquadron(s, list);
      return { type: 'commandSquadron', player: p.player, squadronId: q ? q.id : null };
    }
    case 'squadronActivate': {
      const q = pickSquadron(s, liveSquadrons(s, p.player).filter((x) => !x.activated))!;
      return { type: 'activateSquadron', player: p.player, squadronId: q.id };
    }
    case 'squadron':
      return squadronDecision(s, squadronById(s, p.squadronId), p.canMove, p.canAttack);
    case 'deploy': {
      // The default line-up spot, or the nearest legal one; ships start at speed 2.
      const ship = s.ships.find((x) => x.id === p.unitId);
      const u = ship ?? squadronById(s, p.unitId);
      const spot = nearestDeploySpot(s, u, u.pose);
      if (!spot) return { type: 'autoDeploy', player: p.player };
      return { type: 'deploy', player: p.player, unitId: u.id, x: spot.x, y: spot.y, ...(ship ? { speed: Math.min(2, shipTopSpeed(ship)) } : {}) };
    }
  }
}
