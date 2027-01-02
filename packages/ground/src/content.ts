import type { GearId, GroundGear, ClassId, GroundMap, Look, Piece, UnitClass, Weapon, PerkId } from './types';

const W: Record<string, Weapon> = {
  rifle: { name: 'Rifle', min: 3, max: 5, crit: 10, cost: 1, aim: 0, range: 16, kind: 'rifle' },
  shotgun: { name: 'Scattergun', min: 4, max: 6, crit: 20, cost: 1, aim: 0, range: 10, kind: 'shotgun' },
  cannon: { name: 'Repeater', min: 4, max: 6, crit: 0, cost: 2, aim: 15, range: 16, kind: 'cannon' },
  sniper: { name: 'Long rifle', min: 4, max: 6, crit: 25, cost: 2, aim: 30, range: 26, kind: 'sniper' },
  carbine: { name: 'Carbine', min: 2, max: 4, crit: 10, cost: 1, aim: 0, range: 16, kind: 'rifle' },
  blaster: { name: 'Blaster rifle', min: 2, max: 4, crit: 5, cost: 1, aim: 0, range: 16, kind: 'rifle' },
  scatter: { name: 'Scatter blaster', min: 3, max: 4, crit: 10, cost: 1, aim: 0, range: 10, kind: 'shotgun' },
};
/** Actions each turn. */
export const ACTIONS = 3;
export const PISTOL: Weapon = { name: 'Sidearm', min: 2, max: 3, crit: 10, cost: 1, aim: 0, range: 11, kind: 'pistol' };
/** Hand to hand: against someone right beside them, whatever cover they have. */
export const BLADE: Weapon = { name: 'Melee', min: 5, max: 7, crit: 0, cost: 1, aim: 20, range: 1.5, kind: 'pistol' };
/** The long rifle and the repeater are clumsy at less than `near` tiles: this much less likely to hit for each tile closer. */
export const CLUMSY: Partial<Record<Weapon['kind'], { near: number; each: number }>> = { sniper: { near: 6, each: 14 }, cannon: { near: 5, each: 12 } };
export const CLASSES: Record<ClassId, UnitClass> = {
  assault: { id: 'assault', name: 'Assault', blurb: 'Deadly up close, with a burst of speed when it counts.', hp: 11, aim: 72, move: 7, weapon: W.shotgun, abilities: ['shoot', 'overwatch', 'rungun', 'grenade', 'heal', 'hunker'], perks: ['momentum'], uses: { grenade: 1, heal: 1 } },
  heavy: { id: 'heavy', name: 'Heavy', blurb: 'Pins enemies down, and blows their cover away.', hp: 12, aim: 68, move: 5, weapon: W.cannon, abilities: ['shoot', 'overwatch', 'suppress', 'rocket', 'grenade', 'hunker'], perks: ['covering'], uses: { rocket: 1, grenade: 1 } },
  sharpshooter: { id: 'sharpshooter', name: 'Sharpshooter', blurb: 'Rarely misses, and finishes off anyone in sight who is badly hurt.', hp: 9, aim: 80, move: 6, weapon: W.sniper, abilities: ['shoot', 'sidearm', 'overwatch', 'grenade', 'hunker'], perks: ['finisher'], uses: { grenade: 1 } },
  medic: { id: 'medic', name: 'Medic', blurb: 'Carries stim packs to heal the team.', hp: 10, aim: 68, move: 6, weapon: W.carbine, abilities: ['shoot', 'overwatch', 'heal', 'grenade', 'hunker'], perks: ['rally'], uses: { heal: 3, grenade: 1 } },
  comms: { id: 'comms', name: 'Comms specialist', blurb: 'A steady rifle, and the one who can call the fighters down.', hp: 10, aim: 70, move: 6, weapon: W.rifle, abilities: ['shoot', 'overwatch', 'strike', 'grenade', 'hunker'], perks: [], uses: { grenade: 1 } },
  trooper: { id: 'trooper', name: 'Trooper', blurb: 'Syndicate line soldier.', hp: 6, aim: 56, move: 6, weapon: W.blaster, abilities: ['shoot', 'overwatch', 'hunker'], perks: [], uses: {} },
  raider: { id: 'raider', name: 'Raider', blurb: 'Rushes your flanks with a scatter blaster.', hp: 7, aim: 58, move: 8, weapon: W.scatter, abilities: ['shoot', 'overwatch'], perks: [], uses: {} },
  gunner: { id: 'gunner', name: 'Gunner', blurb: 'Pins your soldiers down.', hp: 8, aim: 54, move: 5, weapon: W.blaster, abilities: ['shoot', 'overwatch', 'suppress'], perks: [], uses: {} },
  captain: { id: 'captain', name: 'Captain', blurb: 'A better shot, with a grenade.', hp: 9, aim: 64, move: 6, weapon: W.blaster, abilities: ['shoot', 'overwatch', 'grenade'], perks: [], uses: { grenade: 1 } },
};
export const SIGHT = 15;
export const THROW = 8;
export const BLAST = { grenade: { radius: 1.5, damage: 3 }, rocket: { radius: 2.3, damage: 6 } } as const;
/** An air strike hits this many tiles each way from the one marked: 3 by 3. */
export const STRIKE = { reach: 1, damage: 4 } as const;
/** To hit from a roof at someone below. Shots the other way find them in half cover, behind the roof's edge. */
export const HIGH_GROUND = 15;
/** Someone just revived keeps low until their next turn: this much harder to hit, and rarely hit critically. */
export const LOW = -15;
/** Going down this often without treatment is death. */
/** What waiting for them does for the aim of someone on overwatch: they gave up the rest of their turn for it. */
export const WATCH = 10;
/** Steps someone hit by overwatch can go to get to cover. */
export const DIVE = 3;
export const MAX_DOWNS = 3;
/** Rounds to hold the command center, and how near to it counts. */
export const HOLD = 3, HOLD_REACH = 4;
export const HEAL = 4;
export const HEAL_RANGE = 1.5;
/** Special abilities that work by themselves. */
export const PERKS: Record<PerkId, { name: string; about: string }> = {
  momentum: { name: 'Momentum', about: 'A kill on their own turn gives back one action, once a turn.' },
  covering: { name: 'Covering fire', about: 'When an enemy in sight shoots at a teammate, they fire back for free, once a round.' },
  rally: { name: 'Back in the fight', about: 'Anyone they revive gets two actions right away, not one.' },
  finisher: { name: 'Finishing shot', about: 'Any enemy in sight who drops to a third of their health is killed, for free.' },
  close: { name: 'Close quarters', about: 'Hits on enemies within 4 tiles do 2 more damage.' },
  elusive: { name: 'Hard to pin', about: 'Reaction shots at them are 30% less likely to hit, and suppression never spoils their aim.' },
  shredder: { name: 'Shredder', about: 'Half cover is no help against their shots.' },
  tough: { name: 'Unbreakable', about: '3 more health.' },
  field: { name: 'Field medic', about: 'Their stim packs heal 3 more.' },
  guardian: { name: 'Guardian', about: 'On overwatch, they can fire twice before the enemy\'s turn is over.' },
  steady: { name: 'Steady aim', about: '20% more likely to hit with a shot taken before doing anything else that turn.' },
  spotter: { name: 'Spotter', about: 'Teammates are 10% more likely to hit enemies they can see.' },
  jammer: { name: 'Jammer', about: 'Enemies within 8 tiles of them are 10% less likely to hit anyone.' },
  beacon: { name: 'Beacon', about: 'One more air strike to call when the skies are yours.' },
};
/** What each role can be trained in, for experience: one of the two, for good. */
export const TRAINING: Partial<Record<ClassId, [PerkId, PerkId]>> = {
  assault: ['close', 'elusive'], heavy: ['shredder', 'tough'], sharpshooter: ['steady', 'spotter'], medic: ['field', 'guardian'], comms: ['jammer', 'beacon'],
};
/** Numbers for the trained abilities above. */
export const TRAINED = { closeRange: 4, closeDamage: 2, elusive: -30, tough: 3, field: 3, steady: 20, spotter: 10, jamRange: 8, jammer: -10 } as const;
export const GROUND_GEAR: Record<GearId, GroundGear> = {
  pouch: { id: 'pouch', slot: 'pack', name: 'Grenade pouch', about: '1 more grenade.', cost: 2, uses: { grenade: 1 } },
  stims: { id: 'stims', slot: 'pack', name: 'Stim kit', about: '2 more stim packs. Any role can use them.', cost: 2, uses: { heal: 2 } },
  plates: { id: 'plates', slot: 'pack', name: 'Armour plates', about: '2 more health.', cost: 3, hp: 2 },
  scope: { id: 'scope', slot: 'gun', name: 'Smart scope', about: '8% more likely to hit with their main gun.', cost: 3, aim: 8 },
  rounds: { id: 'rounds', slot: 'gun', name: 'Heavy rounds', about: 'Hits with their main gun do 1 more damage.', cost: 4, damage: 1 },
  trigger: { id: 'trigger', slot: 'gun', name: 'Hair trigger', about: '15% more likely to be a critical hit with their main gun.', cost: 3, crit: 15 },
};
/** A finisher shoots an enemy brought down to this share of their health. */
export const FINISH = 1 / 3;
/** Rounds to get out once the charge is set. */
export const FUSE = 6;
/** From this round more enemies land every `EVERY` rounds. */
export const LANDINGS = 9;
export const EVERY = 3;
export const COVER = { half: 25, full: 45 } as const;

