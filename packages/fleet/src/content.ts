// Fleet content: the table, rulers, dice and hulls. Placeholder universe, like the squadron game's content;
// lengths start from the physical rulers and are tuned in play (docs/FLEET.md, Scale and table).
import type { BaseSize, DamageCardDef, DieColor, Face, FleetShipDef, RangeBand, SquadronDef } from './types';

export const TABLE = { w: 1829, h: 914 };
/** Table sizes a battle can use: the full 6'×3', or smaller tables for smaller fleets. */
export const TABLE_SIZES = {
  '6x3': { w: 1829, h: 914, label: "6' × 3'" },
  '4x3': { w: 1219, h: 914, label: "4' × 3'" },
  '3x3': { w: 914, h: 914, label: "3' × 3'" },
} as const;
export type TableSize = keyof typeof TABLE_SIZES;
/** Base footprints, width (across) × length (along the heading). */
export const BASES: Record<BaseSize, { w: number; l: number }> = {
  small: { w: 43, l: 71 },
  medium: { w: 63, l: 102 },
  large: { w: 77, l: 129 },
};
/** Upper edge of each range band, measured zone to zone. */
export const RANGE: Record<RangeBand, number> = { close: 123, medium: 187, long: 305 };
export const RANGE_ORDER: readonly RangeBand[] = ['close', 'medium', 'long'];
/** Squadron movement and engagement: distance bands 1-5, measured base edge to base edge. */
export const DISTANCE = [0, 83, 122, 186, 236, 305];
/** A squadron's round base. */
export const SQUADRON_RADIUS = 17.5;
/** How far a ship's Squadron order reaches (base to base): close to medium range. */
export const COMMAND_REACH = 187;
/** Which dice roll at each range. */
export const DICE_AT: Record<RangeBand, readonly DieColor[]> = {
  close: ['red', 'blue', 'black'], medium: ['red', 'blue'], long: ['red'],
};
/** Length of one speed segment of the maneuver tool, and one yaw click. */
export const SPEED_SEGMENT = 70;
export const YAW_CLICK = Math.PI / 8;
/** How far from its home edge a ship deploys (its centre), and the rounds in a battle. */
export const DEPLOY_DEPTH = 150;
/** Each player's deployment zone: this far in from their own edge (whole bases inside it). */
export const DEPLOY_ZONE = 300;
export const MAX_ROUNDS = 6;

export const FACES: Record<DieColor, readonly Face[]> = {
  red: ['blank', 'blank', 'hit', 'hit', 'crit', 'crit', 'acc', 'hit2'],
  blue: ['hit', 'hit', 'hit', 'hit', 'crit', 'crit', 'acc', 'acc'],
  black: ['blank', 'blank', 'hit', 'hit', 'hit', 'hit', 'hitcrit', 'hitcrit'],
};
/** Damage a face deals. */
export const FACE_DAMAGE: Record<Face, number> = { blank: 0, acc: 0, hit: 1, crit: 1, hit2: 2, hitcrit: 2 };

const deg = (d: number) => (d * Math.PI) / 180;

