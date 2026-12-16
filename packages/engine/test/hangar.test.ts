// The squadron's ships and gear: the hangar's airframes, the armory, grants from the story, fitting within the
// requisition limit, choosing ships, losing them, and the off-class rule for roster pilots.
import { describe, expect, it } from 'vitest';
import {
  OPERATIONS, findCampaignMission, missionAsFlown, missionBoard, newCampaign, prepareCrew, recordMission, withHangar, type CampaignProgress,
} from '../src/campaign';
import {
  applyGrant, defaultShips, fitGear, fitProblem, loadoutCost, newShip, removeGear, requisitionLimit, startingHangar, withReplacementShips,
  type HangarShip,
} from '../src/hangar';
import { missionGame } from '../src/training';

const mission = (id: string) => findCampaignMission(id)!;
/** Win the first mission on each board `n` times. */
function advance(n: number, c: CampaignProgress = newCampaign('X')): CampaignProgress {
  for (let i = 0; i < n; i++) c = recordMission(c, missionBoard(c)[0].id, 'win');
  return c;
}

describe('the hangar', () => {
  it('starts with four Kestrels, fitted with the hull plating issued for operation 1', () => {
    const c = withHangar(newCampaign('X'));
    expect(c.hangar.map((h) => h.hull)).toEqual(['kestrel', 'kestrel', 'kestrel', 'kestrel']);
    expect(c.armory).toEqual(['hull-plating']);
    expect(c.hangar.every((h) => h.upgrades.includes('hull-plating'))).toBe(true);
  });

  it('each operation\'s gear arrives as it begins, and at least half of each capable hull carries it', () => {
    const op2 = withHangar(advance(1));
    expect(op2.hangar.filter((h) => h.hull === 'javelin')).toHaveLength(2);
    expect(op2.armory).toContain('shield-booster');
    expect(op2.hangar.filter((h) => h.upgrades.includes('shield-booster')).length).toBeGreaterThanOrEqual(3); // 2 of 4 Kestrels, 1 of 2 Javelins
    const op3 = withHangar(advance(2));
    expect(op3.hangar.filter((h) => h.hull === 'javelin' && h.upgrades.includes('concussion-missiles')).length).toBeGreaterThanOrEqual(1);
    const op4 = withHangar(advance(3));
    expect(op4.hangar.filter((h) => h.hull === 'kestrel' && h.upgrades.includes('proton-torpedoes')).length).toBeGreaterThanOrEqual(2);
    // Every item the plan lists for Act I is in the armory by the Showdown.
    const act1 = withHangar(advance(9));
    for (const u of ['hull-plating', 'shield-booster', 'concussion-missiles', 'proton-torpedoes', 'targeting-computer', 'nav-droid',
      'rocket-pods', 'collision-scanner', 'autocannon', 'patch-droid', 'ion-cannon', 'repair-droid', 'stealth-coating']) expect(act1.armory).toContain(u);
    for (const h of act1.hangar) expect(loadoutCost(h)).toBeLessThanOrEqual(requisitionLimit(h, 9));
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
  const armory = ['hull-plating', 'shield-booster', 'proton-torpedoes', 'nav-droid', 'autocannon', 'concussion-missiles'];

  it('needs the item in the armory, a free slot of its kind and room under the requisition limit', () => {
    expect(fitProblem(kestrel(), 'proton-torpedoes', armory, 0)).toBe('');
    expect(fitProblem(kestrel(), 'ion-cannon', armory, 0)).toBe('Not in the armory');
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

  it('fitting and removing change only that ship, and refuse what does not fit', () => {
    const hangar = [kestrel(), { ...newShip('kestrel', 2) }];
    const fitted = fitGear(hangar, 'ship-1', 'proton-torpedoes', armory, 0);
    expect(fitted[0].upgrades).toEqual(['proton-torpedoes']);
    expect(fitted[1]).toBe(hangar[1]);
    expect(fitGear(fitted, 'ship-1', 'proton-torpedoes', armory, 0)).toBe(fitted);
    expect(removeGear(fitted, 'ship-1', 'proton-torpedoes')[0].upgrades).toEqual([]);
  });

  it('a grant fits new ships with older gear, and new gear on the ships that can take it', () => {
    const st = applyGrant({ ...startingHangar(), armory: [] }, { upgrades: ['hull-plating'], note: '' }, 0);
    const out = applyGrant(st, { ships: [{ hull: 'javelin', name: 'J' }], upgrades: ['concussion-missiles'], note: '' }, 2);
    const j = out.hangar.find((h) => h.name === 'J')!;
    expect(j.upgrades).toEqual(['hull-plating', 'concussion-missiles']);
    expect(out.hangar.filter((h) => h.hull === 'kestrel').every((h) => !h.upgrades.includes('concussion-missiles'))).toBe(true);
    expect(out.built).toBe(5);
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

  it('a ship shot down is lost from the hangar; one that came home stays', () => {
    const c = withHangar(advance(3));
    const m = missionBoard(c)[0];
    const { crew, ships } = prepareCrew(m, c);
    const report = crew.map((id, i) => ({ pilotId: id, name: id, shipId: ships[i], outcome: i === 0 ? 'home' as const : 'rescued' as const, rounds: 5, of: 5, kills: 0, xp: 0 }));
    const after = withHangar(recordMission(c, m.id, 'win', report));
    expect(after.hangar.some((h) => h.id === ships[0])).toBe(true);
    for (const id of ships.slice(1)) expect(after.hangar.some((h) => h.id === id)).toBe(false);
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
