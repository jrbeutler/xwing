// Pilot portraits: each roster pilot shows one of a pool of rendered faces (apps/web/src/assets/portraits,
// pilot_<seed>.webp, made by tools/characters). The engine only deals in seeds: which face a pilot gets is
// decided here, deterministically, so the same pilot always shows the same face (saves from before portraits
// get theirs at load time, the same way). A face matches the apparent sex of the pilot's first name where the
// name says, avoids faces other pilots in the squadron already have, and keeps clear of the story pilots' faces.
import type { RosterPilot } from './roster';

/** How many faces the pool holds: seeds 1..PORTRAIT_COUNT. */
export const PORTRAIT_COUNT = 64;
export const PORTRAIT_SEEDS: readonly number[] = Array.from({ length: PORTRAIT_COUNT }, (_, i) => i + 1);

/** The pool's faces by sex (apps/web/src/assets/portraits/pool.json; who they are: tools/characters/portraits/people.py). */
export const PORTRAITS_BY_SEX: Readonly<Record<'female' | 'male', readonly number[]>> = {
  female: [1, 3, 4, 7, 8, 13, 14, 16, 18, 21, 25, 28, 31, 32, 36, 39, 41, 43, 44, 45, 47, 49, 51, 55, 57, 59, 60, 63],
  male: [2, 5, 6, 9, 10, 11, 12, 15, 17, 19, 20, 22, 23, 24, 26, 27, 29, 30, 33, 34, 35, 37, 38, 40, 42, 46, 48, 50, 52, 53, 54, 56, 58, 61, 62, 64],
};

/**
 * The named pilots' faces, by pilot card, hand-picked from the pool:
 * - Mara Venn, the veteran Wasp ace: 36 (woman, 45, greying ponytail, a scar through her left brow, navy suit).
 * - Syl Ketch, the hotshot: 16 (woman, 31, short crimson hair, a slight smile).
 * - Tobin Reyes, the marksman: 26 (man, 28, grey eyes, stubble, determined).
 * - Ilse Kord, the Kestrel captain the campaign rescues: 3 (woman, 30, chestnut ponytail, green eyes, navy suit).
 * - Kira Solace, the Javelin ace: 13 (woman, 36, black braid, a scar through her left brow, determined).
 * - Wren Tal: 43 (woman, 27, braid, determined).
 * - Bram Holloway, the bomber pilot: 5 (man, 39, brown beard, a slight smile).
 * - Drav Okono, the freighter commander: 27 (man, 45, shaved head, white beard, a slight smile).
 * - Tessa Varn, the signals pilot: 44 (woman, 41, silver braid).
 * - Corin Hale, the gunner: 53 (man, 32, chestnut moustache).
 * Call-sign pilots avoid these faces while others are free, so a story pilot joining later keeps theirs alone.
 */
export const STORY_PORTRAITS: Readonly<Record<string, number>> = {
  'mara-venn': 36, 'syl-ketch': 16, 'tobin-reyes': 26, 'ilse-kord': 3, 'kira-solace': 13,
  'wren-tal': 43, 'bram-holloway': 5, 'drav-okono': 27, 'tessa-varn': 44, 'corin-hale': 53,
};
const STORY = new Map<string, number>(Object.entries(STORY_PORTRAITS));
const RESERVED = new Set(STORY.values());
/** A story pilot's own face, by pilot card (own keys only: a card id like 'constructor' is just unknown). */
export const storyPortrait = (card: string | undefined): number | undefined => (card === undefined ? undefined : STORY.get(card));
/** Whether a face belongs to a story pilot (call-sign pilots and the officer keep clear of these). */
export const isReservedPortrait = (s: number) => RESERVED.has(s);

/** First names (the wingmen's call-sign list, roster.ts) by apparent sex; names not here could be either. */
const FIRST_NAME_SEX = new Map<string, 'female' | 'male'>([
  ...['Dax', 'Lio', 'Teo', 'Rusk', 'Cal', 'Kael', 'Gideon', 'Ilan', 'Hollis'].map((n) => [n, 'male'] as const),
  ...['Juno', 'Nia', 'Vera', 'Esme', 'Yara', 'Lumi', 'Tamsin', 'Zofia'].map((n) => [n, 'female'] as const),
  // Either: Pell, Mika, Brin, Ondra, Sato, Ash, Nox.
]);

/** The apparent sex of a name's first word, if the name says. */
export const nameSex = (name: string): 'female' | 'male' | undefined => FIRST_NAME_SEX.get(name.trim().split(/\s+/)[0] ?? '');

