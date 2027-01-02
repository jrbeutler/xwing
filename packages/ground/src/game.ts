import { nextInt } from '@xw/core';
import { ACTIONS, BLADE, BLAST, CLASSES, CLUMSY, COVER, DIVE, EVERY, FINISH, FUSE, GROUND_GEAR, HEAL, HIGH_GROUND, HEAL_RANGE, HOLD, HOLD_REACH, LANDINGS, LOW, MAX_DOWNS, PISTOL, REACTOR, STRIKE, WATCH, TEAM, THROW, TRAINED } from './content';
import { above, level, canStop, clear, coverFrom, faces, isFree, key, line, range, route, same, sees, stride, up, walk } from './grid';
import type { GearId, AbilityId, ClassId, GroundCommand, GroundEvent, GroundMap, GroundState, Goal, Side, Tile, Unit, PerkId } from './types';

type Bare = GroundEvent extends infer E ? E extends GroundEvent ? Omit<E, 'units'> : never : never;
const tell = (s: GroundState, e: Bare) => { s.log.push({ ...e, units: structuredClone(s.units) } as GroundEvent); };
export const other = (p: Side): Side => (p === 'p1' ? 'p2' : 'p1');
export const unitOf = (s: GroundState, id: string) => s.units.find((u) => u.id === id)!;
const pct = (s: GroundState) => nextInt(s, 100);

const unit = (id: string, side: Side, cls: ClassId, name: string, at: Tile, pod: number): Unit => {
  const c = CLASSES[cls];
  return { id, side, cls, name, x: at.x, y: at.y, hp: c.hp, maxHp: c.hp, ap: ACTIONS, uses: { ...c.uses }, cooldown: 0, perks: [...c.perks], spent: [], overwatch: false, hunkered: false, low: false, suppressedBy: null,
    status: 'up', bleed: 0, carrying: null, pod, awake: side === 'p1', kills: 0, downs: 0 };
};
/** The free tile nearest to one. */
function near(s: GroundState, at: Tile): Tile {
  for (let r = 0; r < 8; r++) for (let x = -r; x <= r; x++) for (let y = -r; y <= r; y++) { const t = { x: at.x + x, y: at.y + y }; if (Math.max(Math.abs(x), Math.abs(y)) === r && isFree(s, t) && level(s, t, at)) return t; }
  return at;
}
/** `uses` and `perks` replace the class's own: more grenade slots, say. */
export interface Recruit { cls: ClassId; name: string; uses?: Unit['uses']; perks?: Unit['perks']; /** Times down since they were last treated. */ downs?: number; gear?: GearId[] }
/** What a soldier's kit adds up to. */
export const gearSum = (u: Pick<Unit, 'gear'>, k: 'hp' | 'aim' | 'damage' | 'crit') => (u.gear ?? []).reduce((n, g) => n + (GROUND_GEAR[g][k] ?? 0), 0);
/** What they know how to do: their class's, and whatever their kit is for. */
export const abilitiesOf = (u: Unit): AbilityId[] => [...new Set([...CLASSES[u.cls].abilities, ...(u.gear ?? []).flatMap((g) => Object.keys(GROUND_GEAR[g].uses ?? {}) as AbilityId[])])];
/** How much one of their stim packs heals. */
export const healOf = (u: Unit) => HEAL + (u.perks.includes('field') ? TRAINED.field : 0);
export function createGroundGame(o: { seed: number; map?: GroundMap; team?: Recruit[]; goal?: Goal; /** Air strikes to call. */ strikes?: number; /** Enemies more, or fewer, than the map has. */ extra?: number }): GroundState {
  const map = o.map ?? REACTOR;
  const s: GroundState = { goal: o.goal ?? 'sabotage', strikes: o.strikes ?? 0, incoming: [], rng: o.seed | 0, map, pieces: map.pieces.map((p) => ({ ...p })), units: [], turn: 'p1', round: 1, fuse: null, over: null, log: [] };
  (o.team ?? TEAM as Recruit[]).forEach((t, i) => { const u = unit(`a${i + 1}`, 'p1', t.cls, t.name, map.starts[i], -1); Object.assign(u.uses, t.uses); if (t.perks) u.perks = [...t.perks]; u.downs = t.downs ?? 0;
    if (t.gear?.length) { u.gear = [...t.gear]; for (const g of t.gear) for (const [a, k] of Object.entries(GROUND_GEAR[g].uses ?? {})) u.uses[a as AbilityId] = (u.uses[a as AbilityId] ?? 0) + k!; }
    u.hp = u.maxHp += gearSum(u, 'hp') + (u.perks.includes('tough') ? TRAINED.tough : 0);
    s.units.push(u); });
  let n = 0;
  const pods = map.pods.map((p) => ({ ...p, cls: [...p.cls] }));
  for (let k = 0; k < (o.extra ?? 0); k++) pods.reduce((a, b) => (b.cls.length < a.cls.length ? b : a)).cls.push('trooper');
  for (let k = 0; k > (o.extra ?? 0); k--) { const big = pods.reduce((a, b) => (b.cls.length > a.cls.length ? b : a)); if (big.cls.length > 1) big.cls.splice(big.cls.lastIndexOf('trooper') < 0 ? -1 : big.cls.lastIndexOf('trooper'), 1); }
  pods.forEach((p, i) => p.cls.forEach((c) => { n++; s.units.push(unit(`e${n}`, 'p2', c, CLASSES[c].name, near(s, nextInt(s, 2) ? p.at : p.walk), i)); }));
  // Keep each group together: whoever landed away from its first member joins it.
  for (const u of s.units) if (u.side === 'p2') { const lead = s.units.find((x) => x.pod === u.pod && x.side === 'p2')!; if (lead !== u && range(lead, u) > 3) { u.x = -9; Object.assign(u, near(s, lead)); } }
  tell(s, { type: 'turn', side: 'p1', round: 1 });
  return s;
}

