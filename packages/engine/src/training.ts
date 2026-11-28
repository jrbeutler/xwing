// The training track (docs/MISSIONS.md): eight short missions, each teaching one idea, with the rules
// switched on one step at a time. Missions are data; `missionGame` turns one into a game.
import { generateObstacles, createGame, type SquadEntry } from './game';
import { ALL_ACTIONS, FULL_RULES } from './rules';
import { isMedic, MEDIC_TAG } from './rescue';
import type { AiProfile, GameState, Marker, Objective, Obstacle, Ruleset, Trigger, Zone } from './types';

/** A mission as written: briefing, rules, table, forces, objectives and coach tips. */
export interface MissionDef {
  id: string;
  /** Position in its track (1-based), shown as "Mission 3". */
  number: number;
  title: string;
  /** What it teaches, in a few words (the campaign list). */
  teaches: string;
  /** The briefing shown before the battle: the one new idea, in plain words. */
  briefing: string[];
  /** A line in character above the briefing (the instructor in training, command in the campaign). */
  intro?: string;
  ruleset: Ruleset;
  obstacles: Obstacle[];
  zones?: Zone[];
  markers?: Marker[];
  /** The player's ships (`p1`, setting up on the near edge) and the opposition's (`p2`). */
  player: SquadEntry[];
  enemy: SquadEntry[];
  enemyAi?: AiProfile;
  objectives: Objective[];
  triggers?: Trigger[];
  maxRounds: number;
  /** Escape pods already on the table (the medic's lesson): position, pilot, rounds of life support. */
  pods?: { x: number; y: number; name: string; life: number }[];
}

export const MISSION_PLAYERS = [
  { id: 'p1', name: 'Cadets', faction: 'coalition' },
  { id: 'p2', name: 'Opposition', faction: 'syndicate' },
] as const;

/** The player's own ship in every mission carries this tag; it flies under the officer's name. */
export const OFFICER_TAG = 'officer';

/** A game of a mission: the player is `p1`, the AI `p2`. `officer` names the player's officer's ship. */
export function missionGame(def: MissionDef, seed: number, opts: { officer?: string } = {}): GameState {
  const name = opts.officer?.trim();
  const player = def.player.map((e) => (name && e.tags?.includes(OFFICER_TAG) ? { ...e, name } : e));
  return createGame({
    seed,
    players: [{ ...MISSION_PLAYERS[0] }, { ...MISSION_PLAYERS[1] }],
    squads: { p1: player, p2: def.enemy },
    obstacles: def.obstacles,
    maxRounds: def.maxRounds,
    ...(def.pods ? { pods: def.pods } : {}),
    mission: {
      id: def.id, player: 'p1', ruleset: def.ruleset, objectives: def.objectives, triggers: def.triggers ?? [],
      zones: def.zones ?? [], markers: def.markers ?? [], ai: { p2: def.enemyAi ?? 'standard' }, maxRounds: def.maxRounds,
      // A medic ship on the player's side turns escape pods on (campaign missions).
      ...(player.some(isMedic) ? { rescue: true } : {}),
    },
  });
}

const N = Math.PI / 2, S = -Math.PI / 2;
const at = (x: number, y: number, h: number) => ({ x, y, h });
const cadet = (x: number, y = 60, name = 'Cadet', extra: Partial<SquadEntry> = {}): SquadEntry =>
  ({ pilotId: 'vale-nine', shipType: 'kestrel', pose: at(x, y, N), name, ...extra });
/** The player's own ship: flown under the officer's name. */
const officer = (e: SquadEntry): SquadEntry => ({ ...e, tags: [...(e.tags ?? []), OFFICER_TAG] });
const tip = (on: Trigger['on'], title: string, text: string): Trigger => ({ on, message: { title, text } });

/** The rules switched on step by step. */
const MANEUVERS: Ruleset = { attacks: false, actions: [], linkedActions: false, redManeuvers: false, specialManeuvers: false, damageCards: false };
const ATTACKS: Ruleset = { ...MANEUVERS, attacks: true };
const TOKENS: Ruleset = { ...ATTACKS, actions: ['focus', 'evade'] };
const LOCKS: Ruleset = { ...TOKENS, actions: ['focus', 'evade', 'lock'] };
const REPOSITION: Ruleset = { ...LOCKS, actions: ['focus', 'evade', 'lock', 'barrelRoll', 'boost'], linkedActions: true, redManeuvers: true, specialManeuvers: true };
const DAMAGE: Ruleset = { ...REPOSITION, damageCards: true, actions: [...REPOSITION.actions, 'repair'] };

