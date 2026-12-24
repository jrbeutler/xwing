import { describe, expect, it } from 'vitest';
import { attention, badgeFor } from '../src/war/attention';
import * as W from '../src/war/rules';

const texts = (w: W.War) => attention(w).map((n) => n.text).join(' ');

describe('what needs attention', () => {
  it('raiders at the door come first, and everything else waits', () => {
    const w = { ...W.newWar(7), attack: 'relay' as const };
    expect(attention(w)[0]).toMatchObject({ place: 'map', kind: 'alarm', at: 'relay' });
    expect(attention(w).every((n) => n.place === 'map')).toBe(true);
    expect(badgeFor(attention(w), 'map').badge).toBe('!');
    expect(badgeFor(attention(w), 'shipyard')).toEqual({});
  });

  it('counts pilots who can train, and stops once they cannot', () => {
    const w = W.newWar(7);
    expect(texts(w)).not.toContain('can train');
    w.pilots[1].xp = 20;
    expect(texts(w)).toContain('1 pilot can train.');
    expect(badgeFor(attention(w), 'pilots').badge).toBe('1');
  });

  it('only mentions what the player can afford, and says when a finished ship is waiting', () => {
    const w = W.newWar(7);
    w.supplies = 0; w.fleet.ships[0].damage = 2;
    expect(texts(w)).not.toMatch(/repaired|slip|commander/);
    w.supplies = 9;
    expect(texts(w)).toMatch(/1 ship can be repaired.*no commander.*2 slips free/);
    w.fleet.at = 'relay'; w.reserve = [{ typeId: 'warden', damage: 0 }];
    expect(texts(w)).toContain('Warden Frigate waiting at Haven');
  });

  it('is quiet when the war is over', () => {
    expect(attention({ ...W.newWar(7), result: 'won' })).toEqual([]);
  });
});