// ---- shooting ----
export interface Shot { chance: number; crit: number; min: number; max: number; cover: 0 | 1 | 2; flanked: boolean; why: [string, number][] }
export function shotAt(s: GroundState, a: Unit, b: Unit, o: { how?: 'shot' | 'sidearm' | 'melee' | 'overwatch' | 'suppress' | 'cover'; from?: Tile; to?: Tile } = {}): Shot | null {
  const how = o.how ?? 'shot', w = how === 'melee' ? BLADE : how === 'sidearm' ? PISTOL : CLASSES[a.cls].weapon, from = o.from ?? a, to = o.to ?? b, d = range(from, to);
  if (d > w.range || !sees(s, from, to) || (how === 'melee' && !level(s, from, to))) return null;
  // Cover, range and luck are for guns.
  if (how === 'melee') { const more = a.perks.includes('close') ? TRAINED.closeDamage : 0; return { chance: Math.min(100, CLASSES[a.cls].aim + w.aim), crit: 0, min: w.min + more, max: w.max + more, cover: 0, flanked: false, why: [['Aim', CLASSES[a.cls].aim], ['Hand to hand', w.aim]] }; }
  const cover = coverFrom(s, to, from), why: [string, number][] = [['Aim', CLASSES[a.cls].aim]], add = (t: string, n: number) => { n = Math.round(n); if (n) why.push([t, n]); };
  add(w.name, w.aim);
  const main = how !== 'sidearm';
  if (main) add('Scope', gearSum(a, 'aim'));
  if (cover && !(cover === 1 && a.perks.includes('shredder'))) add(cover === 2 ? 'Full cover' : 'Half cover', -(cover === 2 ? COVER.full : COVER.half));
  if (!cover) add('In the open', 12);
  if (above(s, from, to)) add('High ground', HIGH_GROUND);
  if (b.hunkered && cover) add('Hunkered down', -25);
  if (b.low) add('Just revived', LOW);
  const clumsy = CLUMSY[w.kind];
  if (clumsy && d < clumsy.near) add('Too close', (d - clumsy.near) * clumsy.each);
  if (w.kind === 'shotgun') add('Range', d <= 6 ? (6.5 - d) * 7 : (6 - d) * 9);
  else if (clumsy) add('Range', w.kind === 'cannon' && d > 10 ? (10 - d) * 3 : 0);
  else if (w.kind === 'pistol') add('Range', d <= 5 ? (5.5 - d) * 4 : (5 - d) * 4);
  else add('Range', d <= 5 ? (5.5 - d) * 5 : d > 10 ? (10 - d) * 3 : 0);
  if (a.suppressedBy && !a.perks.includes('elusive')) add('Suppressed', -30);
  if (how === 'overwatch' || how === 'cover') { if (how === 'overwatch') add('On overwatch', WATCH); else add('Reaction shot', -15); if (b.perks.includes('elusive')) add('Hard to pin', TRAINED.elusive); }
  if (how === 'shot' && a.perks.includes('steady') && a.ap === ACTIONS) add('Steady aim', TRAINED.steady);
  if (up(s, a.side).some((x) => x.id !== a.id && x.perks.includes('spotter') && sees(s, x, to))) add('Spotter', TRAINED.spotter);
  if (up(s, b.side).some((x) => x.perks.includes('jammer') && range(x, from) <= TRAINED.jamRange)) add('Jammed', TRAINED.jammer);
  if (how === 'suppress') add('Suppressing', -10);
  const flanked = !cover && b.awake;
  const crit = how === 'overwatch' || how === 'cover' || how === 'suppress' ? 0 : Math.max(0, Math.min(100, w.crit + (main ? gearSum(a, 'crit') : 0) + (cover ? 0 : 50) + (b.awake ? 0 : 20) - (b.hunkered || b.low ? 50 : 0)));
  const more = (main ? gearSum(a, 'damage') : 0) + (a.perks.includes('close') && d <= TRAINED.closeRange ? TRAINED.closeDamage : 0);
  return { chance: Math.max(1, Math.min(100, why.reduce((n, x) => n + x[1], 0))), crit, min: w.min + more, max: w.max + more, cover, flanked, why };
}
/** Has a once-a-round ability that is still unused. */
const ready = (u: Unit, p: PerkId) => u.perks.includes(p) && !u.spent.includes(p);
function hurt(s: GroundState, u: Unit, damage: number, by?: Unit, fromAbove = false): void {
  u.hp -= damage;
  // Nobody can follow up on an air strike.
  if (u.hp > 0) return fromAbove ? undefined : finish(s, u);
  // Your soldiers usually go down bleeding; a blow far past their strength kills.
  // So does going down once too often without treatment.
  if (u.side === 'p1') u.downs++;
  const dead = u.side === 'p2' || u.hp <= -5 || u.downs >= MAX_DOWNS;
  u.hp = 0; u.status = dead ? 'dead' : 'down'; 
  // Your team has until the end of its next turn; one who falls in your own turn gets the rest of it as well.
  u.bleed = dead ? 0 : s.turn === 'p1' ? 2 : 1;
  u.overwatch = u.hunkered = u.low = u.stopped = false; u.ap = 0; u.suppressedBy = null;
  for (const x of s.units) if (x.suppressedBy === u.id) x.suppressedBy = null;
  if (by && by.side !== u.side) by.kills++;
  if (u.carrying) { const c = unitOf(s, u.carrying); u.carrying = null; c.status = 'down'; Object.assign(c, near(s, u)); }
  tell(s, { type: 'fell', id: u.id, dead });
  if (by && by.side !== u.side && by.side === s.turn && by.status === 'up' && ready(by, 'momentum')) { by.spent.push('momentum'); by.ap++; tell(s, { type: 'perk', id: by.id, what: 'momentum' }); }
}
/** Someone brought low is shot dead by the first finisher on the other side with a line to them. */
function finish(s: GroundState, u: Unit): void {
  if (u.hp > u.maxHp * FINISH) return;
  for (const a of up(s, other(u.side))) {
    const way = a.perks.includes('finisher') && !a.carrying && range(a, u) <= CLASSES[a.cls].weapon.range ? line(s, a, u) : null;
    if (!way) continue;
    tell(s, { type: 'shot', id: a.id, target: u.id, how: 'finish', chance: 100, hit: true, crit: false, damage: u.hp, from: way.from, to: way.to });
    return hurt(s, u, u.hp, a);
  }
}
function fire(s: GroundState, a: Unit, b: Unit, how: 'shot' | 'sidearm' | 'melee' | 'overwatch' | 'suppress' | 'cover'): boolean {
  const o = shotAt(s, a, b, { how });
  if (!o) return false;
  const hit = pct(s) < o.chance, crit = hit && pct(s) < o.crit, damage = hit ? o.min + nextInt(s, o.max - o.min + 1) + (crit ? 2 + nextInt(s, 2) : 0) : 0;
  const way = line(s, a, b)!;
  tell(s, { type: 'shot', id: a.id, target: b.id, how, chance: o.chance, hit, crit, damage, from: way.from, to: way.to });
  if (hit) hurt(s, b, damage, a);
  if (b.side === 'p2') wake(s, b.pod, a);
  // A teammate covering the one shot at answers, but nobody answers that.
  if (how !== 'cover') for (const c of up(s, b.side)) if (c !== b && a.status === 'up' && !c.carrying && ready(c, 'covering') && shotAt(s, c, a, { how: 'cover' })) { c.spent.push('covering'); fire(s, c, a, 'cover'); }
  return hit;
}
/** Free those this unit was pinning (it moved, or did something else). */
const letUp = (s: GroundState, u: Unit) => { for (const x of s.units) if (x.suppressedBy === u.id) x.suppressedBy = null; };