export const TEAM: { cls: ClassId; name: string }[] = [
  { cls: 'assault', name: 'Mara Quill' }, { cls: 'heavy', name: 'Bran Okoro' }, { cls: 'sharpshooter', name: 'Isk Tavian' }, { cls: 'medic', name: 'Wen Sollis' },
];

/** Everyone a quick battle can be fought with: one of each role. */
export const SQUAD: { cls: ClassId; name: string }[] = [...TEAM, { cls: 'comms', name: 'Dael Orin' }];
export const SQUAD_SIZE = 4;
/** First names given to women, so the view can give them the right body. */
export const WOMEN = ['Mara', 'Isk', 'Wen', 'Juno', 'Tessa', 'Rhea', 'Noor', 'Ilse', 'Suri'];

/** The roles a player can send, in the order offered. */
export const ROLES: ClassId[] = ['assault', 'heavy', 'sharpshooter', 'medic', 'comms'];

/** What each kind of piece does: high ones are full cover and block sight, soft ones are destroyed by explosives. */
export const LOOKS: Record<Look, { high: boolean; soft: boolean }> = (() => {
  const low = { high: false, soft: false }, high = { high: true, soft: false }, crate = { high: false, soft: true }, screen = { high: true, soft: true };
  return { wall: high, tank: high, machine: high, reactor: high, ice: high, module: high, tree: high, ruin: high, stack: screen, brush: screen, crates: crate, barrier: crate, console: crate, log: crate, pipes: low, rock: low, drift: low, rubble: low, ladder: low, roof: high };
})();
/** Makes a map's pieces, with an id each. */
export const layer = () => { let n = 0; return (look: Look, x: number, y: number, w = 1, h = 1): Piece => ({ id: `${look}${n++}`, look, x, y, w, h, ...LOOKS[look] }); };
/** A landing zone: a block of tiles, column by column. */
export const zone = (x: number, y: number, w: number, h: number) => Array.from({ length: w * h }, (_, i) => ({ x: x + Math.floor(i / h), y: y + (i % h) }));

