// The war's rules (docs/WAR.md): five systems, up to three fleets, and three leaders with one order each a turn. Pure: every
// function takes a War and returns a new one, and the RNG is one integer in it. The battles themselves are the
// fleet, squadron and ground games; this module says what each is fought with, and what its result changes.
import { FLEET_SHIPS, SQUADRONS, type FleetSetup, type FleetState, COMMANDERS, FLEET_UPGRADES, refitProblem, shipHull, type FleetUpgradeSlot } from '@xw/fleet';
import {
  applyGrant, applyReport, canFly, crewShips, defaultCrew, defaultShips, defend, fitProblem, gearCost, missionReport, newShip, nextFloat, recon, rescue, startingRoster, strike,
  withMedic, withReplacements, withReplacementShips, UPGRADES,
  type CampaignMission, type GameState, type HangarShip, type PilotReport, type RosterPilot, type SlotType, type Squadron,
} from '@xw/engine';
import { canStrikeHere, CLASSES, GROUND_GEAR, MAPS, SQUAD_SIZE, type ClassId, type GearId, type GearSlot, type Goal, type GroundReport, type PerkId, type Recruit } from '@xw/ground';
import { alive, applyGroundReport, BEDS, canFight, gearOf, MAX_SOLDIERS, perksOf, train, recruitSoldier, startingSoldiers, suggestSquad, type Soldier } from './soldiers';

export type SystemId = 'haven' | 'relay' | 'depot' | 'gate' | 'blackreef';
export type Side = 'you' | 'enemy';
/** The three who give the orders, from the bridge: each has one a turn. */
export type Leader = 'admiral' | 'ace' | 'general';
export const LEADERS: Record<Leader, { name: string; orders: string }> = {
  admiral: { name: 'Admiral', orders: 'attacks with the fleets' },
  ace: { name: 'Ace', orders: 'flies the squadron\'s missions' },
  general: { name: 'General', orders: 'sends the soldiers in' },
};
/** 0 unaware, 1 normal, 2 warned, 3 fortified. */
export type Alert = 0 | 1 | 2 | 3;
export const ALERT_NAME = ['Unaware', 'Normal', 'Warned', 'Fortified'] as const;
export const ALERT_TEXT = [
  'Part of the defense is missing, and they place their ships first.',
  'The standard defense.',
  'An extra Cutter, and you must place your ships first.',
  'An extra Cutter and a bomber squadron, and you must place your ships first.',
] as const;

export interface SystemDef { id: SystemId; name: string; role: string; gives: string; /** Supplies a turn while you hold it. */ pays?: number; x: number; y: number; links: SystemId[] }
export const SYSTEMS: Record<SystemId, SystemDef> = {
  haven: { id: 'haven', name: 'Haven', role: 'Home shipyard', gives: 'The shipyard. Cheap repairs, new squadrons and recruits. If it falls, the war is lost.', x: 90, y: 200, links: ['relay', 'depot'] },
  relay: { id: 'relay', name: 'Orrin Relay', role: 'Listening post', gives: 'Shows where the raiders go next.', x: 270, y: 90, links: ['haven', 'gate'] },
  depot: { id: 'depot', name: 'Kessa Depot', role: 'Supply depot', gives: 'Their supply depot.', pays: 2, x: 270, y: 310, links: ['haven', 'gate'] },
  gate: { id: 'gate', name: 'Marrow Gate', role: 'Jump gate', gives: 'The only way to Blackreef.', pays: 1, x: 460, y: 200, links: ['relay', 'depot', 'blackreef'] },
  blackreef: { id: 'blackreef', name: 'Blackreef', role: 'Syndicate forward base', gives: 'Take it before the Tyrant arrives and you win the war.', x: 630, y: 200, links: ['gate'] },
};
export const SYSTEM_IDS = Object.keys(SYSTEMS) as SystemId[];

export interface WarSystem {
  owner: Side; alert: Alert;
  /** The standing defense. Ships destroyed there stay destroyed. */
  ships: string[]; squadrons: string[];
  /** Enemy companies on the ground. */
  garrison: number;
  /** Prepared already: each only once per system. */
  struck: boolean; raided: boolean; spied: boolean; sabotaged: boolean;
  /** Won by preparing: raiders next door can't come to help; the air defenses have no power. */
  cut: boolean; dark: boolean;
  /** The turn your fleets last took its orbit. It is held as long as one of them stays there. */
  orbitOn: number;
  /** Its skies, held only while you hold its orbit: 0 not yours, 1 won, 2 won without a loss. And the turn they were won. */
  skies: 0 | 1 | 2; skiesOn: number;
  /** Spies' reports are good through this turn: everything there is known, and they place their ships first. */
  intelUntil: number;
  /** The biggest ship there was crippled: it starts the battle at half hull. */
  crippled: boolean;
  /** The turn something last happened there (alert settles back to `rest` after two quiet turns). */
  touched: number; rest: Alert;
}
/** A capital ship: its hull damage, what is fitted (one upgrade a slot), and the fleet's commander if aboard.
 * `no`: its number among your ships of its kind, kept for life. */
export interface WarShip { typeId: string; damage: number; no?: number; upgrades?: string[]; commander?: string }
/** A fleet: capital ships and squadrons that move together. `moved`: it has moved or fought this turn. */
export interface Fleet { id: number; at: SystemId; ships: WarShip[]; squadrons: string[]; moved: boolean }
/** One of your capital ships (or squadrons), by its fleet and its place there. */
export interface ShipRef { fleet: number; i: number }
export interface Raiders { id: number; at: SystemId; next: SystemId | null; wait: number; ships: string[]; squadrons: string[] }
export interface War {
  v: 5; level: Level; rng: number; turn: number;
  fleets: Fleet[];
  /** The fleet the command ship is with: the pilots, their fighters and the troops travel with it. */
  main: number;
  /** Which leaders have given their order this turn. */
  used: Record<Leader, boolean>;
  soldiers: Soldier[];
  /** How many soldiers have ever joined. */
  enlisted: number;
  troops: number; supplies: number;
  /** Ships being built at Haven. */
  yard: { typeId: string; ready: number }[];
  /** Ship upgrades taken off and kept at Haven, and the commanders who have joined (one leads at a time). */
  stores: Record<string, number>; commanders: string[];
  /** The squadron's pilots. The turn number stands in for the campaign's mission index. */
  pilots: RosterPilot[]; recruited: number;
  /** Their fighters and gear: the campaign's hangar, bought with supplies. */
  squadron: Squadron;
  /** Captured pilots are held here until the end of this turn: break them out, or take the system. */
  prison: { at: SystemId; until: number } | null;
  /** The first turn another supply convoy can be raided. */
  convoyOn: number;
  /** The first turn the fighters can fly again. */
  readyOn: number;
  systems: Record<SystemId, WarSystem>;
  /** The enemy's raiding groups, and the turns new ones form. */
  raiders: Raiders[]; due: number[];
  /** Raiders have reached one of your systems: it must be answered before the turn ends. By which group, and those still to move. */
  attack: SystemId | null; attacker: number | null; queue: number[];
  /** A breakthrough's fleet battle is won, and its second battle waits: nothing else can be done first. `clean`: no ship was lost. */
  chain?: { at: SystemId; clean: boolean } | null;
  log: { turn: number; text: string; good?: boolean }[];
  result: 'won' | 'lost' | null; why?: string;
}

/** The Tyrant arrives at the end of this turn. */
export const LAST_TURN = 14;
/** In one fleet, and on your side of one battle. */
export const MAX_SHIPS = 5, MAX_SQUADRONS = 4;
export const MAX_FLEETS = 3;
/** How hard a war is. The rules and the turn limit are the same; what differs is what you have and how fast the enemy builds up. */
export type Level = 'easy' | 'normal' | 'difficult';
export interface LevelDef {
  name: string; text: string;
  /** Supplies at the start, and Haven's own each turn. */
  supplies: number; income: number;
  /** Companies at the start. */
  troops: number;
  /** The turn a second raiding group forms. */
  secondRaid: number;
  /** The Syndicate's ships carry one upgrade each from the first of these turns, two from the second. */
  refits: [number, number];
}
/** Tuned on simulated wars, to be won about 75%, 55% and 40% of the time (docs/WAR.md). */
export const LEVELS: Record<Level, LevelDef> = {
  easy: { name: 'Easy', text: 'Plenty of supplies, and the Syndicate is slow to build up. Room for mistakes.', supplies: 14, income: 5, troops: 5, secondRaid: 11, refits: [9, 13] },
  normal: { name: 'Normal', text: 'A fair fight. Good plans win it.', supplies: 8, income: 4, troops: 5, secondRaid: 8, refits: [6, 10] },
  difficult: { name: 'Difficult', text: 'Supplies are short, and the Syndicate builds up fast. Expect to lose some wars.', supplies: 8, income: 3, troops: 5, secondRaid: 7, refits: [5, 9] },
};
const levelOf = (w: War) => LEVELS[w.level];
/** What Haven can build: supplies, and turns on the slip. */
export const BUILD: Record<string, { cost: number; turns: number }> = { lancer: { cost: 5, turns: 2 }, warden: { cost: 8, turns: 3 }, bastion: { cost: 13, turns: 4 } };
export const SLIPS = 2;
export const COST = { squadron: 2, troops: 2, soldier: 3, repairHome: 1, repairAway: 2 };
/** What the Fighters screen sells: fighters (supplies each), and gear at half its points. */
export const FIGHTERS: Record<string, number> = { kestrel: 2, javelin: 2, anvil: 3 };
export const MAX_FIGHTERS = 10;
export const GEAR: string[] = ['hull-plating', 'shield-booster', 'stealth-coating', 'concussion-missiles', 'rocket-pods', 'proton-torpedoes', 'ion-torpedoes',
  'autocannon', 'heavy-laser-cannon', 'ion-cannon', 'patch-droid', 'repair-droid', 'nav-droid', 'targeting-computer', 'fire-control-system', 'proton-bomb', 'proximity-mine', 'second-gunner']
  .filter((id) => UPGRADES[id]);
