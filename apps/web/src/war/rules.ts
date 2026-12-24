// The war map demo's rules (docs/WAR.md): five systems, one task force each, one action a turn. Pure: every
// function takes a War and returns a new one, and the RNG is one integer in it. The battles themselves are the
// fleet and squadron games; this module says what each is fought with, and what its result changes.
import { FLEET_SHIPS, SQUADRONS, type FleetSetup, type FleetState } from '@xw/fleet';
import { nextFloat, strike, defend, type CampaignMission, type GameState } from '@xw/engine';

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

export interface SystemDef { id: SystemId; name: string; role: string; gives: string; x: number; y: number; links: SystemId[] }
export const SYSTEMS: Record<SystemId, SystemDef> = {
  haven: { id: 'haven', name: 'Haven', role: 'Home shipyard', gives: 'Cheap repairs, new ships, squadrons and troops. If it falls, the war is lost.', x: 90, y: 200, links: ['relay', 'depot'] },
  relay: { id: 'relay', name: 'Orrin Relay', role: 'Listening post', gives: 'Shows where the raiders go next.', x: 270, y: 90, links: ['haven', 'gate'] },
  depot: { id: 'depot', name: 'Kessa Depot', role: 'Supply depot', gives: '+2 supplies every turn.', x: 270, y: 310, links: ['haven', 'gate'] },
  gate: { id: 'gate', name: 'Marrow Gate', role: 'Jump gate', gives: 'The only way to Blackreef. +1 supply every turn.', x: 460, y: 200, links: ['relay', 'depot', 'blackreef'] },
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
  struck: boolean; raided: boolean;
  /** Won by preparing: raiders next door can't come to help; the landing is easier. */
  cut: boolean; foothold: boolean;
  /** The turn something last happened there (alert settles back to `rest` after two quiet turns). */
  touched: number; rest: Alert;
}
export interface WarShip { typeId: string; damage: number }
export interface Raiders { at: SystemId; next: SystemId | null; wait: number; ships: string[]; squadrons: string[] }
export interface War {
  v: 1; rng: number; turn: number;
  fleet: { at: SystemId; ships: WarShip[]; squadrons: string[] };
  troops: number; supplies: number;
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
export const LAST_TURN = 10;
export const MAX_SHIPS = 4, MAX_SQUADRONS = 4;
export const COST = { lancer: 6, squadron: 2, troops: 2, repairHome: 1, repairAway: 2 };
const clampAlert = (n: number) => Math.max(0, Math.min(3, n)) as Alert;
const hullOf = (t: string) => FLEET_SHIPS[t].hull;

export function newWar(seed: number): War {
  const sys = (owner: Side, x: Partial<WarSystem> = {}): WarSystem => ({ owner, alert: 1, rest: 1, ships: [], squadrons: [], garrison: 0, struck: false, raided: false, cut: false, foothold: false, touched: 0, ...x });
  const w: War = {
    v: 1, rng: seed || 1, turn: 1,
    fleet: { at: 'haven', ships: [{ typeId: 'warden', damage: 0 }, { typeId: 'lancer', damage: 0 }, { typeId: 'lancer', damage: 0 }], squadrons: ['kestrelSq', 'javelinSq', 'anvilSq'] },
    troops: 5, supplies: 4, readyOn: 1,
    systems: {
      haven: sys('you'), relay: sys('you'),
      depot: sys('enemy', { ships: ['cutter'], squadrons: ['waspSq', 'waspSq'], garrison: 2 }),
      gate: sys('enemy', { ships: ['marauder'], squadrons: ['waspSq', 'corsairSq'], garrison: 3 }),
      blackreef: sys('enemy', { ships: ['marauder', 'cutter'], squadrons: ['waspSq', 'hammerSq'], garrison: 4, alert: 2, rest: 2 }),
    },
    raiders: { at: 'gate', next: null, wait: 2, ships: ['cutter'], squadrons: ['waspSq'] }, raidersBack: 0,
    attack: null, log: [], result: null,
  };
  w.raiders!.next = raiderTarget(w);
  return w;
}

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
  const jumps = (from: SystemId) => { const d: Partial<Record<SystemId, number>> = { [from]: 0 }; const q = [from]; for (const a of q) for (const b of SYSTEMS[a].links) if (d[b] === undefined) { d[b] = d[a]! + 1; q.push(b); } return d.haven!; };
  const score = (id: SystemId) => jumps(id) * 10 + (w.fleet.at === id ? 3 : 0) + (w.systems[id].owner === 'enemy' ? 1 : 0);
  return [...SYSTEMS[r.at].links].sort((a, b) => score(a) - score(b))[0] ?? null;
}

