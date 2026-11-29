// Fleet geometry: bases, hull zones and their arcs, zone-to-zone measuring, and the maneuver tool.
import {
  clipHalfPlane, dist, fwd, normalizeAngle, pointInPolygon, polygonDistance, polygonsOverlap, segmentIntersectsPolygon,
  toWorld, vec, type Polygon, type Pose, type Vec2,
} from '@xw/core';
import { BASES, DICE_AT, RANGE, RANGE_ORDER, SPEED_SEGMENT, TABLE, YAW_CLICK, FLEET_SHIPS } from './content';
import type { DicePool, FleetShip, FleetShipDef, RangeBand, Table, Zone } from './types';

export const defOf = (s: Pick<FleetShip, 'typeId'>): FleetShipDef => FLEET_SHIPS[s.typeId];
export const baseOf = (s: Pick<FleetShip, 'typeId'>) => BASES[defOf(s).size];

/** The base rectangle (CCW) of a ship at a pose. */
export function shipPolygon(s: Pick<FleetShip, 'typeId'>, pose: Pose): Polygon {
  const { w, l } = baseOf(s);
  return [
    toWorld(pose, vec(l / 2, w / 2)), toWorld(pose, vec(-l / 2, w / 2)),
    toWorld(pose, vec(-l / 2, -w / 2)), toWorld(pose, vec(l / 2, -w / 2)),
  ];
}

/** A zone's arc as two angles from straight ahead (left positive), a1 < a2, spanning less than 180°. */
export function arcAngles(def: FleetShipDef, zone: Zone): [number, number] {
  const F = def.arcs.front, R = def.arcs.rear;
  switch (zone) {
    case 'front': return [-F, F];
    case 'left': return [F, Math.PI - R];
    case 'right': return [-(Math.PI - R), -F];
    case 'rear': return [Math.PI - R, Math.PI + R];
  }
}

const left90 = (v: Vec2) => vec(-v.y, v.x);
const right90 = (v: Vec2) => vec(v.y, -v.x);

/** The part of a convex polygon inside a ship zone's arc (an infinite wedge from the ship's centre). */
export function clipToArc(s: Pick<FleetShip, 'typeId'>, pose: Pose, zone: Zone, poly: Polygon): Polygon {
  const [a1, a2] = arcAngles(defOf(s), zone);
  const c = vec(pose.x, pose.y);
  const p = clipHalfPlane(poly, c, left90(fwd(pose.h + a1)));
  return p.length < 3 ? [] : clipHalfPlane(p, c, right90(fwd(pose.h + a2)));
}

/** A hull zone's piece of the base. */
export const zonePolygon = (s: Pick<FleetShip, 'typeId'>, pose: Pose, zone: Zone) => clipToArc(s, pose, zone, shipPolygon(s, pose));

/** Where lines of sight start and end for a zone: inside the zone, near its outer edge. */
export function targetPoint(s: Pick<FleetShip, 'typeId'>, pose: Pose, zone: Zone): Vec2 {
  const { w, l } = baseOf(s);
  const local = { front: vec(l * 0.4, 0), rear: vec(-l * 0.4, 0), left: vec(0, w * 0.4), right: vec(0, -w * 0.4) }[zone];
  return toWorld(pose, local);
}

export const ADJACENT: Record<Zone, Zone[]> = {
  front: ['left', 'right'], rear: ['left', 'right'], left: ['front', 'rear'], right: ['front', 'rear'],
};

export function rangeBand(d: number): RangeBand | null {
  for (const r of RANGE_ORDER) if (d <= RANGE[r]) return r;
  return null;
}

/** The dice a zone rolls at a range, before obstruction. */
export function poolAt(pool: DicePool, range: RangeBand): DicePool {
  const out: DicePool = {};
  for (const c of DICE_AT[range]) if (pool[c]) out[c] = pool[c];
  return out;
}
export const poolSize = (p: DicePool) => (p.red ?? 0) + (p.blue ?? 0) + (p.black ?? 0);

export interface Measure { range: RangeBand; distance: number; obstructed: boolean }

/**
 * Can `from` zone of `a` (at `aPose`) attack `zone` of `b`? The defending zone must be in the attacker's arc
 * and in range (closest points, the defender's part inside the arc), and the line of sight between targeting
 * points must not cross another of the defender's zones. Lines that cross a third ship are obstructed.
 * `quick` skips the line of sight (for the AI's look-ahead).
 */
