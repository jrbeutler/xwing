import { describe, expect, it } from 'vitest';
import { COMMANDERS, FLEET_UPGRADES } from '@xw/fleet';
import { gearBadge, gearChip, gearTag, hasGlyph } from '../src/fleet/gearIcons';
import { chosenPoints, fitChoice, randomFleet, removeShip, type FleetChoice } from '../src/fleet/fleetChoice';

const choice = (): FleetChoice => ({
  versus: 'ai', budget: 250, table: 'standard', obstacles: true, deploy: true,
  fleets: { p1: ['bastion', 'lancer', 'lancer'], p2: ['tyrant'] }, squadrons: { p1: [], p2: [] },
  upgrades: { p1: [['armor-belt'], [], ['flank-shields']], p2: [[]] }, commanders: { p1: { id: 'voss', ship: 1 }, p2: null },
});

describe('fleet gear icons', () => {
  it('has a glyph for every fleet upgrade and commander', () => {
    for (const id of [...Object.keys(FLEET_UPGRADES), ...Object.keys(COMMANDERS)]) expect(hasGlyph(id), id).toBe(true);
  });
  it('shows the name, uses left, and a dashed badge when used up', () => {
    expect(gearTag('armor-belt')).toContain('Armor Belt');
    expect(gearChip('blast-doors', 1)).toContain('1 left');
    expect(gearChip('blast-doors', 0)).toContain('used up');
    expect(gearBadge('blast-doors', false)).not.toContain('is-earned');
  });
});

describe('the fleet choice', () => {
  it('counts gear in the points', () => {
    const c = choice(), bare = { ...choice(), upgrades: { p1: [], p2: [] }, commanders: { p1: null, p2: null } };
    expect(chosenPoints(c, 'p1') - chosenPoints(bare, 'p1')).toBe(FLEET_UPGRADES['armor-belt'].points + FLEET_UPGRADES['flank-shields'].points + COMMANDERS.voss.points);
  });
  it('removing a ship takes its upgrades and keeps the others\' and the flagship in step', () => {
    const c = choice();
    removeShip(c, 'p1', 0);
    expect(c.fleets.p1).toEqual(['lancer', 'lancer']);
    expect(c.upgrades.p1).toEqual([[], ['flank-shields']]);
    expect(c.commanders.p1).toEqual({ id: 'voss', ship: 0 });
    removeShip(c, 'p1', 0);
    expect(c.commanders.p1).toEqual({ id: 'voss', ship: 0 });
    removeShip(c, 'p1', 0);
    expect(c.commanders.p1).toBeNull();
  });
  it('loads a setup saved before there was gear, and drops gear that no longer fits', () => {
    const old = choice() as Partial<FleetChoice> & FleetChoice;
    delete (old as Partial<FleetChoice>).upgrades;
    delete (old as Partial<FleetChoice>).commanders;
    fitChoice(old);
    expect(old.upgrades.p1).toEqual([[], [], []]);
    expect(old.commanders.p1).toBeNull();
    const bad = choice();
    bad.upgrades.p1 = [['nope', 'armor-belt'], ['hangar-crews']];
    bad.commanders.p1 = { id: 'venn', ship: 0 };
    fitChoice(bad);
    expect(bad.upgrades.p1).toEqual([['armor-belt'], [], []]);
    expect(bad.commanders.p1).toBeNull();
  });
  it('random fleets stay within the budget with their gear', () => {
    for (const b of [150, 200, 250, 300]) for (let i = 0; i < 30; i++) {
      const c = choice();
      const r = randomFleet('coalition', b);
      Object.assign(c.fleets, { p1: r.ships }); Object.assign(c.squadrons, { p1: r.squadrons });
      Object.assign(c.upgrades, { p1: r.upgrades }); Object.assign(c.commanders, { p1: r.commander });
      expect(chosenPoints(c, 'p1')).toBeLessThanOrEqual(b);
    }
  });
});
