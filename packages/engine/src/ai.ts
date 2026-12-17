// Baseline AI: one-ply lookahead. Scores each candidate maneuver by the position it produces against
// where the enemies will likely be (it predicts each enemy's maneuver by scoring it from that enemy's seat).
// Fast, beatable, good enough to test rules; later AIs can plug into the same `decide` contract.
import { isMedic, podsOut, POD_LIFE } from './rescue';
import { Pose, fwd } from './geometry';
import { BOARD_SIZE, Maneuver, maneuverFinalPose, maneuverPath } from './maneuvers';
import { attackOdds, clipToArc, hasAmmo, legalTargets, maxRangeBand, measureArc, primaryMaxBand, RANGE_RULES, rangeBand, shipPolygon, shipSize, shipType } from './combat';
import { UPGRADES } from './content';
import { actionOptions, activeShips, coordinatedOptions, ION_MANEUVER, ionManeuverFor, isIonized, devicePolygon, inBounds, legalDial, maneuverFor, pendingFor } from './game';
import type { DamageCardId } from './damage';
import { basePolygon, polygonDistance, polygonsOverlap } from './geometry';
import { nextFloat } from './rng';
import { actionBar, charged, effectsOf } from './effects';
import { inZone, touchesMarker } from './mission';
import { isSpecialManeuver } from './rules';
import type { ActionChoice, ActionType, ArcName, ObstacleKind, Command, DropChoice, GameState, PlayerId, ShipState, TargetInfo } from './types';

/**
 * How much a ship likes having a target at each range band (0 = out of range). Most ships want range 2
 * (the sweet spot, where primaries roll an extra die) and will settle for 3; agile interceptors are happy
 * to dive in to range 1. Range 1 is otherwise a poor place to be: a lost bonus die and a likely bump.
 */
const PREFERS3 = {
  standoff: [0, 10, 30, 24],
  interceptor: [0, 22, 30, 14],
};
/** How dangerous it is to sit in an enemy's arc at each range (worst at the sweet spot). */
const THREAT3 = [0, 20, 30, 15];
/** The same for a four-band rule set (range 1 is short and penalised, range 4 gives the defender a die). */
const PREFERS4 = { standoff: [0, 4, 30, 24, 14], interceptor: [0, 14, 30, 18, 8] };
const THREAT4 = [0, 12, 30, 18, 10];
const tables = () => (RANGE_RULES.edges.length >= 4 ? { PREFERS: PREFERS4, THREAT: THREAT4 } : { PREFERS: PREFERS3, THREAT: THREAT3 });

/**
 * 'fixed': the hand-tuned tables above (primaries only, for the earlier range rules). `almost` is the pull of
 * the band just past the primaries' reach, so a ship far from its target still closes in. 'derived': each ship's tables come from the range
 * rules (bands its primary reaches, their dice modifiers) and from the bands its loaded secondary weapons
 * reach, so the AI follows whatever range rules are in force. Mutable for experiments.
 */
export const RANGE_AI = { mode: 'derived' as 'fixed' | 'derived', secondary: 26, secondaryThreat: 22, almost: 10 };
const atkMod = (b: number) => RANGE_RULES.attack[b] ?? 0;
const defMod = (b: number) => RANGE_RULES.defense[b] ?? 0;
/** Bands where a ship's loaded secondary weapons can fire (front arc or turret). */
function secondaryBands(sh: ShipState): Set<number> {
  const out = new Set<number>();
  for (const u of sh.upgrades) {
    const w = UPGRADES[u.id]?.weapon;
    if (w && hasAmmo(u)) for (let b = w.minRange; b <= w.maxRange; b++) out.add(b);
  }
  return out;
}
/** How much `sh` wants an enemy in its front arc at each band. */
function prefersFor(sh: ShipState, role: keyof typeof PREFERS3): number[] {
  if (RANGE_AI.mode === 'fixed') return tables().PREFERS[role];
  const t = [0];
  for (let b = 1; b <= maxRangeBand(); b++) {
    t[b] = b > primaryMaxBand() ? RANGE_AI.almost * (b === primaryMaxBand() + 1 ? 1 : 0)
      : 22 + 8 * atkMod(b) - 8 * defMod(b) + (b === 1 && role === 'standoff' ? -10 : 0) + (b >= 3 && role === 'interceptor' ? -4 : 0);
  }
  for (const b of secondaryBands(sh)) if (b >= 1) t[b] = Math.max(t[b], RANGE_AI.secondary);
  return t;
}
/** How dangerous it is to sit in `e`'s arc at each band. */
function threatOf(e: ShipState): number[] {
  if (RANGE_AI.mode === 'fixed') return tables().THREAT;
  const t = [0];
  for (let b = 1; b <= maxRangeBand(); b++) t[b] = b > primaryMaxBand() ? 0 : Math.max(0, 20 + 10 * atkMod(b) - 10 * defMod(b));
  for (const b of secondaryBands(e)) if (b >= 1) t[b] = Math.max(t[b], RANGE_AI.secondaryThreat);
  return t;
}

const bandOf = (d: number) => { const b = rangeBand(Math.max(d, 1e-3)); return b ?? 0; };
const roleOf = (sh: ShipState): keyof typeof PREFERS3 => (shipType(sh).agility >= 3 ? 'interceptor' : 'standoff');
const hasTurretPrimary = (sh: ShipState) => shipType(sh).primaries.some((w) => w.arc === 'turret');

/**
 * Value of having `toPoly` as a target from `fromPose`: in the front arc (any direction for a turret
 * primary, which can rotate to bear), scored by range band from `table`.
 */
