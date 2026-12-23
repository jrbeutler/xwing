// What fleet gear does in play: upgrades and commanders are lists of effects (gear.ts), read only here. The rules,
// the AI and the client ask for a ship's hull, engineering, dice and so on through these helpers.
import { COMMAND_REACH, DICE_AT } from './content';
import { COMMANDERS, FLEET_UPGRADES } from './gear';
import { defOf, poolAt, poolSize } from './geometry';
import type { DicePool, DieColor, FittedUpgrade, FleetEffect, FleetShip, RangeBand, ShotCondition, Zone } from './types';

type Kind = FleetEffect['kind'];
type OfKind<K extends Kind> = Extract<FleetEffect, { kind: K }>;
/** An effect in play and where it comes from; `fitted` holds its uses when it's limited. */
export interface ActiveFleetEffect<K extends Kind> { source: string; effect: OfKind<K>; fitted?: FittedUpgrade }
type Geared = Pick<FleetShip, 'typeId'> & Partial<Pick<FleetShip, 'upgrades' | 'commander' | 'flagship'>>;

/** An upgrade or commander by id. */
export const gearOf = (id: string) => FLEET_UPGRADES[id] ?? COMMANDERS[id];

/** A ship's effects of one kind that still work: its own upgrades, then its fleet's commander. */
export function fleetEffects<K extends Kind>(ship: Geared, kind: K): ActiveFleetEffect<K>[] {
  const out: ActiveFleetEffect<K>[] = [];
  for (const fitted of ship.upgrades ?? []) {
    if (fitted.uses === 0) continue;
    for (const e of FLEET_UPGRADES[fitted.id]?.effects ?? []) if (e.kind === kind) out.push({ source: fitted.id, effect: e as OfKind<K>, fitted });
  }
  if (ship.commander) for (const e of COMMANDERS[ship.commander]?.effects ?? []) if (e.kind === kind) out.push({ source: ship.commander, effect: e as OfKind<K> });
  return out;
}

/** Use up one of a limited upgrade's uses (nothing for the rest). Mutates. */
export const spendUse = (a: { fitted?: FittedUpgrade }) => { if (a.fitted?.uses) a.fitted.uses--; };

const stat = (ship: Geared, k: OfKind<'stat'>['stat']) => fleetEffects(ship, 'stat').reduce((a, x) => a + (x.effect.stat === k ? x.effect.delta : 0), 0);

export const shipHull = (ship: Geared) => defOf(ship).hull + stat(ship, 'hull');
export const squadronValue = (ship: Geared) => defOf(ship).squadron + stat(ship, 'squadron');
export const baseEngineering = (ship: Geared) => defOf(ship).engineering + stat(ship, 'engineering');
/** Most command tokens it can hold. */
export const tokenLimit = (ship: Geared) => defOf(ship).command + stat(ship, 'tokens');
/** How far its Squadron orders reach. */
export const commandReach = (ship: Geared) => COMMAND_REACH + stat(ship, 'reach');
/** A hull zone's full shields. */
export const maxShields = (ship: Geared, zone: Zone) =>
  defOf(ship).zones[zone].shields + fleetEffects(ship, 'shields').reduce((a, x) => a + (x.effect.zones.includes(zone) ? x.effect.delta : 0), 0);

/** What the ship is worth: hull, upgrades, and the commander if it's the flagship. */
export const shipPoints = (ship: Geared) => defOf(ship).points
  + (ship.upgrades ?? []).reduce((a, u) => a + (FLEET_UPGRADES[u.id]?.points ?? 0), 0)
  + (ship.flagship && ship.commander ? COMMANDERS[ship.commander].points : 0);

/** Speed change and extra turn from gear, on a move with or without a Navigate order carried out. */
export function gearNavigate(ship: Geared, dial: boolean): { speed: number; yaw: boolean } {
  const on = fleetEffects(ship, 'navigate').filter((x) => x.effect.when === 'always' || dial);
  return { speed: on.reduce((a, x) => a + (x.effect.speed ?? 0), 0), yaw: on.some((x) => x.effect.yaw) };
}

const applies = (c: ShotCondition | undefined, range: RangeBand, against: 'ship' | 'squadron') =>
  !c || ((!c.range || c.range.includes(range)) && (!c.against || c.against === against));

/** Obstruction removes one die: the least valuable (red, then blue, then black). */
export function obstruct(p: DicePool): DicePool {
  const out = { ...p };
  for (const c of ['red', 'blue', 'black'] as DieColor[]) if (out[c]) { out[c]!--; if (!out[c]) delete out[c]; break; }
  return out;
}

const plus = (p: DicePool, add: DicePool, range: RangeBand): DicePool => {
  const out = { ...p };
  for (const c of DICE_AT[range]) if (add[c]) out[c] = (out[c] ?? 0) + add[c]!;
  return out;
};

export interface Shot {
  pool: DicePool;
  /** How many missed shots are fired again. */
  refires: number;
  /** Upgrades and commanders that changed the attack. */
  gear: string[];
}

/** A ship's guns as they fire: at this range, with its gear, less one if obstructed. Gear adds nothing to guns that can't reach. */
export function shipShot(ship: Geared, guns: DicePool, range: RangeBand, against: 'ship' | 'squadron', obstructed: boolean): Shot {
  let pool = poolAt(guns, range);
  const gear: string[] = [];
  if (!poolSize(pool)) return { pool, refires: 0, gear };
  for (const x of fleetEffects(ship, 'dice')) if (applies(x.effect.if, range, against)) { pool = plus(pool, x.effect.add, range); gear.push(x.source); }
  if (obstructed) {
    const clear = fleetEffects(ship, 'ignoreObstruction')[0];
    if (clear) gear.push(clear.source); else pool = obstruct(pool);
  }
  let refires = 0;
  for (const x of fleetEffects(ship, 'refire')) if (applies(x.effect.if, range, against)) { refires += x.effect.shots; gear.push(x.source); }
  return { pool, refires, gear };
}

/** A squadron's guns when `ship` ordered it into action. */
export function orderedShot(ship: Geared, guns: DicePool): { pool: DicePool; gear: string[] } {
  let pool = guns;
  const gear: string[] = [];
  for (const x of fleetEffects(ship, 'squadronDice')) { pool = plus(pool, x.effect.add, 'close'); gear.push(x.source); }
  return { pool, gear };
}
