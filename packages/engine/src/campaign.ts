// The campaign after training (docs/MISSIONS.md): operations, each a board of 2-4 missions. The player flies one
// mission per operation; the others go away. Win or lose, the result sets flags that decide which missions the
// next boards offer and what forces they bring. Missions are data, like the training track; this file has the
// operations and the few pure functions the client needs (the board, recording a result, a mission as flown).
import { generateObstacles, type SquadEntry } from './game';
import { FULL_RULES } from './rules';
import {
  applyReport, crewShips, defaultCrew, isSeat, startingRoster, storyRecruit, withReplacements, type PilotReport, type RosterPilot,
  type StoryPilot,
} from './roster';
import { MEDIC_TAG } from './rescue';
import {
  applyGrant, defaultShips, loadoutCost, startingHangar, units, withReplacementShips, type Grant, type HangarShip, type Squadron, type Stock,
} from './hangar';
import { UPGRADES } from './content';
import { hullOf } from './squad';
import { applyThreat, threatLevel } from './threat';
import { rescue as rescueTemplate } from './templates';
import { OP3, OP4, OP5, OP6, OP8, OP9 } from './act1';
import { OFFICER_TAG, type MissionDef } from './training';
import type { Zone } from './types';

/** A mission on a campaign board: a mission, plus what the board shows and what its result changes. */
export interface CampaignMission extends MissionDef {
  /** One line for the board. */
  summary: string;
  /** 1 easy, 2 fair, 3 hard. */
  difficulty: 1 | 2 | 3;
  /** What is at stake, for the board. */
  stakes: string;
  /** On the board only when every one of these flags is set. */
  needs?: string[];
  /** On the board only when any one of these flags is set. */
  needsAny?: string[];
  /** Flags set by the result, what the debriefing says, named pilots who join, and gear or ships it grants. */
  outcome: Record<'win' | 'loss', { flags: string[]; text: string; joins?: StoryPilot[]; grant?: Grant }>;
  /** Forces that join (or stay away) when an earlier result set one of `any` (the briefing shows `note`). */
  extras?: { any: string[]; unless?: string[]; note: string; player?: SquadEntry[]; enemy?: SquadEntry[]; fewerEnemies?: number }[];
}

export interface Operation {
  id: string;
  number: number;
  title: string;
  /** Command's words above the board. `{officer}` is the officer's name. */
  intro: string;
  missions: CampaignMission[];
  /** Gear and ships the squadron gets as the operation begins (whichever mission it flies), with a coach tip. */
  grant?: Grant;
  /** In place of `intro` and `grant` when the last operation's mission was lost (each only if given). */
  afterLoss?: { intro?: string; grant?: Grant };
}

export interface CampaignRecord { op: string; mission: string; result: 'win' | 'loss' }
/**
 * Where a campaign stands: the officer, the flags results have set, the missions flown (one per operation), and
 * the squadron (`roster`, with `recruited` counting every pilot who has joined; absent in saves from before the
 * roster, and filled in by `withRoster`).
 */
export interface CampaignProgress {
  officer: string; flags: string[]; history: CampaignRecord[]; roster?: RosterPilot[]; recruited?: number;
  /**
   * The squadron's ships, every item it has had (`armory`), its spare units of gear (`stock`), ships ever built
   * (for ids), and the grants received.
   */
  hangar?: HangarShip[]; armory?: string[]; stock?: Stock; built?: number; granted?: string[];
}

const N = Math.PI / 2, S = -Math.PI / 2;
const at = (x: number, y: number, h: number) => ({ x, y, h });
const FAR_EDGE: Zone = { id: 'far-edge', label: 'Far edge', x0: 0, y0: 830, x1: 914, y1: 914 };
const NEAR_EDGE: Zone = { id: 'near-edge', label: 'Home edge', x0: 0, y0: 0, x1: 914, y1: 84 };
const rocks = (seed: number, n: number) => generateObstacles({ rng: seed }, { asteroid: n });
const field = (seed: number) => generateObstacles({ rng: seed }, { asteroid: 2, debris: 1, gas: 1 });

/** The player's ships: the officer's Kestrel and friends. */
const lead = (x: number, extra: Partial<SquadEntry> = {}): SquadEntry =>
  ({ pilotId: 'vale-nine', shipType: 'kestrel', pose: at(x, 60, N), name: 'Officer', ...extra, tags: [OFFICER_TAG, ...(extra.tags ?? [])] });
const wing = (x: number, name: string, extra: Partial<SquadEntry> = {}): SquadEntry =>
  ({ pilotId: 'vale-nine', shipType: 'kestrel', pose: at(x, 60, N), name, ...extra });
/** The opposition, setting up on the far edge. */
const wasp = (x: number, name: string, extra: Partial<SquadEntry> = {}): SquadEntry =>
  ({ pilotId: 'grunt-seven', shipType: 'wasp', pose: at(x, 854, S), name, ...extra });
const javelin = (x: number, name: string, extra: Partial<SquadEntry> = {}): SquadEntry =>
  ({ pilotId: 'lance-four', shipType: 'javelin', pose: at(x, 854, S), name, ...extra });

/** Fields every campaign mission shares: the full rules, a number from its operation. */
const base = (op: number) => ({ number: op, ruleset: FULL_RULES });

