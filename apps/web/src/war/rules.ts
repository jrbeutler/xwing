// The war map demo's rules (docs/WAR.md): five systems, one task force each, one action a turn. Pure: every
// function takes a War and returns a new one, and the RNG is one integer in it. The battles themselves are the
// fleet and squadron games; this module says what each is fought with, and what its result changes.
import { FLEET_SHIPS, SQUADRONS, type FleetSetup, type FleetState, COMMANDERS, FLEET_UPGRADES, refitProblem, shipHull, type FleetUpgradeSlot } from '@xw/fleet';
import {
  applyGrant, applyReport, canFly, crewShips, defaultCrew, defaultShips, defend, gearCost, missionReport, newShip, nextFloat, recon, rescue, startingRoster, strike,
  withMedic, withReplacements, withReplacementShips, UPGRADES,
  type CampaignMission, type GameState, type PilotReport, type RosterPilot, type Squadron,
} from '@xw/engine';

export type SystemId = 'haven' | 'relay' | 'depot' | 'gate' | 'blackreef';
export type Side = 'you' | 'enemy';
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
  haven: { id: 'haven', name: 'Haven', role: 'Home shipyard', gives: 'The shipyard. Cheap repairs, new squadrons and troops. If it falls, the war is lost.', x: 90, y: 200, links: ['relay', 'depot'] },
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
  /** Won by preparing: raiders next door can't come to help; the landing is easier. */
  cut: boolean; foothold: boolean;
  /** Spies' reports are good through this turn: everything there is known, and they place their ships first. */
  intelUntil: number;
  /** The biggest ship there was crippled: it starts the battle at half hull. */
  crippled: boolean;
  /** The turn something last happened there (alert settles back to `rest` after two quiet turns). */
  touched: number; rest: Alert;
}
/** A capital ship: its hull damage, what is fitted (one upgrade a slot), and the fleet's commander if aboard. */
export interface WarShip { typeId: string; damage: number; upgrades?: string[]; commander?: string }
/** One of your capital ships: with the fleet, or waiting at Haven. */
export interface ShipRef { at: 'fleet' | 'reserve'; i: number }
export interface Raiders { at: SystemId; next: SystemId | null; wait: number; ships: string[]; squadrons: string[] }
export interface War {
  v: 3; rng: number; turn: number;
  fleet: { at: SystemId; ships: WarShip[]; squadrons: string[] };
  troops: number; supplies: number;
  /** Ships being built at Haven, and finished ones waiting there for the fleet (they join it when it calls). */
  yard: { typeId: string; ready: number }[]; reserve: WarShip[];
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
  /** The enemy task force; null while it regroups (until `raidersBack`). */
  raiders: Raiders | null; raidersBack: number;
  /** Raiders have reached one of your systems: it must be answered before the turn ends. */
  attack: SystemId | null;
  log: { turn: number; text: string; good?: boolean }[];
  result: 'won' | 'lost' | null; why?: string;
}

/** The Tyrant arrives at the end of this turn. */
export const LAST_TURN = 14;
export const MAX_SHIPS = 5, MAX_SQUADRONS = 4;
/** What Haven can build: supplies, and turns on the slip. */
export const BUILD: Record<string, { cost: number; turns: number }> = { lancer: { cost: 5, turns: 2 }, warden: { cost: 8, turns: 3 }, bastion: { cost: 13, turns: 4 } };
export const SLIPS = 2;
export const COST = { squadron: 2, troops: 2, repairHome: 1, repairAway: 2 };
/** What the quartermaster sells: fighters (supplies each), and gear at half its points. */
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
/** A saved war, brought up to date: wars from before the hangar get the starting one. Null if it can't be used. */
export function restoreWar(x: unknown): War | null {
  const w = x as (Omit<War, 'v'> & { v: number }) | null;
  const old = { stores: {}, commanders: [], convoyOn: 1 };
  return w?.v === 3 ? { ...old, ...w } as War : w?.v === 2 ? { ...old, ...w, v: 3, squadron: startingSquadron() } : null;
}

