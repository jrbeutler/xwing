// The fleet battle: setup, the round's phases and `apply`. Same contract as the squadron engine: the state is
// plain JSON (the RNG is one integer in it), `apply` is pure and throws on illegal commands, `pending` says
// what input is needed and from whom, and `log` is what clients animate.
import { nextInt } from '@xw/core';
import { DEPLOY_DEPTH, FACES, FLEET_SHIPS, MAX_ROUNDS, TABLE, topSpeed } from './content';
import { accuracies, attackOptions, checkSpends, resolveDefense, refireBlanks, rollPool, spendableTokens } from './combat';
import { applyRepairs, canBank, dialsNeeded, hasToken, navigateAllowance, repairCost, repairPoints, repairTokenPoints } from './commands';
import { fleetEffects, maxShields, shipHull, shipPoints, spendUse, squadronValue } from './effects';
import { COMMANDERS, FLEET_UPGRADES, refitProblem } from './gear';
import { defOf, onTable, shipsOverlap, toolPath } from './geometry';
import {
  commandableSquadrons, displaceSquadrons, engagedBy, hasKeyword, headingTo, isEngaged, legalSquadronMove, liveSquadrons,
  sqDefOf, squadronAttackOptions, squadronById, squadronDeployPoses, squadronHull,
} from './squadrons';
import { SQUADRONS } from './content';
import { dealCards, discardCard, faceUp, shipTopSpeed, shuffledDeck } from './damage';
import { canDeployAt, generateObstacles, nearestDeploySpot, obstaclesUnder } from './obstacles';
import type { Table, Command, FleetCommand, FleetSetup, FleetShip, FleetSquadron, FleetState, PlayerId, Zone } from './types';
import { COMMANDS, ZONES } from './types';

export const opponentOf = (s: Pick<FleetState, 'players'>, id: PlayerId) => s.players.find((p) => p.id !== id)!.id;
export const liveShips = (s: FleetState, owner?: PlayerId) => s.ships.filter((sh) => !sh.destroyed && (owner === undefined || sh.owner === owner));
export const shipById = (s: FleetState, id: string) => {
  const sh = s.ships.find((x) => x.id === id);
  if (!sh) throw new Error(`no ship ${id}`);
  return sh;
};

/** Where a player's ships start: spread along their home edge, facing the enemy. */
export function deployPoses(count: number, home: 'near' | 'far', table: Table = TABLE) {
  const gap = Math.min(560, table.w / (count + 0.5));
  return Array.from({ length: count }, (_, i) => {
    const x = table.w / 2 + (i - (count - 1) / 2) * gap;
    return home === 'near' ? { x, y: DEPLOY_DEPTH, h: Math.PI / 2 } : { x: table.w - x, y: table.h - DEPLOY_DEPTH, h: -Math.PI / 2 };
  });
}

