import { describe, expect, it } from 'vitest';
import {
  COMMANDERS, FLEET_SHIPS, FLEET_UPGRADES, apply, attackOptions, baseEngineering, commandReach, commandersOf, createFleetGame,
  damageDistribution, damageOdds, engineeringOf, expectedDamage, fleetDecide, navigateAllowance, orderedShot, pointsScored, poolSize, randomGear, refireBlanks,
  refitPoints, refitProblem, resolveDefense, shipById, shipHull, shipPoints, shipShot, slotsOf, squadronValue, tokenLimit, upgradesFor,
  type AttackInProgress, type Die, type FleetSetup, type FleetShip, type FleetState,
} from '../src';

const players = [{ id: 'p1', name: 'One', faction: 'coalition' as const }, { id: 'p2', name: 'Two', faction: 'syndicate' as const }];
const start = (a: string[], b: string[], more: Partial<FleetSetup> = {}) => createFleetGame({ seed: 5, players, fleets: { p1: a, p2: b }, ...more });
const withUps = (typeId: string, ...ids: string[]) => {
  const co = FLEET_SHIPS[typeId].faction === 'coalition';
  const s = start(co ? [typeId] : ['lancer'], co ? ['cutter'] : [typeId], { upgrades: { p1: co ? [ids] : [], p2: co ? [] : [ids] } });
  return shipById(s, co ? 'p1-0' : 'p2-0');
};
const withCommander = (id: string, ships = ['warden', 'lancer']) => {
  const co = COMMANDERS[id].faction === 'coalition';
  const mine = co ? ships : ['marauder', 'cutter'];
  return start(co ? mine : ['lancer'], co ? ['cutter'] : mine, { commanders: { p1: co ? { id, ship: 0 } : null, p2: co ? null : { id, ship: 0 } } });
};
/** What a ship may do on its move, with a Navigate order carried out or not. */
const nav = (ship: FleetShip, dial = false) => navigateAllowance({ active: { shipId: ship.id, dial: dial ? 'navigate' : null } as FleetState['active'] }, ship, false);
/** Play the AI for both sides until `stop`, or the end. */
function play(s: FleetState, stop: (s: FleetState) => boolean = () => false) {
  for (let i = 0; s.pending && !stop(s) && i < 3000; i++) s = apply(s, fleetDecide(s));
  return s;
}

describe('fitting', () => {
  it('every upgrade fits a hull, every slot has a choice, and each side has commanders', () => {
    for (const u of Object.values(FLEET_UPGRADES)) expect(Object.keys(FLEET_SHIPS).some((t) => upgradesFor(t).includes(u)), u.id).toBe(true);
    for (const t of Object.keys(FLEET_SHIPS)) for (const slot of slotsOf(t)) expect(upgradesFor(t).some((u) => u.slot === slot), `${t} ${slot}`).toBe(true);
    expect(commandersOf('coalition')).toHaveLength(3);
    expect(commandersOf('syndicate')).toHaveLength(3);
  });

  it('refuses a slot the hull lacks, two in one slot, an unknown upgrade, and the other side\'s commander', () => {
    expect(refitProblem('lancer', ['long-turbolasers', 'armor-belt'])).toBeNull();
    expect(refitProblem('lancer', ['hangar-crews'])).toMatch(/hangar/);
    expect(refitProblem('lancer', ['long-turbolasers', 'ion-batteries'])).toMatch(/weapon/);
    expect(refitProblem('lancer', ['nope'])).toMatch(/nope/);
    expect(() => start(['lancer'], ['cutter'], { upgrades: { p1: [['hangar-crews']], p2: [] } })).toThrow(/hangar/);
    expect(() => start(['lancer'], ['cutter'], { commanders: { p1: { id: 'venn', ship: 0 }, p2: null } })).toThrow(/venn/);
    expect(() => start(['lancer'], ['cutter'], { commanders: { p1: { id: 'voss', ship: 3 }, p2: null } })).toThrow(/flagship/);
  });

  it('a random fit stays legal and within its budget, and skips squadron gear without squadrons', () => {
    for (let i = 0; i < 60; i++) {
      const ships = ['bastion', 'lancer'];
      const g = randomGear('coalition', ships, 50, i % 2 === 0);
      ships.forEach((t, k) => expect(refitProblem(t, g.upgrades[k])).toBeNull());
      const cost = g.upgrades.reduce((a, u) => a + refitPoints(u), 0) + (g.commander ? COMMANDERS[g.commander.id].points : 0);
      expect(cost).toBe(50 - g.left);
      expect(g.left).toBeGreaterThanOrEqual(0);
      expect(g.commander?.ship ?? 0).toBe(0);
      if (i % 2) { expect(g.commander?.id).not.toBe('okoro'); expect(g.upgrades.flat()).not.toContain('hangar-crews'); }
    }
  });
});

