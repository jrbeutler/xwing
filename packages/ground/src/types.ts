// A tactical ground mission on a grid of tiles (x to the right, y away from the player). The whole state is plain data.
export type Side = 'p1' | 'p2';
export interface Tile { x: number; y: number }
export type ClassId = 'assault' | 'heavy' | 'sharpshooter' | 'medic' | 'trooper' | 'raider' | 'gunner' | 'captain';
export type AbilityId = 'shoot' | 'sidearm' | 'overwatch' | 'hunker' | 'rungun' | 'suppress' | 'grenade' | 'rocket' | 'heal' | 'revive' | 'carry' | 'plant' | 'evac';
/** What a soldier can do without being told to. `PERKS` says what each does. */
export type PerkId = 'momentum' | 'covering' | 'rally' | 'finisher';
export interface Weapon { name: string; min: number; max: number; crit: number; /** Actions to fire it, and what it adds to aim. */ cost: number; aim: number; range: number; /** Change to the hit chance at a distance in tiles. */ kind: 'rifle' | 'shotgun' | 'cannon' | 'sniper' | 'pistol' }
export interface UnitClass { id: ClassId; name: string; blurb: string; hp: number; aim: number; move: number; weapon: Weapon; abilities: AbilityId[]; perks: PerkId[]; uses: Partial<Record<AbilityId, number>> }
/** Low pieces are half cover; high ones full cover, and block sight. Soft ones are destroyed by explosives. */
export interface Piece { id: string; x: number; y: number; w: number; h: number; high: boolean; soft: boolean; look: Look }
export type Look = 'wall' | 'crates' | 'stack' | 'barrier' | 'tank' | 'rock' | 'machine' | 'reactor' | 'console'
  | 'ice' | 'module' | 'drift' | 'tree' | 'brush' | 'ruin' | 'rubble' | 'log' | 'pipes';
/** How a map looks and is lit. */
export type Theme = 'dust' | 'ice' | 'jungle' | 'station';
export interface GroundMap { id: string; name: string; blurb: string; theme: Theme; /** Paved or decked areas (tiles, for looks only). */ floors: { x: number; y: number; w: number; h: number }[]; w: number; h: number; pieces: Piece[]; reactor: Tile; evac: Tile[]; starts: Tile[]; drops: Tile[]; pods: { cls: ClassId[]; at: Tile; walk: Tile }[] }
export interface Unit {
  id: string; side: Side; cls: ClassId; name: string; x: number; y: number; hp: number; maxHp: number; ap: number;
  uses: Partial<Record<AbilityId, number>>; cooldown: number; perks: PerkId[]; /** Those already used this round. */ spent: PerkId[];
  overwatch: boolean; hunkered: boolean; /** Pinned by this unit's suppressing fire. */ suppressedBy: string | null;
  /** out: got away. carried: over a comrade's shoulder. */
  status: 'up' | 'down' | 'dead' | 'carried' | 'out'; /** Turns of yours left to revive them, once down. */ bleed: number; carrying: string | null;
  /** Enemies start in groups that don't know you're there. */
  pod: number; awake: boolean; kills: number;
}
export type GroundCommand =
  | { type: 'move'; unit: string; to: Tile }
  | { type: 'shoot' | 'sidearm' | 'suppress' | 'heal' | 'revive' | 'carry'; unit: string; target: string }
  | { type: 'grenade' | 'rocket'; unit: string; at: Tile }
  | { type: 'overwatch' | 'hunker' | 'rungun' | 'plant' | 'evac'; unit: string }
  | { type: 'endTurn' };
export type GroundEvent = (
  | { type: 'turn'; side: Side; round: number }
  | { type: 'move'; id: string; path: Tile[]; scamper?: boolean }
  | { type: 'spotted'; ids: string[]; by: string }
  | { type: 'shot'; id: string; target: string; how: 'shot' | 'sidearm' | 'overwatch' | 'suppress' | 'finish' | 'cover'; chance: number; hit: boolean; crit: boolean; damage: number; /** The line it takes: where each stands or leans out to. */ from: Tile; to: Tile }
  | { type: 'blast'; id: string; at: Tile; how: 'grenade' | 'rocket'; hits: { id: string; damage: number }[]; broken: string[] }
  | { type: 'fell'; id: string; dead: boolean }
  | { type: 'healed'; id: string; target: string; hp: number; revived: boolean }
  | { type: 'did'; id: string; what: AbilityId; target?: string }
  | { type: 'bleeding'; id: string; left: number }
  | { type: 'perk'; id: string; what: PerkId }
  | { type: 'planted'; id: string }
  | { type: 'reinforced'; ids: string[] }
  | { type: 'warned'; what: 'reinforcements' | 'blowing' ; rounds: number }
  | { type: 'over'; won: boolean; why: string }
) & { /** The units just after it happened. */ units: Unit[] };
export interface GroundState {
  rng: number; map: GroundMap; pieces: Piece[]; units: Unit[]; turn: Side; round: number;
  /** Rounds left before the reactor goes up, once the charge is set. */
  fuse: number | null; over: { won: boolean; why: string } | null;
  /** What the last command did. */
  log: GroundEvent[];
}
