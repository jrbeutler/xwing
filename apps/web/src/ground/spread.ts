/** A name plate on the view (px): the middle of it, and its size. */
export interface Plate { x: number; y: number; w: number; h: number }

/**
 * How far up each plate goes so that none lies over another. The first in the list keep their places;
 * each later one goes just above whatever it would cover.
 */
export function spread(plates: Plate[], gap = 2): number[] {
  const placed: Plate[] = [];
  return plates.map((p) => {
    let y = p.y;
    // From the lowest up, so that clearing one and meeting the next is settled in one pass.
    for (const o of placed.filter((o) => Math.abs(o.x - p.x) < (o.w + p.w) / 2 + gap).sort((a, b) => b.y - a.y)) if (Math.abs(o.y - y) < (o.h + p.h) / 2 + gap) y = o.y - (o.h + p.h) / 2 - gap;
    placed.push({ ...p, y });
    return p.y - y;
  });
}
