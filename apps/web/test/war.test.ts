import { describe, expect, it } from 'vitest';
import { fitGear } from '@xw/engine';
import { createFleetGame, refitProblem } from '@xw/fleet';
import { GROUND_GEAR, TRAINING } from '@xw/ground';
import { WAR_PLAYERS, autoFleet, autoMission, autoSoldiers } from '../src/war/auto';
import * as W from '../src/war/rules';
import type { GroundReport } from '@xw/ground';
import type { FleetReport, War } from '../src/war/rules';

/** Ships of the first fleet. */
const at = (...xs: number[]) => xs.map((i) => ({ fleet: 1, i }));
/** A war with the fleet at the Relay, next to the Gate, and no raiders about. */
const atRelay = (f: (w: War) => void = () => {}) => { const w = W.newWar(7, 'difficult'); w.fleets[0].at = 'relay'; w.supplies = 6; w.systems.gate.ships = ['marauder']; w.raiders = []; w.due = []; f(w); return w; };
/** Your fleet over an enemy world whose ships are gone, since last turn. */
const over = (id: W.SystemId, f: (w: War) => void = () => {}) => atRelay((n) => { n.turn = 3; n.fleets[0].at = id; Object.assign(n.systems[id], { ships: [], squadrons: [], orbitOn: 1 }); f(n); });
const ground = (n: number, x: Partial<GroundReport> = {}): GroundReport => ({ won: true, rounds: 8, soldiers: Array.from({ length: n }, () => ({ home: true, kills: 0, downs: 0 })), ...x });
const report = (w: War, id: W.SystemId, x: Partial<FleetReport> = {}): FleetReport => {
  const f = W.fleetFight(w, id).setup;
  return { won: true, drew: false, withdrew: false, mine: f.damage!.p1.map((damage) => ({ lost: false, damage })), mySquadrons: f.squadrons!.p1.map(() => false), theirs: f.fleets.p2.map(() => true), theirSquadrons: f.squadrons!.p2.map(() => true), ...x };
};