function arcScore(fromPose: Pose, fromSize: number, toPoly: ReturnType<typeof shipPolygon>, table: number[], anyArc = false): number {
  const clipped = anyArc ? toPoly : clipToArc(fromPose, 'front', toPoly);
  if (clipped.length < 3) return 0;
  return table[bandOf(polygonDistance(basePolygon(fromPose, fromSize), clipped).d)];
}

/** A likely end position for an enemy this round, with its probability. */
export interface Prediction { pose: Pose; w: number }

/** The naive guess: 100 mm straight ahead. Also what a modelled enemy assumes about our ships. */
const straightAhead = (e: ShipState): Prediction[] => {
  const f = fwd(e.pose.h);
  return [{ pose: { x: e.pose.x + f.x * 100, y: e.pose.y + f.y * 100, h: e.pose.h }, w: 1 }];
};

/**
 * How the AI predicts enemy maneuvers. 'modeled': it puts itself in each enemy's seat, scores that enemy's
 * legal maneuvers with scoreManeuver (assuming our ships fly straight ahead), and keeps the `top` best,
 * weighted by exp((score - best) / temperature). 'straight': everyone flies 100 mm straight ahead.
 * Ionized enemies drift a blue 1-straight or 1-bank (which way is hidden); stressed ones cannot pick red maneuvers. Mutable for experiments.
 */
export const PREDICTION = { mode: 'modeled' as 'modeled' | 'straight', top: 3, temperature: 8 };

/** Likely end positions of every enemy of `playerId`, computed once per decision. */
export function predictEnemies(s: GameState, playerId: PlayerId): Map<string, Prediction[]> {
  return new Map(activeShips(s).filter((e) => e.owner !== playerId).map((e) => [e.id, predictShip(s, e)]));
}

function predictShip(s: GameState, e: ShipState): Prediction[] {
  if (PREDICTION.mode === 'straight') return straightAhead(e);
  const size = shipSize(e);
  // Ionized: a blue 1-bank or 1-straight, toward whichever side its hidden dial points; each as likely.
  if (isIonized(e)) {
    const drifts: Maneuver[] = [ION_MANEUVER, { ...ION_MANEUVER, bearing: 'bankLeft' }, { ...ION_MANEUVER, bearing: 'bankRight' }];
    return drifts.map((m) => ({ pose: maneuverFinalPose(e.pose, size, m), w: 1 / 3 }));
  }
  const naive = new Map(activeShips(s).filter((x) => x.owner !== e.owner).map((x) => [x.id, straightAhead(x)]));
  const scored = legalDial(s, e).map((i) => ({ i, sc: scoreManeuver(s, e, i, () => 0, naive) }))
    .filter((x) => x.sc > -1000).sort((a, b) => b.sc - a.sc).slice(0, PREDICTION.top);
  if (!scored.length) return straightAhead(e);
  const raw = scored.map((x) => Math.exp((x.sc - scored[0].sc) / PREDICTION.temperature));
  const total = raw.reduce((a, b) => a + b, 0);
  return scored.map((x, k) => ({ pose: maneuverFinalPose(e.pose, size, maneuverFor(e, x.i)), w: raw[k] / total }));
}

/**
 * How good a maneuver's end position looks. `predictions`: where the enemies will likely be (predictEnemies);
 * without it every enemy is assumed to fly straight ahead.
 */
export function scoreManeuver(s: GameState, sh: ShipState, dialIndex: number, jitter: () => number, predictions?: Map<string, Prediction[]>): number {
  // As damage cards and upgrades make it fly, or the ion maneuver its dial points to if it is ionized.
  const m = isIonized(sh) ? ionManeuverFor(maneuverFor(sh, dialIndex)) : maneuverFor(sh, dialIndex);
  const size = shipSize(sh);
  const pose = maneuverFinalPose(sh.pose, size, m);
  const poly = basePolygon(pose, size);
  if (!inBounds(poly)) return -1000;
  let score = 0;
  // Flying through or onto an obstacle (the rules treat both the same): asteroids cost the action and maybe
  // hull, debris a stress, gas clouds an ion token. Ignores bumps that might stop the ship short of it.
  if (s.obstacles.length) {
    score -= obstacleCost(s, sh.pose, size, m);
    // Don't end nose-up to an obstacle: if every gentle move from there runs into one, next round is a contact too.
    if (ESCAPES.every((next) => obstacleCost(s, pose, size, next) > 0)) score -= OBSTACLE_AVOID.boxedIn;
  }
  if (s.devices.some((d) => d.kind === 'mine' && polygonsOverlap(poly, devicePolygon(d)))) score -= 45;
  const edge = Math.min(pose.x, pose.y, BOARD_SIZE - pose.x, BOARD_SIZE - pose.y);
  if (edge < 80) score -= (80 - edge) * 0.5;
  // Don't end where every move the ship could pick next round runs off the table: it would have to flee.
  if (edge < 200 && cornered(pose, size, legalDial(s, sh).map((i) => maneuverFor(sh, i)))) score -= 300;
  if (isMedic(sh)) return score + medicScore(s, sh, m, pose, poly, predictions) + jitter() * 6;
  const role = roleOf(sh);
  const turret = hasTurretPrimary(sh);
  let nearest = Infinity;
  const prefers = prefersFor(sh, role);
  for (const e of activeShips(s).filter((x) => x.owner !== sh.owner)) {
    const threat = threatOf(e);
    const eSize = shipSize(e);
    // A training ship with a weakened gun (the first lesson's drones) is that much less of a threat.
    const bite = e.attack !== undefined ? Math.max(1, e.attack) / 3 : 1; // a gun of 0 still rolls a die up close
    let gapE = 0;
    // Each likely enemy end position counts by its probability.
    for (const { pose: ep, w } of predictions?.get(e.id) ?? straightAhead(e)) {
      const ePoly = basePolygon(ep, eSize);
      score += w * arcScore(pose, size, ePoly, prefers, turret);
      score -= w * 0.6 * bite * arcScore(ep, eSize, poly, threat, hasTurretPrimary(e));
      const gap = polygonDistance(poly, ePoly).d;
      gapE += w * gap;
      if (gap < 25) score -= w * 30; // about to collide: a bump costs the action and a stress
    }
    nearest = Math.min(nearest, gapE);
  }
  // Keep a distance: range 1 is for interceptors only; beyond range 3, close in.
  const [r1, ...rest] = RANGE_RULES.edges;
  const reachBand = RANGE_AI.mode === 'fixed' ? RANGE_RULES.edges.length : Math.max(primaryMaxBand(), ...secondaryBands(sh));
  const reach = RANGE_AI.mode === 'fixed' ? (rest.length ? rest[rest.length - 1] : r1) : RANGE_RULES.edges[reachBand - 1];
  if (nearest < r1 && (RANGE_AI.mode === 'fixed' || atkMod(1) <= 0)) score -= role === 'interceptor' ? 6 : 22;
  if (nearest > reach && nearest < Infinity) score -= (nearest - reach) * 0.05;
  // Don't fly into friends either.
  for (const f of activeShips(s)) {
    if (f.owner !== sh.owner || f.id === sh.id) continue;
    if (polygonDistance(poly, basePolygon(f.pose, shipSize(f))).d < 15) score -= 25;
  }
  if (m.difficulty === 'red') score -= 8;
  if (m.difficulty === 'blue' && sh.stress > 0) score += 10;
  score += objectivePull(s, sh, m, pose);
  return score + jitter() * 6;
}

