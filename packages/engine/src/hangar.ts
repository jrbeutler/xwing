// The squadron's ships and gear (docs/CAMPAIGN.md): the hangar holds individual airframes, each with a hull and
// a loadout; the armory holds the gear the squadron has been issued. The story grants gear and ships at the start
// of operations and through mission results; the player fits gear in the hangar, within a ship's requisition
// limit, and picks which ship each pilot flies. Pure functions over plain data, like the roster.
import { PILOTS, SHIP_TYPES, UPGRADES } from './content';
import { upgradeCost } from './squad';
import type { ShipClass, SlotType } from './types';

/** One of the squadron's ships. */
export interface HangarShip {
  id: string;
  /** Its name in the hangar and on the table (e.g. "Kestrel 2"). */
  name: string;
  hull: string;
  /** Gear fitted, in fitting order. */
  upgrades: string[];
}

/** What the story hands the squadron: gear for the armory and ships for the hangar, and the line that says so. */
export interface Grant {
  upgrades?: string[];
  ships?: { hull: string; name: string }[];
  /** For the board and the briefing ("The quartermaster has Concussion Missiles for the Javelins."). */
  note: string;
}

/** The squadron's starting ships. */
export const STARTING_SHIPS = 4;

/** A small ship's requisition limit (points of gear) in each act; medium ships get `MEDIUM_EXTRA` more. */
export const REQUISITION = [12, 16, 20] as const;
export const MEDIUM_EXTRA = 4;

/** The act (0, 1, 2) of the mission at this history index: ten operations each. */
export const actOf = (missionIndex: number) => Math.min(2, Math.floor(missionIndex / 10));

const shipName = (hull: string, n: number) => `${SHIP_TYPES[hull].name.split(' ')[0]} ${n}`;

/** A new airframe. `n` numbers it among the squadron's ships ever built (its id stays unique). */
export function newShip(hull: string, n: number, name?: string): HangarShip {
  return { id: `ship-${n}`, name: name ?? shipName(hull, n), hull, upgrades: [] };
}

/** The squadron's first ships: four Kestrels. */
export function startingHangar(): { hangar: HangarShip[]; built: number } {
  return { hangar: Array.from({ length: STARTING_SHIPS }, (_, i) => newShip('kestrel', i + 1)), built: STARTING_SHIPS };
}

/** A ship's requisition limit at this point of the campaign. */
export const requisitionLimit = (ship: Pick<HangarShip, 'hull'>, missionIndex: number) =>
  REQUISITION[actOf(missionIndex)] + (SHIP_TYPES[ship.hull].size === 'medium' ? MEDIUM_EXTRA : 0);

/** What an item costs on this hull (squad-builder points). */
export const gearCost = (upgrade: string, hull: string) => upgradeCost(upgrade, { pilotId: 'vale-nine', shipType: hull });

/** Points of gear fitted to a ship. */
export const loadoutCost = (ship: Pick<HangarShip, 'hull' | 'upgrades'>) => ship.upgrades.reduce((a, u) => a + gearCost(u, ship.hull), 0);

/** The hull's slots still empty (talent slots belong to pilots, not ships). */
export function emptySlots(ship: Pick<HangarShip, 'hull' | 'upgrades'>): SlotType[] {
  const free: SlotType[] = [...SHIP_TYPES[ship.hull].slots];
  for (const u of ship.upgrades) { const i = free.indexOf(UPGRADES[u]?.slot); if (i >= 0) free.splice(i, 1); }
  return free;
}

/** Why an item can't be fitted to a ship now ('' if it can). */
export function fitProblem(ship: HangarShip, upgrade: string, armory: string[], missionIndex: number): string {
  const u = UPGRADES[upgrade];
  if (!u || u.slot === 'talent') return 'Not ship gear';
  if (!armory.includes(upgrade)) return 'Not in the armory';
  if (ship.upgrades.includes(upgrade)) return 'Already fitted';
  if (!emptySlots(ship).includes(u.slot)) return (SHIP_TYPES[ship.hull].slots as SlotType[]).includes(u.slot) ? `No free ${u.slot} slot` : `No ${u.slot} slot`;
  const room = requisitionLimit(ship, missionIndex) - loadoutCost(ship);
  if (gearCost(upgrade, ship.hull) > room) return `Over the requisition limit (${room} point${room === 1 ? '' : 's'} left)`;
  return '';
}

/** Armory items this ship has a slot for (fittable now or not), cheapest first. */
export function gearFor(ship: HangarShip, armory: string[]): string[] {
  const slots: SlotType[] = SHIP_TYPES[ship.hull].slots;
  return armory.filter((u) => UPGRADES[u] && slots.includes(UPGRADES[u].slot) && UPGRADES[u].slot !== 'talent')
    .sort((a, b) => gearCost(a, ship.hull) - gearCost(b, ship.hull) || a.localeCompare(b));
}

const replace = (hangar: HangarShip[], id: string, f: (s: HangarShip) => HangarShip | null) => {
  const s = hangar.find((x) => x.id === id);
  const next = s && f(s);
  return next ? hangar.map((x) => (x.id === id ? next : x)) : hangar;
};

/** Fit an item (unchanged if it can't go on). */
export const fitGear = (hangar: HangarShip[], shipId: string, upgrade: string, armory: string[], missionIndex: number) =>
  replace(hangar, shipId, (s) => (fitProblem(s, upgrade, armory, missionIndex) ? null : { ...s, upgrades: [...s.upgrades, upgrade] }));

