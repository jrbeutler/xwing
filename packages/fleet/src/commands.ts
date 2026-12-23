// Command dials and tokens: what each command allows, repair, and the suggestions the AI and the client share.
import { FACE_DAMAGE } from './content';
import { ADJACENT, arcAngles, defOf } from './geometry';
import { gearNavigate, maxShields, shipHull, tokenLimit } from './effects';
import { discardCard, engineeringOf, faceUp } from './damage';
import type { Command, Die, FleetShip, FleetState, RepairAction, Zone } from './types';
import { COMMANDS, ZONES } from './types';

/** How many dials a ship must set this command phase: enough to fill its stack. */
export const dialsNeeded = (s: FleetShip) => Math.max(0, defOf(s).command - s.dials.length);

/** Whether a revealed dial can be banked as a token (no duplicate, room under the command value). */
export const canBank = (s: FleetShip, c: Command) => !faceUp(s, 'comms') && !s.commandTokens.includes(c) && s.commandTokens.length < tokenLimit(s);

export const hasToken = (s: FleetShip, c: Command) => s.commandTokens.includes(c);

/**
 * What Navigate allows this maneuver: a speed change of up to 1 per source (the dial spent this activation, a
 * token spent now), the dial's extra yaw click at one joint, and what gear adds.
 */
export function navigateAllowance(st: Pick<FleetState, 'active'>, ship: FleetShip, useToken: boolean) {
  const dial = st.active?.shipId === ship.id && st.active.dial === 'navigate';
  const token = useToken && hasToken(ship, 'navigate');
  const gear = gearNavigate(ship, dial);
  return { speed: (dial ? 1 : 0) + (token ? 1 : 0) + gear.speed, yaw: dial || gear.yaw };
}

// ---------------- repair ----------------

/** Engineering points a repair costs. */
export const REPAIR_COST: Record<RepairAction['kind'], number> = { move: 1, recover: 2, hull: 3 };
export const repairCost = (actions: RepairAction[]) => actions.reduce((a, r) => a + REPAIR_COST[r.kind], 0);
/** Points from the Repair dial (spent this activation) and from a Repair token. */
export const repairPoints = (s: FleetShip) => engineeringOf(s);
export const repairTokenPoints = (s: FleetShip) => Math.ceil(engineeringOf(s) / 2);

/** Apply repairs in order to a ship (mutates); throws if one isn't possible. */
export function applyRepairs(ship: FleetShip, actions: RepairAction[]) {
  for (const r of actions) {
    if (r.kind === 'hull') {
      if (ship.damage <= 0) throw new Error('no hull damage to repair');
      discardCard(ship);
    } else if (r.kind === 'recover') {
      if (ship.shields[r.zone] >= maxShields(ship, r.zone)) throw new Error(`${r.zone} shields are full`);
      ship.shields[r.zone]++;
    } else {
      if (!ADJACENT[r.from].includes(r.to)) throw new Error('shields move to an adjacent zone');
      if (ship.shields[r.from] <= 0) throw new Error(`no ${r.from} shields to move`);
      if (ship.shields[r.to] >= maxShields(ship, r.to)) throw new Error(`${r.to} shields are full`);
      ship.shields[r.from]--;
      ship.shields[r.to]++;
    }
  }
}

/** How exposed each zone is: the number of enemy ships inside its arc (at any distance), plus one. */
function exposure(st: FleetState, ship: FleetShip): Record<Zone, number> {
  const out = { front: 1, left: 1, right: 1, rear: 1 } as Record<Zone, number>;
  for (const e of st.ships) {
    if (e.destroyed || e.owner === ship.owner) continue;
    const a = Math.atan2(e.pose.y - ship.pose.y, e.pose.x - ship.pose.x) - ship.pose.h;
    for (const z of ZONES) {
      const [a1, a2] = arcAngles(defOf(ship), z);
      const rel = ((a - a1) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
      if (rel <= a2 - a1) out[z]++;
    }
  }
  return out;
}

/** A good use of `points` engineering points: hull first when it's cheap enough, else shields where the enemy is. */
export function suggestRepair(st: FleetState, ship: FleetShip, points: number): RepairAction[] {
  const sim = structuredClone(ship);
  const exp = exposure(st, ship);
  const out: RepairAction[] = [];
  const missing = (z: Zone) => maxShields(ship, z) - sim.shields[z];
  for (let guard = 0; guard < 12 && points > 0; guard++) {
    const needy = ZONES.filter((z) => missing(z) > 0).sort((a, b) => exp[b] * missing(b) - exp[a] * missing(a));
    const totalMissing = ZONES.reduce((a, z) => a + missing(z), 0);
    if (sim.damage > 0 && points >= 3 && (totalMissing <= 2 || sim.damage * 2 >= shipHull(ship) - 1)) {
      out.push({ kind: 'hull' }); sim.damage--; points -= 3; continue;
    }
    if (needy.length && points >= 2) {
      out.push({ kind: 'recover', zone: needy[0] }); sim.shields[needy[0]]++; points -= 2; continue;
    }
    // One point left: move a shield from the quietest full-enough zone to a needy neighbour.
    const to = needy.find((z) => ADJACENT[z].some((f) => sim.shields[f] > 0 && exp[f] < exp[z]));
    if (to) {
      const from = ADJACENT[to].filter((f) => sim.shields[f] > 0 && exp[f] < exp[to]).sort((a, b) => exp[a] - exp[b])[0];
      out.push({ kind: 'move', from, to }); sim.shields[from]--; sim.shields[to]++; points -= 1; continue;
    }
    break;
  }
  return out;
}

/** The die a Concentrate Fire token should reroll: a blank (or an accuracy nobody needs), or none. */
export function suggestReroll(dice: Die[], accuraciesUseful: boolean): number | null {
  let best: number | null = null;
  dice.forEach((d, i) => {
    const worthless = d.face === 'blank' || (d.face === 'acc' && !accuraciesUseful);
    if (worthless && (best === null || dice[best].face !== 'blank')) best = i;
  });
  return best;
}

export const damageOf = (d: Die) => FACE_DAMAGE[d.face];