export function measure(
  a: Pick<FleetShip, 'typeId' | 'id'>, aPose: Pose, from: Zone,
  b: Pick<FleetShip, 'typeId' | 'id'>, bPose: Pose, zone: Zone,
  others: FleetShip[] = [], quick = false, obstacles: { polygon: Polygon }[] = [],
): Measure | null {
  const target = clipToArc(a, aPose, from, zonePolygon(b, bPose, zone));
  if (target.length < 3) return null;
  const d = polygonDistance(zonePolygon(a, aPose, from), target).d;
  const range = rangeBand(d);
  if (!range) return null;
  if (quick) return { range, distance: d, obstructed: false };
  const p = targetPoint(a, aPose, from), q = targetPoint(b, bPose, zone);
  const otherZones = (['front', 'left', 'right', 'rear'] as Zone[]).filter((z) => z !== zone).map((z) => zonePolygon(b, bPose, z));
  const own = zonePolygon(b, bPose, zone);
  for (let i = 1; i < 48; i++) {
    const t = i / 48;
    const pt = vec(p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t);
    if (pointInPolygon(pt, own)) continue;
    if (otherZones.some((z) => z.length >= 3 && pointInPolygon(pt, z))) return null;
  }
  const obstructed = others.some((o) => !o.destroyed && o.id !== a.id && o.id !== b.id && segmentIntersectsPolygon(p, q, shipPolygon(o, o.pose)))
    || obstacles.some((o) => segmentIntersectsPolygon(p, q, o.polygon));
  return { range, distance: d, obstructed };
}

// ---------------- the maneuver tool ----------------

/**
 * Fly the tool: the ship's front edge follows `clicks.length` segments, turning `clicks[j]` yaw clicks (left
 * positive) at the joint before segment j; the ship ends with its front edge at the tool's end, facing along
 * the last segment. `path` samples the ship's centre for animation (the heading eases into each turn).
 */
export function toolPath(s: Pick<FleetShip, 'typeId'>, pose: Pose, clicks: number[]): { final: Pose; path: Pose[] } {
  const { l } = baseOf(s);
  let f = toWorld(pose, vec(l / 2, 0));
  let h = pose.h;
  const path: Pose[] = [{ ...pose }];
  const steps = 10;
  for (const c of clicks) {
    const h0 = h, h1 = h + c * YAW_CLICK;
    for (let k = 1; k <= steps; k++) {
      const t = k / steps;
      const hh = h0 + (h1 - h0) * Math.min(1, t / 0.4);
      // The front point advances along the new heading; the eased heading only steers the centre.
      const fp = { x: f.x + fwd(h1).x * SPEED_SEGMENT * t, y: f.y + fwd(h1).y * SPEED_SEGMENT * t };
      path.push({ x: fp.x - fwd(hh).x * l / 2, y: fp.y - fwd(hh).y * l / 2, h: normalizeAngle(hh) });
    }
    f = { x: f.x + fwd(h1).x * SPEED_SEGMENT, y: f.y + fwd(h1).y * SPEED_SEGMENT };
    h = h1;
  }
  const final = { x: f.x - fwd(h).x * l / 2, y: f.y - fwd(h).y * l / 2, h: normalizeAngle(h) };
  path[path.length - 1] = final;
  return { final, path };
}

/** Whether a ship at a pose is wholly on the table. */
export function onTable(s: Pick<FleetShip, 'typeId'>, pose: Pose, table: Table = TABLE): boolean {
  return shipPolygon(s, pose).every((p) => p.x >= 0 && p.x <= table.w && p.y >= 0 && p.y <= table.h);
}

export const shipsOverlap = (a: Pick<FleetShip, 'typeId'>, ap: Pose, b: Pick<FleetShip, 'typeId'>, bp: Pose) =>
  polygonsOverlap(shipPolygon(a, ap), shipPolygon(b, bp));

/** Distance between two ships' bases. */
export const shipDistance = (a: FleetShip, b: FleetShip) => polygonDistance(shipPolygon(a, a.pose), shipPolygon(b, b.pose)).d;
export const centreDistance = (a: Pose, b: Pose) => dist(a, b);
