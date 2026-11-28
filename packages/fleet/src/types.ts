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

/** Commands set on dials. Squadron comes with squadrons (step 3). */
export type Command = 'navigate' | 'squadron' | 'concentrate' | 'repair';
export const COMMANDS: readonly Command[] = ['navigate', 'concentrate', 'repair'];
/** A dial as a player sees it: an opponent's dials are hidden until revealed. */
export type CommandDial = Command | 'hidden';
/** Engineering: move a shield to an adjacent zone (1 point), recover a shield (2), repair a hull damage (3). */
export type RepairAction = { kind: 'move'; from: Zone; to: Zone } | { kind: 'recover'; zone: Zone } | { kind: 'hull' };

export interface FleetShipDef {
  id: string;
  name: string;
  /** One line for the fleet builder. */
  role: string;
  faction: Faction;
  size: BaseSize;
  /** Story length in metres: the hull's true size, shared with the squadron game. Models are drawn from it. */
  lengthM: number;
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
  /** The command dial stack, top (next to reveal) first. */
  dials: CommandDial[];
  /** Command tokens banked from dials (at most one of each, at most the command value). */
  commandTokens: Command[];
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
  /** Simultaneous: every player listed sets dials. */
  | { kind: 'commands'; players: PlayerId[] }
  | { kind: 'activate'; player: PlayerId }
  /** The top dial is revealed: spend it now, or bank it as a token. */
  | { kind: 'reveal'; player: PlayerId; shipId: string; command: Command }
  /** Spend engineering points (from the Repair dial, and a Repair token if wanted). */
  | { kind: 'repair'; player: PlayerId; shipId: string; points: number; tokenPoints: number }
  /** After rolling, the attacker may spend a Concentrate Fire token to reroll a die. */
  | { kind: 'reroll'; player: PlayerId }
  | { kind: 'attack'; player: PlayerId; shipId: string }
  | { kind: 'locks'; player: PlayerId; count: number }
  | { kind: 'defend'; player: PlayerId; shipId: string }
  | { kind: 'maneuver'; player: PlayerId; shipId: string };

/** One defense token spent: which token, and for Evade the die, for Redirect the zone. */
export interface Spend { token: number; die?: number; zone?: Zone }

export type FleetCommand =
  /** Dials per ship: the whole stack in round 1, then one for the bottom. */
  | { type: 'setDials'; player: PlayerId; dials: Record<string, Command[]> }
  | { type: 'activate'; player: PlayerId; shipId: string }
  | { type: 'reveal'; player: PlayerId; bank: boolean }
  | { type: 'repair'; player: PlayerId; useToken: boolean; actions: RepairAction[] }
  | { type: 'reroll'; player: PlayerId; die: number | null }
  /** `concentrate`: spend the Concentrate Fire dial to add a die of that colour (already in the pool). */
  | { type: 'attack'; player: PlayerId; from: Zone; target: string; zone: Zone; concentrate?: DieColor }
  | { type: 'endAttacks'; player: PlayerId }
  | { type: 'lock'; player: PlayerId; tokens: number[] }
  | { type: 'defend'; player: PlayerId; spend: Spend[] }
  /** `useToken`: spend a Navigate token to change speed by 1 (more with the dial). */
  | { type: 'maneuver'; player: PlayerId; speed: number; clicks: number[]; useToken?: boolean };

export type FleetEvent =
  | { type: 'round'; round: number }
  | { type: 'commands'; player: PlayerId }
  | { type: 'activate'; shipId: string }
  | { type: 'reveal'; shipId: string; command: Command; banked: boolean }
  | { type: 'repair'; shipId: string; actions: RepairAction[]; points: number; token: boolean }
  | { type: 'reroll'; shipId: string; die: number; from: Face; to: Face }
  | { type: 'commandToken'; shipId: string; command: Command }
  | { type: 'attack'; attacker: string; from: Zone; defender: string; zone: Zone; range: RangeBand; obstructed: boolean; dice: Die[]; concentrate?: DieColor }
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

export interface Table { w: number; h: number }

export interface FleetState {
  rng: number;
  /** The table, in mm (6'×3' by default). */
  table: Table;
  round: number;
  maxRounds: number;
  phase: 'command' | 'ship' | 'over';
  players: FleetPlayer[];
  /** The first player: activates first every round. */
  first: PlayerId;
  /** Whose turn it is to activate a ship. */
  turn: PlayerId;
  ships: FleetShip[];
  /** The ship activating, and what it has done. */
  active: {
    shipId: string;
    fired: Zone[];
    /** The dial revealed and spent this activation (null if banked). */
    dial: Command | null;
    /** Concentrate Fire used this activation: the dial's extra die, the token's reroll. */
    concentrateDial: boolean;
    concentrateToken: boolean;
  } | null;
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
  /** The table, in mm (default 6'×3'). */
  table?: Table;
  /** Starting speed (default 2, capped by each ship's top speed). */
  speed?: number;
  maxRounds?: number;
}
