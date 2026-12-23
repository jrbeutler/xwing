// What the fleet builder edits: both fleets with their gear, and the battle's settings. Saved between visits.
import { COMMANDERS, FLEET_SHIPS, SQUADRONS, TABLE_SIZES, randomGear, refitPoints, refitProblem, shipsOf, squadronsOf, type Faction, type TableSize } from '@xw/fleet';

const KEY = 'xw-fleet-setup';
export const SIDE_FACTION: Record<'p1' | 'p2', Faction> = { p1: 'coalition', p2: 'syndicate' };

export interface FleetChoice {
  versus: 'ai' | 'human'; budget: number; table: TableSize;
  fleets: Record<'p1' | 'p2', string[]>; squadrons: Record<'p1' | 'p2', string[]>;
  /** Upgrade ids per ship, in the order of `fleets`; the commander and which ship is their flagship. */
  upgrades: Record<'p1' | 'p2', string[][]>; commanders: Record<'p1' | 'p2', { id: string; ship: number } | null>;
  /** Asteroids, debris and a station in the battle; players place their own units before the battle. */
  obstacles: boolean; deploy: boolean;
}

/** Make the gear match the ships: a list per ship, only upgrades that fit, and a commander who can lead them. Mutates. */
export function fitChoice(c: FleetChoice) {
  c.upgrades ??= { p1: [], p2: [] };
  c.commanders ??= { p1: null, p2: null };
  for (const p of ['p1', 'p2'] as const) {
    c.upgrades[p] = c.fleets[p].map((t, i) => (c.upgrades[p]?.[i] ?? []).reduce<string[]>((a, id) => (refitProblem(t, [...a, id]) ? a : [...a, id]), []));
    const lead = c.commanders[p];
    if (!lead || COMMANDERS[lead.id]?.faction !== SIDE_FACTION[p] || !c.fleets[p].length) c.commanders[p] = null;
    else if (!c.fleets[p][lead.ship]) lead.ship = 0;
  }
}

/** Take a ship out of a fleet with its upgrades; a commander aboard it moves to the first ship left. Mutates. */
export function removeShip(c: FleetChoice, p: 'p1' | 'p2', i: number) {
  c.fleets[p].splice(i, 1);
  c.upgrades[p].splice(i, 1);
  const lead = c.commanders[p];
  if (!lead) return;
  if (!c.fleets[p].length) c.commanders[p] = null;
  else if (lead.ship === i) lead.ship = 0;
  else if (lead.ship > i) lead.ship--;
}

export function loadChoice(): FleetChoice {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) ?? '') as FleetChoice;
    if (c && c.fleets?.p1 && c.fleets?.p2) {
      for (const p of ['p1', 'p2'] as const) for (let i = c.fleets[p].length - 1; i >= 0; i--) if (!FLEET_SHIPS[c.fleets[p][i]]) {
        c.fleets[p].splice(i, 1);
        c.upgrades?.[p]?.splice(i, 1);
        const lead = c.commanders?.[p];
        if (lead) { if (lead.ship === i) lead.ship = 0; else if (lead.ship > i) lead.ship--; }
      }
      if (!TABLE_SIZES[c.table]) c.table = 'standard';
      c.squadrons = { p1: (c.squadrons?.p1 ?? []).filter((t) => SQUADRONS[t]), p2: (c.squadrons?.p2 ?? []).filter((t) => SQUADRONS[t]) };
      c.obstacles ??= true;
      c.deploy ??= true;
      fitChoice(c);
      return c;
    }
  } catch { /* none saved */ }
  return { versus: 'ai', budget: 250, table: 'standard', fleets: { p1: ['bastion', 'lancer'], p2: ['tyrant', 'cutter'] }, squadrons: { p1: ['kestrelSq', 'anvilSq'], p2: ['waspSq', 'hammerSq'] }, upgrades: { p1: [[], []], p2: [[], []] }, commanders: { p1: null, p2: null }, obstacles: true, deploy: true };
}
export const saveChoice = (c: FleetChoice) => { try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* storage unavailable */ } };
const fleetPoints = (types: string[], sq: string[] = []) => types.reduce((a, t) => a + FLEET_SHIPS[t].points, 0) + sq.reduce((a, t) => a + SQUADRONS[t].points, 0);

/** A side's whole cost: ships, squadrons, upgrades and commander. */
export const chosenPoints = (c: FleetChoice, p: 'p1' | 'p2') => fleetPoints(c.fleets[p], c.squadrons[p])
  + c.upgrades[p].reduce((a, ids) => a + refitPoints(ids), 0) + (c.commanders[p] ? COMMANDERS[c.commanders[p]!.id].points : 0);

/** A random fleet within a budget: two or three ships (biggest first), then a commander and upgrades (about a fifth of the points) and squadrons. */
export function randomFleet(faction: Faction, budget: number) {
  const hulls = shipsOf(faction), wings = squadronsOf(faction);
  const shipBudget = Math.round(budget * 0.64);
  let ships: string[] = [hulls[0].id];
  for (let tries = 0; tries < 40; tries++) {
    const out: string[] = [];
    let left = shipBudget;
    for (let i = 0; i < 4; i++) {
      const fit = hulls.filter((h) => h.points <= left);
      if (!fit.length) break;
      const h = fit[Math.floor(Math.random() * fit.length)];
      out.push(h.id);
      left -= h.points;
    }
    if (out.length >= 2 && left < 45) { ships = out.sort((x, y) => FLEET_SHIPS[y].points - FLEET_SHIPS[x].points); break; }
  }
  const gearBudget = Math.min(budget - fleetPoints(ships), Math.round(budget * 0.2));
  const squadrons: string[] = [];
  let left = budget - fleetPoints(ships) - gearBudget;
  for (let i = 0; i < 8; i++) {
    const fit = wings.filter((w) => w.points <= left);
    if (!fit.length) break;
    const w = fit[Math.floor(Math.random() * fit.length)];
    squadrons.push(w.id);
    left -= w.points;
  }
  const gear = randomGear(faction, ships, gearBudget + left, squadrons.length > 0);
  return { ships, squadrons, upgrades: gear.upgrades, commander: gear.commander };
}