export function newWar(seed: number): War {
  const sys = (owner: Side, x: Partial<WarSystem> = {}): WarSystem => ({ owner, alert: 1, rest: 1, ships: [], squadrons: [], garrison: 0, struck: false, raided: false, spied: false, sabotaged: false, cut: false, foothold: false, intelUntil: 0, crippled: false, touched: 0, ...x });
  // Six pilots for four seats, so there is a choice of who flies (and who rests).
  const first = startingRoster('Vale'), crew = withReplacements(first.roster, first.recruited, 1, 6);
  const w: War = {
    v: 3, rng: seed || 1, turn: 1,
    fleet: { at: 'haven', ships: [{ typeId: 'warden', damage: 0 }, { typeId: 'lancer', damage: 0 }, { typeId: 'lancer', damage: 0 }], squadrons: ['kestrelSq', 'javelinSq', 'anvilSq'] },
    troops: 5, supplies: 8, readyOn: 1, convoyOn: 1, yard: [], reserve: [], stores: {}, commanders: [], pilots: crew.roster, recruited: crew.recruited, squadron: startingSquadron(), prison: null,
    systems: {
      haven: sys('you'), relay: sys('you'),
      depot: sys('enemy', { ships: ['cutter'], squadrons: ['waspSq', 'waspSq'], garrison: 2 }),
      gate: sys('enemy', { ships: ['marauder', 'cutter'], squadrons: ['waspSq', 'corsairSq'], garrison: 4 }),
      blackreef: sys('enemy', { ships: ['marauder', 'cutter', 'cutter'], squadrons: ['waspSq', 'hammerSq'], garrison: 4, alert: 2, rest: 2 }),
    },
    raiders: { at: 'gate', next: null, wait: 2, ships: ['cutter'], squadrons: ['waspSq'] }, raidersBack: 0,
    attack: null, log: [], result: null,
  };
  w.raiders!.next = raiderTarget(w);
  return w;
}