/** The reactor: land in the south-west, cross the yard, breach the reactor hall in the north, leave from the south-east. */
export const REACTOR: GroundMap = (() => {
  const p = layer();
  return {
    id: 'reactor', name: 'Dust moon', blurb: 'An open yard of tanks and crates before the reactor hall.', theme: 'dust', floors: [{ x: 4, y: 22, w: 16, h: 10 }], w: 24, h: 32, reactor: { x: 12, y: 27 },
    starts: [{ x: 4, y: 2 }, { x: 6, y: 1 }, { x: 2, y: 1 }, { x: 4, y: 0 }],
    evac: zone(18, 1, 4, 3),
    drops: [{ x: 1, y: 18 }, { x: 22, y: 18 }, { x: 1, y: 30 }, { x: 22, y: 30 }],
    pods: [{ cls: ['trooper', 'trooper', 'trooper', 'trooper'], at: { x: 10, y: 18 }, walk: { x: 17, y: 17 } }, { cls: ['trooper', 'raider', 'gunner'], at: { x: 18, y: 19 }, walk: { x: 8, y: 19 } }, { cls: ['captain', 'trooper', 'raider'], at: { x: 12, y: 24 }, walk: { x: 9, y: 28 } }],
    pieces: [
      // Landing ground
      p('rock', 3, 4, 2), p('crates', 7, 3), p('barrier', 1, 5, 2), p('rock', 9, 5, 2), p('stack', 6, 6, 1, 2), p('crates', 12, 3, 2), p('barrier', 15, 5, 2), p('crates', 20, 5, 2),
      // The yard. Corners give cover from two sides.
      p('crates', 7, 9), p('barrier', 12, 10), p('crates', 20, 10), p('barrier', 10, 14), p('crates', 15, 15), p('crates', 5, 15), p('barrier', 2, 20), p('crates', 12, 20), p('barrier', 21, 20), p('crates', 17, 20),
      p('tank', 2, 9, 3, 3), p('barrier', 7, 10, 2), p('crates', 11, 9, 2), p('stack', 15, 8, 2), p('barrier', 19, 9, 2), p('crates', 6, 13), p('rock', 12, 12, 2), p('tank', 18, 12, 3, 3), p('barrier', 9, 15, 2), p('stack', 13, 15, 1, 2), p('crates', 15, 16), p('crates', 1, 14, 2), p('barrier', 4, 16, 2), p('crates', 22, 16),
      p('stack', 7, 18), p('barrier', 11, 19, 2), p('crates', 16, 19, 2), p('crates', 3, 19), p('barrier', 20, 19, 2),
      // The hall: doors in the south wall and both sides
      p('wall', 4, 22, 4), p('wall', 10, 22, 4), p('wall', 16, 22, 4), p('wall', 4, 23, 1, 2), p('wall', 4, 27, 1, 4), p('wall', 19, 23, 1, 2), p('wall', 19, 27, 1, 4), p('wall', 4, 31, 16),
      p('console', 7, 24, 2), p('console', 15, 24, 2), p('machine', 7, 27, 1, 2), p('machine', 16, 27, 1, 2), p('crates', 9, 26), p('crates', 14, 25), p('console', 11, 25, 2), p('console', 8, 25), p('console', 15, 25), p('crates', 9, 29), p('crates', 14, 29),
      p('reactor', 12, 27), p('crates', 1, 25), p('barrier', 21, 25, 2), p('rock', 2, 28), p('rock', 22, 28),
    ],
  };
})();