const clampAlert = (n: number) => Math.max(0, Math.min(3, n)) as Alert;
const hullOf = (t: string) => FLEET_SHIPS[t].hull;
/** A ship's full hull, with what is fitted to it. */
export const fullHull = (x: WarShip) => shipHull({ typeId: x.typeId, upgrades: (x.upgrades ?? []).map((id) => ({ id })) });

/** The fighters a war starts with: a hull for every seat of every mission, and a few spare parts. */
export function startingSquadron(): Squadron {
  const hulls = ['kestrel', 'kestrel', 'kestrel', 'javelin', 'javelin', 'anvil', 'anvil'];
  const count: Record<string, number> = {};
  const hangar = hulls.map((h, i) => { const x = newShip(h, i + 1); count[h] = (count[h] ?? 0) + 1; return { ...x, name: x.name.replace(/\d+$/, String(count[h])) }; });
  return applyGrant({ hangar, armory: [], stock: {}, built: hulls.length }, { upgrades: ['hull-plating', 'shield-booster', 'concussion-missiles'], note: '' }, 1);
}
/** Number any ship that has none yet, with the lowest its kind has free. */
function numbered(w: War): War {
  const all = w.fleets.flatMap((f) => f.ships);
  for (const x of all) if (!x.no) { let n = 1; while (all.some((y) => y.typeId === x.typeId && y.no === n)) n++; x.no = n; }
  return w;
}

/** A saved war. Null if it can't be used. */
export function restoreWar(x: unknown): War | null {
  const w = x as { v: number } | null;
  // Wars from before the three leaders were fought by rules too different to carry over.
  return w?.v === 5 ? (w as War) : null;
}

export function newWar(seed: number, level: Level = 'normal'): War {
  const lv = LEVELS[level];
  const sys = (owner: Side, x: Partial<WarSystem> = {}): WarSystem => ({ owner, alert: 1, rest: 1, ships: [], squadrons: [], garrison: 0, struck: false, raided: false, spied: false, sabotaged: false, cut: false, dark: false, orbitOn: 0, skies: 0, skiesOn: 0, intelUntil: 0, crippled: false, touched: 0, ...x });
  // Six pilots for four seats, so there is a choice of who flies (and who rests).
  const first = startingRoster('Vale'), crew = withReplacements(first.roster, first.recruited, 1, 6);
  const w: War = {
    v: 5, level, rng: seed || 1, turn: 1, main: 1, used: { admiral: false, ace: false, general: false }, soldiers: startingSoldiers(), enlisted: 6,
    fleets: [{ id: 1, moved: false, at: 'haven', ships: [{ typeId: 'warden', damage: 0 }, { typeId: 'lancer', damage: 0 }, { typeId: 'lancer', damage: 0 }], squadrons: ['kestrelSq', 'javelinSq', 'anvilSq'] }],
    troops: lv.troops, supplies: lv.supplies, readyOn: 1, convoyOn: 1, yard: [], stores: {}, commanders: [], pilots: crew.roster, recruited: crew.recruited, squadron: startingSquadron(), prison: null,
    systems: {
      haven: sys('you'), relay: sys('you'),
      depot: sys('enemy', { ships: ['cutter'], squadrons: ['waspSq', 'waspSq'], garrison: 2 }),
      gate: sys('enemy', { ships: ['marauder', 'cutter'], squadrons: ['waspSq', 'corsairSq'], garrison: 4 }),
      blackreef: sys('enemy', { ships: ['marauder', 'cutter', 'cutter'], squadrons: ['waspSq', 'hammerSq'], garrison: 4, alert: 2, rest: 2 }),
    },
    raiders: [{ id: 1, at: 'gate', next: null, wait: 2, ships: ['cutter'], squadrons: ['waspSq'] }], due: [lv.secondRaid],
    attack: null, attacker: null, queue: [], log: [], result: null,
  };
  w.raiders[0].next = raiderTarget(w, w.raiders[0]);
  return numbered(w);
}

