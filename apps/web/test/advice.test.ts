import { describe, expect, it } from 'vitest';
import { advise } from '../src/war/advice';
import * as W from '../src/war/rules';
import type { Leader, War } from '../src/war/rules';

const war = (f: (w: War) => void = () => {}) => { const w = W.newWar(7, 'normal'); w.raiders = []; w.due = []; f(w); return w; };
const of = (w: War, leader: Leader) => advise(w).find((a) => a.leader === leader)!;
/** The first fleet over the Depot, whose ships are gone. */
const over = (f: (w: War) => void = () => {}) => war((w) => { w.turn = 4; w.fleets[0].at = 'depot'; Object.assign(w.systems.depot, { ships: [], squadrons: [], orbitOn: 2 }); f(w); });

describe('the best order for each leader', () => {
  it('a new war starts with an attack the fleet can win, and nothing for the General', () => {
    expect(of(war(), 'admiral')).toMatchObject({ kind: 'attack', at: 'depot', given: false });
    expect(of(war(), 'general').at).toBeUndefined();
  });

  it('follows a world through its steps: orbit, skies, capital', () => {
    expect(of(over(), 'ace')).toMatchObject({ kind: 'skies', at: 'depot' });
    const won = over((w) => { w.systems.depot.skies = 1; w.systems.depot.skiesOn = 3; });
    expect(of(won, 'general')).toMatchObject({ kind: 'capital', at: 'depot' });
    expect(of(won, 'admiral').at).toBeUndefined(); // the fleet has to stay
  });

  it('brings a fleet at home up toward a front two worlds away', () => {
    const w = war((n) => { for (const id of ['depot', 'gate'] as const) Object.assign(n.systems[id], { owner: 'you', ships: [], squadrons: [] }); });
    const a = of(w, 'admiral');
    expect(a).toMatchObject({ kind: 'move', fleet: 1 });
    expect(['relay', 'depot']).toContain(a.at);
    expect(W.canMove(w, 1, a.at!)).toBe(true);
  });

  it('only suggests orders the rules allow, and none once they are given', () => {
    for (const w of [war(), over(), over((n) => { n.systems.depot.skies = 2; n.systems.depot.skiesOn = 3; })]) for (const a of advise(w)) {
      if (!a.at) continue;
      if (a.kind === 'move') expect(W.canMove(w, a.fleet!, a.at)).toBe(true);
      else if (a.kind === 'breakthrough') expect(W.breakthroughProblem(w, a.at)).toBeNull();
      else if (a.kind === 'attack') expect(W.planProblem(w, a.at, W.fullPlan(w, a.at))).toBeNull();
      else if (a.kind === 'capital' || a.kind === 'raid') expect(W.groundProblem(w, a.at, a.kind)).toBeNull();
      else expect(W.canFlyMission(w, a.at, a.kind!)).toBe(true);
    }
    const used = advise(war((w) => { w.used = { admiral: true, ace: true, general: true }; w.fleets[0].moved = true; }));
    expect(used.every((a) => a.given && !a.at)).toBe(true);
  });
});
