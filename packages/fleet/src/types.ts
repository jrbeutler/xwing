// Fleet engine types. Units are millimetres and radians on the battlefield (3200 × 2600 by default), with the same conventions
// as the squadron engine (docs/DESIGN.md, Coordinate conventions): origin bottom-left, +y towards player 2,
// forward = (cos h, sin h).
import type { Polygon, Pose } from '@xw/core';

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
export type DefenseKind = 'brace' | 'redirect' | 'evade' | 'contain' | 'scatter';
export interface DefenseToken { kind: DefenseKind; state: 'ready' | 'exhausted' | 'discarded' }

/** Commands set on dials. Squadron comes with squadrons (step 3). */
export type Command = 'navigate' | 'squadron' | 'concentrate' | 'repair';
export const COMMANDS: readonly Command[] = ['navigate', 'squadron', 'concentrate', 'repair'];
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
  /** The space the hull takes up, length by width: the model is drawn to it, and collisions and ranges use it. */
  footprint: { l: number; w: number };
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
  /** Guns against squadrons, fired from any hull zone (normal range rules). */
  antiSquadron: DicePool;
  defense: DefenseKind[];
  /**
   * The arc lines, as angles from the ship's centre: the front arc spans ±front of straight ahead, the rear
   * arc ±rear of straight behind, and the side arcs take what is left.
   */
  arcs: { front: number; rear: number };
  /** The model library id the client draws it with. */
  model: string;
}

/**
 * Squadron keywords. Bomber: its critical hits hurt ships (otherwise only plain hits do). Escort: squadrons it
 * engages must attack it first. Swarm: against a squadron already engaged with another friendly squadron, a missed
 * shot is fired again. Rogue: moves and attacks in the same squadron-phase activation. Heavy: doesn't engage.
 */
export type Keyword = 'bomber' | 'escort' | 'swarm' | 'rogue' | 'heavy';

export interface SquadronDef {
  id: string;
  name: string;
  role: string;
  faction: Faction;
  points: number;
  hull: number;
  /** Distance band it can move (1-5). */
  speed: number;
  /** Guns against squadrons, and against ships (both at distance 1). */
  antiSquadron: DicePool;
  battery: DicePool;
  defense: DefenseKind[];
  keywords: Keyword[];
  /** The squadron game's fighter model it's drawn with (a few of them in formation). */
  model: string;
  /** Story length of one fighter, in metres. */
  lengthM: number;
}

/** A named pilot at the head of a squadron. */
export interface SquadronLeader { name: string; initiative: number }

export interface FleetSquadron {
  id: string;
  typeId: string;
  owner: PlayerId;
  name: string;
  /** Centre of its round base; `h` only orients the models. */
  pose: Pose;
  damage: number;
  tokens: DefenseToken[];
  activated: boolean;
  destroyed: boolean;
  /** Adds a point of hull; an ace also adds a shot to each attack. */
  leader?: SquadronLeader;
}

/** A damage card on a ship. `zone`: the hull zone it struck (for cards that affect one zone). */
export interface DamageCard { id: string; faceUp: boolean; zone?: Zone }

export interface DamageCardDef {
  id: string;
  name: string;
  /** What it does while face up, in plain words. */
  text: string;
  /** How many are in the deck. */
  count: number;
}

/** What an upgrade slot holds. */
export type FleetUpgradeSlot = 'officer' | 'gunnery' | 'weapon' | 'hangar' | 'systems';
/** When a shot effect applies (everything given must hold). */
export interface ShotCondition { range?: RangeBand[]; against?: 'ship' | 'squadron' }

/** What gear does, as data. Read only in effects.ts. */
export type FleetEffect =
  | { kind: 'stat'; stat: 'hull' | 'squadron' | 'engineering' | 'tokens' | 'reach'; delta: number }
  | { kind: 'shields'; zones: Zone[]; delta: number }
  /** More dice in the ship's attacks (only colours that roll at the range). */
  | { kind: 'dice'; add: DicePool; if?: ShotCondition }
  /** Blanks in the ship's attacks are rerolled once, automatically. */
  | { kind: 'refire'; shots: number; if?: ShotCondition }
  | { kind: 'ignoreObstruction' }
  /** More dice for squadrons the ship orders into action. */
  | { kind: 'squadronDice'; add: DicePool }
  /** Speed change or an extra click at one joint: on every move, or only when a Navigate dial is spent. */
  | { kind: 'navigate'; when: 'always' | 'dial'; speed?: number; yaw?: boolean }
  | { kind: 'startToken'; command: Command }
  /** A critical hit that gets through deals its card face down. */
  | { kind: 'contain' }
  /** Something that happens by itself: at the start of a round, or when an attack takes a zone's last shield. */
  | { kind: 'trigger'; on: 'round' | 'zoneDown'; do: { op: 'shield'; n: number } | { op: 'token'; command: Command } };