/** "A, B and C". */
export const listed = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}` : xs[0] ?? '');
const edit = (w: War, f: (n: War) => void): War => { const n = structuredClone(w); f(n); return n; };
const note = (w: War, text: string, good?: boolean) => { w.log.push({ turn: w.turn, text, ...(good === undefined ? {} : { good }) }); };
const raise = (w: War, id: SystemId, by: number) => { const s = w.systems[id]; s.alert = clampAlert(s.alert + by); s.touched = w.turn; };
export const canPlay = (w: War) => !w.result && !w.attack;
export const adjacent = (w: War, id: SystemId) => SYSTEMS[w.fleet.at].links.includes(id);
export const reachable = (w: War, id: SystemId) => canPlay(w) && adjacent(w, id);
export const fightersReady = (w: War) => w.turn >= w.readyOn;

/** The raiders head for Haven, through whichever of your systems your fleet isn't guarding. */
function raiderTarget(w: War): SystemId | null {
  const r = w.raiders;
  if (!r) return null;
  const score = (id: SystemId) => jumps(id, 'haven') * 10 + (w.fleet.at === id ? 3 : 0) + (w.systems[id].owner === 'enemy' ? 1 : 0);
  return [...SYSTEMS[r.at].links].sort((a, b) => score(a) - score(b))[0] ?? null;
}

// ---- what you know ----
/** 0 nothing; 1 seen from next door: its capital ships, how many squadrons, its alert; 2 spied on: everything. */
export type Intel = 0 | 1 | 2;
export function intelOf(w: War, id: SystemId): Intel {
  const s = w.systems[id];
  if (s.owner === 'you' || w.turn <= s.intelUntil) return 2;
  return w.fleet.at === id || SYSTEMS[id].links.some((x) => w.systems[x].owner === 'you' || w.fleet.at === x) ? 1 : 0;
}
/** The raiders show wherever you can see, and the Relay tracks them everywhere. */
export const raidersSeen = (w: War) => !!w.raiders && (!!w.attack || w.systems.relay.owner === 'you' || intelOf(w, w.raiders.at) > 0);

// ---- the plan of attack ----
export type Approach = 'direct' | 'feint' | 'bombard';
export const APPROACHES: Record<Approach, { name: string; text: string }> = {
  direct: { name: 'Straight in', text: 'No tricks, no risks.' },
  feint: { name: 'Feint', text: 'A ship you leave behind draws the raiders off, and takes 1 damage doing it.' },
  bombard: { name: 'Bombard', text: '+20% landing, but you place your ships first.' },
};
/** Which ships and squadrons go (indices into the fleet's), the companies that land, and how you come in. */
export interface Plan { ships: number[]; squadrons: number[]; troops: number; approach: Approach }
export const fullPlan = (w: War): Plan => ({ ships: w.fleet.ships.map((_, i) => i), squadrons: w.fleet.squadrons.map((_, i) => i), troops: w.troops, approach: 'direct' });
/** Why a plan can't go ahead, or null. */
export const planProblem = (w: War, p: Plan): string | null => !p.ships.length ? 'Send at least one ship.'
  : p.approach === 'feint' && p.ships.length === w.fleet.ships.length ? 'A feint needs a ship left behind as the decoy.' : null;

// ---- the fleet battle ----
/** Where an enemy ship or squadron in a battle comes from: only the standing defense and the raiders remember losses. */
type From = 'garrison' | 'raiders' | 'alert';
interface Unit { typeId: string; from: From; upgrades?: string[]; commander?: string }
export interface Defense { ships: Unit[]; squadrons: Unit[]; raiders: boolean }

/** The Syndicate refits its ships as the war goes on: one upgrade each from the first of these turns, two from the second. */
export const REFIT_TURNS = [5, 9];
const ENEMY_FIT: Record<string, string[]> = { cutter: ['siege-missiles', 'master-gunner'], marauder: ['ion-batteries', 'master-gunner'] };
/** An enemy ship as it fights now. Ships called out by an alert come as they are. */
const enemyShip = (w: War, from: From) => (typeId: string): Unit => {
  const upgrades = from === 'alert' ? [] : (ENEMY_FIT[typeId] ?? []).slice(0, REFIT_TURNS.filter((t) => w.turn >= t).length);
  return { typeId, from, ...(upgrades.length ? { upgrades } : {}) };
};
/** Blackreef's fleet is led from its biggest ship once the refits begin. */
const ENEMY_LEADER = 'krell';

/** Everything the enemy would fight with if you attacked this system now. */
export function defenseOf(w: War, id: SystemId, approach: Approach = 'direct'): Defense {
  const s = w.systems[id], r = w.raiders;
  const from = (f: From) => (typeId: string): Unit => ({ typeId, from: f });
  let ships = s.ships.map(enemyShip(w, 'garrison')), squadrons = s.squadrons.map(from('garrison'));
  if (s.alert === 0) { if (ships.length > 1) ships = ships.slice(0, -1); else squadrons = squadrons.slice(0, -1); }
  // A defense that was beaten in orbit has nothing left to call out.
  if (s.alert >= 2 && ships.length) ships.push({ typeId: 'cutter', from: 'alert' });
  if (s.alert >= 3 && ships.length) squadrons.push({ typeId: 'hammerSq', from: 'alert' });
  const near = !!r && approach !== 'feint' && (r.at === id || (!s.cut && SYSTEMS[id].links.includes(r.at)));
  if (near) { ships.push(...r!.ships.map(enemyShip(w, 'raiders'))); squadrons.push(...r!.squadrons.map(from('raiders'))); }
  if (id === 'blackreef' && w.turn >= REFIT_TURNS[0]) {
    const flag = ships.filter((x) => x.from === 'garrison').sort((a, b) => hullOf(b.typeId) - hullOf(a.typeId))[0];
    if (flag) flag.commander = ENEMY_LEADER;
  }
  return { ships, squadrons, raiders: near };
}

export interface FleetFight { kind: 'attack' | 'defend' | 'guard'; at: SystemId; title: string; setup: Omit<FleetSetup, 'seed' | 'players'>; enemy: Defense; plan: Plan }

/** The battle for a system: your attack, your fleet's defense, or Haven's home guard on its own. */
export function fleetFight(w: War, id: SystemId, chosen?: Plan): FleetFight {
  const defending = w.attack === id, here = w.fleet.at === id;
  const r = w.raiders;
  const enemy: Defense = defending
    ? { ships: r!.ships.map(enemyShip(w, 'raiders')), squadrons: r!.squadrons.map((typeId) => ({ typeId, from: 'raiders' as const })), raiders: true }
    : defenseOf(w, id, chosen?.approach);
  const plan = !defending && chosen ? chosen : fullPlan(w);
  const guard = defending && !here;
  const mine: { ships: WarShip[]; squadrons: string[] } = guard ? { ships: [{ typeId: 'warden', damage: 0 }, { typeId: 'lancer', damage: 0 }, ...w.reserve], squadrons: ['kestrelSq', 'javelinSq'] }
    : { ships: plan.ships.map((i) => w.fleet.ships[i]), squadrons: plan.squadrons.map((i) => w.fleet.squadrons[i]) };
  const flagship = mine.ships.findIndex((x) => x.commander);
  const led = enemy.ships.findIndex((x) => x.commander);
  const s = w.systems[id], alert = s.alert;
  // Sabotage cripples the biggest ship of the standing defense.
  const hulls = enemy.ships.map((x) => (x.from === 'garrison' ? hullOf(x.typeId) : 0)), big = hulls.indexOf(Math.max(...hulls));
  const crippled = !defending && s.crippled && hulls[big] > 0;
  const first = plan.approach === 'bombard' ? 'p1' : w.turn <= s.intelUntil || alert === 0 ? 'p2' : alert >= 2 ? 'p1' : undefined;
  return {
    kind: guard ? 'guard' : defending ? 'defend' : 'attack', at: id, enemy, plan,
    title: defending ? `Defense of ${SYSTEMS[id].name}` : `Attack on ${SYSTEMS[id].name}`,
    setup: {
      fleets: { p1: mine.ships.map((x) => x.typeId), p2: enemy.ships.map((x) => x.typeId) },
      squadrons: { p1: [...mine.squadrons], p2: enemy.squadrons.map((x) => x.typeId) },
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
}
/** What a finished (or abandoned) battle means for the war. Withdrawing costs every ship a point of hull. */
export function fleetReport(s: FleetState, withdrew = false): FleetReport {
  const of = (p: string) => s.ships.filter((x) => x.owner === p), sq = (p: string) => s.squadrons.filter((x) => x.owner === p).map((x) => x.destroyed);
  return {
    won: !withdrew && s.result?.winner === 'p1', drew: !withdrew && !!s.result && !s.result.winner, withdrew,
    mine: of('p1').map((x) => ({ lost: x.destroyed && !x.retreated, damage: Math.min(x.damage + (withdrew ? 1 : 0), shipHull(x) - 1) })),
    mySquadrons: sq('p1'), theirs: of('p2').map((x) => x.destroyed && !x.retreated), theirSquadrons: sq('p2'),
  };
}

/** Supplies stripped from each enemy capital ship destroyed, win or lose. */
export const SALVAGE: Record<string, number> = { cutter: 1, marauder: 2, tyrant: 5 };

function takeLosses(w: War, f: FleetFight, r: FleetReport) {
  const scrap = f.enemy.ships.reduce((n, u, i) => n + (r.theirs[i] ? SALVAGE[u.typeId] ?? 0 : 0), 0);
  if (scrap) { w.supplies += scrap; note(w, `Salvage from their wrecks: +${scrap} ${scrap === 1 ? 'supply' : 'supplies'}.`, true); }
  const led = leader(w);
  if (f.kind !== 'guard') {
    const { ships, squadrons, approach } = f.plan;
    const decoy = approach === 'feint' ? w.fleet.ships.findIndex((_, i) => !ships.includes(i)) : -1;
    w.fleet.ships = w.fleet.ships.map((x, i) => {
      const k = ships.indexOf(i);
      return { ...x, damage: k >= 0 ? r.mine[k].damage : i === decoy ? Math.min(x.damage + 1, fullHull(x) - 1) : x.damage };
    }).filter((_, i) => !r.mine[ships.indexOf(i)]?.lost);
    w.fleet.squadrons = w.fleet.squadrons.filter((_, i) => !r.mySquadrons[squadrons.indexOf(i)]);
  } else w.reserve = w.reserve.map((x, i) => ({ ...x, damage: r.mine[i + 2].damage })).filter((_, i) => !r.mine[i + 2].lost);
  const drop = (units: Unit[], dead: boolean[], key: 'ships' | 'squadrons') => units.forEach((u, i) => {
    const list = u.from === 'garrison' ? w.systems[f.at][key] : u.from === 'raiders' ? w.raiders?.[key] : undefined;
    const at = dead[i] && list ? list.indexOf(u.typeId) : -1;
    if (at >= 0) list!.splice(at, 1);
  });
  drop(f.enemy.ships, r.theirs, 'ships');
  drop(f.enemy.squadrons, r.theirSquadrons, 'squadrons');
  if (w.raiders && !w.raiders.ships.length) { w.raiders = null; w.raidersBack = w.turn + 3; note(w, 'The raiders\' last ship is gone. They need three turns to regroup.', true); }
  if (led && !leader(w)) note(w, `${COMMANDERS[led].name}'s flagship was lost. They reached Haven in a pod, and need a new ship.`, false);
  if (!w.fleet.ships.length) {
    w.fleet = { at: 'haven', ships: [{ typeId: 'lancer', damage: 0 }, { typeId: 'lancer', damage: 0 }], squadrons: ['kestrelSq'] };
    note(w, 'The task force is lost. Haven sends out its reserve: two Lancers and a Kestrel squadron.', false);
  }
}