/** "A, B and C". */
export const listed = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}` : xs[0] ?? '');
const edit = (w: War, f: (n: War) => void): War => { const n = structuredClone(w); f(n); for (const id of SYSTEM_IDS) if (n.systems[id].skies && !holdsOrbit(n, id)) n.systems[id].skies = 0; return n; };
const note = (w: War, text: string, good?: boolean) => { w.log.push({ turn: w.turn, text, ...(good === undefined ? {} : { good }) }); };
const raise = (w: War, id: SystemId, by: number) => { const s = w.systems[id]; s.alert = clampAlert(s.alert + by); s.touched = w.turn; };
export const canPlay = (w: War) => !w.result && !w.attack && !w.chain;
/** What everything else has to wait for, as in "closed until ...", or null. */
export const waitsFor = (w: War): string | null => (w.attack ? 'the raiders are answered' : w.chain ? 'the battle for the skies is over' : null);
/** The leader's order is still to be had this turn. */
export const canOrder = (w: War, who: Leader) => canPlay(w) && !w.used[who];
/** One of your fleets is above this enemy world. */
export const holdsOrbit = (w: War, id: SystemId) => w.systems[id].owner === 'enemy' && w.fleets.some((f) => f.at === id);
export const fleetName = (id: number) => ['1st', '2nd', '3rd'][id - 1] + ' Fleet';
export const fleetOf = (w: War, id: number) => w.fleets.find((f) => f.id === id);
export const mainFleet = (w: War): Fleet => fleetOf(w, w.main) ?? w.fleets[0];
/** Your fleets at a system, the main one first. */
export const fleetsAt = (w: War, id: SystemId) => w.fleets.filter((f) => f.at === id).sort((a, b) => Number(b.id === w.main) - Number(a.id === w.main));
const nextTo = (f: Fleet, id: SystemId) => SYSTEMS[f.at].links.includes(id);
/** The fleets that can still move to a system, or join an attack on it, this turn: the main one first. Nobody goes past a world the enemy still holds. */
export const inReach = (w: War, id: SystemId) => (canPlay(w) ? w.fleets.filter((f) => !f.moved && nextTo(f, id) && (w.systems[id].owner === 'you' || w.systems[f.at].owner === 'you')).sort((a, b) => Number(b.id === w.main) - Number(a.id === w.main)) : []);
export const fightersReady = (w: War) => w.turn >= w.readyOn;

/** Raiders head for Haven, through whichever of your systems no fleet (and no other group) is at. */
function raiderTarget(w: War, r: Raiders): SystemId | null {
  const score = (id: SystemId) => jumps(id, 'haven') * 10 + (fleetsAt(w, id).length ? 3 : 0) + (w.raiders.some((x) => x.id !== r.id && x.next === id) ? 2 : 0) + (w.systems[id].owner === 'enemy' ? 1 : 0);
  return [...SYSTEMS[r.at].links].sort((a, b) => score(a) - score(b))[0] ?? null;
}

// ---- what you know ----
/** 0 nothing; 1 seen from next door: its capital ships, how many squadrons, its alert; 2 spied on: everything. */
export type Intel = 0 | 1 | 2;
export function intelOf(w: War, id: SystemId): Intel {
  const s = w.systems[id];
  if (s.owner === 'you' || w.turn <= s.intelUntil) return 2;
  return fleetsAt(w, id).length || SYSTEMS[id].links.some((x) => w.systems[x].owner === 'you' || fleetsAt(w, x).length) ? 1 : 0;
}
/** The raiders show wherever you can see, and the Relay tracks them everywhere. */
export const raidersSeen = (w: War) => w.raiders.filter((r) => r.id === w.attacker || w.systems.relay.owner === 'you' || intelOf(w, r.at) > 0);

// ---- the plan of attack ----
export type Approach = 'direct' | 'feint' | 'bombard';
export const APPROACHES: Record<Approach, { name: string; text: string }> = {
  direct: { name: 'Straight in', text: 'No tricks, no risks.' },
  feint: { name: 'Feint', text: 'A ship you leave behind draws the raiders off, and takes 1 damage doing it.' },
  bombard: { name: 'Bombard', text: 'Win and one company on the ground is gone, but you place your ships first.' },
};
/** Which ships and squadrons go, from any fleets in reach, and how you come in. */
export interface Plan { ships: ShipRef[]; squadrons: ShipRef[]; approach: Approach; /** Pilot ids leading each of `squadrons`; without it, the suggestion. */ leaders?: (string | null)[]; /** A breakthrough: the squadron goes for the skies as soon as the fleet has won. */ chain?: boolean }
export const sameRef = (a: ShipRef) => (b: ShipRef | null) => b?.fleet === a.fleet && b.i === a.i;
const refs = (fs: Fleet[], key: 'ships' | 'squadrons') => fs.flatMap((f) => (f[key] as unknown[]).map((_, i): ShipRef => ({ fleet: f.id, i })));
/** Everyone in reach, up to what one battle holds. */
export const fullPlan = (w: War, id: SystemId): Plan => { const fs = inReach(w, id); return { ships: refs(fs, 'ships').slice(0, MAX_SHIPS), squadrons: refs(fs, 'squadrons').slice(0, MAX_SQUADRONS), approach: 'direct' }; };
/** Why a plan can't go ahead, or null. */
export const planProblem = (w: War, id: SystemId, p: Plan): string | null => !p.ships.length ? 'Send at least one ship.'
  : p.ships.length > MAX_SHIPS ? `One battle holds ${MAX_SHIPS} of your ships.` : p.squadrons.length > MAX_SQUADRONS ? `One battle holds ${MAX_SQUADRONS} of your squadrons.`
  : p.approach === 'feint' && !decoyOf(w, id, p) ? 'A feint needs a ship left behind as the decoy.' : null;
/** The pilots who can lead squadrons in a battle these fleets fight: they live aboard the command ship, so only where it goes. */
export const canLeadSquadrons = (w: War, fleets: number[]) => (fleets.includes(w.main) && fightersReady(w) ? w.pilots.filter((p) => canFly(p, w.turn)).sort((a, b) => b.initiative - a.initiative || b.xp + b.kills - (a.xp + a.kills)) : []);
/** Who leads each squadron of a plan: those chosen who still can, or the best pilots. */
export function leadersOf(w: War, p: Pick<Plan, 'ships' | 'squadrons' | 'leaders'>): (RosterPilot | null)[] {
  const able = canLeadSquadrons(w, p.ships.map((x) => x.fleet));
  return p.squadrons.map((_, i) => (p.leaders ? able.find((x) => x.id === p.leaders![i]) : able[i]) ?? null);
}
const decoyOf = (w: War, id: SystemId, p: Plan) => refs(inReach(w, id), 'ships').find((x) => !p.ships.some(sameRef(x)));

// ---- the fleet battle ----
/** Where an enemy ship or squadron in a battle comes from: only the standing defense and the raiders remember losses. */
type From = 'garrison' | 'raiders' | 'alert';
interface Unit { typeId: string; from: From; upgrades?: string[]; commander?: string }
/** `raiders`: the group that comes to help, if any. */
export interface Defense { ships: Unit[]; squadrons: Unit[]; raiders: number | null }

/** What the Syndicate fits to its ships as the war goes on, in order. */
const ENEMY_FIT: Record<string, string[]> = { cutter: ['siege-missiles', 'master-gunner'], marauder: ['ion-batteries', 'master-gunner'] };
/** An enemy ship as it fights now. Ships called out by an alert come as they are. */
const enemyShip = (w: War, from: From) => (typeId: string): Unit => {
  const upgrades = from === 'alert' ? [] : (ENEMY_FIT[typeId] ?? []).slice(0, levelOf(w).refits.filter((t) => w.turn >= t).length);
  return { typeId, from, ...(upgrades.length ? { upgrades } : {}) };
};
/** Blackreef's fleet is led from its biggest ship once the refits begin. */
const ENEMY_LEADER = 'krell';

/** Everything the enemy would fight with if you attacked this system now. */
export function defenseOf(w: War, id: SystemId, approach: Approach = 'direct'): Defense {
  const s = w.systems[id];
  const from = (f: From) => (typeId: string): Unit => ({ typeId, from: f });
  let ships = s.ships.map(enemyShip(w, 'garrison')), squadrons = s.squadrons.map(from('garrison'));
  if (s.alert === 0) { if (ships.length > 1) ships = ships.slice(0, -1); else squadrons = squadrons.slice(0, -1); }
  // A defense that was beaten in orbit has nothing left to call out.
  if (s.alert >= 2 && ships.length) ships.push({ typeId: 'cutter', from: 'alert' });
  if (s.alert >= 3 && ships.length) squadrons.push({ typeId: 'hammerSq', from: 'alert' });
  // One group can answer the call: the one already there, or one next door.
  const r = approach === 'feint' ? undefined : w.raiders.find((x) => x.at === id) ?? (s.cut ? undefined : w.raiders.find((x) => SYSTEMS[id].links.includes(x.at)));
  if (r) { ships.push(...r.ships.map(enemyShip(w, 'raiders'))); squadrons.push(...r.squadrons.map(from('raiders'))); }
  if (id === 'blackreef' && w.turn >= levelOf(w).refits[0]) {
    const flag = ships.filter((x) => x.from === 'garrison').sort((a, b) => hullOf(b.typeId) - hullOf(a.typeId))[0];
    if (flag) flag.commander = ENEMY_LEADER;
  }
  return { ships, squadrons, raiders: r?.id ?? null };
}

/** `mine`: which of your ships and squadrons these are, in the setup's order; null for Haven's home guard. */
export interface FleetFight { kind: 'attack' | 'defend' | 'guard'; at: SystemId; title: string; setup: Omit<FleetSetup, 'seed' | 'players'>; enemy: Defense; plan: Plan; mine: { ships: (ShipRef | null)[]; squadrons: (ShipRef | null)[]; /** Pilot ids, in the order of the squadrons. */ leaders: (string | null)[] } }
/** Haven's home guard turns out when fewer than this many of your ships are there. */
const GUARD_UNDER = 3;
const GUARD = { ships: ['warden', 'lancer'], squadrons: ['kestrelSq', 'javelinSq'] };

/** The battle for a system: your attack, or the defense by the fleets there (and Haven's home guard). */
export function fleetFight(w: War, id: SystemId, chosen?: Plan): FleetFight {
  const defending = w.attack === id, r = w.raiders.find((x) => x.id === w.attacker);
  const enemy: Defense = defending
    ? { ships: r!.ships.map(enemyShip(w, 'raiders')), squadrons: r!.squadrons.map((typeId) => ({ typeId, from: 'raiders' as const })), raiders: r!.id }
    : defenseOf(w, id, chosen?.approach);
  const here = fleetsAt(w, id);
  const plan: Plan = defending ? { ships: refs(here, 'ships').slice(0, MAX_SHIPS), squadrons: refs(here, 'squadrons').slice(0, MAX_SQUADRONS), approach: 'direct' } : chosen ?? fullPlan(w, id);
  const led1 = leadersOf(w, plan);
  const who: FleetFight['mine'] = { ships: [...plan.ships], squadrons: [...plan.squadrons], leaders: led1.map((p) => p?.id ?? null) };
  const mine = { ships: plan.ships.map((x) => shipAt(w, x)!), squadrons: plan.squadrons.map((x) => fleetOf(w, x.fleet)!.squadrons[x.i]) };
  if (defending && id === 'haven' && mine.ships.length < GUARD_UNDER) {
    for (const typeId of GUARD.ships) { mine.ships.push({ typeId, damage: 0 }); who.ships.push(null); }
    for (const q of GUARD.squadrons) if (mine.squadrons.length < MAX_SQUADRONS) { mine.squadrons.push(q); who.squadrons.push(null); }
  }
  const flagship = mine.ships.findIndex((x) => x.commander);
  const led = enemy.ships.findIndex((x) => x.commander);
  const s = w.systems[id], alert = s.alert;
  // Sabotage cripples the biggest ship of the standing defense.
  const hulls = enemy.ships.map((x) => (x.from === 'garrison' ? hullOf(x.typeId) : 0)), big = hulls.indexOf(Math.max(...hulls));
  const crippled = !defending && s.crippled && hulls[big] > 0;
  const first = plan.approach === 'bombard' ? 'p1' : w.turn <= s.intelUntil || alert === 0 ? 'p2' : alert >= 2 ? 'p1' : undefined;
  return {
    kind: !defending ? 'attack' : plan.ships.length ? 'defend' : 'guard', at: id, enemy, plan, mine: who,
    title: defending ? `Defense of ${SYSTEMS[id].name}` : `Attack on ${SYSTEMS[id].name}`,
    setup: {
      fleets: { p1: mine.ships.map((x) => x.typeId), p2: enemy.ships.map((x) => x.typeId) },
      squadrons: { p1: [...mine.squadrons], p2: enemy.squadrons.map((x) => x.typeId) },
      leaders: { p1: led1.map((p) => p && { name: p.name, initiative: p.initiative }), p2: [] },
      damage: { p1: mine.ships.map((x) => x.damage), p2: hulls.map((h, i) => (crippled && i === big ? Math.floor(h / 2) : 0)) },
      upgrades: { p1: mine.ships.map((x) => [...(x.upgrades ?? [])]), p2: enemy.ships.map((x) => [...(x.upgrades ?? [])]) },
      commanders: { p1: flagship < 0 ? null : { id: mine.ships[flagship].commander!, ship: flagship }, p2: led < 0 ? null : { id: enemy.ships[led].commander!, ship: led } },
      obstacles: true, deploy: true,
      ...(defending || !first ? {} : { deployFirst: first }),
    },
  };
}

export interface FleetReport {
  /** A draw goes to the defender. */
  won: boolean; drew: boolean; withdrew: boolean;
  mine: { lost: boolean; damage: number }[]; mySquadrons: boolean[];
  /** Which of the enemy's were destroyed, in the order of the fight's lists. */
  theirs: boolean[]; theirSquadrons: boolean[];
  /** Ships and squadrons each of your squadrons destroyed. */
  kills?: number[];
}
/** Units destroyed by this one's attacks: the `destroyed` that follows its damage. */
function killsOf(s: FleetState, id: string) {
  let by = '', n = 0;
  for (const e of s.log) {
    if (e.type === 'damage') by = e.attacker;
    else if (e.type === 'destroyed') { if (by === id) n++; }
    else if (e.type === 'activate' || e.type === 'squadronActivate' || e.type === 'moved' || e.type === 'round' || e.type === 'fire') by = '';
  }
  return n;
}
/** What a finished (or abandoned) battle means for the war. Withdrawing costs every ship a point of hull. */
export function fleetReport(s: FleetState, withdrew = false): FleetReport {
  const of = (p: string) => s.ships.filter((x) => x.owner === p), sq = (p: string) => s.squadrons.filter((x) => x.owner === p).map((x) => x.destroyed);
  return {
    won: !withdrew && s.result?.winner === 'p1', drew: !withdrew && !!s.result && !s.result.winner, withdrew,
    mine: of('p1').map((x) => ({ lost: x.destroyed && !x.retreated, damage: Math.min(x.damage + (withdrew ? 1 : 0), shipHull(x) - 1) })),
    mySquadrons: sq('p1'), theirs: of('p2').map((x) => x.destroyed && !x.retreated), theirSquadrons: sq('p2'), kills: s.squadrons.filter((x) => x.owner === 'p1').map((q) => killsOf(s, q.id)),
  };
}

/** Supplies stripped from each enemy capital ship destroyed, win or lose. */
export const SALVAGE: Record<string, number> = { cutter: 1, marauder: 2, tyrant: 5 };

function takeLosses(w: War, f: FleetFight, r: FleetReport) {
  const scrap = f.enemy.ships.reduce((n, u, i) => n + (r.theirs[i] ? SALVAGE[u.typeId] ?? 0 : 0), 0);
  if (scrap) { w.supplies += scrap; note(w, `Salvage from their wrecks: +${scrap} ${scrap === 1 ? 'supply' : 'supplies'}.`, true); }
  const led = leader(w);
  const decoy = f.kind === 'attack' && f.plan.approach === 'feint' ? decoyOf(w, f.at, f.plan) : undefined;
  for (const x of w.fleets) {
    const at = (list: (ShipRef | null)[], i: number) => list.findIndex(sameRef({ fleet: x.id, i }));
    x.ships = x.ships.map((ship, i) => {
      const k = at(f.mine.ships, i);
      return { ...ship, damage: k >= 0 ? r.mine[k].damage : decoy && sameRef(decoy)({ fleet: x.id, i }) ? Math.min(ship.damage + 1, fullHull(ship) - 1) : ship.damage };
    }).filter((_, i) => !r.mine[at(f.mine.ships, i)]?.lost);
    x.squadrons = x.squadrons.filter((_, i) => !r.mySquadrons[at(f.mine.squadrons, i)]);
  }
  const group = w.raiders.find((x) => x.id === f.enemy.raiders);
  const drop = (units: Unit[], dead: boolean[], key: 'ships' | 'squadrons') => units.forEach((u, i) => {
    const list = u.from === 'garrison' ? w.systems[f.at][key] : u.from === 'raiders' ? group?.[key] : undefined;
    const at = dead[i] && list ? list.indexOf(u.typeId) : -1;
    if (at >= 0) list!.splice(at, 1);
  });
  drop(f.enemy.ships, r.theirs, 'ships');
  drop(f.enemy.squadrons, r.theirSquadrons, 'squadrons');
  if (group && !group.ships.length) { disband(w, group); note(w, 'The raiders\' last ship is gone. They need three turns to regroup.', true); }
  if (led && !leader(w)) note(w, `${COMMANDERS[led].name}'s flagship was lost. They reached Haven in a pod, and need a new ship.`, false);
  // A fleet without ships is gone. What is left of it, and the command ship, goes to another fleet, or starts again at Haven.
  const gone = w.fleets.filter((x) => !x.ships.length);
  if (!gone.length) return;
  w.fleets = w.fleets.filter((x) => x.ships.length);
  if (!w.fleets.length) {
    w.fleets = [{ id: 1, moved: true, at: 'haven', ships: [{ typeId: 'lancer', damage: 0 }, { typeId: 'lancer', damage: 0 }], squadrons: ['kestrelSq'] }]; w.main = 1;
    numbered(w);
    note(w, 'Your last fleet is lost. Haven sends out its reserve: two Lancers and a Kestrel squadron.', false);
    return;
  }
  note(w, `${listed(gone.map((x) => fleetName(x.id)))} is lost.`, false);
  if (gone.some((x) => x.id === w.main)) {
    const to = [...w.fleets].sort((a, b) => jumps(a.at, f.at) - jumps(b.at, f.at))[0];
    w.main = to.id;
    note(w, `The command ship got away, and is with ${fleetName(to.id)} at ${SYSTEMS[to.at].name}.`);
  }
  for (const q of gone.flatMap((x) => x.squadrons)) { const m = mainFleet(w); if (m.squadrons.length < MAX_SQUADRONS) m.squadrons.push(q); }
}
/** A raiding group is finished; another forms in three turns. */
const disband = (w: War, r: Raiders) => { w.raiders = w.raiders.filter((x) => x.id !== r.id); w.due.push(w.turn + 3); };

