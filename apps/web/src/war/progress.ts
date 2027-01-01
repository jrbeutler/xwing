// How far each of the crew is from their next upgrade, and who has one waiting. Crew and the battle results both show it.
import { canLearnTalent, canPromote, freeTalentSlots, MAX_INITIATIVE, promoteCost, TALENT_COST, talentOptions, type RosterPilot } from '@xw/engine';
import type { War } from './rules';
import { alive, canTrain, TRAIN_XP, type Soldier } from './soldiers';

/** `need`: what the next upgrade costs, or null when there is nothing left to learn. */
export interface Progress { xp: number; need: number | null; ready: boolean }
/** What a pilot is saving for: the cheaper of a talent and the next initiative. */
export const pilotNeed = (p: RosterPilot) => { const c = [...(p.initiative < MAX_INITIATIVE ? [promoteCost(p)] : []), ...(freeTalentSlots(p) && talentOptions(p).length ? [TALENT_COST] : [])]; return c.length ? Math.min(...c) : null; };
export const pilotProgress = (p: RosterPilot): Progress => ({ xp: p.xp, need: pilotNeed(p), ready: canPromote(p) || canLearnTalent(p) });
export const soldierProgress = (x: Soldier): Progress => ({ xp: x.xp, need: x.trained ? null : TRAIN_XP, ready: canTrain(x) });

/** Everyone with an upgrade waiting, in the order Crew shows them: `p:` and a pilot's id, or `s:` and a soldier's. */
export const readyCrew = (w: War): { key: string; name: string }[] => (w.result ? [] : [
  ...w.pilots.filter((p) => p.status === 'active' && pilotProgress(p).ready).map((p) => ({ key: `p:${p.id}`, name: p.name })),
  ...alive(w.soldiers).filter((x) => soldierProgress(x).ready).map((x) => ({ key: `s:${x.id}`, name: x.name })),
]);
/** The next of them after the one looked at, going round; null if there is nobody else. `order`: everyone on show. */
export function nextReady<T extends { key: string }>(ready: T[], order: string[], from: string): T | null {
  const others = ready.filter((x) => x.key !== from), at = order.indexOf(from);
  return others.find((x) => order.indexOf(x.key) > at) ?? others[0] ?? null;
}
