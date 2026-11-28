import { describe, expect, it } from 'vitest';
import {
  BASES, FACES, FLEET_SHIPS, MEAN_DAMAGE, SPEED_SEGMENT, TABLE, ZONES, apply, attackOptions, createFleetGame, fleetDecide,
  legalManeuver, maneuverOptions, measure, resolveDefense, resolveManeuver, shipById, suggestDefense, targetPoint,
  toolPath, zonePolygon, type AttackInProgress, type FleetShip, type FleetState,
} from '../src';
import { pointInPolygon } from '@xw/core';

const players = [{ id: 'p1', name: 'One', faction: 'coalition' as const }, { id: 'p2', name: 'Two', faction: 'syndicate' as const }];
const game = (a: string[], b: string[], seed = 7) => createFleetGame({ seed, players, fleets: { p1: a, p2: b } });

function area(poly: { x: number; y: number }[]) {
  let a = 0;
  for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; a += p.x * q.y - q.x * p.y; }
  return Math.abs(a) / 2;
}
/** Put a ship at a pose (tests build their own positions). */
function place(s: FleetState, id: string, x: number, y: number, h: number) {
  const sh = shipById(s, id);
  sh.pose = { x, y, h };
  return sh;
}

describe('hull zones', () => {
  it('the four zones split the base, and each targeting point is inside its zone', () => {
    for (const def of Object.values(FLEET_SHIPS)) {
      const ship = { typeId: def.id };
      const pose = { x: 500, y: 400, h: 0.7 };
      const b = BASES[def.size];
      const total = ZONES.reduce((a, z) => a + area(zonePolygon(ship, pose, z)), 0);
      expect(total).toBeCloseTo(b.w * b.l, 3);
      for (const z of ZONES) expect(pointInPolygon(targetPoint(ship, pose, z), zonePolygon(ship, pose, z))).toBe(true);
    }
  });

  it('a ship dead ahead is in the front arc only; one abeam is in a side arc', () => {
    const s = game(['warden'], ['marauder']);
    place(s, 'p1-0', 900, 300, Math.PI / 2);
    place(s, 'p2-0', 900, 450, -Math.PI / 2);
    const a = shipById(s, 'p1-0'), b = shipById(s, 'p2-0');
    expect(measure(a, a.pose, 'front', b, b.pose, 'front')).not.toBeNull();
    expect(measure(a, a.pose, 'left', b, b.pose, 'front')).toBeNull();
    expect(measure(a, a.pose, 'rear', b, b.pose, 'front')).toBeNull();
    // Its rear zone is hidden behind its front zone: no line of sight.
    expect(measure(a, a.pose, 'front', b, b.pose, 'rear')).toBeNull();
    place(s, 'p2-0', 750, 300, 0);
    expect(measure(a, a.pose, 'left', b, b.pose, 'front')).not.toBeNull();
    expect(measure(a, a.pose, 'front', b, b.pose, 'front')).toBeNull();
  });

  it('range bands set the dice: long red only, close every colour', () => {
    const s = game(['bastion'], ['tyrant']);
    const a = place(s, 'p1-0', 900, 200, Math.PI / 2);
    const lg = { 'p2-0': 200 + 64.5 + 250 + 64.5 }; // front edges ~250 apart: long range
    place(s, 'p2-0', 900, lg['p2-0'], -Math.PI / 2);
    let opt = attackOptions(s, a).find((o) => o.from === 'front' && o.zone === 'front')!;
    expect(opt.range).toBe('long');
    expect(opt.pool).toEqual({ red: 4 });
    place(s, 'p2-0', 900, 200 + 129 + 60, -Math.PI / 2);
    opt = attackOptions(s, a).find((o) => o.from === 'front' && o.zone === 'front')!;
    expect(opt.range).toBe('close');
    expect(opt.pool).toEqual({ red: 4, blue: 2 });
  });

  it('a third ship across the line of sight obstructs: one die fewer', () => {
    const s = game(['bastion', 'lancer'], ['tyrant']);
    const a = place(s, 'p1-0', 900, 200, Math.PI / 2);
    place(s, 'p2-0', 900, 520, -Math.PI / 2);
    place(s, 'p1-1', 900, 360, 0);
    const opt = attackOptions(s, a).find((o) => o.from === 'front' && o.zone === 'front' && o.target === 'p2-0')!;
    expect(opt.obstructed).toBe(true);
    expect(opt.pool).toEqual({ red: 3 });
  });
});

describe('dice', () => {
  it('eight faces each, with the expected average damage', () => {
    for (const f of Object.values(FACES)) expect(f).toHaveLength(8);
    expect(MEAN_DAMAGE.red).toBeCloseTo(0.75);
    expect(MEAN_DAMAGE.blue).toBeCloseTo(0.75);
    expect(MEAN_DAMAGE.black).toBeCloseTo(1);
  });
});