/** After you win the space above a system, the troops go in. The chance, and what makes it up. */
export function landingOdds(w: War, id: SystemId, plan: Pick<Plan, 'troops' | 'approach'> = fullPlan(w), garrison = w.systems[id].garrison): { chance: number; parts: { label: string; value: number }[] } {
  const s = w.systems[id], troops = Math.min(plan.troops, w.troops);
  const parts = [
    { label: 'Orbital support', value: 45 },
    { label: `${troops} of your companies against ${garrison}`, value: (troops - garrison) * 15 },
    ...(plan.approach === 'bombard' ? [{ label: 'Bombardment', value: 20 }] : []),
    ...(w.turn <= s.intelUntil ? [{ label: 'Spies\' report', value: 20 }] : []),
    ...(s.foothold ? [{ label: 'Way station held', value: 35 }] : []),
  ];
  return { chance: troops ? Math.max(10, Math.min(95, parts.reduce((a, p) => a + p.value, 0))) : 0, parts };
}

function land(w: War, id: SystemId, plan: Pick<Plan, 'troops' | 'approach'> = fullPlan(w)) {
  const s = w.systems[id], name = SYSTEMS[id].name;
  const troops = Math.min(plan.troops, w.troops);
  if (!troops) { note(w, `You hold the space above ${name}, but no troops landed.`, false); return; }
  if (nextFloat(w) * 100 < landingOdds(w, id, plan).chance) {
    w.troops -= 1;
    Object.assign(s, { owner: 'you', ships: [], squadrons: [], garrison: 0, alert: 1, rest: 1, cut: false, foothold: false, crippled: false } satisfies Partial<WarSystem>);
    w.fleet.at = id;
    note(w, `${name} is yours. One company stays to hold it.`, true);
    if (w.prison?.at === id) freePilots(w);
    if (id === 'blackreef') { w.result = 'won'; w.why = `Blackreef fell on turn ${w.turn}, before the Tyrant could reach it.`; }
  } else {
    const lost = Math.ceil(troops / 3);
    w.troops -= lost;
    s.garrison = Math.max(1, s.garrison - 1);
    note(w, `The landing on ${name} was thrown back: ${lost === 1 ? 'a company' : `${lost} companies`} lost. Its orbit is still open, so you can land again.`, false);
  }
}