/**
 * The medic ship has no guns: it flies to the nearest escape pod (ending within Recover range is best), stays out
 * of enemy arcs, and with no pods out hangs back behind its fighters, clear of range 2 of any enemy.
 */
const MEDIC = { perMm: 0.8, inReach: 200, threat: 0.8, braveWithPods: 0.4, close: 25, hangBack: 0.1, behind: 60, perRound: 140 };
function medicScore(s: GameState, sh: ShipState, m: Maneuver, pose: Pose, poly: ReturnType<typeof basePolygon>, predictions?: Map<string, Prediction[]>): number {
  let v = 0;
  let nearest = Infinity;
  for (const e of activeShips(s).filter((x) => x.owner !== sh.owner && s.mission?.ai[x.owner] !== 'drone')) { // drones never shoot
    for (const { pose: ep, w } of predictions?.get(e.id) ?? straightAhead(e)) {
      v -= w * MEDIC.threat * arcScore(ep, shipSize(e), poly, threatOf(e), hasTurretPrimary(e));
      nearest = Math.min(nearest, polygonDistance(poly, basePolygon(ep, shipSize(e))).d);
    }
  }
  const pods = podsOut(s, sh.owner);
  // With pilots in the water the medic leans on its shields: enemy arcs matter less than getting there.
  if (pods.length) v *= MEDIC.braveWithPods;
  if (pods.length) {
    // The most urgent pod it can still reach in time (about MEDIC.perRound mm a round), else the nearest.
    const far = (p: (typeof pods)[number]) => Math.max(0, Math.hypot(p.x - sh.pose.x, p.y - sh.pose.y) - RANGE_RULES.edges[0]);
    const left = (p: (typeof pods)[number]) => p.round + POD_LIFE - s.round + 1;
    const reachable = pods.filter((p) => far(p) / MEDIC.perRound <= left(p));
    const target = reachable.length
      ? [...reachable].sort((a, b) => left(a) - left(b) || far(a) - far(b))[0]
      : [...pods].sort((a, b) => far(a) - far(b))[0];
    const d = polygonDistance(poly, [{ x: target.x, y: target.y }]).d;
    // In reach, but only worth it if it can still act: a red maneuver (or staying stressed) leaves no Recover.
    const canAct = m.difficulty !== 'red' && (sh.stress === 0 || m.difficulty === 'blue');
    v += d <= RANGE_RULES.edges[0] ? (canAct ? MEDIC.inReach : MEDIC.inReach / 4) : -d * MEDIC.perMm;
    return v;
  }
  if (nearest < RANGE_RULES.edges[1]) v -= MEDIC.close;
  // Hang back: a little behind the middle of its fighters (towards its own edge).
  const friends = activeShips(s).filter((x) => x.owner === sh.owner && x.id !== sh.id && !isMedic(x));
  if (friends.length) {
    const cx = friends.reduce((a, f) => a + f.pose.x, 0) / friends.length, cy = friends.reduce((a, f) => a + f.pose.y, 0) / friends.length;
    const enemies = activeShips(s).filter((x) => x.owner !== sh.owner);
    const ey = enemies.length ? enemies.reduce((a, e) => a + e.pose.y, 0) / enemies.length : cy;
    const back = cy + Math.sign(cy - ey || -1) * MEDIC.behind;
    v -= Math.hypot(pose.x - cx, pose.y - back) * MEDIC.hangBack;
  }
  return v;
}

/** Spacing (mm) of the base positions the AI checks along a maneuver for obstacles: well under any base or obstacle size. */
const PATH_STEP = 8;

