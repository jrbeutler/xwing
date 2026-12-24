// The enemy's carrier in a mission with reinforcements: which side of the table it lies off, and its way round to the next.
// Presentation only: the rules place the arriving ships, and the scene flies them there from its bays.
import { tableOf, type GameState, type Pose, type Table } from '@xw/engine';

export const CARRIER = 'tyrant';
/**
 * How much bigger the carrier is drawn than in the fleet game, so it's true to size beside the fighters: a squadron's
 * fighters are 13 units long there (fleetScene's buildSquadron), and about 52 here.
 */
export const CARRIER_SCALE = 4;
/** From the table's edge to the carrier's centre line: its side is just off the table, with room for fighters to come out. */
export const STANDOFF = 440;
/** Its bay openings are centred this far behind amidships. */
const BAY_AFT = 19 * CARRIER_SCALE;

/** Off a side of the table, broadside to it (the bays open sideways), with its bays level with `at` along that side. */
function broadside(side: 'left' | 'right' | 'far' | 'near', at: number, h: number, t: Table): Pose {
  const x = side === 'left' ? -STANDOFF : side === 'right' ? t.w + STANDOFF : at + Math.cos(h) * BAY_AFT;
  const y = side === 'far' ? t.h + STANDOFF : side === 'near' ? -STANDOFF : at + Math.sin(h) * BAY_AFT;
  return { x, y, h };
}

/** Where the enemy's carrier lies now, or null in a battle where nobody else is coming. */
export function carrierPlace(s: Pick<GameState, 'mission' | 'table'>): Pose | null {
  const m = s.mission, t = tableOf(s as GameState);
  if (!m) return null;
  if (m.ambushes?.length) {
    // Off the side the next ambush comes from; after the last, it stays where it is.
    const i = m.ambushes.findIndex((a) => !a.sprung), a = m.ambushes[i < 0 ? m.ambushes.length - 1 : i];
    const way = a.homeward ? -1 : 1;
    if (a.from !== 'ahead') {
      // About where the raiders will be: ahead of where the ship they're after has got to by then.
      const level = Math.min(t.h - 120, Math.max(120, a.at + way * 300));
      return broadside(a.from, level, (way * Math.PI) / 2, t);
    }
    // Heading on round the table from the flank it was last on.
    const flank = m.ambushes.find((o) => o.from !== 'ahead')?.from ?? 'left';
    return broadside(way > 0 ? 'far' : 'near', t.w / 2, flank === 'left' ? 0 : Math.PI, t);
  }
  if (m.reserve?.length) {
    const far = m.reserve[0].pose.y > t.h / 2;
    return broadside(far ? 'far' : 'near', t.w / 2, 0, t);
  }
  return null;
}

/** Which side of the carrier faces the table: 1 starboard, -1 port. */
export const tableSide = (c: Pose, t: Table): 1 | -1 => ((t.w / 2 - c.x) * Math.sin(c.h) - (t.h / 2 - c.y) * Math.cos(c.h) >= 0 ? 1 : -1);

/** A point `u` (0-1) of the way from one place to the next: a wide turn round the table's corner, nose along the path. */
export function cruise(a: Pose, b: Pose, u: number): Pose {
  const L = Math.hypot(b.x - a.x, b.y - a.y) * 0.85, v = 1 - u;
  const p = [a, { x: a.x + Math.cos(a.h) * L, y: a.y + Math.sin(a.h) * L }, { x: b.x - Math.cos(b.h) * L, y: b.y - Math.sin(b.h) * L }, b];
  const at = (k: 'x' | 'y') => v ** 3 * p[0][k] + 3 * v * v * u * p[1][k] + 3 * v * u * u * p[2][k] + u ** 3 * p[3][k];
  const d = (k: 'x' | 'y') => v * v * (p[1][k] - p[0][k]) + 2 * v * u * (p[2][k] - p[1][k]) + u * u * (p[3][k] - p[2][k]);
  return { x: at('x'), y: at('y'), h: Math.atan2(d('y'), d('x')) };
}