export interface FleetUpgradeDef {
  id: string;
  name: string;
  slot: FleetUpgradeSlot;
  points: number;
  /** What it does, in plain words. */
  text: string;
  /** How often its effects can happen in a battle (no limit when absent). */
  uses?: number;
  effects: FleetEffect[];
}

/** A fleet's commander, aboard its flagship: the effects cover every ship in the fleet. */
export interface FleetCommanderDef { id: string; name: string; faction: Faction; points: number; text: string; effects: FleetEffect[] }

/** An upgrade on a ship; `uses` left when it's limited. */
export interface FittedUpgrade { id: string; uses?: number }

export interface FleetShip {
  id: string;
  typeId: string;
  owner: PlayerId;
  name: string;
  pose: Pose;
  speed: number;
  /** Hull damage taken (one per damage card). Destroyed when it reaches the hull value. */
  damage: number;
  /** Damage cards: face down they're just damage; face up they also do something (see DAMAGE_CARDS). */
  cards: DamageCard[];
  shields: Record<Zone, number>;
  tokens: DefenseToken[];
  /** The command dial stack, top (next to reveal) first. */
  dials: CommandDial[];
  /** Command tokens banked from dials (at most one of each, at most the command value). */
  commandTokens: Command[];
  upgrades: FittedUpgrade[];
  /** The fleet's commander, on every ship they lead; cleared when the flagship is lost. */
  commander: string | null;
  /** The commander is aboard this ship. */
  flagship: boolean;
  activated: boolean;
  destroyed: boolean;
  /** Left the field of battle: out of the fight (`destroyed` is set too), but it only gives up half its points. */
  retreated?: boolean;
}

/**
 * Obstacles. A ship that ends its move on one: asteroids deal a damage card, debris 2 damage (shields first), a
 * station repairs (a damage card, else a shield). All of them obstruct attacks; squadrons fly over them.
 */
export type ObstacleKind = 'asteroid' | 'debris' | 'station';
export interface FleetObstacle { id: string; kind: ObstacleKind; polygon: Polygon }

export interface FleetPlayer { id: PlayerId; name: string; faction: Faction }

/** An attack between declaring it and dealing its damage. */
export interface AttackInProgress {
  attacker: string;
  /** The attacking hull zone; null when a squadron attacks. */
  from: Zone | null;
  defender: string;
  /** The defending hull zone; null when a squadron defends. */
  zone: Zone | null;
  range: RangeBand;
  obstructed: boolean;
  dice: Die[];
  /** Indices of the defender's tokens locked by accuracies. */
  locked: number[];
  /** A squadron without Bomber attacking a ship: critical hits do no damage. */
  weakCrits?: boolean;
}

export type FleetDecision =
  /** Simultaneous: every player listed sets dials. */
  | { kind: 'commands'; players: PlayerId[] }
  /** Deployment: place the next of your ships or squadrons in your zone. */
  | { kind: 'deploy'; player: PlayerId; unitId: string }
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
  | { kind: 'maneuver'; player: PlayerId; shipId: string }
  /** The Squadron order: activate friendly squadrons near the ship (`left` from the dial; a token adds one). */
  | { kind: 'squadronCommand'; player: PlayerId; shipId: string; left: number; token: boolean }
  /** The squadron phase: pick one of your squadrons to activate (`left` more this turn, counting this one). */
  | { kind: 'squadronActivate'; player: PlayerId; left: number }
  /** A squadron acting: move, attack, or finish. */
  | { kind: 'squadron'; player: PlayerId; squadronId: string; canMove: boolean; canAttack: boolean };

/** One defense token spent: which token, and for Evade the die, for Redirect the zone. */
export interface Spend { token: number; die?: number; zone?: Zone }

