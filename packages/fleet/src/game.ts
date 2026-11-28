// The fleet battle: setup, the round's phases and `apply`. Same contract as the squadron engine: the state is
// plain JSON (the RNG is one integer in it), `apply` is pure and throws on illegal commands, `pending` says
// what input is needed and from whom, and `log` is what clients animate.
import { nextInt } from '@xw/core';
import { DEPLOY_DEPTH, FACES, FLEET_SHIPS, MAX_ROUNDS, TABLE, topSpeed } from './content';
import { accuracies, attackOptions, checkSpends, resolveDefense, rollPool, spendableTokens } from './combat';
import { applyRepairs, canBank, dialsNeeded, hasToken, navigateAllowance, repairCost, repairPoints, repairTokenPoints } from './commands';
import { defOf, onTable, shipsOverlap, toolPath } from './geometry';
import type { Table, Command, FleetCommand, FleetSetup, FleetShip, FleetState, PlayerId, Zone } from './types';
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
  const gap = Math.min(340, table.w / (count + 0.5));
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
    types.forEach((typeId, i) => {
      const def = FLEET_SHIPS[typeId];
      if (!def) throw new Error(`no fleet ship ${typeId}`);
      const same = types.filter((t) => t === typeId).length;
      const n = types.slice(0, i + 1).filter((t) => t === typeId).length;
      ships.push({
        id: `${p.id}-${i}`, typeId, owner: p.id, name: same > 1 ? `${def.name} ${n}` : def.name,
        pose: poses[i], speed: Math.min(setup.speed ?? 2, topSpeed(def)), damage: 0,
        shields: Object.fromEntries(ZONES.map((z) => [z, def.zones[z].shields])) as Record<Zone, number>,
        tokens: def.defense.map((kind) => ({ kind, state: 'ready' as const })),
        dials: [], commandTokens: [],
        activated: false, destroyed: false,
      });
    });
  });
  const first = setup.players[0].id;
  const s: FleetState = {
    rng: (setup.seed | 0) || 1, table, round: 1, maxRounds: setup.maxRounds ?? MAX_ROUNDS, phase: 'command',
    players: setup.players, first, turn: first, ships, active: null, attack: null, pending: null,
    log: [{ type: 'round', round: 1 }], result: null,
  };
  commandPhase(s);
  return s;
}

