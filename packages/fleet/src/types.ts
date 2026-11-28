// Fleet engine types. Units are millimetres and radians on a 1829 × 914 mm table, with the same conventions
// as the squadron engine (docs/DESIGN.md, Coordinate conventions): origin bottom-left, +y towards player 2,
// forward = (cos h, sin h).
import type { Pose } from '@xw/core';

export type PlayerId = string;
export type Faction = 'coalition' | 'syndicate';
export type Zone = 'front' | 'left' | 'right' | 'rear';
export const ZONES: readonly Zone[] = ['front', 'left', 'right', 'rear'];
export type BaseSize = 'small' | 'medium' | 'large';

export type DieColor = 'red' | 'blue' | 'black';
/** `acc` = accuracy, `hit2` = double hit, `hitcrit` = hit + crit. */
export type Face = 'blank' | 'hit' | 'crit' | 'acc' | 'hit2' | 'hitcrit';
export interface Die { color: DieColor; face: Face }
export type DicePool = Partial<Record<DieColor, number>>;

export type RangeBand = 'close' | 'medium' | 'long';
export type DefenseKind = 'brace' | 'redirect' | 'evade' | 'contain';
export interface DefenseToken { kind: DefenseKind; state: 'ready' | 'exhausted' | 'discarded' }

export interface FleetShipDef {
  id: string;
  name: string;
  /** One line for the fleet builder. */
  role: string;
  faction: Faction;
  size: BaseSize;
  points: number;
  hull: number;
  command: number;
  squadron: number;
  engineering: number;
  /** speedChart[speed - 1][joint] = the most yaw clicks allowed at that joint; its length is the top speed. */
  speedChart: number[][];
  zones: Record<Zone, { shields: number; dice: DicePool }>;
  defense: DefenseKind[];
  /**
   * The arc lines, as angles from the ship's centre: the front arc spans ±front of straight ahead, the rear
   * arc ±rear of straight behind, and the side arcs take what is left.
   */
  arcs: { front: number; rear: number };
  /** The model library id the client draws it with. */
  model: string;
}

export interface FleetShip {
  id: string;
  typeId: string;
  owner: PlayerId;
  name: string;
  pose: Pose;
  speed: number;
  /** Hull damage taken. Destroyed when it reaches the hull value. */
  damage: number;
  shields: Record<Zone, number>;
  tokens: DefenseToken[];
  activated: boolean;
  destroyed: boolean;
}

export interface FleetPlayer { id: PlayerId; name: string; faction: Faction }

/** An attack between declaring it and dealing its damage. */
export interface AttackInProgress {
  attacker: string;
  from: Zone;
  defender: string;
  zone: Zone;
  range: RangeBand;
  obstructed: boolean;
  dice: Die[];
  /** Indices of the defender's tokens locked by accuracies. */
  locked: number[];
}

export type FleetDecision =
  | { kind: 'activate'; player: PlayerId }
  | { kind: 'attack'; player: PlayerId; shipId: string }
  | { kind: 'locks'; player: PlayerId; count: number }
  | { kind: 'defend'; player: PlayerId; shipId: string }
  | { kind: 'maneuver'; player: PlayerId; shipId: string };

/** One defense token spent: which token, and for Evade the die, for Redirect the zone. */
export interface Spend { token: number; die?: number; zone?: Zone }

export type FleetCommand =
  | { type: 'activate'; player: PlayerId; shipId: string }
  | { type: 'attack'; player: PlayerId; from: Zone; target: string; zone: Zone }
  | { type: 'endAttacks'; player: PlayerId }
  | { type: 'lock'; player: PlayerId; tokens: number[] }
  | { type: 'defend'; player: PlayerId; spend: Spend[] }
  | { type: 'maneuver'; player: PlayerId; speed: number; clicks: number[] };

export type FleetEvent =
  | { type: 'round'; round: number }
  | { type: 'activate'; shipId: string }
  | { type: 'attack'; attacker: string; from: Zone; defender: string; zone: Zone; range: RangeBand; obstructed: boolean; dice: Die[] }
  | { type: 'locks'; defender: string; tokens: number[] }
  | {
      type: 'damage'; attacker: string; defender: string; zone: Zone;
      /** Tokens spent, what each did, and the dice after Evade. */
      spent: { token: number; kind: DefenseKind; zone?: Zone; die?: number; reroll?: Face }[];
      dice: Die[];
      total: number;
      /** Shields lost per zone, then hull damage. */
      shields: Partial<Record<Zone, number>>;
      hull: number;
    }
  | { type: 'moved'; shipId: string; speed: number; clicks: number[]; path: Pose[]; final: Pose; shortened: number; offTable: boolean }
  | { type: 'collision'; shipId: string; other: string }
  | { type: 'destroyed'; shipId: string }
  | { type: 'over'; winner: PlayerId | null; score: Record<PlayerId, number> };

export interface FleetState {
  rng: number;
  round: number;
  maxRounds: number;
  phase: 'ship' | 'over';
  players: FleetPlayer[];
  /** The first player: activates first every round. */
  first: PlayerId;
  /** Whose turn it is to activate a ship. */
  turn: PlayerId;
  ships: FleetShip[];
  /** The ship activating, and what it has done. */
  active: { shipId: string; fired: Zone[]; speedChanged: boolean } | null;
  attack: AttackInProgress | null;
  pending: FleetDecision | null;
  log: FleetEvent[];
  result: { winner: PlayerId | null; score: Record<PlayerId, number> } | null;
}

export interface FleetSetup {
  seed: number;
  players: FleetPlayer[];
  /** Each player's ships, by type id; placed along their home edge. */
  fleets: Record<PlayerId, string[]>;
  /** Starting speed (default 2, capped by each ship's top speed). */
  speed?: number;
  maxRounds?: number;
}