export const FLEET_SHIPS: Record<string, FleetShipDef> = {
  // ---- Coalition: fast, shielded, long-range ----
  lancer: {
    id: 'lancer', name: 'Lancer Corvette', role: 'Fast escort, guns on the sides', faction: 'coalition', size: 'small', lengthM: 150,
    points: 42, hull: 5, command: 1, squadron: 1, engineering: 2,
    speedChart: [[2], [1, 2], [0, 1, 2], [0, 1, 1, 2]],
    zones: {
      front: { shields: 3, dice: { red: 1, blue: 2 } },
      left: { shields: 2, dice: { red: 2, blue: 1 } },
      right: { shields: 2, dice: { red: 2, blue: 1 } },
      rear: { shields: 1, dice: { red: 1 } },
    },
    antiSquadron: { blue: 2 },
    defense: ['evade', 'evade', 'redirect'], arcs: { front: deg(42), rear: deg(48) }, model: 'cruiser-1',
  },
  warden: {
    id: 'warden', name: 'Warden Frigate', role: 'Steady line ship, strong broadsides', faction: 'coalition', size: 'medium', lengthM: 300,
    points: 66, hull: 6, command: 2, squadron: 2, engineering: 4,
    speedChart: [[2], [1, 1], [0, 1, 1]],
    zones: {
      front: { shields: 3, dice: { red: 2, blue: 2 } },
      left: { shields: 2, dice: { red: 3, blue: 1 } },
      right: { shields: 2, dice: { red: 3, blue: 1 } },
      rear: { shields: 1, dice: { red: 1, blue: 1 } },
    },
    antiSquadron: { blue: 1 },
    defense: ['brace', 'redirect', 'evade'], arcs: { front: deg(48), rear: deg(46) }, model: 'cruiser-3',
  },
  bastion: {
    id: 'bastion', name: 'Bastion Cruiser', role: 'Flagship, heavy shields and long guns', faction: 'coalition', size: 'large', lengthM: 650,
    points: 104, hull: 10, command: 3, squadron: 3, engineering: 6,
    speedChart: [[1], [0, 1], [0, 1, 1]],
    zones: {
      front: { shields: 4, dice: { red: 4, blue: 2 } },
      left: { shields: 3, dice: { red: 3, blue: 2 } },
      right: { shields: 3, dice: { red: 3, blue: 2 } },
      rear: { shields: 2, dice: { red: 2, blue: 1 } },
    },
    antiSquadron: { blue: 2 },
    defense: ['brace', 'redirect', 'contain', 'evade'], arcs: { front: deg(52), rear: deg(44) }, model: 'cruiser-4',
  },
  // ---- Syndicate: tough hulls, brawlers that want close range ----
  cutter: {
    id: 'cutter', name: 'Cutter Raider', role: 'Fast brawler, hits hard up close', faction: 'syndicate', size: 'small', lengthM: 140,
    points: 42, hull: 5, command: 1, squadron: 1, engineering: 2,
    speedChart: [[2], [1, 1], [0, 1, 2], [0, 1, 1, 1]],
    zones: {
      front: { shields: 2, dice: { blue: 1, black: 3 } },
      left: { shields: 1, dice: { blue: 1, black: 2 } },
      right: { shields: 1, dice: { blue: 1, black: 2 } },
      rear: { shields: 1, dice: { black: 1 } },
    },
    antiSquadron: { blue: 1 },
    defense: ['evade', 'brace'], arcs: { front: deg(45), rear: deg(45) }, model: 'destroyer-1',
  },
  marauder: {
    id: 'marauder', name: 'Marauder Gunship', role: 'Armoured gunship, a heavy bow', faction: 'syndicate', size: 'medium', lengthM: 280,
    points: 58, hull: 7, command: 2, squadron: 1, engineering: 3,
    speedChart: [[2], [1, 1], [0, 1, 1]],
    zones: {
      front: { shields: 3, dice: { red: 2, black: 3 } },
      left: { shields: 2, dice: { red: 2, black: 1 } },
      right: { shields: 2, dice: { red: 2, black: 1 } },
      rear: { shields: 1, dice: { red: 1 } },
    },
    antiSquadron: { blue: 1 },
    defense: ['brace', 'redirect'], arcs: { front: deg(50), rear: deg(45) }, model: 'destroyer-2',
  },
  tyrant: {
    id: 'tyrant', name: 'Tyrant Dreadnought', role: 'Flagship, a wall of guns at the bow', faction: 'syndicate', size: 'large', lengthM: 800,
    points: 112, hull: 10, command: 3, squadron: 2, engineering: 4,
    speedChart: [[1], [0, 1], [0, 1, 1]],
    zones: {
      front: { shields: 4, dice: { red: 3, blue: 2, black: 2 } },
      left: { shields: 3, dice: { red: 2, blue: 2 } },
      right: { shields: 3, dice: { red: 2, blue: 2 } },
      rear: { shields: 2, dice: { red: 1, blue: 1 } },
    },
    antiSquadron: { blue: 2 },
    defense: ['brace', 'redirect', 'redirect'], arcs: { front: deg(55), rear: deg(42) }, model: 'destroyer-3',
  },
};