/** The result of a fleet battle, then the landing if you won an attack. */
export function afterFleet(w: War, f: FleetFight, r: FleetReport): War {
  return edit(w, (n) => {
    const name = SYSTEMS[f.at].name, s = n.systems[f.at];
    if (f.kind === 'attack') {
      s.touched = n.turn;
      note(n, r.won ? `Your fleet won the space above ${name}.` : r.withdrew ? `Your fleet withdrew from ${name}.` : `The attack on ${name} was beaten off.`, r.won);
      takeLosses(n, f, r);
      if (r.won) {
        s.ships = []; s.squadrons = [];
        if (n.raiders?.at === f.at) driveBack(n, f.at === 'blackreef' ? 'gate' : 'blackreef');
        land(n, f.at, f.plan);
      } else raise(n, f.at, 1);
      enemyTurn(n);
      return;
    }
    takeLosses(n, f, r);
    // Beaten on points, but with no raiders left there is nobody to take the system.
    if (r.won || r.drew || !n.raiders) { note(n, `${name} is safe: the raiders were driven off.`, true); if (n.raiders) driveBack(n); }
    else fall(n, f.at);
    endTurn(n);
  });
}

/** Orbit already won (or never guarded): the troops go straight in. */
export const needsBattle = (w: War, id: SystemId) => defenseOf(w, id).ships.length > 0;
export const landAgain = (w: War, id: SystemId): War => edit(w, (n) => { n.systems[id].touched = n.turn; land(n, id); enemyTurn(n); });

