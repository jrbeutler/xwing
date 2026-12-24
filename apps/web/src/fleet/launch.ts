// Fighters launching from a carrier's bay: which ship launches a squadron, and the way out of each hull's bay.
// Presentation only: the rules place squadrons on the table, and this flies them there.
import type { FleetShip, FleetSquadron } from '@xw/fleet';

/** A point on a hull's model: +x the bow, +y up, +z starboard, in table millimetres from the model's origin. */
export type P3 = [number, number, number];
export interface Lane {
  /** From where the fighter waits in the bay to where it's clear of the hull. */
  path: P3[];
  /** Which way its nose points as it leaves, about the vertical (0 the bow, + to port). */
  nose: number;
  /** Where it crosses the bay's energy field or mouth: a flash there. */
  gate: P3;
}

/**
 * The lanes out of each bay for a squadron's three fighters, leader first; `side` 1 is starboard, -1 port.
 * They're measured on the models (see docs/FLEET.md): change a bay and these must follow.
 */
const BAYS: Record<string, (side: 1 | -1) => Lane[]> = {
  // Down the flight deck from under the bridge and off the bow, in single file.
  warden: () => [0, 1, 2].map(() => ({ path: [[-22, -2.5, 0], [30, -2.5, 0], [84, -2.5, 0], [122, 0, 0]], nose: 0, gate: [104, -2.5, 0] })),
  // Straight up through the energy field in one of the launch ring's two wells, then away over the ring.
  bastion: (s) => [14, -7, -28].map((x) => ({ path: [[x, -13, 26 * s], [x, 2, 26 * s], [x + 3, 30, 27 * s], [x + 40, 48, 32 * s]], nose: 0, gate: [x, 0, 26 * s] })),
  // Out of the side of the slot between shells and lower hull, one fighter from each opening.
  tyrant: (s) => [32, -19, -68].map((x) => ({ path: [[x, -7, 0], [x, -7, 30 * s], [x, -7, 62 * s], [x + 16, -3, 88 * s]], nose: -s * Math.PI / 2, gate: [x, -7, 50 * s] })),
};
/** The way past a flagship's bow, for fighters that leave amidships for a place dead ahead of it: over it, or round it. */
const PAST_BOW: Record<string, (side: 1 | -1) => P3> = {
  bastion: (s) => [150, 46, 24 * s],
  tyrant: (s) => [178, 6, 78 * s],
};
/** The extra point to fly by for a place at `ahead`, `across` on the hull's own axes, if the bow is in the way. */
export const pastBow = (typeId: string, side: 1 | -1, ahead: number, across: number): P3 | null =>
  (ahead > 120 && Math.abs(across) < 90 ? PAST_BOW[typeId]?.(side) ?? null : null);

export const hasBay = (typeId: string) => typeId in BAYS;
export const lanesOf = (typeId: string, side: 1 | -1) => BAYS[typeId]?.(side) ?? [];

/** The friendly ship with a bay nearest to a squadron, or null if its fleet has none on the table. */
export function carrierFor(q: Pick<FleetSquadron, 'owner' | 'pose'>, ships: FleetShip[], undeployed: string[] = []): FleetShip | null {
  let best: FleetShip | null = null, bd = Infinity;
  for (const s of ships) {
    if (s.owner !== q.owner || s.destroyed || !hasBay(s.typeId) || undeployed.includes(s.id)) continue;
    const d = Math.hypot(s.pose.x - q.pose.x, s.pose.y - q.pose.y);
    if (d < bd) { bd = d; best = s; }
  }
  return best;
}