describe('war map', () => {
  it('a clean strike lowers the alert and cuts off the raiders next door; a costly one raises it', () => {
    const w = atRelay((n) => { n.raiders = [{ id: 1, at: 'blackreef', next: null, wait: 9, ships: ['cutter'], squadrons: [] }]; });
    expect(W.defenseOf(w, 'gate').raiders).toBe(1);
    const clean = W.afterMission(w, 'gate', 'strike', { won: true, losses: 0 });
    expect(clean.systems.gate).toMatchObject({ alert: 0, cut: true, struck: true });
    expect(W.defenseOf(clean, 'gate').raiders).toBeNull();
    expect(W.afterMission(w, 'gate', 'strike', { won: true, losses: 1 }).systems.gate).toMatchObject({ alert: 2, cut: true });
    expect(W.afterMission(w, 'gate', 'strike', { won: false, losses: 1 }).systems.gate).toMatchObject({ alert: 2, cut: false });
    expect([clean.turn, clean.used.ace, W.endTurn(clean).turn]).toEqual([w.turn, true, w.turn + 1]);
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
    expect(n.fleets[0]).toMatchObject({ id: 1, moved: true, at: 'relay', ships: [{ typeId: 'warden', damage: 3 }, { typeId: 'lancer', damage: 0 }], squadrons: ['kestrelSq', 'javelinSq'] });
    expect(n.systems.gate).toMatchObject({ ships: ['marauder'], squadrons: ['corsairSq'], alert: 2 });
    const s = createFleetGame({ ...W.fleetFight(W.endTurn(n), 'gate').setup, seed: 3, players: WAR_PLAYERS });
    expect(s.ships[0]).toMatchObject({ damage: 3 });
    expect(s.ships[0].cards).toHaveLength(3);
  });

  it('taking Blackreef\'s capital wins; losing Haven or running out of turns loses', () => {
    const near = over('blackreef', (n) => { n.systems.gate.owner = 'you'; n.systems.blackreef.skies = 1; });
    expect(W.afterGround(near, W.groundFight(near, 'blackreef', 'capital'), ground(4)).result).toBe('won');
    const raid = atRelay((n) => { n.raiders = [{ id: 1, at: 'relay', next: 'haven', wait: 0, ships: ['cutter'], squadrons: [] }]; });
    const hit = W.endTurn(raid);
    expect(hit.attack).toBe('haven');
    expect(W.canScramble(hit)).toBe(false);
    const lost = report(hit, 'haven', { won: false, theirs: [false] });
    expect(W.afterFleet(hit, W.fleetFight(hit, 'haven'), lost).result).toBe('lost');
    expect(W.afterFleet(hit, W.fleetFight(hit, 'haven'), { ...lost, drew: true }).result).toBeNull();
    expect(W.endTurn(atRelay((n) => { n.turn = W.LAST_TURN; })).result).toBe('lost');
  });

  it('beaten on points by raiders who all died does not lose the system', () => {
    const w = atRelay((n) => { n.raiders = [{ id: 1, at: 'gate', next: 'relay', wait: 0, ships: ['cutter'], squadrons: [] }]; });
    const hit = W.endTurn(w);
    expect(hit.attack).toBe('relay');
    const n = W.afterFleet(hit, W.fleetFight(hit, 'relay'), report(hit, 'relay', { won: false }));
    expect(n.systems.relay.owner).toBe('you');
    expect(n.raiders).toEqual([]);
  });

  it('losing the whole fleet still leaves a reserve at Haven', () => {
    const w = atRelay(), r = report(w, 'gate', { won: false });
    r.mine.forEach((x) => { x.lost = true; });
    const n = W.afterFleet(w, W.fleetFight(w, 'gate'), r);
    expect(n.fleets[0].at).toBe('haven');
    expect(n.fleets[0].ships.length).toBeGreaterThan(0);
  });

  it('alert settles after two quiet turns; supplies buy repairs, dearer away from Haven', () => {
    let w = W.afterMission(atRelay(), 'gate', 'strike', { won: false, losses: 0 });
    w = W.endTurn(W.endTurn(W.endTurn(w)));
    expect(w.systems.gate.alert).toBe(1);
    const hurt = (at: W.SystemId) => atRelay((n) => { n.fleets[0].at = at; n.fleets[0].ships[0].damage = 2; });
    expect([W.price(hurt('haven'), { kind: 'repair', ship: { fleet: 1, i: 0 } }), W.price(hurt('relay'), { kind: 'repair', ship: { fleet: 1, i: 0 } })]).toEqual([1, 2]);
    expect(W.buy(hurt('haven'), { kind: 'repair', ship: { fleet: 1, i: 0 } })).toMatchObject({ supplies: 5 });
    expect(W.price(hurt('relay'), { kind: 'troops' })).toBeNull();
  });

  it('shows only what is next door until spies go in; a spied-on system places its ships first', () => {
    const w = W.newWar(7, 'difficult');
    expect(W.SYSTEM_IDS.map((id) => W.intelOf(w, id))).toEqual([2, 2, 1, 1, 0]);
    expect(W.canFlyMission(w, 'gate', 'spy')).toBe(true);
    expect(W.canFlyMission(w, 'gate', 'strike')).toBe(false);
    const n = W.afterMission(atRelay(), 'blackreef', 'spy', { won: true, losses: 0 });
    expect([W.intelOf(n, 'blackreef'), n.systems.blackreef.alert]).toEqual([2, 2]);
    expect(W.fleetFight(n, 'blackreef').setup.deployFirst).toBe('p2');
    expect(W.fleetFight(n, 'blackreef', { ...W.fullPlan(n, 'blackreef'), approach: 'bombard' }).setup.deployFirst).toBe('p1');
  });

  it('sabotage starts the biggest ship at half hull', () => {
    const n = W.afterMission(atRelay(), 'gate', 'sabotage', { won: true, losses: 0 });
    const s = createFleetGame({ ...W.fleetFight(n, 'gate').setup, seed: 3, players: WAR_PLAYERS });
    expect(s.ships.filter((x) => x.owner === 'p2').map((x) => [x.typeId, x.damage])).toEqual([['marauder', 3]]);
  });

  it('a plan sends only the ships chosen; a feint keeps the raiders away and costs the decoy', () => {
    const w = atRelay((n) => { n.raiders = [{ id: 1, at: 'gate', next: null, wait: 9, ships: ['cutter'], squadrons: [] }]; });
    const plan: W.Plan = { ships: at(0, 2), squadrons: at(1), approach: 'feint' };
    expect(W.planProblem(w, 'gate', plan)).toBeNull();
    expect(W.planProblem(w, 'gate', { ...plan, ships: at(0, 1, 2) })).toMatch(/decoy/);
    const f = W.fleetFight(w, 'gate', plan);
    expect(f.setup.fleets).toEqual({ p1: ['warden', 'lancer'], p2: ['marauder'] });
    const n = W.afterFleet(w, f, { won: false, drew: false, withdrew: false, mine: [{ lost: false, damage: 2 }, { lost: true, damage: 5 }], mySquadrons: [true], theirs: [false], theirSquadrons: [false, false] });
    expect(n.fleets[0]).toMatchObject({ id: 1, moved: true, at: 'relay', ships: [{ typeId: 'warden', damage: 2 }, { typeId: 'lancer', damage: 1 }], squadrons: ['kestrelSq', 'anvilSq'] });
  });

  it('a finished ship starts its own fleet at Haven, and the next one joins it', () => {
    let w = W.buy(atRelay(), { kind: 'build', typeId: 'lancer' });
    expect([w.supplies, w.yard]).toEqual([1, [{ typeId: 'lancer', ready: 3 }]]);
    w = W.endTurn(W.endTurn(w));
    expect(w.fleets.map((f) => [f.id, f.at, f.ships.length])).toEqual([[1, 'relay', 3], [2, 'haven', 1]]);
    w.yard = [{ typeId: 'warden', ready: w.turn + 1 }];
    w = W.endTurn(w);
    expect(w.fleets[1].ships.map((x) => x.typeId)).toEqual(['lancer', 'warden']);
    // Every spare place taken: it waits on the slip.
    w.fleets.forEach((f) => { f.at = 'relay'; });
    w.fleets.push({ id: 3, at: 'relay', ships: [{ typeId: 'lancer', damage: 0 }], squadrons: [], moved: false });
    w.yard = [{ typeId: 'warden', ready: w.turn + 1 }];
    expect(W.endTurn(w).yard).toHaveLength(1);
  });

  const second = (at: W.SystemId, f: (w: War) => void = () => {}) => atRelay((n) => { n.fleets.push({ id: 2, at, ships: [{ typeId: 'lancer', damage: 0 }], squadrons: [], moved: false }); f(n); });

  it('each fleet moves on its own, once a turn', () => {
    let w = W.move(second('haven'), 2, 'depot');
    expect(w.fleets[1].at).toBe('haven'); // the Depot is the enemy's
    w = W.move(w, 2, 'relay');
    expect([w.fleets.map((f) => [f.at, f.moved]), w.turn]).toEqual([[['relay', false], ['relay', true]], 1]);
    expect(W.move(w, 2, 'haven')).toBe(w);
    expect(W.inReach(w, 'gate').map((f) => f.id)).toEqual([1]); // and can't attack as well
    expect(W.endTurn(w).fleets.map((f) => f.moved)).toEqual([false, false]);
  });

  it('each leader gives one order a turn', () => {
    const w = W.afterMission(second('haven'), 'gate', 'spy', { won: true, losses: 0 });
    expect([W.canFlyMission(w, 'gate', 'strike'), W.canOrder(w, 'admiral'), W.groundProblem(w, 'gate', 'raid')]).toEqual([false, true, null]);
    expect(W.move(w, 2, 'relay').fleets[1].at).toBe('relay');
    const n = W.afterGround(w, W.groundFight(w, 'gate', 'raid'), ground(4));
    expect([n.systems.gate.dark, W.canOrder(n, 'general')]).toEqual([true, false]);
    expect(W.canFlyMission(W.endTurn(n), 'gate', 'strike')).toBe(true);
  });

  it('a world falls in three steps, a turn apart: space, skies, capital', () => {
    let w = atRelay();
    expect([W.skiesProblem(w, 'gate'), W.groundProblem(w, 'gate', 'capital')]).toEqual([expect.stringMatching(/orbit/), expect.stringMatching(/orbit/)]);
    w = W.afterFleet(w, W.fleetFight(w, 'gate'), report(w, 'gate'));
    expect([w.fleets[0].at, W.holdsOrbit(w, 'gate'), W.canFlyMission(w, 'gate', 'skies')]).toEqual(['gate', true, false]);
    w = W.endTurn(w);
    expect(W.canFlyMission(w, 'gate', 'skies')).toBe(true);
    w = W.afterMission(w, 'gate', 'skies', { won: true, losses: 0 });
    expect([w.systems.gate.skies, W.groundProblem(w, 'gate', 'capital')]).toEqual([2, expect.stringMatching(/next turn/)]);
    w = W.endTurn(w);
    const f = W.groundFight(w, 'gate', 'capital');
    expect([f.goal, f.strikes, f.team.length]).toEqual(['capital', 2, 4]);
    const lost = W.afterGround(w, f, ground(4, { won: false }));
    expect(lost.systems.gate).toMatchObject({ owner: 'enemy', skies: 2, garrison: w.systems.gate.garrison + 1 });
    const n = W.afterGround(w, f, ground(4));
    expect([n.systems.gate.owner, n.troops, n.systems.gate.skies]).toEqual(['you', w.troops - 1, 0]);
  });

  describe('a breakthrough', () => {
    const through = (w: War, x: Partial<FleetReport> = {}, id: W.SystemId = 'gate') => W.afterFleet(w, W.fleetFight(w, id, { ...W.fullPlan(w, id), chain: true }), report(w, id, x));

    it('takes space and skies in one turn, with both leaders\' orders', () => {
      const w = atRelay();
      expect(W.breakthroughProblem(w, 'gate')).toBeNull();
      const n = through(w);
      expect([n.chain, n.used.admiral, n.used.ace, W.holdsOrbit(n, 'gate')]).toEqual([{ at: 'gate', clean: true }, true, true, true]);
      // Nothing else can be done until the second battle is fought.
      expect([W.canPlay(n), W.endTurn(n) === n, W.inReach(n, 'gate')]).toEqual([false, true, []]);
      const won = W.afterMission(n, 'gate', 'skies', { won: true, losses: 0 });
      expect([won.chain, won.systems.gate.skies, W.canPlay(won), W.groundProblem(won, 'gate', 'capital')]).toEqual([null, 2, true, expect.stringMatching(/next turn/)]);
      expect(W.groundProblem(W.endTurn(won), 'gate', 'capital')).toBeNull();
    });

    it('a fleet that loses never lets the squadron launch, and both orders are spent', () => {
      const n = through(atRelay(), { won: false, theirs: [false] });
      expect([n.chain ?? null, n.used.ace, W.holdsOrbit(n, 'gate'), W.canPlay(n)]).toEqual([null, true, false, true]);
    });

    it('losing only the skies keeps the orbit, and so does calling it off', () => {
      const n = through(atRelay());
      for (const x of [W.afterMission(n, 'gate', 'skies', { won: false, losses: 0 }), W.callOff(n)]) expect([x.chain, W.holdsOrbit(x, 'gate'), x.systems.gate.skies, x.used.ace, W.canPlay(x)]).toEqual([null, true, 0, true, true]);
    });

    it('a clean fleet battle leaves the defense a fighter short; a ship lost does not', () => {
      const w = atRelay(), lost = report(w, 'gate').mine.map((x, i) => ({ ...x, lost: i === 1 }));
      const wasps = (n: War) => W.warMission(n, 'gate', 'skies').enemy.length - 1; // the rest: the air defense itself
      expect([wasps(through(w)), wasps(through(w, { mine: lost }))]).toEqual([2, 3]);
    });

    it('needs both leaders, and the squadron near enough; it waits if the command ship is driven off', () => {
      for (const who of ['admiral', 'ace'] as const) expect(W.breakthroughProblem(atRelay((n) => { n.used[who] = true; }), 'gate')).toMatch(/order/);
      expect(W.breakthroughProblem(atRelay((n) => { n.systems.gate.ships = []; }), 'gate')).not.toBeNull();
      const far = second('haven', (n) => { n.main = 2; });
      expect(W.breakthroughProblem(far, 'gate')).toMatch(/too far/);
      const w = second('haven'), n = through(w, { mine: report(w, 'gate').mine.map((x) => ({ ...x, lost: true })) });
      expect([n.main, n.chain ?? null, W.canPlay(n)]).toEqual([2, null, true]);
    });

    it('is still waiting after the war is saved and loaded', () => {
      expect(W.restoreWar(JSON.parse(JSON.stringify(through(atRelay()))))!.chain).toEqual({ at: 'gate', clean: true });
    });
  });

  it('leaving orbit loses the skies; a fleet there keeps more soldiers out', () => {
    const w = over('gate', (n) => { n.systems.gate.skies = 2; n.turn = W.GROWTH - 1; }), g = w.systems.gate.garrison;
    expect(W.move(w, 1, 'relay').systems.gate.skies).toBe(0);
    expect(W.endTurn(w).systems.gate.garrison).toBe(g);
    expect(W.endTurn(W.move(w, 1, 'relay')).systems.gate.garrison).toBe(g + 1);
  });

  it('a third time down is death; the hospital takes a turn for each and is shared with pilots', () => {
    let w = over('gate', (n) => { n.systems.gate.skies = 1; });
    const f = W.groundFight(w, 'gate', 'capital'), r = ground(4, { won: false });
    r.soldiers[0] = { home: true, kills: 1, downs: 2 }; r.soldiers[1] = { home: false, kills: 0, downs: 3 };
    w = W.afterGround(w, f, r);
    const [a, b] = f.ids.map((id) => w.soldiers.find((x) => x.id === id)!);
    expect([a.downs, a.xp, b.dead]).toEqual([2, 3, true]);
    expect(W.groundFight(w, 'gate', 'capital', [a.id]).team[0].downs).toBe(2);
    const full = structuredClone(w); full.pilots.slice(0, 3).forEach((p) => { p.injuredUntil = full.turn + 2; });
    expect([W.canTreat(full, a.id), W.canTreat(w, a.id)]).toEqual([false, true]);
    w = W.treat(w, a.id);
    expect([W.freeBeds(w), W.squadStands(w, [a.id])]).toEqual([2, false]);
    // Called back the same turn they are as hurt as before; a turn later they stay until they are well.
    expect(W.discharge(w, a.id).soldiers.find((x) => x.id === a.id)).toMatchObject({ bed: null, downs: 2 });
    expect([W.canDischarge(w, a.id), W.canDischarge(W.endTurn(w), a.id)]).toEqual([true, false]);
    w = W.endTurn(W.endTurn(w));
    expect(w.soldiers.find((x) => x.id === a.id)).toMatchObject({ bed: null, downs: 0 });
  });

  it('recruits always make up a full squad', () => {
    const w = over('gate', (n) => { n.systems.gate.skies = 1; }), r = ground(4, { won: false });
    r.soldiers.forEach((x) => { x.home = false; });
    const n = W.afterGround(w, W.groundFight(w, 'gate', 'capital'), r);
    expect(n.soldiers.filter((x) => !x.dead)).toHaveLength(4);
    expect(new Set(n.soldiers.map((x) => x.id)).size).toBe(n.soldiers.length);
  });

  it('fleets from different systems attack together, and losses go to the right one', () => {
    const w = second('depot', (n) => { n.systems.depot.owner = 'you'; }), f = W.fleetFight(w, 'gate');
    expect(f.setup.fleets.p1).toEqual(['warden', 'lancer', 'lancer', 'lancer']);
    const r = report(w, 'gate', { won: false });
    r.mine[0].damage = 2; r.mine[3].lost = true;
    const n = W.afterFleet(w, f, r);
    expect(n.fleets.map((x) => [x.id, x.ships.map((y) => y.damage)])).toEqual([[1, [2, 0, 0]]]);
    n.fleets[0].ships.push(...[0, 0, 0].map(() => ({ typeId: 'lancer', damage: 0 }))); n.fleets[0].moved = false; n.used.admiral = false;
    expect(W.fullPlan(n, 'gate').ships).toHaveLength(W.MAX_SHIPS);
  });

  it('soldiers travel with the main fleet; another can still hold an orbit', () => {
    const w = second('relay', (n) => { n.fleets[0].at = 'haven'; }), n = W.afterFleet(w, W.fleetFight(w, 'gate'), report(w, 'gate'));
    expect([n.systems.gate.owner, n.systems.gate.ships, n.fleets.map((f) => f.at)]).toEqual(['enemy', [], ['haven', 'gate']]);
    n.systems.gate.skies = 1;
    expect(W.groundProblem(n, 'gate', 'capital')).toMatch(/too far/);
  });

  it('losing the main fleet sends the command ship to the other one', () => {
    const w = second('haven'), r = report(w, 'gate', { won: false });
    r.mine.forEach((x) => { x.lost = true; });
    const n = W.afterFleet(w, W.fleetFight(w, 'gate'), r);
    expect([n.main, n.fleets.map((f) => [f.id, f.ships.length, f.squadrons.length])]).toEqual([2, [[2, 1, 3]]]);
  });

  it('fleets split and merge where they meet, without gaining a second move', () => {
    let w = W.transfer(W.newWar(7, 'difficult'), 'ships', { fleet: 1, i: 0 }, 'new');
    expect(w.fleets.map((f) => f.ships.map((x) => x.typeId))).toEqual([['lancer', 'lancer'], ['warden']]);
    const swap = W.transfer(w, 'ships', { fleet: 1, i: 0 }, 2);
    expect(swap.fleets.map((f) => f.ships.map((x) => `${x.typeId} ${x.no}`))).toEqual([['lancer 2'], ['warden 1', 'lancer 1']]); // numbers stay with the ship
    w = W.transfer(w, 'squadrons', { fleet: 1, i: 2 }, 2);
    expect(w.fleets.map((f) => f.squadrons.length)).toEqual([2, 1]);
    expect(W.transferProblem(w, 'ships', { fleet: 2, i: 0 }, 'new')).toMatch(/already/);
    w = W.makeMain(w, 2);
    expect(w.main).toBe(2);
    w.fleets[1].moved = true;
    w = W.merge(w, 2, 1);
    expect([w.main, w.fleets.length, w.fleets[0].ships.length, w.fleets[0].squadrons.length, w.fleets[0].moved]).toEqual([1, 1, 3, 3, true]);
    expect(W.canMerge(second('haven'), 2, 1)).toBe(false);
  });

  it('a fleet left behind defends its system, and the home guard helps a small one at Haven', () => {
    const come = (to: W.SystemId, from: W.SystemId) => W.endTurn(second(to, (n) => { n.fleets[0].at = 'depot'; n.systems.depot.owner = 'you'; n.raiders = [{ id: 1, at: from, next: to, wait: 0, ships: ['cutter'], squadrons: [] }]; }));
    const relay = come('relay', 'gate');
    expect([relay.attack, W.fleetFight(relay, 'relay').setup.fleets.p1]).toEqual(['relay', ['lancer']]);
    const f = W.fleetFight(come('haven', 'relay'), 'haven');
    expect([f.kind, f.setup.fleets.p1, f.mine.ships]).toEqual(['defend', ['lancer', 'warden', 'lancer'], [{ fleet: 2, i: 0 }, null, null]]);
  });

  it('a second raiding group forms mid-war, and two attacks are answered one after the other', () => {
    let w = atRelay((n) => { n.turn = W.LEVELS.difficult.secondRaid; n.due = [W.LEVELS.difficult.secondRaid]; n.raiders = [{ id: 1, at: 'gate', next: null, wait: 9, ships: ['cutter'], squadrons: [] }]; });
    expect(W.endTurn(w).raiders.map((x) => x.at)).toEqual(['gate', 'blackreef']);
    w = atRelay((n) => { n.raiders = [{ id: 1, at: 'gate', next: 'relay', wait: 0, ships: ['cutter'], squadrons: [] }, { id: 2, at: 'depot', next: 'haven', wait: 0, ships: ['cutter'], squadrons: [] }]; });
    w = W.endTurn(w);
    expect([w.attack, w.turn]).toEqual(['relay', 1]);
    w = W.afterFleet(w, W.fleetFight(w, 'relay'), report(w, 'relay'));
    expect([w.attack, w.turn]).toEqual(['haven', 1]);
    w = W.afterFleet(w, W.fleetFight(w, 'haven'), report(w, 'haven'));
    expect([w.attack, w.turn, w.raiders]).toEqual([null, 2, []]);
  });

  it('a war from before the three leaders is not carried over', () => {
    const w = W.newWar(7);
    expect([W.restoreWar(JSON.parse(JSON.stringify(w))), W.restoreWar({ ...w, v: 4 }), W.restoreWar(null)]).toEqual([w, null, null]);
  });

  it('captured pilots can be broken out, or are lost when time runs out; the medic flies every mission', () => {
    const w = atRelay(), [a, b] = w.pilots;
    const fate = (p: typeof a, outcome: 'captured' | 'rescued') => ({ pilotId: p.id, name: p.name, outcome, rounds: 5, of: 5, kills: 0, xp: 0 });
    let n = W.afterMission(w, 'gate', 'strike', { won: false, losses: 2, report: [fate(a, 'rescued'), fate(b, 'captured')] });
    expect(n.prison).toEqual({ at: 'gate', until: w.turn + 5 });
    n = W.endTurn(n);
    expect(W.canFlyMission(n, 'gate', 'rescue')).toBe(true);
    const m = W.warMission(n, 'gate', 'rescue');
    expect(m.player.map((x) => x.shipType)).toContain('medic');
    expect(m.player.filter((x) => x.rosterId)).toHaveLength(4);
    const free = W.afterMission(n, 'gate', 'rescue', { won: true, losses: 0 });
    expect([free.prison, free.pilots.find((p) => p.id === b.id)!.status]).toEqual([null, 'active']);
    for (let i = 0; i < 5; i++) n = W.endTurn(n);
    expect([n.prison, n.pilots.find((p) => p.id === b.id)!.status]).toEqual([null, 'lost']);
  });

  it('supplies buy fighters and gear, which fly on the ship they are fitted to and are lost with it', () => {
    let w = W.buy(atRelay((n) => { n.supplies = 9; }), { kind: 'gear', id: 'hull-plating' });
    expect([w.supplies, w.squadron.stock['hull-plating']]).toEqual([7, 2]);
    w = W.buy(w, { kind: 'fighter', hull: 'anvil' });
    expect([w.supplies, w.squadron.hangar.filter((h) => h.hull === 'anvil').length]).toEqual([4, 3]);
    const ship = w.squadron.hangar[1];
    w = { ...w, squadron: fitGear(w.squadron, ship.id, 'hull-plating', w.turn) };
    const crew = { pilots: w.pilots.slice(1, 5).map((p) => p.id), ships: [ship.id, ...w.squadron.hangar.filter((h) => h !== ship).slice(0, 3).map((h) => h.id)] };
    expect(W.crewStands(w, 'strike', crew)).toBe(true);
    const flown = W.warMission(w, 'gate', 'strike', crew).player.find((x) => x.rosterId === crew.pilots[0])!;
    expect(flown).toMatchObject({ shipType: 'kestrel', hangarId: ship.id, upgrades: ['hull-plating'] });
    const n = W.afterMission(w, 'gate', 'strike', { won: true, losses: 0, report: [{ pilotId: crew.pilots[0], name: 'x', shipId: ship.id, outcome: 'rescued', rounds: 5, of: 5, kills: 0, xp: 9 }] });
    expect(n.squadron.hangar.some((h) => h.id === ship.id)).toBe(false);
    expect(n.squadron.stock['hull-plating']).toBe(1);
    // Experience waits to be spent, and an injured pilot can't be sent again.
    expect(n.pilots.find((p) => p.id === crew.pilots[0])).toMatchObject({ xp: 9, initiative: w.pilots[1].initiative });
    expect(W.crewStands(n, 'strike', crew)).toBe(false);
  });

  it('refits at Haven: pays once, keeps what is taken off, and carries it into battle', () => {
    const ref = { fleet: 1, i: 1 } as const;
    let w = W.refit({ ...W.newWar(7, 'difficult'), supplies: 9 }, ref, 'systems', 'armor-belt');
    expect([w.supplies, W.fullHull(w.fleets[0].ships[1])]).toEqual([7, 6]);
    expect(W.refit(w, ref, 'gunnery', 'flak-crews')).toBe(w); // a Lancer has no such slot
    expect(W.refit({ ...w, fleets: [{ ...w.fleets[0], at: 'relay' }] }, ref, 'systems', null).fleets[0].ships[1].upgrades).toEqual(['armor-belt']);
    // Damage can't outlast the hull it was on, and the belt waits in the stores.
    w.fleets[0].ships[1].damage = 5;
    const off = W.refit(w, ref, 'systems', null);
    expect([off.fleets[0].ships[1].damage, off.stores, off.supplies]).toEqual([4, { 'armor-belt': 1 }, 7]);
    expect(W.refit(off, ref, 'systems', 'armor-belt')).toMatchObject({ supplies: 7, stores: {} });
    w.fleets[0].at = 'relay';
    const f = W.fleetFight(w, 'gate', { ...W.fullPlan(w, 'gate'), ships: at(1, 2) });
    expect(f.setup.upgrades!.p1).toEqual([['armor-belt'], []]);
    const s = createFleetGame({ ...f.setup, seed: 1, players: WAR_PLAYERS });
    expect(W.fleetReport(s, true).mine[0].damage).toBe(5);
  });

  it('one commander leads, aboard a ship that goes, and outlives the flagship', () => {
    let w = W.assign({ ...W.newWar(7, 'difficult'), supplies: 20 }, { fleet: 1, i: 0 }, 'reth');
    expect(w.supplies).toBe(15);
    w = W.assign(w, { fleet: 1, i: 2 }, 'reth');
    expect([w.supplies, w.fleets[0].ships.map((x) => x.commander ?? null)]).toEqual([15, [null, null, 'reth']]);
    expect(W.assign(w, { fleet: 1, i: 0 }, 'krell')).toBe(w);
    w.fleets[0].at = 'relay';
    expect(W.fleetFight(w, 'gate', { ...W.fullPlan(w, 'gate'), ships: at(1, 2) }).setup.commanders!.p1).toEqual({ id: 'reth', ship: 1 });
    expect(W.fleetFight(w, 'gate', { ...W.fullPlan(w, 'gate'), ships: at(0, 1) }).setup.commanders!.p1).toBeNull();
    const f = W.fleetFight(w, 'gate');
    const n = W.afterFleet(w, f, { won: false, drew: false, withdrew: false, mine: [0, 1, 2].map((i) => ({ lost: i === 2, damage: 0 })), mySquadrons: [false, false, false], theirs: f.enemy.ships.map(() => false), theirSquadrons: f.enemy.squadrons.map(() => false) });
    expect([W.leader(n), n.commanders, n.log.some((l) => /flagship was lost/.test(l.text))]).toEqual([null, ['reth'], true]);
  });

  it('the level sets supplies and how fast the enemy builds up', () => {
    const w = (['easy', 'normal', 'difficult'] as const).map((l) => W.newWar(7, l));
    expect(w.map((x) => [x.supplies, W.income(x), x.due[0]])).toEqual([[14, 5, 11], [8, 4, 8], [8, 3, 7]]);
    const fitted = (x: War) => W.defenseOf({ ...x, turn: 6 }, 'gate').ships.some((s) => s.upgrades);
    expect(w.map(fitted)).toEqual([false, true, true]);
    expect(W.restoreWar(w[0])!.level).toBe('easy');
  });

  it('income comes from the systems you hold', () => {
    const w = atRelay();
    expect(W.income(w)).toBe(3);
    w.systems.depot.owner = 'you'; w.systems.gate.owner = 'you';
    expect(W.income(w)).toBe(6);
  });

  it('missions pay when won: supplies, fighter gear or a ship upgrade', () => {
    const w = atRelay(), win = { won: true, losses: 0 };
    expect(W.afterMission(w, 'gate', 'spy', win).supplies).toBe(w.supplies + 2);
    expect(W.afterMission(w, 'gate', 'spy', { won: false, losses: 0 }).supplies).toBe(w.supplies);
    expect(W.afterMission(w, 'gate', 'strike', win).squadron.stock['shield-booster']).toBe((w.squadron.stock['shield-booster'] ?? 0) + 1);
    expect(W.afterMission(w, 'gate', 'sabotage', win).stores).toEqual({ 'ion-batteries': 1 });
  });

  it('a convoy raid pays best, and the next one takes a while to come', () => {
    const w = atRelay(), m = W.warMission(w, 'gate', 'convoy');
    expect(m.enemy.filter((e) => e.tags?.includes('target')).map((e) => e.name)).toEqual(['Freighter 1', 'Freighter 2']);
    let n = W.afterMission(w, 'gate', 'convoy', { won: true, losses: 0 });
    expect(n.supplies).toBe(w.supplies + 8);
    expect(W.canFlyMission(n, 'gate', 'convoy')).toBe(false);
    n = W.endTurn(W.endTurn(W.endTurn(n)));
    expect(W.canFlyMission(n, 'gate', 'convoy')).toBe(true);
  });

  it('wrecks are salvaged, even from a battle you lost', () => {
    const w = atRelay();
    expect(W.afterFleet(w, W.fleetFight(w, 'gate'), report(w, 'gate', { won: false })).supplies).toBe(w.supplies + W.SALVAGE.marauder);
    expect(W.afterFleet(w, W.fleetFight(w, 'gate'), report(w, 'gate', { won: false, theirs: [false] })).supplies).toBe(w.supplies);
  });

  it('the enemy refits as the war goes on, with upgrades its ships can carry', () => {
    const fight = (turn: number) => W.fleetFight(atRelay((n) => { n.turn = turn; n.fleets[0].at = 'gate'; }), 'blackreef').setup;
    expect([1, 5, 9].map((t) => fight(t).upgrades!.p2.map((u) => u.length))).toEqual([[0, 0, 0, 0], [1, 1, 1, 0], [2, 2, 2, 0]]);
    expect([fight(1).commanders!.p2, fight(5).commanders!.p2]).toEqual([null, { id: 'krell', ship: 0 }]);
    const s = fight(9);
    s.fleets.p2.forEach((t, i) => expect(refitProblem(t, s.upgrades!.p2[i])).toBeNull());
    expect(() => createFleetGame({ ...s, seed: 1, players: WAR_PLAYERS })).not.toThrow();
  });

  it('pilots lead squadrons where the command ship goes, and are captured or picked up when shot down', () => {
    const w = atRelay(), plan = W.fullPlan(w, 'gate'), f = W.fleetFight(w, 'gate', plan);
    expect(f.mine.leaders).toEqual(W.leadersOf(w, plan).map((p) => p!.id));
    expect(new Set(f.mine.leaders).size).toBe(plan.squadrons.length);
    expect(f.setup.leaders!.p1[0]).toEqual({ name: w.pilots[0].name, initiative: w.pilots[0].initiative });
    const other = w.pilots.find((p) => !f.mine.leaders.includes(p.id))!.id;
    const chosen = W.fleetFight(w, 'gate', { ...plan, leaders: [null, other, null] });
    expect(chosen.mine.leaders).toEqual([null, other, null]);
    const down = (won: boolean) => W.afterFleet(w, chosen, { ...report(w, 'gate', { won, mySquadrons: [false, true, false] }), kills: [0, 1, 0] }).pilots.find((p) => p.id === other)!;
    expect(down(true)).toMatchObject({ status: 'active', injuredUntil: w.turn + 2, kills: 1, xp: 4 });
    expect(down(false)).toMatchObject({ status: 'captured' });
    expect(W.canLeadSquadrons({ ...w, readyOn: 9 }, [1])).toEqual([]);
    expect(W.canLeadSquadrons(w, [2])).toEqual([]);
  });

  it('auto-resolves real battles and missions', () => {
    const w = atRelay();
    const r = autoFleet(W.fleetFight(w, 'gate'), 5);
    expect(r.mine).toHaveLength(3);
    expect(autoMission(W.warMission(w, 'gate', 'strike'), 5)).toHaveProperty('won');
    expect(autoSoldiers(W.groundFight(w, 'gate', 'raid')).soldiers).toHaveLength(4);
    for (const k of ['skies', 'spy', 'sabotage', 'rescue', 'convoy', 'defend'] as const) expect(autoMission(W.warMission(w, 'gate', k), 5)).toHaveProperty('won');
  }, 30000);
});