const HAND_BUILT: Operation[] = [
  {
    id: 'op-1', number: 1, title: 'First Command',
    intro: 'Lieutenant {officer}, welcome to the Outer Reach. Syndicate raiders are hitting our supply lanes and we are stretched thin. Three jobs need doing and you have the pilots for one. Choose.',
    grant: {
      upgrades: units('hull-plating', 2),
      note: 'Two of your Kestrels are fitted with Hull Plating: +1 hull. Gear is scarce: each set goes on one ship, and a ship shot down takes its gear with it. Win missions to earn spares, and refit your ships in the hangar between missions.',
    },
    missions: [
      {
        ...base(1), id: 'op1-supply-run', title: 'Supply Run', teaches: 'Escort', difficulty: 1,
        summary: 'Escort a supply freighter across a lane the raiders watch.',
        stakes: 'The outpost\'s repair crews need these parts.',
        intro: 'The freighter Provision carries spares for the outpost. Two raiders are waiting for it. Get it through.',
        briefing: ['Provision has a turret but little armour. Keep the raiders busy and get it off the far edge.'],
        obstacles: rocks(1101, 3), zones: [FAR_EDGE],
        player: [
          { pilotId: 'scout-two', shipType: 'wayfarer', pose: at(457, 70, N), name: 'Provision', tags: ['cargo'] },
          lead(310), wing(604, 'Wingmate'),
        ],
        enemy: [wasp(330, 'Raider 1'), wasp(584, 'Raider 2')],
        objectives: [
          { id: 'escort', label: 'Get Provision to the far edge', kind: 'reach', zone: 'far-edge', tag: 'cargo' },
          { id: 'protect', label: 'Provision must survive', kind: 'protect', tag: 'cargo' },
        ],
        maxRounds: 12,
        outcome: {
          win: { grant: { upgrades: ['hull-plating'], note: 'Provision\'s crew spared you a set of Hull Plating.' }, flags: ['supplies'], text: 'Provision made it. The outpost\'s crews will have your ships patched and ready for the next fight.' },
          loss: { flags: ['supplies-lost'], text: 'The raiders took the cargo. Those parts will end up in Syndicate ships.' },
        },
      },
      {
        ...base(1), id: 'op1-raider-hunt', title: 'Raider Hunt', teaches: 'Destroy', difficulty: 2,
        summary: 'Catch a raider patrol in an asteroid field and destroy it.',
        stakes: 'Fewer raiders now means fewer guns later.',
        intro: 'A patrol of three is using the rocks to hide. Go in after them.',
        briefing: ['Three raiders, two Wasps and a fast Javelin, in an asteroid field. Destroy all three.'],
        obstacles: rocks(1202, 5),
        player: [lead(380), wing(540, 'Wingmate')],
        enemy: [wasp(300, 'Raider 1'), javelin(457, 'Raider 2'), wasp(614, 'Raider 3')],
        objectives: [{ id: 'hunt', label: 'Destroy the raider patrol', kind: 'destroy' }],
        maxRounds: 12,
        outcome: {
          win: { grant: { upgrades: ['shield-booster'], note: 'The mechanics pulled a Shield Booster from a raider wreck.' }, flags: ['raiders-thinned'], text: 'The patrol is gone. The Syndicate will have fewer pilots to send at you.' },
          loss: { flags: ['raiders-bold'], text: 'The raiders drove you off. Word spreads: the Syndicate is getting bolder.' },
        },
      },
      {
        ...base(1), id: 'op1-listening-post', title: 'Listening Post', teaches: 'Scouting', difficulty: 2,
        summary: 'Fly past three sensor buoys while raiders hunt you.',
        stakes: 'The buoys could find the raiders\' supply depot.',
        intro: 'Three old buoys still listen out here. Fly close and they will download what they heard. Do not stop to fight unless you must.',
        briefing: ['Fly through the three buoys in order with either ship. Two Wasps will try to stop you.'],
        obstacles: rocks(1306, 3),
        markers: [
          { id: 'b1', label: '1', x: 250, y: 380, r: 26 }, { id: 'b2', label: '2', x: 660, y: 520, r: 26 },
          { id: 'b3', label: '3', x: 400, y: 700, r: 26 },
        ],
        player: [lead(380, { pilotId: 'lance-four', shipType: 'javelin' }), wing(540, 'Wingmate', { pilotId: 'lance-four', shipType: 'javelin' })],
        enemy: [wasp(300, 'Hunter 1'), wasp(614, 'Hunter 2')],
        objectives: [{ id: 'buoys', label: 'Fly through the three buoys', kind: 'course', markers: ['b1', 'b2', 'b3'] }],
        maxRounds: 10,
        outcome: {
          win: { flags: ['intel'], text: 'The buoys heard plenty: the raiders run their supplies through a depot nearby. Now we can hit it.' },
          loss: { flags: ['blind'], text: 'No data. We still do not know where the raiders resupply.' },
        },
      },
    ],
  },
  {
    id: 'op-2', number: 2, title: 'Pressure',
    intro: 'Good work out there, {officer}. The Syndicate noticed you. Keep the pressure on before they regroup.',
    grant: {
      upgrades: units('shield-booster', 2), ships: [{ hull: 'javelin', name: 'Javelin 1' }, { hull: 'javelin', name: 'Javelin 2' }],
      note: 'Two Javelin interceptors join your hangar: faster than a Kestrel, with slots for missiles, droids and sensors. Two Shield Boosters: +1 shield. Choose who flies what before each mission.',
    },
    // A lost first mission: the Javelins still come (later missions need them), the Shield Boosters do not.
    afterLoss: {
      intro: 'That one went badly, {officer}, and the Syndicate will be bolder for it. Command is sending what it can spare. Get back out there before they regroup.',
      grant: {
        ships: [{ hull: 'javelin', name: 'Javelin 1' }, { hull: 'javelin', name: 'Javelin 2' }],
        note: 'Command\'s resupply: two Javelin interceptors join your hangar, faster than a Kestrel, with slots for missiles, droids and sensors. The Shield Boosters meant for you went to a squadron that won its fight. Choose who flies what before each mission.',
      },
    },
    missions: [
      {
        ...base(2), id: 'op2-depot-strike', title: 'Depot Strike', teaches: 'Strike', difficulty: 2, needs: ['intel'],
        summary: 'Hit the raiders\' supply depot and destroy its two loaded bombers.',
        stakes: 'Without the depot the raiders run short of ordnance.',
        intro: 'The buoy data paid off. Two bombers are loading at the depot. They must not take off.',
        briefing: ['Destroy the two Anvil bombers. A Wasp flies cover for them; you do not have to kill it.'],
        obstacles: field(2101),
        player: [lead(380), wing(540, 'Wingmate', { pilotId: 'ilse-kord' })],
        enemy: [
          { pilotId: 'rook-twelve', shipType: 'anvil', pose: at(350, 854, S), name: 'Bomber 1', tags: ['bomber'] },
          { pilotId: 'rook-twelve', shipType: 'anvil', pose: at(564, 854, S), name: 'Bomber 2', tags: ['bomber'] },
          wasp(457, 'Cover'),
        ],
        objectives: [{ id: 'bombers', label: 'Destroy both bombers', kind: 'destroy', tag: 'bomber' }],
        maxRounds: 12,
        outcome: {
          win: { grant: { upgrades: units('concussion-missiles', 2), note: 'Two missile racks the raiders never got to use.' }, flags: ['depot-burned'], text: 'The depot burns. The raiders will be short of ordnance for a long time.' },
          loss: { flags: ['bombers-loose'], text: 'The bombers got away fully loaded. Expect them again.' },
        },
      },
      {
        ...base(2), id: 'op2-convoy-ambush', title: 'Take It Back', teaches: 'Interception', difficulty: 2, needs: ['supplies-lost'],
        summary: 'Catch the raider gunship carrying the stolen parts.',
        stakes: 'Recover what was lost on the supply run.',
        intro: 'The stolen parts are aboard a Bulwark gunship heading out. It is slow. Run it down.',
        briefing: ['The gunship took damage in the raid (5 hull, 1 shield). Destroy it before the round limit runs out. One Wasp escorts it.'],
        obstacles: rocks(2202, 3),
        player: [lead(300), wing(457, 'Wingmate', { pilotId: 'lance-four', shipType: 'javelin' }), wing(614, 'Second wing')],
        enemy: [
          { pilotId: 'hauler-three', shipType: 'bulwark', pose: at(457, 840, S), name: 'Gunship', hull: 5, shields: 1, tags: ['cargo'] },
          wasp(300, 'Escort'),
        ],
        objectives: [{ id: 'gunship', label: 'Destroy the gunship', kind: 'destroy', tag: 'cargo' }],
        maxRounds: 10,
        outcome: {
          win: { grant: { upgrades: ['shield-booster'], note: 'The recovered parts include a Shield Booster.' }, flags: ['supplies-recovered'], text: 'The parts are ours again, a little scorched. The outpost crews will make do.' },
          loss: { flags: [], text: 'The gunship got away with the parts. Let it go: there are bigger fights ahead.' },
        },
      },
      {
        ...base(2), id: 'op2-hold-relay', title: 'Hold the Relay', teaches: 'Survival', difficulty: 3,
        summary: 'Hold out against a bigger force until help arrives.',
        stakes: 'If the relay falls, we lose our long-range warning.',
        intro: 'Raiders are moving on the comms relay. Help is six rounds out. Keep them busy until then.',
        briefing: ['Keep at least one of your ships alive to the end of round 6. Four raiders are coming.'],
        obstacles: rocks(2303, 4),
        player: [lead(380), wing(540, 'Wingmate', { pilotId: 'ilse-kord' })],
        enemy: [wasp(260, 'Raider 1'), javelin(390, 'Raider 2'), javelin(524, 'Raider 3'), wasp(654, 'Raider 4')],
        extras: [{ any: ['raiders-thinned'], note: 'You thinned the raiders on your first hunt: one fewer ship comes at you.', fewerEnemies: 1 }],
        objectives: [{ id: 'hold', label: 'Survive until the end of round 6', kind: 'survive', rounds: 6 }],
        maxRounds: 6,
        outcome: {
          win: { grant: { upgrades: ['shield-booster'], note: 'The relay crew sent a Shield Booster from their own stores.' }, flags: ['relay-held'], text: 'The relay held. We will see the next raid coming.' },
          loss: { flags: ['relay-lost'], text: 'The relay is gone. From here on, the raiders choose where we fight.' },
        },
      },
      {
        ...base(2), id: 'op2-sweep', title: 'Sweep the Lanes', teaches: 'Patrol', difficulty: 1,
        summary: 'Clear two raiders off a trade lane with three ships.',
        stakes: 'Safe lanes keep the outpost supplied.',
        intro: 'A straightforward job: two raiders are bothering traders. You have three ships. Clear the lane.',
        briefing: ['Destroy the two Wasps.'],
        obstacles: rocks(2404, 3),
        player: [lead(300), wing(457, 'Wingmate'), wing(614, 'Second wing', { pilotId: 'lance-four', shipType: 'javelin' })],
        enemy: [wasp(380, 'Raider 1'), wasp(540, 'Raider 2')],
        objectives: [{ id: 'sweep', label: 'Destroy both raiders', kind: 'destroy' }],
        maxRounds: 10,
        outcome: {
          win: { grant: { upgrades: ['shield-booster'], note: 'A grateful trader paid in kind: a Shield Booster.' }, flags: ['lanes-clear'], text: 'The lane is clear and the traders are grateful. Some of them fly, too.' },
          loss: { flags: [], text: 'The raiders held the lane. The traders will wait.' },
        },
      },
    ],
  },
  {
    id: 'op-7', number: 7, title: 'Counterstrike',
    grant: {
      upgrades: [...units('autocannon', 2), 'patch-droid'],
      note: 'Two Autocannons (Kestrels): each fires 4 dice at range 0-2 and the defender rolls 1 fewer dodge: the best gun up close. A Patch Droid lets your Repair action fix any face-up damage card.',
    },
    intro: '{officer}, the Syndicate is massing for a push. We hit them first, or we help those already caught in it.',
    missions: [
      {
        ...base(7), id: 'op3-blockade', title: 'Run the Blockade', teaches: 'Breakthrough', difficulty: 2,
        summary: 'Get two ships through a raider blockade.',
        stakes: 'Ships through the blockade can warn the stations beyond it.',
        intro: 'Three raiders hold the gap. Get two of your ships through and the stations past it get our warning.',
        briefing: ['Get two of your ships off the far edge. Destroying the blockade is optional.'],
        obstacles: field(3101), zones: [FAR_EDGE],
        player: [lead(300), wing(457, 'Wingmate', { pilotId: 'lance-four', shipType: 'javelin' }), wing(614, 'Second wing', { pilotId: 'lance-four', shipType: 'javelin' })],
        enemy: [wasp(300, 'Blockade 1', { pose: at(300, 760, S) }), wasp(457, 'Blockade 2', { pose: at(457, 760, S) }), wasp(614, 'Blockade 3', { pose: at(614, 760, S) })],
        objectives: [{ id: 'through', label: 'Get two ships to the far edge', kind: 'reach', zone: 'far-edge', count: 2 }],
        maxRounds: 10,
        outcome: {
          win: { grant: { upgrades: ['autocannon'], note: 'The stations sent an Autocannon from their armoury.' }, flags: ['warned'], text: 'The stations are warned and arming. You will have help in the final fight.' },
          loss: { flags: [], text: 'The blockade held. The stations will fend for themselves.' },
        },
      },
      {
        ...base(7), id: 'op3-rescue', title: 'Downed Pilot', teaches: 'Rescue', difficulty: 3,
        summary: 'A damaged friendly fighter is limping home with raiders on its tail.',
        stakes: 'An experienced pilot, if you get them home.',
        intro: 'Captain Kord\'s fighter is crippled and heading for us with raiders closing. Bring her home.',
        briefing: ['Kord\'s Kestrel (3 hull, no shields) must reach your home edge. If it is destroyed, the mission fails.'],
        obstacles: rocks(3201, 3), zones: [NEAR_EDGE],
        player: [
          { pilotId: 'ilse-kord', shipType: 'kestrel', pose: at(457, 420, S), name: 'Kord', hull: 3, shields: 0, tags: ['survivor'] },
          lead(250), wing(664, 'Wingmate'),
        ],
        enemy: [wasp(380, 'Pursuer 1', { pose: at(380, 740, S) }), javelin(540, 'Pursuer 2', { pose: at(540, 740, S) })],
        extras: [{ any: ['relay-held'], note: 'The relay spotted the pursuit early and drew one pursuer off.', fewerEnemies: 1 }],
        objectives: [
          { id: 'home', label: 'Get Kord to your home edge', kind: 'reach', zone: 'near-edge', tag: 'survivor' },
          { id: 'kord', label: 'Kord must survive', kind: 'protect', tag: 'survivor' },
        ],
        maxRounds: 10,
        outcome: {
          win: {
            flags: ['kord-rescued'], text: 'Kord is home, patched up and asking to fly with you. Captain Ilse Kord joins your squadron.',
            joins: [{ id: 'story-kord', pilotId: 'ilse-kord', name: 'Ilse Kord' }],
            grant: { upgrades: ['patch-droid'], ships: [{ hull: 'kestrel', name: 'Kord\'s Kestrel' }], note: 'Kord\'s Kestrel, repaired, joins your hangar, with her Patch Droid.' },
          },
          loss: { flags: [], text: 'Kord didn\'t make it. Her squadron will remember.' },
        },
      },
      {
        ...base(7), id: 'op3-ace', title: 'The Syndicate Ace', teaches: 'Duel', difficulty: 3, needsAny: ['raiders-bold', 'bombers-loose', 'relay-lost'],
        summary: 'The raiders\' best pilot is hunting for you. Meet her on your terms.',
        stakes: 'Kill the ace and the raiders lose their nerve.',
        intro: 'Syl Ketch, the Syndicate\'s favourite ace, has asked for you by name. She brings one wingman. So do you.',
        briefing: ['Destroy Syl Ketch. Her wingman is optional.'],
        obstacles: rocks(3303, 4),
        player: [lead(380), wing(540, 'Wingmate', { pilotId: 'ilse-kord' })],
        enemy: [wasp(380, 'Syl Ketch', { pilotId: 'syl-ketch', tags: ['ace'] }), wasp(540, 'Ketch\'s wingman')],
        objectives: [{ id: 'ace', label: 'Destroy Syl Ketch', kind: 'destroy', tag: 'ace' }],
        maxRounds: 12,
        outcome: {
          win: { grant: { upgrades: ['targeting-computer'], note: 'Ketch\'s wingman ejected. Their Targeting Computer did not.' }, flags: ['ace-down'], text: 'Ketch is down. The raiders\' nerve goes with her.' },
          loss: { flags: [], text: 'Ketch got the better of you this time. She will be at the final fight.' },
        },
      },
    ],
  },
  {
    id: 'op-10', number: 10, title: 'Showdown',
    intro: 'This is it, {officer}. The Syndicate is throwing everything it has left at the outpost. How we fight it is your call.',
    missions: [
      {
        ...base(10), id: 'op4-assault', title: 'Final Assault', teaches: 'All-out battle', difficulty: 3,
        summary: 'Meet the raiders head-on and destroy their squadron.',
        stakes: 'Win and the Outer Reach is safe.',
        intro: 'Their whole squadron, led by Mara Venn. Everything you have done out here comes down to this.',
        briefing: ['Destroy the raider squadron. What you did earlier in the campaign decides who flies with you, and against you.'],
        obstacles: field(4101),
        player: [lead(380), wing(540, 'Wingmate')],
        enemy: [wasp(380, 'Mara Venn', { pilotId: 'mara-venn' }), javelin(540, 'Raider 2')],
        extras: [
          { any: ['supplies', 'supplies-recovered'], note: 'The outpost crews repaired a third fighter for you.', player: [wing(220, 'Repaired Kestrel')] },
          { any: ['kord-rescued'], note: 'Kord\'s Kestrel is back in service: one more ship for your squadron.', player: [wing(694, 'Kord\'s Kestrel')] },
          { any: ['raiders-bold'], note: 'The raiders are bold after your first hunt: an extra Wasp joins them.', enemy: [wasp(220, 'Raider 3')] },
          { any: ['bombers-loose'], unless: ['bombers-caught'], note: 'The bombers from the depot fly with them.', enemy: [{ pilotId: 'rook-twelve', shipType: 'anvil', pose: at(694, 854, S), name: 'Bomber' }] },
          { any: ['ironjaw-loose'], note: 'Ironjaw is back, patched up, leading the raid.', enemy: [{ pilotId: 'hauler-three', shipType: 'bulwark', pose: at(457, 760, S), name: 'Ironjaw' }] },
          { any: ['raid-spoiled'], note: 'Your spoiling attack cost them a ship.', fewerEnemies: 1 },
          { any: ['miners-saved'], note: 'The miners you saved fly a Kestrel with you.', player: [wing(140, 'Miners\' Kestrel')] },
        ],
        objectives: [{ id: 'final', label: 'Destroy the raider squadron', kind: 'destroy' }],
        maxRounds: 14,
        outcome: {
          win: { flags: ['victory', 'act1-won'], text: 'The Syndicate squadron is broken. The Outer Reach is safe, for now. Act I is over: the fight moves into Syndicate space.' },
          loss: { flags: ['defeat', 'act1-lost'], text: 'The raiders won the day. The outpost will hold, barely, and the war out here is far from over.' },
        },
      },
      {
        ...base(10), id: 'op4-hold', title: 'Defend the Outpost', teaches: 'Last stand', difficulty: 2,
        summary: 'Hold the line in front of the outpost until its guns are ready.',
        stakes: 'Survive and the outpost\'s guns finish the raid.',
        intro: 'The outpost\'s big guns need eight rounds to power up. Keep the raiders off it until then.',
        briefing: ['Keep at least one of your ships alive to the end of round 8.'],
        obstacles: rocks(4202, 4),
        player: [lead(380), wing(540, 'Wingmate')],
        enemy: [wasp(300, 'Raider 1'), javelin(457, 'Raider 2'), wasp(614, 'Raider 3')],
        extras: [
          { any: ['warned'], note: 'The stations you warned sent a gunship.', player: [{ pilotId: 'hauler-three', shipType: 'bulwark', pose: at(457, 70, N), name: 'Station gunship' }] },
          { any: ['kord-rescued'], note: 'Kord\'s Kestrel is back in service: one more ship for your squadron.', player: [wing(694, 'Kord\'s Kestrel')] },
          { any: ['ace-down'], note: 'With Ketch gone, one raider lost its nerve and stayed home.', fewerEnemies: 1 },
          { any: ['raiders-bold'], note: 'The raiders are bold: an extra Javelin joins them.', enemy: [javelin(220, 'Raider 4')] },
          { any: ['early-warning'], note: 'Your buoys saw them coming: the outpost\'s guns are ready a round early.', fewerEnemies: 1 },
          { any: ['ironjaw-loose'], note: 'Ironjaw is back, patched up, leading the raid.', enemy: [{ pilotId: 'hauler-three', shipType: 'bulwark', pose: at(760, 840, S), name: 'Ironjaw' }] },
        ],
        objectives: [{ id: 'hold', label: 'Survive until the end of round 8', kind: 'survive', rounds: 8 }],
        maxRounds: 8,
        outcome: {
          win: { flags: ['victory', 'act1-won'], text: 'The outpost\'s guns opened up and the raid broke against them. The Outer Reach is safe, for now. Act I is over.' },
          loss: { flags: ['defeat', 'act1-lost'], text: 'The raiders overran the defence. The outpost holds, barely, and the war out here is far from over.' },
        },
      },
    ],
  },
];