export type FleetCommand =
  /** Dials per ship: the whole stack in round 1, then one for the bottom. */
  | { type: 'setDials'; player: PlayerId; dials: Record<string, Command[]> }
  /** Place the unit asked for (a ship also sets its starting speed). */
  | { type: 'deploy'; player: PlayerId; unitId: string; x: number; y: number; speed?: number }
  /** Place all your remaining units automatically. */
  | { type: 'autoDeploy'; player: PlayerId }
  | { type: 'activate'; player: PlayerId; shipId: string }
  | { type: 'reveal'; player: PlayerId; bank: boolean }
  | { type: 'repair'; player: PlayerId; useToken: boolean; actions: RepairAction[] }
  | { type: 'reroll'; player: PlayerId; die: number | null }
  /** `concentrate`: spend the Concentrate Fire dial to add a die of that colour (already in the pool). */
  /** A ship attack; `zone` null when the target is a squadron. */
  | { type: 'attack'; player: PlayerId; from: Zone; target: string; zone: Zone | null; concentrate?: DieColor }
  /** Squadron order: activate this squadron, or `null` to finish. */
  | { type: 'commandSquadron'; player: PlayerId; squadronId: string | null }
  | { type: 'activateSquadron'; player: PlayerId; squadronId: string }
  | { type: 'squadronMove'; player: PlayerId; x: number; y: number }
  /** A squadron attack: a squadron (`zone` omitted) or a ship's hull zone. */
  | { type: 'squadronAttack'; player: PlayerId; target: string; zone?: Zone }
  | { type: 'squadronDone'; player: PlayerId }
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
  | { type: 'attack'; attacker: string; from: Zone | null; defender: string; zone: Zone | null; range: RangeBand; obstructed: boolean; dice: Die[]; concentrate?: DieColor; gear?: string[]; refired?: number }
  /** Gear did something by itself: gave shields or a token, or kept a critical hit's card face down. */
  | { type: 'gear'; shipId: string; source: string; did: 'shield' | 'token' | 'contain'; zone?: Zone; n?: number; command?: Command }
  /** The flagship is lost, and its commander's effects with it. */
  | { type: 'commanderLost'; player: PlayerId; commander: string }
  | { type: 'squadronPhase' }
  | { type: 'squadronActivate'; squadronId: string; commandedBy?: string }
  | { type: 'squadronMoved'; squadronId: string; from: Pose; to: Pose }
  | { type: 'swarm'; squadronId: string; die: number; from: Face; to: Face }
  /** A damage card dealt (face up: its effect applies). */
  | { type: 'damageCard'; shipId: string; card: string; faceUp: boolean; zone?: Zone }
  /** A hull fire burns: one more damage, then the fire is out (the card turns face down). */
  | { type: 'fire'; shipId: string }
  | { type: 'deployed'; unitId: string; pose: Pose; speed?: number }
  | { type: 'obstacle'; shipId: string; obstacleId: string; kind: ObstacleKind }
  | { type: 'locks'; defender: string; tokens: number[] }
  | {
      type: 'damage'; attacker: string; defender: string; zone: Zone | null;
      /** Tokens spent, what each did, and the dice after Evade. */
      spent: { token: number; kind: DefenseKind; zone?: Zone; die?: number; reroll?: Face }[];
      dice: Die[];
      total: number;
      /** Shields lost per zone, then hull damage. */
      shields: Partial<Record<Zone, number>>;
      hull: number;
    }
  | { type: 'retreated'; shipId: string }
  | { type: 'moved'; shipId: string; speed: number; clicks: number[]; path: Pose[]; final: Pose; shortened: number; offTable: boolean }
  | { type: 'collision'; shipId: string; other: string }
  | { type: 'destroyed'; shipId: string }
  | { type: 'over'; winner: PlayerId | null; score: Record<PlayerId, number> };

export interface Table { w: number; h: number }

export interface FleetState {
  rng: number;
  /** The battlefield, in mm. */
  table: Table;
  round: number;
  maxRounds: number;
  phase: 'deploy' | 'command' | 'ship' | 'squadron' | 'over';
  players: FleetPlayer[];
  /** The first player: activates first every round. */
  first: PlayerId;
  /** Whose turn it is to activate a ship. */
  turn: PlayerId;
  ships: FleetShip[];
  squadrons: FleetSquadron[];
  obstacles: FleetObstacle[];
  /** Units still to deploy, in placement order (players alternate). Empty once the battle starts. */
  undeployed: string[];
  /** The damage deck, shuffled (top card last). Hidden from players. */
  deck: string[];
  /** The squadron acting (in the squadron phase, or ordered by a ship), and what it has done. */
  activeSquadron: { id: string; moved: boolean; attacked: boolean; commanded: boolean } | null;
  /** The squadron phase: whose turn and how many more squadrons they activate before the other player. */
  squadronTurn: { player: PlayerId; left: number } | null;
  /** A ship's Squadron order in progress: squadrons it may still activate (a token adds one). */
  squadronOrder: { shipId: string; left: number; token: boolean } | null;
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
  /** Upgrade ids per ship, in the order of `fleets`. */
  upgrades?: Record<PlayerId, string[][]>;
  /** Each player's commander, and which of their ships (index in `fleets`) is the flagship. */
  commanders?: Record<PlayerId, { id: string; ship: number } | null>;
  /** Each player's squadrons, by type id; placed just ahead of their ships. */
  squadrons?: Record<PlayerId, string[]>;
  /** Who leads each squadron, in the order of `squadrons`. */
  leaders?: Record<PlayerId, (SquadronLeader | null)[]>;
  /** The battlefield, in mm (standard size by default). */
  table?: Table;
  /** Obstacles: true for a random set (from the seed), or a given list. Default none. */
  obstacles?: boolean | FleetObstacle[];
  /** Players place their own units before round 1 (default: the fixed line-up). */
  deploy?: boolean;
  /** With `deploy`: this player places everything first, so the other sees it before placing (default: they alternate). */
  deployFirst?: PlayerId;
  /** Hull damage each ship starts with, in the order of `fleets` (a ship always starts with at least 1 hull left). */
  damage?: Record<PlayerId, number[]>;
  /** Starting speed (default 2, capped by each ship's top speed). */
  speed?: number;
  maxRounds?: number;
}
