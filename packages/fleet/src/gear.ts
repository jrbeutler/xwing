// Fleet gear: ship upgrades and commanders, as data. What each one does is a list of effects (FleetEffect in
// types.ts), read in one place (effects.ts); the rules never check for an upgrade or commander by id.
import type { Faction, FleetCommanderDef, FleetUpgradeDef, FleetUpgradeSlot } from './types';
import { COMMAND_REACH, FLEET_SHIPS, RANGE } from './content';

export const UPGRADE_SLOTS: readonly FleetUpgradeSlot[] = ['officer', 'gunnery', 'weapon', 'hangar', 'systems'];

/** Which slots each hull has (one upgrade each). */
export const SHIP_SLOTS: Record<string, readonly FleetUpgradeSlot[]> = {
  lancer: ['officer', 'weapon', 'systems'],
  warden: ['officer', 'gunnery', 'weapon', 'hangar'],
  bastion: ['officer', 'gunnery', 'weapon', 'hangar', 'systems'],
  cutter: ['officer', 'gunnery', 'weapon'],
  marauder: ['officer', 'gunnery', 'weapon', 'systems'],
  tyrant: ['officer', 'gunnery', 'weapon', 'hangar', 'systems'],
};

const upgrades: FleetUpgradeDef[] = [
  // ---- officers ----
  { id: 'veteran-helm', name: 'Veteran Helm', slot: 'officer', points: 5, text: 'Carrying out a Navigate order changes speed by up to 2 instead of 1. Tokens still change it by 1.',
    effects: [{ kind: 'navigate', when: 'dial', speed: 1 }] },
  { id: 'signals-officer', name: 'Signals Officer', slot: 'officer', points: 4, text: 'Starts the battle with a Navigate token, and can hold one more token.',
    effects: [{ kind: 'stat', stat: 'tokens', delta: 1 }, { kind: 'startToken', command: 'navigate' }] },
  { id: 'damage-control-chief', name: 'Damage Control Chief', slot: 'officer', points: 5, text: '1 more engineering point for repairs.',
    effects: [{ kind: 'stat', stat: 'engineering', delta: 1 }] },
  // ---- gun crews ----
  { id: 'master-gunner', name: 'Master Gunner', slot: 'gunnery', points: 6, text: 'Attacking a ship, it fires one missed shot again.',
    effects: [{ kind: 'refire', shots: 1, if: { against: 'ship' } }] },
  { id: 'flak-crews', name: 'Flak Crews', slot: 'gunnery', points: 4, text: 'One more medium-range gun against squadrons.',
    effects: [{ kind: 'dice', add: { blue: 1 }, if: { against: 'squadron' } }] },
  { id: 'forward-spotters', name: 'Forward Spotters', slot: 'gunnery', points: 4, text: 'Obstructed attacks don\'t lose a gun.',
    effects: [{ kind: 'ignoreObstruction' }] },
  // ---- weapons ----
  { id: 'long-turbolasers', name: 'Long-Barrel Turbolasers', slot: 'weapon', points: 8, text: 'One more gun when attacking a ship at long range.',
    effects: [{ kind: 'dice', add: { red: 1 }, if: { range: ['long'], against: 'ship' } }] },
  { id: 'ion-batteries', name: 'Ion Batteries', slot: 'weapon', points: 6, text: 'One more gun when attacking a ship at medium range.',
    effects: [{ kind: 'dice', add: { blue: 1 }, if: { range: ['medium'], against: 'ship' } }] },
  { id: 'siege-missiles', name: 'Siege Missiles', slot: 'weapon', points: 6, text: 'One more gun when attacking a ship at close range.',
    effects: [{ kind: 'dice', add: { black: 1 }, if: { range: ['close'], against: 'ship' } }] },
  // ---- hangar ----
  { id: 'hangar-crews', name: 'Hangar Crews', slot: 'hangar', points: 4, text: 'Carrying out a Squadron order sends one more squadron. Tokens still send one.',
    effects: [{ kind: 'stat', stat: 'squadron', delta: 1 }] },
  { id: 'relay-antennas', name: 'Relay Antennas', slot: 'hangar', points: 3, text: 'Squadron orders reach as far as long-range guns.',
    effects: [{ kind: 'stat', stat: 'reach', delta: RANGE.long - COMMAND_REACH }] },
  { id: 'strike-coordinator', name: 'Strike Coordinator', slot: 'hangar', points: 5, text: 'Squadrons this ship orders into action attack with one more gun.',
    effects: [{ kind: 'squadronDice', add: { blue: 1 } }] },
  // ---- systems ----
  { id: 'armor-belt', name: 'Armor Belt', slot: 'systems', points: 6, text: '1 more hull.',
    effects: [{ kind: 'stat', stat: 'hull', delta: 1 }] },
  { id: 'flank-shields', name: 'Flank Shields', slot: 'systems', points: 6, text: '1 more shield on each side.',
    effects: [{ kind: 'shields', zones: ['left', 'right'], delta: 1 }] },
  { id: 'emergency-shields', name: 'Emergency Shields', slot: 'systems', points: 5, uses: 1, text: 'Once: when an attack brings a hull zone\'s shields down, that zone gets 2 back.',
    effects: [{ kind: 'trigger', on: 'zoneDown', do: { op: 'shield', n: 2 } }] },
  { id: 'blast-doors', name: 'Blast Doors', slot: 'systems', points: 4, uses: 2, text: 'Twice: a critical hit that gets through deals its damage card face down.',
    effects: [{ kind: 'contain' }] },
  { id: 'maneuver-thrusters', name: 'Maneuver Thrusters', slot: 'systems', points: 6, text: 'One joint may turn an extra click on every move, without a Navigate order.',
    effects: [{ kind: 'navigate', when: 'always', yaw: true }] },
];
export const FLEET_UPGRADES: Record<string, FleetUpgradeDef> = Object.fromEntries(upgrades.map((u) => [u.id, u]));