describe('soldiers train and carry kit', () => {
  const start = () => { const w = W.newWar(3); w.supplies = 10; w.soldiers[0].xp = 7; return w; };
  it('fits a fighter in one go: spares first, then bought, and what comes off is kept', () => {
    let w = { ...W.newWar(7, 'difficult'), supplies: 10, turn: 10 }; // 16 points of gear
    const id = w.squadron.hangar.find((h) => h.hull === 'anvil')!.id, ups = () => w.squadron.hangar.find((h) => h.id === id)!.upgrades;
    w = W.outfit(w, id, 'modification', 0, 'hull-plating'); // there is a spare
    expect([ups(), w.supplies, w.squadron.stock['hull-plating']]).toEqual([['hull-plating'], 10, 0]);
    w = W.outfit(w, id, 'modification', 0, 'stealth-coating'); // bought, and swapped in
    expect([ups(), w.supplies, w.squadron.stock['hull-plating']]).toEqual([['stealth-coating'], 8, 1]);
    w = W.outfit(w, id, 'device', 0, 'proton-bomb');
    expect(W.gearPlan(w, id, 'device', 1, 'proton-bomb').why).toBe('Already fitted');
    w = W.outfit(w, id, 'device', 1, 'proximity-mine');
    expect(ups()).toEqual(['stealth-coating', 'proton-bomb', 'proximity-mine']);
    expect(W.gearPlan(w, id, 'droid', 0, 'repair-droid').why).toMatch(/limit/);
    expect(W.outfit(w, id, 'droid', 0, 'repair-droid')).toBe(w);
    w = W.outfit(w, id, 'device', 0, null);
    expect([ups(), w.squadron.stock['proton-bomb']]).toEqual([['stealth-coating', 'proximity-mine'], 1]);
  });

  it('never fits what cannot be paid for, and only spares while the stores are closed', () => {
    const w = { ...W.newWar(7, 'difficult'), supplies: 0 }, id = w.squadron.hangar[0].id;
    expect(W.outfit(w, id, 'cannon', 0, 'autocannon')).toBe(w);
    const hit = { ...w, supplies: 9, attack: 'relay' as const, attacker: 1 };
    expect(W.gearPlan(hit, id, 'cannon', 0, 'autocannon').why).toBe('None spare');
    expect(W.outfit(hit, id, 'modification', 0, 'shield-booster').squadron.hangar[0].upgrades).toEqual(['shield-booster']);
    expect(W.outfit(w, id, 'missile', 0, 'concussion-missiles')).toBe(w); // a Kestrel has no missile slot
  });

  it('experience buys one of their role\'s two abilities, for good', () => {
    const w = start(), x = w.soldiers[0], [one, two] = TRAINING[x.cls]!;
    expect(W.trainSoldier(w, x.id, 'jammer')).toEqual(w);
    expect(W.trainSoldier(w, w.soldiers[1].id, TRAINING[w.soldiers[1].cls]![0])).toEqual(w);
    const n = W.trainSoldier(w, x.id, one);
    expect(n.soldiers[0]).toMatchObject({ xp: 1, trained: one });
    n.soldiers[0].xp = 20;
    expect(W.trainSoldier(n, x.id, two).soldiers[0].trained).toBe(one);
  });
  it('kit costs supplies once: what comes off goes to the stores, for anyone', () => {
    let w = start(); const [a, b] = w.soldiers.map((x) => x.id);
    w = W.equip(w, a, 'pack', 'plates'); expect(w.supplies).toBe(10 - GROUND_GEAR.plates.cost);
    expect(W.equip(w, a, 'gun', 'plates')).toBe(w);
    w = W.equip(w, a, 'pack', null); expect(w.stores.plates).toBe(1);
    const had = w.supplies; w = W.equip(w, b, 'pack', 'plates');
    expect(w.supplies).toBe(had); expect(w.stores.plates).toBeUndefined(); expect(w.soldiers[1].gear).toEqual({ pack: 'plates' });
    w.supplies = 0; expect(W.equip(w, a, 'gun', 'scope')).toBe(w);
  });
  it('both go into battle with them, and a beacon brings another strike', () => {
    let w = start(); const c = w.soldiers.find((x) => x.cls === 'comms')!; c.xp = 6;
    const ids = [w.soldiers[0].id, c.id];
    w = W.equip(W.trainSoldier(w, c.id, 'beacon'), w.soldiers[0].id, 'gun', 'rounds'); w.systems.depot.skies = 1;
    const f = W.groundFight(w, 'depot', 'capital', ids);
    expect(f.strikes).toBe(2); expect(f.team[0].gear).toEqual(['rounds']); expect(f.team[1].perks).toContain('beacon');
  });
});