export function createFleetGame(setup: FleetSetup): FleetState {
  if (setup.players.length !== 2) throw new Error('a fleet battle needs two players');
  const ships: FleetShip[] = [];
  const table = setup.table ?? { w: TABLE.w, h: TABLE.h };
  setup.players.forEach((p, pi) => {
    const types = setup.fleets[p.id] ?? [];
    const poses = deployPoses(types.length, pi === 0 ? 'near' : 'far', table);
    const lead = setup.commanders?.[p.id] ?? null;
    if (lead && COMMANDERS[lead.id]?.faction !== p.faction) throw new Error(`${lead.id} can't command this fleet`);
    if (lead && !types[lead.ship]) throw new Error('the commander needs a flagship');
    types.forEach((typeId, i) => {
      const def = FLEET_SHIPS[typeId];
      if (!def) throw new Error(`no fleet ship ${typeId}`);
      const same = types.filter((t) => t === typeId).length;
      const n = types.slice(0, i + 1).filter((t) => t === typeId).length;
      const fitted = setup.upgrades?.[p.id]?.[i] ?? [];
      const problem = refitProblem(typeId, fitted);
      if (problem) throw new Error(problem);
      const ship: FleetShip = {
        id: `${p.id}-${i}`, typeId, owner: p.id, name: same > 1 ? `${def.name} ${n}` : def.name,
        pose: poses[i], speed: Math.min(setup.speed ?? 2, topSpeed(def)), damage: 0,
        shields: { front: 0, left: 0, right: 0, rear: 0 },
        tokens: def.defense.map((kind) => ({ kind, state: 'ready' as const })),
        dials: [], commandTokens: [], cards: [],
        upgrades: fitted.map((id) => ({ id, ...(FLEET_UPGRADES[id].uses ? { uses: FLEET_UPGRADES[id].uses } : {}) })),
        commander: lead?.id ?? null, flagship: lead?.ship === i,
        activated: false, destroyed: false,
      };
      for (const z of ZONES) ship.shields[z] = maxShields(ship, z);
      for (const e of fleetEffects(ship, 'startToken')) if (canBank(ship, e.effect.command)) ship.commandTokens.push(e.effect.command);
      ships.push(ship);
    });
  });
  const squadrons: FleetSquadron[] = [];
  setup.players.forEach((p, pi) => {
    const types = setup.squadrons?.[p.id] ?? [];
    const poses = squadronDeployPoses(types.length, pi === 0 ? 'near' : 'far', table);
    types.forEach((typeId, i) => {
      const def = SQUADRONS[typeId];
      if (!def) throw new Error(`no squadron ${typeId}`);
      const same = types.filter((t) => t === typeId).length;
      const n = types.slice(0, i + 1).filter((t) => t === typeId).length;
      const leader = setup.leaders?.[p.id]?.[i];
      squadrons.push({
        id: `${p.id}-s${i}`, typeId, owner: p.id, name: same > 1 ? `${def.name} ${n}` : def.name, pose: poses[i], damage: 0,
        tokens: def.defense.map((kind) => ({ kind, state: 'ready' as const })), activated: false, destroyed: false, ...(leader ? { leader } : {}),
      });
    });
  });
  const first = setup.players[0].id;
  const s: FleetState = {
    rng: (setup.seed | 0) || 1, table, round: 1, maxRounds: setup.maxRounds ?? MAX_ROUNDS, phase: 'command',
    players: setup.players, first, turn: first, ships, squadrons, activeSquadron: null, squadronTurn: null, squadronOrder: null,
    obstacles: [], undeployed: [], deck: [], active: null, attack: null, pending: null,
    log: [{ type: 'round', round: 1 }], result: null,
  };
  s.deck = shuffledDeck(s);
  // Damage from an earlier battle: face-down cards, dealt before anything happens.
  for (const p of setup.players) ships.filter((x) => x.owner === p.id).forEach((ship, i) => {
    const n = Math.min(setup.damage?.[p.id]?.[i] ?? 0, shipHull(ship) - 1);
    for (let k = 0; k < n; k++) { ship.cards.push({ id: s.deck.pop()!, faceUp: false }); ship.damage++; }
  });
  if (setup.obstacles === true) s.obstacles = generateObstacles(s, table);
  else if (Array.isArray(setup.obstacles)) s.obstacles = structuredClone(setup.obstacles);
  if (setup.deploy) {
    // Players alternate, one unit at a time: ships first, then squadrons.
    const lists = s.players.map((p) => [...ships.filter((x) => x.owner === p.id), ...squadrons.filter((x) => x.owner === p.id)].map((x) => x.id));
    const lead = s.players.findIndex((p) => p.id === setup.deployFirst);
    if (lead >= 0) s.undeployed.push(...lists[lead], ...lists[1 - lead]);
    else for (let i = 0; i < Math.max(...lists.map((l) => l.length)); i++) for (const l of lists) if (l[i]) s.undeployed.push(l[i]);
    s.phase = 'deploy';
    deployNext(s);
  } else commandPhase(s);
  return s;
}

const unitOf = (s: FleetState, id: string): FleetShip | FleetSquadron => s.ships.find((x) => x.id === id) ?? squadronById(s, id);

function deployNext(s: FleetState) {
  const id = s.undeployed[0];
  if (id) s.pending = { kind: 'deploy', player: unitOf(s, id).owner, unitId: id };
  else commandPhase(s);
}

function placeUnit(s: FleetState, id: string, x: number, y: number, speed?: number) {
  const u = unitOf(s, id);
  u.pose = { x, y, h: u.pose.h };
  if ('shields' in u && speed !== undefined) u.speed = speed;
  s.undeployed = s.undeployed.filter((x2) => x2 !== id);
  s.log.push({ type: 'deployed', unitId: id, pose: { ...u.pose }, ...('shields' in u ? { speed: u.speed } : {}) });
}

/** A ship ended its move on obstacles: asteroids deal a card, debris 2 damage (shields first), a station repairs. */
function obstacleEffects(s: FleetState, ship: FleetShip) {
  for (const o of obstaclesUnder(s, ship)) {
    if (ship.destroyed) return;
    s.log.push({ type: 'obstacle', shipId: ship.id, obstacleId: o.id, kind: o.kind });
    if (o.kind === 'asteroid') damageHull(s, ship, 1);
    else if (o.kind === 'debris') {
      const zone = ZONES.reduce((a, z) => (ship.shields[z] > ship.shields[a] ? z : a), 'front' as Zone);
      const absorbed = Math.min(2, ship.shields[zone]);
      ship.shields[zone] -= absorbed;
      if (absorbed < 2) damageHull(s, ship, 2 - absorbed);
    } else if (ship.damage > 0) discardCard(ship);
    else {
      const zone = neediestZone(ship);
      if (ship.shields[zone] < maxShields(ship, zone)) ship.shields[zone]++;
    }
  }
}

/** The zone that has lost the most shields. */
const neediestZone = (ship: FleetShip) =>
  ZONES.reduce((a, z) => (maxShields(ship, z) - ship.shields[z] > maxShields(ship, a) - ship.shields[a] ? z : a), 'front' as Zone);

