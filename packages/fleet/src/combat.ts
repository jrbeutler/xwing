// Attacks: which attacks a ship can make, rolling, accuracies, defense tokens and damage. Also the
// suggestions (best defense, best locks) that the AI and the client's prompts share.
import { roll } from '@xw/core';
import { FACES, FACE_DAMAGE, MAX_ROUNDS } from './content';
import { ADJACENT, defOf, measure, poolAt, poolSize } from './geometry';
import { zoneDice } from './damage';
import { measureShipToSquadron, resolveSquadronDefense, sqDefOf } from './squadrons';
import type { AttackInProgress, DefenseKind, DicePool, Die, DieColor, Face, FleetShip, FleetSquadron, FleetState, RangeBand, Spend, Zone } from './types';
import { ZONES } from './types';

/** Who can be attacked: a ship (by hull zone) or a squadron. */
export type Defender = FleetShip | FleetSquadron;
export const isShip = (d: Defender): d is FleetShip => 'shields' in d;
const hullOf = (d: Defender) => (isShip(d) ? defOf(d).hull : sqDefOf(d).hull);

export interface AttackOption {
  from: Zone;
  target: string;
  /** The enemy hull zone, or null when the target is a squadron. */
  zone: Zone | null;
  range: RangeBand;
  obstructed: boolean;
  /** The dice that will roll (range and obstruction applied). */
  pool: DicePool;
}

/** Average damage of one die of each colour. */
export const MEAN_DAMAGE: Record<DieColor, number> = {
  red: FACES.red.reduce((a, f) => a + FACE_DAMAGE[f], 0) / 8,
  blue: FACES.blue.reduce((a, f) => a + FACE_DAMAGE[f], 0) / 8,
  black: FACES.black.reduce((a, f) => a + FACE_DAMAGE[f], 0) / 8,
};
export const expectedDamage = (p: DicePool) => (p.red ?? 0) * MEAN_DAMAGE.red + (p.blue ?? 0) * MEAN_DAMAGE.blue + (p.black ?? 0) * MEAN_DAMAGE.black;

/** The chance of each total damage (index = damage) from a pool, before defense tokens. */
export function damageDistribution(p: DicePool, dmg: (f: Face) => number = (f) => FACE_DAMAGE[f]): number[] {
  let dist = [1];
  for (const c of ['red', 'blue', 'black'] as DieColor[]) {
    for (let n = 0; n < (p[c] ?? 0); n++) {
      const next: number[] = [];
      for (let d = 0; d < dist.length; d++) for (const f of FACES[c]) {
        const t = d + dmg(f);
        next[t] = (next[t] ?? 0) + dist[d] / FACES[c].length;
      }
      dist = Array.from(next, (x) => x ?? 0);
    }
  }
  return dist;
}

/** A plain summary of a pool's damage: a likely range (20th to 80th percentile) and the chance of more than `shields`. */
export function damageOdds(p: DicePool, shields: number, dmg?: (f: Face) => number) {
  const dist = damageDistribution(p, dmg);
  let acc = 0, low = 0, high = 0;
  for (let d = 0; d < dist.length; d++) {
    const before = acc;
    acc += dist[d];
    if (before < 0.2 && acc >= 0.2) low = d;
    if (before < 0.8 && acc >= 0.8) high = d;
  }
  const through = dist.slice(shields + 1).reduce((a, x) => a + x, 0);
  return { low, high, through };
}

/** Obstruction removes one die: the least valuable (red, then blue, then black). */
export function obstruct(p: DicePool): DicePool {
  const out = { ...p };
  for (const c of ['red', 'blue', 'black'] as DieColor[]) if (out[c]) { out[c]!--; if (!out[c]) delete out[c]; break; }
  return out;
}

/** Every attack `ship` can still make this activation (zones not yet fired), against every enemy zone. */
export function attackOptions(s: FleetState, ship: FleetShip, fired: Zone[] = s.active?.shipId === ship.id ? s.active.fired : []): AttackOption[] {
  const def = defOf(ship);
  const out: AttackOption[] = [];
  if (fired.length >= 2) return out;
  for (const from of ZONES) {
    const guns = zoneDice(ship, from);
    if (fired.includes(from) || !poolSize(guns)) continue;
    for (const t of s.ships) {
      if (t.destroyed || t.owner === ship.owner) continue;
      for (const zone of ZONES) {
        const m = measure(ship, ship.pose, from, t, t.pose, zone, s.ships, false, s.obstacles ?? []);
        if (!m) continue;
        let pool = poolAt(guns, m.range);
        if (m.obstructed) pool = obstruct(pool);
        if (!poolSize(pool)) continue;
        out.push({ from, target: t.id, zone, range: m.range, obstructed: m.obstructed, pool });
      }
    }
  }
  // Squadrons, with the ship's anti-squadron guns from any zone that hasn't fired.
  if (poolSize(def.antiSquadron)) for (const from of ZONES) {
    if (fired.includes(from)) continue;
    for (const q of s.squadrons ?? []) {
      if (q.destroyed || q.owner === ship.owner) continue;
      const m = measureShipToSquadron(s, ship, from, q);
      if (!m) continue;
      let pool = poolAt(def.antiSquadron, m.range);
      if (m.obstructed) pool = obstruct(pool);
      if (!poolSize(pool)) continue;
      out.push({ from, target: q.id, zone: null, range: m.range, obstructed: m.obstructed, pool });
    }
  }
  return out;
}