function driveBack(w: War, to?: SystemId) {
  const r = w.raiders!;
  const back = [to, 'gate', 'blackreef'].find((x) => x && w.systems[x as SystemId].owner === 'enemy') as SystemId | undefined;
  if (!back) { w.raiders = null; w.raidersBack = w.turn + 3; return; }
  r.at = back; r.wait = 2; r.next = raiderTarget(w);
}

function fall(w: War, id: SystemId) {
  if (id === 'haven') { w.result = 'lost'; w.why = 'Haven has fallen, and the war with it.'; note(w, w.why, false); return; }
  const s = w.systems[id];
  Object.assign(s, { owner: 'enemy', alert: 1, rest: 1, garrison: 1, ships: [], squadrons: ['waspSq'], struck: false, raided: false, spied: false, sabotaged: false, cut: false, foothold: false, intelUntil: 0, crippled: false, touched: w.turn } satisfies Partial<WarSystem>);
  note(w, `${SYSTEMS[id].name} has fallen to the raiders.`, false);
  if (w.fleet.at === id) w.fleet.at = 'haven';
  w.raiders!.at = id; w.raiders!.wait = 1; w.raiders!.next = raiderTarget(w);
}

// ---- the squadron's missions ----
export type MissionKind = 'spy' | 'strike' | 'sabotage' | 'rescue' | 'convoy' | 'defend';
/** The hulls each mission is flown in; the medic always comes too. */
export const MISSION_HULLS: Record<MissionKind, string[]> = {
  spy: ['javelin', 'javelin', 'kestrel'], strike: ['kestrel', 'kestrel', 'javelin', 'anvil'], sabotage: ['kestrel', 'anvil', 'anvil', 'javelin'],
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

/** How far the mission reaches: spies slip past one more system than the rest. */
const jumps = (a: SystemId, b: SystemId) => { const d: Partial<Record<SystemId, number>> = { [a]: 0 }; const q = [a]; for (const x of q) for (const y of SYSTEMS[x].links) if (d[y] === undefined) { d[y] = d[x]! + 1; q.push(y); } return d[b]!; };
export function canFlyMission(w: War, id: SystemId, kind: Exclude<MissionKind, 'defend'>): boolean {
  const s = w.systems[id];
  if (!canPlay(w) || !fightersReady(w) || s.owner !== 'enemy' || jumps(w.fleet.at, id) > (kind === 'spy' ? 2 : 1)) return false;
  return kind === 'spy' ? !s.spied : kind === 'strike' ? !s.struck : kind === 'sabotage' ? !s.sabotaged && s.ships.length > 0 : kind === 'convoy' ? w.turn >= w.convoyOn : w.prison?.at === id;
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
  const m = kind === 'spy' ? recon({ ...base(`Eyes on ${name}`), buoys: 3, enemy: guards,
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
      briefing: [`The fleet can't reach ${name} in time. Hold the raiders off until the end of round 8 and they will turn back.`, medic] });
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
  const names = (o: PilotReport['outcome']) => listed(r.report!.filter((x) => x.outcome === o).map((x) => x.name));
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
    if (kind === 'spy') {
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
    enemyTurn(n);
  });
}