/** Gear that acts by itself: `on` says when, `zone` the hull zone it's about (else the neediest). */
function runTriggers(s: FleetState, ship: FleetShip, on: 'round' | 'zoneDown', at?: Zone) {
  for (const a of fleetEffects(ship, 'trigger')) {
    if (a.effect.on !== on) continue;
    const op = a.effect.do;
    if (op.op === 'shield') {
      const zone = at ?? neediestZone(ship);
      const n = Math.min(op.n, maxShields(ship, zone) - ship.shields[zone]);
      if (n <= 0) continue;
      ship.shields[zone] += n;
      s.log.push({ type: 'gear', shipId: ship.id, source: a.source, did: 'shield', zone, n });
    } else {
      if (!canBank(ship, op.command)) continue;
      ship.commandTokens.push(op.command);
      s.log.push({ type: 'gear', shipId: ship.id, source: a.source, did: 'token', command: op.command });
    }
    spendUse(a);
  }
}

/** The command phase: every player with ships sets dials (simultaneously, hidden). */
function commandPhase(s: FleetState) {
  s.phase = 'command';
  for (const sh of liveShips(s)) runTriggers(s, sh, 'round');
  const players = s.players.map((p) => p.id).filter((id) => liveShips(s, id).some((sh) => dialsNeeded(sh) > 0));
  if (players.length) s.pending = { kind: 'commands', players };
  else shipPhase(s);
}

function shipPhase(s: FleetState) {
  s.phase = 'ship';
  s.turn = s.first;
  if (!liveShips(s, s.turn).length) s.turn = opponentOf(s, s.first);
  s.pending = { kind: 'activate', player: s.turn };
}

/** What Navigate gives a maneuver: speed change allowed, and whether one joint may turn an extra click. */
export interface Nav { speed: number; yaw: boolean }
/** The most clicks a joint can ever take (the Navigate dial can't push a joint past this). */
export const MAX_CLICKS = 2;

/**
 * The maneuvers a ship may fly: its current speed (within `nav.speed` of it), every allowed click per joint,
 * and with `nav.yaw` one joint turning a click more than the chart allows.
 */
export function maneuverOptions(ship: FleetShip, nav: Nav = { speed: 0, yaw: false }): { speed: number; clicks: number[] }[] {
  const def = defOf(ship);
  const out: { speed: number; clicks: number[] }[] = [];
  for (let speed = Math.max(0, ship.speed - nav.speed); speed <= Math.min(shipTopSpeed(ship), ship.speed + nav.speed); speed++) {
    if (speed === 0) { out.push({ speed, clicks: [] }); continue; }
    const chart = def.speedChart[speed - 1];
    const walk = (j: number, cur: number[], bonusUsed: boolean) => {
      if (j === speed) { out.push({ speed, clicks: cur }); return; }
      for (let c = -chart[j]; c <= chart[j]; c++) walk(j + 1, [...cur, c], bonusUsed);
      if (nav.yaw && !bonusUsed && chart[j] < MAX_CLICKS) for (const c of [-chart[j] - 1, chart[j] + 1]) walk(j + 1, [...cur, c], true);
    };
    walk(0, [], false);
  }
  return out;
}

export function legalManeuver(ship: FleetShip, speed: number, clicks: number[], nav: Nav = { speed: 0, yaw: false }): boolean {
  const def = defOf(ship);
  if (!Number.isInteger(speed) || speed < 0 || speed > shipTopSpeed(ship) || Math.abs(speed - ship.speed) > nav.speed) return false;
  if (clicks.length !== speed) return false;
  let extra = 0;
  for (let j = 0; j < speed; j++) {
    const c = clicks[j], max = def.speedChart[speed - 1][j];
    if (!Number.isInteger(c)) return false;
    if (Math.abs(c) <= max) continue;
    if (!nav.yaw || Math.abs(c) !== max + 1 || Math.abs(c) > MAX_CLICKS) return false;
    extra++;
  }
  return extra <= 1;
}

export interface Movement {
  final: Pose;
  path: Pose[];
  /** Speeds taken off because the final position overlapped a ship. */
  shortened: number;
  /** The ship it overlapped (both take a damage), if any. */
  collided: string | null;
  offTable: boolean;
}
type Pose = FleetShip['pose'];

/**
 * Where a maneuver ends. If the ship would overlap another, the tool is shortened a speed at a time (same
 * clicks) until it doesn't; the ship it first overlapped is reported. A ship that ends outside the field retreats.
 */
export function resolveManeuver(s: FleetState, ship: FleetShip, clicks: number[]): Movement {
  const others = liveShips(s).filter((o) => o.id !== ship.id);
  let collided: string | null = null;
  for (let k = clicks.length; k >= 0; k--) {
    const { final, path } = toolPath(ship, ship.pose, clicks.slice(0, k));
    const hit = others.find((o) => shipsOverlap(ship, final, o, o.pose));
    if (hit && k > 0) { collided ??= hit.id; continue; }
    if (hit) collided ??= hit.id; // even speed 0 overlaps: stays put (can only happen if placed overlapping)
    return { final, path, shortened: clicks.length - k, collided, offTable: !onTable(ship, final, s.table) };
  }
  throw new Error('unreachable');
}

function destroy(s: FleetState, ship: FleetShip | FleetSquadron) {
  if (ship.destroyed) return;
  ship.destroyed = true;
  s.log.push({ type: 'destroyed', shipId: ship.id });
  loseCommander(s, ship);
}