/** The campaign's operations in order: Act I (docs/CAMPAIGN.md), the hand-built set pieces and the new ones. */
export const OPERATIONS: Operation[] = (() => {
  const [op1, op2, op7, op10] = HAND_BUILT;
  return [op1, op2, OP3, OP4, OP5, OP6, op7, OP8, OP9, op10];
})();

/** Earlier results' extras: ships added to either side, or the opposition's last ships left out. */
function applyExtras(m: CampaignMission, flags: string[]): { player: SquadEntry[]; enemy: SquadEntry[]; notes: string[]; seats: number[] } {
  let player = [...m.player], enemy = [...m.enemy];
  // The mission's own player ships are the squadron's seats, except ships the objectives are about (tagged:
  // cargo, a survivor), which fly as allies. Ships added by earlier results are seats too if they are
  // call-sign fighters, and allies (named pilots, other classes) otherwise.
  const seats = player.flatMap((e, i) => ((e.tags ?? []).some((t) => t !== OFFICER_TAG) ? [] : [i]));
  const notes: string[] = [];
  for (const x of m.extras ?? []) {
    if (!x.any.some((f) => flags.includes(f)) || x.unless?.some((f) => flags.includes(f))) continue;
    notes.push(x.note);
    if (x.player) {
      x.player.forEach((e, i) => { if (isSeat(e)) seats.push(player.length + i); });
      player = [...player, ...x.player];
    }
    if (x.fewerEnemies) enemy = enemy.slice(0, Math.max(1, enemy.length - x.fewerEnemies));
    if (x.enemy) enemy = [...enemy, ...x.enemy];
  }
  return { player, enemy, notes, seats };
}