// ---- being found ----
/** A group learns you are there: each runs for the best cover it can reach. */
function wake(s: GroundState, pod: number, by: Unit) {
  const ids = up(s, 'p2').filter((u) => u.pod === pod && !u.awake);
  if (!ids.length) return;
  for (const u of ids) u.awake = true;
  tell(s, { type: 'spotted', ids: ids.map((u) => u.id), by: by.id });
  for (const u of ids) {
    const ways = walk(s, u, stride(u)), foes = up(s, 'p1');
    const rate = (t: Tile) => { let v = 0; for (const f of foes) if (sees(s, f, t)) v += [-4, 1, 2.2][coverFrom(s, t, f)]; return v - Math.min(...foes.map((f) => Math.abs(range(f, t) - 7))) * 0.25 + (Math.max(...faces(s, t)) ? 0.5 : 0); };
    let best: Tile = u, top = rate(u);
    for (const w of ways.values()) if (canStop(w)) { const v = rate(w.t); if (v > top) { top = v; best = w.t; } }
    if (!same(best, u)) { const path = route(ways, best); u.x = best.x; u.y = best.y; tell(s, { type: 'move', id: u.id, path, scamper: true }); }
  }
}
function look(s: GroundState) {
  for (const e of up(s, 'p2')) if (!e.awake) { const by = up(s, 'p1').find((a) => sees(s, a, e)); if (by) wake(s, e.pod, by); }
}

