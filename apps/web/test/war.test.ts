import { describe, expect, it } from 'vitest';
import { createFleetGame } from '@xw/fleet';
import { WAR_PLAYERS, autoFleet, autoMission } from '../src/war/auto';
import * as W from '../src/war/rules';
import type { FleetReport, War } from '../src/war/rules';

/** A war with the fleet at the Relay, next to the Gate, and no raiders about. */
const atRelay = (f: (w: War) => void = () => {}) => { const w = W.newWar(7); w.fleet.at = 'relay'; w.raiders = null; w.raidersBack = 99; f(w); return w; };
const report = (w: War, id: W.SystemId, x: Partial<FleetReport> = {}): FleetReport => {
  const f = W.fleetFight(w, id).setup;
  return { won: true, drew: false, withdrew: false, mine: f.damage!.p1.map((damage) => ({ lost: false, damage })), mySquadrons: f.squadrons!.p1.map(() => false), theirs: f.fleets.p2.map(() => true), theirSquadrons: f.squadrons!.p2.map(() => true), ...x };
};

describe('war map', () => {
  it('a clean strike lowers the alert and cuts off the raiders next door; a costly one raises it', () => {
    const w = atRelay((n) => { n.raiders = { at: 'blackreef', next: null, wait: 9, ships: ['cutter'], squadrons: [] }; });
    expect(W.defenseOf(w, 'gate').raiders).toBe(true);
    const clean = W.afterStrike(w, 'gate', { won: true, losses: 0 });
    expect(clean.systems.gate).toMatchObject({ alert: 0, cut: true, struck: true });
    expect(W.defenseOf(clean, 'gate').raiders).toBe(false);
    expect(W.afterStrike(w, 'gate', { won: true, losses: 1 }).systems.gate).toMatchObject({ alert: 2, cut: true });
    expect(W.afterStrike(w, 'gate', { won: false, losses: 1 }).systems.gate).toMatchObject({ alert: 2, cut: false });
    expect(clean.turn).toBe(w.turn + 1);
  });

  it('alert changes the defense and who places first', () => {
    const setup = (alert: W.Alert) => W.fleetFight(atRelay((n) => { n.systems.gate.alert = alert; }), 'gate').setup;
    expect([0, 1, 2, 3].map((a) => setup(a as W.Alert).fleets.p2.length + setup(a as W.Alert).squadrons!.p2.length)).toEqual([2, 3, 4, 5]);
    expect([0, 1, 2, 3].map((a) => setup(a as W.Alert).deployFirst)).toEqual(['p2', undefined, 'p1', 'p1']);
    const s = createFleetGame({ ...setup(2), seed: 3, players: WAR_PLAYERS });
    expect(s.undeployed.slice(0, 6).every((id) => id.startsWith('p1'))).toBe(true);
  });

  it('damage and losses carry over, and damaged ships start the next battle damaged', () => {
    const w = atRelay();
    const r = report(w, 'gate', { won: false, theirs: [false], theirSquadrons: [true, false] });
    r.mine[0].damage = 3; r.mine[1].lost = true; r.mySquadrons[2] = true;
    const n = W.afterFleet(w, W.fleetFight(w, 'gate'), r);
    expect(n.fleet).toEqual({ at: 'relay', ships: [{ typeId: 'warden', damage: 3 }, { typeId: 'lancer', damage: 0 }], squadrons: ['kestrelSq', 'javelinSq'] });
    expect(n.systems.gate).toMatchObject({ ships: ['marauder'], squadrons: ['corsairSq'], alert: 2 });
    const s = createFleetGame({ ...W.fleetFight(n, 'gate').setup, seed: 3, players: WAR_PLAYERS });
    expect(s.ships[0]).toMatchObject({ damage: 3 });
    expect(s.ships[0].cards).toHaveLength(3);
  });

  it('taking Blackreef wins; losing Haven or running out of turns loses', () => {
    const near = atRelay((n) => { n.fleet.at = 'gate'; n.systems.gate.owner = 'you'; n.troops = 6; n.systems.blackreef.garrison = 0; });
    const wars = Array.from({ length: 12 }, (_, i) => { const w = { ...near, rng: i * 99991 + 1 }; return W.afterFleet(w, W.fleetFight(w, 'blackreef'), report(w, 'blackreef')); });
    expect(wars.some((w) => w.result === 'won')).toBe(true);
    const raid = atRelay((n) => { n.raiders = { at: 'relay', next: 'haven', wait: 0, ships: ['cutter'], squadrons: [] }; });
    const hit = W.hold(raid);
    expect(hit.attack).toBe('haven');
    expect(W.canScramble(hit)).toBe(false);
    const lost = report(hit, 'haven', { won: false, theirs: [false] });
    expect(W.afterFleet(hit, W.fleetFight(hit, 'haven'), lost).result).toBe('lost');
    expect(W.afterFleet(hit, W.fleetFight(hit, 'haven'), { ...lost, drew: true }).result).toBeNull();
    expect(W.hold(atRelay((n) => { n.turn = W.LAST_TURN; })).result).toBe('lost');
  });

  it('beaten on points by raiders who all died does not lose the system', () => {
    const w = atRelay((n) => { n.raiders = { at: 'gate', next: 'relay', wait: 0, ships: ['cutter'], squadrons: [] }; });
    const hit = W.hold(w);
    expect(hit.attack).toBe('relay');
    const n = W.afterFleet(hit, W.fleetFight(hit, 'relay'), report(hit, 'relay', { won: false }));
    expect(n.systems.relay.owner).toBe('you');
    expect(n.raiders).toBeNull();
  });

  it('losing the whole fleet still leaves a reserve at Haven', () => {
    const w = atRelay(), r = report(w, 'gate', { won: false });
    r.mine.forEach((x) => { x.lost = true; });
    const n = W.afterFleet(w, W.fleetFight(w, 'gate'), r);
    expect(n.fleet.at).toBe('haven');
    expect(n.fleet.ships.length).toBeGreaterThan(0);
  });

  it('alert settles after two quiet turns; supplies buy repairs, dearer away from Haven', () => {
    let w = W.afterStrike(atRelay(), 'gate', { won: false, losses: 0 });
    w = W.hold(W.hold(w));
    expect(w.systems.gate.alert).toBe(1);
    const hurt = (at: W.SystemId) => atRelay((n) => { n.fleet.at = at; n.fleet.ships[0].damage = 2; });
    expect([W.price(hurt('haven'), { kind: 'repair', ship: 0 }), W.price(hurt('relay'), { kind: 'repair', ship: 0 })]).toEqual([1, 2]);
    expect(W.buy(hurt('haven'), { kind: 'repair', ship: 0 })).toMatchObject({ supplies: 3 });
    expect(W.price(hurt('relay'), { kind: 'lancer' })).toBeNull();
  });

  it('auto-resolves real battles and missions', () => {
    const w = atRelay();
    const r = autoFleet(W.fleetFight(w, 'gate'), 5);
    expect(r.mine).toHaveLength(3);
    expect(autoMission(W.strikeMission(w, 'gate'), 5)).toHaveProperty('won');
    expect(autoMission(W.defendMission(w, 'relay'), 5)).toHaveProperty('won');
  }, 30000);
});