// ---- the troops' raid, resolved by the odds until there is a ground game ----
export function raidOdds(w: War, id: SystemId) {
  const clean = Math.max(15, Math.min(75, 50 + (w.troops - 3) * 8 - (w.systems[id].alert - 1) * 10));
  const seen = Math.round((100 - clean) * 0.6);
  return { clean, seen, fail: 100 - clean - seen };
}
/** c) Troops take the way station. */
export function raid(w: War, id: SystemId): War {
  return edit(w, (n) => {
    const s = n.systems[id], o = raidOdds(n, id), roll = nextFloat(n) * 100, name = SYSTEMS[id].name;
    s.raided = true;
    if (roll < o.clean) { s.foothold = true; raise(n, id, -1); note(n, `The troops took ${name}'s way station without a sound.`, true); }
    else if (roll < o.clean + o.seen) { s.foothold = true; raise(n, id, 1); note(n, `The troops hold ${name}'s way station, but the alarm went up.`, true); }
    else { n.troops -= 1; raise(n, id, 1); note(n, `The raid on ${name}'s way station failed: a company lost, and the system is warned.`, false); }
    enemyTurn(n);
  });
}

// ---- moving, waiting, supplies ----
export const move = (w: War, id: SystemId): War => edit(w, (n) => { n.fleet.at = id; note(n, `The fleet moved to ${SYSTEMS[id].name}.`); enemyTurn(n); });
export const hold = (w: War): War => edit(w, (n) => { note(n, `The fleet held at ${SYSTEMS[n.fleet.at].name}.`); enemyTurn(n); });

export type Purchase = { kind: 'repair'; ship: number } | { kind: 'squadron'; typeId: string } | { kind: 'build'; typeId: string } | { kind: 'troops' } | { kind: 'gear'; id: string } | { kind: 'fighter'; hull: string };
const atHome = (w: War) => w.fleet.at === 'haven';
/** What it costs now, or null if it can't be had here. */
export function price(w: War, p: Purchase): number | null {
  if (!canPlay(w)) return null;
  // The fighters travel with the command ship, and so does its quartermaster.
  if (p.kind === 'gear') return GEAR.includes(p.id) ? Math.ceil(gearCost(p.id, 'kestrel') / 2) : null;
  if (p.kind === 'fighter') return w.squadron.hangar.length < MAX_FIGHTERS ? FIGHTERS[p.hull] ?? null : null;
  if (p.kind === 'repair') return w.fleet.ships[p.ship]?.damage && w.systems[w.fleet.at].owner === 'you' ? (atHome(w) ? COST.repairHome : COST.repairAway) : null;
  // Orders reach the shipyard from anywhere.
  if (p.kind === 'build') return BUILD[p.typeId] && w.yard.length < SLIPS ? BUILD[p.typeId].cost : null;
  if (!atHome(w)) return null;
  if (p.kind === 'squadron') return w.fleet.squadrons.length < MAX_SQUADRONS && SQUADRONS[p.typeId]?.faction === 'coalition' ? COST.squadron : null;
  return w.troops < 6 ? COST.troops : null;
}
/** Spend supplies: takes no time. */
export function buy(w: War, p: Purchase): War {
  const cost = price(w, p);
  if (cost === null || cost > w.supplies) return w;
  return edit(w, (n) => {
    n.supplies -= cost;
    if (p.kind === 'repair') n.fleet.ships[p.ship].damage--;
    else if (p.kind === 'squadron') n.fleet.squadrons.push(p.typeId);
    else if (p.kind === 'build') n.yard.push({ typeId: p.typeId, ready: n.turn + BUILD[p.typeId].turns });
    else if (p.kind === 'gear') Object.assign(n.squadron, applyGrant(n.squadron, { upgrades: [p.id], note: '' }, n.turn));
    else if (p.kind === 'fighter') {
      const ship = newShip(p.hull, ++n.squadron.built);
      n.squadron.hangar.push(ship);
    } else n.troops++;
  });
}
/** Supplies at the end of each turn: Haven's own, and what the systems you hold pay. */
export const BASE_INCOME = 3;
export const income = (w: War) => SYSTEM_IDS.reduce((n, id) => n + (w.systems[id].owner === 'you' ? SYSTEMS[id].pays ?? 0 : 0), BASE_INCOME);