export function rollPool(s: { rng: number }, p: DicePool): Die[] {
  const dice: Die[] = [];
  for (const color of ['red', 'blue', 'black'] as DieColor[]) for (const face of roll(s, FACES[color], p[color] ?? 0)) dice.push({ color, face });
  return dice;
}

export const accuracies = (dice: Die[]) => dice.filter((d) => d.face === 'acc').length;

/** Whether a defense token kind does anything against this attack. */
export function tokenUsable(kind: DefenseKind, range: RangeBand): boolean {
  if (kind === 'evade') return range !== 'close';
  return true; // brace, redirect, contain (stops a critical hit's face-up card), scatter (squadrons) // contain stops critical effects, which come with damage cards (step 4)
}

/** Tokens the defender may spend: not discarded, not locked, useful at this range. */
export function spendableTokens(def: Pick<Defender, 'tokens'>, atk: AttackInProgress): number[] {
  return def.tokens.map((t, i) => i).filter((i) => def.tokens[i].state !== 'discarded' && !atk.locked.includes(i) && tokenUsable(def.tokens[i].kind, atk.range));
}

export interface DefenseResult {
  dice: Die[];
  spent: { token: number; kind: DefenseKind; zone?: Zone; die?: number; reroll?: Face }[];
  total: number;
  shields: Partial<Record<Zone, number>>;
  hull: number;
  /** A ship will take its first damage card face up (a critical hit got through, not contained). */
  crit?: boolean;
}

/** Throws if a set of spends is not legal for this attack. */
export function checkSpends(def: Defender, atk: AttackInProgress, spend: Spend[]) {
  const usable = spendableTokens(def, atk);
  const kinds = new Set<DefenseKind>();
  for (const sp of spend) {
    if (!usable.includes(sp.token)) throw new Error(`token ${sp.token} cannot be spent`);
    const kind = def.tokens[sp.token].kind;
    if (kinds.has(kind)) throw new Error(`only one ${kind} per attack`);
    kinds.add(kind);
    if (kind === 'evade' && (sp.die === undefined || !atk.dice[sp.die])) throw new Error('evade needs a die');
    if (kind === 'redirect' && (!atk.zone || !sp.zone || !ADJACENT[atk.zone].includes(sp.zone))) throw new Error('redirect needs an adjacent zone');
  }
}

/**
 * Resolve an attack's damage after the defender's spends. Evade cancels (long) or rerolls (medium) a die;
 * Brace halves the total, rounded up; Redirect puts as much as it can on an adjacent zone's shields; the rest
 * hits the defending zone's shields, then the hull. `reroll` gives the new face for a medium-range Evade.
 */
export const faceDamage = (atk: Pick<AttackInProgress, 'weakCrits'>) => (f: Face) =>
  atk.weakCrits ? (f === 'crit' ? 0 : f === 'hitcrit' ? 1 : FACE_DAMAGE[f]) : FACE_DAMAGE[f];

export function resolveDefense(def: Defender, atk: AttackInProgress, spend: Spend[], reroll: (c: DieColor) => Face): DefenseResult {
  if (!isShip(def)) {
    const r = resolveSquadronDefense(def, atk, spend, reroll, faceDamage(atk));
    return { ...r, shields: {} };
  }
  const zone = atk.zone!;
  let dice = atk.dice.map((d) => ({ ...d }));
  const spent: DefenseResult['spent'] = [];
  const order: DefenseKind[] = ['evade', 'brace', 'redirect', 'contain'];
  const sorted = [...spend].sort((a, b) => order.indexOf(def.tokens[a.token].kind) - order.indexOf(def.tokens[b.token].kind));
  let braced = false, redirect: Zone | undefined;
  for (const sp of sorted) {
    const kind = def.tokens[sp.token].kind;
    if (kind === 'evade') {
      if (atk.range === 'long') { spent.push({ token: sp.token, kind, die: sp.die }); dice = dice.filter((_, i) => i !== sp.die); }
      else {
        const face = reroll(dice[sp.die!].color);
        spent.push({ token: sp.token, kind, die: sp.die, reroll: face });
        dice[sp.die!] = { ...dice[sp.die!], face };
      }
    } else if (kind === 'brace') { braced = true; spent.push({ token: sp.token, kind }); }
    else if (kind === 'redirect') { redirect = sp.zone; spent.push({ token: sp.token, kind, zone: sp.zone }); }
    else if (kind === 'contain') spent.push({ token: sp.token, kind });
  }
  const contained = spent.some((x) => x.kind === 'contain');
  const critFace = dice.some((d) => (d.face === 'crit' || d.face === 'hitcrit')) && !atk.weakCrits;
  const dmg = faceDamage(atk);
  let total = dice.reduce((a, d) => a + dmg(d.face), 0);
  if (braced) total = Math.ceil(total / 2);
  let left = total;
  const shields: Partial<Record<Zone, number>> = {};
  if (redirect) {
    const n = Math.min(left, def.shields[redirect]);
    if (n) shields[redirect] = n;
    left -= n;
  }
  const n = Math.min(left, def.shields[zone]);
  if (n) shields[zone] = (shields[zone] ?? 0) + n;
  left -= n;
  return { dice, spent, total, shields, hull: left, crit: left > 0 && critFace && !contained };
}