export const newCampaign = (officer: string): CampaignProgress => withHangar({ officer, flags: [], history: [], ...startingRoster(officer) });

/**
 * The progress with its hangar and armory, every grant earned so far applied once: each operation's as it
 * begins (the armorer fits its gear), each flown mission's result's (spares for the armory). Saves from before
 * the hangar get the starting ships and everything their history earned; saves from before limited gear keep
 * what their ships carry, with no spares.
 */
export function withHangar<T extends CampaignProgress>(p: T): T & Squadron & { granted: string[] } {
  let st: Squadron = p.hangar
    ? { hangar: p.hangar, armory: p.armory ?? [], stock: p.stock ?? {}, built: p.built ?? p.hangar.length }
    : { ...startingHangar(), armory: [], stock: {} };
  const granted = new Set(p.granted ?? []);
  const give = (key: string, g: Grant | undefined, at: number, fit: boolean) => {
    if (!g || granted.has(key)) return;
    granted.add(key);
    st = applyGrant(st, g, at, fit);
  };
  const last = Math.min(p.history.length, OPERATIONS.length - 1);
  for (let i = 0; i <= last; i++) {
    const h = p.history[i - 1]; // the last operation's result, then this one's issue
    if (h) give(`m:${h.mission}:${h.result}`, findCampaignMission(h.mission)?.outcome[h.result].grant, i, false);
    give(`op:${OPERATIONS[i].id}`, opGrant(OPERATIONS[i], h), i, true);
  }
  const h = p.history[last];
  if (h) give(`m:${h.mission}:${h.result}`, findCampaignMission(h.mission)?.outcome[h.result].grant, last + 1, false);
  return { ...p, ...st, granted: [...granted] };
}