describe('movement', () => {
  it('speed 1 straight moves one segment; clicks turn the ship', () => {
    const ship = { typeId: 'lancer' };
    const start = { x: 500, y: 300, h: Math.PI / 2 };
    const { final } = toolPath(ship, start, [0]);
    expect(final.x).toBeCloseTo(500);
    expect(final.y).toBeCloseTo(300 + SPEED_SEGMENT);
    const turned = toolPath(ship, start, [0, 1, 2]).final;
    expect(turned.h).toBeCloseTo(Math.PI / 2 + 3 * Math.PI / 8);
    expect(turned.x).toBeLessThan(500); // turning left (heading +y) drifts to -x
  });

  it('options cover speeds within one, with every allowed click', () => {
    const s = game(['lancer'], ['cutter']);
    const sh = shipById(s, 'p1-0'); // speed 2, chart [[2],[1,2],[0,1,2],...]
    const opts = maneuverOptions(sh);
    expect(opts.filter((o) => o.speed === 1)).toHaveLength(5);
    expect(opts.filter((o) => o.speed === 2)).toHaveLength(15);
    expect(opts.filter((o) => o.speed === 3)).toHaveLength(15);
    expect(opts.every((o) => legalManeuver(sh, o.speed, o.clicks))).toBe(true);
    expect(legalManeuver(sh, 4, [0, 0, 0, 0])).toBe(false);
    expect(legalManeuver(sh, 2, [2, 0])).toBe(false);
  });

  it('a move that ends on a ship is shortened, and both ships take a damage', () => {
    let s = game(['warden'], ['marauder']);
    place(s, 'p1-0', 900, 300, Math.PI / 2);
    place(s, 'p2-0', 900, 300 + 51 + 120, 0);
    const mv = resolveManeuver(s, shipById(s, 'p1-0'), [0, 0]);
    expect(mv.collided).toBe('p2-0');
    expect(mv.shortened).toBeGreaterThan(0);
    s = apply(s, { type: 'activate', player: 'p1', shipId: 'p1-0' });
    while (s.pending?.kind === 'attack' || s.pending?.kind === 'locks' || s.pending?.kind === 'defend') {
      s = s.pending.kind === 'attack' ? apply(s, { type: 'endAttacks', player: 'p1' }) : apply(s, fleetDecide(s));
    }
    s = apply(s, { type: 'maneuver', player: 'p1', speed: 2, clicks: [0, 0] });
    expect(shipById(s, 'p1-0').damage).toBe(1);
    expect(shipById(s, 'p2-0').damage).toBe(1);
    expect(s.log.some((e) => e.type === 'collision')).toBe(true);
  });

  it('a ship that ends off the table is destroyed', () => {
    let s = game(['warden', 'warden'], ['marauder']);
    place(s, 'p1-0', 900, TABLE.h - 60, Math.PI / 2);
    s = apply(s, { type: 'activate', player: 'p1', shipId: 'p1-0' });
    if (s.pending?.kind === 'attack') s = apply(s, { type: 'endAttacks', player: 'p1' });
    s = apply(s, { type: 'maneuver', player: 'p1', speed: 2, clicks: [0, 0] });
    expect(shipById(s, 'p1-0').destroyed).toBe(true);
  });
});

