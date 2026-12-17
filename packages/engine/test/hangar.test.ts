// The squadron's ships and gear: the hangar's airframes, the armory, grants from the story, fitting within the
// requisition limit, choosing ships, losing them, and the off-class rule for roster pilots.
import { describe, expect, it } from 'vitest';
import {
  OPERATIONS, findCampaignMission, missionAsFlown, missionBoard, newCampaign, prepareCrew, recordMission, withHangar, type CampaignProgress,
} from '../src/campaign';
import {
  applyGrant, countGear, defaultShips, fitGear, fitProblem, gearList, loadoutCost, newShip, removeGear, requisitionLimit, startingHangar, units,
  withReplacementShips, type HangarShip, type Squadron,
} from '../src/hangar';
import { missionGame } from '../src/training';

const mission = (id: string) => findCampaignMission(id)!;
/** Win the first mission on each board `n` times. */
function advance(n: number, c: CampaignProgress = newCampaign('X')): CampaignProgress {
  for (let i = 0; i < n; i++) c = recordMission(c, missionBoard(c)[0].id, 'win');
  return c;
}

describe('the hangar', () => {
  it('starts with four Kestrels, two fitted with the hull plating issued for operation 1', () => {
    const c = withHangar(newCampaign('X'));
    expect(c.hangar.map((h) => h.hull)).toEqual(['kestrel', 'kestrel', 'kestrel', 'kestrel']);
    expect(c.armory).toEqual(['hull-plating']);
    expect(c.hangar.filter((h) => h.upgrades.includes('hull-plating'))).toHaveLength(2);
  });

  it('each operation\'s gear arrives as it begins, a unit per ship, fitted across the hulls that carry it', () => {
    const op2 = withHangar(recordMission(newCampaign('X'), 'op1-listening-post', 'win')); // no reward
    expect(op2.hangar.filter((h) => h.hull === 'javelin')).toHaveLength(2);
    expect(op2.armory).toContain('shield-booster');
    // Two Shield Boosters: one on a Javelin, one on a Kestrel without Hull Plating, so nothing comes off.
    expect(op2.hangar.filter((h) => h.upgrades.includes('shield-booster')).map((h) => h.hull).sort()).toEqual(['javelin', 'kestrel']);
    expect(op2.hangar.filter((h) => h.upgrades.includes('hull-plating'))).toHaveLength(2);
    expect(op2.stock).toEqual({ 'hull-plating': 0, 'shield-booster': 0 });
    const op3 = withHangar(advance(2));
    expect(op3.hangar.filter((h) => h.hull === 'javelin' && h.upgrades.includes('concussion-missiles'))).toHaveLength(2);
    const op4 = withHangar(advance(3));
    expect(op4.hangar.filter((h) => h.hull === 'kestrel' && h.upgrades.includes('proton-torpedoes')).length).toBeGreaterThanOrEqual(2);
    // Every item the plan lists for Act I is in the armory by the Showdown.
    const act1 = withHangar(advance(9));
    for (const u of ['hull-plating', 'shield-booster', 'concussion-missiles', 'proton-torpedoes', 'targeting-computer', 'nav-droid',
      'rocket-pods', 'collision-scanner', 'autocannon', 'patch-droid', 'ion-cannon', 'repair-droid', 'stealth-coating']) expect(act1.armory).toContain(u);
    for (const h of act1.hangar) expect(loadoutCost(h)).toBeLessThanOrEqual(requisitionLimit(h, 9));
  });

  it('a won mission\'s reward waits in the armory as spares; a lost one earns nothing', () => {
    const c = newCampaign('X');
    const won = withHangar(recordMission(c, 'op1-supply-run', 'win'));
    const lost = withHangar(recordMission(c, 'op1-supply-run', 'loss'));
    expect(won.stock['hull-plating'] - lost.stock['hull-plating']).toBe(1);
    expect(gearList(findCampaignMission('op1-supply-run')!.outcome.win.grant!.upgrades!)).toBe('Hull Plating');
  });

  it('every unit of gear is on one ship or spare: none appears or disappears except by grants and losses', () => {
    let c = newCampaign('X');
    const granted: string[] = [];
    for (let i = 0; i < 9; i++) {
      const m = missionBoard(c)[0];
      granted.push(...(OPERATIONS[i].grant?.upgrades ?? []), ...(m.outcome.win.grant?.upgrades ?? []));
      c = recordMission(c, m.id, 'win');
    }
    granted.push(...(OPERATIONS[9].grant?.upgrades ?? []));
    const h = withHangar(c);
    const held = countGear([...h.hangar.flatMap((s) => s.upgrades), ...Object.entries(h.stock).flatMap(([u, n]) => units(u, n))]);
    expect(held).toEqual(countGear(granted));
    for (const n of Object.values(h.stock)) expect(n).toBeGreaterThanOrEqual(0);
  });

  it('grants are applied once, however often the progress is read', () => {
    const c = advance(4);
    expect(withHangar(withHangar(c))).toEqual(withHangar(c));
  });

  it('a save from before the hangar gets the starting ships and everything its history earned', () => {
    const c = advance(5);
    const old = { officer: c.officer, flags: c.flags, history: c.history }; // no hangar, armory or grants
    const h = withHangar(old);
    expect(h.hangar.some((s) => s.hull === 'javelin')).toBe(true);
    expect(h.armory).toEqual(expect.arrayContaining(['hull-plating', 'shield-booster', 'concussion-missiles', 'proton-torpedoes', 'rocket-pods']));
  });

  it('winning Salvage Rights adds a Wasp to the hangar', () => {
    const c = advance(5);
    expect(missionBoard(c).map((m) => m.id)).toContain('op6-salvage');
    expect(withHangar(recordMission(c, 'op6-salvage', 'win')).hangar.some((h) => h.hull === 'wasp')).toBe(true);
    expect(withHangar(recordMission(c, 'op6-salvage', 'loss')).hangar.some((h) => h.hull === 'wasp')).toBe(false);
  });
});

