// A tactical ground mission on a grid of tiles (x to the right, y away from the player). The whole state is plain data.
export type Side = 'p1' | 'p2';
export interface Tile { x: number; y: number }
export type ClassId = 'assault' | 'heavy' | 'sharpshooter' | 'medic' | 'comms' | 'trooper' | 'raider' | 'gunner' | 'captain';
export type AbilityId = 'shoot' | 'sidearm' | 'melee' | 'overwatch' | 'hunker' | 'rungun' | 'suppress' | 'grenade' | 'rocket' | 'strike' | 'heal' | 'revive' | 'carry' | 'plant' | 'evac';
/** What a soldier can do without being told to. `PERKS` says what each does. */
export type PerkId = 'momentum' | 'covering' | 'rally' | 'finisher'
  | 'close' | 'elusive' | 'shredder' | 'tough' | 'field' | 'guardian' | 'steady' | 'spotter' | 'jammer' | 'beacon';
/** Kit a soldier takes along: one thing in the pack, one on the gun. */
export type GearSlot = 'pack' | 'gun';
export type GearId = 'pouch' | 'stims' | 'plates' | 'scope' | 'rounds' | 'trigger';
/** What it adds, always. `uses`: more of something they carry, even if their class has none. */
export interface GroundGear { id: GearId; slot: GearSlot; name: string; about: string; /** In the war's supplies. */ cost: number; hp?: number; aim?: number; damage?: number; crit?: number; uses?: Partial<Record<AbilityId, number>> }
export interface Weapon { name: string; min: number; max: number; crit: number; /** Actions to fire it, and what it adds to aim. */ cost: number; aim: number; range: number; /** Change to the hit chance at a distance in tiles. */ kind: 'rifle' | 'shotgun' | 'cannon' | 'sniper' | 'pistol' }
export interface UnitClass { id: ClassId; name: string; blurb: string; hp: number; aim: number; move: number; weapon: Weapon; abilities: AbilityId[]; perks: PerkId[]; uses: Partial<Record<AbilityId, number>> }
/** Low pieces are half cover; high ones full cover, and block sight. Soft ones are destroyed by explosives. */
export interface Piece { id: string; x: number; y: number; w: number; h: number; high: boolean; soft: boolean; look: Look; /** Ladders only: the way to the building they lead up, 0 east, 1 west, 2 north, 3 south. */ up?: number; /** Standing on a roof. */ on?: boolean }
export type Look = 'wall' | 'crates' | 'stack' | 'barrier' | 'tank' | 'rock' | 'machine' | 'reactor' | 'console'
  | 'ice' | 'module' | 'drift' | 'tree' | 'brush' | 'ruin' | 'rubble' | 'log' | 'pipes' | 'roof' | 'ladder';
/** How a map looks and is lit. */
export type Theme = 'dust' | 'ice' | 'jungle' | 'station';
export interface GroundMap { id: string; name: string; blurb: string; theme: Theme; /** Paved or decked areas (tiles, for looks only). */ floors: { x: number; y: number; w: number; h: number }[]; w: number; h: number; pieces: Piece[]; reactor: Tile; evac: Tile[]; starts: Tile[]; drops: Tile[]; /** A long corridor two tiles wide: its southern row. */ corridor?: number; pods: { cls: ClassId[]; at: Tile; walk: Tile }[] }
export interface Unit {
  id: string; side: Side; cls: ClassId; name: string; x: number; y: number; hp: number; maxHp: number; ap: number;
  uses: Partial<Record<AbilityId, number>>; cooldown: number; perks: PerkId[]; /** Those already used this round. */ spent: PerkId[];
  overwatch: boolean; hunkered: boolean; /** Just revived, and keeping low until their next turn. */ low: boolean; /** Pinned by this unit's suppressing fire. */ suppressedBy: string | null; /** Hit by overwatch on the move, and keeping down until their next turn. */ stopped?: boolean;
  /** out: got away. carried: over a comrade's shoulder. */
  status: 'up' | 'down' | 'dead' | 'carried' | 'out'; /** Turns of yours left to revive them, once down. */ bleed: number; carrying: string | null;
  /** Enemies start in groups that don't know you're there. */
  pod: number; awake: boolean; kills: number;
  /** Times they have gone down since the hospital last treated them. The third is the end of them. */
  downs: number;
  gear?: GearId[];
}
export type GroundCommand =
  | { type: 'move'; unit: string; to: Tile }
  | { type: 'shoot' | 'sidearm' | 'melee' | 'suppress' | 'heal' | 'revive' | 'carry'; unit: string; target: string }
  | { type: 'grenade' | 'rocket' | 'strike'; unit: string; at: Tile }
  | { type: 'overwatch' | 'hunker' | 'rungun' | 'plant' | 'evac'; unit: string }
  | { type: 'endTurn' };
export type GroundEvent = (
  | { type: 'turn'; side: Side; round: number }
  | { type: 'move'; id: string; path: Tile[]; scamper?: boolean }
  | { type: 'spotted'; ids: string[]; by: string }
  | { type: 'shot'; id: string; target: string; how: 'shot' | 'sidearm' | 'melee' | 'overwatch' | 'suppress' | 'finish' | 'cover'; chance: number; hit: boolean; crit: boolean; damage: number; /** The line it takes: where each stands or leans out to. */ from: Tile; to: Tile }
  | { type: 'blast'; id: string; at: Tile; how: 'grenade' | 'rocket' | 'strike'; hits: { id: string; damage: number }[]; broken: string[] }
  | { type: 'fell'; id: string; dead: boolean }
  /** Overwatch hit them on the move: their turn is over, and a move to cover follows if there is any near. */
  | { type: 'stopped'; id: string }
  | { type: 'healed'; id: string; target: string; hp: number; revived: boolean }
  | { type: 'did'; id: string; what: AbilityId; target?: string }
  | { type: 'bleeding'; id: string; left: number }
  | { type: 'perk'; id: string; what: PerkId }
  | { type: 'planted'; id: string }
  /** An air strike is on its way: it lands when the turn ends. */
  | { type: 'called'; id: string; at: Tile }
  /** Nobody was left in the command center to hold it. */
  | { type: 'holdLost' }
  | { type: 'reinforced'; ids: string[] }
  | { type: 'warned'; what: 'reinforcements' | 'blowing' | 'holding'; rounds: number }
  | { type: 'over'; won: boolean; why: string }
) & { /** The units just after it happened. */ units: Unit[] };
/** sabotage: set a charge on the reactor and get out. capital: take the command center and hold it. */
export type Goal = 'sabotage' | 'capital';
/** How a mission ended for each soldier, in the order they were sent. `downs` counts those since they were last treated. */
export interface GroundReport { won: boolean; rounds: number; soldiers: { home: boolean; kills: number; downs: number }[] }
export interface GroundState {
  goal: Goal;
  /** Air strikes left to call, and those called this turn. */
  strikes: number; incoming: { by: string; at: Tile }[];
  rng: number; map: GroundMap; pieces: Piece[]; units: Unit[]; turn: Side; round: number;
  /** Rounds left before the reactor goes up once the charge is set, or to hold the command center once it is taken. */
  fuse: number | null; over: { won: boolean; why: string } | null;
  /** What the last command did. */
  log: GroundEvent[];
}
