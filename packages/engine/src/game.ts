import { Pose, basePolygon, convexHull, normalizeAngle, polygonDistance, polygonsOverlap, toWorld, vec } from './geometry';
import { edgeSpots, Maneuver, SMALL_TABLE, type Table, tableOf, maneuverFinalPose, maneuverPath, RANGE_BAND, STRAIGHT_UNIT } from './maneuvers';
import { OBSTACLE_RULES, PILOTS, SHIP_TYPES, UPGRADES } from './content';
import { cardDamage, gainIon, ionThreshold, isIonized, upgradeOf, legalTargets, maxRangeBand, measureArc, rangeBetween, resolveAttack, rollAttack, shipPolygon, shipSize, shipType, sufferDamage } from './combat';
import { actionBar, easedManeuver, effectsOf, gainToken, recoverRecurringCharges, runTriggers, statBonus } from './effects';
import { actionAllowed, discardCard, effectiveManeuver, hasCard, newDamageDeck, repairableCards } from './damage';
import { nextFloat } from './rng';
import { allUpgrades, effectiveInitiative, hullOf } from './squad';
import { expirePods, recoverablePods, recoverPod, shipDown } from './rescue';
import { missionRoundEnd, missionScan, startMission, type MissionSetup } from './mission';
import { isSpecialManeuver, rulesOf } from './rules';
import type {
  Ambush,
  ActionChoice, ActionType, Command, Decision, Device, DropChoice, GameState, GreenToken, MissionState, Obstacle, ObstacleKind, Player, PlayerId, ShipState,
} from './types';

/**
 * A pilot, the hull they fly (default: their usual one), where it starts, and bought upgrades. Missions can
 * also rename the ship, change its hull, shields and attack (training drones) and tag it for objectives.
 */
export interface SquadEntry {
  pilotId: string; shipType?: string; pose: Pose; upgrades?: string[];
  name?: string; hull?: number; shields?: number; tags?: string[];
  /** A training ship's primary attack value, in place of its ship type's. */
  attack?: number;
  /** A campaign roster pilot flying this ship: their own initiative and talents, and their roster id. */
  initiative?: number; talents?: string[]; rosterId?: string;
  /** The squadron's airframe this ship is (campaign hangar id): destroyed, it is lost from the hangar. */
  hangarId?: string;
}
export interface GameSetup {
  seed: number;
  players: [Player, Player];
  squads: Record<PlayerId, SquadEntry[]>;
  obstacles?: Obstacle[];
  maxRounds?: number;
  /** The table's size (default 914 x 914). */
  table?: Table;
  /** Play as a mission: its rules, objectives, zones and markers (docs/MISSIONS.md). */
  mission?: MissionSetup;
  /** Escape pods already on the table (a mission's): the mission player's, each with its rounds of life support. */
  pods?: { x: number; y: number; name: string; life: number }[];
}

const clone = <T>(x: T): T => structuredClone(x);
const ship = (s: GameState, id: string) => {
  const r = s.ships.find((x) => x.id === id);
  if (!r) throw new Error(`Unknown ship ${id}`);
  return r;
};

export function createGame(setup: GameSetup): GameState {
  const state: GameState = {
    version: 1, rng: setup.seed | 0, round: 0, maxRounds: setup.maxRounds ?? 12, phase: 'planning',
    players: setup.players, firstPlayer: setup.players[0].id, ships: [], obstacles: setup.obstacles ?? [],
    queue: [], queueIndex: 0, engagementInitiative: null, pending: null, log: [], winner: null, devices: [],
    damageDeck: [], damageDiscard: [],
    ...(setup.table ? { table: { ...setup.table } } : {}),
    ...(setup.mission ? { mission: startMission(setup.mission) } : {}),
  };
  state.damageDeck = newDamageDeck(state); // shuffled with the game's own RNG
  const fielded = new Map<string, number>(); // generic pilots flown more than once get numbered
  for (const p of setup.players) {
    setup.squads[p.id].forEach((e, i) => {
      const n = (fielded.get(e.pilotId) ?? 0) + 1;
      fielded.set(e.pilotId, n);
      state.ships.push(buildShip(e, p.id, `${p.id}-${i}`, n));
    });
  }
  if (state.mission) {
    const reserve = reserveOf(state.mission, setup.squads);
    const enemy = setup.players.find((p) => p.id !== state.mission!.player)!.id;
    if (reserve) Object.assign(state.mission, { reserve, reserveStart: setup.squads[enemy].length });
  }
  if (setup.pods?.length && state.mission) {
    state.pods = setup.pods.map((p, i) => ({ id: `pod-${i + 1}`, shipId: '', name: p.name, owner: state.mission!.player, x: p.x, y: p.y, round: 0, life: p.life, status: 'out' as const }));
    for (const o of state.mission.objectives) if (o.kind === 'recover') o.of = state.pods.length;
  }
  startRound(state);
  missionScan(state); // messages for round 1
  return state;
}

/** A ship as it sets up: the pilot's stats, its hull and upgrades, fresh tokens. `n` numbers repeat generics. */
function buildShip(e: SquadEntry, owner: PlayerId, id: string, n: number): ShipState {
  const pilot = PILOTS[e.pilotId];
  const t = SHIP_TYPES[hullOf(e)];
  // Signature talents come with the pilot; they take talent slots ahead of bought upgrades.
  const ups = allUpgrades({ ...e, upgrades: e.upgrades ?? [] }).map((uid) => UPGRADES[uid]);
  const payload = statBonus(ups.map((u) => u.id), 'deviceCharges');
  const hull = (e.hull ?? t.hull) + ups.reduce((a, u) => a + (u.stats?.hull ?? 0), 0);
  const shields = (e.shields ?? t.shields) + ups.reduce((a, u) => a + (u.stats?.shields ?? 0), 0);
  return {
    id, pilotId: pilot.id, name: e.name ?? (n > 1 ? `${pilot.name} #${n}` : pilot.name), typeId: t.id, owner,
    ...(e.tags?.length ? { tags: [...e.tags] } : {}),
    ...(e.rosterId ? { rosterId: e.rosterId } : {}),
    ...(e.hangarId ? { hangarId: e.hangarId } : {}),
    ...(e.attack !== undefined ? { attack: e.attack } : {}),
    initiative: effectiveInitiative(e), pose: e.pose, hull, shields, maxHull: hull, maxShields: shields,
    upgrades: ups.map((u) => ({ id: u.id, charges: (u.charges ?? 0) + (u.device ? payload : 0) })),
    ability: pilot.ability ? { id: pilot.id, charges: pilot.ability.charges ?? 0 } : null,
    stress: 0, focus: 0, evade: 0, calculate: 0, reinforce: null, disarmed: false, lock: null, jam: 0, ion: 0, turretArc: 'front', crits: [], dial: null, destroyed: false, removed: false,
  };
}

/**
 * What a hold-out mission's enemy sends as reinforcements: its own starting ships, minus the ones objectives
 * are keyed to (tags) and named aces (unique pilots), who don't come back as copies. Only an AI side that
 * fights ('standard'), and only when a survive objective is in play.
 */
