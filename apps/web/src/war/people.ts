// The crew for the war's close views: the plain models, or the detailed ones (crewFine.ts) when Graphics asks for them.
import type * as THREE from 'three';
import { loadCrew, spawnCrew, type CrewClip, type CrewId, type CrewMember } from '../crewAsset';
import { graphics } from '../graphics';
import { neatPilot, offDuty, wholeMedic } from './crewTrim';

let fine: typeof import('./crewFine') | null = null;
/** Is the detailed set in use? After `loadPeople`. */
export const isFine = () => !!fine && graphics() > 0;
/** Load whoever is needed. If the detailed ones cannot be had, the plain ones do. */
export async function loadPeople() {
  if (graphics()) try { const f = await import('./crewFine'); await f.load(); fine = f; return; } catch (e) { console.warn('the detailed crew failed to load', e); fine = null; }
  await loadCrew();
}
export type Who = CrewId | 'admiral';
/** `bare`: without what they wear only on duty. `face`: a pilot's portrait, for the head that goes with it (only the detailed ones have those). */
export interface Dress { tint?: THREE.ColorRepresentation; skin?: number; clip?: CrewClip; bare?: boolean; face?: number }
export function person(id: Who, o: Dress = {}): CrewMember | null {
  if (isFine()) { const m = fine!.person(id, o); if (o.bare) m.without('headset', 'belt', 'kit', 'bands', 'hat'); if (o.skin !== undefined) { m.setSkin(o.skin); if (o.face) m.wearHead(o.face, o.skin); } return m; }
  const m = spawnCrew(id === 'admiral' ? 'pilot_m' : id, o);
  if (!m) return m;
  if (m.crewId === 'medic') wholeMedic(m, o.tint as number | undefined); else if (m.crewId === 'pilot_m' || m.crewId === 'pilot_f') neatPilot(m); else if (o.bare && m.crewId === 'deck_b') offDuty(m);
  if (o.skin !== undefined) m.setSkin(o.skin);
  return m;
}
/** Make or change a soldier to match. */
export const soldier = <X>(make: () => X): X => (isFine() ? fine!.smart(make) : make());
/** Let the graphics card forget their pictures until they are drawn again. */
export const restPeople = () => fine?.undress();