/** Ice: wide lanes and long views, with little cover but solid. Land in the south-east, leave from the south-west. */
export const ICE: GroundMap = (() => {
  const p = layer();
  return {
    id: 'ice', name: 'Ice outpost', blurb: 'Long, open lanes under the aurora. Cover is scarce but solid, and a long rifle rules.', theme: 'ice', floors: [{ x: 9, y: 22, w: 9, h: 7 }], w: 26, h: 31, reactor: { x: 13, y: 26 },
    starts: [{ x: 20, y: 2 }, { x: 22, y: 1 }, { x: 18, y: 1 }, { x: 20, y: 0 }],
    evac: zone(2, 1, 4, 3),
    drops: [{ x: 1, y: 18 }, { x: 24, y: 18 }, { x: 1, y: 29 }, { x: 24, y: 29 }],
    pods: [{ cls: ['trooper', 'trooper', 'trooper'], at: { x: 8, y: 18 }, walk: { x: 3, y: 18 } }, { cls: ['trooper', 'trooper', 'gunner'], at: { x: 19, y: 20 }, walk: { x: 6, y: 19 } }, { cls: ['captain', 'trooper', 'trooper'], at: { x: 13, y: 23 }, walk: { x: 10, y: 27 } }],
    pieces: [
      // Landing shelf
      p('ice', 17, 6, 2), p('drift', 17, 4, 2), p('crates', 23, 4), p('drift', 14, 2), p('ice', 15, 5, 2), p('drift', 8, 4, 2), p('drift', 2, 6, 2), p('crates', 22, 7),
      // The flats: a buried habitat splits them into two long lanes, with ice ridges down the sides
      p('module', 11, 12, 3, 2), p('ice', 6, 10, 1, 2), p('ice', 19, 11, 1, 2), p('ice', 1, 13, 2), p('ice', 23, 15, 2),
      p('drift', 3, 9, 2), p('drift', 10, 8, 2), p('ice', 12, 9, 2), p('drift', 16, 8), p('drift', 22, 11, 2), p('crates', 8, 15), p('drift', 17, 16, 2), p('drift', 3, 13, 2), p('crates', 13, 17),
      // The far ridge line
      p('ice', 3, 16, 2), p('ice', 21, 16, 2), p('drift', 11, 17, 2), p('crates', 9, 19), p('drift', 6, 17), p('drift', 21, 17), p('drift', 17, 22), p('module', 14, 19, 2, 2), p('drift', 2, 20), p('drift', 23, 21),
      // The outpost: two habitats and an ice wall behind the reactor
      p('module', 6, 23, 2, 3), p('module', 19, 23, 2, 3), p('ice', 10, 29, 7), p('crates', 11, 23), p('drift', 15, 23, 2), p('console', 10, 26), p('crates', 16, 26), p('barrier', 12, 28, 2), p('drift', 2, 25, 2), p('drift', 22, 27),
      p('reactor', 13, 26),
    ],
  };
})();

