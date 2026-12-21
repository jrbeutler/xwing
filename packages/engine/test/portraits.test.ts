// Pilot portraits: every roster pilot gets a face from the pool, the same one every time, matching their
// first name's apparent sex, and different from the rest of the squadron's.
import { describe, expect, it } from 'vitest';
import { newCampaign, recordMission, missionBoard, withRoster, type CampaignProgress } from '../src/campaign';
import { PILOTS } from '../src/content';
import {
  PORTRAITS_BY_SEX, PORTRAIT_COUNT, PORTRAIT_SEEDS, STORY_PORTRAITS, defaultOfficerPortrait, isReservedPortrait, nameSex, officerPortrait, pickPortrait,
  portraitOf, storyPortrait, withPortraits,
} from '../src/portraits';
import { canFly, startingRoster, storyRecruit, withReplacements, type RosterPilot } from '../src/roster';
import poolJson from '../../../apps/web/src/assets/portraits/pool.json';

// The pool's traits, as the portrait tool wrote them (tools/characters).
const pool = poolJson as Record<string, { seed: number; sex: string }>;
const sexOf = (seed: number) => pool[String(seed)].sex;

/** A squadron grown by `n` replacement waves, each wave needing every pilot fit to fly plus one. */
function grown(waves: number) {
  let { roster, recruited } = startingRoster('Rhea Sol');
  for (let i = 0; i < waves; i++) ({ roster, recruited } = withReplacements(roster, recruited, i, roster.filter((p) => canFly(p, i)).length + 1));
  return roster;
}