describe('ship upgrades', () => {
  it('change hull, shields, engineering, squadron value, tokens and reach', () => {
    const b = withUps('bastion', 'armor-belt', 'hangar-crews', 'damage-control-chief');
    expect(shipHull(b)).toBe(FLEET_SHIPS.bastion.hull + 1);
    expect(squadronValue(b)).toBe(FLEET_SHIPS.bastion.squadron + 1);
    expect(baseEngineering(b)).toBe(FLEET_SHIPS.bastion.engineering + 1);
    expect(engineeringOf(b)).toBe(FLEET_SHIPS.bastion.engineering + 1);
    const l = withUps('lancer', 'flank-shields', 'signals-officer');
    expect(l.shields.left).toBe(FLEET_SHIPS.lancer.zones.left.shields + 1);
    expect(l.shields.front).toBe(FLEET_SHIPS.lancer.zones.front.shields);
    expect(l.commandTokens).toEqual(['navigate']);
    expect(tokenLimit(l)).toBe(FLEET_SHIPS.lancer.command + 1);
    expect(commandReach(withUps('warden', 'relay-antennas'))).toBeGreaterThan(commandReach(withUps('warden')));
  });

  it('add guns only at their range, only against their kind of target, and never to guns that can\'t reach', () => {
    const guns = { red: 2, blue: 1, black: 1 };
    const t = withUps('bastion', 'long-turbolasers', 'flak-crews');
    expect(shipShot(t, guns, 'long', 'ship', false).pool).toEqual({ red: 3 });
    expect(shipShot(t, guns, 'medium', 'ship', false).pool).toEqual({ red: 2, blue: 1 });
    expect(shipShot(t, { blue: 1 }, 'close', 'squadron', false).pool).toEqual({ blue: 2 });
    expect(shipShot(t, { black: 2 }, 'long', 'ship', false)).toEqual({ pool: {}, refires: 0, gear: [] });
    expect(shipShot(withUps('warden', 'forward-spotters'), guns, 'long', 'ship', true)).toEqual({ pool: { red: 2 }, refires: 0, gear: ['forward-spotters'] });
    expect(shipShot(withUps('warden'), guns, 'long', 'ship', true).pool).toEqual({ red: 1 });
  });

  it('Navigate gear works with the order or on every move, as written', () => {
    expect(nav(withUps('warden', 'veteran-helm'), false)).toEqual({ speed: 0, yaw: false });
    expect(nav(withUps('warden', 'veteran-helm'), true)).toEqual({ speed: 2, yaw: true });
    expect(nav(withUps('bastion', 'maneuver-thrusters'), false)).toEqual({ speed: 0, yaw: true });
  });

  it('Strike Coordinator adds a gun to ordered squadrons', () => {
    expect(orderedShot(withUps('warden', 'strike-coordinator'), { black: 1 }).pool).toEqual({ black: 1, blue: 1 });
    expect(orderedShot(withUps('warden'), { black: 1 })).toEqual({ pool: { black: 1 }, gear: [] });
  });

  it('Blast Doors keeps a critical hit face down until it runs out', () => {
    const d = withUps('tyrant', 'blast-doors');
    d.shields.front = 0;
    const atk = { attacker: 'a', from: 'front', defender: d.id, zone: 'front', range: 'long', obstructed: false, dice: [{ color: 'red', face: 'crit' }], locked: [] } as AttackInProgress;
    const r = resolveDefense(d, atk, [], () => 'blank');
    expect(r).toMatchObject({ hull: 1, crit: false, containedBy: 'blast-doors' });
    d.upgrades[0].uses = 0;
    expect(resolveDefense(d, atk, [], () => 'blank')).toMatchObject({ hull: 1, crit: true });
  });
});