/**
 * How much the AI dislikes flying through or onto each kind of obstacle, and (boxedIn) ending where a short
 * straight and both gentle banks would all hit one next round. Heavier than one good firing position (up to 30),
 * so the AI gives up a shot rather than take a contact. In 300 mirrored games against 40/30/22 without the
 * lookahead, these won 183-104 (13 draws) with 0.2 contacts per side per game instead of 4.6. Mutable for experiments.
 */
export const OBSTACLE_AVOID: Record<ObstacleKind | 'boxedIn', number> = { asteroid: 120, debris: 90, gas: 60, boxedIn: 40 };

/** Gentle moves a ship can usually make next round; if all of them hit an obstacle, it is boxed in. */
const ESCAPES: Maneuver[] = [
  { bearing: 'straight', speed: 2, difficulty: 'white' },
  { bearing: 'bankLeft', speed: 2, difficulty: 'white' },
  { bearing: 'bankRight', speed: 2, difficulty: 'white' },
];

/** Whether every one of `moves` from `pose` runs off the table (the ship would have to flee next round). */
const cornered = (pose: Pose, size: number, moves: Maneuver[]) =>
  moves.every((m) => !inBounds(basePolygon(maneuverFinalPose(pose, size, m), size)));

/** Penalty for the obstacles a maneuver from `from` flies through or onto (each counted once, by kind). */
function obstacleCost(s: GameState, from: Pose, size: number, m: Maneuver): number {
  const swept = [...maneuverPath(from, size, m, PATH_STEP).path, maneuverFinalPose(from, size, m)].map((p) => basePolygon(p, size));
  return s.obstacles.reduce((cost, o) => cost + (swept.some((b) => polygonsOverlap(b, o.polygon)) ? OBSTACLE_AVOID[o.kind] : 0), 0);
}

/** How good a shot is (as the attack decision weighs it): expected damage, plus kills and ion tokens. */
const shotWorth = (s: GameState, a: ShipState, d: ShipState, t: TargetInfo) => {
  const o = attackOdds(a, d, t, s);
  return o.expected + o.kill * 3 + o.ion * 0.6;
};
/** The best shot `a` has right now (0 if none), weapons that need a lock included. */
const bestShot = (s: GameState, a: ShipState) =>
  Math.max(0, ...legalTargets(s, a).map((t) => shotWorth(s, a, s.ships.find((x) => x.id === t.targetId)!, t)));

/**
 * Token weights. lockCarry: share of a lock's value counted for later rounds (it lasts until spent).
 * lockBase: rough value of a lock reroll on a typical shot, for an enemy the ship cannot shoot yet.
 * defense: weight of damage prevented against damage dealt. reload: value of a recovered ordnance or bomb
 * charge (paid for by not attacking this round). stress: cost of the stress a red linked action brings.
 * abilityToken: rough value of a token an ability gives after an action (e.g. calculate after a Jam).
 * The rest weigh barrel rolls and boosts (see repositionValue). Mutable for experiments.
 */
export const TOKEN_WEIGHTS = {
  lockCarry: 0.3, lockBase: 0.4, defense: 1, reload: 1.2, stress: 0.5, abilityToken: 0.4,
  // Barrel roll and boost: weight of shots at / threats from enemies that have not moved yet this round, and
  // the costs of a mine on the way, each mm closer than 80 mm to the board edge, and ending boxed in.
  unmoved: 0.5, mine: 1.5, edge: 0.01, boxedIn: 0.6,
};

/** What the ship's own triggered effects (pilot abilities, talents) add to performing `action`: tokens they give. */
export function actionBonus(sh: ShipState, action: ActionChoice['type']): number {
  return effectsOf(sh, 'trigger')
    .filter((a) => a.effect.on === 'actionPerformed' && a.effect.if?.actions?.includes(action as ActionType) && charged(a))
    .reduce((v, a) => v + a.effect.do.filter((op) => op.op === 'gainFocus' || op.op === 'gainCalculate').length * TOKEN_WEIGHTS.abilityToken, 0);
}

/**
 * Focus, Evade, Calculate, Reinforce, a Lock, a Reload, a Barrel Roll or a Boost, chosen by what each is worth,
 * measured with the exact odds (repositions: see repositionValue):
 *   attack: how much better this round's best shot gets (a lock can also make ordnance legal);
 *   defense: how much less damage the enemies that can still shoot this ship expect to deal
 *     (each enemy counted once, split across the targets it has);
 *   later: a lock outlasts the round (lockCarry of its value on that enemy), and replacing a lock
 *     gives up the old one; a reload is worth a charge but gives up this round's shot.
 * Returns the best option worth more than `minValue` (a red linked action must pay for its stress).
 */
export function bestToken(s: GameState, sh: ShipState, options: ActionChoice[], minValue = 0): ActionChoice | undefined {
  const best = tokenChoice(s, sh, options);
  return best && best.v > minValue ? best.o : undefined;
}