// ---- what a unit can do now ----
/** Actions an ability takes. Overwatch, hunkering and suppressing also use up whatever is left. */
export const costOf = (u: Unit, a: AbilityId | 'move') => (a === 'shoot' || a === 'suppress' ? CLASSES[u.cls].weapon.cost : a === 'evac' || a === 'rungun' ? 0 : 1);
export const atExit = (s: GroundState, t: Tile) => s.map.evac.some((x) => same(x, t));
/** The charge is set, and the team has to get to the way out. */
export const leaving = (s: GroundState) => s.goal === 'sabotage' && s.fuse !== null;
/** Why an ability can't be used, or null when it can. Targets are checked separately. */
export function blocked(s: GroundState, u: Unit, a: AbilityId): string | null {
  if (u.status !== 'up' || s.over || s.turn !== u.side) return 'Not now';
  if (a === 'evac') return u.side !== 'p1' ? 'Not theirs' : !leaving(s) ? 'Set the charge first' : !up(s, 'p1').every((x) => atExit(s, x)) ? 'Wait for everyone' : null;
  if (u.ap < 1) return 'No actions left';
  if (a === 'plant') return s.fuse !== null ? (s.goal === 'capital' ? 'Already yours' : 'Already set') : range(u, s.map.reactor) > 1.5 ? `Stand next to the ${s.goal === 'capital' ? 'command console' : 'reactor'}` : null;
  if (u.carrying) return 'Carrying someone';
  if (a === 'melee') return u.side === 'p1' ? null : 'Not theirs';
  if (a === 'carry' || a === 'revive') return null;
  if (!abilitiesOf(u).includes(a)) return 'Not theirs';
  if (a === 'rungun') return u.cooldown ? `Ready in ${u.cooldown} rounds` : null;
  if (u.ap < costOf(u, a)) return `Needs ${costOf(u, a)} actions`;
  if (a === 'strike') return !canStrikeHere(s.map) ? 'No strikes indoors' : !s.strikes ? 'No fighters overhead' : null;
  if (a in u.uses && !u.uses[a]) return 'None left';
  return null;
}
export function targetsOf(s: GroundState, u: Unit, a: 'shoot' | 'sidearm' | 'melee' | 'suppress' | 'heal' | 'revive' | 'carry'): Unit[] {
  if (a === 'heal') return s.units.filter((x) => x.side === u.side && range(x, u) <= HEAL_RANGE && level(s, x, u) && x.status === 'up' && x.hp < x.maxHp);
  if (a === 'carry' || a === 'revive') return s.units.filter((x) => x.side === u.side && x.status === 'down' && range(x, u) <= 1.5 && level(s, x, u));
  return up(s, other(u.side)).filter((x) => shotAt(s, u, x, { how: a === 'shoot' ? 'shot' : a }));
}
/**
 * The shot a soldier would have at an enemy from another tile, `used` actions from now; null when there is none.
 * It is the main gun's, or the sidearm's when only that could still be fired. `now` is false when neither could be this turn.
 */
