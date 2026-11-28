// The fleet AI: picks which ship to activate, its attacks and its maneuver by scoring, and defends with the
// shared suggestion. Deterministic (no randomness of its own).
import { fwd } from '@xw/core';
import { SPEED_SEGMENT, TABLE } from './content';
import { attackOptions, expectedDamage, suggestDefense, suggestLocks, type AttackOption } from './combat';
import { defOf, measure, onTable, poolAt, toolPath } from './geometry';
import { liveShips, maneuverOptions, resolveManeuver, shipById } from './game';
import type { FleetCommand, FleetShip, FleetState, Zone } from './types';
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
export function scorePose(s: FleetState, ship: FleetShip, pose: FleetShip['pose'], speed: number): number {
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
  const margin = Math.min(ahead.x, TABLE.w - ahead.x, ahead.y, TABLE.h - ahead.y);
  const edge = margin < 0 ? margin / 40 : 0;
  // With nothing in reach, close the distance to the nearest enemy.
  const nearest = Math.min(...enemies.map((e) => Math.hypot(e.pose.x - pose.x, e.pose.y - pose.y)));
  const approach = -nearest / (offense > 0 ? 900 : 300);
  // The next move must be able to stay on the table.
  const next = maneuverOptions(at).some((m) => onTable(at, toolPath(at, pose, m.clicks).final));
  return offense - threat * AI_CAUTION + edge + approach + (next ? 0 : -50);
}

export function chooseManeuver(s: FleetState, ship: FleetShip): { speed: number; clicks: number[] } {
  let best = { speed: ship.speed, clicks: Array(ship.speed).fill(0) as number[] }, bestV = -Infinity;
  for (const m of maneuverOptions(ship)) {
    const mv = resolveManeuver(s, ship, m.clicks);
    let v = mv.offTable ? -1000 : scorePose(s, ship, mv.final, m.speed);
    if (mv.collided) v -= 4;
    v -= Math.abs(m.speed - ship.speed) * 0.05 + m.clicks.reduce((a, c) => a + Math.abs(c), 0) * 0.01;
    if (v > bestV) { bestV = v; best = m; }
  }
  return best;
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
    case 'attack': {
      const ship = shipById(s, p.shipId);
      const { first } = bestPair(s, attackOptions(s, ship));
      return first ? { type: 'attack', player: p.player, from: first.from, target: first.target, zone: first.zone } : { type: 'endAttacks', player: p.player };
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
      return { type: 'maneuver', player: p.player, speed: m.speed, clicks: m.clicks };
    }
  }
}