/** The most valuable token-like option and its value (see bestToken), or undefined if there is none. */
export function tokenChoice(s: GameState, sh: ShipState, options: ActionChoice[]): { o: ActionChoice; v: number } | undefined {
  const kinds = ['focus', 'evade', 'lock', 'calculate', 'reinforce', 'reload'];
  const tokens = options.filter((o) => kinds.includes(o.type));
  const moves = AI_OPTIONS.reposition ? options.filter((o): o is Reposition => o.type === 'barrelRoll' || o.type === 'boost') : [];
  if (!tokens.length && !moves.length) return undefined;
  const ship = (id: string) => s.ships.find((x) => x.id === id)!;
  const enemies = activeShips(s).filter((x) => x.owner !== sh.owner);
  const incoming = threatsTo(s, sh);
  // What a lock on `id` adds to a shot at that enemy now, or a base value if it is not a target yet.
  const lockGain = (id: string) => {
    const shots = legalTargets(s, { ...sh, lock: id }).filter((t) => t.targetId === id);
    if (!shots.length) return TOKEN_WEIGHTS.lockBase;
    const e = ship(id);
    const now = Math.max(0, ...legalTargets(s, sh).filter((t) => t.targetId === id).map((t) => shotWorth(s, sh, e, t)));
    return Math.max(TOKEN_WEIGHTS.lockBase, Math.max(...shots.map((t) => shotWorth(s, { ...sh, lock: id }, e, t))) - now);
  };
  const oldLock = sh.lock && enemies.some((e) => e.id === sh.lock) ? sh.lock : null;
  const shotNow = bestShot(s, sh), hitNow = incoming(sh);
  const value = (o: ActionChoice) => {
    const me: ShipState =
      o.type === 'focus' ? { ...sh, focus: sh.focus + 1 }
      : o.type === 'evade' ? { ...sh, evade: sh.evade + 1 }
      : o.type === 'calculate' ? { ...sh, calculate: sh.calculate + 1 }
      : o.type === 'reinforce' ? { ...sh, reinforce: o.side }
      : o.type === 'reload' ? { ...sh, disarmed: true }
      : { ...sh, lock: (o as { targetId: string }).targetId };
    let v = bestShot(s, me) - shotNow + TOKEN_WEIGHTS.defense * (hitNow - incoming(me));
    if (o.type === 'lock') v += TOKEN_WEIGHTS.lockCarry * (lockGain(o.targetId) - (oldLock ? lockGain(oldLock) : 0));
    if (o.type === 'reload') v += TOKEN_WEIGHTS.reload;
    return v + actionBonus(sh, o.type);
  };
  return [
    ...tokens.map((o) => ({ o, v: value(o) })),
    ...moves.map((o) => ({ o: o as ActionChoice, v: repositionValue(s, sh, o) })),
  ].sort((a, b) => b.v - a.v)[0];
}

type Reposition = Extract<ActionChoice, { type: 'barrelRoll' | 'boost' }>;

/** Switches for experiments: `reposition` lets the AI barrel roll and boost. */
export const AI_OPTIONS = { reposition: true };

/**
 * Expected damage `me` takes this round from the enemies that can still shoot it in `st` (each enemy split
 * across the targets it has). `unmoved`: weight for enemies that have not moved yet this round, whose
 * positions are not final (1 counts them fully, as token choice always has).
 */
function threatsTo(st: GameState, sh: ShipState, unmoved = 1) {
  const waiting = st.phase === 'engagement' ? new Set(st.queue.slice(st.queueIndex + 1)) : null;
  const moved = movedThisRound(st);
  const threats = activeShips(st).filter((e) => e.owner !== sh.owner && (!waiting || waiting.has(e.id))).flatMap((e) => {
    const ts = legalTargets(st, e);
    const atMe = ts.filter((t) => t.targetId === sh.id);
    const weight = moved.has(e.id) ? 1 : unmoved;
    return atMe.length && weight ? [{ e, atMe, share: weight / new Set(ts.map((t) => t.targetId)).size }] : [];
  });
  return (me: ShipState) => threats.reduce((a, { e, atMe, share }) => a + share * Math.max(...atMe.map((t) => attackOdds(e, me, t, st).expected)), 0);
}

/** Ships whose position is final for this round: all of them outside Activation, else those that have moved. */
function movedThisRound(st: GameState): Set<string> {
  if (st.phase !== 'activation') return new Set(st.ships.map((x) => x.id));
  return new Set(st.queue.slice(0, st.queueIndex));
}

/** The best shot `a` has in `st`, shots at enemies that have not moved yet weighted by `unmoved`. */
const bestShotWeighted = (st: GameState, a: ShipState, unmoved: number) => {
  const moved = movedThisRound(st);
  return Math.max(0, ...legalTargets(st, a).map((t) => {
    const d = st.ships.find((x) => x.id === t.targetId)!;
    return shotWorth(st, a, d, t) * (moved.has(d.id) ? 1 : unmoved);
  }));
};

/**
 * What a barrel roll or boost is worth, in the same units as a token: the better shot it gives this round
 * and the damage it avoids (enemies that have not moved yet counted at TOKEN_WEIGHTS.unmoved), plus the
 * linked action it allows, minus stress (red), a mine on the way, hugging the board edge, or ending where
 * every gentle move next round hits an obstacle.
 */
function repositionValue(s: GameState, sh: ShipState, o: Reposition): number {
  const W = TOKEN_WEIGHTS;
  const me: ShipState = { ...sh, pose: o.to };
  const moved: GameState = { ...s, ships: s.ships.map((x) => (x.id === sh.id ? me : x)) };
  let v = bestShotWeighted(moved, me, W.unmoved) - bestShotWeighted(s, sh, W.unmoved)
    + W.defense * (threatsTo(s, sh, W.unmoved)(sh) - threatsTo(moved, me, W.unmoved)(me));
  const def = actionBar(sh).find((a) => a.type === o.type);
  if (def?.red) v -= W.stress;
  // The linked action it opens (e.g. a red Evade after a roll), valued from the new position.
  if (def?.linked) {
    const follow = actionOptions(moved, me).filter((x) => x.type === def.linked!.type);
    const best = follow.length ? tokenChoice(moved, me, follow) : undefined;
    if (best) v += Math.max(0, best.v - (def.linked.red ? W.stress : 0));
  }
  const size = shipSize(sh);
  const path = [sh.pose, o.to].map((p) => basePolygon(p, size));
  if (s.devices.some((d) => d.kind === 'mine' && path.some((b) => polygonsOverlap(b, devicePolygon(d))))) v -= W.mine;
  const edge = Math.min(o.to.x, o.to.y, BOARD_SIZE - o.to.x, BOARD_SIZE - o.to.y);
  if (edge < 80) v -= (80 - edge) * W.edge;
  if (s.obstacles.length && ESCAPES.every((next) => obstacleCost(s, o.to, size, next) > 0)) v -= W.boxedIn;
  return v + actionBonus(sh, o.type);
}

