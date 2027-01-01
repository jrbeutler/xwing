import { ACTIONS, BLAST, CLASSES, HOLD_REACH } from './content';
import { applyGround, atExit, blocked, canMark, canThrow, inBlast, inStrike, other, shotAt, targetsOf } from './game';
import { canStop, coverFrom, faces, level, range, same, sees, stride, up, walk } from './grid';
import type { GroundCommand, GroundReport, GroundState, Tile, Unit } from './types';

/** Expected harm of a shot, worth more when it could finish the target. */
const value = (s: GroundState, a: Unit, b: Unit, how: 'shot' | 'sidearm' | 'melee' = 'shot', from: Tile = a) => {
  const o = shotAt(s, a, b, { how, from });
  if (!o) return 0;
  const mean = (o.min + o.max) / 2 + (o.crit / 100) * 2.5;
  return (o.chance / 100) * (Math.min(mean, b.hp) + (mean >= b.hp ? 3 : 0));
};
const bestShot = (s: GroundState, u: Unit, from: Tile = u) => up(s, other(u.side)).filter((t) => t.awake || u.side === 'p1').map((t) => ({ t, v: value(s, u, t, 'shot', from) })).sort((a, b) => b.v - a.v)[0];
/** How exposed a tile is to the enemies who know of us. */
const risk = (s: GroundState, u: Unit, at: Tile) => up(s, other(u.side)).filter((f) => f.awake).reduce((n, f) => { const o = shotAt(s, f, u, { from: f, to: at }); return n + (o ? (o.chance / 100) * (coverFrom(s, at, f) ? 3 : 4.5) : 0); }, 0);

/** Steps from everywhere to `goal`, walking round pieces (not units). */
function field(s: GroundState, goal: Tile): (t: Tile) => number {
  const ghost = { ...s.units[0], x: goal.x, y: goal.y, id: '' } as Unit, bare = { ...s, units: [] } as GroundState, w = walk(bare, ghost, 80);
  return (t) => w.get(t.y * 100 + t.x)?.cost ?? 60;
}

/**
 * The next command for whoever's turn it is. For the player's side it also heads for the reactor, then the way out.
 * `care` is how much it minds being shot at.
 */
