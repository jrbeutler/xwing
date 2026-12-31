import { describe, expect, it } from 'vitest';
import { CLASSES, createGroundGame, REACTOR, type GroundState, type Unit } from '@xw/ground';
import { IN, OUT, ringCentre, wedgeAt } from './radial';
import { ITEMS, MOST, ringItems } from './radialItems';

const game = () => createGroundGame({ seed: 1, map: REACTOR });
const of = (s: GroundState, cls: Unit['cls']) => s.units.find((u) => u.cls === cls)!;
const ids = (s: GroundState, u: Unit) => ringItems(s, u).map((i) => i.id);

describe('what goes on the ring', () => {
  it('leads with moving and the gun by name, and leaves out reload when full', () => {
    const s = game(), list = ringItems(s, of(s, 'assault'));
    expect(list.slice(0, 2).map((i) => i.name)).toEqual(['Move', CLASSES.assault.weapon.name]);
    expect(list[1]).toMatchObject({ left: '3/3', count: 0, why: 'No enemy in sight' });
    expect(list.map((i) => i.id)).not.toContain('reload');
  });
  it('gives an empty gun’s place to reload', () => {
    const s = game(), u = of(s, 'medic');
    u.ammo = 0;
    expect(ringItems(s, u)[1]).toMatchObject({ id: 'reload', hot: true, why: null });
    expect(ids(s, u)).not.toContain('shoot');
  });
  it('drops what is used up, and keeps a crowded ring to eight', () => {
    const s = game(), u = of(s, 'heavy');
    u.uses.rocket = 0;
    expect(ids(s, u)).not.toContain('rocket');
    u.uses.rocket = 1; u.ammo = 2; Object.assign(u, { x: s.map.reactor.x + 1, y: s.map.reactor.y });
    expect(ids(s, u)).toHaveLength(MOST);
    expect(ids(s, u)).toEqual(expect.arrayContaining(['move', 'shoot', 'rocket', 'plant']));
  });
  it('offers a spent soldier only what still says something', () => {
    const s = game(), u = of(s, 'assault');
    u.ap = 0;
    expect(ids(s, u)).toEqual(['move', 'shoot']);
    Object.assign(u, s.map.evac[0]);
    expect(ids(s, u)).toEqual(['move', 'shoot', 'evac']);
  });
  it('has a letter of its own for everything', () => {
    const keys = Object.values(ITEMS).map((i) => i.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('where the ring is', () => {
  const box = { left: 6, top: 50, right: 396, bottom: 640 };
  it('sits on the soldier, and shifts inward at the edges', () => {
    expect(ringCentre({ x: 200, y: 300 }, box)).toEqual({ x: 200, y: 300 });
    expect(ringCentre({ x: -40, y: 900 }, box)).toEqual({ x: 6 + OUT, y: 640 - OUT });
  });
  it('finds the wedge under a point, clockwise from the top', () => {
    const r = (IN + OUT) / 2;
    expect([wedgeAt(0, -r, 4), wedgeAt(r, 0, 4), wedgeAt(0, r, 4), wedgeAt(-r, 0, 4)]).toEqual([0, 1, 2, 3]);
    expect(wedgeAt(0, -IN + 2, 4)).toBe(-1);
    expect(wedgeAt(0, -OUT - 40, 4)).toBe(-1);
  });
});