function reserveOf(m: MissionState, squads: Record<PlayerId, SquadEntry[]>): SquadEntry[] | undefined {
  const enemy = Object.keys(squads).find((p) => p !== m.player);
  if (!enemy || m.ai[enemy] !== 'standard' || !m.objectives.some((o) => o.kind === 'survive')) return undefined;
  const force = squads[enemy];
  const plain = force.filter((e) => !e.tags?.length);
  const generic = plain.filter((e) => !PILOTS[e.pilotId].unique);
  // A force of only aces still reinforces: with plain call-sign pilots in their ships.
  const pool = generic.length ? generic : plain.map((e) => ({ ...e, pilotId: GENERIC_PILOT[hullOf(e)] ?? e.pilotId, initiative: undefined, talents: undefined }));
  if (!pool.length) return undefined;
  return pool.map(({ tags: _t, name: _n, rosterId: _r, hangarId: _h, ...rest }) => clone(rest));
}

/** A call-sign pilot for each hull, for reinforcements standing in for aces. */
const GENERIC_PILOT: Record<string, string> = Object.fromEntries(
  Object.values(PILOTS).filter((p) => !p.unique).map((p) => [p.ship, p.id]).reverse(),
);

/** How many ships a reinforcement wave brings: two, or one if the enemy started with only two. */
const WAVE_SIZE = 2;

/**
 * Reinforcements (docs/MISSIONS.md): in a mission the player wins by holding out, an enemy cut down to its last
 * ship would leave nothing to hold out against. Run at the end of each round:
 *   - a wave that was announced last round arrives now, at the enemy's home edge ('arrived');
 *   - otherwise, if the enemy is down to its last ship and a wave arriving at the end of the next round would
 *     still have a round left to fight in, the player is warned it is coming ('warned').
 */
export function reinforce(s: GameState): 'warned' | 'arrived' | null {
  const m = s.mission;
  if (!m?.reserve?.length || m.result || m.recovery) return null;
  const survive = m.objectives.flatMap((o) => (o.kind === 'survive' && o.status === 'open' ? [o] : []));
  const enemy = s.players.find((p) => p.id !== m.player)!.id;
  const theirs = s.ships.filter((x) => x.owner === enemy);
  const started = m.reserveStart ?? theirs.length;
  const count = Math.max(1, Math.min(WAVE_SIZE, started - 1));
  if (m.reinforceAt !== undefined) {
    if (s.round < m.reinforceAt) return null;
    delete m.reinforceAt;
    if (!survive.some((o) => s.round < o.rounds)) return null;
    return arrive(s, enemy, count) ? 'arrived' : null;
  }
  // Warn only if the wave, arriving at the end of next round, still gets a round to fight.
  if (!survive.some((o) => s.round + 1 < o.rounds)) return null;
  const alive = theirs.filter((x) => !x.destroyed && !x.removed);
  if (alive.length > 1 || alive.length >= started) return null;
  m.reinforceAt = s.round + 1;
  s.log.push({ type: 'reinforcementsWarning', count, arriveAfter: m.reinforceAt });
  s.log.push({
    type: 'message', title: 'Reinforcements inbound',
    text: `Sensors show ${count === 1 ? 'another raider' : `${count} more raiders`} preparing to launch from the carrier. They arrive at the far edge at the end of round ${m.reinforceAt}.`,
  });
  return 'warned';
}

/** A wave of `count` reinforcements at the enemy's home edge. False if there was no room for any. */
function arrive(s: GameState, enemy: PlayerId, count: number): boolean {
  const m = s.mission!;
  const reserve = m.reserve!;
  // The home edge: where the enemy set up (its ships' starting row and facing).
  const home = reserve[0].pose;
  const arrived: ShipState[] = [];
  for (let k = 0; k < count; k++) {
    const entry = reserve[((m.waves ?? 0) * count + k) % reserve.length];
    const n = (m.reinforcements ?? 0) + 1;
    const sh = buildShip({ ...entry, name: `Reinforcement ${n}` }, enemy, `${enemy}-${s.ships.filter((x) => x.owner === enemy).length}`, 1);
    const pose = arrivalPose(s, sh, home);
    if (!pose) break;
    sh.pose = pose;
    s.ships.push(sh);
    arrived.push(sh);
    m.reinforcements = n;
  }
  if (!arrived.length) return false;
  m.waves = (m.waves ?? 0) + 1;
  s.log.push({ type: 'reinforcements', shipIds: arrived.map((x) => x.id) });
  s.log.push({
    type: 'message', title: 'Enemy reinforcements',
    text: `${arrived.length === 1 ? 'Another raider launches' : `${arrived.length} more raiders launch`} from the carrier at the far edge. Keep holding out.`,
  });
  return true;
}

const FLANK: Record<Ambush['from'], string> = { left: 'off the left flank', right: 'off the right flank', ahead: 'dead ahead' };

/**
 * Ambushes (docs/MISSIONS.md): raiders lying in wait along a long lane. At the end of the round in which the
 * ship they are after gets far enough, they are picked up and announced; a round later they jump in, on the
 * side they were announced from, level with where that ship has got to.
 */
export function ambush(s: GameState): void {
  const m = s.mission;
  if (!m?.ambushes?.length || m.result || m.recovery) return;
  const enemy = s.players.find((p) => p.id !== m.player)!.id, t = tableOf(s);
  for (const a of m.ambushes) {
    if (a.sprung) continue;
    const prey = activeShips(s).find((x) => x.owner === m.player && x.tags?.includes(a.tag));
    if (!prey) continue;
    if (a.arriveAt === undefined) {
      if (a.homeward ? prey.pose.y > a.at : prey.pose.y < a.at) continue;
      a.arriveAt = s.round + 1;
      s.log.push({ type: 'reinforcementsWarning', count: a.enemy.length, arriveAfter: a.arriveAt });
      s.log.push({ type: 'message', title: 'Ambush warning',
        text: `${a.enemy.length === 1 ? 'A raider is' : `${a.enemy.length} raiders are`} powering up in the carrier ${FLANK[a.from]}. ${a.enemy.length === 1 ? 'It launches' : 'They launch'} at the end of round ${a.arriveAt}. Get between ${a.enemy.length === 1 ? 'it' : 'them'} and ${prey.name}.` });
      continue;
    }
    if (s.round < a.arriveAt) continue;
    a.sprung = true;
    const way = a.homeward ? -1 : 1;
    const level = Math.min(t.h - 120, Math.max(120, prey.pose.y + way * 160));
    const arrived: ShipState[] = [];
    for (const e of a.enemy) {
      const sh = buildShip(e, enemy, `${enemy}-${s.ships.filter((x) => x.owner === enemy).length}`, 1);
      const pose = ambushPose(s, sh, a.from, level, prey.pose, way);
      if (!pose) continue;
      sh.pose = pose;
      s.ships.push(sh);
      arrived.push(sh);
    }
    if (arrived.length) s.log.push({ type: 'reinforcements', shipIds: arrived.map((x) => x.id) });
  }
}

