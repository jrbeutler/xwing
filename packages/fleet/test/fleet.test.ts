import { describe, expect, it } from 'vitest';
import {
  FACES, FLEET_SHIPS, MEAN_DAMAGE, SPEED_SEGMENT, TABLE, ZONES, apply, attackOptions, createFleetGame, fleetDecide,
  legalManeuver, maneuverOptions, measure, pointsScored, resolveDefense, resolveManeuver, shipById, suggestDefense, targetPoint,
  toolPath, zonePolygon, viewFor, applyRepairs, suggestRepair, type AttackInProgress, type Command, type FleetShip, type FleetState,
} from '../src';
import { pointInPolygon } from '@xw/core';

const players = [{ id: 'p1', name: 'One', faction: 'coalition' as const }, { id: 'p2', name: 'Two', faction: 'syndicate' as const }];
const fresh = (a: string[], b: string[], seed = 7) => createFleetGame({ seed, players, fleets: { p1: a, p2: b } });
/** Every ship's whole stack set to one command. */
function setDials(s: FleetState, c: Command = 'concentrate') {
  while (s.pending?.kind === 'commands') {
    const player = s.pending.players[0];
    const dials = Object.fromEntries(s.ships.filter((sh) => sh.owner === player && !sh.destroyed).map((sh) => [sh.id, Array(FLEET_SHIPS[sh.typeId].command - sh.dials.length).fill(c)]));
    s = apply(s, { type: 'setDials', player, dials });
  }
  return s;
}
/** A battle past its first command phase. */
const game = (a: string[], b: string[], seed = 7, c: Command = 'concentrate') => setDials(fresh(a, b, seed), c);
/** Activate a ship, spend its dial, skip repairs. */
function activate(s: FleetState, id: string, bank = false) {
  const player = shipById(s, id).owner;
  s = apply(s, { type: 'activate', player, shipId: id });
  if (s.pending?.kind === 'reveal') s = apply(s, { type: 'reveal', player, bank });
  if (s.pending?.kind === 'repair') s = apply(s, { type: 'repair', player, useToken: false, actions: [] });
  return s;
}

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
  it('the four zones split the hull, and each targeting point is inside its zone', () => {
    for (const def of Object.values(FLEET_SHIPS)) {
      const ship = { typeId: def.id };
      const pose = { x: 500, y: 400, h: 0.7 };
      const b = def.footprint;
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
    const lg = { 'p2-0': 200 + 159 + 450 + 178.5 }; // bows 450 apart: long range
    place(s, 'p2-0', 900, lg['p2-0'], -Math.PI / 2);
    let opt = attackOptions(s, a).find((o) => o.from === 'front' && o.zone === 'front')!;
    expect(opt.range).toBe('long');
    expect(opt.pool).toEqual({ red: 4 });
    place(s, 'p2-0', 900, 200 + 159 + 100 + 178.5, -Math.PI / 2);
    opt = attackOptions(s, a).find((o) => o.from === 'front' && o.zone === 'front')!;
    expect(opt.range).toBe('close');
    expect(opt.pool).toEqual({ red: 4, blue: 2 });
  });

  it('a third ship across the line of sight obstructs: one die fewer', () => {
    const s = game(['bastion', 'lancer'], ['tyrant']);
    const a = place(s, 'p1-0', 900, 200, Math.PI / 2);
    place(s, 'p2-0', 900, 937, -Math.PI / 2);
    place(s, 'p1-1', 900, 559, 0);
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
    expect(maneuverOptions(sh).every((o) => o.speed === 2)).toBe(true); // no Navigate: speed stays
    const opts = maneuverOptions(sh, { speed: 1, yaw: false });
    expect(opts.filter((o) => o.speed === 1)).toHaveLength(5);
    expect(opts.filter((o) => o.speed === 2)).toHaveLength(15);
    expect(opts.filter((o) => o.speed === 3)).toHaveLength(15);
    expect(opts.every((o) => legalManeuver(sh, o.speed, o.clicks, { speed: 1, yaw: false }))).toBe(true);
    expect(legalManeuver(sh, 3, [0, 0, 0])).toBe(false);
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
    s = activate(s, 'p1-0');
    while (s.pending?.kind === 'attack' || s.pending?.kind === 'locks' || s.pending?.kind === 'defend') {
      s = s.pending.kind === 'attack' ? apply(s, { type: 'endAttacks', player: 'p1' }) : apply(s, fleetDecide(s));
    }
    s = apply(s, { type: 'maneuver', player: 'p1', speed: 2, clicks: [0, 0] });
    expect(shipById(s, 'p1-0').damage).toBe(1);
    expect(shipById(s, 'p2-0').damage).toBe(1);
    expect(s.log.some((e) => e.type === 'collision')).toBe(true);
  });

  it('a ship that leaves the battle retreats: out of the fight, for half its points', () => {
    let s = game(['warden', 'warden'], ['marauder']);
    place(s, 'p1-0', 900, TABLE.h - 60, Math.PI / 2);
    s = activate(s, 'p1-0');
    if (s.pending?.kind === 'attack') s = apply(s, { type: 'endAttacks', player: 'p1' });
    s = apply(s, { type: 'maneuver', player: 'p1', speed: 2, clicks: [0, 0] });
    expect(shipById(s, 'p1-0')).toMatchObject({ destroyed: true, retreated: true });
    expect(s.log.some((e) => e.type === 'retreated')).toBe(true);
    expect(pointsScored(shipById(s, 'p1-0'))).toBe(FLEET_SHIPS.warden.points / 2);
  });
});

