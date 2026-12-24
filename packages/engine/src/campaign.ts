// The campaign after training (docs/CAMPAIGN.md, docs/MISSIONS.md). Act I is a goal, not a fixed list: the
// squadron earns ships and gear by winning missions, and the Showdown opens once it holds everything on the
// act's checklist (ACT1_GOAL). Each board is built from where the campaign stands: written missions from the
// chapters near the current stage (some need gear before they can be flown), story missions earlier results
// set up, and generated missions for checklist items no written mission can still earn. Results set flags
// that decide which missions come up and what forces they bring. This file has the chapters and the pure
// functions the client needs (the board, the checklist, recording a result, a mission as flown).
import { generateObstacles, type SquadEntry } from './game';
import { FULL_RULES } from './rules';
import {
  applyReport, crewShips, defaultCrew, isSeat, startingRoster, storyRecruit, withReplacements, type PilotReport, type RosterPilot,
  type StoryPilot,
} from './roster';
import { MEDIC_TAG } from './rescue';
import { withPortraits } from './portraits';
import {
  applyGrant, defaultShips, loadoutCost, startingHangar, units, withReplacementShips, type Grant, type HangarShip, type Squadron, type Stock,
} from './hangar';
import { SHIP_TYPES, UPGRADES } from './content';
import { hullOf } from './squad';
import { applyThreat, hardenAmbush, threatLevel } from './threat';
import { defend, escort, hunt, recon, rescue as rescueTemplate, strike } from './templates';
import { OP3, OP4, OP5, OP6, OP8, OP9 } from './act1';
import { OFFICER_TAG, type MissionDef } from './training';
import { acrossOn, alongOn, BATTLE_TABLE, farEdge, homeEdge, scaledCount, SMALL_TABLE, type Table } from './maneuvers';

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
  /**
   * The officer must fly it (when they can: a captured officer can't). Most missions leave it to the player,
   * who may keep the officer aboard to give wingmen the seats and the experience.
   */
  officerRequired?: boolean;
  /** Gear (upgrade ids) or ships (`ship:<hull>`) the squadron must hold to fly it; locked on the board until then. */
  requires?: string[];
  /** Flags set by the result, what the debriefing says, named pilots who join, and gear or ships it grants. */
  outcome: Record<'win' | 'loss', { flags: string[]; text: string; joins?: StoryPilot[]; grant?: Grant }>;
  /** Forces that join (or stay away) when an earlier result set one of `any` (the briefing shows `note`). */
  extras?: { any: string[]; unless?: string[]; note: string; player?: SquadEntry[]; enemy?: SquadEntry[]; fewerEnemies?: number }[];
}

/**
 * A chapter of the act: missions of one stage of the story. Its missions come up on the board while the
 * campaign is near that stage (`number`, from 1), and Command's words introduce it.
 */
export interface Operation {
  id: string;
  number: number;
  title: string;
  /** Command's words above the board. `{officer}` is the officer's name. */
  intro: string;
  missions: CampaignMission[];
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
  /** Gear that has flown once, so its coach tip has been shown. */
  introduced?: string[];
}

const N = Math.PI / 2, S = -Math.PI / 2;
const at = (x: number, y: number, h: number) => ({ x, y, h });
const rocks = (seed: number, n: number, t = BATTLE_TABLE) => generateObstacles({ rng: seed }, { asteroid: scaledCount(n, t) }, t);
const field = (seed: number, t = BATTLE_TABLE) => generateObstacles({ rng: seed }, { asteroid: scaledCount(2, t), debris: scaledCount(1, t), gas: 1 }, t);
/** The hand-built missions place their ships as on the small table; this moves them out to the mission's own. */
function laidOut(m: CampaignMission): CampaignMission {
  const t = m.table ?? BATTLE_TABLE;
  const move = (e: SquadEntry): SquadEntry => ({ ...e, pose: { ...e.pose, x: acrossOn(e.pose.x, t), y: alongOn(e.pose.y, t) } });
  return {
    ...m, table: t, player: m.player.map(move), enemy: m.enemy.map(move),
    ...(m.extras ? { extras: m.extras.map((x) => ({ ...x, ...(x.player ? { player: x.player.map(move) } : {}), ...(x.enemy ? { enemy: x.enemy.map(move) } : {}) })) } : {}),
  };
}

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