describe('fitting gear', () => {
  const kestrel = (ups: string[] = []): HangarShip => ({ ...newShip('kestrel', 1), upgrades: ups });
  const armory = { 'hull-plating': 1, 'shield-booster': 1, 'proton-torpedoes': 1, 'nav-droid': 1, autocannon: 1, 'concussion-missiles': 1, 'ion-cannon': 0 };

  it('needs a spare unit, a free slot of its kind and room under the requisition limit', () => {
    expect(fitProblem(kestrel(), 'proton-torpedoes', armory, 0)).toBe('');
    expect(fitProblem(kestrel(), 'ion-cannon', armory, 0)).toMatch(/^None spare/);
    expect(fitProblem(kestrel(), 'repair-droid', armory, 0)).toMatch(/^None spare/);
    expect(fitProblem(kestrel(), 'concussion-missiles', armory, 0)).toBe('No missile slot');
    expect(fitProblem(kestrel(['hull-plating']), 'shield-booster', armory, 0)).toBe('No free modification slot');
    expect(fitProblem(kestrel(['proton-torpedoes']), 'autocannon', armory, 0)).toBe(''); // 9 + 3: exactly the Act I limit
    expect(fitProblem(kestrel(['proton-torpedoes', 'nav-droid']), 'autocannon', armory, 0)).toMatch(/^Over the requisition limit/);
    expect(fitProblem(kestrel(['proton-torpedoes', 'nav-droid']), 'autocannon', armory, 10)).toBe(''); // Act II: 16
  });

  it('the limit rises each act, and medium ships get more', () => {
    expect([0, 9, 10, 19, 20, 29].map((i) => requisitionLimit({ hull: 'kestrel' }, i))).toEqual([12, 12, 16, 16, 20, 20]);
    expect(requisitionLimit({ hull: 'bulwark' }, 0)).toBe(16);
  });

  it('fitting takes a spare and removing returns it; only that ship changes, and what does not fit is refused', () => {
    const st = { hangar: [kestrel(), { ...newShip('kestrel', 2) }], stock: { 'proton-torpedoes': 1 } };
    const fitted = fitGear(st, 'ship-1', 'proton-torpedoes', 0);
    expect(fitted.hangar[0].upgrades).toEqual(['proton-torpedoes']);
    expect(fitted.hangar[1]).toBe(st.hangar[1]);
    expect(fitted.stock['proton-torpedoes']).toBe(0);
    expect(fitGear(fitted, 'ship-2', 'proton-torpedoes', 0)).toBe(fitted); // none spare
    const off = removeGear(fitted, 'ship-1', 'proton-torpedoes');
    expect(off.hangar[0].upgrades).toEqual([]);
    expect(off.stock['proton-torpedoes']).toBe(1);
    expect(fitGear(off, 'ship-2', 'proton-torpedoes', 0).hangar[1].upgrades).toEqual(['proton-torpedoes']);
  });

  it('an issue fits each unit to a ship; a reward leaves its units spare; new ships arrive bare', () => {
    const start: Squadron = { ...startingHangar(), armory: [], stock: {} };
    const st = applyGrant(start, { upgrades: units('hull-plating', 2), note: '' }, 0, true);
    expect(st.hangar.filter((h) => h.upgrades.includes('hull-plating'))).toHaveLength(2);
    expect(st.stock['hull-plating']).toBe(0);
    const out = applyGrant(st, { ships: [{ hull: 'javelin', name: 'J' }], upgrades: ['concussion-missiles'], note: '' }, 2, true);
    expect(out.hangar.find((h) => h.name === 'J')!.upgrades).toEqual(['concussion-missiles']);
    expect(out.built).toBe(5);
    const reward = applyGrant(out, { upgrades: units('hull-plating', 2), note: '' }, 2);
    expect(reward.hangar.map((h) => h.upgrades)).toEqual(out.hangar.map((h) => h.upgrades));
    expect(reward.stock['hull-plating']).toBe(2);
    expect(reward.armory).toEqual(['hull-plating', 'concussion-missiles']);
  });

  it('a unit that no ship can carry waits in the armory', () => {
    const st = applyGrant({ ...startingHangar(), armory: [], stock: {} }, { upgrades: ['concussion-missiles'], note: '' }, 0, true);
    expect(st.stock['concussion-missiles']).toBe(1);
  });
});