/**
 * Coordinate a friend when the best action it could take is worth more than this ship's own best
 * (both valued like bestToken, red actions paying for their stress).
 */
function coordinateChoice(s: GameState, sh: ShipState, options: ActionChoice[]): ActionChoice | undefined {
  const coords = options.filter((o): o is Extract<ActionChoice, { type: 'coordinate' }> => o.type === 'coordinate');
  if (!coords.length) return undefined;
  const own = tokenChoice(s, sh, options)?.v ?? 0;
  const worth = (o: Extract<ActionChoice, { type: 'coordinate' }>) => {
    const t = s.ships.find((x) => x.id === o.targetId)!;
    const best = tokenChoice(s, t, coordinatedOptions(s, t));
    if (!best) return 0;
    const red = actionBar(t).find((a) => a.type === best.o.type)?.red;
    return best.v - (red ? TOKEN_WEIGHTS.stress : 0);
  };
  const best = coords.map((o) => ({ o, v: worth(o) })).sort((a, b) => b.v - a.v)[0];
  return best.v + actionBonus(sh, 'coordinate') > Math.max(0, own) ? best.o : undefined;
}

/** Rotate the turret toward the closest enemy it could then shoot, if the current arc has none. */
function turretTurn(s: GameState, sh: ShipState, options: ActionChoice[]): ActionChoice | undefined {
  const rotations = options.filter((o): o is Extract<ActionChoice, { type: 'rotateArc' }> => o.type === 'rotateArc');
  // Reach of the turret: range 3 for a turret primary, else the turret upgrade's.
  const turretPrimary = shipType(sh).primaries.some((w) => w.arc === 'turret');
  const turret = turretPrimary ? { maxRange: primaryMaxBand() } : sh.upgrades.map((u) => UPGRADES[u.id].weapon).find((w) => w?.arc === 'turret');
  if (!rotations.length || !turret) return undefined;
  const enemies = activeShips(s).filter((x) => x.owner !== sh.owner);
  const reach = (arc: ArcName) => Math.min(...enemies.map((e) => {
    const m = measureArc(s, sh, e, arc);
    return m && m.range <= turret.maxRange ? m.range : Infinity;
  }));
  if (reach(sh.turretArc) < Infinity) return undefined;
  const best = rotations.map((o) => ({ o, r: reach(o.to) })).sort((a, b) => a.r - b.r)[0];
  return best.r < Infinity ? best.o : undefined;
}

/**
 * System phase: drop a bomb if, by the end of Activation, enemies are likely in its blast and friends
 * are not (enemies are predicted to fly on; friends' dials are known); lay a mine where an enemy is heading.
 */
function bestDrop(s: GameState, sh: ShipState, options: DropChoice[]): DropChoice {
  const none = options.find((o) => o.type === 'none')!;
  const drops = options.filter((o): o is Extract<DropChoice, { type: 'drop' }> => o.type === 'drop');
  if (!drops.length) return none;
  const token = devicePolygon({ pose: drops[0].pose });
  const near = (pose: Pose, size: number, reach: number) => polygonDistance(token, basePolygon(pose, size)).d <= reach;
  const friendsEnd = activeShips(s).filter((x) => x.owner === sh.owner)
    .map((x) => ({ pose: x.dial === null ? x.pose : maneuverFinalPose(x.pose, shipSize(x), maneuverFor(x, x.dial)), size: shipSize(x) }));
  // Each enemy's most likely end position.
  const enemies = [...predictEnemies(s, sh.owner)].map(([id, ps]) => ({
    pose: ps.reduce((a, b) => (b.w > a.w ? b : a)).pose, size: shipSize(s.ships.find((x) => x.id === id)!),
  }));
  const score = (o: Extract<DropChoice, { type: 'drop' }>) => {
    const dev = UPGRADES[o.upgrade].device!;
    const reach = dev.kind === 'bomb' ? 100 : 60;
    const foes = enemies.filter((e) => near(e.pose, e.size, reach)).length;
    const friends = friendsEnd.filter((f) => near(f.pose, f.size, reach + 10)).length; // small margin: a bomber flying its slowest straight ends 120 mm away
    if (!foes || friends) return 0;
    return foes * (dev.effect === 'proton' ? 3 : dev.effect === 'ion' ? 2 : 2.5);
  };
  const best = drops.map((o) => ({ o, sc: score(o) })).sort((a, b) => b.sc - a.sc)[0];
  return best.sc > 0 ? best.o : none;
}

/** The best-scoring legal maneuver for each of `playerId`'s ships against the predicted enemy positions. */
/**
 * Missions: the player's ships are drawn toward their open objectives: the next marker of a flight course
 * (a big bonus for flying through it), or the zone they must reach. This is what "Suggest moves" and the
 * mission tests use; enemy ships ignore objectives.
 */