describe('pilot portraits', () => {
  it('the engine\'s faces by sex match the pool the web app ships', () => {
    expect(Object.keys(pool)).toHaveLength(PORTRAIT_COUNT);
    for (const sex of ['female', 'male'] as const) for (const s of PORTRAITS_BY_SEX[sex]) expect(sexOf(s), `seed ${s}`).toBe(sex);
    expect([...PORTRAITS_BY_SEX.female, ...PORTRAITS_BY_SEX.male].sort((a, b) => a - b)).toEqual(PORTRAIT_SEEDS);
  });

  it('is deterministic: the same pilot gets the same face', () => {
    expect(startingRoster('Rhea Sol')).toEqual(startingRoster('Rhea Sol'));
    expect(grown(12)).toEqual(grown(12));
    expect(pickPortrait('pilot-3', 'Juno Kaire')).toBe(pickPortrait('pilot-3', 'Juno Kaire'));
    expect(defaultOfficerPortrait('Rhea Sol')).toBe(defaultOfficerPortrait('Rhea Sol'));
    // Different officers mostly get different faces.
    expect(new Set(['Rhea Sol', 'Ana', 'Bo', 'Cy', 'Dee', 'Eli', 'Fox', 'Gus'].map(defaultOfficerPortrait)).size).toBeGreaterThan(4);
  });

  it('every pilot has a face from the pool; the officer gets the one the player chose', () => {
    const r = grown(10);
    for (const p of r) expect(PORTRAIT_SEEDS, p.name).toContain(p.portrait);
    expect(startingRoster('Rhea Sol', 42).roster[0].portrait).toBe(42);
    expect(startingRoster('Rhea Sol', 99).roster[0].portrait).toBe(defaultOfficerPortrait('Rhea Sol'));
    expect(newCampaign('Rhea Sol', 7).roster![0]).toMatchObject({ officer: true, portrait: 7 });
  });

  it('matches the first name\'s apparent sex', () => {
    expect(nameSex('Juno Kaire')).toBe('female');
    expect(nameSex('Dax Moreau 2')).toBe('male');
    expect(nameSex('Ash Corvell')).toBeUndefined();
    const r = grown(30).filter((p) => !p.officer);
    expect(r.length).toBeGreaterThan(30);
    for (const p of r) {
      const sex = nameSex(p.name);
      if (sex) expect(sexOf(p.portrait!), p.name).toBe(sex);
    }
  });

  it('gives no two pilots in the squadron the same face, and keeps clear of the story pilots\' faces', () => {
    const r = grown(20);
    expect(r.length).toBeGreaterThan(20);
    expect(new Set(r.map((p) => p.portrait)).size).toBe(r.length);
    const story = new Set(Object.values(STORY_PORTRAITS));
    expect(r.filter((p) => !p.officer && story.has(p.portrait!))).toEqual([]);
  });

  it('a face taken by a living pilot is reused only once every face of that sex is taken', () => {
    const female = PORTRAITS_BY_SEX.female;
    const all = female.map((s) => ({ portrait: s, status: 'active' as const }));
    // Every woman's face on a living pilot: a free face of any sex rather than a repeat.
    expect(female).not.toContain(pickPortrait('x', 'Juno Kaire', all));
    // One woman's face only a lost pilot had: that one.
    const lost = all.map((p, i) => (i === 3 ? { ...p, status: 'lost' as const } : p));
    expect(pickPortrait('x', 'Juno Kaire', lost)).toBe(female[3]);
  });

  it('story pilots have their own hand-picked faces, of the right sex', () => {
    for (const card of Object.keys(STORY_PORTRAITS)) expect(PILOTS[card]?.unique, card).toBe(true);
    expect(new Set(Object.values(STORY_PORTRAITS)).size).toBe(Object.keys(STORY_PORTRAITS).length);
    for (const s of ['mara-venn', 'ilse-kord', 'kira-solace', 'syl-ketch', 'tessa-varn']) expect(sexOf(STORY_PORTRAITS[s]), s).toBe('female');
    for (const s of ['tobin-reyes', 'bram-holloway', 'drav-okono', 'corin-hale']) expect(sexOf(STORY_PORTRAITS[s]), s).toBe('male');
    expect(storyRecruit({ id: 'story-kord', pilotId: 'ilse-kord', name: 'Ilse Kord' }, 3).portrait).toBe(STORY_PORTRAITS['ilse-kord']);
  });

  it('saves from before portraits get the same faces every load, without repeats', () => {
    const strip = (r: RosterPilot[]) => r.map(({ portrait: _, ...p }) => p);
    const old = strip(grown(6));
    const a = withPortraits(old), b = withPortraits(old);
    expect(a).toEqual(b);
    expect(new Set(a.map((p) => p.portrait)).size).toBe(a.length);
    expect(a[0].portrait).toBe(defaultOfficerPortrait('Rhea Sol'));
    // withRoster fills them in too; the display fallback gives the officer the same face.
    const c: CampaignProgress = { officer: 'Rhea Sol', flags: [], history: [], roster: old, recruited: old.length - 1 };
    expect(withRoster(c).roster.map((p) => p.portrait)).toEqual(a.map((p) => p.portrait));
    expect(portraitOf(old[0])).toBe(a[0].portrait);
    // A story pilot in an old save gets their own face.
    let k = newCampaign('X');
    while (!missionBoard(k).some((m) => m.id === 'op3-rescue')) k = recordMission(k, missionBoard(k)[0].id, 'win');
    k = recordMission(k, 'op3-rescue', 'win');
    const kord = withRoster({ ...k, roster: strip(withRoster(k).roster) }).roster.find((p) => p.card === 'ilse-kord');
    expect(kord?.portrait).toBe(STORY_PORTRAITS['ilse-kord']);
  });

  it('names that are Object.prototype keys are just names of no particular sex', () => {
    for (const n of ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf Smith']) {
      expect(nameSex(n), n).toBeUndefined();
      expect(PORTRAIT_SEEDS).toContain(pickPortrait('x', n));
      expect(PORTRAIT_SEEDS).toContain(defaultOfficerPortrait(n));
    }
    expect(storyPortrait('constructor')).toBeUndefined();
    expect(storyPortrait('__proto__')).toBeUndefined();
    expect(portraitOf({ id: 'p', name: 'x', card: 'toString' })).toBe(pickPortrait('p', 'x'));
  });

  it('the officer never has a story pilot\'s face, even if one was chosen', () => {
    const kord = STORY_PORTRAITS['ilse-kord'];
    const c = newCampaign('Rhea', kord);
    const officer = c.roster![0];
    expect(isReservedPortrait(officer.portrait!)).toBe(false);
    // the next face of the same sex
    expect(sexOf(officer.portrait!)).toBe(sexOf(kord));
    expect(officer.portrait).toBe(officerPortrait('Rhea', kord));
    for (const s of Object.values(STORY_PORTRAITS)) expect(isReservedPortrait(officerPortrait('Rhea', s))).toBe(false);
    for (const n of ['Rhea Sol', 'Ana', 'Bo', 'Cy', 'Dee', 'Eli', 'Fox', 'Gus', 'Ilse']) expect(isReservedPortrait(defaultOfficerPortrait(n)), n).toBe(false);
    // the display fallback agrees
    expect(portraitOf({ id: 'officer', name: 'Rhea', officer: true, portrait: kord })).toBe(officer.portrait);
    // Ilse Kord joining keeps hers alone
    let k = c;
    while (!missionBoard(k).some((m) => m.id === 'op3-rescue')) k = recordMission(k, missionBoard(k)[0].id, 'win');
    k = recordMission(k, 'op3-rescue', 'win');
    const r = withRoster(k).roster;
    expect(r.find((p) => p.card === 'ilse-kord')?.portrait).toBe(kord);
    expect(r.filter((p) => p.portrait === kord)).toHaveLength(1);
  });

  it('replacements reuse a lost pilot\'s face before a story pilot\'s', () => {
    const female = PORTRAITS_BY_SEX.female;
    const free = female.filter((s) => !isReservedPortrait(s));
    // every free woman's face taken, one by a lost pilot; the story faces are still free
    const sq = free.map((s, i) => ({ portrait: s, status: (i === 5 ? 'lost' : 'active') as RosterPilot['status'] }));
    expect(pickPortrait('x', 'Juno Kaire', sq)).toBe(free[5]);
    // no lost pilot to reuse: a story pilot's face (of the right sex) rather than a repeat
    const all = free.map((s) => ({ portrait: s, status: 'active' as const }));
    const got = pickPortrait('x', 'Juno Kaire', all);
    expect(isReservedPortrait(got)).toBe(true);
    expect(sexOf(got)).toBe('female');
  });

  it('withPortraits repairs clashes deterministically: story pilots keep theirs, the officer never has one', () => {
    const base = (id: string, name: string, portrait: number, extra: Partial<RosterPilot> = {}): RosterPilot =>
      ({ id, name, portrait, initiative: 1, talents: [], xp: 0, kills: 0, missions: 0, status: 'active', joined: 0, ...extra });
    const kord = STORY_PORTRAITS['ilse-kord'], venn = STORY_PORTRAITS['mara-venn'];
    const roster = [
      base('officer', 'Rhea', kord, { officer: true }),
      base('pilot-0', 'Juno Kaire', venn), // a story pilot's face, and she is in the squadron
      base('pilot-1', 'Vera Lind', 7),
      base('pilot-2', 'Nia Okafor', 7), // a clash with Vera
      base('pilot-3', 'Esme Quill', 8, { status: 'lost' }),
      base('pilot-4', 'Yara Fenn', 8), // shares a lost pilot's face: allowed
      base('story-kord', 'Ilse Kord', 1, { card: 'ilse-kord' }), // wrong face for a story pilot
      base('story-venn', 'Mara Venn', venn, { card: 'mara-venn' }),
    ];
    const a = withPortraits(roster), b = withPortraits(roster.map((p) => ({ ...p })));
    expect(a).toEqual(b);
    const face = (id: string) => a.find((p) => p.id === id)!.portrait!;
    expect(isReservedPortrait(face('officer'))).toBe(false);
    expect(face('officer')).toBe(officerPortrait('Rhea', kord));
    expect(face('story-kord')).toBe(kord);
    expect(face('story-venn')).toBe(venn);
    expect(face('pilot-0')).not.toBe(venn);
    expect(face('pilot-1')).toBe(7);
    expect(face('pilot-2')).not.toBe(7);
    expect(face('pilot-4')).toBe(8);
    const living = a.filter((p) => p.status !== 'lost').map((p) => p.portrait);
    expect(new Set(living).size).toBe(living.length);
    for (const id of ['pilot-0', 'pilot-2']) expect(sexOf(face(id)), id).toBe('female');
    // a clean roster comes back as is
    expect(withPortraits(a)).toBe(a);
  });
});