/** A free place for an ambusher: along the flank it comes from, or across the lane ahead of its prey. */
function ambushPose(s: GameState, sh: ShipState, from: Ambush['from'], level: number, prey: Pose, way: number): Pose | null {
  const t = tableOf(s);
  for (let row = 0; row < 3; row++) for (const off of [0, 80, -80, 160, -160, 240, -240]) {
    const pose = from === 'ahead'
      ? { x: prey.x + off, y: Math.min(t.h - 60, Math.max(60, prey.y + way * (560 - row * 60))), h: (-way * Math.PI) / 2 }
      : { x: from === 'left' ? 60 + row * 60 : t.w - 60 - row * 60, y: level + off, h: from === 'left' ? 0 : Math.PI };
    const poly = shipPolygon(sh, pose);
    if (!inBounds(poly, t)) continue;
    if (activeShips(s).some((o) => polygonDistance(poly, shipPolygon(o)).d < 30)) continue;
    if (s.obstacles.some((o) => polygonsOverlap(poly, o.polygon))) continue;
    return pose;
  }
  return null;
}

/** A free spot for an arriving ship along the enemy's home edge: on the table, clear of ships and obstacles. */
function arrivalPose(s: GameState, sh: ShipState, home: Pose): Pose | null {
  const xs = edgeSpots(tableOf(s));
  const inward = home.y > tableOf(s).h / 2 ? -1 : 1;
  for (let row = 0; row < 4; row++) {
    const y = home.y + inward * row * 60;
    for (const x of xs) {
      const pose = { x, y, h: home.h };
      const poly = shipPolygon(sh, pose);
      if (!inBounds(poly, tableOf(s))) continue;
      if (activeShips(s).some((o) => polygonDistance(poly, shipPolygon(o)).d < 30)) continue;
      if (s.obstacles.some((o) => polygonsOverlap(poly, o.polygon))) continue;
      return pose;
    }
  }
  return null;
}

/** How many obstacles of each kind a random board gets (generateObstacles). */
export const DEFAULT_OBSTACLE_MIX: Record<ObstacleKind, number> = { asteroid: 3, debris: 2, gas: 1 };

/**
 * A random board: `mix` obstacles of each kind in the middle of the table, kept apart from each other.
 * Asteroids are rocky blobs, debris fields long and thin, gas clouds big and round. Same seed, same board.
 */