export function shotFrom(s: GroundState, u: Unit, t: Tile, foe: Unit, used: number): (Shot & { how: 'shot' | 'sidearm'; now: boolean }) | null {
  if (u.carrying) return null;
  // Moving shakes off suppression.
  const a = { ...u, suppressedBy: null, ap: same(u, t) ? u.ap : u.ap - used }, left = u.ap - used, c = CLASSES[u.cls], main = shotAt(s, a, foe, { from: t });
  if (main && left >= costOf(u, 'shoot')) return { ...main, how: 'shot', now: true };
  const side = c.abilities.includes('sidearm') && left >= costOf(u, 'sidearm') ? shotAt(s, a, foe, { how: 'sidearm', from: t }) : null;
  if (side) return { ...side, how: 'sidearm', now: true };
  return main && { ...main, how: 'shot', now: false };
}
/** Fighters can't reach anyone inside a station. */
export const canStrikeHere = (m: GroundMap) => m.theme !== 'station';
const under = (at: Tile, x: number, y: number, w = 1, h = 1) => x <= at.x + STRIKE.reach && x + w > at.x - STRIKE.reach && y <= at.y + STRIKE.reach && y + h > at.y - STRIKE.reach;
/** Everyone a strike on a tile would hit, friends too. It comes from above, so walls don't help. */
export const inStrike = (s: GroundState, at: Tile) => s.units.filter((x) => (x.status === 'up' || x.status === 'down') && under(at, x.x, x.y));
export const canMark = (s: GroundState, u: Unit, at: Tile) => at.x >= 0 && at.y >= 0 && at.x < s.map.w && at.y < s.map.h && range(u, at) <= CLASSES[u.cls].weapon.range && sees(s, u, at);
/** Whether someone holds the command center. */
export const holding = (s: GroundState) => up(s, 'p1').some((u) => range(u, s.map.reactor) <= HOLD_REACH);
/** Walls stop a blast. */
export const inBlast = (s: GroundState, at: Tile, how: 'grenade' | 'rocket') => s.units.filter((x) => (x.status === 'up' || x.status === 'down') && range(x, at) <= BLAST[how].radius && clear(s, at, x));
export const canThrow = (s: GroundState, u: Unit, at: Tile, how: 'grenade' | 'rocket') => range(u, at) <= (how === 'grenade' ? THROW : 14) && (how === 'grenade' || sees(s, u, at));

