import { describe, expect, it } from 'vitest';
import { spread, type Plate } from './spread';

const at = (x: number, y: number): Plate => ({ x, y, w: 80, h: 18 });

describe('name plates', () => {
  it('leaves plates that are clear of each other alone', () => {
    expect(spread([at(0, 100), at(100, 100), at(0, 130)])).toEqual([0, 0, 0]);
  });
  it('moves the later of two up, just clear of the first', () => {
    expect(spread([at(0, 100), at(30, 104)], 2)).toEqual([0, 24]);
  });
  it('stacks a crowd without any two touching', () => {
    const crowd = [at(0, 100), at(10, 95), at(-20, 84), at(40, 101), at(5, 70)], up = spread(crowd);
    const now = crowd.map((p, i) => ({ ...p, y: p.y - up[i] }));
    now.forEach((a, i) => now.slice(i + 1).forEach((b) => expect(Math.abs(a.x - b.x) >= 80 || Math.abs(a.y - b.y) >= 18).toBe(true)));
  });
});