describe('refired shots', () => {
  it('only misses are fired again, up to the limit', () => {
    const dice: Die[] = [{ color: 'red', face: 'blank' }, { color: 'red', face: 'hit' }, { color: 'red', face: 'blank' }];
    expect(refireBlanks({ rng: 3 }, dice, 1)).toBe(1);
    expect(dice[1].face).toBe('hit');
    expect(dice[2].face).toBe('blank');
  });

  it('the odds match what is rolled', () => {
    const pool = { red: 2, black: 1 };
    const dist = damageDistribution(pool, undefined, 1);
    expect(dist.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
    expect(expectedDamage(pool, 0)).toBeCloseTo(damageDistribution(pool).reduce((a, x, d) => a + x * d, 0), 9);
    expect(expectedDamage(pool, 1)).toBeGreaterThan(expectedDamage(pool));
    expect(damageOdds(pool, 1, undefined, 1).through).toBeGreaterThan(damageOdds(pool, 1).through);
  });
});

describe('commanders', () => {
  it('cover the whole fleet, and only their own', () => {
    const s = withCommander('voss');
    expect(nav(shipById(s, 'p1-0'), false).speed).toBe(1);
    expect(nav(shipById(s, 'p1-1'), false).speed).toBe(1);
    expect(nav(shipById(s, 'p2-0'), false).speed).toBe(0);
    expect(shipById(s, 'p1-0').flagship).toBe(true);
    expect(shipById(s, 'p1-1').flagship).toBe(false);
  });

  it('are lost with the flagship, which is worth their points', () => {
    let s = withCommander('voss');
    const flag = shipById(s, 'p1-0');
    expect(shipPoints(flag)).toBe(FLEET_SHIPS.warden.points + COMMANDERS.voss.points);
    expect(shipPoints(shipById(s, 'p1-1'))).toBe(FLEET_SHIPS.lancer.points);
    // Fly the flagship out of the battle: a retreat gives up half.
    s = play(s, (x) => x.pending?.kind === 'activate' && x.pending.player === 'p1');
    const f = shipById(s, 'p1-0');
    f.pose = { x: 900, y: 30, h: -Math.PI / 2 };
    s = apply(s, { type: 'activate', player: 'p1', shipId: 'p1-0' });
    s = play(s, (x) => x.pending?.kind === 'maneuver');
    s = apply(s, { type: 'maneuver', player: 'p1', speed: f.speed, clicks: Array(f.speed).fill(0) });
    expect(shipById(s, 'p1-0').destroyed).toBe(true);
    expect(pointsScored(shipById(s, 'p1-0'))).toBe(Math.floor((FLEET_SHIPS.warden.points + COMMANDERS.voss.points) / 2));
    expect(shipById(s, 'p1-1').commander).toBeNull();
    expect(nav(shipById(s, 'p1-1'), false).speed).toBe(0);
    expect(s.log.some((e) => e.type === 'commanderLost' && e.commander === 'voss')).toBe(true);
  });

  it('Krell hands out Concentrate Fire tokens, Venn refires at close range only', () => {
    const s = withCommander('krell');
    for (const id of ['p2-0', 'p2-1']) expect(shipById(s, id).commandTokens).toEqual(['concentrate']);
    const v = shipById(withCommander('venn'), 'p2-1');
    expect(shipShot(v, { red: 1 }, 'close', 'ship', false).refires).toBe(2);
    expect(shipShot(v, { red: 1 }, 'long', 'ship', false).refires).toBe(0);
  });
});

describe('Emergency Shields', () => {
  /** A Lancer hit on the front with one shield left on its left side, some of it redirected there. */
  const hit = (redirect: boolean) => {
    let s!: FleetState;
    for (let seed = 1; seed <= 40 && !s?.pending; seed++) {
      s = play(start(['lancer'], ['tyrant', 'tyrant'], { seed, upgrades: { p1: [['emergency-shields']], p2: [] } }), (x) => x.pending?.kind === 'defend' && x.pending.player === 'p1' && !!x.attack?.zone);
    }
    s = structuredClone(s);
    const ship = shipById(s, 'p1-0'), atk = s.attack!;
    expect(atk.zone).not.toBeNull();
    atk.zone = 'front';
    atk.dice = atk.dice.slice(0, 2).map((d) => ({ ...d, face: 'hit' as const }));
    ship.shields = { front: redirect ? 3 : 2, left: 1, right: 2, rear: 1 };
    ship.upgrades[0].uses = 1;
    ship.tokens = [{ kind: 'redirect', state: 'ready' }];
    return apply(s, { type: 'defend', player: 'p1', spend: redirect ? [{ token: 0, zone: 'left' }] : [] });
  };
  it('refills the attacked zone, or one emptied by redirected damage, once', () => {
    const a = shipById(hit(false), 'p1-0');
    expect([a.shields.front, a.upgrades[0].uses]).toEqual([2, 0]);
    const b = shipById(hit(true), 'p1-0');
    expect([b.shields.front, b.shields.left, b.upgrades[0].uses]).toEqual([2, 2, 0]);
  });
});

describe('AI battles with gear', () => {
  it('play to a result, use the gear, and replay the same from a seed', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 12; seed++) {
      let r = seed * 7919 + 1e6;
      for (let k = 0; k < 5; k++) r = (r * 48271) % 2147483647;
      const random = () => (r = (r * 48271) % 2147483647) / 2147483647;
      const fleets = { p1: ['bastion', 'lancer'], p2: ['tyrant', 'cutter'] };
      const a = randomGear('coalition', fleets.p1, 60, true, random), b = randomGear('syndicate', fleets.p2, 60, true, random);
      const setup: FleetSetup = { seed, players, fleets, squadrons: { p1: ['kestrelSq', 'anvilSq'], p2: ['waspSq', 'hammerSq'] }, upgrades: { p1: a.upgrades, p2: b.upgrades }, commanders: { p1: a.commander, p2: b.commander } };
      const s = play(createFleetGame(setup));
      expect(s.result).not.toBeNull();
      for (const sh of s.ships) for (const n of Object.values(sh.shields)) expect(n).toBeGreaterThanOrEqual(0);
      for (const e of s.log) { if (e.type === 'gear') seen.add(e.source); if (e.type === 'attack' && e.gear) e.gear.forEach((g) => seen.add(g)); }
      if (seed === 1) expect(play(createFleetGame(setup)).log).toEqual(s.log);
    }
    expect(seen.size).toBeGreaterThan(5);
  });

  it('attack options carry the gear that changed them', () => {
    const s = play(start(['bastion'], ['tyrant'], { upgrades: { p1: [['long-turbolasers']], p2: [] } }), (x) => x.pending?.kind === 'attack' && x.pending.shipId === 'p1-0');
    const long = attackOptions(s, shipById(s, 'p1-0'), []).find((o) => o.range === 'long');
    if (long) { expect(long.gear).toContain('long-turbolasers'); expect(poolSize(long.pool)).toBeGreaterThan(1); }
  });
});