export const SQUADRONS: Record<string, SquadronDef> = {
  // ---- Coalition ----
  kestrelSq: {
    id: 'kestrelSq', name: 'Kestrel Squadron', role: 'Escort fighters: enemies must deal with them first', faction: 'coalition',
    points: 14, hull: 5, speed: 3, antiSquadron: { blue: 3 }, battery: { blue: 1 }, defense: ['brace'], keywords: ['escort'],
    model: 'kestrel', lengthM: 12,
  },
  javelinSq: {
    id: 'javelinSq', name: 'Javelin Squadron', role: 'Fast interceptors that hunt squadrons', faction: 'coalition',
    points: 12, hull: 3, speed: 5, antiSquadron: { blue: 3 }, battery: { blue: 1 }, defense: ['scatter'], keywords: [],
    model: 'javelin', lengthM: 10,
  },
  anvilSq: {
    id: 'anvilSq', name: 'Anvil Squadron', role: 'Heavy bombers: real damage to ships', faction: 'coalition',
    points: 15, hull: 5, speed: 3, antiSquadron: { blue: 1 }, battery: { black: 2 }, defense: ['brace'], keywords: ['bomber', 'heavy'],
    model: 'anvil', lengthM: 16,
  },
  // ---- Syndicate ----
  waspSq: {
    id: 'waspSq', name: 'Wasp Swarm', role: 'Cheap interceptors that gang up', faction: 'syndicate',
    points: 11, hull: 3, speed: 4, antiSquadron: { blue: 3 }, battery: { blue: 1 }, defense: ['scatter'], keywords: ['swarm'],
    model: 'wasp', lengthM: 9,
  },
  corsairSq: {
    id: 'corsairSq', name: 'Corsair Squadron', role: 'Raiders that strike and slip away', faction: 'syndicate',
    points: 14, hull: 4, speed: 4, antiSquadron: { blue: 2 }, battery: { blue: 1, black: 1 }, defense: ['brace'], keywords: ['rogue'],
    model: 'javelin', lengthM: 10,
  },
  hammerSq: {
    id: 'hammerSq', name: 'Hammer Squadron', role: 'Slow, tough bombers', faction: 'syndicate',
    points: 15, hull: 6, speed: 2, antiSquadron: { blue: 1 }, battery: { black: 2 }, defense: ['brace'], keywords: ['bomber', 'heavy'],
    model: 'anvil', lengthM: 16,
  },
};
export const squadronsOf = (faction: SquadronDef['faction']) => Object.values(SQUADRONS).filter((d) => d.faction === faction);

/** The damage deck. A card dealt face up (from an attack with a critical hit) does what it says until repaired. */
export const DAMAGE_CARDS: Record<string, DamageCardDef> = {
  engines: { id: 'engines', name: 'Damaged Engines', text: 'Top speed is 1 lower.', count: 3 },
  battery: { id: 'battery', name: 'Damaged Battery', text: 'The hull zone that was hit fires one gun fewer.', count: 4 },
  shields: { id: 'shields', name: 'Shield Failure', text: 'Every hull zone lost a shield when this happened.', count: 3 },
  comms: { id: 'comms', name: 'Comms Noise', text: 'Orders can\'t be saved as tokens.', count: 3 },
  fire: { id: 'fire', name: 'Hull Fire', text: 'At the end of the round the fire does 1 more damage, then it\'s out.', count: 4 },
  repairBay: { id: 'repairBay', name: 'Damaged Repair Bay', text: 'Engineering is halved.', count: 2 },
  controls: { id: 'controls', name: 'Jammed Controls', text: 'A defense token was knocked out (exhausted) when this happened.', count: 3 },
  targeting: { id: 'targeting', name: 'Targeting Glitch', text: 'Its lock-ons don\'t block defense tokens.', count: 3 },
  structural: { id: 'structural', name: 'Structural Damage', text: 'It took another damage card when this happened.', count: 2 },
};

export const topSpeed = (def: FleetShipDef) => def.speedChart.length;
export const shipsOf = (faction: FleetShipDef['faction']) => Object.values(FLEET_SHIPS).filter((d) => d.faction === faction);