/** The blockade's gap, and the long way home for a crippled fighter. */
const GAP: Table = BATTLE_TABLE, CHASE: Table = { w: 1200, h: 1600 };

const HAND_BUILT: Operation[] = ([
  {
    id: 'op-1', number: 1, title: 'First Command',
    intro: 'Lieutenant {officer}, welcome to the Outer Reach. Syndicate raiders are hitting our supply lanes and we are stretched thin. You have four Kestrels and nothing else: every ship and every piece of gear you get, you earn. Get the squadron ready before the Syndicate comes for the outpost.',
    missions: [
      escort({
        id: 'op1-supply-run', number: 1, title: 'Supply Run', difficulty: 1, seed: 1101, cargo: 'Provision',
        summary: 'Escort a supply freighter down a lane the raiders watch.',
        stakes: 'The outpost\'s repair crews need these parts.',
        intro: 'The freighter Provision carries spares for the outpost. Two raiders are waiting for it down the lane. Get it through.',
        hulls: ['kestrel', 'kestrel'], enemy: ['wasp', 'wasp'],
        outcome: {
          win: { grant: { upgrades: units('hull-plating', 2), note: 'Provision\'s crew spared you two sets of Hull Plating.' }, flags: ['supplies'], text: 'Provision made it. The outpost\'s crews will have your ships patched and ready for the next fight.' },
          loss: { flags: ['supplies-lost'], text: 'The raiders took the cargo. Those parts will end up in Syndicate ships.' },
        },
      }),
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
        maxRounds: 14,
        outcome: {
          win: { grant: { upgrades: units('shield-booster', 2), note: 'The mechanics pulled two Shield Boosters from the raider wrecks.' }, flags: ['raiders-thinned'], text: 'The patrol is gone. The Syndicate will have fewer pilots to send at you.' },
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
          { id: 'b1', label: '1', x: 330, y: 420, r: 26 }, { id: 'b2', label: '2', x: 640, y: 560, r: 26 },
          { id: 'b3', label: '3', x: 500, y: 730, r: 26 },
        ],
        player: [lead(380, { pilotId: 'lance-four', shipType: 'javelin' }), wing(540, 'Wingmate', { pilotId: 'lance-four', shipType: 'javelin' })],
        enemy: [wasp(300, 'Hunter 1'), wasp(614, 'Hunter 2')],
        objectives: [{ id: 'buoys', label: 'Fly through the three buoys', kind: 'course', markers: ['b1', 'b2', 'b3'] }],
        maxRounds: 13,
        outcome: {
          win: { flags: ['intel'], text: 'The buoys heard plenty: the raiders run their supplies through a depot nearby. Now we can hit it.' },
          loss: { flags: ['blind'], text: 'No data. We still do not know where the raiders resupply.' },
        },
      },
    ],
  },
  {
    id: 'op-2', number: 2, title: 'Pressure',
    intro: 'The Syndicate has noticed you, {officer}. Keep the pressure on before they regroup. The traders on the lanes have fast ships, if you can earn their trust.',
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
        maxRounds: 14,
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
        maxRounds: 13,
        outcome: {
          win: { grant: { upgrades: ['shield-booster', 'hull-plating'], note: 'The recovered parts include a Shield Booster and a set of Hull Plating.' }, flags: ['supplies-recovered'], text: 'The parts are ours again, a little scorched. The outpost crews will make do.' },
          loss: { flags: [], text: 'The gunship got away with the parts. Let it go: there are bigger fights ahead.' },
        },
      },
      {
        ...base(2), id: 'op2-hold-relay', title: 'Hold the Relay', teaches: 'Survival', difficulty: 3,
        summary: 'Hold out against a bigger force until help arrives.',
        stakes: 'If the relay falls, we lose our long-range warning.',
        intro: 'Raiders are moving on the comms relay. Help is seven rounds out. Keep them busy until then.',
        briefing: ['Keep at least one of your ships alive to the end of round 7. Four raiders are coming.'],
        obstacles: rocks(2303, 4),
        player: [lead(380), wing(540, 'Wingmate', { pilotId: 'ilse-kord' })],
        enemy: [wasp(260, 'Raider 1'), javelin(390, 'Raider 2'), javelin(524, 'Raider 3'), wasp(654, 'Raider 4')],
        extras: [{ any: ['raiders-thinned'], note: 'You thinned the raiders on your first hunt: one fewer ship comes at you.', fewerEnemies: 1 }],
        objectives: [{ id: 'hold', label: 'Survive until the end of round 7', kind: 'survive', rounds: 7 }],
        maxRounds: 7,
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
        maxRounds: 13,
        outcome: {
          win: { grant: { ships: [{ hull: 'javelin', name: 'Javelin 1' }, { hull: 'javelin', name: 'Javelin 2' }], note: 'The traders lend you two Javelin interceptors: faster than a Kestrel, with slots for missiles, droids and sensors. Choose who flies what before each mission.' }, flags: ['lanes-clear'], text: 'The lane is clear and the traders are grateful. Some of them fly, too.' },
          loss: { flags: [], text: 'The raiders held the lane. The traders will wait.' },
        },
      },
    ],
  },
  {
    id: 'op-7', number: 7, title: 'Counterstrike',
    intro: '{officer}, the Syndicate is massing for a push. We hit them first, or we help those already caught in it.',
    missions: [
      {
        ...base(7), id: 'op3-blockade', title: 'Run the Blockade', teaches: 'Breakthrough', difficulty: 2, requires: ['ship:javelin'],
        summary: 'Get two ships through a raider blockade.',
        stakes: 'Ships through the blockade can warn the stations beyond it.',
        intro: 'Three raiders hold the gap. Get two of your ships through and the stations past it get our warning.',
        briefing: ['Get two of your ships off the far edge. Destroying the blockade is optional.'],
        obstacles: field(3101, GAP), zones: [farEdge(GAP)], table: GAP,
        player: [lead(300), wing(457, 'Wingmate', { pilotId: 'lance-four', shipType: 'javelin' }), wing(614, 'Second wing', { pilotId: 'lance-four', shipType: 'javelin' })],
        enemy: [wasp(300, 'Blockade 1', { pose: at(300, 760, S) }), wasp(457, 'Blockade 2', { pose: at(457, 760, S) }), wasp(614, 'Blockade 3', { pose: at(614, 760, S) })],
        objectives: [{ id: 'through', label: 'Get two ships to the far edge', kind: 'reach', zone: 'far-edge', count: 2 }],
        maxRounds: 13,
        outcome: {
          win: { grant: { upgrades: units('autocannon', 2), note: 'The stations sent two Autocannons from their armoury.' }, flags: ['warned'], text: 'The stations are warned and arming. You will have help in the final fight.' },
          loss: { flags: [], text: 'The blockade held. The stations will fend for themselves.' },
        },
      },
      {
        ...base(7), id: 'op3-rescue', title: 'Downed Pilot', teaches: 'Rescue', difficulty: 3,
        summary: 'A damaged friendly fighter is limping home with raiders on its tail.',
        stakes: 'An experienced pilot, if you get them home.',
        intro: 'Captain Kord\'s fighter is crippled and heading for us with raiders closing. Bring her home.',
        briefing: ['Kord\'s Kestrel (3 hull, no shields) must reach your home edge. If it is destroyed, the mission fails.'],
        obstacles: rocks(3201, 3, CHASE), zones: [homeEdge(CHASE)], table: CHASE,
        ambushes: [{ tag: 'survivor', at: 720, from: 'left', homeward: true, enemy: [wasp(0, 'Interceptor 1'), wasp(0, 'Interceptor 2')] }],
        player: [
          { pilotId: 'ilse-kord', shipType: 'kestrel', pose: at(457, 460, S), name: 'Kord', hull: 3, shields: 0, tags: ['survivor'] },
          lead(250, { pose: at(300, 700, N) }), wing(664, 'Wingmate', { pose: at(614, 700, N) }),
        ],
        enemy: [wasp(380, 'Pursuer 1', { pose: at(380, 830, S) }), javelin(540, 'Pursuer 2', { pose: at(540, 830, S) })],
        extras: [{ any: ['relay-held'], note: 'The relay spotted the pursuit early and drew one pursuer off.', fewerEnemies: 1 }],
        objectives: [
          { id: 'home', label: 'Get Kord to your home edge', kind: 'reach', zone: 'near-edge', tag: 'survivor' },
          { id: 'kord', label: 'Kord must survive', kind: 'protect', tag: 'survivor' },
        ],
        maxRounds: 13,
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
        maxRounds: 14,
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
        ...base(10), id: 'op4-assault', title: 'Final Assault', teaches: 'All-out battle', difficulty: 3, officerRequired: true,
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
        maxRounds: 16,
        outcome: {
          win: { flags: ['victory', 'act1-won'], text: 'The Syndicate squadron is broken. The Outer Reach is safe, for now. Act I is over: the fight moves into Syndicate space.' },
          loss: { flags: ['defeat', 'act1-lost'], text: 'The raiders won the day. The outpost will hold, barely, and the war out here is far from over.' },
        },
      },
      {
        ...base(10), id: 'op4-hold', title: 'Defend the Outpost', teaches: 'Last stand', difficulty: 2, officerRequired: true,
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
] as Operation[]).map((o) => ({ ...o, missions: o.missions.map((m) => (m.ambushes?.length && !('homeward' in m.ambushes[0]) ? m : laidOut(m))) }));

/** Act I's chapters in story order: the hand-built set pieces and the ones from act1.ts. */
export const OPERATIONS: Operation[] = (() => {
  const [op1, op2, op7] = HAND_BUILT;
  return [op1, op2, OP3, OP4, OP5, OP6, op7, OP8, OP9];
})();

/** The Showdown, Act I's finale: on the board once the squadron holds everything on the checklist. */
export const FINALE: Operation = HAND_BUILT[3];

export const ACT = { number: 1, title: 'The Outer Reach' };

/** One line of an act's checklist: hold `count` of an item (an upgrade id, or `ship:<hull>`). */
export interface GoalItem { item: string; count: number; label: string }

/** What the squadron must hold before the Showdown: every item here is earned by winning missions. */
export const ACT1_GOAL: GoalItem[] = [
  { item: 'ship:javelin', count: 2, label: 'Javelin interceptors' },
  { item: 'hull-plating', count: 2, label: 'Hull Plating' },
  { item: 'shield-booster', count: 2, label: 'Shield Boosters' },
  { item: 'concussion-missiles', count: 1, label: 'Concussion Missiles' },
  { item: 'proton-torpedoes', count: 1, label: 'Proton Torpedoes' },
  { item: 'autocannon', count: 1, label: 'Autocannon' },
  { item: 'ion-cannon', count: 1, label: 'Ion Cannon' },
];

/** An item's name: a ship's hull ("Javelin Interceptor") or a piece of gear ("Hull Plating"). */
export const itemName = (item: string): string =>
  item.startsWith('ship:') ? SHIP_TYPES[item.slice(5)]?.name ?? item.slice(5) : UPGRADES[item]?.name ?? item;

/** How many of an item the squadron holds: ships of a hull in the hangar, or units of gear fitted or spare. */
export function held(st: Squadron, item: string): number {
  if (item.startsWith('ship:')) return st.hangar.filter((h) => h.hull === item.slice(5)).length;
  return (st.stock[item] ?? 0) + st.hangar.reduce((n, h) => n + h.upgrades.filter((u) => u === item).length, 0);
}

/** The act's checklist as the squadron stands: what it holds of each item. */
export function goalProgress(p: CampaignProgress): (GoalItem & { have: number; done: boolean })[] {
  const st = withHangar(p);
  return ACT1_GOAL.map((g) => { const have = held(st, g.item); return { ...g, have, done: have >= g.count }; });
}

/** Everything on the checklist is held: the Showdown can be flown. */
export const actReady = (p: CampaignProgress) => goalProgress(p).every((g) => g.done);

/** What a mission still needs before it can be flown (its `requires` the squadron doesn't hold). */
export const missingFor = (m: CampaignMission, st: Squadron): string[] => (m.requires ?? []).filter((x) => held(st, x) < 1);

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

/** A new campaign for the officer, with the face the player chose for them (a seed of the portrait pool). */
export const newCampaign = (officer: string, portrait?: number): CampaignProgress => withHangar({ officer, flags: [], history: [], ...startingRoster(officer, portrait) });

/**
 * The progress with its hangar and armory, every grant earned so far applied once: each won mission's reward
 * goes into the armory as spares. Saves from before the hangar get the starting ships and everything their
 * history earned; saves from before limited gear keep what their ships carry, with no spares. (Saves from
 * before the goal-driven act keep the gear their operations handed out: it is already in their hangar.)
 */
export function withHangar<T extends CampaignProgress>(p: T): T & Squadron & { granted: string[] } {
  let st: Squadron = p.hangar
    ? { hangar: p.hangar, armory: p.armory ?? [], stock: p.stock ?? {}, built: p.built ?? p.hangar.length }
    : { ...startingHangar(), armory: [], stock: {} };
  const granted = new Set(p.granted ?? []);
  p.history.forEach((h, i) => {
    const key = `m:${h.mission}:${h.result}`, g = findCampaignMission(h.mission)?.outcome[h.result].grant;
    if (!g || granted.has(key)) return;
    granted.add(key);
    st = applyGrant(st, g, i + 1, false);
  });
  return { ...p, ...st, granted: [...granted] };
}

/** The progress with a squadron: saves from before the roster get the starting one, and before portraits a face for each pilot. */
export const withRoster = (p: CampaignProgress): CampaignProgress & { roster: RosterPilot[]; recruited: number } => {
  const r = p.roster ? { ...p, roster: p.roster, recruited: p.recruited ?? p.roster.length } : { ...p, ...startingRoster(p.officer) };
  return { ...r, roster: withPortraits(withStoryPilots(r.roster, p.history)) };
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

/** How far the act has come: the missions flown so far. */
export const stage = (p: CampaignProgress) => p.history.length;

/** The officer is lost (life support ran out, or a failed rescue): the campaign ends there. */
export const officerLost = (p: CampaignProgress) => !!p.roster?.some((x) => x.officer && x.status === 'lost');

/** The Showdown has been flown, or the officer is lost. */
export const campaignOver = (p: CampaignProgress) =>
  officerLost(p) || p.history.some((h) => FINALE.missions.some((m) => m.id === h.mission));

/** Command's words above the board: the act's opening, a chapter's, after a loss, or the Showdown's. */
export function commandLine(p: CampaignProgress): string {
  if (actReady(p)) return FINALE.intro;
  if (!p.history.length) return OPERATIONS[0].intro;
  if (p.history[p.history.length - 1].result === 'loss') {
    return 'That one went badly, {officer}, and the Syndicate will be bolder for it. Nothing out here comes free: what we did not win, we will have to earn some other way.';
  }
  return OPERATIONS[Math.min(stage(p), OPERATIONS.length - 1)].intro;
}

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

const GENERATED = ['hunt', 'escort', 'defend', 'strike', 'recon'] as const;

/**
 * A mission made up for the board (at stage `n`) to earn one item when no written mission can still earn it:
 * a raid, an escort, a defence, a strike or a search, chosen from the stage and the item. Rebuilt from its id
 * alone (`gen-<n>-<item>`), like a rescue.
 */
export function generatedMission(n: number, item: string): CampaignMission {
  const name = itemName(item), ship = item.startsWith('ship:');
  const what = ship ? `a ${name}` : name;
  const kind = GENERATED[(n + [...item].reduce((a, c) => a + c.charCodeAt(0), 0)) % GENERATED.length];
  const grant: Grant = ship
    ? { ships: [{ hull: item.slice(5), name: `Earned ${name.split(' ')[0]}` }], note: `${what[0].toUpperCase()}${what.slice(1)} joins your hangar.` }
    : { upgrades: [item], note: `${name} for the armory.` };
  const more = n >= 7 ? 1 : 0; // later in the act the raiders send more
  const base = {
    id: `gen-${n}-${item}`, number: n + 1, difficulty: 2 as const, seed: 7001 + n * 31 + item.length,
    hulls: n >= 3 ? ['kestrel', 'kestrel', 'kestrel'] : ['kestrel', 'kestrel'],
    stakes: `${name} for the squadron.`,
    outcome: {
      win: { flags: [], grant, text: `It went to plan: ${what} for the squadron.` },
      loss: { flags: [], text: 'It got away. There will be other chances, but none of them free.' },
    },
  };
  const extra = (hulls: string[]) => [...hulls, ...(more ? ['wasp'] : [])];
  switch (kind) {
    case 'hunt': return hunt({ ...base, title: 'Raider Cache', enemy: extra(['wasp', 'javelin']),
      summary: `A raider patrol is carrying ${what}. Destroy it and take it.`,
      intro: 'Our scouts tracked a raider patrol with a hold full of salvage. Take it from them.' });
    case 'escort': return escort({ ...base, title: 'Trade Run', cargo: 'the trader Fairwind', enemy: extra(['wasp', 'javelin']), ambush: [['wasp'], ['wasp']],
      summary: `Escort a trader through raider space. She pays in ${what}.`,
      intro: 'A trader needs an escort through the lanes, and she pays in kind. Get her through.' });
    case 'defend': return defend({ ...base, title: 'Salvage Yard', rounds: 7, enemy: extra(['wasp', 'javelin', 'wasp']),
      summary: `Hold off raiders while a salvage crew recovers ${what}.`,
      intro: 'A salvage crew found something worth having. They need seven rounds, and the raiders are coming.' });
    case 'strike': return strike({ ...base, title: 'Supply Tender', target: { hull: 'wayfarer', name: 'Supply tender' }, enemy: extra(['wasp', 'wasp']),
      summary: `Destroy a raider supply tender and take ${what} from its hold.`,
      intro: 'A raider supply tender is refuelling in the open. Sink it and its cargo is ours.' });
    default: return recon({ ...base, title: 'Lost Cache', enemy: extra(['wasp', 'wasp']),
      summary: `Find ${what} hidden among the rocks: fly through the buoys that mark the cache.`,
      intro: 'An old smugglers\' cache is marked by buoys out in the rocks. Raiders are looking for it too.' });
  }
}

/** Whether a mission's flags let it on the board. */
export const available = (m: CampaignMission, flags: string[]) =>
  (m.needs ?? []).every((f) => flags.includes(f)) && (!m.needsAny || m.needsAny.some((f) => flags.includes(f)));

/** What a mission's win brings, as items (`ship:<hull>` for ships). */
const rewardItems = (m: CampaignMission) =>
  [...(m.outcome.win.grant?.upgrades ?? []), ...(m.outcome.win.grant?.ships ?? []).map((x) => `ship:${x.hull}`)];

/** The written missions not flown yet whose flags let them on the board, and whose chapter hasn't passed. */
function openWritten(p: CampaignProgress): CampaignMission[] {
  const flown = new Set(p.history.map((h) => h.mission)), s = stage(p);
  return OPERATIONS.flatMap((o) => o.missions).filter((m) => !flown.has(m.id) && available(m, p.flags) && m.number >= s - 1);
}

/** A chapter's missions come up from the stage before it to the stage after. */
const inWindow = (m: CampaignMission, s: number) => m.number <= s + 1;

/** How many missions a board offers to fly, besides the Showdown and a rescue. */
const BOARD_SIZE = 3;

/**
 * The board: the missions the squadron can fly now. Written missions from the chapters around the current
 * stage come first: story missions earlier results set up and missions the squadron's gear has unlocked, then
 * the ones whose reward fills a gap on the checklist, then the newest. Missions whose `requires` the squadron doesn't hold are left off (see
 * `lockedMissions`). When an item on the checklist has no written mission left that could earn it, or the
 * board would offer fewer than two, a generated mission earns one. Once the checklist is done the Showdown
 * leads the board. A rescue comes first when pilots were just captured; a captured officer leaves only that.
 */
export function missionBoard(p: CampaignProgress): CampaignMission[] {
  if (campaignOver(p)) return [];
  const st = withHangar(p), s = stage(p);
  const goal = goalProgress(p), need = goal.filter((g) => !g.done).map((g) => g.item);
  const fills = (m: CampaignMission) => rewardItems(m).some((x) => need.includes(x));
  // Story missions earlier results set up, and missions the squadron unlocked by earning their gear, lead the board.
  const story = (m: CampaignMission) => !!(m.needs?.length || m.needsAny?.length || m.requires?.length);
  const written = openWritten(p), open = written.filter((m) => !missingFor(m, st).length);
  // Checklist items no written mission can earn any more (flown, or its chapter long past) get a generated
  // mission, as fresh as the stage. A written mission that is only locked for now still counts.
  const gens = need.filter((i) => !written.some((m) => rewardItems(m).includes(i))).map((x) => generatedMission(s, x));
  const rank = (m: CampaignMission) => (story(m) ? 0 : 2) + (fills(m) ? 0 : 1);
  const board = [...open.filter((m) => inWindow(m, s)), ...gens].sort((a, b) => rank(a) - rank(b) || b.number - a.number).slice(0, BOARD_SIZE);
  // A thin board gets generated missions too.
  for (const x of [...need, 'shield-booster', 'hull-plating', 'concussion-missiles']) { // useful spares, if nothing else is missing
    if (board.length >= 2) break;
    if (!board.some((m) => m.id === `gen-${s}-${x}`)) board.push(generatedMission(s, x));
  }
  const out = goal.every((g) => g.done) ? [...FINALE.missions, ...board.slice(0, 2)] : board;
  const captured = awaitingRescue(p);
  if (!captured.length) return out;
  const rescue = rescueMission(s);
  return captured.some((x) => x.officer) ? [rescue] : [rescue, ...out];
}

/**
 * Missions near the current stage the squadron can't fly yet, and what each still needs: on the board as
 * goals to work towards (at most two, the nearest chapters first).
 */
export function lockedMissions(p: CampaignProgress): { mission: CampaignMission; missing: string[] }[] {
  if (campaignOver(p) || awaitingRescue(p).some((x) => x.officer)) return [];
  const st = withHangar(p), s = stage(p);
  return openWritten(p).filter((m) => inWindow(m, s)).map((mission) => ({ mission, missing: missingFor(mission, st) }))
    .filter((x) => x.missing.length).sort((a, b) => a.mission.number - b.mission.number).slice(0, 2);
}

export const findCampaignMission = (id: string): CampaignMission | undefined => {
  const r = /^rescue-(\d+)$/.exec(id);
  if (r) return rescueMission(Number(r[1]));
  const g = /^gen-(\d+)-(.+)$/.exec(id);
  if (g) return generatedMission(Number(g[1]), g[2]);
  return [...OPERATIONS, FINALE].flatMap((o) => o.missions).find((m) => m.id === id);
};

/** The squadron's medic ship: on the home edge, in a gap between the fighters. */
export function withMedic(player: SquadEntry[], table: Table): SquadEntry[] {
  const free = (x: number) => player.every((e) => Math.abs(e.pose.x - x) >= 75 || Math.abs(e.pose.y - 60) >= 75);
  const x = [457, 140, 774, 300, 614, 60, 854].map((v) => acrossOn(v, table)).find(free) ?? 60;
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

/** The coach tip for gear flying for the first time: what each item does, on the first round. */
function gearTip(items: string[]) {
  const defs = items.map((u) => UPGRADES[u]).filter(Boolean);
  if (!defs.length) return [];
  return [{ on: { roundStart: 1 }, message: { title: 'New gear', text: defs.map((u) => `${u.name}: ${u.text ?? ''}`).join(' ') } }];
}

/**
 * A board mission as it will be flown: earlier results add (or remove) ships, and roster pilots fly the seats
 * (`crew`, roster ids, the officer first; by default the officer and the best wingmen fit to fly) in hangar
 * ships (`ships`, hangar ids in crew order; by default the best match for each seat). `notes` says what changed.
 */
export function missionAsFlown(m: CampaignMission, p: CampaignProgress, crew?: string[], ships?: string[]): { def: MissionDef; notes: string[] } {
  const { player, enemy, notes, seats } = applyExtras(m, p.flags);
  const r = withHangar(withRoster(p));
  const def = defaultCrew(r.roster, r.history.length, seats.length);
  // A mission that needs the officer gets them (the default crew) if a choice left them out while they could fly.
  const officerOut = (xs: string[]) => m.officerRequired && def.some((id) => r.roster.find((x) => x.id === id)?.officer) && !xs.some((id) => r.roster.find((x) => x.id === id)?.officer);
  const ids = crew && !officerOut(crew) ? crew : def;
  const pilots = ids.map((id) => r.roster.find((x) => x.id === id)).filter((x): x is RosterPilot => !!x);
  // Ships: the ones chosen if they are all different hangar ships, else the defaults.
  const officerFlies = pilots.some((x) => x.officer);
  const chosen = ships && ships.length === pilots.length && new Set(ships).size === ships.length && ships.every((id) => r.hangar.some((h) => h.id === id))
    ? ships : defaultShips(r.hangar, seatHulls(player, seats, officerFlies));
  const shipFor = new Map<string, HangarShip>();
  pilots.forEach((x, i) => { const h = r.hangar.find((s) => s.id === chosen[i]); if (h) shipFor.set(x.id, h); });
  const prisoners = m.id.startsWith('rescue-') ? awaitingRescue(r) : [];
  if (prisoners.length) notes.unshift(`Held aboard the barge: ${prisoners.map((x) => x.name).join(', ')}.`);
  // The Syndicate answers how far the campaign has come, who is flying and what they carry.
  const gear = [...shipFor.values()].reduce((a, h) => a + loadoutCost(h), 0);
  const level = threatLevel(r.history.length, pilots, gear);
  const threat = applyThreat(enemy, level, m.table);
  // Gear flying for the first time gets its coach tip.
  const seen = new Set(r.introduced ?? []);
  const fresh = [...new Set([...shipFor.values()].flatMap((h) => h.upgrades))].filter((u) => !seen.has(u));
  return {
    def: {
      ...m, player: withMedic(crewShips(player, seats, pilots, shipFor), m.table ?? SMALL_TABLE), enemy: threat.enemy,
      ...(m.ambushes ? { ambushes: m.ambushes.map((a) => ({ ...a, enemy: hardenAmbush(a.enemy, level) })) } : {}),
      triggers: [...gearTip(fresh), ...(m.triggers ?? [])],
    },
    notes: [...notes, ...threat.notes],
  };
}

/**
 * Record a flown mission: its flags are set, its reward (on a win) goes into the armory, the pilots who flew
 * it bank their experience (`report`, from `missionReport`), and the gear they carried counts as introduced.
 */
export function recordMission(p: CampaignProgress, missionId: string, result: 'win' | 'loss', report: PilotReport[] = []): CampaignProgress {
  const m = missionBoard(p).find((x) => x.id === missionId);
  if (!m) return p;
  const r = withHangar(withRoster(p)), at = r.history.length;
  // Ships shot down are lost with the gear fitted to them.
  const downed = new Set(report.filter((x) => x.shipId && (x.outcome === 'rescued' || x.outcome === 'lost' || x.outcome === 'captured')).map((x) => x.shipId!));
  const flew = new Set(report.map((x) => x.shipId).filter(Boolean));
  const introduced = [...new Set([...(r.introduced ?? []), ...r.hangar.filter((h) => flew.has(h.id)).flatMap((h) => h.upgrades)])];
  // Pilots captured last mission: a won rescue brings them home (injured); anything else, and they are lost.
  const freed = missionId.startsWith('rescue-') && result === 'win';
  const roster = applyReport(r.roster, report, at).map((x) => (x.status === 'captured' && x.capturedAt === at - 1
    ? (freed ? { ...x, status: 'active' as const, capturedAt: undefined, ...(x.officer ? {} : { injuredUntil: at + 2 }) } : { ...x, status: 'lost' as const })
    : x));
  const history = [...p.history, { op: `act-${ACT.number}`, mission: m.id, result }];
  return withHangar({ // the result's reward
    ...r,
    roster: withStoryPilots(roster, history), // named pilots this result brings in
    hangar: r.hangar.filter((x) => !downed.has(x.id)),
    flags: [...new Set([...p.flags, ...m.outcome[result].flags])],
    history, introduced,
  });
}
