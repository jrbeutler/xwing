import { describe, expect, it } from 'vitest';
import { SHIP_TYPES, UPGRADES } from '@xw/engine';
import { badge, glyphFor, grantItems, initials, itemIcon, itemInfo, lootGrid, lootTile, pips } from '../src/upgradeIcons';

describe('upgrade icons', () => {
  it('has its own glyph for every upgrade and every hull', () => {
    for (const id of Object.keys(UPGRADES)) expect(glyphFor(id).kind, id).toBe('item');
    for (const hull of Object.keys(SHIP_TYPES)) expect(glyphFor(`ship:${hull}`).kind, hull).toBe('item');
  });

  it('gives every upgrade and hull a name, slot label and color', () => {
    for (const id of Object.keys(UPGRADES)) {
      const info = itemInfo(id);
      expect(info.name).toBe(UPGRADES[id].name);
      expect(info.slotLabel, id).not.toBe('');
      expect(info.colorVar, id).toMatch(/^--slot-/);
    }
    expect(itemInfo('ship:javelin')).toMatchObject({ name: 'Javelin Interceptor', slot: 'ship', colorVar: '--slot-ship' });
  });

  it('falls back to initials for unknown items and a generic ship for unknown hulls, without throwing', () => {
    expect(glyphFor('tactical-gizmo').kind).toBe('initials');
    expect(badge('tactical-gizmo')).toContain('>TG<');
    expect(lootTile('tactical-gizmo', { count: 1, earned: false })).toContain('TG');
    expect(glyphFor('ship:mystery').kind).toBe('slot');
    expect(itemInfo('ship:mystery').name).toBe('mystery');
    expect(initials('Fire-Control System')).toBe('FC');
    expect(initials('')).toBe('?');
  });

  it('keeps the name as text and escapes it', () => {
    const b = badge('<b>&x', { earned: true });
    expect(b).toContain('aria-label="&lt;b&gt;&amp;x"');
    expect(b).not.toContain('<b>');
    expect(badge('hull-plating')).toContain('title="Hull Plating · Modification"');
    expect(lootTile('hull-plating', { count: 2, earned: true })).toContain('>Hull Plating<');
  });

  it('tints an icon with its slot color only when asked', () => {
    expect(itemIcon('proton-torpedoes', 16, true)).toContain('style="color:var(--slot-ord)"');
    expect(itemIcon('proton-torpedoes')).not.toContain('style=');
  });

  it('collapses a grant into items with counts, ships first', () => {
    expect(grantItems({ upgrades: ['hull-plating', 'hull-plating', 'autocannon'], ships: [{ hull: 'javelin', name: 'J1' }, { hull: 'javelin', name: 'J2' }], note: '' }))
      .toEqual([{ item: 'ship:javelin', count: 2, names: ['J1', 'J2'] }, { item: 'hull-plating', count: 2 }, { item: 'autocannon', count: 1 }]);
    expect(grantItems(undefined)).toEqual([]);
    expect(lootGrid([])).toBe('');
  });

  it('hides decorative badges from assistive tech but keeps the label otherwise', () => {
    const d = badge('hull-plating', { decorative: true });
    expect(d).toContain('aria-hidden="true"');
    expect(d).not.toContain('role=');
    expect(d).not.toContain('aria-label');
    expect(badge('hull-plating')).toContain('role="img" aria-label="Hull Plating"');
  });

  it('shows given names on a loot tile, escaped, and describes count and state to screen readers', () => {
    const t = lootTile('ship:javelin', { count: 2, earned: false, names: ['Javelin 1', '<i>Kord\'s</i>'] });
    expect(t).toContain('<div class="loot-names">Javelin 1, &lt;i&gt;Kord\'s&lt;/i&gt;</div>');
    expect(t).toContain('(Javelin 1, &lt;i&gt;');
    expect(t).toContain('class="loot-x" aria-hidden="true">×2<');
    expect(t).toContain('×2, not yet earned');
    expect(t).not.toContain('<i>Kord');
    const one = lootTile('hull-plating', { count: 1, earned: true });
    expect(one).not.toContain('loot-x');
    expect(one).toContain('>earned<');
    expect(one).not.toContain('loot-names');
  });

  it('draws pips for what is held, capped at the count', () => {
    const p = pips(3, 2);
    expect(p.match(/ub-pip on/g)?.length).toBe(2);
    expect(p).toContain('2 of 2');
    expect(pips(0, 2).match(/ub-pip"/g)?.length).toBe(2);
  });
});