/** A ship leaves the field of battle: it's out of the fight, with its commander if it's the flagship. */
function retreat(s: FleetState, ship: FleetShip) {
  if (ship.destroyed) return;
  ship.destroyed = ship.retreated = true;
  s.log.push({ type: 'retreated', shipId: ship.id });
  loseCommander(s, ship);
}

function loseCommander(s: FleetState, ship: FleetShip | FleetSquadron) {
  // The flagship takes its commander with it: the rest of the fleet fights on without them.
  if ('shields' in ship && ship.flagship && ship.commander) {
    for (const o of s.ships) if (o.owner === ship.owner && o.id !== ship.id) o.commander = null;
    s.log.push({ type: 'commanderLost', player: ship.owner, commander: ship.commander });
  }
}

/** Hull damage: squadrons just count it; ships take damage cards (the first face up after a critical hit). */
function damageHull(s: FleetState, ship: FleetShip | FleetSquadron, n: number, crit = false, zone?: Zone) {
  if ('shields' in ship) dealCards(s, ship, n, crit, zone);
  else ship.damage += n;
  const hull = 'shields' in ship ? shipHull(ship) : squadronHull(ship);
  if (ship.damage >= hull) destroy(s, ship);
}

/** Points a ship gives its enemy: all of them destroyed, half (rounded down) once it has lost half its hull. Squadrons: only destroyed. */
export function pointsScored(sh: FleetShip | FleetSquadron): number {
  if (!('shields' in sh)) return sh.destroyed ? sqDefOf(sh).points : 0;
  if (sh.retreated) return Math.floor(shipPoints(sh) / 2);
  if (sh.destroyed) return shipPoints(sh);
  return sh.damage * 2 >= shipHull(sh) ? Math.floor(shipPoints(sh) / 2) : 0;
}

/** Fleet points scored by each player (house rule: badly damaged ships count half). */
export function scores(s: FleetState): Record<PlayerId, number> {
  const out: Record<PlayerId, number> = {};
  for (const p of s.players) {
    out[p.id] = [...s.ships, ...s.squadrons].filter((sh) => sh.owner !== p.id).reduce((a, sh) => a + pointsScored(sh), 0);
  }
  return out;
}

function finish(s: FleetState) {
  const score = scores(s);
  const [a, b] = s.players.map((p) => p.id);
  const winner = score[a] === score[b] ? null : score[a] > score[b] ? a : b;
  s.phase = 'over';
  s.pending = null;
  s.active = null;
  s.attack = null;
  s.activeSquadron = null;
  s.squadronTurn = null;
  s.squadronOrder = null;
  s.result = { winner, score };
  s.log.push({ type: 'over', winner, score });
}

/** A battle ends when a player has no ships left (squadrons alone don't keep a fleet in the fight). */
const gameOver = (s: FleetState) => s.players.some((p) => !liveShips(s, p.id).length);

/** After an activation: the other player activates next if they can, else this one; else the squadron phase. */
function nextTurn(s: FleetState) {
  if (gameOver(s)) return finish(s);
  const ready = (id: PlayerId) => liveShips(s, id).some((sh) => !sh.activated);
  const other = opponentOf(s, s.turn);
  if (ready(other)) s.turn = other;
  else if (!ready(s.turn)) return squadronPhase(s);
  s.pending = { kind: 'activate', player: s.turn };
}

/** The squadron phase: players take turns activating two squadrons each (the first player starts). */
function squadronPhase(s: FleetState) {
  const ready = (id: PlayerId) => liveSquadrons(s, id).filter((q) => !q.activated).length;
  if (!s.players.some((p) => ready(p.id))) return statusPhase(s);
  if (s.phase !== 'squadron') {
    s.phase = 'squadron';
    s.log.push({ type: 'squadronPhase' });
    const start = ready(s.first) ? s.first : opponentOf(s, s.first);
    s.squadronTurn = { player: start, left: Math.min(2, ready(start)) };
  }
  s.pending = { kind: 'squadronActivate', player: s.squadronTurn!.player, left: s.squadronTurn!.left };
}

/** After a squadron-phase activation: this player's second squadron, else the other player's turn, else the round ends. */
function nextSquadronTurn(s: FleetState) {
  if (gameOver(s)) return finish(s);
  const ready = (id: PlayerId) => liveSquadrons(s, id).filter((q) => !q.activated).length;
  const t = s.squadronTurn!;
  const other = opponentOf(s, t.player);
  if (t.left > 0 && ready(t.player)) t.left = Math.min(t.left, ready(t.player));
  else if (ready(other)) s.squadronTurn = { player: other, left: Math.min(2, ready(other)) };
  else if (ready(t.player)) s.squadronTurn = { player: t.player, left: Math.min(2, ready(t.player)) };
  else return statusPhase(s);
  s.pending = { kind: 'squadronActivate', player: s.squadronTurn!.player, left: s.squadronTurn!.left };
}

