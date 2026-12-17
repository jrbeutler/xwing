// The squadron's ships and gear (docs/CAMPAIGN.md): the hangar holds individual airframes, each with a hull and
// a loadout; the armory holds the gear the squadron owns, in units: each unit goes on one ship at a time. The
// story grants gear and ships at the start of operations (one unit of each new item, fitted so it gets flown)
// and as mission rewards (spares for the armory). The player fits spares in the hangar, within a ship's
// requisition limit, and picks which ship each pilot flies. Gear on a ship that is shot down is lost with it.
// Pure functions over plain data, like the roster.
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

/** Spare units of gear in the armory, by item (fitted units are on their ships). */
export type Stock = Record<string, number>;

/** The squadron's ships and gear: the hangar, the items it has ever had (`armory`), the spares, ships built. */
export interface Squadron { hangar: HangarShip[]; armory: string[]; stock: Stock; built: number }

/** What the story hands the squadron: gear for the armory and ships for the hangar, and the line that says so. */
export interface Grant {
  /** Units of gear: an item listed twice is two units. */
  upgrades?: string[];
  ships?: { hull: string; name: string }[];
  /** For the board and the briefing ("The quartermaster has Concussion Missiles for the Javelins."). */
  note: string;
}

/** `n` units of an item, for a grant. */
export const units = (upgrade: string, n: number): string[] => Array.from({ length: n }, () => upgrade);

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

/** Units of gear as a count by item. */
export function countGear(upgrades: string[]): Stock {
  const out: Stock = {};
  for (const u of upgrades) out[u] = (out[u] ?? 0) + 1;
  return out;
}

/** "2 Hull Plating, Shield Booster": units of gear in words. */
export const gearList = (upgrades: string[]) =>
  Object.entries(countGear(upgrades)).map(([u, n]) => `${n > 1 ? `${n} ` : ''}${UPGRADES[u]?.name ?? u}`).join(', ');

/** Why an item can't be fitted to a ship now ('' if it can). */
export function fitProblem(ship: HangarShip, upgrade: string, stock: Stock, missionIndex: number): string {
  const u = UPGRADES[upgrade];
  if (!u || u.slot === 'talent') return 'Not ship gear';
  if (ship.upgrades.includes(upgrade)) return 'Already fitted';
  if (!((stock[upgrade] ?? 0) > 0)) return 'None spare: win more, or take one off another ship';
  if (!emptySlots(ship).includes(u.slot)) return (SHIP_TYPES[ship.hull].slots as SlotType[]).includes(u.slot) ? `No free ${u.slot} slot` : `No ${u.slot} slot`;
  const room = requisitionLimit(ship, missionIndex) - loadoutCost(ship);
  if (gearCost(upgrade, ship.hull) > room) return `Over the requisition limit (${room} point${room === 1 ? '' : 's'} left)`;
  return '';
}

/** Items the squadron has had that this ship has a slot for (fittable now or not), cheapest first. */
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

const take = (stock: Stock, u: string): Stock => ({ ...stock, [u]: (stock[u] ?? 0) - 1 });
const give = (stock: Stock, ups: string[]): Stock => { const out = { ...stock }; for (const u of ups) out[u] = (out[u] ?? 0) + 1; return out; };

/** Fit a spare unit to a ship (unchanged if it can't go on). */
export function fitGear<T extends Pick<Squadron, 'hangar' | 'stock'>>(st: T, shipId: string, upgrade: string, missionIndex: number): T {
  const ship = st.hangar.find((x) => x.id === shipId);
  if (!ship || fitProblem(ship, upgrade, st.stock, missionIndex)) return st;
  return { ...st, hangar: replace(st.hangar, shipId, (s) => ({ ...s, upgrades: [...s.upgrades, upgrade] })), stock: take(st.stock, upgrade) };
}

/** Take an item off a ship: the unit goes back to the armory as a spare. */
export function removeGear<T extends Pick<Squadron, 'hangar' | 'stock'>>(st: T, shipId: string, upgrade: string): T {
  const ship = st.hangar.find((x) => x.id === shipId);
  if (!ship?.upgrades.includes(upgrade)) return st;
  return { ...st, hangar: replace(st.hangar, shipId, (s) => ({ ...s, upgrades: s.upgrades.filter((u) => u !== upgrade) })), stock: give(st.stock, [upgrade]) };
}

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
 * The armorer fits a spare unit where the squadron will fly it: on a ship that can carry it, spread across the
 * hulls that can (a hull with fewer of the item first), then the ship that gives up the least gear to make room
 * (older items come off, oldest first, back into the armory). Null if no ship can take it.
 */
function issueUnit(st: Squadron, upgrade: string, missionIndex: number): Squadron | null {
  const slot = UPGRADES[upgrade]?.slot;
  if (!slot) return null;
  const capable = st.hangar.filter((s) => (SHIP_TYPES[s.hull].slots as SlotType[]).includes(slot) && !s.upgrades.includes(upgrade));
  const lost = (s: HangarShip) => loadoutCost(s) - loadoutCost(makeRoomFor(s, upgrade, missionIndex));
  const onHull = (s: HangarShip) => st.hangar.filter((x) => x.hull === s.hull && x.upgrades.includes(upgrade)).length;
  for (const s of [...capable].sort((a, b) => onHull(a) - onHull(b) || lost(a) - lost(b))) {
    const roomy = makeRoomFor(s, upgrade, missionIndex);
    if (fitProblem(roomy, upgrade, st.stock, missionIndex)) continue;
    const removed = s.upgrades.filter((u) => !roomy.upgrades.includes(u));
    return {
      ...st,
      hangar: st.hangar.map((x) => (x.id === s.id ? { ...roomy, upgrades: [...roomy.upgrades, upgrade] } : x)),
      stock: give(take(st.stock, upgrade), removed),
    };
  }
  return null;
}

/**
 * The squadron after a grant: its units of gear go into the armory and its ships into the hangar. With `fit`
 * (an operation issuing new gear, which the squadron should get to fly), the armorer fits each unit to a ship;
 * otherwise (a mission's reward) they wait as spares for the player to fit.
 */
export function applyGrant(st: Squadron, g: Grant, missionIndex: number, fit = false): Squadron {
  const units = g.upgrades ?? [];
  let built = st.built;
  const ships = (g.ships ?? []).map((x) => newShip(x.hull, ++built, x.name));
  let out: Squadron = {
    hangar: [...st.hangar, ...ships], armory: [...st.armory, ...[...new Set(units)].filter((u) => !st.armory.includes(u))],
    stock: give(st.stock, units), built,
  };
  if (fit) for (const u of units) out = issueUnit(out, u, missionIndex) ?? out;
  return out;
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