const OBJECTIVE_PULL = { perMm: 0.3, marker: 60, zone: 60, hunt: 0.08 };
function objectivePull(s: GameState, sh: ShipState, m: Maneuver, pose: Pose): number {
  const mission = s.mission;
  if (!mission || sh.owner !== mission.player || isMedic(sh)) return 0;
  let v = 0;
  for (const o of mission.objectives) {
    if (o.status !== 'open' || (o.tag && !sh.tags?.includes(o.tag))) continue;
    if (o.kind === 'course') {
      const mk = mission.markers.find((x) => x.id === o.markers[o.progress]);
      if (!mk) continue;
      const { path } = maneuverPath(sh.pose, shipSize(sh), m);
      if ([...path, pose].some((p) => touchesMarker(sh, p, mk))) v += OBJECTIVE_PULL.marker;
      else v -= Math.max(0, Math.hypot(pose.x - mk.x, pose.y - mk.y) - mk.r) * OBJECTIVE_PULL.perMm;
    }
    if (o.kind === 'destroy') {
      // Close in on the nearest target beyond range 2 (targets that never shoot back give the usual scoring little to go on).
      const d = Math.min(...activeShips(s).filter((x) => x.owner !== sh.owner && (!o.tag || x.tags?.includes(o.tag))).map((x) => Math.hypot(x.pose.x - pose.x, x.pose.y - pose.y)));
      if (Number.isFinite(d)) v -= Math.max(0, d - RANGE_RULES.edges[1]) * OBJECTIVE_PULL.hunt;
    }
    if (o.kind === 'reach') {
      const z = mission.zones.find((x) => x.id === o.zone);
      if (!z) continue;
      if (inZone(z, pose)) v += OBJECTIVE_PULL.zone;
      else v -= Math.hypot(Math.max(z.x0 - pose.x, 0, pose.x - z.x1), Math.max(z.y0 - pose.y, 0, pose.y - z.y1)) * OBJECTIVE_PULL.perMm;
    }
  }
  return v;
}

/** A training drone's move: a gentle, slow maneuver that keeps it well inside the table. */
function droneDials(s: GameState, playerId: PlayerId, jitter: () => number): Record<string, number> {
  const dials: Record<string, number> = {};
  for (const sh of activeShips(s).filter((x) => x.owner === playerId)) {
    let best = -Infinity, bestIdx = legalDial(s, sh)[0];
    for (const i of legalDial(s, sh)) {
      const m = maneuverFor(sh, i);
      if (m.speed > 2 || m.difficulty === 'red' || isSpecialManeuver(m)) continue;
      const p = maneuverFinalPose(sh.pose, shipSize(sh), m);
      const edge = Math.min(p.x, p.y, BOARD_SIZE - p.x, BOARD_SIZE - p.y);
      // Wander, but stay well clear of the edges (and never get cornered there).
      const sc = Math.min(edge, 200) + jitter() * 60 - (cornered(p, shipSize(sh), legalDial(s, sh).map((k) => maneuverFor(sh, k))) ? 1000 : 0);
      if (sc > best) { best = sc; bestIdx = i; }
    }
    dials[sh.id] = bestIdx;
  }
  return dials;
}

function planDials(s: GameState, playerId: PlayerId, jitter: () => number, predictions: Map<string, Prediction[]>): Record<string, number> {
  const dials: Record<string, number> = {};
  for (const sh of activeShips(s).filter((x) => x.owner === playerId)) {
    let best = -Infinity, bestIdx = legalDial(s, sh)[0];
    for (const i of legalDial(s, sh)) {
      const sc = scoreManeuver(s, sh, i, jitter, predictions);
      if (sc > best) { best = sc; bestIdx = i; }
    }
    dials[sh.id] = bestIdx;
  }
  return dials;
}

/** The AI's recommended maneuver for one ship, and what it expects from it (for players learning the game). */
export interface Suggestion {
  /** Index into the ship's dial. */
  dial: number;
  /** Enemies likely in this ship's arc after the move: chance (0-1) and the range band at their most likely position. */
  shots: { shipId: string; chance: number; range: number }[];
  /** Enemies likely to have this ship in one of their arcs after the move, and how likely. */
  threats: { shipId: string; chance: number }[];
  /** Obstacles the move flies through or onto (normally none: the AI avoids them). */
  obstacles: string[];
}

/**
 * What the AI would fly for each of `playerId`'s ships (its planning without the random jitter), with the
 * shots and threats it expects there. Call it with `viewFor(state, playerId)` so hidden dials stay hidden.
 */
export function suggestManeuvers(s: GameState, playerId: PlayerId): Record<string, Suggestion> {
  const predictions = predictEnemies(s, playerId);
  const dials = planDials(s, playerId, () => 0, predictions);
  const out: Record<string, Suggestion> = {};
  for (const [id, dial] of Object.entries(dials)) {
    const sh = s.ships.find((x) => x.id === id)!;
    const m = maneuverFor(sh, dial);
    const size = shipSize(sh);
    const me: ShipState = { ...sh, pose: maneuverFinalPose(sh.pose, size, m) };
    const shots: Suggestion['shots'] = [], threats: Suggestion['threats'] = [];
    for (const [eid, ps] of predictions) {
      const e = s.ships.find((x) => x.id === eid)!;
      let hit = 0, threat = 0, range = 0, bestW = -1;
      for (const p of ps) {
        const there: ShipState = { ...e, pose: p.pose };
        const r = bestRange(me, there);
        if (r !== null) { hit += p.w; if (p.w > bestW) { bestW = p.w; range = r; } }
        if (bestRange(there, me) !== null) threat += p.w;
      }
      if (hit >= 0.3) shots.push({ shipId: eid, chance: hit, range });
      if (threat >= 0.3) threats.push({ shipId: eid, chance: threat });
    }
    shots.sort((a, b) => b.chance - a.chance);
    threats.sort((a, b) => b.chance - a.chance);
    const path = [...maneuverPath(sh.pose, size, m, PATH_STEP).path, me.pose].map((p) => basePolygon(p, size));
    const obstacles = s.obstacles.filter((o) => path.some((b) => polygonsOverlap(b, o.polygon))).map((o) => o.id);
    out[id] = { dial, shots, threats, obstacles };
  }
  return out;
}

