// How a pilot or a soldier looks in 3D, so the body matches the portrait.
import { PORTRAITS_BY_SEX, portraitOf, type RosterPilot } from '@xw/engine';
import { WOMEN, type ClassId, type GearId } from '@xw/ground';
import { skinOf, suitOf } from './pilotLooks';
import type { Soldier } from './soldiers';

/** `cls`: a soldier of that role; without it, a pilot, and `face` is their portrait. */
export interface BodyLook { female: boolean; cls?: ClassId; gear?: GearId[]; suit?: number; skin?: number; face?: number }
export const pilotBody = (p: RosterPilot): BodyLook => { const n = portraitOf(p); return { female: PORTRAITS_BY_SEX.female.includes(n), suit: suitOf(n), skin: skinOf(n), face: n }; };
export const soldierBody = (x: Soldier): BodyLook => ({ female: WOMEN.includes(x.name.split(' ')[0]), cls: x.cls, gear: Object.values(x.gear ?? {}) });