/** The world is yours, and one company stays to hold it. */
function capture(w: War, id: SystemId) {
  const s = w.systems[id], name = SYSTEMS[id].name;
  w.troops--;
  Object.assign(s, { owner: 'you', ships: [], squadrons: [], garrison: 0, alert: 1, rest: 1, cut: false, dark: false, orbitOn: 0, skies: 0, skiesOn: 0, crippled: false } satisfies Partial<WarSystem>);
  note(w, `${name} is yours. One company stays to hold it.`, true);
  if (w.prison?.at === id) freePilots(w);
  if (id === 'blackreef') { w.result = 'won'; w.why = `Blackreef fell on turn ${w.turn}, before the Tyrant could reach it.`; }
}
export const MAX_GARRISON = 6;
const reinforce = (w: War, id: SystemId) => { const s = w.systems[id]; s.garrison = Math.min(MAX_GARRISON, s.garrison + 1); };

/** The result of a fleet battle. Win an attack and the fleets that fought it hold the orbit. */
export function afterFleet(w: War, f: FleetFight, r: FleetReport): War {
  return edit(w, (n) => {
    const name = SYSTEMS[f.at].name, s = n.systems[f.at];
    if (f.kind === 'attack') {
      s.touched = n.turn;
      note(n, r.won ? `You won the space above ${name}.` : r.withdrew ? `Your ships withdrew from ${name}.` : `The attack on ${name} was beaten off.`, r.won);
      const going = [...new Set(f.plan.ships.map((x) => x.fleet))];
      takeLosses(n, f, r);
      leadersHome(n, f, r);
      if (r.won) {
        s.ships = []; s.squadrons = [];
        for (const g of n.raiders.filter((x) => x.at === f.at)) driveBack(n, g, f.at === 'blackreef' ? 'gate' : 'blackreef');
        for (const x of n.fleets) if (going.includes(x.id)) x.at = f.at;
        if (f.plan.approach === 'bombard' && s.garrison > 1) { s.garrison--; note(n, `The bombardment destroyed a company on ${name}.`, true); }
        s.orbitOn = n.turn;
        if (f.plan.chain) {
          // The command ship may have had to run for another fleet, too far off to launch from.
          if (jumps(mainFleet(n).at, f.at) <= 1) n.chain = { at: f.at, clean: !r.mine.some((x) => x.lost) };
          else note(n, `The command ship had to pull back, and the fighters with it: the skies over ${name} will have to wait.`, false);
        }
      } else raise(n, f.at, 1);
      if (f.plan.chain) n.used.ace = true;
      for (const x of n.fleets) if (going.includes(x.id)) x.moved = true;
      n.used.admiral = true;
      return;
    }
    takeLosses(n, f, r);
    const group = n.raiders.find((x) => x.id === n.attacker);
    // Beaten on points, but with no raiders left there is nobody to take the system.
    if (r.won || r.drew || !group) { note(n, `${name} is safe: the raiders were driven off.`, true); if (group) driveBack(n, group); }
    else fall(n, f.at, group);
    if (!n.result) leadersHome(n, f, r);
    raidersMove(n);
  });
}

/** Whether there are ships to beat before you can hold its orbit. */
export const needsBattle = (w: War, id: SystemId) => defenseOf(w, id).ships.length > 0;
/**
 * What the battle meant for the pilots who led squadrons. Shot down in a battle you won (or a defense that held), they
 * are picked up and sit out a turn; otherwise the enemy has the field, and takes them prisoner.
 */
function leadersHome(w: War, f: FleetFight, r: FleetReport) {
  const held = r.won || (r.drew && f.kind !== 'attack');
  const report = f.mine.leaders.flatMap((id, i): PilotReport[] => {
    const p = w.pilots.find((x) => x.id === id);
    if (!p) return [];
    const kills = r.kills?.[i] ?? 0, outcome = !r.mySquadrons[i] ? 'home' : held ? 'rescued' : 'captured';
    return [{ pilotId: p.id, name: p.name, outcome, rounds: 0, of: 0, kills, xp: outcome === 'captured' ? 0 : 2 + (held ? 1 : 0) + kills }];
  });
  if (report.length) debrief(w, f.at, { won: held, losses: 0, report });
}

function driveBack(w: War, r: Raiders, to?: SystemId) {
  const back = [to, 'gate', 'blackreef'].find((x) => x && w.systems[x as SystemId].owner === 'enemy' && !holdsOrbit(w, x as SystemId)) as SystemId | undefined;
  if (!back) return disband(w, r);
  r.at = back; r.wait = 2; r.next = raiderTarget(w, r);
}

function fall(w: War, id: SystemId, r: Raiders) {
  if (id === 'haven') { w.result = 'lost'; w.why = 'Haven has fallen, and the war with it.'; note(w, w.why, false); return; }
  const s = w.systems[id];
  if (s.owner === 'enemy') {
    note(w, `The raiders have broken your hold on ${SYSTEMS[id].name}'s orbit. Your ships fell back to Haven.`, false);
    for (const x of w.fleets) if (x.at === id) x.at = 'haven';
    r.at = id; r.wait = 1; r.next = raiderTarget(w, r);
    return;
  }
  Object.assign(s, { owner: 'enemy', alert: 1, rest: 1, garrison: 1, ships: [], squadrons: ['waspSq'], struck: false, raided: false, spied: false, sabotaged: false, cut: false, dark: false, orbitOn: 0, skies: 0, skiesOn: 0, intelUntil: 0, crippled: false, touched: w.turn } satisfies Partial<WarSystem>);
  note(w, `${SYSTEMS[id].name} has fallen to the raiders.`, false);
  for (const x of w.fleets) if (x.at === id) x.at = 'haven';
  r.at = id; r.wait = 1; r.next = raiderTarget(w, r);
}

