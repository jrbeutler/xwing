import { describe, expect, it } from 'vitest';
import { apply, createFleetGame, type FleetState } from '@xw/fleet';
import { orderTimeline } from '../src/fleet/orders';

const game = () => createFleetGame({ seed: 3, players: [{ id: 'p1', name: 'A', faction: 'coalition' }, { id: 'p2', name: 'B', faction: 'syndicate' }], fleets: { p1: ['warden'], p2: ['cutter'] } });
const line = (s: FleetState, draft?: Parameters<typeof orderTimeline>[2]) => orderTimeline(s, s.ships.find((x) => x.owner === 'p1')!, draft).map((o) => `${o.round} ${o.when} ${o.command}${o.saved ? ' saved' : ''}${o.draft ? ' draft' : ''}`);

describe('order timeline', () => {
  it('follows orders from being picked, through the turn, into the past', () => {
    let s = game();
    const [w, c] = [s.ships.find((x) => x.owner === 'p1')!.id, s.ships.find((x) => x.owner === 'p2')!.id];
    expect(line(s, ['navigate', 'repair'])).toEqual(['1 now navigate draft', '2 next repair draft']);
    s = apply(s, { type: 'setDials', player: 'p1', dials: { [w]: ['navigate', 'repair'] } });
    s = apply(s, { type: 'setDials', player: 'p2', dials: { [c]: ['navigate'] } });
    expect(line(s)).toEqual(['1 now navigate', '2 next repair']);
    s.pending = { kind: 'activate', player: 'p1' }; // whoever has the initiative
    s = apply(s, { type: 'activate', player: 'p1', shipId: w });
    expect(line(s)).toEqual(['1 now navigate', '2 next repair']);
    s = apply(s, { type: 'reveal', player: 'p1', bank: true });
    expect(line(s)).toEqual(['1 now navigate saved', '2 next repair']);
    // The next round, planning again.
    const later = structuredClone(s);
    later.round = 2; later.active = null; later.pending = { kind: 'commands', players: ['p1'] };
    later.log.push({ type: 'round', round: 2 });
    expect(line(later, ['concentrate'])).toEqual(['1 past navigate saved', '2 now repair', '3 next concentrate draft']);
  });
});