/** What the current operation issued, for the board and the briefing's coach tip. */
export const currentGrant = (p: CampaignProgress): Grant | undefined => {
  const op = currentOperation(p);
  return op && opGrant(op, p.history[p.history.length - 1]);
};

/** Command's words for the current operation, which can depend on how the last one went. */
export const currentIntro = (p: CampaignProgress): string | undefined => {
  const op = currentOperation(p);
  return op && (lostLast(p.history[p.history.length - 1]) && op.afterLoss?.intro) || op?.intro;
};

const lostLast = (prev: CampaignRecord | undefined) => prev?.result === 'loss';
/** What an operation issues as it begins, after the last operation's result (`prev`). */
const opGrant = (op: Operation, prev: CampaignRecord | undefined): Grant | undefined =>
  (lostLast(prev) && op.afterLoss?.grant) || op.grant;

/** The progress with a squadron: saves from before the roster get the starting one. */
export const withRoster = (p: CampaignProgress): CampaignProgress & { roster: RosterPilot[]; recruited: number } => {
  const r = p.roster ? { ...p, roster: p.roster, recruited: p.recruited ?? p.roster.length } : { ...p, ...startingRoster(p.officer) };
  return { ...r, roster: withStoryPilots(r.roster, p.history) };
};

/**
 * The squadron with every named pilot the missions flown so far brought in (their outcomes' `joins`). Each
 * joins once; saves from before story pilots get theirs here.
 */