/** Status phase: exhausted defense tokens are readied; the next round begins (or the battle ends). */
function statusPhase(s: FleetState) {
  s.squadronTurn = null;
  // Hull fires burn: one more damage each, then they're out.
  for (const sh of liveShips(s)) {
    for (const c of sh.cards.filter((x) => x.faceUp && x.id === 'fire')) {
      c.faceUp = false;
      s.log.push({ type: 'fire', shipId: sh.id });
      damageHull(s, sh, 1);
      if (sh.destroyed) break;
    }
  }
  if (gameOver(s)) return finish(s);
  for (const sh of [...s.ships, ...s.squadrons]) for (const t of sh.tokens) if (t.state === 'exhausted') t.state = 'ready';
  if (s.round >= s.maxRounds) return finish(s);
  s.round++;
  for (const sh of [...s.ships, ...s.squadrons]) sh.activated = false;
  s.log.push({ type: 'round', round: s.round });
  commandPhase(s);
}

/** After the reveal: repair if there are points to spend, then the Squadron order, then attacks. */
function afterReveal(s: FleetState) {
  const ship = shipById(s, s.active!.shipId);
  const points = s.active!.dial === 'repair' ? repairPoints(ship) : 0;
  const tokenPoints = hasToken(ship, 'repair') ? repairTokenPoints(ship) : 0;
  if (points || tokenPoints) s.pending = { kind: 'repair', player: ship.owner, shipId: ship.id, points, tokenPoints };
  else afterRepair(s);
}

/** The Squadron order (dial or token): activate nearby squadrons before the ship fires. */
function afterRepair(s: FleetState) {
  const ship = shipById(s, s.active!.shipId);
  const left = s.active!.dial === 'squadron' ? squadronValue(ship) : 0;
  const token = hasToken(ship, 'squadron');
  if ((left || token) && commandableSquadrons(s, ship).length) {
    s.squadronOrder = { shipId: ship.id, left, token };
    s.pending = { kind: 'squadronCommand', player: ship.owner, shipId: ship.id, left, token };
  } else afterAttack(s);
}

/** Back to the Squadron order after one of its squadrons finishes, or on to the ship's attacks. */
function continueOrder(s: FleetState) {
  const o = s.squadronOrder;
  if (!o) return afterAttack(s);
  const ship = shipById(s, o.shipId);
  if ((o.left || o.token) && commandableSquadrons(s, ship).length) {
    s.pending = { kind: 'squadronCommand', player: ship.owner, shipId: ship.id, left: o.left, token: o.token };
  } else {
    s.squadronOrder = null;
    afterAttack(s);
  }
}

/** Start a squadron's activation. */
function startSquadron(s: FleetState, q: FleetSquadron, commandedBy?: string) {
  s.activeSquadron = { id: q.id, moved: false, attacked: false, commanded: !!commandedBy };
  s.log.push({ type: 'squadronActivate', squadronId: q.id, ...(commandedBy ? { commandedBy } : {}) });
  squadronNext(s);
}

/**
 * What the active squadron may still do. In the squadron phase it moves or attacks (Rogue: both); activated by a
 * Squadron order it may do both, in either order. An engaged squadron can't move.
 */
export function squadronCan(s: FleetState, q: FleetSquadron, a: NonNullable<FleetState['activeSquadron']>) {
  const both = a.commanded || hasKeyword(q, 'rogue');
  const canMove = !a.moved && (both || !a.attacked) && !isEngaged(s, q);
  const canAttack = !a.attacked && (both || !a.moved) && squadronAttackOptions(s, q).length > 0;
  return { canMove, canAttack };
}

function squadronNext(s: FleetState) {
  const a = s.activeSquadron!;
  const q = squadronById(s, a.id);
  const { canMove, canAttack } = q.destroyed ? { canMove: false, canAttack: false } : squadronCan(s, q, a);
  if (canMove || canAttack) s.pending = { kind: 'squadron', player: q.owner, squadronId: q.id, canMove, canAttack };
  else endSquadron(s);
}

function endSquadron(s: FleetState) {
  const a = s.activeSquadron!;
  const q = squadronById(s, a.id);
  q.activated = true;
  s.activeSquadron = null;
  if (gameOver(s)) return finish(s);
  if (a.commanded) continueOrder(s);
  else nextSquadronTurn(s);
}

/** After an attack roll: a Concentrate Fire token may reroll a die, then accuracies lock tokens. */
function afterRoll(s: FleetState) {
  const atk = s.attack!;
  const ship = s.ships.find((x) => x.id === atk.attacker);
  if (ship && hasToken(ship, 'concentrate') && !s.active!.concentrateToken) { s.pending = { kind: 'reroll', player: ship.owner }; return; }
  locksStep(s);
}

const unitById = (s: FleetState, id: string): FleetShip | FleetSquadron => s.ships.find((x) => x.id === id) ?? squadronById(s, id);

function locksStep(s: FleetState) {
  const atk = s.attack!;
  const attacker = unitById(s, atk.attacker);
  const def = unitById(s, atk.defender);
  const lockable = def.tokens.filter((t) => t.state !== 'discarded').length;
  // Targeting Glitch: this ship's lock-ons do nothing.
  const glitch = 'cards' in attacker && faceUp(attacker, 'targeting');
  const count = glitch ? 0 : Math.min(accuracies(atk.dice), lockable);
  if (count) s.pending = { kind: 'locks', player: attacker.owner, count };
  else defendStep(s);
}

function spendToken(s: FleetState, ship: FleetShip, c: Command) {
  ship.commandTokens = ship.commandTokens.filter((t) => t !== c);
  s.log.push({ type: 'commandToken', shipId: ship.id, command: c });
}

