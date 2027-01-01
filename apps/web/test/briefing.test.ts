import { describe, expect, it } from 'vitest';
import { attention } from '../src/war/attention';
import { advise } from '../src/war/advice';
import { briefs, first, VOICES } from '../src/war/briefing';
import * as W from '../src/war/rules';

describe('the bridge briefing', () => {
  it('gives every notice and every order to one person, once', () => {
    const w = structuredClone(W.newWar(7, 'normal'));
    w.supplies = 30; w.soldiers[0].downs = 2; w.soldiers[1].xp = 9;
    const list = briefs(w), items = list.flatMap((b) => b.items);
    expect(list.map((b) => b.who)).toEqual(VOICES);
    expect(items.filter((x) => x.order).map((x) => x.order!.leader).sort()).toEqual(advise(w).filter((a) => a.at).map((a) => a.leader).sort());
    const orders = items.filter((x) => x.order).map((x) => x.at);
    for (const n of attention(w)) expect(items.filter((x) => x.text === n.text).length === 1 || (n.place === 'map' && orders.includes(n.at))).toBe(true);
    expect(list.find((b) => b.who === 'medic')!.items[0].place).toBe('med');
    expect(list.find((b) => b.who === 'general')!.items.some((x) => x.place === 'crew')).toBe(true);
    expect(first(list)!.item.order).toBeTruthy();
  });
  it('puts raiders first, and gives no orders until they are answered', () => {
    const w = { ...W.newWar(7, 'normal'), attack: 'relay' as const };
    const list = briefs(w);
    expect(first(list)).toMatchObject({ who: 'admiral', item: { kind: 'alarm', at: 'relay', place: 'map' } });
    expect(list.flatMap((b) => b.items).every((x) => x.kind === 'alarm')).toBe(true);
  });
  it('everyone has something to say when there is nothing to do', () => {
    const w = { ...W.newWar(7, 'normal'), supplies: 0 };
    for (const b of briefs(w)) expect(b.line.length).toBeGreaterThan(5);
  });
});