export function generateObstacles(seedState: { rng: number }, mix: Partial<Record<ObstacleKind, number>> = DEFAULT_OBSTACLE_MIX, table: Table = SMALL_TABLE): Obstacle[] {
  const shape: Record<ObstacleKind, { r: [number, number]; stretch: [number, number]; points: number; jag: number }> = {
    asteroid: { r: [28, 50], stretch: [1, 1], points: 8, jag: 0.35 },
    debris: { r: [45, 65], stretch: [0.35, 0.5], points: 10, jag: 0.25 },
    gas: { r: [50, 70], stretch: [0.8, 1], points: 12, jag: 0.15 },
  };
  const order = (Object.keys(mix) as ObstacleKind[]).flatMap((k) => Array<ObstacleKind>(mix[k] ?? 0).fill(k));
  const out: (Obstacle & { c: { x: number; y: number }; r: number })[] = [];
  for (const kind of order) {
    const sh = shape[kind];
    for (let tries = 0; tries < 300; tries++) {
      const r = sh.r[0] + nextFloat(seedState) * (sh.r[1] - sh.r[0]);
      const cx = 160 + nextFloat(seedState) * (table.w - 320);
      const cy = 230 + nextFloat(seedState) * (table.h - 460);
      const stretch = sh.stretch[0] + nextFloat(seedState) * (sh.stretch[1] - sh.stretch[0]);
      const turn = nextFloat(seedState) * Math.PI;
      const pts = Array.from({ length: sh.points }, (_, i) => {
        const a = (i / sh.points) * Math.PI * 2 + nextFloat(seedState) * 0.4;
        const rr = r * (1 - sh.jag / 2 + nextFloat(seedState) * sh.jag);
        const lx = Math.cos(a) * rr, ly = Math.sin(a) * rr * stretch;
        return vec(cx + lx * Math.cos(turn) - ly * Math.sin(turn), cy + lx * Math.sin(turn) + ly * Math.cos(turn));
      });
      // Keep a ship's width (and then some) between obstacles so there is always a way through.
      if (out.some((o) => Math.hypot(o.c.x - cx, o.c.y - cy) < o.r + r + 70)) continue;
      out.push({ id: `${kind}-${out.length}`, kind, polygon: convexHull(pts), c: { x: cx, y: cy }, r });
      break;
    }
  }
  return out.map(({ id, kind, polygon }) => ({ id, kind, polygon }));
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export const activeShips = (s: GameState) => s.ships.filter((x) => !x.destroyed);

/** A ship's dial entry as it must fly it now (damage cards can make it harder, upgrades easier). */
export const maneuverFor = (sh: ShipState, dialIndex: number): Maneuver => easedManeuver(sh, effectiveManeuver(sh, shipType(sh).dial[dialIndex]));

/** Whether a ship carries a turret weapon (and so has the Rotate action and a turret arc). */
export const hasTurret = (sh: ShipState) =>
  shipType(sh).primaries.some((w) => w.arc === 'turret') || sh.upgrades.some((u) => UPGRADES[u.id].weapon?.arc === 'turret');

export { ionThreshold, isIonized };

/** An ionized ship's maneuver with its dial on a straight (or a stop): a blue 1-straight. */
export const ION_MANEUVER: Maneuver = { bearing: 'straight', speed: 1, difficulty: 'blue' };

/**
 * The ion maneuver an ionized ship flies instead of its dial: a blue speed-1 move in the direction the dial
 * shows, a bank to that side for anything turning left or right, otherwise a straight.
 */
export function ionManeuverFor(m: Maneuver): Maneuver {
  if (m.bearing.startsWith('reverse')) return ION_MANEUVER;
  if (/Left$/.test(m.bearing)) return { bearing: 'bankLeft', speed: 1, difficulty: 'blue' };
  if (/Right$/.test(m.bearing)) return { bearing: 'bankRight', speed: 1, difficulty: 'blue' };
  return ION_MANEUVER;
}

/** Dial indices a ship may select this round (stressed ships cannot pick red). */
export function legalDial(s: GameState, sh: ShipState): number[] {
  const rules = rulesOf(s);
  return shipType(sh).dial.map((_, i) => {
    const m = maneuverFor(sh, i);
    if (m.difficulty === 'red' && (sh.stress > 0 || !rules.redManeuvers)) return -1;
    if (!rules.specialManeuvers && isSpecialManeuver(m)) return -1;
    return i;
  }).filter((i) => i >= 0);
}

export function inBounds(poly: { x: number; y: number }[], table: Table): boolean {
  return poly.every((p) => p.x >= 0 && p.x <= table.w && p.y >= 0 && p.y <= table.h);
}

function overlapsShips(s: GameState, sh: ShipState, pose: Pose): string[] {
  const poly = shipPolygon(sh, pose);
  return activeShips(s).filter((o) => o.id !== sh.id && polygonsOverlap(poly, shipPolygon(o))).map((o) => o.id);
}
function overlapsObstacles(s: GameState, sh: ShipState, poses: Pose[]): string[] {
  const hit = new Set<string>();
  for (const p of poses) {
    const poly = shipPolygon(sh, p);
    for (const o of s.obstacles) if (polygonsOverlap(poly, o.polygon)) hit.add(o.id);
  }
  return [...hit];
}

/** Resolve a maneuver against the table: bumps, obstacles, fleeing. Pure (does not mutate). */
export function resolveMovement(s: GameState, sh: ShipState, m: Maneuver) {
  const { path, finalRotation } = maneuverPath(sh.pose, shipSize(sh), m);
  const full = { ...path[path.length - 1], h: normalizeAngle(path[path.length - 1].h + finalRotation) };
  let final = full;
  let endIndex = path.length - 1;
  let partial = false;
  let bumped = overlapsShips(s, sh, full);
  if (bumped.length) {
    partial = true;
    endIndex = 0;
    for (let i = path.length - 2; i >= 0; i--) {
      const hit = overlapsShips(s, sh, path[i]);
      if (!hit.length) { endIndex = i; break; }
      bumped = hit;
    }
    final = path[endIndex];
  }
  const travelled = path.slice(0, endIndex + 1);
  const obstacles = overlapsObstacles(s, sh, travelled.concat([final]));
  const fled = !inBounds(shipPolygon(sh, final), tableOf(s));
  const shown = partial ? travelled : path.concat([full]);
  return { path: downsample(shown, 24), final, partial, bumped, obstacles, fled };
}

function downsample<T>(xs: T[], n: number): T[] {
  if (xs.length <= n) return xs;
  return Array.from({ length: n }, (_, i) => xs[Math.round((i / (n - 1)) * (xs.length - 1))]);
}

/**
 * `ionized`: the ship just flew an ion maneuver, which leaves it only the Focus action.
 * `coordinated`: it is acting because another ship coordinated it, so it cannot coordinate in turn.
 */
export function actionOptions(s: GameState, sh: ShipState, ionized = false, coordinated = false): ActionChoice[] {
  const opts: ActionChoice[] = [{ type: 'none' }];
  for (const a of actionBar(sh)) {
    if (!actionAllowed(sh, a.type) || (ionized && a.type !== 'focus')) continue;
    if (a.type === 'focus') opts.push({ type: 'focus' });
    if (a.type === 'evade') opts.push({ type: 'evade' });
    if (a.type === 'calculate') opts.push({ type: 'calculate' });
    if (a.type === 'reinforce') for (const side of ['front', 'rear'] as const) if (sh.reinforce !== side) opts.push({ type: 'reinforce', side });
    if (a.type === 'reload') for (const u of reloadable(sh)) opts.push({ type: 'reload', upgrade: u.id });
    if (a.type === 'coordinate' && !coordinated) for (const t of coordinateTargets(s, sh)) opts.push({ type: 'coordinate', targetId: t.id });
    if (a.type === 'recover') for (const p of recoverablePods(s, sh)) opts.push({ type: 'recover', podId: p.id });
    if (a.type === 'lock' && !isIonized(sh)) {
      for (const t of activeShips(s)) {
        if (t.owner === sh.owner || sh.lock === t.id) continue;
        const r = rangeBetween(sh, t);
        if (r !== null && r <= maxRangeBand()) opts.push({ type: 'lock', targetId: t.id });
      }
    }
    if (a.type === 'barrelRoll') {
      const size = shipSize(sh);
      const lateral = size + STRAIGHT_UNIT;
      const slide = size / 2 - 10;
      for (const dir of ['left', 'right'] as const) {
        for (const shift of [-1, 0, 1] as const) {
          const to = { ...toWorld(sh.pose, vec(shift * slide, (dir === 'left' ? 1 : -1) * lateral)), h: sh.pose.h };
          const sweep = [sh.pose, to];
          if (!overlapsShips(s, sh, to).length && !overlapsObstacles(s, sh, sweep).length && inBounds(shipPolygon(sh, to), tableOf(s))) {
            opts.push({ type: 'barrelRoll', dir, shift, to });
          }
        }
      }
    }
    if (a.type === 'boost') {
      for (const bearing of ['straight', 'bankLeft', 'bankRight'] as const) {
        const m: Maneuver = { bearing, speed: 1, difficulty: 'white' };
        const { path } = maneuverPath(sh.pose, shipSize(sh), m);
        const to = maneuverFinalPose(sh.pose, shipSize(sh), m);
        if (!overlapsShips(s, sh, to).length && !overlapsObstacles(s, sh, path).length && inBounds(shipPolygon(sh, to), tableOf(s))) {
          opts.push({ type: 'boost', bearing, to });
        }
      }
    }
  }
  // Jam: an enemy at range 1-2 inside one of this ship's firing arcs (a turret's included).
  if (!ionized && actionBar(sh).some((a) => a.type === 'jam') && actionAllowed(sh, 'jam')) {
    for (const t of jamTargets(s, sh)) opts.push({ type: 'jam', targetId: t.id });
  }
  // A turret upgrade adds the Rotate action: turn the turret arc to face another way.
  if (!ionized && hasTurret(sh) && actionAllowed(sh, 'rotateArc')) {
    for (const to of ['front', 'left', 'right', 'rear'] as const) if (to !== sh.turretArc) opts.push({ type: 'rotateArc', to });
  }
  if (!ionized) for (const card of repairOptions(sh)) opts.push({ type: 'repair', card });
  const allowed = rulesOf(s).actions;
  return opts.filter((o) => o.type === 'none' || allowed.includes(o.type));
}

/** Cards the Repair action could fix: repairable ones, or any face-up card with a Patch Droid. */
export const repairOptions = (sh: ShipState) => (statBonus(sh, 'repairAny') > 0 ? [...new Set(sh.crits)] : repairableCards(sh));

/** Charges an upgrade starts the battle with (devices get the ship's bonus, e.g. Payload Expert). */
export const startingCharges = (sh: ShipState, id: string) =>
  (UPGRADES[id].charges ?? 0) + (UPGRADES[id].device ? statBonus(sh, 'deviceCharges') : 0);

/** Missiles, torpedoes and devices the Reload action could recover a charge on (each listed once). */
export function reloadable(sh: ShipState) {
  const seen = new Set<string>();
  return sh.upgrades.filter((u) => {
    const def = UPGRADES[u.id];
    const ordnance = (def.weapon && def.weapon.arc !== 'turret' && def.charges !== undefined) || def.device;
    if (!ordnance || u.charges >= startingCharges(sh, u.id) || seen.has(u.id)) return false;
    seen.add(u.id);
    return true;
  });
}

/** The action-bar entry for an action type, if the ship has one. */
const actionDef = (sh: ShipState, type: ActionChoice['type']) => actionBar(sh).find((x) => x.type === type);

/**
 * The linked action a ship may perform after `done`, as a pending decision, or null. A linked action is
 * allowed even if the first action left the ship stressed (a red first action), but not after an ion maneuver.
 */
function linkedDecision(s: GameState, sh: ShipState, done: ActionChoice): Extract<Decision, { kind: 'action' }> | null {
  // Coordinate hands the turn to the coordinated ship instead; it has no link of its own.
  const link = done.type === 'none' || done.type === 'coordinate' || !rulesOf(s).linkedActions ? undefined : actionDef(sh, done.type)?.linked;
  if (!link || sh.destroyed || !actionAllowed(sh, link.type)) return null;
  const options = actionOptions(s, sh).filter((o) => o.type === link.type);
  if (!options.length) return null;
  return { kind: 'action', playerId: sh.owner, shipId: sh.id, options: [{ type: 'none' }, ...options], linked: { from: done.type as ActionType, red: !!link.red } };
}

/** Range limit of Coordinate. */
export const COORDINATE_RANGE = 2;

/** The actions a coordinated ship may take: what it could do now, except Coordinate (no chains). */
export const coordinatedOptions = (s: GameState, t: ShipState) => actionOptions(s, t, isIonized(t), true);

/** Friendly ships at range 0-2 (more with a Tactical Officer) that could act if coordinated: not stressed, with an action to take. */
export function coordinateTargets(s: GameState, sh: ShipState): ShipState[] {
  return activeShips(s).filter((t) => {
    if (t.owner !== sh.owner || t.id === sh.id || t.stress > 0) return false;
    const r = rangeBetween(sh, t);
    return r !== null && r <= COORDINATE_RANGE + statBonus(sh, 'coordinateRange') && coordinatedOptions(s, t).length > 1;
  });
}

/** The decision for a ship coordinated by `by`: its options (plus none). */
function coordinateDecision(s: GameState, t: ShipState, by: ShipState): Decision {
  const ionized = isIonized(t);
  return { kind: 'action', playerId: t.owner, shipId: t.id, options: coordinatedOptions(s, t), coordinated: { by: by.id }, ...(ionized ? { ionized } : {}) };
}

/** Hide information a given player should not see (opponent dials, RNG state). */
export function viewFor(s: GameState, playerId: PlayerId): GameState {
  const v = clone(s);
  v.rng = 0;
  v.damageDeck.sort(); // contents are public, order is not
  // Opponents' dials stay hidden in every phase: each one becomes public only when its ship moves (the
  // `dialRevealed` event), and ships later in the activation order have not revealed theirs yet. A dial an
  // upgrade of this player's peeked at (Intelligence Agent) stays visible to them.
  for (const sh of v.ships) if (sh.owner !== playerId && !sh.dialSeenBy?.includes(playerId)) sh.dial = null;
  return v;
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

export function apply(prev: GameState, cmd: Command): GameState {
  const s = applyRules(prev, cmd);
  missionScan(s); // a mission moves on from what just happened
  return s;
}

function applyRules(prev: GameState, cmd: Command): GameState {
  // Events are immutable once logged, so the log is shared structurally, not deep-cloned.
  const s = clone({ ...prev, log: [] as GameState['log'] });
  s.log = prev.log.slice();
  const d = s.pending;
  if (!d) throw new Error('Game is not waiting for input');

  if (cmd.type === 'setDials') {
    if (d.kind !== 'planning' || !d.waitingOn.includes(cmd.playerId)) throw new Error('Not expecting dials from this player');
    for (const sh of activeShips(s).filter((x) => x.owner === cmd.playerId)) {
      const idx = cmd.dials[sh.id];
      if (idx === undefined || !legalDial(s, sh).includes(idx)) throw new Error(`Illegal dial for ${sh.id}`);
      sh.dial = idx;
    }
    d.waitingOn = d.waitingOn.filter((p) => p !== cmd.playerId);
    if (d.waitingOn.length === 0) {
      s.pending = null;
      beginSystem(s);
    }
    return s;
  }

  if (cmd.type === 'drop') {
    if (d.kind !== 'system' || d.playerId !== cmd.playerId) throw new Error('Not expecting a drop');
    if (!d.options.some((o) => JSON.stringify(o) === JSON.stringify(cmd.choice))) throw new Error('Illegal drop');
    if (cmd.choice.type === 'drop') dropDevice(s, ship(s, d.shipId), cmd.choice.upgrade, cmd.choice.pose);
    s.pending = null;
    s.queueIndex++;
    continueSystem(s);
    return s;
  }

  if (cmd.type === 'action') {
    if (d.kind !== 'action' || d.playerId !== cmd.playerId) throw new Error('Not expecting an action');
    const legal = d.options.some((o) => JSON.stringify(o) === JSON.stringify(cmd.choice));
    if (!legal) throw new Error('Illegal action');
    const sh = ship(s, d.shipId);
    performAction(s, sh, cmd.choice, d.linked ? d.linked.red : !!actionDef(sh, cmd.choice.type)?.red, !!d.linked, d.coordinated?.by);
    // What comes next before the activation moves on: the linked action (a coordinated ship gets its link
    // too), or the ship this one just coordinated. Coordinated ships cannot coordinate again.
    const link = d.linked || d.ionized ? null : linkedDecision(s, sh, cmd.choice);
    let next: Decision | null = link && d.coordinated ? { ...link, coordinated: d.coordinated } : link;
    if (!next && cmd.choice.type === 'coordinate') next = coordinateDecision(s, ship(s, cmd.choice.targetId), sh);
    s.pending = next;
    if (s.pending) return s;
    s.queueIndex++;
    continueActivation(s);
    return s;
  }

  if (cmd.type === 'attack') {
    if (d.kind !== 'attack' || d.playerId !== cmd.playerId) throw new Error('Not expecting an attack');
    const attacker = ship(s, d.shipId);
    let bonus: Decision | null = null;
    if (cmd.targetId !== null) {
      const want = cmd.weapon && cmd.weapon !== 'primary' ? cmd.weapon : undefined;
      const t = d.targets.find((x) => x.targetId === cmd.targetId && (x.weapon ?? undefined) === want);
      if (!t) throw new Error('Illegal target');
      const defender = ship(s, t.targetId);
      if (d.bonus) s.log.push({ type: 'upgrade', shipId: attacker.id, upgrade: d.bonus.source, what: 'used' });
      const mark = s.log.length;
      const r = resolveAttack(s, attacker, defender, t);
      const cards = s.log.splice(mark); // damage cards the shot dealt are logged after the shot itself
      s.log.push({ type: 'attack', attackerId: attacker.id, defenderId: defender.id, arc: t.arc, range: t.range, obstructed: t.obstructed, ...r }, ...cards);
      if (defender.hull <= 0) destroy(s, defender);
      if (!d.bonus && r.shieldDamage + r.hullDamage === 0) bonus = bonusAttack(s, attacker, t.weapon ?? 'primary');
    }
    s.pending = bonus;
    if (bonus) return s;
    s.queueIndex++;
    continueEngagement(s);
    return s;
  }
  throw new Error('Unknown command');
}

/**
 * A bonus attack after a miss (Second Gunner): the attacker may fire a different weapon through its turret
 * arc, at any target it has. Null if it has no such effect or no such shot.
 */
function bonusAttack(s: GameState, sh: ShipState, used: string): Decision | null {
  const fx = effectsOf(sh, 'bonusAttack')[0];
  if (!fx || sh.destroyed) return null;
  const targets = legalTargets(s, sh).filter((t) => t.turret && (t.weapon ?? 'primary') !== used);
  return targets.length ? { kind: 'attack', playerId: sh.owner, shipId: sh.id, targets, bonus: { source: fx.source.id } } : null;
}

function destroy(s: GameState, sh: ShipState) {
  if (sh.destroyed) return;
  sh.destroyed = true;
  sh.lock = null;
  for (const o of s.ships) if (o.lock === sh.id) o.lock = null;
  s.log.push({ type: 'destroyed', shipId: sh.id });
  shipDown(s, sh); // a campaign pilot ejects
}

function initiativeOrder(s: GameState, ascending: boolean): string[] {
  return [...activeShips(s)]
    .sort((a, b) => {
      if (a.initiative !== b.initiative) return ascending ? a.initiative - b.initiative : b.initiative - a.initiative;
      const fa = a.owner === s.firstPlayer ? 0 : 1, fb = b.owner === s.firstPlayer ? 0 : 1;
      return fa - fb || a.id.localeCompare(b.id);
    })
    .map((x) => x.id);
}

function startRound(s: GameState) {
  s.round++;
  s.phase = 'planning';
  s.log.push({ type: 'roundStart', round: s.round }, { type: 'phase', phase: 'planning' });
  for (const sh of s.ships) { sh.dial = null; delete sh.dialSeenBy; }
  const waiting = s.players.map((p) => p.id).filter((p) => activeShips(s).some((x) => x.owner === p));
  s.pending = { kind: 'planning', waitingOn: waiting };
}

// ---------------------------------------------------------------------------
// System phase: ships with bombs or mines may drop one (lowest initiative first).
// ---------------------------------------------------------------------------

/** Device tokens are about the size of the real ones; drops use the 1-straight template. */
export const DEVICE_SIZE = 30;
export const devicePolygon = (d: { pose: Pose }) => basePolygon(d.pose, DEVICE_SIZE);

/** Where a dropped device lands: one straight template (40 mm) behind the ship's rear edge. */
export function dropPose(sh: ShipState): Pose {
  const back = shipSize(sh) / 2 + STRAIGHT_UNIT + DEVICE_SIZE / 2;
  return { x: sh.pose.x - Math.cos(sh.pose.h) * back, y: sh.pose.y - Math.sin(sh.pose.h) * back, h: sh.pose.h };
}

/** The drops a ship may make now: each loaded device, if its token would land on the table. */
export function dropOptions(s: GameState, sh: ShipState): DropChoice[] {
  const opts: DropChoice[] = [{ type: 'none' }];
  const pose = dropPose(sh);
  if (!inBounds(devicePolygon({ pose }), tableOf(s))) return opts;
  const seen = new Set<string>();
  for (const u of sh.upgrades) {
    if (!UPGRADES[u.id].device || u.charges <= 0 || seen.has(u.id)) continue;
    seen.add(u.id);
    opts.push({ type: 'drop', upgrade: u.id, pose });
  }
  return opts;
}

function beginSystem(s: GameState) {
  s.phase = 'system';
  s.log.push({ type: 'phase', phase: 'system' });
  s.queue = initiativeOrder(s, true);
  s.queueIndex = 0;
  continueSystem(s);
}

function continueSystem(s: GameState) {
  while (s.queueIndex < s.queue.length) {
    const sh = ship(s, s.queue[s.queueIndex]);
    const options = sh.destroyed ? [] : dropOptions(s, sh);
    if (options.length > 1) {
      s.pending = { kind: 'system', playerId: sh.owner, shipId: sh.id, options };
      return;
    }
    s.queueIndex++;
  }
  beginActivation(s);
}

function dropDevice(s: GameState, sh: ShipState, upgrade: string, pose: Pose) {
  const u = upgradeOf(sh, upgrade);
  if (!u) return;
  u.charges--;
  const device: Device = { id: `dev-${s.round}-${s.devices.length}-${sh.id}`, upgrade, owner: sh.owner, kind: UPGRADES[upgrade].device!.kind, pose };
  s.devices.push(device);
  s.log.push({ type: 'deviceDropped', shipId: sh.id, device });
}

/** Ships within range 0-1 of a device token. */
const inBlast = (s: GameState, d: Device) =>
  activeShips(s).filter((x) => polygonDistance(devicePolygon(d), shipPolygon(x)).d <= RANGE_BAND);

/** Set a device off against `victims`; it leaves the table. Damage cards it deals are logged after it. */
function detonate(s: GameState, d: Device, victims: ShipState[]) {
  s.devices = s.devices.filter((x) => x.id !== d.id);
  const effect = UPGRADES[d.upgrade].device!.effect;
  const mark = s.log.length;
  const hits = victims.map((v) => {
    if (effect === 'ion') { gainIon(s, v, 3); return { shipId: v.id, shieldDamage: 0, hullDamage: 0, ion: 3 }; }
    if (effect === 'proton') return { shipId: v.id, ...sufferDamage(s, v, 0, 1) };
    const roll = rollAttack(s, 2);
    return { shipId: v.id, ...sufferDamage(s, v, roll.filter((f) => f === 'hit').length, roll.filter((f) => f === 'crit').length), roll };
  });
  const cards = s.log.splice(mark);
  s.log.push({ type: 'deviceDetonated', device: d, ships: hits }, ...cards);
  for (const v of victims) if (v.hull <= 0) destroy(s, v);
}

/** Mines a ship touches anywhere along `poses` detonate on it. */
function triggerMines(s: GameState, sh: ShipState, poses: Pose[]) {
  for (const d of s.devices.filter((x) => x.kind === 'mine')) {
    if (sh.destroyed) return;
    if (poses.some((p) => polygonsOverlap(shipPolygon(sh, p), devicePolygon(d)))) detonate(s, d, [sh]);
  }
}

function beginActivation(s: GameState) {
  s.phase = 'activation';
  s.log.push({ type: 'phase', phase: 'activation' });
  peekDials(s);
  s.queue = initiativeOrder(s, true);
  s.queueIndex = 0;
  continueActivation(s);
}

/**
 * Start of the Activation phase: ships with a dial-peeking upgrade (Intelligence Agent) see the dial of the
 * nearest enemy in reach. The dial stays visible to their player (viewFor) for the rest of the round.
 */
function peekDials(s: GameState) {
  for (const sh of activeShips(s)) {
    for (const fx of effectsOf(sh, 'peekDial')) {
      const near = activeShips(s)
        .filter((t) => t.owner !== sh.owner && t.dial !== null && !t.dialSeenBy?.includes(sh.owner))
        .map((t) => ({ t, d: polygonDistance(shipPolygon(sh), shipPolygon(t)).d, r: rangeBetween(sh, t) }))
        .filter((x) => x.r !== null && x.r <= fx.effect.range)
        .sort((a, b) => a.d - b.d || a.t.id.localeCompare(b.t.id))[0];
      if (!near) continue;
      (near.t.dialSeenBy ??= []).push(sh.owner);
      s.log.push({ type: 'dialPeeked', shipId: sh.id, targetId: near.t.id, upgrade: fx.source.id });
    }
  }
}

function continueActivation(s: GameState) {
  while (s.queueIndex < s.queue.length) {
    const sh = ship(s, s.queue[s.queueIndex]);
    if (sh.destroyed || sh.dial === null) { s.queueIndex++; continue; }
    const ionized = isIonized(sh);
    const m = ionized ? ionManeuverFor(maneuverFor(sh, sh.dial)) : maneuverFor(sh, sh.dial);
    if (ionized) {
      sh.ion = 0;
      s.log.push({ type: 'info', text: `${sh.name} is ionized and drifts 1 ${m.bearing === 'straight' ? 'straight' : m.bearing === 'bankLeft' ? 'bank left' : 'bank right'}.` });
    }
    s.log.push({ type: 'dialRevealed', shipId: sh.id, maneuver: m });
    const mv = resolveMovement(s, sh, m);
    sh.pose = mv.final;
    s.log.push({ type: 'moved', shipId: sh.id, path: mv.path, final: mv.final, partial: mv.partial, bumped: mv.bumped, obstacles: mv.obstacles, fled: mv.fled });

    if (m.difficulty === 'red') { sh.stress++; s.log.push({ type: 'stress', shipId: sh.id, delta: 1 }); }
    if (m.difficulty === 'red' && !mv.partial) afterRedManeuver(s, sh);
    if (m.difficulty === 'blue' && sh.stress > 0) { sh.stress--; s.log.push({ type: 'stress', shipId: sh.id, delta: -1 }); }
    // House rule: colliding with a ship costs stress on top of the lost action, so pilots keep their distance.
    if (mv.partial && mv.bumped.length) { sh.stress += BUMP_STRESS; s.log.push({ type: 'stress', shipId: sh.id, delta: BUMP_STRESS }); }

    if (mv.fled) {
      // In a mission, flying off the table is a retreat: the ship leaves the battle (out of play like a
      // destroyed one) but the campaign counts it as home, not lost.
      if (s.mission) sh.fled = s.round;
      s.log.push({ type: 'info', text: s.mission ? `${sh.name} retreated from the battle.` : `${sh.name} fled the battlefield.` });
      destroy(s, sh);
      s.queueIndex++;
      continue;
    }
    for (const oid of mv.obstacles) obstacleContact(s, sh, s.obstacles.find((o) => o.id === oid)!);
    afterManeuver(s, sh, m, mv.obstacles.length > 0, ionized);
    triggerMines(s, sh, [...mv.path, mv.final]);
    if (sh.hull <= 0 || sh.destroyed) { destroy(s, sh); s.queueIndex++; continue; }

    const skip = statBonus(sh, 'keepActionOnObstacle') <= 0 && mv.obstacles.some((oid) => OBSTACLE_RULES[s.obstacles.find((o) => o.id === oid)!.kind].skipAction);
    const canAct = !mv.partial && !skip && sh.stress === 0;
    if (canAct) {
      const options = actionOptions(s, sh, ionized);
      if (options.length > 1) {
        s.pending = { kind: 'action', playerId: sh.owner, shipId: sh.id, options, ...(ionized ? { ionized } : {}) };
        return;
      }
    }
    s.queueIndex++;
  }
  // End of the Activation phase: every bomb on the table goes off.
  for (const d of s.devices.filter((x) => x.kind === 'bomb')) detonate(s, d, inBlast(s, d));
  beginEngagement(s);
}

/**
 * A ship moved through or onto an obstacle: stress first, then 1 attack die and what it deals (OBSTACLE_RULES).
 * Damage cards it deals are logged after the obstacle event.
 */
function obstacleContact(s: GameState, sh: ShipState, o: Obstacle) {
  const rule = OBSTACLE_RULES[o.kind];
  if (rule.stress) sh.stress += rule.stress;
  const [face] = rollAttack(s, 1);
  const ev: Extract<GameState['log'][number], { type: 'obstacleHit' }> = {
    type: 'obstacleHit', shipId: sh.id, obstacleId: o.id, kind: o.kind, result: face, shieldDamage: 0, hullDamage: 0,
    ...(rule.stress ? { stress: rule.stress } : {}),
  };
  s.log.push(ev);
  const hit = rule.hitOn.includes(face) ? 1 : 0, crit = rule.critOn.includes(face) ? 1 : 0;
  if (hit || crit) Object.assign(ev, sufferDamage(s, sh, hit, crit));
  if (rule.ionOn.includes(face)) { ev.ion = 1; gainIon(s, sh, 1); }
}

/** Effects that reward fully executing a red maneuver (Elusive, Hotshot). */
function afterRedManeuver(s: GameState, sh: ShipState) {
  runTriggers(s, sh, 'redManeuverExecuted');
}

/** Damage cards that react to the maneuver a ship just flew. */
function afterManeuver(s: GameState, sh: ShipState, m: Maneuver, touchedObstacle: boolean, ionManeuver: boolean) {
  if (touchedObstacle && hasCard(sh, 'stunnedPilot')) {
    const ev: Extract<GameState['log'][number], { type: 'damageCard' }> = { type: 'damageCard', shipId: sh.id, card: 'stunnedPilot', what: 'triggered' };
    s.log.push(ev);
    cardDamage(s, sh, ev, 1);
  }
  if (m.bearing !== 'straight' && hasCard(sh, 'looseStabilizer')) {
    const ev: Extract<GameState['log'][number], { type: 'damageCard' }> = { type: 'damageCard', shipId: sh.id, card: 'looseStabilizer', what: 'triggered' };
    s.log.push(ev);
    discardCard(s, sh, 'looseStabilizer');
    cardDamage(s, sh, ev, 1);
    s.log.push({ type: 'damageCard', shipId: sh.id, card: 'looseStabilizer', what: 'discarded' });
  }
  if (ionManeuver && hasCard(sh, 'disabledPowerRegulator')) {
    discardCard(s, sh, 'disabledPowerRegulator');
    s.log.push({ type: 'damageCard', shipId: sh.id, card: 'disabledPowerRegulator', what: 'discarded' });
  }
}

/** House rule: stress a ship gains when its maneuver ends in a bump. */
export const BUMP_STRESS = 1;

/** Range limit of the Jam action (inside one of the jammer's firing arcs). Signal Jammer adds 1. */
export const JAM_RANGE = 2;
export const jamRange = (sh: ShipState) => JAM_RANGE + statBonus(sh, 'jamRange');

/** Enemies this ship could jam: at range 1-2 (1-3 with Signal Jammer) inside any of its firing arcs, turret included. */
export function jamTargets(s: GameState, sh: ShipState): ShipState[] {
  return activeShips(s).filter((t) => t.owner !== sh.owner && shipType(sh).primaries.some((w) => {
    const m = measureArc(s, sh, t, w.arc === 'turret' ? sh.turretArc : w.arc);
    return m !== null && m.range <= jamRange(sh);
  }));
}

/**
 * Jam: the target loses its Focus token, else Evade, Calculate, Reinforce, else the lock it holds. With none
 * of those it takes a jam token instead (at most one), which cancels the next token it would gain.
 */
function jam(s: GameState, from: ShipState, t: ShipState) {
  let effect: GreenToken | 'lock' | 'jammed';
  if (t.focus > 0) { t.focus--; effect = 'focus'; }
  else if (t.evade > 0) { t.evade--; effect = 'evade'; }
  else if (t.calculate > 0) { t.calculate--; effect = 'calculate'; }
  else if (t.reinforce) { t.reinforce = null; effect = 'reinforce'; }
  else if (t.lock) { t.lock = null; effect = 'lock'; }
  else { t.jam = 1; effect = 'jammed'; }
  s.log.push({ type: 'jam', shipId: from.id, targetId: t.id, effect });
}

/** `red`: the action costs a stress (a red action, or a red linked action). */
function performAction(s: GameState, sh: ShipState, a: ActionChoice, red: boolean, linked = false, coordinatedBy?: string) {
  if (a.type === 'none') return;
  if (a.type === 'lock') sh.lock = a.targetId;
  if (a.type === 'barrelRoll' || a.type === 'boost') { const from = sh.pose; sh.pose = a.to; triggerMines(s, sh, [from, a.to]); }
  if (a.type === 'rotateArc') sh.turretArc = a.to;
  if (a.type === 'reload') { const u = sh.upgrades.find((x) => x.id === a.upgrade)!; u.charges++; sh.disarmed = true; }
  s.log.push({ type: 'action', shipId: sh.id, action: a, ...(linked ? { linked } : {}), ...(coordinatedBy ? { coordinatedBy } : {}) });
  if (a.type === 'focus' || a.type === 'evade' || a.type === 'calculate') gainToken(s, sh, a.type);
  if (a.type === 'reinforce') gainToken(s, sh, 'reinforce', a.side);
  if (a.type === 'jam') jam(s, sh, s.ships.find((x) => x.id === a.targetId)!);
  if (a.type === 'recover') recoverPod(s, sh, a.podId);
  if (a.type === 'repair') {
    discardCard(s, sh, a.card);
    s.log.push({ type: 'damageCard', shipId: sh.id, card: a.card, what: 'repaired' });
  }
  if (red) { sh.stress++; s.log.push({ type: 'stress', shipId: sh.id, delta: 1 }); }
  runTriggers(s, sh, 'actionPerformed', { action: a.type });
  if (hasCard(sh, 'woundedPilot')) {
    const [roll] = rollAttack(s, 1);
    const hurt = roll === 'hit' || roll === 'crit';
    if (hurt) sh.stress++;
    s.log.push({ type: 'damageCard', shipId: sh.id, card: 'woundedPilot', what: 'triggered', roll, stress: hurt ? 1 : 0 });
  }
}

/** Damage cards that act just before a ship engages. */
function beforeEngage(s: GameState, sh: ShipState) {
  if (hasCard(sh, 'consoleFire')) {
    const [roll] = rollAttack(s, 1);
    const ev: Extract<GameState['log'][number], { type: 'damageCard' }> = { type: 'damageCard', shipId: sh.id, card: 'consoleFire', what: 'triggered', roll };
    s.log.push(ev);
    if (roll === 'hit') cardDamage(s, sh, ev, 1);
  }
  if (hasCard(sh, 'disabledPowerRegulator')) {
    s.log.push({ type: 'damageCard', shipId: sh.id, card: 'disabledPowerRegulator', what: 'triggered', ion: 1 });
    gainIon(s, sh, 1);
  }
  if (sh.hull <= 0) destroy(s, sh);
}

function beginEngagement(s: GameState) {
  s.phase = 'engagement';
  s.log.push({ type: 'phase', phase: 'engagement' });
  for (const x of s.ships) if (x.destroyed) x.removed = true;
  s.queue = initiativeOrder(s, false);
  s.queueIndex = 0;
  s.engagementInitiative = null;
  continueEngagement(s);
}

function continueEngagement(s: GameState) {
  while (s.queueIndex < s.queue.length) {
    const sh = ship(s, s.queue[s.queueIndex]);
    if (s.engagementInitiative !== null && sh.initiative !== s.engagementInitiative) {
      // Initiative step finished: ships destroyed during it are now removed.
      for (const x of s.ships) if (x.destroyed) x.removed = true;
    }
    s.engagementInitiative = sh.initiative;
    // A ship destroyed earlier in this same initiative step still fires (simultaneous fire).
    if (sh.removed) { s.queueIndex++; continue; }
    if (!sh.destroyed) beforeEngage(s, sh);
    const targets = legalTargets(s, sh);
    if (targets.length) {
      s.pending = { kind: 'attack', playerId: sh.owner, shipId: sh.id, targets };
      return;
    }
    s.queueIndex++;
  }
  endPhase(s);
}

function endPhase(s: GameState) {
  s.phase = 'end';
  s.log.push({ type: 'phase', phase: 'end' });
  for (const sh of s.ships) {
    if (sh.destroyed) sh.removed = true;
    if (!sh.destroyed) { runTriggers(s, sh, 'endPhase'); recoverRecurringCharges(s, sh); }
    sh.focus = 0;
    sh.evade = 0;
    sh.calculate = 0;
    sh.reinforce = null;
    sh.disarmed = false;
    sh.jam = 0;
  }
  s.engagementInitiative = null;
  if (s.mission) {
    expirePods(s); // escape pods whose life support ran out
    // A mission ends on its objectives (or its last round), not on the last player standing.
    if (!missionRoundEnd(s)) { reinforce(s); ambush(s); startRound(s); }
    return;
  }
  const alive = s.players.filter((p) => activeShips(s).some((x) => x.owner === p.id));
  if (alive.length <= 1 || s.round >= s.maxRounds) {
    s.phase = 'over';
    if (alive.length === 1) s.winner = alive[0].id;
    else if (alive.length === 0) s.winner = 'draw';
    else {
      const score = (p: PlayerId) => activeShips(s).filter((x) => x.owner === p).reduce((a, x) => a + x.hull + x.shields, 0);
      const [a, b] = s.players.map((p) => score(p.id));
      s.winner = a === b ? 'draw' : a > b ? s.players[0].id : s.players[1].id;
    }
    s.pending = null;
    s.log.push({ type: 'gameOver', winner: s.winner });
    return;
  }
  startRound(s);
}

export function pendingFor(s: GameState, playerId: PlayerId): Decision | null {
  const d = s.pending;
  if (!d) return null;
  if (d.kind === 'planning') return d.waitingOn.includes(playerId) ? d : null;
  return d.playerId === playerId ? d : null;
}

/** A standard skirmish: the two placeholder squads facing each other across a random board. */
export function quickSkirmish(seed: number): GameState {
  const obstacles = generateObstacles({ rng: seed ^ 0x5eed });
  const h1 = Math.PI / 2, h2 = -Math.PI / 2;
  return createGame({
    seed,
    players: [
      { id: 'p1', name: 'Coalition', faction: 'coalition' },
      { id: 'p2', name: 'Syndicate', faction: 'syndicate' },
    ],
    squads: {
      p1: [
        { pilotId: 'mara-venn', pose: { x: 220, y: 70, h: h1 } },
        { pilotId: 'tobin-reyes', pose: { x: 377, y: 70, h: h1 } },
        { pilotId: 'bram-holloway', pose: { x: 537, y: 70, h: h1 } },
        { pilotId: 'ilse-kord', pose: { x: 694, y: 70, h: h1 } },
      ],
      p2: [
        { pilotId: 'syl-ketch', pose: { x: 220, y: 844, h: h2 } },
        { pilotId: 'drav-okono', pose: { x: 377, y: 834, h: h2 } },
        { pilotId: 'rook-twelve', pose: { x: 537, y: 844, h: h2 } },
        { pilotId: 'grunt-seven', pose: { x: 694, y: 844, h: h2 } },
      ],
    },
    obstacles,
  });
}