/** The ship activating chooses attacks until it has fired twice or has none left, then maneuvers. */
function afterAttack(s: FleetState) {
  const a = s.active!;
  const ship = shipById(s, a.shipId);
  s.pending = attackOptions(s, ship).length ? { kind: 'attack', player: ship.owner, shipId: ship.id } : { kind: 'maneuver', player: ship.owner, shipId: ship.id };
}

function defendStep(s: FleetState) {
  const atk = s.attack!;
  const def = unitById(s, atk.defender);
  if (spendableTokens(def, atk).length) s.pending = { kind: 'defend', player: def.owner, shipId: def.id };
  else dealDamage(s, []);
}

function dealDamage(s: FleetState, spend: Parameters<typeof resolveDefense>[2]) {
  const atk = s.attack!;
  const def = unitById(s, atk.defender);
  checkSpends(def, atk, spend);
  const r = resolveDefense(def, atk, spend, (c) => FACES[c][nextInt(s, FACES[c].length)]);
  for (const sp of r.spent) {
    const t = def.tokens[sp.token];
    t.state = t.state === 'ready' ? 'exhausted' : 'discarded';
  }
  if ('shields' in def) for (const z of ZONES) def.shields[z] -= r.shields[z] ?? 0;
  s.log.push({ type: 'damage', attacker: atk.attacker, defender: def.id, zone: atk.zone, spent: r.spent, dice: r.dice, total: r.total, shields: r.shields, hull: r.hull });
  if ('shields' in def && r.containedBy) {
    const doors = fleetEffects(def, 'contain').find((a) => a.source === r.containedBy);
    if (doors) spendUse(doors);
    s.log.push({ type: 'gear', shipId: def.id, source: r.containedBy, did: 'contain' });
  }
  if (r.hull) damageHull(s, def, r.hull, !!r.crit, atk.zone ?? undefined);
  if ('shields' in def && !def.destroyed && atk.zone) {
    // Any zone this attack emptied, including one that took redirected damage; the attacked zone first.
    for (const z of [atk.zone, ...ZONES.filter((x) => x !== atk.zone)]) if (r.shields[z] && def.shields[z] === 0) runTriggers(s, def, 'zoneDown', z);
  }
  s.attack = null;
  if (gameOver(s)) return finish(s);
  if (atk.from === null) {
    s.activeSquadron!.attacked = true;
    return squadronNext(s);
  }
  s.active!.fired.push(atk.from);
  afterAttack(s);
}