/** The closest range band at which `from` could fire a primary weapon at `to` (turret arcs can be rotated), or null. */
function bestRange(from: ShipState, to: ShipState): number | null {
  let best: number | null = null;
  for (const w of shipType(from).primaries) {
    const arcs: ArcName[] = w.arc === 'turret' ? ['front', 'left', 'right', 'rear'] : [w.arc];
    for (const arc of arcs) {
      const clipped = clipToArc(from.pose, arc, shipPolygon(to));
      if (clipped.length < 3) continue;
      const r = rangeBand(polygonDistance(shipPolygon(from), clipped).d);
      if (r !== null && r <= primaryMaxBand() && (best === null || r < best)) best = r;
    }
  }
  return best;
}

export function decide(s: GameState, playerId: PlayerId): Command | null {
  const d = pendingFor(s, playerId);
  if (!d) return null;
  // Use a private RNG copy so AI choices never consume game dice.
  const local = { rng: (s.rng ^ 0x9e3779b9 ^ (s.round * 7919)) | 0 };
  const jitter = () => nextFloat(local);

  // Mission drones: wander gently, never act, never shoot.
  if (s.mission?.ai[playerId] === 'drone') {
    if (d.kind === 'planning') return { type: 'setDials', playerId, dials: droneDials(s, playerId, jitter) };
    if (d.kind === 'action') return { type: 'action', playerId, choice: { type: 'none' } };
    if (d.kind === 'attack') return { type: 'attack', playerId, targetId: null };
    return { type: 'drop', playerId, choice: { type: 'none' } };
  }
  // Training drones that shoot back: wander like drones and never act, but attack whatever is in their arc.
  if (s.mission?.ai[playerId] === 'trainer') {
    if (d.kind === 'planning') return { type: 'setDials', playerId, dials: droneDials(s, playerId, jitter) };
    if (d.kind === 'action') return { type: 'action', playerId, choice: { type: 'none' } };
  }

  if (d.kind === 'planning') {
    return { type: 'setDials', playerId, dials: planDials(s, playerId, jitter, predictEnemies(s, playerId)) };
  }

  if (d.kind === 'action' && d.linked) {
    // A linked action: turn the turret if it has nothing to shoot, else a token worth its stress (if red).
    const sh = s.ships.find((x) => x.id === d.shipId)!;
    const choice = turretTurn(s, sh, d.options) ?? bestToken(s, sh, d.options, d.linked.red ? TOKEN_WEIGHTS.stress : 0);
    return { type: 'action', playerId, choice: choice ?? { type: 'none' } };
  }

  if (d.kind === 'action') {
    const sh = s.ships.find((x) => x.id === d.shipId)!;
    const hasShot = legalTargets(s, sh).length > 0;
    const pick = (t: string) => d.options.find((o) => o.type === t);
    const repair = (cards: DamageCardId[]) => d.options.find((o) => o.type === 'repair' && cards.includes(o.card));
    // Fix what hurts most right now: cards that cost hull first, then ones that blunt this turn's shot.
    const urgent = repair(['consoleFire', 'hullBreach', 'fuelLeak']);
    const blunted = hasShot ? repair(['blindedPilot', 'weaponsFailure']) : undefined;
    // Jam an enemy that is holding tokens: strip its Focus/Evade (best of all, one we're about to shoot).
    const shootable = new Set(legalTargets(s, sh).map((t) => t.targetId));
    const jamWorth = (o: ActionChoice) => {
      if (o.type !== 'jam') return 0;
      const t = s.ships.find((x) => x.id === o.targetId)!;
      const tokens = t.focus + t.evade + t.calculate + (t.reinforce ? 1 : 0);
      return tokens ? tokens * 2 + t.evade + (shootable.has(t.id) ? 3 : 0) + actionBonus(sh, 'jam') : 0;
    };
    const jam = [...d.options].sort((a, b) => jamWorth(b) - jamWorth(a)).find((o) => jamWorth(o) > 0);
    const choice = pick('recover') ?? urgent ?? blunted ?? jam
      ?? (hasShot ? undefined : repair(['damagedSensorArray', 'woundedPilot', 'looseStabilizer', 'weaponsFailure', 'blindedPilot']) ?? turretTurn(s, sh, d.options))
      ?? coordinateChoice(s, sh, d.options) ?? bestToken(s, sh, d.options) ?? pick('focus');
    return { type: 'action', playerId, choice: choice ?? { type: 'none' } };
  }

  if (d.kind === 'system') {
    const sh = s.ships.find((x) => x.id === d.shipId)!;
    return { type: 'drop', playerId, choice: bestDrop(s, sh, d.options) };
  }

  // attack: the shot (target and weapon) with the best exact odds; kills and weak targets count extra.
  const me = s.ships.find((x) => x.id === d.shipId)!;
  const worth = (t: TargetInfo) => {
    const e = s.ships.find((x) => x.id === t.targetId)!;
    const o = attackOdds(me, e, t, s);
    return o.expected + o.kill * 3 + o.ion * 0.6 - (e.hull + e.shields) * 0.05;
  };
  const best = [...d.targets].sort((a, b) => worth(b) - worth(a))[0];
  return { type: 'attack', playerId, targetId: best ? best.targetId : null, ...(best?.weapon ? { weapon: best.weapon } : {}) };
}
