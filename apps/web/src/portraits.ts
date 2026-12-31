// Pilot portraits: the pool of rendered faces (assets/portraits/pilot_<seed>.webp, made by tools/characters),
// and the small HTML helpers that show a roster pilot's face next to their name. Which face a pilot has is the
// engine's call (portraits.ts there); a pilot without one (an old save) gets the same face the engine would give.
import { portraitOf, type RosterPilot } from '@xw/engine';

const URLS = import.meta.glob('./assets/portraits/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

/** A face's image URL (a data URI in the single-file build), if the pool has it. */
export const portraitUrl = (seed: number): string | undefined => URLS[`./assets/portraits/pilot_${seed}.webp`];

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const initials = (name: string) => name.trim().split(/\s+/).filter((w) => /^\p{L}/u.test(w)).slice(0, 2).map((w) => w[0].toUpperCase()).join('') || '?';

/** How a face is shown: as is, injured (a red tint and a cross), or fallen/missing (grey). */
export type PortraitState = 'injured' | 'lost' | 'captured';

/** A face by seed, `size` px square, with the name as its alt text; initials if the pool doesn't have it. */
export const portraitHtml = (seed: number, name: string, size = 48, state?: PortraitState, extra = '') => faceHtml(portraitUrl(seed), name, size, state, extra);
export function faceHtml(url: string | undefined, name: string, size = 48, state?: PortraitState, extra = '') {
  const cls = `portrait${state ? ` ${state}` : ''}${extra ? ` ${extra}` : ''}`;
  const style = `style="--pz:${size}px"`;
  const title = state === 'injured' ? `${name} (injured)` : state === 'lost' ? `${name} (lost)` : state === 'captured' ? `${name} (captured)` : name;
  return url
    ? `<span class="${cls}" ${style} title="${esc(title)}"><img src="${url}" alt="${esc(name)}" width="${size}" height="${size}" loading="lazy" decoding="async"></span>`
    : `<span class="${cls} initials" ${style} role="img" aria-label="${esc(name)}">${esc(initials(name))}</span>`;
}

/** A roster pilot's face; lost and captured pilots in grey unless told otherwise. */
export const portraitImg = (p: RosterPilot, size = 48, state: PortraitState | undefined = p.status === 'active' ? undefined : p.status) =>
  portraitHtml(portraitOf(p), p.name, size, state);