// ---------------- suggestions ----------------

/** How bad a defense outcome is for the defender: hull damage hurts most, then shields, then spent tokens. */
function outcomeCost(def: Defender, r: DefenseResult, round: number) {
  const hullLeft = hullOf(def) - def.damage;
  const lastRounds = round >= MAX_ROUNDS - 1;
  let c = r.hull * 3 + Object.values(r.shields).reduce((a, b) => a + (b ?? 0), 0) + (r.crit ? 2 : 0);
  if (r.hull >= hullLeft) c += 100; // destroyed
  for (const sp of r.spent) c += def.tokens[sp.token].state === 'ready' ? (lastRounds ? 0.1 : 0.35) : (lastRounds ? 0.3 : 1.6);
  return c;
}

/** Expected cost of a spend set (a medium-range Evade's reroll averaged over the die's faces). */
function spendCost(def: Defender, atk: AttackInProgress, spend: Spend[], round: number): number {
  const ev = spend.find((sp) => def.tokens[sp.token].kind === 'evade');
  if (ev && atk.range === 'medium') {
    const faces = FACES[atk.dice[ev.die!].color];
    return faces.reduce((a, f) => a + outcomeCost(def, resolveDefense(def, atk, spend, () => f), round), 0) / faces.length;
  }
  return outcomeCost(def, resolveDefense(def, atk, spend, () => 'blank'), round);
}

/** The best set of defense tokens to spend against an attack (the AI's choice and the client's suggestion). */
export function suggestDefense(s: Pick<FleetState, 'round'>, def: Defender, atk: AttackInProgress): Spend[] {
  const usable = spendableTokens(def, atk);
  // One token per kind: a ready one before an exhausted one.
  const byKind = new Map<DefenseKind, number>();
  for (const i of usable) {
    const k = def.tokens[i].kind, cur = byKind.get(k);
    if (cur === undefined || (def.tokens[cur].state !== 'ready' && def.tokens[i].state === 'ready')) byKind.set(k, i);
  }
  const choices: Spend[][] = [];
  for (const [kind, token] of byKind) {
    if (kind === 'evade') {
      if (!atk.dice.length) continue;
      // Cancel or reroll the die that does the most damage.
      let best = 0;
      const dmg = faceDamage(atk);
      atk.dice.forEach((d, i) => { if (dmg(d.face) > dmg(atk.dice[best].face)) best = i; });
      if (!dmg(atk.dice[best].face)) continue;
      choices.push([{ token, die: best }]);
    } else if (kind === 'redirect') {
      if (!isShip(def) || !atk.zone) continue;
      const zones = ADJACENT[atk.zone].filter((z) => def.shields[z] > 0);
      if (zones.length) choices.push(zones.map((zone) => ({ token, zone })));
    } else choices.push([{ token }]);
  }
  let best: Spend[] = [], bestCost = spendCost(def, atk, [], s.round);
  const walk = (k: number, cur: Spend[]) => {
    if (k === choices.length) {
      const c = spendCost(def, atk, cur, s.round);
      if (c < bestCost - 1e-9) { bestCost = c; best = cur; }
      return;
    }
    walk(k + 1, cur);
    for (const opt of choices[k]) walk(k + 1, [...cur, opt]);
  };
  walk(0, []);
  return best;
}

/** Which of the defender's tokens to lock with `count` accuracies: the ones whose loss costs it most. */
export function suggestLocks(s: Pick<FleetState, 'round'>, def: Defender, atk: AttackInProgress, count: number): number[] {
  const candidates = def.tokens.map((_, i) => i).filter((i) => def.tokens[i].state !== 'discarded' && tokenUsable(def.tokens[i].kind, atk.range));
  let best: number[] = candidates.slice(0, count), bestCost = -Infinity;
  const combos = (start: number, cur: number[]) => {
    if (cur.length === Math.min(count, candidates.length)) {
      const a = { ...atk, locked: cur };
      const c = spendCost(def, a, suggestDefense(s, def, a), s.round);
      if (c > bestCost) { bestCost = c; best = cur; }
      return;
    }
    for (let i = start; i < candidates.length; i++) combos(i + 1, [...cur, candidates[i]]);
  };
  combos(0, []);
  return best;
}
