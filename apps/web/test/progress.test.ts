import { describe, expect, it } from 'vitest';
import { nextReady, pilotProgress, readyCrew, soldierProgress } from '../src/war/progress';
import * as W from '../src/war/rules';
import { TRAIN_XP } from '../src/war/soldiers';

const war = () => { const w = structuredClone(W.newWar(7, 'normal')); w.pilots.forEach((p) => { p.xp = 0; }); return w; };

describe('who can upgrade', () => {
  it('shows how far each is from the next upgrade', () => {
    const w = war(), p = w.pilots[0], x = w.soldiers[0];
    Object.assign(p, { initiative: 2, xp: 5, talents: [] }); x.xp = TRAIN_XP - 1;
    expect([pilotProgress(p), soldierProgress(x)]).toEqual([{ xp: 5, need: 6, ready: false }, { xp: TRAIN_XP - 1, need: TRAIN_XP, ready: false }]);
    p.initiative = 3; // a talent is cheaper than the next initiative
    expect(pilotProgress(p)).toMatchObject({ need: 4, ready: true });
    x.trained = 'close';
    expect(soldierProgress(x)).toMatchObject({ need: null, ready: false });
  });
  it('lists pilots, then soldiers, but not the lost; and nobody once the war is over', () => {
    const w = war(), ids = [w.pilots[1].id, w.soldiers[2].id];
    w.pilots[1].xp = 20; w.pilots[2].xp = 20; w.pilots[2].status = 'captured'; w.soldiers[2].xp = 9; w.soldiers[3].xp = 9; w.soldiers[3].dead = true;
    expect(readyCrew(w).map((r) => r.key)).toEqual([`p:${ids[0]}`, `s:${ids[1]}`]);
    expect(readyCrew({ ...w, result: 'won' })).toEqual([]);
  });
  it('goes round those who are ready, and stops when nobody else is', () => {
    const r = [{ key: 'b' }, { key: 'd' }], order = ['a', 'b', 'c', 'd', 'join'];
    expect(['a', 'b', 'c', 'd', 'join'].map((k) => nextReady(r, order, k)!.key)).toEqual(['b', 'd', 'd', 'b', 'b']);
    expect(nextReady([{ key: 'b' }], order, 'b')).toBeNull();
  });
});
