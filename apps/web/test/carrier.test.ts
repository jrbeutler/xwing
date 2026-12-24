import { describe, expect, it } from 'vitest';
import { OPERATIONS, polygonsOverlap, type Pose, type Table } from '@xw/engine';
import { FLEET_SHIPS } from '@xw/fleet';
import { CARRIER, CARRIER_SCALE, carrierPlace, cruise, tableSide } from '../src/carrier';

const { l, w } = FLEET_SHIPS[CARRIER].footprint;
const hull = (p: Pose) => [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([a, b]) => {
  const x = (a * l * CARRIER_SCALE) / 2, y = (b * w * CARRIER_SCALE) / 2;
  return { x: p.x + x * Math.cos(p.h) - y * Math.sin(p.h), y: p.y + x * Math.sin(p.h) + y * Math.cos(p.h) };
});
const board = (t: Table) => [{ x: 0, y: 0 }, { x: t.w, y: 0 }, { x: t.w, y: t.h }, { x: 0, y: t.h }];
const missions = OPERATIONS.flatMap((o) => o.missions).filter((m) => m.ambushes?.length);
const state = (m: (typeof missions)[number], sprung: number) =>
  ({ table: m.table, mission: { ambushes: m.ambushes!.map((a, i) => ({ ...a, sprung: i < sprung })) } }) as unknown as Parameters<typeof carrierPlace>[0];

describe('the enemy carrier', () => {
  it('lies off the table, on the side the next ambush comes from', () => {
    expect(missions.length).toBeGreaterThan(2);
    for (const m of missions) m.ambushes!.forEach((a, i) => {
      const p = carrierPlace(state(m, i))!;
      expect(polygonsOverlap(hull(p), board(m.table!)), m.id).toBe(false);
      if (a.from === 'left') expect(p.x).toBeLessThan(0);
      if (a.from === 'right') expect(p.x).toBeGreaterThan(m.table!.w);
      if (a.from === 'ahead') expect(p.y).toBeGreaterThan(m.table!.h);
    });
  });
  it('goes round the table to the next side, never over it, with the same side to the table', () => {
    for (const m of missions.filter((x) => x.ambushes!.length > 1)) {
      const a = carrierPlace(state(m, 0))!, b = carrierPlace(state(m, 1))!;
      expect(tableSide(a, m.table!)).toBe(tableSide(b, m.table!));
      for (let u = 0; u <= 1; u += 0.02) expect(polygonsOverlap(hull(cruise(a, b, u)), board(m.table!)), `${m.id} ${u.toFixed(2)}`).toBe(false);
    }
  });
  it('stays away when nobody else is coming', () => {
    expect(carrierPlace({ mission: undefined, table: undefined } as unknown as Parameters<typeof carrierPlace>[0])).toBeNull();
  });
});