describe('ships in missions', () => {
  it('standard Kestrels arrive when the hangar has fewer ships than seats', () => {
    const { hangar, added, built } = withReplacementShips([newShip('javelin', 1)], 1, 3);
    expect(hangar.map((h) => h.hull)).toEqual(['javelin', 'kestrel', 'kestrel']);
    expect(added.map((h) => h.id)).toEqual(['ship-2', 'ship-3']);
    expect(built).toBe(3);
  });

  it('each seat defaults to a free ship of its own hull, the best equipped first', () => {
    const hangar = [newShip('kestrel', 1), { ...newShip('kestrel', 2), upgrades: ['hull-plating'] }, newShip('javelin', 3)];
    expect(defaultShips(hangar, ['kestrel', 'javelin', 'kestrel'])).toEqual(['ship-2', 'ship-3', 'ship-1']);
    expect(defaultShips(hangar, ['wasp'])).toEqual(['ship-2']); // no Wasp: the best fighter
  });

  it('a ship shot down is lost from the hangar with its gear; one that came home stays', () => {
    const c = withHangar(advance(3));
    const m = missionBoard(c)[0];
    const { crew, ships } = prepareCrew(m, c);
    const report = crew.map((id, i) => ({ pilotId: id, name: id, shipId: ships[i], outcome: i === 0 ? 'home' as const : 'rescued' as const, rounds: 5, of: 5, kills: 0, xp: 0 }));
    const after = withHangar(recordMission(c, m.id, 'win', report));
    expect(after.hangar.some((h) => h.id === ships[0])).toBe(true);
    for (const id of ships.slice(1)) expect(after.hangar.some((h) => h.id === id)).toBe(false);
    const gone = c.hangar.filter((h) => ships.slice(1).includes(h.id)).flatMap((h) => h.upgrades);
    const count = (x: typeof c) => x.hangar.flatMap((h) => h.upgrades).length + Object.values(x.stock).reduce((a, n) => a + n, 0);
    const reward = m.outcome.win.grant?.upgrades?.length ?? 0, issue = OPERATIONS[4].grant?.upgrades?.length ?? 0;
    expect(count(after)).toBe(count(c) - gone.length + reward + issue);
  });

  it('a fighter pilot in a bomber flies at 1 lower initiative; a story pilot keeps their card', () => {
    let c = withHangar(newCampaign('X'));
    c = { ...c, hangar: [...c.hangar, newShip('anvil', 9, 'Bomber')] };
    const m = mission('op1-raider-hunt');
    const wing = c.roster![1];
    const g = missionGame(missionAsFlown(m, c, ['officer', wing.id], [c.hangar[0].id, 'ship-9']).def, 1);
    const bomber = g.ships.find((s) => s.rosterId === wing.id)!;
    expect(bomber.typeId).toBe('anvil');
    expect(bomber.initiative).toBe(1); // initiative 1 can't go lower
    const vet = { ...c, roster: c.roster!.map((p) => (p.id === wing.id ? { ...p, initiative: 3 } : p)) };
    const g2 = missionGame(missionAsFlown(m, vet, ['officer', wing.id], [c.hangar[0].id, 'ship-9']).def, 1);
    expect(g2.ships.find((s) => s.rosterId === wing.id)!.initiative).toBe(2);
    const crossTrained = { ...vet, roster: vet.roster!.map((p) => (p.id === wing.id ? { ...p, specialties: ['bomber' as const] } : p)) };
    const g3 = missionGame(missionAsFlown(m, crossTrained, ['officer', wing.id], [c.hangar[0].id, 'ship-9']).def, 1);
    expect(g3.ships.find((s) => s.rosterId === wing.id)!.initiative).toBe(3);
  });

  it('a board mission in an operation that issued gear opens with a coach tip about it', () => {
    const c = advance(2); // op 3: Concussion Missiles
    const def = missionAsFlown(missionBoard(c)[0], c).def;
    const tip = def.triggers!.find((t) => 'roundStart' in t.on && t.message.title === 'New gear');
    expect(tip?.message.text).toMatch(/Concussion Missiles/);
  });

  it('the campaign runs ten operations in Act I', () => {
    expect(OPERATIONS.map((o) => o.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(new Set(OPERATIONS.map((o) => o.id)).size).toBe(10);
  });
});