// ---- the squadron's missions ----
export type MissionKind = 'skies' | 'spy' | 'strike' | 'sabotage' | 'rescue' | 'convoy' | 'defend';
/** The hulls each mission is flown in; the medic always comes too. */
export const MISSION_HULLS: Record<MissionKind, string[]> = {
  skies: ['kestrel', 'kestrel', 'javelin', 'anvil'], spy: ['javelin', 'javelin', 'kestrel'], strike: ['kestrel', 'kestrel', 'javelin', 'anvil'], sabotage: ['kestrel', 'anvil', 'anvil', 'javelin'],
  rescue: ['kestrel', 'kestrel', 'javelin', 'kestrel'], convoy: ['kestrel', 'javelin', 'javelin', 'anvil'], defend: ['kestrel', 'kestrel', 'javelin', 'anvil'],
};
/** What winning a mission brings home: supplies, a part for the fighters, or an upgrade for a capital ship. */
export interface Reward { supplies?: number; gear?: string; fit?: string }
const LOOT: Partial<Record<SystemId, Partial<Record<MissionKind, Reward>>>> = {
  depot: { strike: { gear: 'concussion-missiles' }, sabotage: { fit: 'damage-control-chief' } },
  gate: { strike: { gear: 'shield-booster' }, sabotage: { fit: 'ion-batteries' } },
  blackreef: { strike: { gear: 'proton-torpedoes' }, sabotage: { fit: 'master-gunner' } },
};
const PAY: Partial<Record<MissionKind, Reward>> = { spy: { supplies: 2 }, strike: { supplies: 2 }, sabotage: { supplies: 2 }, convoy: { supplies: 8 }, defend: { supplies: 2 } };
/** Fixed for each system and mission, so it can be shown before flying. A jailbreak's reward is the pilots. */
export const rewardOf = (id: SystemId, kind: MissionKind): Reward | null => LOOT[id]?.[kind] ?? PAY[kind] ?? null;
export const rewardText = (x: Reward) => x.supplies ? `+${x.supplies} supplies` : x.gear ? `${UPGRADES[x.gear].name} (fighter gear)` : `${FLEET_UPGRADES[x.fit!].name} (for a capital ship)`;
function payOut(w: War, id: SystemId, kind: MissionKind) {
  const x = rewardOf(id, kind);
  if (!x) return;
  if (x.supplies) w.supplies += x.supplies;
  if (x.gear) Object.assign(w.squadron, applyGrant(w.squadron, { upgrades: [x.gear], note: '' }, w.turn));
  if (x.fit) store(w, x.fit, 1);
  note(w, `Brought home: ${rewardText(x)}.`, true);
}
/** Turns between convoys worth raiding. */
export const CONVOY_EVERY = 3;

/** Why its skies can't be fought for now, or null. */
export const skiesProblem = (w: War, id: SystemId): string | null => { const s = w.systems[id]; return s.skies ? 'Already yours.' : !holdsOrbit(w, id) ? 'Take its orbit first.' : s.orbitOn >= w.turn ? 'Orbit was only just taken: next turn.' : null; };

/**
 * Why the fleet and the squadron can't take a world's space and skies back to back, or null. It is the order of both
 * leaders, spent even if the fleet loses and the squadron never flies.
 */
export function breakthroughProblem(w: War, id: SystemId): string | null {
  if (!canPlay(w) || w.systems[id].owner !== 'enemy' || holdsOrbit(w, id) || !needsBattle(w, id)) return 'Not now.';
  if (!inReach(w, id).length) return 'No fleet that can still act is next door.';
  for (const who of ['admiral', 'ace'] as const) if (w.used[who]) return `The ${LEADERS[who].name} has given this turn's order.`;
  return !fightersReady(w) ? 'The fighters are resting this turn.' : jumps(mainFleet(w).at, id) > 1 ? 'Your fighters are with the main fleet, too far away.' : null;
}
/** Leave it at the orbit. What the fleet won is kept; the Ace's order is not had back. */
export const callOff = (w: War): War => (w.chain ? edit(w, (n) => { note(n, `The squadron stayed aboard. You hold ${SYSTEMS[n.chain!.at].name}'s orbit, and its skies can wait.`); n.chain = null; }) : w);
/** The fighters that meet you over a world's air defenses: fewer without its reactor, or when your fleet broke through too fast for them. */
export const skyGuard = (w: War, id: SystemId) => 3 - Number(w.systems[id].dark) - Number(w.chain?.at === id && w.chain.clean);

/** How far the mission reaches: spies slip past one more system than the rest. */
const jumps = (a: SystemId, b: SystemId) => { const d: Partial<Record<SystemId, number>> = { [a]: 0 }; const q = [a]; for (const x of q) for (const y of SYSTEMS[x].links) if (d[y] === undefined) { d[y] = d[x]! + 1; q.push(y); } return d[b]!; };
export function canFlyMission(w: War, id: SystemId, kind: Exclude<MissionKind, 'defend'>): boolean {
  const s = w.systems[id];
  if (!canOrder(w, 'ace') || !fightersReady(w) || s.owner !== 'enemy' || jumps(mainFleet(w).at, id) > (kind === 'spy' ? 2 : 1)) return false;
  return kind === 'skies' ? !skiesProblem(w, id) : kind === 'spy' ? !s.spied : kind === 'strike' ? !s.struck : kind === 'sabotage' ? !s.sabotaged && s.ships.length > 0 : kind === 'convoy' ? w.turn >= w.convoyOn : w.prison?.at === id;
}
/** Who flies it: the officer, then the best pilots fit to fly. */
export const crewFor = (w: War, kind: MissionKind): RosterPilot[] => defaultCrew(w.pilots, w.turn, MISSION_HULLS[kind].length).map((id) => w.pilots.find((p) => p.id === id)!);
export const held = (w: War) => w.pilots.filter((p) => p.status === 'captured');

/** Who flies a mission and in what: roster ids, and hangar ids in the same order. */
export interface Crew { pilots: string[]; ships: string[] }
/** The suggested crew: the best pilots fit to fly, each in the best equipped ship of their seat's hull. */
export function suggestCrew(w: War, kind: MissionKind): Crew {
  const pilots = crewFor(w, kind).map((p) => p.id);
  return { pilots, ships: defaultShips(w.squadron.hangar, MISSION_HULLS[kind].slice(0, pilots.length)) };
}
/** Whether a crew chosen earlier can still fly. */
export const crewStands = (w: War, kind: MissionKind, c: Crew) => c.pilots.length === suggestCrew(w, kind).pilots.length && c.ships.length === c.pilots.length
  && c.pilots.every((id) => w.pilots.some((p) => p.id === id && canFly(p, w.turn))) && c.ships.every((id) => w.squadron.hangar.some((h) => h.id === id));

/** A strike on two freighters: the last escort becomes the second. */
const convoyRaid = (m: CampaignMission): CampaignMission => ({
  ...m, objectives: m.objectives.map((o) => ({ ...o, label: 'Destroy both freighters' })),
  enemy: m.enemy.map((e, i) => (i === m.enemy.length - 1 ? { ...e, name: 'Freighter 2', tags: ['target'] } : e)),
});

export function warMission(w: War, id: SystemId, kind: MissionKind, crew: Crew = suggestCrew(w, kind)): CampaignMission {
  const name = SYSTEMS[id].name, warned = w.systems[id].alert >= 2;
  const base = (title: string) => ({
    id: `war-${kind}-${id}`, number: w.turn, title, summary: '', stakes: '', intro: '', difficulty: 2 as const, seed: (w.rng % 9973) + w.turn,
    outcome: { win: { flags: [], text: '' }, loss: { flags: [], text: '' } } as CampaignMission['outcome'], hulls: MISSION_HULLS[kind],
  });
  const medic = 'If someone is shot down, get the Medevac to their pod before its air runs out.';
  const guards = warned ? ['wasp', 'wasp', 'wasp'] : ['wasp', 'wasp'];
  const m = kind === 'skies' ? strike({ ...base(`The skies over ${name}`), enemy: Array.from({ length: skyGuard(w, id) }, () => 'wasp'), target: { hull: 'bulwark', name: 'Air Defense' },
    briefing: [`${name}'s air defenses are run from a gunship over the capital. Destroy it and the skies are ours: soldiers can land, with fighters above them.`,
      ...(w.chain?.at === id && w.chain.clean ? ['The fleet broke through without losing a ship. One of their fighters is still on the ground.'] : []),
      w.systems[id].dark ? 'With the reactor gone, part of the defense never got off the ground.' : 'Come home without a loss and there will be fighters enough for two air strikes.', medic] })
    : kind === 'spy' ? recon({ ...base(`Eyes on ${name}`), buoys: 3, enemy: guards,
    briefing: [`Fly past ${name}'s three sensor posts in order and copy what they see: every ship, squadron and company there.`, 'You don\'t have to fight. Come home unseen if you can.', medic] })
    : kind === 'strike' ? strike({ ...base(`Silence ${name}`), enemy: guards, target: { hull: 'bulwark', name: 'Relay Ship' },
      briefing: [`A gunship fitted out as a relay carries every call for help from ${name}. Destroy it, then the system is on its own.`, medic] })
    : kind === 'sabotage' ? strike({ ...base(`Sabotage at ${name}`), enemy: [...guards, 'javelin'], target: { hull: 'wayfarer', name: 'Munitions Ship' },
      briefing: [`A munitions ship is loading the biggest warship at ${name}. Blow it up alongside and the warship goes into battle at half hull.`, medic] })
    : kind === 'rescue' ? rescue({ ...base(`Jailbreak at ${name}`),
      briefing: [`${listed(held(w).map((p) => p.name)) || 'Our pilots'}: held aboard a prison barge at ${name}. Destroy its guards and the barge surrenders.`, medic] })
    : kind === 'convoy' ? convoyRaid(strike({ ...base(`Convoy off ${name}`), enemy: [...guards, 'wayfarer'], target: { hull: 'wayfarer', name: 'Freighter 1' },
      briefing: [`Two Syndicate freighters are running supplies past ${name}. Destroy both, and what spills out is ours.`, medic] }))
    : defend({ ...base(`Hold ${name}`), enemy: ['wasp', 'javelin', 'wasp', 'bulwark'], rounds: 8,
      briefing: [`No fleet can reach ${name} in time. Hold the raiders off until the end of round 8 and they will turn back.`, medic] });
  return { ...m, player: withMedic(crewShips(m.player, m.player.map((_, i) => i), crew.pilots.map((x) => w.pilots.find((p) => p.id === x)!), new Map(crew.pilots.map((x, i) => [x, w.squadron.hangar.find((h) => h.id === crew.ships[i])!]))), m.table!) };
}
/** `losses`: pilots who didn't come home. One the medic picked up doesn't count: nobody was left behind to talk. */
export interface MissionResult { won: boolean; losses: number; report?: PilotReport[] }
export const missionResult = (s: GameState): MissionResult => {
  const report = missionReport(s);
  return { won: s.mission?.result === 'win', report, losses: report.filter((x) => x.outcome === 'lost' || x.outcome === 'captured').length };
};