/** Take an item off (it goes back to the armory). */
export const removeGear = (hangar: HangarShip[], shipId: string, upgrade: string) =>
  replace(hangar, shipId, (s) => (s.upgrades.includes(upgrade) ? { ...s, upgrades: s.upgrades.filter((u) => u !== upgrade) } : null));

/** Rename a ship (blank names are ignored). */
export const renameShip = (hangar: HangarShip[], shipId: string, name: string) =>
  replace(hangar, shipId, (s) => (name.trim() ? { ...s, name: name.trim().slice(0, 24) } : null));

/** Take items off a ship, oldest first, until `upgrade` has a slot and fits its requisition limit. */
function makeRoomFor(ship: HangarShip, upgrade: string, missionIndex: number): HangarShip {
  const slot = UPGRADES[upgrade].slot, limit = requisitionLimit(ship, missionIndex), cost = gearCost(upgrade, ship.hull);
  let ups = [...ship.upgrades];
  if (!emptySlots({ ...ship, upgrades: ups }).includes(slot)) {
    const i = ups.findIndex((u) => UPGRADES[u].slot === slot); // the slot is full: swap out its oldest item
    if (i >= 0) ups.splice(i, 1);
  }
  while (ups.length && ups.reduce((a, u) => a + gearCost(u, ship.hull), 0) + cost > limit) ups = ups.slice(1);
  return { ...ship, upgrades: ups };
}

/**
 * The armorer fits gear to every ship with room for it. With `issue` (gear just issued, which the squadron
 * should get to fly), at least half the ships of each hull that can carry it get it, older items coming off
 * those ships (oldest first) when a slot or the requisition limit is in the way.
 */
function autoFit(hangar: HangarShip[], upgrades: string[], armory: string[], missionIndex: number, issue = false): HangarShip[] {
  let out = hangar;
  for (const u of upgrades) {
    const slot = UPGRADES[u]?.slot;
    if (!slot) continue;
    const capable = (s: HangarShip) => (SHIP_TYPES[s.hull].slots as SlotType[]).includes(slot);
    for (const s of out) if (capable(s)) out = fitGear(out, s.id, u, armory, missionIndex);
    if (!issue) continue;
    for (const hull of new Set(out.filter(capable).map((s) => s.hull))) {
      const ships = out.filter((s) => s.hull === hull);
      let need = Math.ceil(ships.length / 2) - ships.filter((s) => s.upgrades.includes(u)).length;
      // The ships where it costs the least gear to fit it go first.
      const lost = (s: HangarShip) => loadoutCost(s) - loadoutCost(makeRoomFor(s, u, missionIndex));
      for (const s of [...ships].sort((a, b) => lost(a) - lost(b))) {
        if (need <= 0) break;
        if (s.upgrades.includes(u)) continue;
        const roomy = makeRoomFor(s, u, missionIndex);
        if (fitProblem(roomy, u, armory, missionIndex)) continue;
        out = out.map((x) => (x.id === s.id ? { ...roomy, upgrades: [...roomy.upgrades, u] } : x));
        need--;
      }
    }
  }
  return out;
}

/** The hangar and armory after a grant: new gear in the armory (and fitted where it fits), new ships built. */
export function applyGrant(
  st: { hangar: HangarShip[]; armory: string[]; built: number }, g: Grant, missionIndex: number,
): { hangar: HangarShip[]; armory: string[]; built: number } {
  const fresh = (g.upgrades ?? []).filter((u) => !st.armory.includes(u));
  const armory = [...st.armory, ...fresh];
  let built = st.built;
  const ships = (g.ships ?? []).map((x) => newShip(x.hull, ++built, x.name));
  // New ships come fitted with what the armory has for them (oldest gear first), then new gear goes on every
  // ship that can take it.
  const fitted = ships.map((s) => autoFit([s], st.armory, armory, missionIndex)[0]);
  const hangar = autoFit([...st.hangar, ...fitted], fresh, armory, missionIndex, true);
  return { hangar, armory, built };
}

/** Standard Kestrels join until the hangar has a ship for every seat. */
export function withReplacementShips(hangar: HangarShip[], built: number, seats: number): { hangar: HangarShip[]; built: number; added: HangarShip[] } {
  const added: HangarShip[] = [];
  let n = built;
  while (hangar.length + added.length < seats) added.push(newShip('kestrel', ++n));
  return { hangar: [...hangar, ...added], built: n, added };
}

/**
 * Which ship each seat flies by default: a ship of the seat's own hull if one is free (the best equipped
 * first), else any free fighter, else any free ship.
 */
export function defaultShips(hangar: HangarShip[], seatHulls: string[]): string[] {
  const free = [...hangar].sort((a, b) => loadoutCost(b) - loadoutCost(a));
  const out: string[] = [];
  const take = (f: (s: HangarShip) => boolean) => {
    const i = free.findIndex(f);
    if (i < 0) return false;
    out.push(free[i].id);
    free.splice(i, 1);
    return true;
  };
  for (const hull of seatHulls) {
    if (!take((s) => s.hull === hull) && !take((s) => SHIP_TYPES[s.hull].class === 'fighter')) take(() => true);
  }
  return out;
}

/** The class of ship a roster pilot is trained for: their card's (story pilots), else fighter. */
export const specialtyOf = (p: { card?: string; specialties?: ShipClass[] }): ShipClass => (p.card ? PILOTS[p.card].specialty : 'fighter');

/** Whether a pilot flies this hull without the off-class initiative cost. */
export const trainedFor = (p: { card?: string; specialties?: ShipClass[] }, hull: string) => {
  const cls = SHIP_TYPES[hull].class;
  return specialtyOf(p) === cls || !!p.specialties?.includes(cls);
};