function withStoryPilots(roster: RosterPilot[], history: CampaignRecord[]): RosterPilot[] {
  let out = roster;
  history.forEach((h, i) => {
    for (const x of findCampaignMission(h.mission)?.outcome[h.result].joins ?? []) {
      if (!out.some((p) => p.id === x.id)) out = [...out, storyRecruit(x, i + 1)];
    }
  });
  return out;
}

/** The operation being fought: one per mission flown, undefined once the campaign is over. */
export const currentOperation = (p: CampaignProgress): Operation | undefined => OPERATIONS[p.history.length];

/** The officer is lost (life support ran out, or a failed rescue): the campaign ends there. */
export const officerLost = (p: CampaignProgress) => !!p.roster?.some((x) => x.officer && x.status === 'lost');

export const campaignOver = (p: CampaignProgress) => p.history.length >= OPERATIONS.length || officerLost(p);

/** Pilots captured in the last mission: the board now offers their rescue, once. */
export const awaitingRescue = (p: CampaignProgress) =>
  (p.roster ?? []).filter((x) => x.status === 'captured' && x.capturedAt === p.history.length - 1);

/**
 * The rescue mission offered after pilots were captured (at history index `n`): break them out of a
 * Syndicate prison barge by clearing its guards. The guard grows as the campaign goes on.
 */