export function groundDecide(s: GroundState, care = 0.8): GroundCommand {
  const mine = up(s, s.turn), foes = up(s, other(s.turn)), hot = foes.some((f) => f.awake && mine.some((m) => sees(s, m, f)));
  const taken = s.goal === 'capital' && s.fuse !== null;
  // Everyone who can walk is there: whoever is down elsewhere is left.
  for (const u of mine) if (!blocked(s, u, 'evac')) return { type: 'evac', unit: u.id };
  for (const u of mine) {
    if (u.ap < 1) continue;
    if (!u.awake) { const c = stroll(s, u); if (c) return c; continue; }
    if (s.turn === 'p1' && !blocked(s, u, 'plant')) return { type: 'plant', unit: u.id };
    if (!blocked(s, u, 'revive')) {
      const t = targetsOf(s, u, 'revive')[0];
      if (t) return { type: 'revive', unit: u.id, target: t.id };
      // Someone is down and can be reached with an action to spare.
      const down = s.units.filter((x) => x.side === u.side && x.status === 'down');
      const w = down.length && u.ap > 1 ? [...walk(s, u, stride(u) * (u.ap - 1)).values()].filter((w) => canStop(w) && down.some((d) => range(w.t, d) <= 1.5 && level(s, w.t, d))).sort((a, b) => a.cost - b.cost)[0] : undefined;
      if (w) return { type: 'move', unit: u.id, to: w.t };
    }
    if (!blocked(s, u, 'heal')) { const t = targetsOf(s, u, 'heal').find((x) => x.hp <= x.maxHp - 4); if (t) return { type: 'heal', unit: u.id, target: t.id }; }
    // An air strike: two or more enemies who know of us, and none of ours.
    if (!blocked(s, u, 'strike')) for (const f of foes) if (f.awake) for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
      const at = { x: f.x + dx, y: f.y + dy }, hit = canMark(s, u, at) ? inStrike(s, at) : [];
      if (hit.length > 1 && hit.every((x) => x.side !== u.side && !s.incoming.some((i) => Math.max(Math.abs(i.at.x - x.x), Math.abs(i.at.y - x.y)) <= 1))) return { type: 'strike', unit: u.id, at };
    }
    // Explosives: two or more enemies, or one it would finish, and none of ours.
    for (const how of ['rocket', 'grenade'] as const) if (!blocked(s, u, how)) for (const f of foes) if (f.awake && mine.some((m) => sees(s, m, f))) for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const at = { x: f.x + dx, y: f.y + dy };
      if (!canThrow(s, u, at, how)) continue;
      const hit = inBlast(s, at, how);
      if (!hit.some((x) => x.side === u.side) && (hit.filter((x) => x.status === 'up').length > 1 || (f.hp <= BLAST[how].damage && coverFrom(s, f, u)))) return { type: how, unit: u.id, at };
    }
    const canFire = !blocked(s, u, 'shoot'), now = canFire ? bestShot(s, u) : undefined;
    // Hand to hand, when it beats what the gun would do for the same actions.
    if (!blocked(s, u, 'melee')) { const t = targetsOf(s, u, 'melee').map((f) => ({ f, v: value(s, u, f, 'melee') })).sort((a, b) => b.v - a.v)[0]; if (t && t.v > (now?.v ?? 0) / CLASSES[u.cls].weapon.cost) return { type: 'melee', unit: u.id, target: t.f.id }; }
    const here = risk(s, u, u);
    const goal = s.turn === 'p2' ? foes.slice().sort((a, b) => range(a, u) - range(b, u))[0] : s.fuse === null || taken ? s.map.reactor : s.map.evac[4];
    if (!goal) return { type: 'endTurn' };
    const near = field(s, s.turn === 'p1' && (s.fuse === null || taken) ? { x: s.map.reactor.x, y: s.map.reactor.y - 1 } : goal), want = Math.min(...[3, 6].slice(CLASSES[u.cls].weapon.kind === 'shotgun' ? 0 : 1));
    const leaving = s.turn === 'p1' && s.fuse !== null && !taken, pull = leaving ? 1.2 : hot ? 0.12 : 0.5;
    // Out of contact, a careful team moves up together, one bound each, and covers the rest with overwatch.
    const creep = s.turn === 'p1' && !leaving && !hot && care > 0, rear = Math.max(...mine.map((m) => near(m)));
    if (creep && (u.ap < ACTIONS || near(u) < rear - 5)) { if (!blocked(s, u, 'overwatch')) return { type: 'overwatch', unit: u.id }; continue; }
    const place = (t: Tile) => (leaving && atExit(s, t) ? 4 : 0) + (taken && s.turn === 'p1' && range(t, s.map.reactor) > HOLD_REACH ? -4 : 0) + (care ? Math.min(3, faces(s, t).reduce((n: number, f) => n + f, 0)) * 0.25 : 0) + (creep && near(t) < rear - 7 ? -9 : 0) -risk(s, u, t) * (leaving ? care * 0.4 : care) - (s.turn === 'p2' ? Math.max(0, near(t) - want) * 0.25 : hot && !leaving ? 0 : near(t) * pull);
    // How many times it could fire with this many actions; each after the first counts for less.
    const gun = CLASSES[u.cls].weapon.cost, shots = (ap: number) => [0, 1, 1.7, 2.2, 2.6][Math.floor(ap / gun)];
    let best: { v: number; c: GroundCommand } = { v: place(u) + (now?.v ?? 0) * shots(u.ap) * (leaving ? 0.5 : 1), c: now && now.v > 0.5 ? { type: 'shoot', unit: u.id, target: now.t.id } : { type: 'endTurn' } };
    const step = stride(u);
    for (const w of walk(s, u, step * u.ap).values()) if (canStop(w)) {
      const used = Math.ceil(w.cost / step), left = shots(u.ap - used);
      if (used > 1 && s.turn === 'p1' && !leaving && !hot) continue;
      const v = place(w.t) + (left ? (bestShot(s, u, w.t)?.v ?? 0) * left : 0) - 0.15 - (used - 1) * 0.3;
      if (v > best.v) best = { v, c: { type: 'move', unit: u.id, to: w.t } };
    }
    if (best.c.type !== 'endTurn') return best.c;
    if (!blocked(s, u, 'sidearm')) { const t = foes.map((f) => ({ f, v: value(s, u, f, 'sidearm') })).sort((a, b) => b.v - a.v)[0]; if (t && t.v > 0.4) return { type: 'sidearm', unit: u.id, target: t.f.id }; }
    if (now && now.v > 0 && !blocked(s, u, 'suppress')) return { type: 'suppress', unit: u.id, target: now.t.id };
    if (!blocked(s, u, 'overwatch')) return { type: 'overwatch', unit: u.id };
    if (!blocked(s, u, 'hunker') && here > 0) return { type: 'hunker', unit: u.id };
  }
  return { type: 'endTurn' };
}
/** Everyone still standing comes home; whoever was left lying when it ended does not, unless the place was won. */
export function groundReport(s: GroundState): GroundReport {
  const won = !!s.over?.won;
  return { won, rounds: s.round, soldiers: s.units.filter((u) => u.side === 'p1').map((u) => ({ home: ['up', 'out'].includes(u.status) || (won && u.status !== 'dead'), kills: u.kills, downs: u.downs })) };
}
/** Fight it out without the player, about as well as a careful one. */
export function autoGround(s: GroundState): GroundReport {
  for (let i = 0; i < 1500 && !s.over; i++) s = applyGround(s, groundDecide(s, 0.6));
  return groundReport(s);
}
/** A group that knows nothing walks its beat, slowly and together. */
function stroll(s: GroundState, u: Unit): GroundCommand | null {
  const beat = s.map.pods[u.pod];
  if (!beat || u.ap < ACTIONS) return null;
  const to = s.round % 6 < 3 ? beat.at : beat.walk, all = [...walk(s, u, 3).values()].filter(canStop).sort((a, b) => range(a.t, to) - range(b.t, to))[0];
  return all && range(all.t, to) < range(u, to) - 0.5 && !same(all.t, u) ? { type: 'move', unit: u.id, to: all.t } : null;
}