/** Pilots come home with experience, or don't come home. */
function debrief(w: War, id: SystemId, r: MissionResult) {
  if (!r.report) return;
  w.pilots = applyReport(w.pilots, r.report, w.turn);
  // By their own names: in a played mission the officer's fighter goes by the player's callsign.
  const names = (o: PilotReport['outcome']) => listed(r.report!.filter((x) => x.outcome === o).map((x) => w.pilots.find((p) => p.id === x.pilotId)?.name ?? x.name));
  if (names('rescued')) note(w, `The medic brought ${names('rescued')} home.`, true);
  if (names('lost')) note(w, `${names('lost')} did not come back.`, false);
  if (names('captured')) {
    const at = w.systems[id].owner === 'enemy' ? id : w.systems.gate.owner === 'enemy' ? 'gate' : 'blackreef';
    w.prison = { at, until: w.turn + 5 };
    note(w, `${names('captured')} captured, and held at ${SYSTEMS[at].name}. You have five turns to get them out.`, false);
  }
  // A fighter shot down is gone with its gear, whatever became of its pilot.
  const down = new Set(r.report.filter((x) => x.outcome === 'rescued' || x.outcome === 'lost' || x.outcome === 'captured').map((x) => x.shipId));
  const gone = w.squadron.hangar.filter((h) => down.has(h.id));
  if (gone.length) note(w, `${listed(gone.map((h) => h.name))} lost${gone.some((h) => h.upgrades.length) ? ', with the gear aboard' : ''}.`, false);
  w.squadron.hangar = w.squadron.hangar.filter((h) => !down.has(h.id));
  replenish(w);
}
/** Haven sends rookies and plain Kestrels, so there is always a full flight fit to fly. */
function replenish(w: War) {
  const p = withReplacements(w.pilots, w.recruited, w.turn, 4);
  w.pilots = p.roster; w.recruited = p.recruited;
  const h = withReplacementShips(w.squadron.hangar, w.squadron.built, 4);
  w.squadron.hangar = h.hangar; w.squadron.built = h.built;
}
function freePilots(w: War) {
  const out = held(w);
  if (out.length) note(w, `${listed(out.map((p) => p.name))} ${out.length > 1 ? 'are' : 'is'} free.`, true);
  for (const p of out) { p.status = 'active'; p.injuredUntil = w.turn + 2; delete p.capturedAt; }
  w.prison = null;
}

/** What a mission at an enemy system changes. A pilot left behind raises the alarm, even on a win. */
export function afterMission(w: War, id: SystemId, kind: Exclude<MissionKind, 'defend'>, r: MissionResult): War {
  return edit(w, (n) => {
    const s = n.systems[id], name = SYSTEMS[id].name, clean = r.won && !r.losses;
    if (kind === 'skies') {
      s.touched = n.turn; n.chain = null;
      if (r.won) { s.skies = clean ? 2 : 1; s.skiesOn = n.turn; } else reinforce(n, id);
      note(n, clean ? `The skies over ${name} are ours without a loss: two air strikes for the soldiers.` : r.won ? `The skies over ${name} are ours: one air strike for the soldiers.` : `The air defenses over ${name} held, and another company has dug in.`, r.won);
    } else if (kind === 'spy') {
      s.spied = true;
      if (r.won) s.intelUntil = n.turn + 4;
      if (!clean) raise(n, id, 1);
      note(n, clean ? `Everything at ${name} is on the map, and nobody saw us.` : r.won ? `Everything at ${name} is on the map, but they know we were there.` : `The spy flight over ${name} failed, and it has been warned.`, r.won);
    } else if (kind === 'strike') {
      s.struck = true;
      if (r.won) s.cut = true;
      raise(n, id, clean ? -1 : 1);
      note(n, clean ? `Clean strike: ${name} can't call for help, and doesn't know you're coming.` : r.won ? `${name}'s relays are down, but a pilot was left behind and the alarm went up.` : `The strike on ${name} failed, and it has been warned.`, r.won);
    } else if (kind === 'sabotage') {
      s.sabotaged = true;
      if (r.won) s.crippled = true;
      if (!clean) raise(n, id, 1);
      note(n, r.won ? `The biggest ship at ${name} is crippled${clean ? '. They think it was an accident.' : ', but the alarm went up.'}` : `The sabotage at ${name} failed, and it has been warned.`, r.won);
    } else if (kind === 'convoy') {
      n.convoyOn = n.turn + CONVOY_EVERY;
      if (!clean) raise(n, id, 1);
      note(n, r.won ? `The convoy off ${name} is ours${clean ? '.' : ', but the alarm went up.'}` : `The convoy off ${name} got through, and the system has been warned.`, r.won);
    } else {
      if (r.won) freePilots(n); else note(n, `The jailbreak at ${name} failed.`, false);
      raise(n, id, 1);
    }
    if (r.won) payOut(n, id, kind);
    debrief(n, id, r);
    n.used.ace = true;
  });
}

// ---- the soldiers' missions ----
/** Where each world's ground battles are fought. */
export const GROUND: Record<SystemId, string> = { haven: 'station', relay: 'station', depot: 'reactor', gate: 'ice', blackreef: 'jungle' };
export type GroundKind = 'capital' | 'raid';
/** A garrison of this many companies puts the usual number of enemies in the capital; each more or less is one soldier. */
const USUAL = 4;
export interface GroundFight { kind: GroundKind; at: SystemId; title: string; map: string; goal: Goal; ids: string[]; team: Recruit[]; seed: number; strikes: number; extra: number; flyers: { hull: string; name: string }[] }
/** Why the soldiers can't go, or null. They travel with the main fleet. */
export function groundProblem(w: War, id: SystemId, kind: GroundKind): string | null {
  const s = w.systems[id];
  if (!canPlay(w) || s.owner !== 'enemy') return 'Not now.';
  if (kind === 'capital') {
    if (!holdsOrbit(w, id)) return 'Take its orbit first.';
    if (!s.skies) return 'Win its skies first.';
    if (s.skiesOn >= w.turn) return 'The skies were only just won: next turn.';
    if (!w.troops) return 'You need a company to hold it afterwards.';
  } else if (s.raided) return s.dark ? 'Done: its reactor is gone.' : 'Tried already.';
  if (jumps(mainFleet(w).at, id) > 1) return 'Your soldiers are with the main fleet, too far away.';
  if (!w.soldiers.some(canFight)) return 'No soldier is fit to go.';
  return w.used.general ? 'The General has given this turn\'s order.' : null;
}
/** Whether soldiers chosen earlier can still go. */
export const squadStands = (w: War, ids: string[]) => ids.length > 0 && ids.length <= SQUAD_SIZE && ids.every((id) => w.soldiers.some((x) => x.id === id && canFight(x)));
export function groundFight(w: War, id: SystemId, kind: GroundKind, ids: string[] = suggestSquad(w.soldiers)): GroundFight {
  const s = w.systems[id], map = MAPS.find((m) => m.id === GROUND[id])!, team = ids.map((x) => w.soldiers.find((y) => y.id === x)!);
  const flyers = w.pilots.filter((p) => canFly(p, w.turn)).sort((a, b) => b.initiative - a.initiative).slice(0, 2).map((p) => ({ hull: 'kestrel', name: p.name }));
  return {
    kind, at: id, title: kind === 'capital' ? `The capital of ${SYSTEMS[id].name}` : `Raid on ${SYSTEMS[id].name}`, map: map.id, goal: kind === 'capital' ? 'capital' : 'sabotage', ids, seed: (w.rng % 99991) + w.turn * 7,
    team: team.map((x) => ({ cls: x.cls, name: x.name, downs: x.downs, perks: perksOf(x), gear: gearOf(x) })), strikes: kind === 'capital' && canStrikeHere(map) && s.skies ? s.skies + (team.some((x) => x.trained === 'beacon') ? 1 : 0) : 0,
    // A raid comes in where they are thinnest.
    extra: s.garrison - USUAL - (kind === 'raid' ? 1 : 0), flyers,
  };
}
export function afterGround(w: War, f: GroundFight, r: GroundReport): War {
  return edit(w, (n) => {
    const s = n.systems[f.at], name = SYSTEMS[f.at].name;
    s.touched = n.turn;
    n.soldiers = applyGroundReport(n.soldiers, f.ids, r);
    const dead = n.soldiers.filter((x) => f.ids.includes(x.id) && x.dead).map((x) => x.name);
    if (dead.length) note(n, `${listed(dead)} ${dead.length > 1 ? 'were' : 'was'} killed on ${name}.`, false);
    if (f.kind === 'raid') {
      s.raided = true;
      if (r.won) s.dark = true;
      raise(n, f.at, r.won && !dead.length ? 0 : 1);
      note(n, r.won ? `The reactor on ${name} is gone: its air defenses are short of power.` : `The raid on ${name}'s reactor failed, and it has been warned.`, r.won);
    } else if (r.won) capture(n, f.at);
    else { reinforce(n, f.at); note(n, `The assault on ${name}'s capital was beaten off, and another company has dug in. You still hold its skies.`, false); }
    muster(n);
    n.used.general = true;
  });
}
/** Haven sends recruits, so there is always a full squad alive. */
function muster(w: War) {
  const all: ClassId[] = ['assault', 'medic', 'comms', 'sharpshooter', 'heavy'];
  while (alive(w.soldiers).length < SQUAD_SIZE) enlist(w, all.find((c) => !alive(w.soldiers).some((x) => x.cls === c)) ?? 'assault');
}
function enlist(w: War, cls: ClassId) { const x = recruitSoldier(w.enlisted++, cls); w.soldiers.push(x); note(w, `${x.name}, ${CLASSES[cls].name.toLowerCase()}, has joined the soldiers.`, true); }

