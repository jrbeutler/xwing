import { describe, expect, it } from 'vitest';
import { createFleetGame, squadronAttackOptions, squadronHull, type FleetSetup } from '../src';

const setup = (seed: number, leader: { name: string; initiative: number } | null): FleetSetup => ({
  seed, players: [{ id: 'p1', name: 'A', faction: 'coalition' }, { id: 'p2', name: 'B', faction: 'syndicate' }],
  fleets: { p1: ['lancer'], p2: ['cutter'] }, squadrons: { p1: ['kestrelSq'], p2: ['waspSq'] }, leaders: { p1: [leader], p2: [] },
});

describe('squadron leaders', () => {
  it('any leader adds a point of hull', () => {
    const hull = (n: number | null) => squadronHull(createFleetGame(setup(1, n === null ? null : { name: 'Vale', initiative: n })).squadrons[0]);
    expect([hull(null), hull(3), hull(4)]).toEqual([5, 6, 6]);
  });

  it('an ace adds one blue shot to every attack, against squadrons and ships', () => {
    const pools = (leader: { name: string; initiative: number } | null, at: 'squadron' | 'ship') => {
      const s = createFleetGame(setup(1, leader)), q = s.squadrons[0], foe = at === 'ship' ? s.ships[1] : s.squadrons[1];
      q.pose = { ...foe.pose, x: foe.pose.x + (at === 'ship' ? 60 : 40) };
      if (at === 'ship') s.squadrons[1].destroyed = true;
      return squadronAttackOptions(s, q).map((o) => o.pool.blue);
    };
    const vale = { name: 'Vale', initiative: 4 };
    expect(pools({ name: 'Dax', initiative: 3 }, 'squadron')).toEqual([3]);
    expect(pools(null, 'squadron')).toEqual([3]);
    expect(pools(vale, 'squadron')).toEqual([4]);
    expect(pools(null, 'ship')[0]).toBe(1);
    expect(pools(vale, 'ship')[0]).toBe(2);
  });
});