/** Play one command. Throws on one that isn't allowed; returns the new state, with what happened in its `log`. */
export function applyGround(state: GroundState, c: GroundCommand): GroundState {
  const s = structuredClone({ ...state, log: [] }) as GroundState;
  if (s.over) throw new Error('the mission is over');
  if (c.type === 'endTurn') { endTurn(s); return s; }
  const u = unitOf(s, c.unit), no = (why: string | null) => { if (why) throw new Error(why); };
  if (!u || u.status !== 'up' || u.side !== s.turn) throw new Error('not that one');
  if (c.type === 'move') {
    if (u.ap < 1) throw new Error('No actions left');
    const step = stride(u), ways = walk(s, u, step * u.ap), w = ways.get(key(c.to));
    if (!canStop(w)) throw new Error('out of reach');
    const path = route(ways, c.to), used = Math.ceil(w.cost / step);
    letUp(s, u);
    u.ap -= used;
    u.hunkered = u.overwatch = false;
    march(s, u, path);
  } else if (c.type === 'shoot' || c.type === 'sidearm' || c.type === 'melee' || c.type === 'suppress') {
    no(blocked(s, u, c.type));
    const t = targetsOf(s, u, c.type).find((x) => x.id === c.target);
    if (!t) throw new Error('no shot');
    letUp(s, u); u.hunkered = false;
    // Suppressing means staying on the target.
    u.ap = c.type === 'suppress' ? 0 : u.ap - costOf(u, c.type);
    if (c.type === 'suppress') { t.suppressedBy = u.id; t.overwatch = false; tell(s, { type: 'did', id: u.id, what: 'suppress', target: t.id }); if (t.side === 'p2') wake(s, t.pod, u); }
    else fire(s, u, t, c.type === 'shoot' ? 'shot' : c.type);
  } else if (c.type === 'grenade' || c.type === 'rocket') {
    no(blocked(s, u, c.type));
    if (!canThrow(s, u, c.at, c.type)) throw new Error('out of range');
    letUp(s, u); u.ap--; u.uses[c.type]!--;
    const b = BLAST[c.type], hits = inBlast(s, c.at, c.type), broken = s.pieces.filter((p) => p.soft && Math.hypot(Math.max(p.x - c.at.x, 0, c.at.x - p.x - p.w + 1), Math.max(p.y - c.at.y, 0, c.at.y - p.y - p.h + 1)) <= b.radius).map((p) => p.id);
    s.pieces = s.pieces.filter((p) => !broken.includes(p.id));
    tell(s, { type: 'blast', id: u.id, at: c.at, how: c.type, hits: hits.map((x) => ({ id: x.id, damage: b.damage })), broken });
    for (const x of hits) if (x.status === 'down') { x.status = 'dead'; tell(s, { type: 'fell', id: x.id, dead: true }); } else hurt(s, x, b.damage, u);
    for (const x of hits) if (x.side === 'p2') wake(s, x.pod, u);
    look(s);
  } else if (c.type === 'strike') {
    no(blocked(s, u, 'strike'));
    if (!canMark(s, u, c.at)) throw new Error('out of sight');
    letUp(s, u); u.ap--; s.strikes--; s.incoming.push({ by: u.id, at: c.at });
    tell(s, { type: 'called', id: u.id, at: c.at });
  } else if (c.type === 'heal') {
    no(blocked(s, u, 'heal'));
    const t = targetsOf(s, u, 'heal').find((x) => x.id === c.target);
    if (!t) throw new Error('nobody to heal there');
    u.ap--; u.uses.heal!--;
    t.hp = Math.min(t.maxHp, t.hp + healOf(u));
    tell(s, { type: 'healed', id: u.id, target: t.id, hp: t.hp, revived: false });
  } else if (c.type === 'revive') {
    no(blocked(s, u, 'revive'));
    const t = targetsOf(s, u, 'revive').find((x) => x.id === c.target);
    if (!t) throw new Error('nobody to revive there');
    // Back on their feet, with time to get to cover or hit back; a rallying medic gives them more.
    letUp(s, u); u.ap--; Object.assign(t, { status: 'up', hp: Math.ceil(t.maxHp / 2), bleed: 0, low: true, ap: u.perks.includes('rally') ? 2 : 1 });
    tell(s, { type: 'healed', id: u.id, target: t.id, hp: t.hp, revived: true });
  } else if (c.type === 'carry') {
    no(blocked(s, u, 'carry'));
    const t = targetsOf(s, u, 'carry').find((x) => x.id === c.target);
    if (!t) throw new Error('nobody to carry there');
    letUp(s, u); u.ap--; u.carrying = t.id; t.status = 'carried';
    tell(s, { type: 'did', id: u.id, what: 'carry', target: t.id });
  } else {
    no(blocked(s, u, c.type));
    if (c.type === 'evac') {
      // Without whoever is down elsewhere: with nobody left behind, they go by themselves.
      getOut(s);
    } else if (c.type === 'plant') { u.ap--; s.fuse = s.goal === 'capital' ? HOLD : FUSE; tell(s, { type: 'planted', id: u.id }); }
    else {
      if (c.type === 'rungun') { u.ap++; u.cooldown = 4; }
      if (c.type === 'overwatch' || c.type === 'hunker') { u.ap = 0; letUp(s, u); if (c.type === 'overwatch') u.overwatch = true; else u.hunkered = true; }
      tell(s, { type: 'did', id: u.id, what: c.type });
    }
  }
  check(s);
  return s;
}