/** Jungle: close and tangled. Trees and thickets cut every view, and there are three ways north. Leave from the east bank. */
export const JUNGLE: GroundMap = (() => {
  const p = layer(), all = (look: Look, at: [number, number][]) => at.map(([x, y]) => p(look, x, y));
  return {
    id: 'jungle', name: 'Jungle ruin', blurb: 'Great trees and fallen stone in the mist. Fights start close, and there is always a way round.', theme: 'jungle', floors: [{ x: 7, y: 18, w: 9, h: 8 }], w: 22, h: 28, reactor: { x: 11, y: 22 },
    starts: [{ x: 3, y: 1 }, { x: 5, y: 1 }, { x: 2, y: 0 }, { x: 4, y: 0 }],
    evac: zone(17, 7, 4, 3),
    drops: [{ x: 0, y: 15 }, { x: 21, y: 15 }, { x: 0, y: 26 }, { x: 21, y: 26 }],
    pods: [{ cls: ['trooper', 'trooper', 'trooper'], at: { x: 6, y: 15 }, walk: { x: 11, y: 14 } }, { cls: ['trooper', 'raider', 'gunner'], at: { x: 17, y: 16 }, walk: { x: 12, y: 16 } }, { cls: ['captain', 'trooper', 'raider'], at: { x: 11, y: 20 }, walk: { x: 9, y: 24 } }],
    pieces: [
      ...all('tree', [[1, 5], [7, 3], [10, 1], [14, 4], [19, 2], [3, 9], [9, 7], [13, 9], [6, 12], [15, 13], [1, 14], [11, 13], [19, 13], [8, 15], [14, 16], [2, 18], [19, 19], [4, 22], [17, 23], [2, 26], [19, 26], [5, 6], [16, 1], [20, 14]]),
      ...all('brush', [[6, 7], [7, 7], [12, 5], [16, 5], [2, 12], [9, 11], [10, 11], [16, 10], [17, 15], [5, 15], [4, 17], [12, 15], [18, 17], [3, 20], [18, 21]]),
      ...all('rubble', [[3, 4], [11, 3], [18, 5], [8, 9], [14, 11], [18, 11], [3, 15], [10, 16], [16, 18], [5, 25], [16, 26], [13, 2]]),
      p('log', 8, 5, 2), p('log', 1, 7, 2), p('log', 12, 7), p('log', 7, 14, 2), p('log', 14, 14, 2), p('log', 1, 15), p('log', 19, 15, 2), p('log', 15, 8), p('log', 10, 15), p('brush', 4, 10),
      // Thicker growth between the three trails
      p('brush', 4, 7),
      ...all('tree', [[5, 9], [6, 14], [9, 14], [12, 11], [15, 5], [17, 12], [2, 15], [20, 20], [3, 24], [13, 6], [9, 3], [19, 24]]),
      ...all('brush', [[6, 8], [13, 5], [10, 12], [2, 13], [16, 11], [16, 14], [6, 17], [17, 20], [1, 10], [11, 8]]),
      // The temple: a broken wall with gaps on every side
      p('ruin', 7, 18, 3), p('ruin', 13, 18, 3), p('ruin', 7, 19, 1, 2), p('ruin', 15, 19, 1, 2), p('ruin', 7, 23, 1, 3), p('ruin', 15, 23, 1, 3), p('ruin', 8, 26, 2), p('ruin', 13, 26, 2),
      p('rubble', 11, 18), p('ruin', 9, 21), p('ruin', 13, 21), p('rubble', 10, 24, 2), p('log', 13, 24), p('crates', 9, 23), p('crates', 13, 22), p('console', 11, 25),
      p('reactor', 11, 22),
    ],
  };
})();

/**
 * A station: the docking deck in the south, three compartments across the middle, one long cross corridor, then the core hall between two
 * side rooms. Every wall has more than one way through, so no single doorway can hold the team up.
 */
