import { describe, expect, it } from 'vitest';
import { FLEET_SHIPS, createFleetGame } from '@xw/fleet';
import { carrierFor, hasBay, lanesOf } from '../src/fleet/launch';

const game = (p1: string[], p2: string[]) => createFleetGame({
  seed: 1, players: [{ id: 'p1', name: 'A', faction: 'coalition' }, { id: 'p2', name: 'B', faction: 'syndicate' }], fleets: { p1, p2 }, squadrons: { p1: ['kestrelSq'], p2: ['waspSq'] },
});

describe('launching from a carrier', () => {
  it('uses the nearest friendly ship with a bay', () => {
    const g = game(['lancer', 'warden', 'bastion'], ['cutter']);
    g.squadrons[0].pose = { ...g.ships[2].pose };
    expect(carrierFor(g.squadrons[0], g.ships)?.typeId).toBe('bastion');
    expect(carrierFor(g.squadrons[0], g.ships, [g.ships[2].id])?.typeId).toBe('warden');
    g.ships[1].destroyed = g.ships[2].destroyed = true;
    expect(carrierFor(g.squadrons[0], g.ships)).toBeNull();
  });
  it('leaves a fleet without a bay alone, even beside an enemy carrier', () => {
    const g = game(['warden'], ['cutter', 'marauder']);
    expect(carrierFor(g.squadrons[1], g.ships)).toBeNull();
  });
  it('has a lane for each of a squadron\'s three fighters, ending clear of the hull', () => {
    for (const d of Object.values(FLEET_SHIPS).filter((x) => hasBay(x.id))) for (const side of [1, -1] as const) {
      const lanes = lanesOf(d.id, side);
      expect(lanes).toHaveLength(3);
      for (const l of lanes) { const [x, y, z] = l.path[l.path.length - 1]; expect(x > d.footprint.l / 2 || Math.abs(z) > d.footprint.w / 2 || y > 40).toBe(true); }
    }
  });
});