const FAR_EDGE: Zone = { id: 'far-edge', label: 'Far edge', x0: 0, y0: 830, x1: 914, y1: 914 };
const asteroids = (seed: number, n: number) => generateObstacles({ rng: seed }, { asteroid: n });

export const TRAINING: MissionDef[] = [
  {
    id: 'training-1', number: 1, title: 'Flight Course', teaches: 'The dial and maneuvers',
    intro: "Welcome to flight school, cadet. I'm Commander Ress. Before anyone hands you a gun, show me you can fly.",
    briefing: [
      'Every round starts with Planning: you choose a maneuver for each of your ships in secret, then all ships move at once.',
      'Planning takes three steps. 1. Tap your ship. 2. Tap one of the dots in front of it: a ghost ship shows where that move ends. Try a few to compare. 3. Press Set move. A move only counts once you press Set move.',
      'When every ship has a move set, press Execute and the ships fly.',
      'Blue maneuvers are easy, white ones normal. The number is the speed: how far the ship flies.',
      'Fly through the five gates in order. Touching a gate with your base counts.',
    ],
    ruleset: MANEUVERS, obstacles: [],
    markers: [
      { id: 'g1', label: '1', x: 457, y: 250, r: 26 }, { id: 'g2', label: '2', x: 610, y: 430, r: 26 },
      { id: 'g3', label: '3', x: 640, y: 600, r: 26 }, { id: 'g4', label: '4', x: 450, y: 680, r: 26 },
      { id: 'g5', label: '5', x: 270, y: 520, r: 26 },
    ],
    player: [officer(cadet(457))], enemy: [],
    objectives: [{ id: 'course', label: 'Fly through the gates in order', kind: 'course', markers: ['g1', 'g2', 'g3', 'g4', 'g5'] }],
    triggers: [
      tip({ roundStart: 1 }, 'Plan your move', '1. Tap your ship. 2. Tap a dot in front of it: the ghost shows where that maneuver ends. 3. Press <b>Set move</b> (or Enter). Picking a dot alone does nothing: the move must be set. 4. Press <b>Execute</b> to fly. Stuck? The 💡 button suggests a move.'),
      tip({ roundStart: 2 }, 'Every round', 'Same steps each round: pick a dot, <b>Set move</b>, <b>Execute</b>. The ship\'s button in the bar says "not set" until you press Set move.'),
      tip({ roundStart: 3 }, 'Banks and turns', 'Banks curve gently (45°), turns sharply (90°). Turning near a gate is easier at low speed.'),
      tip({ objectiveDone: 'course' }, 'Course complete', 'Nicely flown. Next: shooting.'),
    ],
    maxRounds: 12,
  },
  {
    id: 'training-2', number: 2, title: 'Target Drones', teaches: 'Firing arcs, range and attacking',
    intro: "Good flying. Now we see if you can hit anything. These drones don't shoot back. The enemy will.",
    briefing: [
      'After everyone moves, ships attack in the Engagement phase. You can shoot ships inside your firing arc (the cone in front of your ship) out to range 4.',
      'Range matters: range 2 is the sweet spot (an extra shot), range 1 costs you a shot, at range 4 the target gets an extra dodge.',
      'Destroy the three drones. They fly slowly and never shoot back.',
    ],
    ruleset: ATTACKS, obstacles: [],
    player: [officer(cadet(457))],
    // Slow, unshielded, agility-1 hulls: easy targets.
    enemy: [300, 457, 620].map((x, i) => ({ pilotId: 'rook-twelve', shipType: 'anvil', pose: at(x, i === 1 ? 620 : 540, S), name: `Drone ${i + 1}`, hull: 2, shields: 0, tags: ['drone'] })),
    enemyAi: 'drone',
    objectives: [{ id: 'drones', label: 'Destroy the drones', kind: 'destroy', tag: 'drone' }],
    triggers: [
      tip({ roundStart: 1 }, 'Line up a shot', 'When you pick a maneuver, the odds of hitting each drone from where you would end up appear over it.'),
      tip({ first: 'attack' }, 'Shots and dodges', 'Each attack fires a few shots, each with about a 50% chance to hit. The target gets one dodge per point of agility, each with about a 38% chance to cancel a hit. Hits that get through damage shields first, then hull.'),
    ],
    maxRounds: 15,
  },
  {
    id: 'training-3', number: 3, title: 'First Duel', teaches: 'Focus and Evade',
    intro: "Today someone shoots back. Your sparring partner has flown this course a hundred times. Don't take it personally.",
    briefing: [
      'From now on, each ship takes one action right after it moves. A ring of buttons opens around your ship (on a phone, the buttons are in the bottom bar). Pick one, or Skip. The suggested one is highlighted, and hovering or holding a button explains it.',
      'Actions give your ship a token that bends the dice in your favour. Every shot and every dodge is a roll: about half succeed, about a quarter fail, and about a quarter are close calls that count for nothing on their own.',
      'Focus: every close call counts, for every roll you make this round. Attacking, your shots hit 3 times in 4 instead of half the time. Defending, your dodges work 6 times in 10 instead of 4. The game spends it for you where it helps most. Take Focus when you expect to shoot this round.',
      'Evade: the next time you are shot this round, one hit is cancelled for certain. Take Evade when the enemy can shoot you but you can\'t shoot back, for example when it is behind you.',
      'Tokens last until the end of the round, then they are gone. Pick the one for the fight that is about to happen, and take a fresh one every round.',
      'Your sparring partner shoots back. Destroy it.',
    ],
    ruleset: TOKENS, obstacles: [],
    // Both fly Wasps, which have Evade (the Kestrel does not).
    player: [officer({ pilotId: 'grunt-seven', shipType: 'wasp', pose: at(457, 60, N), name: 'Cadet' })],
    enemy: [{ pilotId: 'grunt-seven', shipType: 'wasp', pose: at(457, 854, S), name: 'Sparring Partner' }],
    objectives: [{ id: 'duel', label: 'Destroy the sparring partner', kind: 'destroy' }],
    triggers: [
      tip({ first: 'moved' }, 'Pick an action', 'Your ship has moved; now it takes one action. Is the enemy in front of you, in your firing arc? Take <b>Focus</b>: your shots hit more often. Can it shoot you but you can\'t shoot it? Take <b>Evade</b>. Not sure? Focus helps both your shots and your dodges.'),
      tip({ roundStart: 2 }, 'Tokens reset', 'Last round\'s Focus or Evade is gone: tokens only last one round. Take a new action after every move.'),
    ],
    maxRounds: 12,
  },
  {
    id: 'training-4', number: 4, title: 'Wingmen', teaches: 'Lock and initiative',
    intro: 'An officer never flies alone. You have a wingmate now: keep them alive and they will return the favour.',
    briefing: [
      'Initiative: ships move in initiative order, lowest first, and attack highest first. The number beside a ship\'s name is its initiative. Ties go to you this time.',
      'A new action, Lock. Instead of a token for yourself, you pick one enemy ship within range 4 and lock onto it. It does not need to be in your firing arc.',
      'When you attack the locked ship, every shot that missed gets rolled again. That uses up the lock. A lock does nothing against any other ship.',
      'Why Lock instead of Focus? Focus is gone at the end of the round, but a lock stays until you use it. Lock an enemy you will shoot next round (it is in range but not yet in your arc), then take Focus that round: the attack gets both.',
      'If you can shoot this round, Focus is usually the better pick. If you can\'t, Lock saves up for the next attack.',
      'Two against two. Destroy both enemy ships.',
    ],
    ruleset: LOCKS, obstacles: [],
    player: [officer(cadet(380, 60, 'Cadet Kestrel')), { pilotId: 'grunt-seven', shipType: 'wasp', pose: at(540, 60, N), name: 'Wingmate' }],
    enemy: [{ pilotId: 'vale-nine', shipType: 'kestrel', pose: at(380, 854, S), name: 'Red Kestrel' }, { pilotId: 'grunt-seven', shipType: 'wasp', pose: at(540, 854, S), name: 'Red Wasp' }],
    objectives: [{ id: 'wing', label: 'Destroy both enemy ships', kind: 'destroy' }],
    triggers: [
      tip({ first: 'moved' }, 'Focus or Lock?', 'Can you shoot an enemy this round? Take <b>Focus</b>. Can\'t shoot yet? Take <b>Lock</b>, then tap the enemy you plan to attack next round. The Lock button only appears when an enemy is within range 4.'),
      tip({ first: 'lock' }, 'Locked on', 'The crosshair stays on that ship until you attack it. Next round, take Focus too: your shots on that ship get both. A ship holds one lock at a time.'),
    ],
    maxRounds: 12,
  },
  {
    id: 'training-5', number: 5, title: 'Rock Field', teaches: 'Obstacles',
    intro: 'Space is not empty, cadet. Rocks kill more rookies than the enemy does.',
    briefing: [
      'Asteroids are dangerous: flying through or onto one has a 50% chance to damage you, and you lose your action.',
      'They also block shots: an attack through an asteroid gives the defender an extra dodge.',
      'Fight through the field. Destroy both enemy ships.',
    ],
    ruleset: LOCKS, obstacles: asteroids(5505, 5),
    player: [officer(cadet(380, 60, 'Cadet Kestrel')), { pilotId: 'grunt-seven', shipType: 'wasp', pose: at(540, 60, N), name: 'Wingmate' }],
    enemy: [{ pilotId: 'vale-nine', shipType: 'kestrel', pose: at(380, 854, S), name: 'Red Kestrel' }, { pilotId: 'grunt-seven', shipType: 'wasp', pose: at(540, 854, S), name: 'Red Wasp' }],
    objectives: [{ id: 'rocks', label: 'Destroy both enemy ships', kind: 'destroy' }],
    triggers: [tip({ first: 'obstacleHit' }, 'Rock!', 'The maneuver ghost turns orange when a move would touch an asteroid. Check it before you set the dial.')],
    maxRounds: 12,
  },
  {
    id: 'training-6', number: 6, title: 'Break Contact', teaches: 'Barrel roll, boost and stress',
    intro: 'Sometimes the right call is to leave. Knowing when is what separates officers from pilots.',
    briefing: [
      'Barrel roll slides your ship sideways; boost pushes it a little further forward. Both dodge out of an enemy\'s arc.',
      'Red maneuvers and red actions give you a stress token. A stressed ship cannot act or fly red; a blue maneuver clears a stress.',
      'Special maneuvers like the K-turn (turn around) are red.',
      'Two fighters are on your tail. Get at least one of your ships off the far edge.',
    ],
    ruleset: REPOSITION, obstacles: [], zones: [FAR_EDGE],
    player: [
      officer({ pilotId: 'lance-four', shipType: 'javelin', pose: at(380, 210, N), name: 'Runner 1', tags: ['runner'] }),
      { pilotId: 'lance-four', shipType: 'javelin', pose: at(540, 210, N), name: 'Runner 2', tags: ['runner'] },
    ],
    enemy: [
      { pilotId: 'grunt-seven', shipType: 'wasp', pose: at(380, 50, N), name: 'Hunter 1' },
      { pilotId: 'grunt-seven', shipType: 'wasp', pose: at(540, 50, N), name: 'Hunter 2' },
    ],
    objectives: [{ id: 'escape', label: 'Reach the far edge', kind: 'reach', zone: 'far-edge', tag: 'runner', count: 1 }],
    triggers: [tip({ first: 'stress' }, 'Stressed', 'Until you clear it with a blue maneuver, this ship cannot take actions or fly red maneuvers.')],
    maxRounds: 8,
  },
  {
    id: 'training-7', number: 7, title: 'Attrition', teaches: 'Critical damage',
    intro: "Ships break. Pilots who keep fighting with broken ships come home. Let's see how you handle damage.",
    briefing: [
      'A critical hit (about 1 shot in 8) that reaches the hull deals a damage card: a lasting problem such as a fire or a damaged engine.',
      'Some cards can be fixed with the Repair action. The card\'s effect is listed on the ship.',
      'Two against three. Destroy the enemy squadron.',
    ],
    ruleset: DAMAGE, obstacles: asteroids(7707, 3),
    player: [officer(cadet(380, 60, 'Cadet One')), cadet(540, 60, 'Wingmate')],
    enemy: [300, 457, 620].map((x, i) => ({ pilotId: 'grunt-seven', shipType: 'wasp', pose: at(x, 854, S), name: `Raider ${i + 1}` })),
    objectives: [{ id: 'squadron', label: 'Destroy the enemy squadron', kind: 'destroy' }],
    triggers: [tip({ first: 'damageCard' }, 'Damage card', 'Tap the red tag on the ship\'s label (or hover it with a mouse) to read what it does. Repairable cards show a Repair button in the action ring.')],
    maxRounds: 12,
  },
  {
    id: 'training-8', number: 8, title: 'Escort', teaches: 'Upgrades and points',
    intro: 'Final exam. A real cargo, a real escort, and you in command of it. Bring that freighter home and you graduate.',
    briefing: [
      'Ships carry upgrades that cost squad points: here, extra shields and armour (modifications).',
      'In a battle you build your own squad within a points budget. Later missions add weapons, crew and more.',
      'Escort the freighter Lumen off the far edge. If it is destroyed, the mission fails.',
    ],
    ruleset: escortRules(), obstacles: asteroids(8808, 3), zones: [FAR_EDGE],
    player: [
      { pilotId: 'scout-two', shipType: 'wayfarer', pose: at(457, 70, N), name: 'Lumen', tags: ['freighter'] },
      officer(cadet(310, 60, 'Escort One', { upgrades: ['shield-booster'] })),
      cadet(604, 60, 'Escort Two', { upgrades: ['hull-plating'] }),
    ],
    enemy: [
      { pilotId: 'grunt-seven', shipType: 'wasp', pose: at(300, 800, S), name: 'Raider 1' },
      { pilotId: 'lance-four', shipType: 'javelin', pose: at(457, 854, S), name: 'Raider 2' },
      { pilotId: 'grunt-seven', shipType: 'wasp', pose: at(614, 800, S), name: 'Raider 3' },
    ],
    objectives: [
      { id: 'escort', label: 'Get Lumen to the far edge', kind: 'reach', zone: 'far-edge', tag: 'freighter' },
      { id: 'protect', label: 'Lumen must survive', kind: 'protect', tag: 'freighter' },
    ],
    triggers: [tip({ roundStart: 1 }, 'The freighter', 'Lumen has a turret: it can shoot in any direction you turn it to with the Rotate action.')],
    maxRounds: 12,
  },
  {
    id: 'training-9', number: 9, title: 'Search and Rescue', teaches: 'The medic ship',
    intro: 'One more thing before you graduate. Out there, pilots get shot down, and somebody has to go and get them. Today that is you.',
    briefing: [
      'Every campaign mission brings a medic ship: no guns, heavy shields, a slow dial. A pilot who is shot down ejects, and a beacon marks the escape pod.',
      'End a move with a pod inside its ring (range 1), then take the Recover action. Each pod\'s label counts down its life support: when it runs out, the pilot is lost.',
      'Three cadets ejected in an exercise. Pick up all three, most urgent first. Red moves add stress, and a stressed ship can\'t take an action, so it can\'t Recover.',
    ],
    ruleset: FULL_RULES, obstacles: asteroids(9909, 2),
    player: [officer({ pilotId: 'medic-droid', shipType: 'medic', pose: at(457, 60, N), name: 'Medevac', tags: [MEDIC_TAG] })],
    enemy: [
      { pilotId: 'grunt-seven', shipType: 'wasp', pose: at(200, 640, S), name: 'Drone 1' },
      { pilotId: 'grunt-seven', shipType: 'wasp', pose: at(720, 380, S), name: 'Drone 2' },
    ],
    enemyAi: 'drone',
    pods: [
      { x: 330, y: 290, name: 'Cadet Ames', life: 3 },
      { x: 640, y: 520, name: 'Cadet Brill', life: 7 },
      { x: 420, y: 760, name: 'Cadet Okoro', life: 10 },
    ],
    objectives: [{ id: 'rescue', label: 'Recover all three cadets', kind: 'recover' }],
    triggers: [
      tip({ roundStart: 1 }, 'The medic ship', 'Ames has the least life support left: 3 rounds. Steer the medic so a move ends with Ames\'s pod inside the red ring.'),
      tip({ first: 'recover' }, 'Pilot aboard', 'Recovered pilots are safe aboard unless the medic is destroyed. Check the countdowns and go for the next most urgent pod.'),
      tip({ first: 'stress' }, 'Stressed', 'A stressed ship can\'t take actions, Recover included. A blue maneuver clears stress: plan one before you reach the next pod.'),
    ],
    maxRounds: 12,
  },
];

/** Escort teaches upgrades on top of everything so far, plus the freighter's own actions (Rotate, Calculate, Jam). */
function escortRules(): Ruleset {
  return { ...FULL_RULES, actions: ALL_ACTIONS.filter((a) => a !== 'reload' && a !== 'coordinate' && a !== 'reinforce') };
}