export function rescueMission(n: number): CampaignMission {
  const guards = Math.min(4, 2 + Math.floor(n / 3));
  return rescueTemplate({
    id: `rescue-${n}`, number: n + 1, title: 'Prison Break', difficulty: 2, seed: 5101 + n * 17,
    summary: 'The Syndicate holds your captured pilots on a prison barge. Clear its guards and bring them home.',
    stakes: 'Your captured pilots. Fly any other mission and they are gone for good.',
    intro: '{officer}, we found them: a prison barge, lightly guarded, moving tonight. We get one try.',
    enemy: ['wasp', 'javelin', 'wasp', 'javelin'].slice(0, guards),
    outcome: {
      win: { flags: [], text: 'The guards are down and the barge struck its colours. Your pilots are home, a little worse for wear.' },
      loss: { flags: [], text: 'The barge got away with its prisoners. We will not see them again.' },
    },
  });
}

/** Whether a mission's flags let it on the board. */
export const available = (m: CampaignMission, flags: string[]) =>
  (m.needs ?? []).every((f) => flags.includes(f)) && (!m.needsAny || m.needsAny.some((f) => flags.includes(f)));

/**
 * The current operation's board: the missions the campaign so far makes available, with a rescue first when
 * pilots were just captured. A captured officer leaves the squadron one mission: their rescue.
 */
export function missionBoard(p: CampaignProgress): CampaignMission[] {
  const op = currentOperation(p);
  if (!op || officerLost(p)) return [];
  const board = op.missions.filter((m) => available(m, p.flags));
  const captured = awaitingRescue(p);
  if (!captured.length) return board;
  const rescue = rescueMission(p.history.length);
  return captured.some((x) => x.officer) ? [rescue] : [rescue, ...board];
}

export const findCampaignMission = (id: string): CampaignMission | undefined => {
  const r = /^rescue-(\d+)$/.exec(id);
  return r ? rescueMission(Number(r[1])) : OPERATIONS.flatMap((o) => o.missions).find((m) => m.id === id);
};

/** The squadron's medic ship: on the home edge, in a gap between the fighters. */
function withMedic(player: SquadEntry[]): SquadEntry[] {
  const free = (x: number) => player.every((e) => Math.abs(e.pose.x - x) >= 75 || Math.abs(e.pose.y - 60) >= 75);
  const x = [457, 140, 774, 300, 614, 60, 854].find(free) ?? 60;
  return [...player, { pilotId: 'medic-droid', shipType: 'medic', pose: at(x, 50, N), name: 'Medevac', tags: [MEDIC_TAG] }];
}

/** How many ships of a board mission the squadron flies (its seats), as earlier results shape it. */
export const seatCount = (m: CampaignMission, p: CampaignProgress) => applyExtras(m, p.flags).seats.length;

/** The seats' hulls in the order pilots fill them: the officer's seat first (if the officer flies), then the rest. */
function seatHulls(player: SquadEntry[], seats: number[], officerFlies: boolean): string[] {
  const off = officerFlies ? seats.find((i) => player[i].tags?.includes(OFFICER_TAG)) : undefined;
  return [...(off !== undefined ? [off] : []), ...seats.filter((i) => i !== off)].map((i) => hullOf(player[i]));
}