// ---- the shipyard: refits and commanders ----
export const shipAt = (w: War, ref: ShipRef): WarShip | undefined => (ref.at === 'fleet' ? w.fleet.ships : w.reserve)[ref.i];
/** The commander aboard one of your ships, if any. */
export const leader = (w: War) => [...w.fleet.ships, ...w.reserve].find((x) => x.commander)?.commander ?? null;
/** Whether the ship is in the dock: refits are done at Haven only, and not in the middle of an attack. */
export const inDock = (w: War, ref: ShipRef) => canPlay(w) && !!shipAt(w, ref) && (ref.at === 'reserve' || atHome(w));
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
  const cost = id ? commanderCost(w, id) : 0, now = leader(w);
  if (cost > w.supplies || (id && COMMANDERS[id].faction !== 'coalition')) return w;
  // A commander who is away with the fleet can't be replaced from here.
  if (now && !atHome(w) && w.fleet.ships.some((x) => x.commander)) return w;
  return edit(w, (n) => {
    n.supplies -= cost;
    for (const x of [...n.fleet.ships, ...n.reserve]) delete x.commander;
    if (!id) return;
    if (!n.commanders.includes(id)) n.commanders.push(id);
    shipAt(n, ref)!.commander = id;
  });
}

// ---- the enemy's turn ----
function enemyTurn(w: War) {
  if (w.result) return;
  const r = w.raiders;
  if (r) {
    if (r.wait > 0) r.wait--;
    else if (r.next) {
      const to = r.next;
      if (w.systems[to].owner === 'you') {
        w.attack = to;
        note(w, `Raiders are attacking ${SYSTEMS[to].name}!`, false);
        return; // the turn ends once it's answered
      }
      r.at = to; r.wait = 1;
      note(w, `The raiders moved to ${SYSTEMS[to].name}.`);
    }
    r.next = raiderTarget(w);
  } else if (w.turn >= w.raidersBack && w.systems.blackreef.owner === 'enemy') {
    w.raiders = { at: 'blackreef', next: null, wait: 1, ships: ['cutter'], squadrons: ['waspSq'] };
    w.raiders.next = raiderTarget(w);
    note(w, 'A new raiding group has formed at Blackreef.', false);
  }
  endTurn(w);
}

/** You can answer with the fighters only where the fleet isn't, and only if they're rested. Haven has its own guard. */
export const canScramble = (w: War) => !!w.attack && w.attack !== 'haven' && w.fleet.at !== w.attack && fightersReady(w);
export function afterScramble(w: War, r: MissionResult): War {
  return edit(w, (n) => {
    const id = n.attack!;
    n.readyOn = n.turn + 2;
    debrief(n, id, r);
    if (r.won) { note(n, `Your squadron held ${SYSTEMS[id].name}. The fighters need a turn to rest.`, true); payOut(n, id, 'defend'); driveBack(n); } else fall(n, id);
    endTurn(n);
  });
}
/** Let an undefended system go. */
export const abandon = (w: War): War => edit(w, (n) => { fall(n, n.attack!); endTurn(n); });

function endTurn(w: War) {
  w.attack = null;
  if (w.result) return;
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
  if (REFIT_TURNS.includes(w.turn)) note(w, w.turn === REFIT_TURNS[0] ? 'The Syndicate is refitting its warships: each now carries an upgrade, and a commander has reached Blackreef.' : 'The Syndicate\'s warships now carry two upgrades each.', false);
  for (const b of w.yard.filter((x) => x.ready <= w.turn)) { w.reserve.push({ typeId: b.typeId, damage: 0 }); note(w, `A new ${FLEET_SHIPS[b.typeId].name} is ready at Haven.`, true); }
  w.yard = w.yard.filter((x) => x.ready > w.turn);
  if (atHome(w)) while (w.reserve.length && w.fleet.ships.length < MAX_SHIPS) w.fleet.ships.push(w.reserve.shift()!);
  replenish(w);
}
export const fitToFly = (w: War, p: RosterPilot) => canFly(p, w.turn);