// ---- the fleet battle ----
/** Where an enemy ship or squadron in a battle comes from: only the standing defense and the raiders remember losses. */
type From = 'garrison' | 'raiders' | 'alert';
interface Unit { typeId: string; from: From }
export interface Defense { ships: Unit[]; squadrons: Unit[]; raiders: boolean }

/** Everything the enemy would fight with if you attacked this system now. */
export function defenseOf(w: War, id: SystemId): Defense {
  const s = w.systems[id], r = w.raiders;
  const from = (f: From) => (typeId: string): Unit => ({ typeId, from: f });
  let ships = s.ships.map(from('garrison')), squadrons = s.squadrons.map(from('garrison'));
  if (s.alert === 0) { if (ships.length > 1) ships = ships.slice(0, -1); else squadrons = squadrons.slice(0, -1); }
  // A defense that was beaten in orbit has nothing left to call out.
  if (s.alert >= 2 && ships.length) ships.push({ typeId: 'cutter', from: 'alert' });
  if (s.alert >= 3 && ships.length) squadrons.push({ typeId: 'hammerSq', from: 'alert' });
  const near = !!r && (r.at === id || (!s.cut && SYSTEMS[id].links.includes(r.at)));
  if (near) { ships.push(...r!.ships.map(from('raiders'))); squadrons.push(...r!.squadrons.map(from('raiders'))); }
  return { ships, squadrons, raiders: near };
}

export interface FleetFight { kind: 'attack' | 'defend' | 'guard'; at: SystemId; title: string; setup: Omit<FleetSetup, 'seed' | 'players'>; enemy: Defense }

