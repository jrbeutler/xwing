import { describe, expect, it } from 'vitest';
import { results, type Fought } from '../src/war/debrief';
import { autoFleet } from '../src/war/auto';
import * as W from '../src/war/rules';
import { suggestSquad } from '../src/war/soldiers';

const start = () => structuredClone(W.newWar(7, 'normal'));
/** A mission flown by the usual crew, each with the same fate unless told otherwise. */
function fly(w: W.War, mission: Exclude<W.MissionKind, 'defend'>, at: W.SystemId, won: boolean, fates: ('home' | 'rescued' | 'lost' | 'captured')[] = [], xp = 3) {
  const ids = W.suggestCrew(w, mission).pilots;
  const report = ids.map((pilotId, i) => ({ pilotId, name: w.pilots.find((p) => p.id === pilotId)!.name, outcome: fates[i] ?? 'home', rounds: 5, of: 5, kills: i === 0 ? 2 : 0, xp } as const));
  const r: W.MissionResult = { won, losses: fates.filter((f) => f === 'lost' || f === 'captured').length, report }, a = W.afterMission(w, at, mission, r);
  return { ids, a, res: results(w, a, { kind: 'mission', mission, at, ids, r }) };
}

describe('what a battle brought', () => {
  it('shows each pilot\'s fate, experience and kills', () => {
    const { res, a, ids } = fly(start(), 'sabotage', 'depot', true, ['home', 'rescued', 'captured']);
    expect(res.won).toBe(true);
    expect(res.fighters.map((p) => p.fate).slice(0, 3)).toEqual(['home', 'hurt', 'captured']);
    expect(res.fighters[0]).toMatchObject({ xp: 3, kills: 2, from: 0, to: 3 });
    expect(res.fighters[1].note).toBe(`Back turn ${a.pilots.find((p) => p.id === ids[1])!.injuredUntil}`);
    expect(res.gains[0]).toMatchObject({ kind: 'alarm', go: { place: 'map', at: a.prison!.at } });
    expect(res.gains.some((g) => g.kind === 'part' && g.go?.place === 'shipyard')).toBe(true);
  });
  it('says so when the officer is shot down, who flies on without the med bay', () => {
    const w = start(), ids = W.suggestCrew(w, 'sabotage').pilots, i = ids.findIndex((id) => w.pilots.find((p) => p.id === id)!.officer);
    expect(i).toBeGreaterThanOrEqual(0);
    const { res } = fly(w, 'sabotage', 'depot', true, ids.map((_, k) => (k === i ? 'rescued' : 'home')));
    expect(res.fighters[i]).toMatchObject({ fate: 'down', note: 'Shot down' });
    expect(res.tally.some((t) => t.text === 'Nobody hurt')).toBe(false);
  });
  it('calls the officer by name in the report, not by the callsign they flew under', () => {
    const w = start(), o = w.pilots.find((p) => p.officer)!;
    const a = W.afterMission(w, 'depot', 'sabotage', { won: false, losses: 1, report: [{ pilotId: o.id, name: 'Cadet', outcome: 'captured', rounds: 3, of: 3, kills: 0, xp: 0 }] });
    expect(a.log.some((l) => l.text.startsWith(`${o.name} captured`))).toBe(true);
    expect(a.log.some((l) => l.text.includes('Cadet'))).toBe(false);
  });
  it('and when they lead a squadron that is lost', () => {
    const w = start(), f = W.fleetFight(w, 'depot'), i = f.mine.leaders.findIndex((id) => w.pilots.find((p) => p.id === id)?.officer);
    expect(i).toBeGreaterThanOrEqual(0);
    const r = { won: true, drew: false, withdrew: false, mine: f.mine.ships.map(() => ({ lost: false, damage: 0 })), mySquadrons: f.mine.squadrons.map((_, k) => k === i), theirs: f.enemy.ships.map(() => true), theirSquadrons: f.enemy.squadrons.map(() => true) };
    const x = results(w, W.afterFleet(w, f, r), { kind: 'fleet', f, r });
    expect(x.fighters.find((p) => p.key === `p:${f.mine.leaders[i]}`)).toMatchObject({ fate: 'down', note: 'Shot down' });
  });
  it('leads whoever can train to their own page', () => {
    const { res, ids } = fly(start(), 'strike', 'depot', true, [], 20);
    const learn = res.gains.filter((g) => g.kind === 'learn');
    expect(learn.map((g) => g.go!.key)).toEqual(ids.map((id) => `p:${id}`));
    expect(res.gains.some((g) => g.kind === 'part' && g.go?.place === 'hangar')).toBe(true);
  });
  it('a failed flight is a defeat, with no prize', () => {
    const { res } = fly(start(), 'sabotage', 'depot', false);
    expect(res).toMatchObject({ won: false, headline: 'The sabotage failed' });
    expect(res.gains.some((g) => g.kind === 'part')).toBe(false);
  });
  it('a capital taken is a world won; hurt soldiers can be treated', () => {
    const w = start(); w.systems.depot.orbitOn = 1; w.systems.depot.skies = 1;
    const ids = suggestSquad(w.soldiers), f = W.groundFight(w, 'depot', 'capital', ids);
    const r = { won: true, rounds: 6, soldiers: ids.map((_, i) => ({ home: i !== 1, kills: i, downs: i === 0 ? 2 : 0 })) }, a = W.afterGround(w, f, r), x = results(w, a, { kind: 'ground', f, r });
    expect(x).toMatchObject({ won: true, headline: 'Kessa Depot is yours' });
    expect(x.fighters.map((p) => p.fate)).toEqual(['down', 'lost', ...ids.slice(2).map(() => 'home')]);
    expect(x.gains.map((g) => g.kind)).toEqual(expect.arrayContaining(['world', 'hurt']));
  });
  it('agrees with the war after every fleet battle', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const w = start(), f = W.fleetFight(w, 'depot'), r = autoFleet(f, seed), a = W.afterFleet(w, f, r), x = results(w, a, { kind: 'fleet', f, r } satisfies Fought);
      expect(x.won).toBe(W.holdsOrbit(a, 'depot'));
      expect(x.ships.length).toBe(f.mine.ships.length);
      const left = x.ships.filter((s) => !s.lost);
      if (left.length) expect(a.fleets.flatMap((y) => y.ships).map((s) => W.fullHull(s) - s.damage)).toEqual(left.map((s) => s.hull));
      expect(x.report).toEqual(a.log.slice(w.log.length));
    }
  });
  it('a raid that breaks through is a defeat', () => {
    const w = start(); w.attack = 'haven'; w.attacker = w.raiders[0].id;
    const f = W.fleetFight(w, 'haven'), lost = { won: false, drew: false, withdrew: false, mine: f.mine.ships.map(() => ({ lost: true, damage: 0 })), mySquadrons: f.mine.squadrons.map(() => true), theirs: f.enemy.ships.map(() => false), theirSquadrons: f.enemy.squadrons.map(() => false) };
    const a = W.afterFleet(w, f, lost), x = results(w, a, { kind: 'fleet', f, r: lost });
    expect(x).toMatchObject({ won: false, headline: 'Haven has fallen' });
    expect(x.ships.every((s) => s.lost)).toBe(true);
    expect(x.gains.every((g) => !g.go)).toBe(true);
  });
});