export function apply(state: FleetState, cmd: FleetCommand): FleetState {
  const p = state.pending;
  if (!p) throw new Error('the battle is over');
  if (p.kind === 'commands' ? !p.players.includes(cmd.player) : cmd.player !== p.player) throw new Error('not your turn');
  const s: FleetState = structuredClone(state);
  switch (cmd.type) {
    case 'deploy': {
      if (p.kind !== 'deploy') throw new Error(`expected ${p.kind}`);
      if (cmd.unitId !== p.unitId) throw new Error(`place ${p.unitId} next`);
      const u = unitOf(s, cmd.unitId);
      if (!canDeployAt(s, u, { x: cmd.x, y: cmd.y })) throw new Error('it cannot be placed there');
      if ('shields' in u && cmd.speed !== undefined && (!Number.isInteger(cmd.speed) || cmd.speed < 0 || cmd.speed > shipTopSpeed(u))) throw new Error('no such speed');
      placeUnit(s, u.id, cmd.x, cmd.y, cmd.speed);
      deployNext(s);
      break;
    }
    case 'autoDeploy': {
      if (p.kind !== 'deploy') throw new Error(`expected ${p.kind}`);
      for (const id of s.undeployed.filter((x) => unitOf(s, x).owner === cmd.player)) {
        const u = unitOf(s, id);
        const spot = nearestDeploySpot(s, u, u.pose);
        if (!spot) throw new Error(`no room to place ${u.name}`);
        placeUnit(s, id, spot.x, spot.y);
      }
      deployNext(s);
      break;
    }
    case 'setDials': {
      if (p.kind !== 'commands') throw new Error(`expected ${p.kind}`);
      for (const ship of liveShips(s, cmd.player)) {
        const set = cmd.dials[ship.id] ?? [];
        if (set.length !== dialsNeeded(ship)) throw new Error(`${ship.name} needs ${dialsNeeded(ship)} dials`);
        if (set.some((c) => !COMMANDS.includes(c))) throw new Error('unknown command');
        ship.dials.push(...set);
      }
      s.log.push({ type: 'commands', player: cmd.player });
      const left = p.players.filter((id) => id !== cmd.player);
      if (left.length) s.pending = { kind: 'commands', players: left };
      else shipPhase(s);
      break;
    }
    case 'reveal': {
      if (p.kind !== 'reveal') throw new Error(`expected ${p.kind}`);
      const ship = shipById(s, p.shipId);
      const bank = cmd.bank && canBank(ship, p.command);
      if (cmd.bank && !bank) throw new Error('that dial cannot be banked');
      if (bank) ship.commandTokens.push(p.command);
      else s.active!.dial = p.command;
      s.log.push({ type: 'reveal', shipId: ship.id, command: p.command, banked: bank });
      afterReveal(s);
      break;
    }
    case 'repair': {
      if (p.kind !== 'repair') throw new Error(`expected ${p.kind}`);
      const ship = shipById(s, p.shipId);
      const useToken = cmd.useToken && p.tokenPoints > 0;
      const points = p.points + (useToken ? p.tokenPoints : 0);
      if (repairCost(cmd.actions) > points) throw new Error('not enough engineering points');
      applyRepairs(ship, cmd.actions);
      if (useToken) spendToken(s, ship, 'repair');
      if (cmd.actions.length) s.log.push({ type: 'repair', shipId: ship.id, actions: cmd.actions, points, token: useToken });
      afterRepair(s);
      break;
    }
    case 'reroll': {
      if (p.kind !== 'reroll') throw new Error(`expected ${p.kind}`);
      const atk = s.attack!;
      const ship = shipById(s, atk.attacker);
      if (cmd.die !== null) {
        const d = atk.dice[cmd.die];
        if (!d) throw new Error('no such die');
        const to = FACES[d.color][nextInt(s, FACES[d.color].length)];
        s.log.push({ type: 'reroll', shipId: ship.id, die: cmd.die, from: d.face, to });
        atk.dice[cmd.die] = { ...d, face: to };
        s.active!.concentrateToken = true;
        spendToken(s, ship, 'concentrate');
      }
      locksStep(s);
      break;
    }
    case 'activate': {
      if (p.kind !== 'activate') throw new Error(`expected ${p.kind}`);
      const ship = shipById(s, cmd.shipId);
      if (ship.owner !== cmd.player || ship.destroyed || ship.activated) throw new Error('that ship cannot activate');
      s.active = { shipId: ship.id, fired: [], dial: null, concentrateDial: false, concentrateToken: false };
      s.log.push({ type: 'activate', shipId: ship.id });
      const top = ship.dials.shift();
      if (!top || top === 'hidden') { afterReveal(s); break; }
      if (canBank(ship, top)) s.pending = { kind: 'reveal', player: ship.owner, shipId: ship.id, command: top };
      else {
        // Nothing to decide: a dial that can't be banked is spent.
        s.active.dial = top;
        s.log.push({ type: 'reveal', shipId: ship.id, command: top, banked: false });
        afterReveal(s);
      }
      break;
    }
    case 'attack': {
      if (p.kind !== 'attack') throw new Error(`expected ${p.kind}`);
      const ship = shipById(s, p.shipId);
      const opt = attackOptions(s, ship).find((o) => o.from === cmd.from && o.target === cmd.target && o.zone === (cmd.zone ?? null));
      if (!opt) throw new Error('that attack is not possible');
      const pool = { ...opt.pool };
      if (cmd.concentrate) {
        if (s.active!.dial !== 'concentrate' || s.active!.concentrateDial) throw new Error('no Concentrate Fire dial to spend');
        if (!pool[cmd.concentrate]) throw new Error('Concentrate Fire adds a die of a colour already in the pool');
        pool[cmd.concentrate]!++;
        s.active!.concentrateDial = true;
      }
      const dice = rollPool(s, pool);
      const refired = refireBlanks(s, dice, opt.refires);
      s.attack = { attacker: ship.id, from: opt.from, defender: opt.target, zone: opt.zone, range: opt.range, obstructed: opt.obstructed, dice, locked: [] };
      s.log.push({ type: 'attack', attacker: ship.id, from: opt.from, defender: opt.target, zone: opt.zone, range: opt.range, obstructed: opt.obstructed, dice, ...(cmd.concentrate ? { concentrate: cmd.concentrate } : {}), ...(opt.gear.length ? { gear: opt.gear } : {}), ...(refired ? { refired } : {}) });
      afterRoll(s);
      break;
    }
    case 'commandSquadron': {
      if (p.kind !== 'squadronCommand') throw new Error(`expected ${p.kind}`);
      const o = s.squadronOrder!;
      const ship = shipById(s, o.shipId);
      if (cmd.squadronId === null) { s.squadronOrder = null; afterAttack(s); break; }
      const q = commandableSquadrons(s, ship).find((x) => x.id === cmd.squadronId);
      if (!q) throw new Error('that squadron cannot be ordered');
      if (o.left > 0) o.left--;
      else if (o.token) { o.token = false; spendToken(s, ship, 'squadron'); }
      else throw new Error('no squadrons left to order');
      startSquadron(s, q, ship.id);
      break;
    }
    case 'activateSquadron': {
      if (p.kind !== 'squadronActivate') throw new Error(`expected ${p.kind}`);
      const q = squadronById(s, cmd.squadronId);
      if (q.owner !== cmd.player || q.destroyed || q.activated) throw new Error('that squadron cannot activate');
      s.squadronTurn!.left--;
      startSquadron(s, q);
      break;
    }
    case 'squadronMove': {
      if (p.kind !== 'squadron' || !p.canMove) throw new Error('the squadron cannot move');
      const q = squadronById(s, p.squadronId);
      if (!legalSquadronMove(s, q, cmd.x, cmd.y)) throw new Error('the squadron cannot move there');
      const from = { ...q.pose };
      q.pose = { x: cmd.x, y: cmd.y, h: headingTo(from, { x: cmd.x, y: cmd.y }, from.h) };
      s.log.push({ type: 'squadronMoved', squadronId: q.id, from, to: { ...q.pose } });
      s.activeSquadron!.moved = true;
      squadronNext(s);
      break;
    }
    case 'squadronAttack': {
      if (p.kind !== 'squadron' || !p.canAttack) throw new Error('the squadron cannot attack');
      const q = squadronById(s, p.squadronId);
      const opt = squadronAttackOptions(s, q).find((o) => o.target === cmd.target && o.zone === (cmd.zone ?? null));
      if (!opt) throw new Error('that attack is not possible');
      const dice = rollPool(s, opt.pool);
      // Swarm: against a squadron already engaged with another of ours, a missed shot is fired again.
      if (hasKeyword(q, 'swarm') && opt.zone === null) {
        const target = squadronById(s, opt.target);
        const friends = engagedBy(s, target).filter((e) => e.id !== q.id && e.owner === q.owner);
        const miss = dice.findIndex((d) => d.face === 'blank');
        if (friends.length && miss >= 0) {
          const to = FACES[dice[miss].color][nextInt(s, FACES[dice[miss].color].length)];
          s.log.push({ type: 'swarm', squadronId: q.id, die: miss, from: dice[miss].face, to });
          dice[miss] = { ...dice[miss], face: to };
        }
      }
      const weakCrits = opt.zone !== null && !hasKeyword(q, 'bomber');
      s.attack = { attacker: q.id, from: null, defender: opt.target, zone: opt.zone, range: 'close', obstructed: opt.obstructed, dice, locked: [], ...(weakCrits ? { weakCrits } : {}) };
      s.log.push({ type: 'attack', attacker: q.id, from: null, defender: opt.target, zone: opt.zone, range: 'close', obstructed: opt.obstructed, dice, ...(opt.gear.length ? { gear: opt.gear } : {}) });
      locksStep(s);
      break;
    }
    case 'squadronDone': {
      if (p.kind !== 'squadron') throw new Error(`expected ${p.kind}`);
      endSquadron(s);
      break;
    }
    case 'endAttacks': {
      if (p.kind !== 'attack') throw new Error(`expected ${p.kind}`);
      s.pending = { kind: 'maneuver', player: p.player, shipId: p.shipId };
      break;
    }
    case 'lock': {
      if (p.kind !== 'locks') throw new Error(`expected ${p.kind}`);
      const atk = s.attack!;
      const def = unitById(s, atk.defender);
      const uniq = new Set(cmd.tokens);
      if (uniq.size !== cmd.tokens.length || cmd.tokens.length > p.count) throw new Error('too many locks');
      for (const i of cmd.tokens) if (!def.tokens[i] || def.tokens[i].state === 'discarded') throw new Error(`cannot lock token ${i}`);
      atk.locked = [...cmd.tokens];
      if (cmd.tokens.length) s.log.push({ type: 'locks', defender: def.id, tokens: [...cmd.tokens] });
      defendStep(s);
      break;
    }
    case 'defend': {
      if (p.kind !== 'defend') throw new Error(`expected ${p.kind}`);
      dealDamage(s, cmd.spend);
      break;
    }
    case 'maneuver': {
      if (p.kind !== 'maneuver') throw new Error(`expected ${p.kind}`);
      const ship = shipById(s, p.shipId);
      const useToken = !!cmd.useToken && hasToken(ship, 'navigate');
      if (cmd.useToken && !useToken) throw new Error('no Navigate token');
      if (!legalManeuver(ship, cmd.speed, cmd.clicks, navigateAllowance(s, ship, useToken))) throw new Error('illegal maneuver');
      if (useToken) spendToken(s, ship, 'navigate');
      ship.speed = cmd.speed;
      const mv = resolveManeuver(s, ship, cmd.clicks);
      ship.pose = mv.final;
      s.log.push({ type: 'moved', shipId: ship.id, speed: cmd.speed, clicks: [...cmd.clicks], path: mv.path, final: mv.final, shortened: mv.shortened, offTable: mv.offTable });
      if (mv.collided) {
        const other = shipById(s, mv.collided);
        s.log.push({ type: 'collision', shipId: ship.id, other: other.id });
        damageHull(s, ship, 1);
        damageHull(s, other, 1);
      }
      if (mv.offTable) retreat(s, ship);
      else {
        for (const m of displaceSquadrons(s, ship)) s.log.push({ type: 'squadronMoved', squadronId: m.id, from: m.from, to: m.to });
        if (!ship.destroyed) obstacleEffects(s, ship);
      }
      if (gameOver(s)) { finish(s); break; }
      ship.activated = true;
      s.active = null;
      nextTurn(s);
      break;
    }
  }
  return s;
}

/** What a player may see: everything but the RNG and the opponent's unrevealed dials. */
export function viewFor(s: FleetState, player: PlayerId): FleetState {
  return { ...s, rng: 0, deck: [], ships: s.ships.map((sh) => (sh.owner === player ? sh : { ...sh, dials: sh.dials.map(() => 'hidden' as const) })) };
}