/** Hit on the move by `by`: that is the end of their turn, and they throw themselves behind the nearest cover from the shooter. */
function dive(s: GroundState, u: Unit, by: Unit, path: Tile[]) {
  u.ap = 0; u.stopped = true;
  tell(s, { type: 'stopped', id: u.id });
  const foes = up(s, other(u.side)).filter((f) => f.awake), nearest = (t: Tile) => Math.min(...foes.map((f) => range(f, t)));
  const safe = (t: Tile, f: Tile) => (sees(s, f, t) ? coverFrom(s, t, f) : 2);
  const rate = (t: Tile, cost: number) => safe(t, by) * 3 + foes.reduce((n, f) => n + safe(t, f), 0) * 0.5 - cost * 0.6;
  // They may have been hit while passing a comrade, and can't stay there: then it is back along the way they came, if need be.
  const stay = isFree(s, u, u), ways = walk(s, u, DIVE), from = nearest(u);
  let best: Tile | null = stay ? { x: u.x, y: u.y } : null, top = stay ? rate(u, 0) : -Infinity;
  // Never any nearer to the other side than they had got.
  for (const w of ways.values()) if (canStop(w) && level(s, w.t, u) && nearest(w.t) >= from - 0.01) { const v = rate(w.t, w.cost); if (v > top) { top = v; best = w.t; } }
  let way = best && !same(best, u) ? route(ways, best) : null;
  if (!best) { const at = path.findIndex((t) => same(t, u)), back = path.slice(0, at + 1).reverse(), k = back.findIndex((t) => isFree(s, t, u)); way = back.slice(0, k + 1); best = way.at(-1)!; }
  if (way) { u.x = best.x; u.y = best.y; tell(s, { type: 'move', id: u.id, path: way, scamper: true }); }
}
/** Walk a path tile by tile: anyone watching may fire, and groups may be found on the way. */
function march(s: GroundState, u: Unit, path: Tile[]) {
  let done: Tile[] = [path[0]];
  const flush = () => { if (done.length > 1) tell(s, { type: 'move', id: u.id, path: done }); done = [{ x: u.x, y: u.y }]; };
  if (u.suppressedBy) { const by = unitOf(s, u.suppressedBy); u.suppressedBy = null; if (by.status === 'up') fire(s, by, u, 'suppress'); }
  for (const t of path.slice(1)) {
    if (u.status !== 'up') return;
    u.x = t.x; u.y = t.y; done.push(t);
    const watch = up(s, other(u.side)).filter((w) => w.overwatch && u.awake && shotAt(s, w, u, { how: 'overwatch' }));
    if (watch.length) {
      flush();
      for (const w of watch) {
        if (ready(w, 'guardian')) w.spent.push('guardian'); else w.overwatch = false;
        if (!fire(s, w, u, 'overwatch')) continue;
        // A hit stops them. Whoever else is watching saves their shot for the next one.
        if (u.status === 'up') { dive(s, u, w, path); look(s); }
        return;
      }
    }
    if (up(s, 'p2').some((e) => !e.awake && up(s, 'p1').some((a) => (a === u || e === u) && sees(s, a, e)))) { flush(); look(s); if (u.side === 'p2') return; }
  }
  flush();
}
/** Everyone at the way out leaves, with whoever they carry or lies there. */
function getOut(s: GroundState) {
  for (const u of s.units) if (u.side === 'p1' && (u.status === 'up' || u.status === 'down') && atExit(s, u)) {
    const with_ = u.carrying ? unitOf(s, u.carrying) : null;
    u.status = 'out'; if (with_) with_.status = 'out';
    letUp(s, u);
    tell(s, { type: 'did', id: u.id, what: 'evac', ...(with_ ? { target: with_.id } : {}) });
  }
}
function check(s: GroundState) {
  if (s.over) return;
  // The mission is done as soon as everyone still alive is at the way out.
  const left = s.units.filter((x) => x.side === 'p1' && (x.status === 'up' || x.status === 'down'));
  if (leaving(s) && left.some((x) => x.status === 'up') && left.every((x) => atExit(s, x))) getOut(s);
  const team = s.units.filter((x) => x.side === 'p1'), out = team.filter((x) => x.status === 'out').length;
  if (up(s, 'p1').length) return;
  if (s.goal === 'capital') {
    for (const x of team) if (x.status === 'down' || x.status === 'carried') x.status = 'dead';
    s.over = { won: false, why: out ? 'Your team pulled out, and the capital stands.' : 'Nobody made it out.' };
    return tell(s, { type: 'over', ...s.over });
  }
  const won = s.fuse !== null && out > 0;
  s.over = { won, why: won ? (out === team.length ? 'The reactor is gone, and everyone is out.' : `The reactor is gone. ${out} of ${team.length} got out.`) : out ? 'Your team pulled out with the reactor still running.' : 'Nobody made it out.' };
  // Whoever is still lying out there is lost.
  for (const x of team) if (x.status === 'down' || x.status === 'carried') x.status = 'dead';
  tell(s, { type: 'over', ...s.over });
}
/** The fighters come in on every place marked this turn. */
function strikes(s: GroundState) {
  for (const { by, at } of s.incoming.splice(0)) {
    const hits = inStrike(s, at), broken = s.pieces.filter((p) => p.soft && under(at, p.x, p.y, p.w, p.h)).map((p) => p.id), from = unitOf(s, by);
    s.pieces = s.pieces.filter((p) => !broken.includes(p.id));
    tell(s, { type: 'blast', id: by, at, how: 'strike', hits: hits.map((x) => ({ id: x.id, damage: STRIKE.damage })), broken });
    for (const x of hits) if (x.status === 'down') { x.status = 'dead'; tell(s, { type: 'fell', id: x.id, dead: true }); } else hurt(s, x, STRIKE.damage, from, true);
    for (const x of hits) if (x.side === 'p2') wake(s, x.pod, from);
    look(s);
  }
}
function endTurn(s: GroundState) {
  const next = other(s.turn);
  if (s.turn === 'p1') { strikes(s); check(s); if (s.over) return; }
  // Whoever was not reached in time.
  if (next === 'p2') for (const x of s.units) if (x.status === 'down') { x.bleed--; if (x.bleed <= 0) { x.status = 'dead'; tell(s, { type: 'fell', id: x.id, dead: true }); } else tell(s, { type: 'bleeding', id: x.id, left: x.bleed }); }
  if (next === 'p1') {
    s.round++;
    if (s.goal === 'capital' && s.fuse !== null) {
      if (!holding(s)) { s.fuse = null; tell(s, { type: 'holdLost' }); }
      else if (--s.fuse <= 0) { s.over = { won: true, why: 'The command center is yours, and the capital with it.' }; tell(s, { type: 'over', ...s.over }); return; }
      else tell(s, { type: 'warned', what: 'holding', rounds: s.fuse });
    } else if (s.fuse !== null && --s.fuse <= 0) {
      // It blows: whoever has reached the way out is clear of it.
      getOut(s);
      for (const x of s.units) if (['up', 'down', 'carried'].includes(x.status) && x.side === 'p1') x.status = 'dead';
      check(s);
      return;
    }
    if (s.goal === 'sabotage' && s.fuse !== null) tell(s, { type: 'warned', what: 'blowing', rounds: s.fuse });
  }
  s.turn = next;
  for (const x of s.units) if (x.side === next) x.spent = [];
  for (const x of up(s, next)) { x.ap = ACTIONS; x.overwatch = x.hunkered = x.low = x.stopped = false; if (x.cooldown) x.cooldown--; letUp(s, x); }
  tell(s, { type: 'turn', side: next, round: s.round });
  // Taking the command center brings a counterattack at once.
  if (next === 'p2' && (landing(s) === 0 || (s.goal === 'capital' && s.fuse === HOLD))) {
    const at = [...s.map.drops].sort((a, b) => Math.min(...up(s, 'p1').map((p) => range(p, a))) - Math.min(...up(s, 'p1').map((p) => range(p, b)))).find((d) => !up(s, 'p1').some((p) => range(p, d) < 5)) ?? s.map.drops[0];
    const ids = (['trooper', nextInt(s, 2) ? 'raider' : 'trooper'] as ClassId[]).map((cls, i) => { const x = unit(`r${s.round}${i}`, 'p2', cls, CLASSES[cls].name, near(s, at), 50 + s.round); x.awake = true; x.ap = 1; s.units.push(x); return x.id; });
    tell(s, { type: 'reinforced', ids });
  }
  if (next === 'p1' && landing(s) === 0) tell(s, { type: 'warned', what: 'reinforcements', rounds: 0 });
  check(s);
}
/** Rounds until more enemies land. */
export const landing = (s: GroundState) => (s.round < LANDINGS ? LANDINGS - s.round : (EVERY - ((s.round - LANDINGS) % EVERY)) % EVERY);