// ---- the hospital, shared by pilots and soldiers ----
export const inBed = (w: War) => ({ soldiers: w.soldiers.filter((x) => !x.dead && x.bed !== null), pilots: w.pilots.filter((p) => p.status === 'active' && (p.injuredUntil ?? 0) > w.turn) });
export const freeBeds = (w: War) => { const b = inBed(w); return Math.max(0, BEDS - b.soldiers.length - b.pilots.length); };
export const canTreat = (w: War, id: string) => canPlay(w) && freeBeds(w) > 0 && w.soldiers.some((x) => x.id === id && canFight(x) && x.downs > 0);
/** A turn for each time they went down, and they are as good as new. */
export const treat = (w: War, id: string): War => (canTreat(w, id) ? edit(w, (n) => { const x = n.soldiers.find((y) => y.id === id)!; x.bed = n.turn + x.downs; }) : w);
/** Someone put to bed this turn can still be called back, as hurt as they were. */
export const canDischarge = (w: War, id: string) => canPlay(w) && w.soldiers.some((x) => x.id === id && !x.dead && x.bed === w.turn + x.downs);
export const discharge = (w: War, id: string): War => (canDischarge(w, id) ? edit(w, (n) => { n.soldiers.find((y) => y.id === id)!.bed = null; }) : w);

// ---- moving and arranging the fleets, supplies ----
/** Each fleet can move one system a turn: to those you hold, or into an orbit nobody defends. */
export const canMove = (w: War, fleet: number, id: SystemId) => (w.systems[id].owner === 'you' || !needsBattle(w, id)) && inReach(w, id).some((f) => f.id === fleet);
export const move = (w: War, fleet: number, id: SystemId): War => (canMove(w, fleet, id) ? edit(w, (n) => { const f = fleetOf(n, fleet)!; if (n.systems[id].owner === 'enemy' && !holdsOrbit(n, id)) n.systems[id].orbitOn = n.turn; f.at = id; f.moved = true; note(n, `${fleetName(fleet)} moved to ${SYSTEMS[id].name}.`); }) : w);

const freeId = (w: War) => [1, 2, 3].find((id) => !fleetOf(w, id))!;
/** Why a ship or squadron can't change fleets, or null. `to`: a fleet at the same system, or 'new' for one of its own. */
export function transferProblem(w: War, what: 'ships' | 'squadrons', ref: ShipRef, to: number | 'new'): string | null {
  const a = fleetOf(w, ref.fleet), b = to === 'new' ? null : fleetOf(w, to);
  if (!canPlay(w) || !a || a[what][ref.i] === undefined || a === b) return 'Not now.';
  const last = what === 'ships' && a.ships.length === 1;
  if (to === 'new') return what === 'squadrons' ? 'A fleet needs a ship first.' : last ? 'It is already on its own.' : w.fleets.length >= MAX_FLEETS ? `You can have ${MAX_FLEETS} fleets.` : null;
  if (!b || b.at !== a.at) return 'They have to be at the same system.';
  if (what === 'ships' && b.ships.length >= MAX_SHIPS) return `A fleet holds ${MAX_SHIPS} ships.`;
  // The last ship brings the fleet's squadrons along.
  return b.squadrons.length + (what === 'squadrons' ? 1 : last ? a.squadrons.length : 0) > MAX_SQUADRONS ? `A fleet holds ${MAX_SQUADRONS} squadrons.` : null;
}
/** Takes no time, but a fleet joined by anyone who has moved has moved too. */
export function transfer(w: War, what: 'ships' | 'squadrons', ref: ShipRef, to: number | 'new'): War {
  if (transferProblem(w, what, ref, to)) return w;
  return edit(w, (n) => {
    const a = fleetOf(n, ref.fleet)!;
    if (to === 'new') n.fleets.push({ id: freeId(n), at: a.at, ships: [], squadrons: [], moved: a.moved });
    const b = to === 'new' ? n.fleets.at(-1)! : fleetOf(n, to)!;
    (b[what] as unknown[]).push(...a[what].splice(ref.i, 1));
    b.moved ||= a.moved;
    if (a.ships.length) return;
    b.squadrons.push(...a.squadrons);
    if (n.main === a.id) n.main = b.id;
    n.fleets = n.fleets.filter((x) => x !== a);
  });
}
/** Two fleets at one system can become one, if it holds them. */
export const canMerge = (w: War, from: number, to: number) => { const a = fleetOf(w, from), b = fleetOf(w, to); return canPlay(w) && !!a && !!b && a !== b && a.at === b.at && a.ships.length + b.ships.length <= MAX_SHIPS && a.squadrons.length + b.squadrons.length <= MAX_SQUADRONS; };
export function merge(w: War, from: number, to: number): War {
  if (!canMerge(w, from, to)) return w;
  let n = w;
  while (fleetOf(n, from)) n = transfer(n, 'ships', { fleet: from, i: 0 }, to);
  return n;
}
/** The command ship can change fleets where two meet. */
export const canLead = (w: War, id: number) => canPlay(w) && id !== w.main && fleetOf(w, id)?.at === mainFleet(w).at;
export const makeMain = (w: War, id: number): War => (canLead(w, id) ? edit(w, (n) => { const f = fleetOf(n, id)!; f.moved ||= mainFleet(n).moved; n.main = id; }) : w);

export type Purchase = { kind: 'repair'; ship: ShipRef } | { kind: 'squadron'; typeId: string } | { kind: 'build'; typeId: string } | { kind: 'troops' } | { kind: 'soldier'; cls: ClassId } | { kind: 'gear'; id: string } | { kind: 'fighter'; hull: string };
/** The fleet at Haven a new squadron joins: the main one if it's there and has room. */
export const recruits = (w: War) => fleetsAt(w, 'haven').find((f) => f.squadrons.length < MAX_SQUADRONS);
/** What it costs now, or null if it can't be had here. */
export function price(w: War, p: Purchase): number | null {
  if (!canPlay(w)) return null;
  // The fighters travel with the command ship, and so do its stores.
  if (p.kind === 'gear') return GEAR.includes(p.id) ? Math.ceil(gearCost(p.id, 'kestrel') / 2) : null;
  if (p.kind === 'fighter') return w.squadron.hangar.length < MAX_FIGHTERS ? FIGHTERS[p.hull] ?? null : null;
  if (p.kind === 'repair') { const at = fleetOf(w, p.ship.fleet)?.at; return at && shipAt(w, p.ship)?.damage && w.systems[at].owner === 'you' ? (at === 'haven' ? COST.repairHome : COST.repairAway) : null; }
  // Orders reach the shipyard from anywhere.
  if (p.kind === 'build') return BUILD[p.typeId] && w.yard.length < SLIPS ? BUILD[p.typeId].cost : null;
  if (p.kind === 'squadron') return recruits(w) && SQUADRONS[p.typeId]?.faction === 'coalition' ? COST.squadron : null;
  if (p.kind === 'soldier') return mainFleet(w).at === 'haven' && alive(w.soldiers).length < MAX_SOLDIERS ? COST.soldier : null;
  return mainFleet(w).at === 'haven' && w.troops < 6 ? COST.troops : null;
}
/** Spend supplies: takes no time. */
export function buy(w: War, p: Purchase): War {
  const cost = price(w, p);
  if (cost === null || cost > w.supplies) return w;
  return edit(w, (n) => {
    n.supplies -= cost;
    if (p.kind === 'repair') shipAt(n, p.ship)!.damage--;
    else if (p.kind === 'squadron') recruits(n)!.squadrons.push(p.typeId);
    else if (p.kind === 'build') n.yard.push({ typeId: p.typeId, ready: n.turn + BUILD[p.typeId].turns });
    else if (p.kind === 'gear') Object.assign(n.squadron, applyGrant(n.squadron, { upgrades: [p.id], note: '' }, n.turn));
    else if (p.kind === 'fighter') {
      const ship = newShip(p.hull, ++n.squadron.built);
      n.squadron.hangar.push(ship);
    } else if (p.kind === 'soldier') enlist(n, p.cls);
    else n.troops++;
  });
}
/** Supplies at the end of each turn: Haven's own, and what the systems you hold pay. */
export const income = (w: War) => SYSTEM_IDS.reduce((n, id) => n + (w.systems[id].owner === 'you' ? SYSTEMS[id].pays ?? 0 : 0), levelOf(w).income);

// ---- the shipyard: refits and commanders ----
export const shipAt = (w: War, ref: ShipRef): WarShip | undefined => fleetOf(w, ref.fleet)?.ships[ref.i];
/** The commander aboard one of your ships, if any. */
export const leader = (w: War) => w.fleets.flatMap((f) => f.ships).find((x) => x.commander)?.commander ?? null;
/** Whether the commander is away from Haven, where nobody can replace them. */
export const leaderAway = (w: War) => w.fleets.some((f) => f.at !== 'haven' && f.ships.some((x) => x.commander));
/** Whether the ship is in the dock: refits are done at Haven only, and not in the middle of an attack. */
export const inDock = (w: War, ref: ShipRef) => canPlay(w) && !!shipAt(w, ref) && fleetOf(w, ref.fleet)!.at === 'haven';
/** Supplies for an upgrade (none if there is one in the stores) or a commander (none once they have joined). */
export const refitCost = (w: War, id: string) => (w.stores[id] ? 0 : Math.ceil(FLEET_UPGRADES[id].points / 3));
export const commanderCost = (w: War, id: string) => (w.commanders.includes(id) ? 0 : Math.ceil(COMMANDERS[id].points / 4));

const store = (w: War, id: string, by: number) => { w.stores[id] = (w.stores[id] ?? 0) + by; if (!w.stores[id]) delete w.stores[id]; };
/** Put an upgrade in its slot, or empty the slot (`id` null). What was there goes to the stores. Takes no time. */
export function refit(w: War, ref: ShipRef, slot: FleetUpgradeSlot, id: string | null): War {
  const ship = shipAt(w, ref);
  if (!ship || !inDock(w, ref)) return w;
  const old = (ship.upgrades ?? []).find((u) => FLEET_UPGRADES[u].slot === slot);
  const next = [...(ship.upgrades ?? []).filter((u) => u !== old), ...(id ? [id] : [])];
  if (old === (id ?? undefined) || (id && FLEET_UPGRADES[id]?.slot !== slot) || refitProblem(ship.typeId, next)) return w;
  const cost = id ? refitCost(w, id) : 0;
  if (cost > w.supplies) return w;
  return edit(w, (n) => {
    const x = shipAt(n, ref)!;
    if (id && n.stores[id]) store(n, id, -1);
    n.supplies -= cost;
    if (old) store(n, old, 1);
    x.upgrades = next;
    x.damage = Math.min(x.damage, fullHull(x) - 1);
  });
}
/** Put a commander aboard, or send the one there ashore (`id` null). One leads at a time. */
export function assign(w: War, ref: ShipRef, id: string | null): War {
  if (!inDock(w, ref)) return w;
  const cost = id ? commanderCost(w, id) : 0;
  if (cost > w.supplies || (id && COMMANDERS[id].faction !== 'coalition')) return w;
  if (leaderAway(w)) return w;
  return edit(w, (n) => {
    n.supplies -= cost;
    for (const x of n.fleets.flatMap((f) => f.ships)) delete x.commander;
    if (!id) return;
    if (!n.commanders.includes(id)) n.commanders.push(id);
    shipAt(n, ref)!.commander = id;
  });
}