/**
 * One per fleet, aboard the flagship. Their effects cover every ship in the fleet until the flagship is lost, so
 * none of them changes hull or shields (losing those mid-battle would be a mess).
 */
const commanders: FleetCommanderDef[] = [
  { id: 'voss', name: 'Admiral Sera Voss', faction: 'coalition', points: 28, text: 'Your ships can change speed by 1 on every move, without a Navigate order.',
    effects: [{ kind: 'navigate', when: 'always', speed: 1 }] },
  { id: 'reth', name: 'Commodore Ilan Reth', faction: 'coalition', points: 18, text: 'At the start of each round, each of your ships recovers a shield where it has lost the most.',
    effects: [{ kind: 'trigger', on: 'round', do: { op: 'shield', n: 1 } }] },
  { id: 'okoro', name: 'Wing Marshal Dane Okoro', faction: 'coalition', points: 14, text: 'Your ships send one more squadron when they carry out a Squadron order (not with a token). Squadrons they order attack with one more gun.',
    effects: [{ kind: 'stat', stat: 'squadron', delta: 1 }, { kind: 'squadronDice', add: { blue: 1 } }] },
  { id: 'venn', name: 'Warlord Karsa Venn', faction: 'syndicate', points: 16, text: 'Your ships fire up to 2 missed shots again when attacking a ship at close range.',
    effects: [{ kind: 'refire', shots: 2, if: { range: ['close'], against: 'ship' } }] },
  { id: 'tarrin', name: 'Overseer Malk Tarrin', faction: 'syndicate', points: 16, text: '2 more engineering points for each of your ships\' repairs.',
    effects: [{ kind: 'stat', stat: 'engineering', delta: 2 }] },
  { id: 'krell', name: 'Baron Osric Krell', faction: 'syndicate', points: 14, text: 'At the start of each round, each of your ships gets a Concentrate Fire token if it has room for one.',
    effects: [{ kind: 'trigger', on: 'round', do: { op: 'token', command: 'concentrate' } }] },
];
export const COMMANDERS: Record<string, FleetCommanderDef> = Object.fromEntries(commanders.map((c) => [c.id, c]));
export const commandersOf = (faction: Faction) => commanders.filter((c) => c.faction === faction);

export const slotsOf = (typeId: string) => SHIP_SLOTS[typeId] ?? [];
/** Upgrades that fit a hull, in slot order. */
export const upgradesFor = (typeId: string) => slotsOf(typeId).flatMap((slot) => upgrades.filter((u) => u.slot === slot));

/** Why a set of upgrades can't go on a hull, or null when it can: one upgrade per slot the hull has. */
export function refitProblem(typeId: string, ids: string[]): string | null {
  const free = [...slotsOf(typeId)];
  for (const id of ids) {
    const u = FLEET_UPGRADES[id];
    if (!u) return `no fleet upgrade ${id}`;
    const i = free.indexOf(u.slot);
    if (i < 0) return `${FLEET_SHIPS[typeId]?.name ?? typeId} has no free ${u.slot} slot for ${u.name}`;
    free.splice(i, 1);
  }
  return null;
}

export const refitPoints = (ids: string[]) => ids.reduce((a, id) => a + (FLEET_UPGRADES[id]?.points ?? 0), 0);

/** Whether gear only helps a fleet with squadrons. */
const forSquadrons = (g: { effects: FleetUpgradeDef['effects'] }) =>
  g.effects.every((e) => e.kind === 'squadronDice' || (e.kind === 'stat' && (e.stat === 'squadron' || e.stat === 'reach')));

/**
 * Spend up to `budget` points on a commander (aboard the most valuable ship) and upgrades, at random. `random` gives
 * a number in [0, 1), so a caller can seed it. Gear for squadrons is left out of a fleet that has none.
 */
export function randomGear(faction: Faction, ships: string[], budget: number, hasSquadrons: boolean, random: () => number = Math.random) {
  const upgradesOut: string[][] = ships.map(() => []);
  const pick = <T>(list: T[]) => list[Math.floor(random() * list.length)];
  const useful = (g: { effects: FleetUpgradeDef['effects'] }) => hasSquadrons || !forSquadrons(g);
  let left = budget;
  let commander: { id: string; ship: number } | null = null;
  const who = commandersOf(faction).filter((c) => c.points <= left && useful(c));
  if (who.length && ships.length) {
    const c = pick(who);
    const ship = ships.reduce((b, t, i) => (FLEET_SHIPS[t].points > FLEET_SHIPS[ships[b]].points ? i : b), 0);
    commander = { id: c.id, ship };
    left -= c.points;
  }
  for (;;) {
    const fits = ships.flatMap((t, i) => upgradesFor(t).filter((u) => u.points <= left && useful(u) && !refitProblem(t, [...upgradesOut[i], u.id])).map((u) => ({ i, u })));
    if (!fits.length) break;
    const { i, u } = pick(fits);
    upgradesOut[i].push(u.id);
    left -= u.points;
  }
  return { upgrades: upgradesOut, commander, left };
}

