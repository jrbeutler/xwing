// The fleet AI: picks which ship to activate, its attacks and its maneuver by scoring, and defends with the
// shared suggestion. Deterministic (no randomness of its own).
import { fwd } from '@xw/core';
import { SPEED_SEGMENT, topSpeed } from './content';
import { attackOptions, expectedDamage, suggestDefense, suggestLocks, type AttackOption } from './combat';
import { canBank, hasToken, navigateAllowance, repairPoints, suggestRepair, suggestReroll, dialsNeeded } from './commands';
import { defOf, measure, onTable, poolAt, toolPath } from './geometry';
import { liveShips, maneuverOptions, resolveManeuver, shipById, type Nav } from './game';
import type { Command, DieColor, FleetCommand, FleetShip, FleetState, Table, Zone } from './types';
import { ZONES } from './types';

/** How much an attack is worth: expected damage, more when it gets through shields or can finish the ship. */
export function attackValue(s: FleetState, o: AttackOption): number {
  const t = shipById(s, o.target);
  const e = expectedDamage(o.pool);
  const through = Math.max(0, e - t.shields[o.zone]);
  const hullLeft = defOf(t).hull - t.damage;
  return e + through * 1.5 + (through >= hullLeft ? 4 : 0) + defOf(t).points / 200;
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

/** The most dice a zone of `a` at `pose` could put on any zone of `b` (quick measure, no line of sight). */
function bestShot(a: FleetShip, pose: FleetShip['pose'], b: FleetShip, from: Zone): { value: number; zone: Zone | null } {
  let best = { value: 0, zone: null as Zone | null };
  for (const zone of ZONES) {
    const m = measure(a, pose, from, b, b.pose, zone, [], true);
    if (!m) continue;
    const e = expectedDamage(poolAt(defOf(a).zones[from].dice, m.range));
    const v = e + Math.max(0, e - b.shields[zone]) * 0.8;
    if (v > best.value) best = { value: v, zone };
  }
  return best;
}

/** How much the AI fears the enemy's guns against its own (they move too, so less than 1). */
export let AI_CAUTION = 0.35;
export const setCaution = (v: number) => { AI_CAUTION = v; };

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
        const dmg = expectedDamage(poolAt(defOf(e).zones[from].dice, m.range));
        worst = Math.max(worst, dmg + Math.max(0, dmg - ship.shields[zone]) * 1.2);
      }
    }
    threat += worst;
  }
  // Keep heading room: the table edge straight ahead within two moves is a trap for slow ships.
  const ahead = { x: pose.x + fwd(pose.h).x * SPEED_SEGMENT * Math.max(1, speed) * 2, y: pose.y + fwd(pose.h).y * SPEED_SEGMENT * Math.max(1, speed) * 2 };
  const margin = Math.min(ahead.x, s.table.w - ahead.x, ahead.y, s.table.h - ahead.y);
  const edge = margin < 0 ? margin / 40 : 0;
  // With nothing in reach, close the distance to the nearest enemy.
  const nearest = Math.min(...enemies.map((e) => Math.hypot(e.pose.x - pose.x, e.pose.y - pose.y)));
  const approach = -nearest / (offense > 0 ? 900 : 300);
  // The next move must be able to stay on the table.
  const next = staysOnTable(at, pose, navs, s.table);
  return offense - threat * AI_CAUTION + edge + approach + (next ? 0 : -50);
}

/**
 * Whether a ship at `pose` can keep flying without leaving the table for as many moves as `navs` lists (the
 * Navigate it will have for each). Only looks ahead near an edge; stops at the first way through.
 */
export function staysOnTable(ship: FleetShip, pose: FleetShip['pose'], navs: Nav[], table: Table): boolean {
  if (!navs.length) return true;
  const reach = SPEED_SEGMENT * (topSpeed(defOf(ship)) + 1) * navs.length + 80;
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
    const nav = { speed: (dial ? 1 : 0) + (token ? 1 : 0), yaw: dial };
    token = false;
    return nav;
  });
}

/** The AI's move: the best-scoring maneuver, spending a Navigate token only when it's clearly worth it. */
export function chooseManeuver(s: FleetState, ship: FleetShip): { speed: number; clicks: number[]; useToken: boolean } {
  const pick = (useToken: boolean) => {
    let best = { speed: ship.speed, clicks: Array(ship.speed).fill(0) as number[] }, bestV = -Infinity;
    const next = futureNavs(s, ship, useToken);
    for (const m of maneuverOptions(ship, navigateAllowance(s, ship, useToken))) {
      const mv = resolveManeuver(s, ship, m.clicks);
      let v = mv.offTable ? -1000 : scorePose(s, ship, mv.final, m.speed, next);
      if (mv.collided) v -= 4;
      v -= Math.abs(m.speed - ship.speed) * 0.05 + m.clicks.reduce((a, c) => a + Math.abs(c), 0) * 0.01;
      if (v > bestV) { bestV = v; best = m; }
    }
    return { ...best, v: bestV };
  };
  const plain = pick(false);
  if (hasToken(ship, 'navigate')) {
    const withToken = pick(true);
    if (withToken.v > plain.v + 1.5) return { speed: withToken.speed, clicks: withToken.clicks, useToken: true };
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
  if (margin < 120 && !navSoon) return 'navigate';
  const missing = ZONES.reduce((a, z) => a + def.zones[z].shields - ship.shields[z], 0);
  if ((missing >= 3 || ship.damage >= 2) && !planned.slice(-1).includes('repair')) return 'repair';
  const enemies = liveShips(s).filter((e) => e.owner !== ship.owner);
  const nearest = Math.min(...enemies.map((e) => Math.hypot(e.pose.x - ship.pose.x, e.pose.y - ship.pose.y)));
  if (nearest < 420 + SPEED_SEGMENT * 3 * (ahead + 1)) return planned.slice(-1)[0] === 'concentrate' && ahead > 0 && margin < 300 ? 'navigate' : 'concentrate';
  return 'navigate';
}

/** Spend the revealed dial, or bank it: bank Concentrate Fire with nothing to shoot, Repair with nothing to fix. */
function revealChoice(s: FleetState, ship: FleetShip, c: Command): boolean {
  if (!canBank(ship, c)) return false;
  if (c === 'concentrate') return attackOptions(s, ship, []).length === 0;
  if (c === 'repair') return suggestRepair(s, ship, repairPoints(ship)).length === 0;
  return false;
}

/** The colour of die Concentrate Fire should add: black where it rolls, then blue, then red. */
export function concentrateColor(pool: Partial<Record<DieColor, number>>): DieColor | undefined {
  return (['black', 'blue', 'red'] as DieColor[]).find((c) => pool[c]);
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
      const def = shipById(s, atk.defender);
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
      return { type: 'lock', player: p.player, tokens: suggestLocks(s, shipById(s, atk.defender), atk, p.count) };
    }
    case 'defend': {
      const atk = s.attack!;
      return { type: 'defend', player: p.player, spend: suggestDefense(s, shipById(s, atk.defender), atk) };
    }
    case 'maneuver': {
      const m = chooseManeuver(s, shipById(s, p.shipId));
      return { type: 'maneuver', player: p.player, speed: m.speed, clicks: m.clicks, ...(m.useToken ? { useToken: true } : {}) };
    }
  }
}