// ---- the fighters' gear ----
/** What putting `id` in a fighter's slot takes, in place of what is there (`nth`: which slot of its kind). `cost`: supplies, when one has to be bought. `why`: it can't be done. */
export function gearPlan(w: War, ship: string, slot: SlotType, nth: number, id: string): { cost: number; why?: string } {
  const x = w.squadron.hangar.find((h) => h.id === ship);
  if (!x || w.result) return { cost: 0, why: 'Not now' };
  const old = inSlot(x, slot)[nth], why = fitProblem({ ...x, upgrades: x.upgrades.filter((u) => u !== old) }, id, { [id]: 1 }, w.turn);
  if (x.upgrades.includes(id) || why) return { cost: 0, why: x.upgrades.includes(id) ? 'Already fitted' : why };
  if (w.squadron.stock[id]) return { cost: 0 };
  const cost = price(w, { kind: 'gear', id });
  return cost === null ? { cost: 0, why: 'None spare' } : cost > w.supplies ? { cost, why: `${cost} supplies · ${cost - w.supplies} short` } : { cost };
}
/** What a fighter has in its slots of one kind, in order. */
export const inSlot = (x: Pick<HangarShip, 'upgrades'>, slot: SlotType) => x.upgrades.filter((u) => UPGRADES[u]?.slot === slot);
/** Put gear in a fighter's slot, buying it if there is none spare, or empty the slot (`id` null). What was there goes to the armory. Takes no time. */
export function outfit(w: War, ship: string, slot: SlotType, nth: number, id: string | null): War {
  const x = w.squadron.hangar.find((h) => h.id === ship), old = x && inSlot(x, slot)[nth], plan = id ? gearPlan(w, ship, slot, nth, id) : { cost: 0 };
  if (!x || w.result || (!id && !old) || plan.why) return w;
  const stock = { ...w.squadron.stock };
  if (id && stock[id]) stock[id]--;
  if (old) stock[old] = (stock[old] ?? 0) + 1;
  const upgrades = old ? x.upgrades.flatMap((u) => (u === old ? (id ? [id] : []) : [u])) : [...x.upgrades, id!];
  const armory = id && !w.squadron.armory.includes(id) ? [...w.squadron.armory, id] : w.squadron.armory;
  return { ...w, supplies: w.supplies - plan.cost, squadron: { ...w.squadron, stock, armory, hangar: w.squadron.hangar.map((h) => (h.id === ship ? { ...h, upgrades } : h)) } };
}

// ---- the soldiers' training and kit ----
/** Spend a soldier's experience on one of their role's two abilities. */
export const trainSoldier = (w: War, id: string, perk: PerkId): War => (w.result ? w : { ...w, soldiers: train(w.soldiers, id, perk) });
export const kitCost = (w: War, id: GearId) => (w.stores[id] ? 0 : GROUND_GEAR[id].cost);
/** Give a soldier a piece of kit, or take what is in the slot (`id` null) back to the stores. Takes no time. */
export function equip(w: War, soldier: string, slot: GearSlot, id: GearId | null): War {
  const x = w.soldiers.find((y) => y.id === soldier), old = x?.gear?.[slot], cost = id ? kitCost(w, id) : 0;
  if (!x || x.dead || !canPlay(w) || old === (id ?? undefined) || (id && GROUND_GEAR[id].slot !== slot) || cost > w.supplies) return w;
  return edit(w, (n) => {
    const y = n.soldiers.find((z) => z.id === soldier)!;
    if (id && n.stores[id]) store(n, id, -1);
    n.supplies -= cost;
    if (old) store(n, old, 1);
    y.gear = { ...y.gear };
    if (id) y.gear[slot] = id; else delete y.gear[slot];
  });
}

// ---- the enemy's turn ----
/** You are done: the raiders move, and the next turn begins (once any attack is answered). */
export const endTurn = (w: War): War => (canPlay(w) ? edit(w, (n) => { n.queue = n.raiders.map((r) => r.id); raidersMove(n); }) : w);

/** The groups still to move, one at a time: an attack on you stops here until it is answered. */
function raidersMove(w: War) {
  w.attack = null; w.attacker = null;
  while (w.queue.length && !w.result) {
    const id = w.queue.shift()!, r = w.raiders.find((x) => x.id === id);
    if (!r) continue;
    if (r.wait > 0) r.wait--;
    else if (r.next) {
      const to = r.next;
      if (w.systems[to].owner === 'you' || holdsOrbit(w, to)) {
        w.attack = to; w.attacker = r.id;
        note(w, `Raiders are attacking ${SYSTEMS[to].name}!`, false);
        return;
      }
      r.at = to; r.wait = 1;
      note(w, `Raiders moved to ${SYSTEMS[to].name}.`);
    }
    r.next = raiderTarget(w, r);
  }
  if (w.result) return;
  // A fleet over Blackreef keeps new groups from forming.
  for (const t of holdsOrbit(w, 'blackreef') ? [] : w.due.filter((x) => w.turn >= x)) {
    w.due.splice(w.due.indexOf(t), 1);
    const r: Raiders = { id: Math.max(0, ...w.raiders.map((x) => x.id)) + 1, at: 'blackreef', next: null, wait: 1, ships: ['cutter'], squadrons: ['waspSq'] };
    w.raiders.push(r);
    r.next = raiderTarget(w, r);
    note(w, w.raiders.length > 1 ? 'A second raiding group has formed at Blackreef.' : 'A new raiding group has formed at Blackreef.', false);
  }
  nextTurn(w);
}

/** You can answer with the fighters only where no fleet is, and only if they're rested. Haven has its own guard. */
export const canScramble = (w: War) => !!w.attack && w.systems[w.attack].owner === 'you' && w.attack !== 'haven' && !fleetsAt(w, w.attack).length && fightersReady(w);
const attackers = (w: War) => w.raiders.find((x) => x.id === w.attacker)!;
export function afterScramble(w: War, r: MissionResult): War {
  return edit(w, (n) => {
    const id = n.attack!;
    n.readyOn = n.turn + 2;
    debrief(n, id, r);
    if (r.won) { note(n, `Your squadron held ${SYSTEMS[id].name}. The fighters need a turn to rest.`, true); payOut(n, id, 'defend'); driveBack(n, attackers(n)); } else fall(n, id, attackers(n));
    raidersMove(n);
  });
}
/** Let an undefended system go. */
export const abandon = (w: War): War => edit(w, (n) => { fall(n, n.attack!, attackers(n)); raidersMove(n); });

/** A finished ship joins a spare fleet at Haven, or starts one; failing that, the main fleet if it's home. */
function launch(w: War, typeId: string): boolean {
  const room = (f: Fleet) => f.ships.length < MAX_SHIPS, home = fleetsAt(w, 'haven').filter(room);
  let to = home.find((f) => f.id !== w.main);
  if (!to && w.fleets.length < MAX_FLEETS) w.fleets.push(to = { id: freeId(w), at: 'haven', ships: [], squadrons: [], moved: false });
  to ??= home[0];
  if (!to) return false;
  to.ships.push({ typeId, damage: 0 });
  numbered(w);
  note(w, `A new ${FLEET_SHIPS[typeId].name} is ready at Haven, with ${fleetName(to.id)}.`, true);
  return true;
}

/** Turns between new companies at each world the enemy holds, unless a fleet of yours blockades it. */
export const GROWTH = 5;
function nextTurn(w: War) {
  for (const id of SYSTEM_IDS) {
    const s = w.systems[id];
    if (s.owner === 'enemy' && s.alert !== s.rest && w.turn - s.touched >= 2) { s.alert = clampAlert(s.alert + Math.sign(s.rest - s.alert)); s.touched = w.turn; }
  }
  if (w.turn >= LAST_TURN) { w.result = 'lost'; w.why = 'The Tyrant has reached Blackreef. The Syndicate\'s forward base is out of your reach.'; note(w, w.why, false); return; }
  if (w.prison && (w.turn >= w.prison.until || !held(w).length)) {
    for (const p of held(w)) { p.status = 'lost'; note(w, `${p.name} was moved off the front, beyond our reach.`, false); }
    w.prison = null;
  }
  w.supplies += income(w);
  w.turn++;
  if (levelOf(w).refits.includes(w.turn)) note(w, w.turn === levelOf(w).refits[0] ? 'The Syndicate is refitting its warships: each now carries an upgrade, and a commander has reached Blackreef.' : 'The Syndicate\'s warships now carry two upgrades each.', false);
  // One with nowhere to go stays on its slip.
  w.yard = w.yard.filter((x) => x.ready > w.turn || !launch(w, x.typeId));
  w.used = { admiral: false, ace: false, general: false };
  for (const x of w.soldiers) if (x.bed !== null && w.turn >= x.bed) { x.bed = null; x.downs = 0; note(w, `${x.name} is out of the hospital, fit again.`, true); }
  // Worlds you don't blockade bring in more soldiers.
  if (w.turn % GROWTH === 0) for (const id of SYSTEM_IDS) if (w.systems[id].owner === 'enemy' && !holdsOrbit(w, id)) reinforce(w, id);
  for (const f of w.fleets) f.moved = false;
  replenish(w);
}
export const fitToFly = (w: War, p: RosterPilot) => canFly(p, w.turn);