/** The battle for a system: your attack, your fleet's defense, or Haven's home guard on its own. */
export function fleetFight(w: War, id: SystemId): FleetFight {
  const defending = w.attack === id, here = w.fleet.at === id;
  const r = w.raiders;
  const enemy: Defense = defending
    ? { ships: r!.ships.map((typeId) => ({ typeId, from: 'raiders' as const })), squadrons: r!.squadrons.map((typeId) => ({ typeId, from: 'raiders' as const })), raiders: true }
    : defenseOf(w, id);
  const guard = defending && !here;
  const mine = guard ? { ships: [{ typeId: 'warden', damage: 0 }, { typeId: 'lancer', damage: 0 }], squadrons: ['kestrelSq', 'javelinSq'] } : w.fleet;
  const alert = w.systems[id].alert;
  return {
    kind: guard ? 'guard' : defending ? 'defend' : 'attack', at: id, enemy,
    title: defending ? `Defense of ${SYSTEMS[id].name}` : `Attack on ${SYSTEMS[id].name}`,
    setup: {
      fleets: { p1: mine.ships.map((x) => x.typeId), p2: enemy.ships.map((x) => x.typeId) },
      squadrons: { p1: [...mine.squadrons], p2: enemy.squadrons.map((x) => x.typeId) },
      damage: { p1: mine.ships.map((x) => x.damage), p2: [] },
      obstacles: true, deploy: true,
      ...(defending || alert === 1 ? {} : { deployFirst: alert === 0 ? 'p2' : 'p1' }),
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
    mine: of('p1').map((x) => ({ lost: x.destroyed && !x.retreated, damage: Math.min(x.damage + (withdrew ? 1 : 0), hullOf(x.typeId) - 1) })),
    mySquadrons: sq('p1'), theirs: of('p2').map((x) => x.destroyed && !x.retreated), theirSquadrons: sq('p2'),
  };
}

function takeLosses(w: War, f: FleetFight, r: FleetReport) {
  if (f.kind !== 'guard') {
    w.fleet.ships = w.fleet.ships.map((x, i) => ({ ...x, damage: r.mine[i].damage })).filter((_, i) => !r.mine[i].lost);
    w.fleet.squadrons = w.fleet.squadrons.filter((_, i) => !r.mySquadrons[i]);
  }
  const drop = (units: Unit[], dead: boolean[], key: 'ships' | 'squadrons') => units.forEach((u, i) => {
    const list = u.from === 'garrison' ? w.systems[f.at][key] : u.from === 'raiders' ? w.raiders?.[key] : undefined;
    const at = dead[i] && list ? list.indexOf(u.typeId) : -1;
    if (at >= 0) list!.splice(at, 1);
  });
  drop(f.enemy.ships, r.theirs, 'ships');
  drop(f.enemy.squadrons, r.theirSquadrons, 'squadrons');
  if (w.raiders && !w.raiders.ships.length) { w.raiders = null; w.raidersBack = w.turn + 3; note(w, 'The raiders\' last ship is gone. They need three turns to regroup.', true); }
  if (!w.fleet.ships.length) {
    w.fleet = { at: 'haven', ships: [{ typeId: 'lancer', damage: 0 }, { typeId: 'lancer', damage: 0 }], squadrons: ['kestrelSq'] };
    note(w, 'The task force is lost. Haven sends out its reserve: two Lancers and a Kestrel squadron.', false);
  }
}

/** After you win the space above a system, the troops go in. The chance, and what makes it up. */
export function landingOdds(w: War, id: SystemId): { chance: number; parts: { label: string; value: number }[] } {
  const s = w.systems[id];
  const parts = [
    { label: 'Orbital support', value: 45 },
    { label: `${w.troops} of your companies against ${s.garrison}`, value: (w.troops - s.garrison) * 15 },
    ...(s.foothold ? [{ label: 'Way station held', value: 35 }] : []),
  ];
  return { chance: w.troops ? Math.max(10, Math.min(95, parts.reduce((a, p) => a + p.value, 0))) : 0, parts };
}

function land(w: War, id: SystemId) {
  const s = w.systems[id], name = SYSTEMS[id].name;
  if (!w.troops) { note(w, `You hold the space above ${name}, but have no troops to land.`, false); return; }
  if (nextFloat(w) * 100 < landingOdds(w, id).chance) {
    w.troops -= 1;
    Object.assign(s, { owner: 'you', ships: [], squadrons: [], garrison: 0, alert: 1, rest: 1, cut: false, foothold: false } satisfies Partial<WarSystem>);
    w.fleet.at = id;
    note(w, `${name} is yours. One company stays to hold it.`, true);
    if (id === 'blackreef') { w.result = 'won'; w.why = `Blackreef fell on turn ${w.turn}, before the Tyrant could reach it.`; }
  } else {
    w.troops -= 1;
    s.garrison = Math.max(1, s.garrison - 1);
    note(w, `The landing on ${name} was thrown back: a company lost. Its orbit is still open, so you can land again.`, false);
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
        land(n, f.at);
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
  Object.assign(s, { owner: 'enemy', alert: 1, rest: 1, garrison: 1, ships: [], squadrons: ['waspSq'], struck: false, raided: false, cut: false, foothold: false, touched: w.turn } satisfies Partial<WarSystem>);
  note(w, `${SYSTEMS[id].name} has fallen to the raiders.`, false);
  if (w.fleet.at === id) w.fleet.at = 'haven';
  w.raiders!.at = id; w.raiders!.wait = 1; w.raiders!.next = raiderTarget(w);
}

// ---- the squadron's missions ----
const base = (w: War, id: SystemId, title: string) => ({
  id: `war-${id}`, number: w.turn, title, summary: '', stakes: '', intro: '', difficulty: 2 as const, seed: (w.rng % 9973) + w.turn,
  outcome: { win: { flags: [], text: '' }, loss: { flags: [], text: '' } } as CampaignMission['outcome'], hulls: ['kestrel', 'kestrel', 'javelin', 'anvil'],
});
export function strikeMission(w: War, id: SystemId): CampaignMission {
  const enemy = w.systems[id].alert >= 2 ? ['wasp', 'wasp', 'wasp'] : ['wasp', 'wasp'];
  return strike({ ...base(w, id, `Silence ${SYSTEMS[id].name}`), enemy, target: { hull: 'bulwark', name: 'Relay Ship' },
    briefing: [`A gunship fitted out as a relay carries every call for help from ${SYSTEMS[id].name}. Destroy it, then the system is on its own.`,
      'Bring everyone home if you can. If a fighter is shot down, they will know who was there.'] });
}
export function defendMission(w: War, id: SystemId): CampaignMission {
  return defend({ ...base(w, id, `Hold ${SYSTEMS[id].name}`), enemy: ['wasp', 'javelin', 'wasp', 'bulwark'], rounds: 8,
    briefing: [`The fleet can't reach ${SYSTEMS[id].name} in time. Hold the raiders off until the end of round 8 and they will turn back.`] });
}
export interface MissionResult { won: boolean; losses: number }
export const missionResult = (s: GameState): MissionResult => ({ won: s.mission?.result === 'win', losses: s.ships.filter((x) => x.owner === 'p1' && x.destroyed && x.fled === undefined).length });

/** b) The squadron went for the relays. A win with losses still cuts them off, but the system knows. */
export function afterStrike(w: War, id: SystemId, r: MissionResult): War {
  return edit(w, (n) => {
    const s = n.systems[id], name = SYSTEMS[id].name;
    s.struck = true;
    if (r.won) s.cut = true;
    raise(n, id, r.won && !r.losses ? -1 : 1);
    note(n, r.won && !r.losses ? `Clean strike: ${name} can't call for help, and doesn't know you're coming.`
      : r.won ? `${name}'s relays are down, but a fighter was lost and the alarm went up.`
        : `The strike on ${name} failed, and it has been warned.`, r.won);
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

export type Purchase = { kind: 'repair'; ship: number } | { kind: 'squadron'; typeId: string } | { kind: 'lancer' } | { kind: 'troops' };
const atHome = (w: War) => w.fleet.at === 'haven';
/** What it costs now, or null if it can't be had here. */
export function price(w: War, p: Purchase): number | null {
  if (!canPlay(w)) return null;
  if (p.kind === 'repair') return w.fleet.ships[p.ship]?.damage && w.systems[w.fleet.at].owner === 'you' ? (atHome(w) ? COST.repairHome : COST.repairAway) : null;
  if (!atHome(w)) return null;
  if (p.kind === 'squadron') return w.fleet.squadrons.length < MAX_SQUADRONS && SQUADRONS[p.typeId]?.faction === 'coalition' ? COST.squadron : null;
  if (p.kind === 'lancer') return w.fleet.ships.length < MAX_SHIPS ? COST.lancer : null;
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
    else if (p.kind === 'lancer') n.fleet.ships.push({ typeId: 'lancer', damage: 0 });
    else n.troops++;
  });
}
export const income = (w: War) => 1 + (w.systems.depot.owner === 'you' ? 2 : 0) + (w.systems.gate.owner === 'you' ? 1 : 0);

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
    if (r.won) { note(n, `Your squadron held ${SYSTEMS[id].name}. The fighters need a turn to rest.`, true); driveBack(n); } else fall(n, id);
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
  w.supplies += income(w);
  w.turn++;
}