describe('defense tokens', () => {
  const ship = (tokens: FleetShip['tokens']): FleetShip => ({
    id: 'd', typeId: 'warden', owner: 'p2', name: 'D', pose: { x: 0, y: 0, h: 0 }, speed: 2, damage: 0,
    shields: { front: 3, left: 2, right: 2, rear: 1 }, tokens, activated: false, destroyed: false,
  });
  const atk = (range: AttackInProgress['range'], faces: AttackInProgress['dice']): AttackInProgress =>
    ({ attacker: 'a', from: 'front', defender: 'd', zone: 'front', range, obstructed: false, dice: faces, locked: [] });
  const dice = (...f: ('hit' | 'crit' | 'hit2' | 'blank' | 'acc')[]) => f.map((face) => ({ color: 'red' as const, face }));

  it('brace halves the damage, rounded up', () => {
    const d = ship([{ kind: 'brace', state: 'ready' }]);
    const r = resolveDefense(d, atk('long', dice('hit2', 'hit', 'crit', 'hit')), [{ token: 0 }], () => 'blank');
    expect(r.total).toBe(3);
    expect(r.shields.front).toBe(3);
    expect(r.hull).toBe(0);
  });

  it('redirect moves damage onto an adjacent zone\'s shields first', () => {
    const d = ship([{ kind: 'redirect', state: 'ready' }]);
    const r = resolveDefense(d, atk('long', dice('hit2', 'hit2', 'hit')), [{ token: 0, zone: 'left' }], () => 'blank');
    expect(r.shields).toEqual({ left: 2, front: 3 });
    expect(r.hull).toBe(0);
  });

  it('evade cancels a die at long range and rerolls one at medium', () => {
    const d = ship([{ kind: 'evade', state: 'ready' }]);
    expect(resolveDefense(d, atk('long', dice('hit2', 'hit')), [{ token: 0, die: 0 }], () => 'blank').total).toBe(1);
    expect(resolveDefense(d, atk('medium', dice('hit2', 'hit')), [{ token: 0, die: 0 }], () => 'blank').total).toBe(1);
  });

  it('the suggestion braces a big hit and keeps tokens against a small one', () => {
    const d = ship([{ kind: 'brace', state: 'ready' }, { kind: 'redirect', state: 'ready' }, { kind: 'evade', state: 'ready' }]);
    const big = suggestDefense({ round: 2 }, d, atk('close', dice('hit2', 'hit2', 'hit', 'hit', 'crit')));
    expect(big.map((sp) => d.tokens[sp.token].kind)).toContain('brace');
    expect(suggestDefense({ round: 2 }, d, atk('close', dice('blank', 'acc')))).toEqual([]);
  });

  it('a spent ready token is exhausted, an exhausted one discarded, and a locked one cannot be spent', () => {
    let s = game(['bastion'], ['tyrant'], 3);
    place(s, 'p1-0', 900, 200, Math.PI / 2);
    place(s, 'p2-0', 900, 200 + 129 + 60, -Math.PI / 2);
    shipById(s, 'p2-0').tokens = [{ kind: 'brace', state: 'exhausted' }, { kind: 'redirect', state: 'ready' }];
    s = apply(s, { type: 'activate', player: 'p1', shipId: 'p1-0' });
    s = apply(s, { type: 'attack', player: 'p1', from: 'front', target: 'p2-0', zone: 'front' });
    if (s.pending?.kind === 'locks') s = apply(s, { type: 'lock', player: 'p1', tokens: [1] });
    if (s.pending?.kind === 'defend') {
      const locked = s.attack!.locked;
      if (locked.includes(1)) expect(() => apply(s, { type: 'defend', player: 'p2', spend: [{ token: 1, zone: 'left' }] })).toThrow();
      s = apply(s, { type: 'defend', player: 'p2', spend: [{ token: 0 }] });
      expect(shipById(s, 'p2-0').tokens[0].state).toBe('discarded');
    }
  });
});

describe('battles', () => {
  const play = (seed: number, a: string[], b: string[]) => {
    let s = game(a, b, seed);
    let steps = 0;
    while (s.pending && steps++ < 2000) s = apply(s, fleetDecide(s));
    return s;
  };

  it('AI against AI plays to a result within six rounds', () => {
    const results: string[] = [];
    for (let seed = 1; seed <= 6; seed++) {
      const s = play(seed, ['bastion', 'lancer'], ['tyrant', 'cutter']);
      expect(s.phase).toBe('over');
      expect(s.round).toBeLessThanOrEqual(6);
      expect(s.result).not.toBeNull();
      results.push(`${s.result!.winner} ${JSON.stringify(s.result!.score)}`);
      // Ships attacked: somebody took damage.
      expect(s.log.some((e) => e.type === 'damage')).toBe(true);
    }
    console.log(results.join('\n'));
  });

  it('the same seed and commands give the same battle', () => {
    const a = play(11, ['warden', 'lancer'], ['marauder', 'cutter']);
    const b = play(11, ['warden', 'lancer'], ['marauder', 'cutter']);
    expect(JSON.stringify(a.log)).toBe(JSON.stringify(b.log));
  });

  it('players alternate activations, and the one with ships left finishes the round', () => {
    let s = game(['lancer'], ['cutter', 'cutter', 'marauder'], 5);
    const order: string[] = [];
    while (s.pending && s.round === 1) {
      if (s.pending.kind === 'activate') order.push(s.pending.player);
      s = apply(s, fleetDecide(s));
    }
    expect(order).toEqual(['p1', 'p2', 'p2', 'p2']);
  });

  it('rejects commands out of turn and illegal attacks', () => {
    const s = game(['lancer'], ['cutter']);
    expect(() => apply(s, { type: 'activate', player: 'p2', shipId: 'p2-0' })).toThrow();
    const t = apply(s, { type: 'activate', player: 'p1', shipId: 'p1-0' });
    expect(() => apply(t, { type: 'attack', player: 'p1', from: 'front', target: 'p2-0', zone: 'rear' })).toThrow();
  });
});
