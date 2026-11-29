// Obstacles and deployment: a random set of obstacles in the middle of the table, what they do to ships that end
// on them, and where each player may place their units before the battle.
import { convexHull, nextFloat, polygonsOverlap, polygonDistance, segmentIntersectsPolygon, toWorld, vec, type Polygon, type Pose, type Vec2 } from '@xw/core';
import { DEPLOY_ZONE, SQUADRON_RADIUS, TABLE } from './content';
import { shipPolygon } from './geometry';
import type { FleetObstacle, FleetShip, FleetSquadron, FleetState, ObstacleKind, Table } from './types';

/** An obstacle's outline: a lumpy convex rock, a long debris field, or a round station. */
function obstacleShape(s: { rng: number }, kind: ObstacleKind, at: Pose): Polygon {
  const pts: Vec2[] = [];
  if (kind === 'asteroid') {
    const r = 38 + nextFloat(s) * 16;
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + nextFloat(s) * 0.4;
      const k = r * (0.75 + nextFloat(s) * 0.3);
      pts.push(toWorld(at, vec(Math.cos(a) * k, Math.sin(a) * k)));
    }
    return convexHull(pts);
  }
  if (kind === 'debris') {
    const l = 105 + nextFloat(s) * 25, w = 34 + nextFloat(s) * 10;
    for (const [x, y] of [[l / 2, w / 2], [-l / 2, w / 2 * 0.8], [-l / 2, -w / 2], [l / 2 * 0.9, -w / 2]]) pts.push(toWorld(at, vec(x, y)));
    return convexHull(pts);
  }
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    pts.push(toWorld(at, vec(Math.cos(a) * 36, Math.sin(a) * 36)));
  }
  return convexHull(pts);
}

/**
 * A random set from the battle's RNG: rocks, debris and one station, spread across the middle of the table (outside
 * both deployment zones) and kept apart so ships can pass between them.
 */
export function generateObstacles(s: { rng: number }, table: Table = TABLE): FleetObstacle[] {
  const kinds: ObstacleKind[] = table.w >= 1500
    ? ['station', 'asteroid', 'asteroid', 'asteroid', 'debris', 'debris']
    : ['station', 'asteroid', 'asteroid', 'debris'];
  const out: FleetObstacle[] = [];
  const y0 = DEPLOY_ZONE + 70, y1 = table.h - DEPLOY_ZONE - 70;
  for (const kind of kinds) {
    for (let tries = 0; tries < 60; tries++) {
      const at = { x: 90 + nextFloat(s) * (table.w - 180), y: y0 + nextFloat(s) * Math.max(0, y1 - y0), h: nextFloat(s) * Math.PI * 2 };
      const polygon = obstacleShape(s, kind, at);
      if (out.some((o) => polygonDistance(o.polygon, polygon).d < 100)) continue;
      out.push({ id: `o${out.length}`, kind, polygon });
      break;
    }
  }
  return out;
}

export const obstaclesUnder = (s: FleetState, ship: FleetShip) => {
  const poly = shipPolygon(ship, ship.pose);
  return (s.obstacles ?? []).filter((o) => polygonsOverlap(poly, o.polygon));
};
export const crossesObstacle = (s: Pick<FleetState, 'obstacles'>, a: Vec2, b: Vec2) => (s.obstacles ?? []).some((o) => segmentIntersectsPolygon(a, b, o.polygon));

// ---------------- deployment ----------------

/** Whether a unit's base would be wholly inside its owner's deployment zone (near or far edge). */
export function inDeployZone(s: FleetState, owner: string, poly: Polygon): boolean {
  const near = owner === s.players[0].id;
  const t = s.table;
  return poly.every((p) => p.x >= 0 && p.x <= t.w && (near ? p.y >= 0 && p.y <= DEPLOY_ZONE : p.y >= t.h - DEPLOY_ZONE && p.y <= t.h));
}

const sqPoly = (p: Vec2) => Array.from({ length: 12 }, (_, i) => vec(p.x + Math.cos((i / 12) * Math.PI * 2) * SQUADRON_RADIUS, p.y + Math.sin((i / 12) * Math.PI * 2) * SQUADRON_RADIUS));

/** Whether a unit may be placed at `p`: in its zone, clear of obstacles and of units already placed. */
export function canDeployAt(s: FleetState, unit: FleetShip | FleetSquadron, p: Vec2): boolean {
  const isShip = 'shields' in unit;
  const pose = { x: p.x, y: p.y, h: unit.pose.h };
  const poly = isShip ? shipPolygon(unit, pose) : sqPoly(p);
  if (!inDeployZone(s, unit.owner, poly)) return false;
  if (s.obstacles.some((o) => polygonsOverlap(poly, o.polygon))) return false;
  const placed = (id: string) => !s.undeployed.includes(id);
  for (const o of s.ships) if (o.id !== unit.id && placed(o.id) && polygonsOverlap(poly, shipPolygon(o, o.pose))) return false;
  for (const o of s.squadrons) if (o.id !== unit.id && placed(o.id) && polygonsOverlap(poly, sqPoly(o.pose))) return false;
  return true;
}

/** Somewhere legal near `want` (spiralling out), for automatic placement. */
export function nearestDeploySpot(s: FleetState, unit: FleetShip | FleetSquadron, want: Vec2): Vec2 | null {
  if (canDeployAt(s, unit, want)) return want;
  for (let r = 10; r < 900; r += 10) {
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      const p = { x: want.x + Math.cos(a) * r, y: want.y + Math.sin(a) * r * 0.5 };
      if (canDeployAt(s, unit, p)) return p;
    }
  }
  return null;
}