describe('defense tokens', () => {
  const ship = (tokens: FleetShip['tokens']): FleetShip => ({
    id: 'd', typeId: 'warden', owner: 'p2', name: 'D', pose: { x: 0, y: 0, h: 0 }, speed: 2, damage: 0,
    shields: { front: 3, left: 2, right: 2, rear: 1 }, tokens, dials: [], commandTokens: [], cards: [], upgrades: [], commander: null, flagship: false, activated: false, destroyed: false,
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
    place(s, 'p2-0', 900, 200 + 159 + 100 + 178.5, -Math.PI / 2);
    shipById(s, 'p2-0').tokens = [{ kind: 'brace', state: 'exhausted' }, { kind: 'redirect', state: 'ready' }];
    s = activate(s, 'p1-0');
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

  it('AI against AI plays to a result within eight rounds', () => {
    const results: string[] = [];
    for (let seed = 1; seed <= 6; seed++) {
      const s = play(seed, ['bastion', 'lancer'], ['tyrant', 'cutter']);
      expect(s.phase).toBe('over');
      expect(s.round).toBeLessThanOrEqual(8);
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
    const t = activate(s, 'p1-0');
    expect(() => apply(t, { type: 'attack', player: 'p1', from: 'front', target: 'p2-0', zone: 'rear' })).toThrow();
  });
});

describe('command dials', () => {
  it('round 1 fills each stack; later rounds add one dial; dials are hidden from the opponent', () => {
    let s = fresh(['bastion', 'lancer'], ['tyrant']);
    expect(s.pending).toEqual({ kind: 'commands', players: ['p1', 'p2'] });
    expect(() => apply(s, { type: 'setDials', player: 'p1', dials: { 'p1-0': ['navigate'], 'p1-1': ['repair'] } })).toThrow(); // bastion needs 3
    s = apply(s, { type: 'setDials', player: 'p1', dials: { 'p1-0': ['navigate', 'repair', 'concentrate'], 'p1-1': ['repair'] } });
    expect(s.pending).toEqual({ kind: 'commands', players: ['p2'] });
    expect(viewFor(s, 'p2').ships.find((x) => x.id === 'p1-0')!.dials).toEqual(['hidden', 'hidden', 'hidden']);
    expect(viewFor(s, 'p1').ships.find((x) => x.id === 'p1-0')!.dials).toEqual(['navigate', 'repair', 'concentrate']);
    s = setDials(s);
    expect(s.phase).toBe('ship');
    // Play round 1 out with the AI: round 2 asks each ship for one dial.
    while (s.round === 1 && s.pending) s = apply(s, fleetDecide(s));
    expect(s.pending?.kind).toBe('commands');
    expect(shipById(s, 'p1-0').dials).toEqual(['repair', 'concentrate']);
    expect(() => apply(s, { type: 'setDials', player: 'p1', dials: { 'p1-0': ['navigate', 'navigate'], 'p1-1': ['navigate'] } })).toThrow();
    s = apply(s, { type: 'setDials', player: 'p1', dials: { 'p1-0': ['navigate'], 'p1-1': ['navigate'] } });
    expect(shipById(s, 'p1-0').dials).toEqual(['repair', 'concentrate', 'navigate']);
  });

  it('a revealed dial is spent or banked as a token, never two of a kind', () => {
    let s = game(['warden'], ['marauder'], 7, 'repair');
    s = apply(s, { type: 'activate', player: 'p1', shipId: 'p1-0' });
    expect(s.pending).toMatchObject({ kind: 'reveal', command: 'repair' });
    s = apply(s, { type: 'reveal', player: 'p1', bank: true });
    expect(shipById(s, 'p1-0').commandTokens).toEqual(['repair']);
    // A token held: the token's points are offered.
    expect(s.pending).toMatchObject({ kind: 'repair', points: 0, tokenPoints: 2 });
  });

  it('without Navigate the speed is fixed; the dial allows ±1 and an extra click, dial and token ±2', () => {
    let s = game(['lancer'], ['cutter'], 7, 'navigate');
    s = apply(s, { type: 'activate', player: 'p1', shipId: 'p1-0' });
    s = apply(s, { type: 'reveal', player: 'p1', bank: true });
    while (s.pending?.kind !== 'maneuver') s = apply(s, s.pending?.kind === 'attack' ? { type: 'endAttacks', player: 'p1' } : fleetDecide(s));
    expect(() => apply(s, { type: 'maneuver', player: 'p1', speed: 3, clicks: [0, 0, 0] })).toThrow();
    const t = apply(s, { type: 'maneuver', player: 'p1', speed: 3, clicks: [0, 0, 0], useToken: true });
    expect(shipById(t, 'p1-0').speed).toBe(3);
    expect(shipById(t, 'p1-0').commandTokens).toEqual([]);
    // Dial spent: speed 2 -> 1 with an extra click (chart [2] at speed 1 is already at the cap, so speed 2's [1,2]).
    const sh = { ...shipById(s, 'p1-0'), commandTokens: ['navigate' as Command] };
    expect(legalManeuver(sh, 2, [2, 0], { speed: 1, yaw: true })).toBe(true);
    expect(legalManeuver(sh, 2, [2, 3], { speed: 1, yaw: true })).toBe(false);
    expect(legalManeuver(sh, 2, [2, 2], { speed: 1, yaw: true })).toBe(true);
    expect(legalManeuver(sh, 4, [0, 0, 0, 0], { speed: 2, yaw: true })).toBe(true);
    expect(maneuverOptions(sh, { speed: 1, yaw: true }).length).toBeGreaterThan(maneuverOptions(sh, { speed: 1, yaw: false }).length);
  });

  it('Concentrate Fire: the dial adds a die of a colour in the pool, the token rerolls one', () => {
    let s = game(['bastion'], ['tyrant'], 3, 'concentrate');
    place(s, 'p1-0', 900, 200, Math.PI / 2);
    place(s, 'p2-0', 900, 200 + 159 + 100 + 178.5, -Math.PI / 2);
    shipById(s, 'p1-0').commandTokens = ['concentrate'];
    s = apply(s, { type: 'activate', player: 'p1', shipId: 'p1-0' });
    expect(s.pending?.kind).toBe('attack'); // can't bank a second Concentrate: spent at once
    expect(() => apply(s, { type: 'attack', player: 'p1', from: 'front', target: 'p2-0', zone: 'front', concentrate: 'black' })).toThrow();
    s = apply(s, { type: 'attack', player: 'p1', from: 'front', target: 'p2-0', zone: 'front', concentrate: 'blue' });
    expect(s.attack!.dice).toHaveLength(7);
    expect(s.pending?.kind).toBe('reroll');
    s = apply(s, { type: 'reroll', player: 'p1', die: 0 });
    expect(s.log.some((e) => e.type === 'reroll')).toBe(true);
    expect(shipById(s, 'p1-0').commandTokens).toEqual([]);
  });

  it('Repair spends engineering points: 1 moves a shield, 2 recovers one, 3 repairs hull', () => {
    let s = game(['warden'], ['marauder'], 7, 'repair');
    const sh = shipById(s, 'p1-0');
    sh.shields.front = 0; sh.damage = 2;
    s = apply(s, { type: 'activate', player: 'p1', shipId: 'p1-0' });
    s = apply(s, { type: 'reveal', player: 'p1', bank: false });
    expect(s.pending).toMatchObject({ kind: 'repair', points: 4 });
    expect(() => apply(s, { type: 'repair', player: 'p1', useToken: false, actions: [{ kind: 'hull' }, { kind: 'recover', zone: 'front' }] })).toThrow();
    const t = apply(s, { type: 'repair', player: 'p1', useToken: false, actions: [{ kind: 'hull' }, { kind: 'move', from: 'left', to: 'front' }] });
    expect(shipById(t, 'p1-0').damage).toBe(1);
    expect(shipById(t, 'p1-0').shields).toMatchObject({ front: 1, left: 1 });
    expect(() => applyRepairs(structuredClone(sh), [{ kind: 'move', from: 'left', to: 'right' }])).toThrow(); // not adjacent
    expect(suggestRepair(s, shipById(s, 'p1-0'), 4).length).toBeGreaterThan(0);
  });
});

describe('table sizes', () => {
  it('fleets deploy on every table size without overlapping, and battles end on them', async () => {
    const { TABLE_SIZES, onTable, shipsOverlap } = await import('../src');
    for (const size of Object.values(TABLE_SIZES)) {
      let s = createFleetGame({ seed: 4, players, table: size, fleets: { p1: ['bastion', 'warden', 'lancer'], p2: ['tyrant', 'marauder', 'cutter'] } });
      for (const a of s.ships) {
        expect(onTable(a, a.pose, s.table)).toBe(true);
        for (const b of s.ships) if (a !== b) expect(shipsOverlap(a, a.pose, b, b.pose)).toBe(false);
      }
      let steps = 0;
      while (s.pending && steps++ < 3000) s = apply(s, fleetDecide(s));
      expect(s.phase).toBe('over');
      expect(s.ships.every((sh) => sh.destroyed || onTable(sh, sh.pose, s.table))).toBe(true);
    }
  });
});

describe('damage odds', () => {
  it('the distribution sums to 1 and matches the average damage', async () => {
    const { damageDistribution, damageOdds, expectedDamage } = await import('../src');
    const pool = { red: 2, blue: 1, black: 2 };
    const dist = damageDistribution(pool);
    expect(dist.reduce((a, x) => a + x, 0)).toBeCloseTo(1);
    expect(dist.reduce((a, x, d) => a + x * d, 0)).toBeCloseTo(expectedDamage(pool));
    const o = damageOdds({ blue: 1 }, 0);
    expect(o.through).toBeCloseTo(0.75); // blue: 6 of 8 faces deal damage
    expect(o.low).toBeLessThanOrEqual(o.high);
  });
});

describe('squadrons', () => {
  const withSq = (a: string[], b: string[], qa: string[], qb: string[], seed = 7, c: Command = 'concentrate') =>
    setDials(createFleetGame({ seed, players, fleets: { p1: a, p2: b }, squadrons: { p1: qa, p2: qb } }), c);
  const sq = (s: FleetState, id: string) => s.squadrons.find((q) => q.id === id)!;
  const put = (s: FleetState, id: string, x: number, y: number) => { sq(s, id).pose = { x, y, h: 0 }; return sq(s, id); };

  it('deploy ahead of their ships, on the table and clear of everything', async () => {
    const { squadronFits } = await import('../src');
    const s = withSq(['bastion', 'lancer'], ['tyrant'], ['kestrelSq', 'anvilSq', 'javelinSq'], ['waspSq', 'hammerSq']);
    expect(s.squadrons).toHaveLength(5);
    for (const q of s.squadrons) expect(squadronFits(s, q, q.pose)).toBe(true);
  });

  it('engagement: an enemy squadron at distance 1 engages (Heavy ones do not); engaged squadrons cannot move or attack ships', async () => {
    const { engagedBy, squadronCan, squadronAttackOptions } = await import('../src');
    const s = withSq(['bastion'], ['tyrant'], ['kestrelSq'], ['waspSq', 'hammerSq']);
    const k = put(s, 'p1-s0', 900, 450);
    put(s, 'p2-s1', 960, 450); // Hammer (heavy) 25 mm apart
    put(s, 'p2-s0', 1300, 450);
    expect(engagedBy(s, k)).toHaveLength(0);
    put(s, 'p2-s0', 840, 450); // Wasp 25 mm away
    expect(engagedBy(s, k).map((q) => q.id)).toEqual(['p2-s0']);
    expect(squadronCan(s, k, { id: k.id, moved: false, attacked: false, commanded: false }).canMove).toBe(false);
    expect(squadronAttackOptions(s, k).every((o) => o.zone === null && o.target === 'p2-s0')).toBe(true);
  });

  it('Escort: squadrons it engages must attack it first', async () => {
    const { squadronAttackOptions } = await import('../src');
    const s = withSq(['bastion'], ['tyrant'], ['kestrelSq'], ['waspSq']);
    const w = put(s, 'p2-s0', 900, 450);
    put(s, 'p1-s0', 960, 450); // Kestrel (escort) engages the Wasp
    expect(squadronAttackOptions(s, w).map((o) => o.target)).toEqual(['p1-s0']);
  });

  it('moves within its speed, not onto a ship', async () => {
    const { legalSquadronMove, moveReach } = await import('../src');
    const s = withSq(['bastion'], ['tyrant'], ['javelinSq'], []);
    const j = sq(s, 'p1-s0');
    const reach = moveReach(j);
    expect(legalSquadronMove(s, j, j.pose.x + reach - 1, j.pose.y)).toBe(true);
    expect(legalSquadronMove(s, j, j.pose.x + reach + 5, j.pose.y)).toBe(false);
    const ship = shipById(s, 'p1-0');
    expect(legalSquadronMove(s, j, ship.pose.x, ship.pose.y)).toBe(false);
  });

  it('crits from a squadron without Bomber do nothing to ships; Scatter cancels a whole attack', () => {
    const s = withSq(['warden'], ['marauder'], [], ['waspSq']);
    const ship = shipById(s, 'p1-0');
    const atk: AttackInProgress = { attacker: 'p2-s0', from: null, defender: ship.id, zone: 'front', range: 'close', obstructed: false, dice: [{ color: 'black', face: 'crit' }, { color: 'black', face: 'hitcrit' }], locked: [] };
    expect(resolveDefense(ship, { ...atk, weakCrits: true }, [], () => 'blank').total).toBe(1);
    expect(resolveDefense(ship, atk, [], () => 'blank').total).toBe(3);
    const w = sq(s, 'p2-s0');
    const onSq: AttackInProgress = { ...atk, attacker: 'p1-0', from: 'front', defender: w.id, zone: null, range: 'medium', dice: [{ color: 'blue', face: 'hit' }, { color: 'blue', face: 'crit' }] };
    expect(resolveDefense(w, onSq, [], () => 'blank').hull).toBe(2);
    expect(resolveDefense(w, onSq, [{ token: 0 }], () => 'blank').hull).toBe(0); // Wasp's Scatter
  });

  it('ships can attack squadrons with their anti-squadron guns', () => {
    const s = withSq(['bastion'], ['tyrant'], [], ['waspSq']);
    const b = place(s, 'p1-0', 900, 200, Math.PI / 2);
    put(s, 'p2-s0', 900, 200 + 64.5 + 17.5 + 100);
    const opts = attackOptions(s, b).filter((o) => o.target === 'p2-s0');
    expect(opts.length).toBeGreaterThan(0);
    expect(opts.every((o) => o.zone === null)).toBe(true);
  });

  it('the squadron phase: after the ships, players alternate two squadrons each', () => {
    let s = withSq(['bastion'], ['tyrant'], ['kestrelSq', 'anvilSq', 'javelinSq'], ['waspSq']);
    const order: string[] = [];
    while (s.round === 1 && s.pending) {
      if (s.pending.kind === 'squadronActivate') order.push(s.pending.player);
      s = apply(s, fleetDecide(s));
    }
    expect(order).toEqual(['p1', 'p1', 'p2', 'p1']);
  });

  it('the Squadron order activates nearby squadrons, which then sit out the squadron phase', () => {
    let s = withSq(['bastion'], ['tyrant'], ['kestrelSq', 'anvilSq'], [], 7, 'squadron');
    s = apply(s, { type: 'activate', player: 'p1', shipId: 'p1-0' });
    if (s.pending?.kind === 'reveal') s = apply(s, { type: 'reveal', player: 'p1', bank: false });
    expect(s.pending).toMatchObject({ kind: 'squadronCommand', left: 3 });
    s = apply(s, { type: 'commandSquadron', player: 'p1', squadronId: 'p1-s0' });
    expect(s.pending).toMatchObject({ kind: 'squadron', squadronId: 'p1-s0', canMove: true });
    const k = sq(s, 'p1-s0');
    s = apply(s, { type: 'squadronMove', player: 'p1', x: k.pose.x, y: k.pose.y + 60 });
    // Nothing in reach to attack: its activation ends by itself.
    if (s.pending?.kind === 'squadron') s = apply(s, { type: 'squadronDone', player: 'p1' });
    expect(sq(s, 'p1-s0').activated).toBe(true);
    expect(s.pending).toMatchObject({ kind: 'squadronCommand', left: 2 });
    s = apply(s, { type: 'commandSquadron', player: 'p1', squadronId: null });
    expect(['attack', 'maneuver']).toContain(s.pending?.kind);
  });

  it('a ship that ends on a squadron pushes it aside', async () => {
    const { squadronFits } = await import('../src');
    let s = withSq(['warden'], ['marauder'], [], ['waspSq']);
    place(s, 'p1-0', 900, 300, Math.PI / 2);
    put(s, 'p2-s0', 900, 300 + 140);
    s = activate(s, 'p1-0');
    while (s.pending?.kind === 'attack' || s.pending?.kind === 'locks' || s.pending?.kind === 'defend' || s.pending?.kind === 'reroll') {
      s = s.pending.kind === 'attack' ? apply(s, { type: 'endAttacks', player: 'p1' }) : apply(s, fleetDecide(s));
    }
    s = apply(s, { type: 'maneuver', player: 'p1', speed: 2, clicks: [0, 0] });
    const w = sq(s, 'p2-s0');
    expect(s.log.some((e) => e.type === 'squadronMoved' && e.squadronId === 'p2-s0')).toBe(true);
    expect(squadronFits(s, w, w.pose)).toBe(true);
  });

  it('AI battles with squadrons play to a result, and replay the same from a seed', () => {
    const run = (seed: number) => {
      let s = createFleetGame({ seed, players, fleets: { p1: ['bastion', 'lancer'], p2: ['tyrant', 'cutter'] }, squadrons: { p1: ['kestrelSq', 'anvilSq'], p2: ['waspSq', 'hammerSq', 'corsairSq'] } });
      let steps = 0;
      while (s.pending && steps++ < 5000) s = apply(s, fleetDecide(s));
      return s;
    };
    for (const seed of [1, 2, 3]) {
      const s = run(seed);
      expect(s.phase).toBe('over');
      expect(s.log.some((e) => e.type === 'attack' && e.from === null)).toBe(true); // squadrons attacked
      expect(s.log.some((e) => e.type === 'squadronMoved')).toBe(true);
    }
    expect(JSON.stringify(run(5).log)).toBe(JSON.stringify(run(5).log));
  });
});

describe('damage cards', () => {
  it('hull damage deals cards: the first face up after a critical hit, unless Contain is spent', async () => {
    const { dealCards } = await import('../src');
    const s = game(['warden'], ['marauder']);
    const ship = shipById(s, 'p1-0');
    ship.shields = { front: 0, left: 0, right: 0, rear: 0 };
    const atk = (faces: ('hit' | 'crit')[]): AttackInProgress => ({ attacker: 'p2-0', from: 'front', defender: ship.id, zone: 'front', range: 'medium', obstructed: false, dice: faces.map((face) => ({ color: 'blue' as const, face })), locked: [] });
    expect(resolveDefense(ship, atk(['hit', 'crit']), [], () => 'blank').crit).toBe(true);
    expect(resolveDefense(ship, atk(['hit', 'hit']), [], () => 'blank').crit).toBe(false);
    ship.tokens = [{ kind: 'contain', state: 'ready' }];
    expect(resolveDefense(ship, atk(['hit', 'crit']), [{ token: 0 }], () => 'blank').crit).toBe(false);
    dealCards(s, ship, 2, true, 'front');
    expect(ship.cards).toHaveLength(2);
    expect(ship.cards[0].faceUp).toBe(true);
    expect(ship.cards.slice(1).every((c) => !c.faceUp)).toBe(true);
    expect(ship.damage).toBe(ship.cards.length);
  });

  it('face-up cards: engines cut top speed, a damaged battery cuts that zone\'s guns, comms stop saving orders, repairs remove them first', async () => {
    const { shipTopSpeed, zoneDice, canBank, applyRepairs } = await import('../src');
    const s = game(['lancer'], ['cutter']);
    const ship = shipById(s, 'p1-0');
    expect(shipTopSpeed(ship)).toBe(4);
    ship.cards = [{ id: 'engines', faceUp: true }, { id: 'battery', faceUp: true, zone: 'front' }, { id: 'comms', faceUp: true }, { id: 'fire', faceUp: false }];
    ship.damage = 4;
    expect(shipTopSpeed(ship)).toBe(3);
    expect(zoneDice(ship, 'front')).toEqual({ blue: 2 }); // red 1 blue 2 -> one red fewer
    expect(canBank(ship, 'navigate')).toBe(false);
    applyRepairs(ship, [{ kind: 'hull' }]);
    expect(ship.cards.map((c) => c.id)).toEqual(['battery', 'comms', 'fire']);
  });

  it('a hull fire burns at the end of the round: one more damage, then it is out', () => {
    let s = game(['bastion'], ['tyrant']);
    const b = shipById(s, 'p1-0');
    b.cards = [{ id: 'fire', faceUp: true }];
    b.damage = 1;
    while (s.round === 1 && s.pending) s = apply(s, fleetDecide(s));
    const after = shipById(s, 'p1-0');
    expect(s.log.some((e) => e.type === 'fire' && e.shipId === 'p1-0')).toBe(true);
    expect(after.cards.find((c) => c.id === 'fire')!.faceUp).toBe(false);
    expect(after.damage).toBeGreaterThanOrEqual(2);
  });
});

describe('obstacles and deployment', () => {
  it('obstacles sit between the deployment zones, apart from each other', async () => {
    const { generateObstacles, DEPLOY_ZONE } = await import('../src');
    for (const seed of [1, 2, 3, 4]) {
      const s = createFleetGame({ seed, players, fleets: { p1: ['warden'], p2: ['marauder'] }, obstacles: true });
      expect(s.obstacles.length).toBeGreaterThanOrEqual(4);
      for (const o of s.obstacles) for (const p of o.polygon) { expect(p.y).toBeGreaterThan(DEPLOY_ZONE); expect(p.y).toBeLessThan(TABLE.h - DEPLOY_ZONE); }
      expect(generateObstacles({ rng: seed }).length).toBeGreaterThan(0);
    }
  });

  it('ending on an asteroid deals a card; on debris, 2 damage to shields; a station repairs', async () => {
    const { obstaclesUnder } = await import('../src');
    const run = (kind: 'asteroid' | 'debris' | 'station') => {
      const square = [{ x: 860, y: 430 }, { x: 940, y: 430 }, { x: 940, y: 520 }, { x: 860, y: 520 }];
      let s = setDials(createFleetGame({ seed: 3, players, fleets: { p1: ['warden'], p2: ['marauder'] }, obstacles: [{ id: 'o0', kind, polygon: square }] }));
      const w = place(s, 'p1-0', 900, 330, Math.PI / 2);
      w.cards = [{ id: 'fire', faceUp: false }]; w.damage = 1;
      s = activate(s, 'p1-0');
      while (s.pending?.kind !== 'maneuver') s = apply(s, s.pending?.kind === 'attack' ? { type: 'endAttacks', player: 'p1' } : fleetDecide(s));
      s = apply(s, { type: 'maneuver', player: 'p1', speed: 2, clicks: [0, 0] });
      const after = shipById(s, 'p1-0');
      expect(obstaclesUnder(s, after).length).toBe(1);
      return after;
    };
    expect(run('asteroid').damage).toBe(2);
    const d = run('debris');
    expect(Object.values(d.shields).reduce((a, b) => a + b, 0)).toBe(8 - 2);
    expect(run('station').damage).toBe(0);
  });

  it('an obstacle across the line of fire obstructs it', () => {
    const block = [{ x: 860, y: 520 }, { x: 940, y: 520 }, { x: 940, y: 540 }, { x: 860, y: 540 }];
    const s = setDials(createFleetGame({ seed: 3, players, fleets: { p1: ['bastion'], p2: ['tyrant'] }, obstacles: [{ id: 'o0', kind: 'debris', polygon: block }] }));
    const b = place(s, 'p1-0', 900, 200, Math.PI / 2);
    place(s, 'p2-0', 900, 937, -Math.PI / 2);
    const opt = attackOptions(s, b).find((o) => o.from === 'front' && o.zone === 'front')!;
    expect(opt.obstructed).toBe(true);
  });

  it('deployment: players alternate placing units in their own zone; Auto places the rest', async () => {
    const { canDeployAt } = await import('../src');
    let s = createFleetGame({ seed: 2, players, fleets: { p1: ['bastion', 'lancer'], p2: ['tyrant'] }, squadrons: { p1: [], p2: ['waspSq'] }, obstacles: true, deploy: true });
    expect(s.phase).toBe('deploy');
    expect(s.pending).toEqual({ kind: 'deploy', player: 'p1', unitId: 'p1-0' });
    expect(() => apply(s, { type: 'deploy', player: 'p1', unitId: 'p1-0', x: 900, y: 600 })).toThrow(); // outside the zone
    s = apply(s, { type: 'deploy', player: 'p1', unitId: 'p1-0', x: 500, y: 260, speed: 1 });
    expect(shipById(s, 'p1-0').speed).toBe(1);
    expect(s.pending).toMatchObject({ kind: 'deploy', player: 'p2', unitId: 'p2-0' });
    s = apply(s, fleetDecide(s));
    expect(s.pending).toMatchObject({ kind: 'deploy', player: 'p1', unitId: 'p1-1' });
    s = apply(s, { type: 'autoDeploy', player: 'p1' });
    expect(s.pending).toMatchObject({ kind: 'deploy', player: 'p2', unitId: 'p2-s0' });
    s = apply(s, fleetDecide(s));
    expect(s.phase).toBe('command');
    expect(s.undeployed).toEqual([]);
    for (const u of [...s.ships, ...s.squadrons]) expect(canDeployAt({ ...s, undeployed: [u.id] }, u, u.pose)).toBe(true);
  });

  it('AI battles with obstacles, deployment and squadrons play to a result', () => {
    for (const seed of [1, 2]) {
      let s = createFleetGame({ seed, players, fleets: { p1: ['bastion', 'lancer'], p2: ['tyrant', 'cutter'] }, squadrons: { p1: ['kestrelSq', 'anvilSq'], p2: ['waspSq', 'hammerSq'] }, obstacles: true, deploy: true });
      let steps = 0;
      while (s.pending && steps++ < 6000) s = apply(s, fleetDecide(s));
      expect(s.phase).toBe('over');
    }
  });
});
