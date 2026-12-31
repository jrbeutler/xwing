// The soldiers' portraits (assets/soldiers/<first>_<last>_<class>.webp, made by tools/characters/soldier/portraits.py).
import type { ClassId } from '@xw/ground';
import { faceHtml, type PortraitState } from './portraits';

const URLS = import.meta.glob('./assets/soldiers/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
/** A soldier's face, in the armour of their role; initials if there is no picture of them. */
export const soldierFace = (x: { name: string; cls: ClassId }, size = 48, state?: PortraitState) =>
  faceHtml(URLS[`./assets/soldiers/${x.name.toLowerCase().replace(/ /g, '_')}_${x.cls}.webp`], x.name, size, state);