/** The command phase: every player with ships sets dials (simultaneously, hidden). */
function commandPhase(s: FleetState) {
  s.phase = 'command';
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
  for (let speed = Math.max(0, ship.speed - nav.speed); speed <= Math.min(topSpeed(def), ship.speed + nav.speed); speed++) {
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
  if (!Number.isInteger(speed) || speed < 0 || speed > topSpeed(def) || Math.abs(speed - ship.speed) > nav.speed) return false;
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
 * clicks) until it doesn't; the ship it first overlapped is reported. A ship that ends off the table is lost.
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

function destroy(s: FleetState, ship: FleetShip) {
  if (ship.destroyed) return;
  ship.destroyed = true;
  s.log.push({ type: 'destroyed', shipId: ship.id });
}

function damageHull(s: FleetState, ship: FleetShip, n: number) {
  ship.damage += n;
  if (ship.damage >= defOf(ship).hull) destroy(s, ship);
}

/** Points a ship gives its enemy: all of them destroyed, half (rounded down) once it has lost half its hull. */
export function pointsScored(sh: FleetShip): number {
  const def = defOf(sh);
  if (sh.destroyed) return def.points;
  return sh.damage * 2 >= def.hull ? Math.floor(def.points / 2) : 0;
}

/** Fleet points scored by each player (house rule: badly damaged ships count half). */
export function scores(s: FleetState): Record<PlayerId, number> {
  const out: Record<PlayerId, number> = {};
  for (const p of s.players) out[p.id] = s.ships.filter((sh) => sh.owner !== p.id).reduce((a, sh) => a + pointsScored(sh), 0);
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
  s.result = { winner, score };
  s.log.push({ type: 'over', winner, score });
}

const gameOver = (s: FleetState) => s.players.some((p) => !liveShips(s, p.id).length);

/** After an activation: the other player activates next if they can, else this one; else the round ends. */
function nextTurn(s: FleetState) {
  if (gameOver(s)) return finish(s);
  const ready = (id: PlayerId) => liveShips(s, id).some((sh) => !sh.activated);
  const other = opponentOf(s, s.turn);
  if (ready(other)) s.turn = other;
  else if (!ready(s.turn)) {
    // Status phase: exhausted defense tokens are readied.
    for (const sh of s.ships) for (const t of sh.tokens) if (t.state === 'exhausted') t.state = 'ready';
    if (s.round >= s.maxRounds) return finish(s);
    s.round++;
    for (const sh of s.ships) sh.activated = false;
    s.log.push({ type: 'round', round: s.round });
    return commandPhase(s);
  }
  s.pending = { kind: 'activate', player: s.turn };
}

/** After the reveal: repair if there are points to spend, then attacks. */
function afterReveal(s: FleetState) {
  const ship = shipById(s, s.active!.shipId);
  const points = s.active!.dial === 'repair' ? repairPoints(ship) : 0;
  const tokenPoints = hasToken(ship, 'repair') ? repairTokenPoints(ship) : 0;
  if (points || tokenPoints) s.pending = { kind: 'repair', player: ship.owner, shipId: ship.id, points, tokenPoints };
  else afterAttack(s);
}

/** After an attack roll: a Concentrate Fire token may reroll a die, then accuracies lock tokens. */
function afterRoll(s: FleetState) {
  const atk = s.attack!;
  const ship = shipById(s, atk.attacker);
  if (hasToken(ship, 'concentrate') && !s.active!.concentrateToken) { s.pending = { kind: 'reroll', player: ship.owner }; return; }
  locksStep(s);
}

function locksStep(s: FleetState) {
  const atk = s.attack!;
  const ship = shipById(s, atk.attacker);
  const def = shipById(s, atk.defender);
  const lockable = def.tokens.filter((t) => t.state !== 'discarded').length;
  const count = Math.min(accuracies(atk.dice), lockable);
  if (count) s.pending = { kind: 'locks', player: ship.owner, count };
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
  const def = shipById(s, atk.defender);
  if (spendableTokens(def, atk).length) s.pending = { kind: 'defend', player: def.owner, shipId: def.id };
  else dealDamage(s, []);
}

function dealDamage(s: FleetState, spend: Parameters<typeof resolveDefense>[2]) {
  const atk = s.attack!;
  const def = shipById(s, atk.defender);
  checkSpends(def, atk, spend);
  const r = resolveDefense(def, atk, spend, (c) => FACES[c][nextInt(s, FACES[c].length)]);
  for (const sp of r.spent) {
    const t = def.tokens[sp.token];
    t.state = t.state === 'ready' ? 'exhausted' : 'discarded';
  }
  for (const z of ZONES) def.shields[z] -= r.shields[z] ?? 0;
  s.log.push({ type: 'damage', attacker: atk.attacker, defender: def.id, zone: atk.zone, spent: r.spent, dice: r.dice, total: r.total, shields: r.shields, hull: r.hull });
  if (r.hull) damageHull(s, def, r.hull);
  s.active!.fired.push(atk.from);
  s.attack = null;
  if (gameOver(s)) return finish(s);
  afterAttack(s);
}

export function apply(state: FleetState, cmd: FleetCommand): FleetState {
  const p = state.pending;
  if (!p) throw new Error('the battle is over');
  if (p.kind === 'commands' ? !p.players.includes(cmd.player) : cmd.player !== p.player) throw new Error('not your turn');
  const s: FleetState = structuredClone(state);
  switch (cmd.type) {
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
      afterAttack(s);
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
      const opt = attackOptions(s, ship).find((o) => o.from === cmd.from && o.target === cmd.target && o.zone === cmd.zone);
      if (!opt) throw new Error('that attack is not possible');
      const pool = { ...opt.pool };
      if (cmd.concentrate) {
        if (s.active!.dial !== 'concentrate' || s.active!.concentrateDial) throw new Error('no Concentrate Fire dial to spend');
        if (!pool[cmd.concentrate]) throw new Error('Concentrate Fire adds a die of a colour already in the pool');
        pool[cmd.concentrate]!++;
        s.active!.concentrateDial = true;
      }
      const dice = rollPool(s, pool);
      s.attack = { attacker: ship.id, from: opt.from, defender: opt.target, zone: opt.zone, range: opt.range, obstructed: opt.obstructed, dice, locked: [] };
      s.log.push({ type: 'attack', attacker: ship.id, from: opt.from, defender: opt.target, zone: opt.zone, range: opt.range, obstructed: opt.obstructed, dice, ...(cmd.concentrate ? { concentrate: cmd.concentrate } : {}) });
      afterRoll(s);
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
      const def = shipById(s, atk.defender);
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
      if (mv.offTable) destroy(s, ship);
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
  return { ...s, rng: 0, ships: s.ships.map((sh) => (sh.owner === player ? sh : { ...sh, dials: sh.dials.map(() => 'hidden' as const) })) };
}