/** FNV-1a: a small stable string hash. */
function hash(s: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

/**
 * The face for a pilot (by roster id and name) joining a squadron: from a hash of both, among the faces of the
 * name's sex (any face if the name doesn't say), skipping to the next face that no one in `squadron` has and no
 * story pilot owns. If all are taken: a face only lost pilots had (not a story pilot's), then a story pilot's
 * face no one has, then any face only lost pilots had, before giving up the sex match (in the same order).
 */
export function pickPortrait(id: string, name: string, squadron: readonly Pick<RosterPilot, 'portrait' | 'status'>[] = []): number {
  const sex = nameSex(name);
  const pool = sex ? PORTRAITS_BY_SEX[sex] : PORTRAIT_SEEDS;
  const start = hash(`${id}|${name}`) % pool.length;
  const all = new Set(squadron.map((p) => p.portrait)), living = new Set(squadron.filter((p) => p.status !== 'lost').map((p) => p.portrait));
  const tiers: ((s: number) => boolean)[] = [
    (s) => !all.has(s) && !RESERVED.has(s), (s) => !living.has(s) && !RESERVED.has(s), (s) => !all.has(s), (s) => !living.has(s),
  ];
  for (const ok of tiers) {
    for (let k = 0; k < pool.length; k++) { const s = pool[(start + k) % pool.length]; if (ok(s)) return s; }
  }
  if (sex) for (const ok of tiers.slice(1)) for (const s of PORTRAIT_SEEDS) if (ok(s)) return s;
  return pool[start];
}

/** The face the officer gets unless the player picks one: from their name alone (any face, never a story pilot's). */
export const defaultOfficerPortrait = (name: string) => pickPortrait('officer', name);

/** A seed if it is one of the pool's faces. */
export const isPortrait = (s: unknown): s is number => typeof s === 'number' && Number.isInteger(s) && s >= 1 && s <= PORTRAIT_COUNT;

/**
 * The officer's face: the one chosen, unless it is a story pilot's (the next face of the same sex that isn't),
 * or none (the default from their name).
 */
export function officerPortrait(name: string, chosen?: number): number {
  if (!isPortrait(chosen)) return defaultOfficerPortrait(name);
  if (!RESERVED.has(chosen)) return chosen;
  const pool = PORTRAITS_BY_SEX.female.includes(chosen) ? PORTRAITS_BY_SEX.female : PORTRAITS_BY_SEX.male;
  const at = pool.indexOf(chosen);
  for (let k = 1; k < pool.length; k++) { const s = pool[(at + k) % pool.length]; if (!RESERVED.has(s)) return s; }
  return defaultOfficerPortrait(name);
}

/** A pilot's face: a story pilot's own, the officer's (never a story pilot's), else theirs if set, else what they would have been given. */
export const portraitOf = (p: Pick<RosterPilot, 'id' | 'name' | 'portrait' | 'card' | 'officer'>): number =>
  storyPortrait(p.card) ?? (p.officer ? officerPortrait(p.name, p.portrait) : isPortrait(p.portrait) ? p.portrait : pickPortrait(p.id, p.name));

/**
 * The squadron with a face for every pilot, and no two pilots still with the squadron (not lost) sharing one:
 * saves from before portraits get theirs here, in roster order. Deterministic repairs: story pilots always have
 * their own face; the officer never has a story pilot's; a pilot whose face a story pilot in the squadron owns,
 * or an earlier pilot still with the squadron has, gets a new one. Returns the same array if nothing changes.
 */
export function withPortraits(roster: RosterPilot[]): RosterPilot[] {
  const alive = (p: RosterPilot) => p.status !== 'lost';
  // faces claimed so far by pilots still with the squadron: story pilots' first, then in roster order
  const claimed = new Set<number>();
  for (const p of roster) { const s = storyPortrait(p.card); if (s !== undefined && alive(p)) claimed.add(s); }
  let changed = false;
  const out: RosterPilot[] = [];
  roster.forEach((p, i) => {
    const story = storyPortrait(p.card);
    let face: number | undefined = story ?? (p.officer ? officerPortrait(p.name, p.portrait) : isPortrait(p.portrait) ? p.portrait : undefined);
    if (face !== undefined && story === undefined && alive(p) && claimed.has(face)) face = undefined; // someone else's: choose again
    if (face === undefined) {
      // avoid the faces settled so far, the faces later pilots keep, and the story pilots' in the squadron
      const taken: Pick<RosterPilot, 'portrait' | 'status'>[] = [...out, ...roster.slice(i + 1).filter((x) => isPortrait(x.portrait))];
      for (const s of claimed) taken.push({ portrait: s, status: 'active' });
      face = pickPortrait(p.id, p.name, taken);
    }
    if (alive(p)) claimed.add(face);
    if (face !== p.portrait) { changed = true; out.push({ ...p, portrait: face }); } else out.push(p);
  });
  return changed ? out : roster;
}