/**
 * Get the squadron ready for a board mission: replacement pilots join if too few are fit to fly its seats, and
 * standard Kestrels if the hangar is short of ships. Returns the progress to save, who flies by default, and
 * the ship each of them flies by default (hangar ids, in crew order).
 */
export function prepareCrew(m: CampaignMission, p: CampaignProgress): { progress: CampaignProgress; seats: number; crew: string[]; ships: string[] } {
  const r = withHangar(withRoster(p));
  const seats = seatCount(m, r), at = r.history.length;
  const { roster, recruited } = withReplacements(r.roster, r.recruited, at, seats);
  const { hangar, built } = withReplacementShips(r.hangar, r.built, seats);
  const crew = defaultCrew(roster, at, seats);
  const { player, seats: seatIdx } = applyExtras(m, r.flags);
  const officerFlies = crew.some((id) => roster.find((x) => x.id === id)?.officer);
  return { progress: { ...r, roster, recruited, hangar, built }, seats, crew, ships: defaultShips(hangar, seatHulls(player, seatIdx, officerFlies)) };
}

/** The coach tip for gear issued this operation: what each new item does, on the first round. */
function gearTip(g: Grant | undefined) {
  const items = (g?.upgrades ?? []).map((u) => UPGRADES[u]).filter(Boolean);
  if (!items.length && !g?.ships?.length) return [];
  const lines = items.map((u) => `${u.name}: ${u.text ?? ''}`);
  return [{ on: { roundStart: 1 }, message: { title: 'New gear', text: [g!.note, ...lines].join(' ') } }];
}

/**
 * A board mission as it will be flown: earlier results add (or remove) ships, and roster pilots fly the seats
 * (`crew`, roster ids, the officer first; by default the officer and the best wingmen fit to fly) in hangar
 * ships (`ships`, hangar ids in crew order; by default the best match for each seat). `notes` says what changed.
 */
export function missionAsFlown(m: CampaignMission, p: CampaignProgress, crew?: string[], ships?: string[]): { def: MissionDef; notes: string[] } {
  const { player, enemy, notes, seats } = applyExtras(m, p.flags);
  const r = withHangar(withRoster(p));
  const ids = crew ?? defaultCrew(r.roster, r.history.length, seats.length);
  const pilots = ids.map((id) => r.roster.find((x) => x.id === id)).filter((x): x is RosterPilot => !!x);
  // Ships: the ones chosen if they are all different hangar ships, else the defaults.
  const officerFlies = pilots.some((x) => x.officer);
  const chosen = ships && ships.length === pilots.length && new Set(ships).size === ships.length && ships.every((id) => r.hangar.some((h) => h.id === id))
    ? ships : defaultShips(r.hangar, seatHulls(player, seats, officerFlies));
  const shipFor = new Map<string, HangarShip>();
  pilots.forEach((x, i) => { const h = r.hangar.find((s) => s.id === chosen[i]); if (h) shipFor.set(x.id, h); });
  const held = m.id.startsWith('rescue-') ? awaitingRescue(r) : [];
  if (held.length) notes.unshift(`Held aboard the barge: ${held.map((x) => x.name).join(', ')}.`);
  // The Syndicate answers how far the campaign has come, who is flying and what they carry.
  const gear = [...shipFor.values()].reduce((a, h) => a + loadoutCost(h), 0);
  const threat = applyThreat(enemy, threatLevel(r.history.length, pilots, gear));
  const isBoard = currentOperation(r)?.missions.includes(m) ?? false;
  return {
    def: {
      ...m, player: withMedic(crewShips(player, seats, pilots, shipFor)), enemy: threat.enemy,
      triggers: [...(isBoard ? gearTip(currentGrant(r)) : []), ...(m.triggers ?? [])],
    },
    notes: [...notes, ...threat.notes],
  };
}

/**
 * Record a flown mission: its flags are set, the pilots who flew it bank their experience (`report`, from
 * `missionReport`), and the campaign moves on to the next operation.
 */
export function recordMission(p: CampaignProgress, missionId: string, result: 'win' | 'loss', report: PilotReport[] = []): CampaignProgress {
  const op = currentOperation(p);
  const m = missionBoard(p).find((x) => x.id === missionId);
  if (!op || !m) return p;
  const r = withHangar(withRoster(p)), at = r.history.length;
  // Ships shot down are lost with the gear fitted to them.
  const downed = new Set(report.filter((x) => x.shipId && (x.outcome === 'rescued' || x.outcome === 'lost' || x.outcome === 'captured')).map((x) => x.shipId!));
  // Pilots captured last mission: a won rescue brings them home (injured); anything else, and they are lost.
  const freed = missionId.startsWith('rescue-') && result === 'win';
  const roster = applyReport(r.roster, report, at).map((x) => (x.status === 'captured' && x.capturedAt === at - 1
    ? (freed ? { ...x, status: 'active' as const, capturedAt: undefined, ...(x.officer ? {} : { injuredUntil: at + 2 }) } : { ...x, status: 'lost' as const })
    : x));
  const history = [...p.history, { op: op.id, mission: m.id, result }];
  return withHangar({ // the result's grant, and the next operation's
    ...r,
    roster: withStoryPilots(roster, history), // named pilots this result brings in
    hangar: r.hangar.filter((x) => !downed.has(x.id)),
    flags: [...new Set([...p.flags, ...m.outcome[result].flags])],
    history,
  });
}
