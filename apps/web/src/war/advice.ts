// The best order each leader could give this turn, for the map to point at. It only uses what the player can see.
// Following it won about half of the simulated wars (docs/WAR.md). Measure again after changing it.
import { FLEET_SHIPS } from '@xw/fleet';
import * as W from './rules';
import type { Leader, MissionKind, SystemId, War } from './rules';

/** What to open at a world: an attack, a mission, a landing, or a fleet's move there. */
export type OrderKind = 'attack' | 'breakthrough' | 'move' | Exclude<MissionKind, 'defend'> | 'capital' | 'raid';
/** `at` and `kind`: the order. Without them there is nothing to do, and `text` says why. `fleet`: which one moves. */
export interface Advice { leader: Leader; given: boolean; text: string; at?: SystemId; kind?: OrderKind; fleet?: number }

const worthOf = (ships: { typeId: string; left?: number }[], squadrons: number) => ships.reduce((n, x) => n + FLEET_SHIPS[x.typeId].points * (0.4 + 0.6 * (x.left ?? 1)), 0) + squadrons * 11;
/** How your fleets in reach compare with what would meet them: 1 is even. */
export function odds(w: War, id: SystemId): number {
  const p = W.fullPlan(w, id), d = W.defenseOf(w, id);
  const mine = worthOf(p.ships.map((r) => { const x = W.shipAt(w, r)!, h = W.fullHull(x); return { typeId: x.typeId, left: (h - x.damage) / h }; }), p.squadrons.length);
  return mine / Math.max(1, worthOf(d.ships.map((x) => ({ typeId: x.typeId, left: x.from === 'garrison' && w.systems[id].crippled ? 0.7 : 1 })), d.squadrons.length));
}
export const oddsText = (o: number) => (o >= 1.5 ? 'You are much stronger' : o >= 1.1 ? 'You are stronger' : o >= 0.85 ? 'An even fight' : 'They are stronger');
/** The worlds still to take, the one to work on first: whichever has come furthest, then the nearest to home. */
const ORDER: SystemId[] = ['relay', 'depot', 'gate', 'blackreef'];
export function targets(w: War): SystemId[] {
  const far = (id: SystemId) => (W.holdsOrbit(w, id) ? -10 : 0) - w.systems[id].skies * 5 + ORDER.indexOf(id);
  return ORDER.filter((id) => w.systems[id].owner === 'enemy' && W.intelOf(w, id) > 0).sort((a, b) => far(a) - far(b));
}
/** The next of your worlds on the way from `from` to one beside `goal`; null if it is there already, or cut off. */
function stepTo(w: War, from: SystemId, goal: SystemId): SystemId | null {
  const paths: SystemId[][] = [[from]], seen = new Set([from]);
  for (const p of paths) {
    const here = p[p.length - 1];
    if (W.SYSTEMS[here].links.includes(goal)) return p[1] ?? null;
    for (const x of W.SYSTEMS[here].links) if (!seen.has(x) && w.systems[x].owner === 'you') { seen.add(x); paths.push([...p, x]); }
  }
  return null;
}
const name = (id: SystemId) => W.SYSTEMS[id].name;

function admiral(w: War): Omit<Advice, 'leader' | 'given'> {
  const held = W.SYSTEM_IDS.filter((x) => W.holdsOrbit(w, x)), goals = targets(w).filter((x) => !held.includes(x));
  // A fleet over a world is how it is taken: it stays.
  const free = w.fleets.filter((f) => !f.moved && !held.includes(f.at));
  const open = goals.find((x) => !W.needsBattle(w, x) && W.inReach(w, x).some((f) => free.includes(f)));
  if (open) return { at: open, kind: 'move', fleet: W.inReach(w, open).find((f) => free.includes(f))!.id, text: `Nobody guards ${name(open)}. Move in.` };
  const fights = w.used.admiral ? [] : goals.filter((x) => W.needsBattle(w, x) && W.inReach(w, x).some((f) => free.includes(f)) && W.inReach(w, x).every((f) => free.includes(f))), late = w.turn >= W.LAST_TURN - 4;
  const best = fights.find((x) => odds(w, x) >= (late ? 0.6 : 0.95));
  if (best) return { at: best, kind: 'attack', text: `Attack ${name(best)}. ${oddsText(odds(w, best))}.` };
  // Nothing to attack from here: everyone else comes up toward the front, a world at a time.
  const goal = goals[0], moving = goal && free.map((f) => ({ f, via: stepTo(w, f.at, goal) })).find((x) => x.via && W.canMove(w, x.f.id, x.via));
  if (moving) return { at: moving.via!, kind: 'move', fleet: moving.f.id, text: `Bring the ${W.fleetName(moving.f.id)} up to ${name(moving.via!)}.` };
  return { text: held.length && !free.length ? `Holding ${name(held[0])}'s orbit.` : fights.length ? `${name(fights[0])} is too strong for now. Repair, refit or build in Ships.` : 'No attack to make this turn.' };
}

function ace(w: War): Omit<Advice, 'leader' | 'given'> {
  const can = (kind: Exclude<MissionKind, 'defend'>) => [...targets(w), ...W.SYSTEM_IDS].find((x) => W.canFlyMission(w, x, kind));
  const at = (kind: Exclude<MissionKind, 'defend'>, text: (n: string) => string) => { const id = can(kind); return id && { at: id, kind, text: text(name(id)) }; };
  const jail = at('rescue', (n) => `Free the pilots held at ${n}.`), skies = at('skies', (n) => `Win the skies over ${n}.`);
  if (jail || skies) return (jail || skies)!;
  if (!W.fightersReady(w)) return { text: 'The fighters are resting this turn.' };
  const next = targets(w).find((x) => !W.holdsOrbit(w, x));
  const prepare = (kind: 'sabotage' | 'spy', text: string) => next && W.canFlyMission(w, next, kind) && { at: next, kind, text };
  return prepare('sabotage', next ? `Cripple ${name(next)}'s biggest ship.` : '') || at('convoy', (n) => `Raid the convoy at ${n}.`) || prepare('spy', next ? `Spy on ${name(next)}.` : '') || { text: 'No mission in range.' };
}

function general(w: War): Omit<Advice, 'leader' | 'given'> {
  const open = targets(w).find((x) => !W.groundProblem(w, x, 'capital'));
  if (open) return { at: open, kind: 'capital', text: `Take ${name(open)}'s capital.` };
  // A reactor raid costs soldiers the capital needs, and won no more wars: it is left to the player.
  const next = targets(w)[0];
  return { text: !next ? 'Nowhere to land.' : w.systems[next].skies && W.holdsOrbit(w, next) ? w.troops ? `${name(next)}'s capital opens next turn.` : 'Recruit a company in Ships first.' : `Waiting for ${name(next)}'s skies.` };
}

/** One line for each leader, in the order they are best given. */
export function advise(w: War): Advice[] {
  const of = { admiral, ace, general };
  return (['general', 'ace', 'admiral'] as Leader[]).map((leader) => {
    const given = w.used[leader], a = W.canPlay(w) ? of[leader](w) : { text: 'Waiting.' };
    return given && !a.at ? { leader, given, text: 'Order given.' } : { leader, given, ...a };
  });
}