export const STATION: GroundMap = (() => {
  const p = layer();
  return {
    id: 'station', name: 'Space station', blurb: 'Rooms, doorways and one long corridor. Fight round the corners; there is always another way through.', theme: 'station', corridor: 19, floors: [{ x: 0, y: 8, w: 8, h: 10 }, { x: 16, y: 8, w: 8, h: 10 }, { x: 7, y: 22, w: 10, h: 8 }], w: 24, h: 30, reactor: { x: 11, y: 26 },
    starts: [{ x: 4, y: 2 }, { x: 6, y: 1 }, { x: 2, y: 1 }, { x: 4, y: 0 }],
    evac: zone(18, 1, 4, 3),
    drops: [{ x: 0, y: 19 }, { x: 23, y: 19 }, { x: 0, y: 29 }, { x: 23, y: 29 }],
    pods: [{ cls: ['trooper', 'trooper', 'trooper'], at: { x: 11, y: 11 }, walk: { x: 11, y: 16 } }, { cls: ['trooper', 'raider', 'gunner'], at: { x: 20, y: 15 }, walk: { x: 8, y: 19 } }, { cls: ['captain', 'trooper', 'trooper'], at: { x: 11, y: 24 }, walk: { x: 14, y: 28 } }],
    pieces: [
      // Docking deck, with three doors north
      p('wall', 0, 7, 2), p('wall', 4, 7, 7), p('wall', 13, 7, 7), p('wall', 22, 7, 2),
      p('pipes', 0, 3, 1, 2), p('pipes', 23, 3, 1, 2), p('crates', 7, 3), p('barrier', 1, 5, 2), p('crates', 6, 5, 2), p('stack', 10, 3), p('barrier', 14, 5, 2), p('crates', 16, 3, 2), p('crates', 12, 1, 2),
      // Cargo hold (west), hub and engineering (east), each cut in two
      p('wall', 8, 8), p('wall', 8, 11, 1, 4), p('wall', 8, 17), p('wall', 15, 8), p('wall', 15, 11, 1, 4), p('wall', 15, 17),
      p('wall', 0, 13, 2), p('wall', 5, 13, 3), p('wall', 10, 13, 3), p('wall', 16, 13, 3), p('wall', 22, 13, 2),
      p('stack', 2, 10, 2), p('crates', 5, 9), p('crates', 6, 11), p('barrier', 1, 8), p('crates', 1, 15), p('stack', 5, 15, 1, 2), p('barrier', 2, 17), p('barrier', 3, 9, 2), p('barrier', 3, 16),
      p('console', 11, 9, 2), p('barrier', 9, 12), p('crates', 14, 11), p('barrier', 11, 15, 2), p('crates', 9, 17), p('console', 14, 15), p('crates', 12, 17),
      p('machine', 18, 10, 1, 2), p('pipes', 21, 9, 2), p('crates', 17, 9), p('console', 22, 11), p('machine', 21, 16, 2), p('pipes', 17, 15, 2), p('barrier', 22, 14), p('crates', 19, 8),
      // The long corridor
      p('wall', 0, 18, 3), p('wall', 5, 18, 6), p('wall', 13, 18, 6), p('wall', 21, 18, 3),
      p('crates', 6, 19), p('pipes', 9, 20), p('barrier', 13, 19), p('crates', 17, 20), p('barrier', 2, 20), p('crates', 21, 19), p('barrier', 11, 20),
      // The core hall and the rooms either side
      p('wall', 0, 21, 2), p('wall', 4, 21, 6), p('wall', 14, 21, 6), p('wall', 22, 21, 2),
      p('wall', 6, 22, 1, 2), p('wall', 6, 26, 1, 4), p('wall', 17, 22, 1, 2), p('wall', 17, 26, 1, 4),
      p('console', 1, 28, 2), p('crates', 3, 24), p('barrier', 1, 25), p('stack', 4, 26), p('console', 21, 28, 2), p('crates', 20, 24), p('barrier', 21, 25), p('machine', 19, 26),
      p('console', 8, 24, 2), p('console', 14, 24, 2), p('machine', 8, 27, 1, 2), p('machine', 15, 27, 1, 2), p('pipes', 10, 29, 4), p('barrier', 13, 26), p('crates', 9, 26), p('crates', 10, 22), p('crates', 13, 22),
      p('reactor', 11, 26),
    ],
  };
})();

/** Every place a mission can happen, in the order they are offered. */
export const MAPS: GroundMap[] = [REACTOR, ICE, JUNGLE, STATION];
