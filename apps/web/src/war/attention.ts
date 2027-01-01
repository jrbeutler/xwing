// What needs the player before the turn ends, and which place deals with it. The bridge lists it; the command bar counts it.
import { commandersOf } from '@xw/fleet';
import { canLearnTalent, canPromote, fitProblem } from '@xw/engine';
import * as W from './rules';
import { canTrain, atRisk } from './soldiers';
import type { War } from './rules';

export type WarPlace = 'bridge' | 'map' | 'hangar' | 'crew' | 'med' | 'shipyard';
/** Who on the bridge says it (briefing.ts). */
export type Voice = 'admiral' | 'ace' | 'general' | 'engineer' | 'medic';
/** `alarm`: it can cost you something. `todo`: worth doing. `news`: only worth knowing, so the bar doesn't count it. */
export interface Notice { who: Voice; place: WarPlace; kind: 'alarm' | 'todo' | 'news'; text: string; /** The system to show on the map. */ at?: W.SystemId }

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function attention(w: War): Notice[] {
  if (w.result) return [];
  const out: Notice[] = [], name = (id: W.SystemId) => W.SYSTEMS[id].name;
  if (w.attack) out.push({ who: 'admiral', place: 'map', kind: 'alarm', at: w.attack, text: `Raiders are attacking ${name(w.attack)}. Answer them to end the turn.` });
  if (w.chain) out.push({ who: 'ace', place: 'map', kind: 'alarm', at: w.chain.at, text: `The way to ${name(w.chain.at)}'s skies is open. The squadron is waiting to launch.` });
  if (w.prison) out.push({ who: 'ace', place: 'map', kind: 'alarm', at: w.prison.at, text: `${W.listed(W.held(w).map((p) => p.name))} held at ${name(w.prison.at)}. Free them by turn ${w.prison.until}.` });
  if (!w.attack && w.systems.relay.owner === 'you') for (const at of new Set(w.raiders.flatMap((x) => x.next ?? []))) out.push({ who: 'admiral', place: 'map', kind: 'news', at, text: `Raiders are heading for ${name(at)}.` });
  if (W.waitsFor(w)) return out; // everything else waits

  for (const at of W.SYSTEM_IDS.filter((x) => W.holdsOrbit(w, x))) {
    if (!W.groundProblem(w, at, 'capital')) out.push({ who: 'general', place: 'map', kind: 'todo', at, text: `The way to ${name(at)}'s capital is open. Send the soldiers in.` });
    else if (W.canFlyMission(w, at, 'skies')) out.push({ who: 'ace', place: 'map', kind: 'todo', at, text: `You hold ${name(at)}'s orbit. Win its skies next.` });
  }
  const worn = w.soldiers.filter((x) => atRisk(x) && W.canTreat(w, x.id)).length;
  if (worn) out.push({ who: 'medic', place: 'med', kind: 'todo', text: `${plural(worn, 'soldier')} will die if they go down again. The med bay has a bed free.` });
  const convoy = W.SYSTEM_IDS.find((id) => W.canFlyMission(w, id, 'convoy'));
  if (convoy) out.push({ who: 'ace', place: 'map', kind: 'news', at: convoy, text: `A supply convoy is passing ${name(convoy)}. Raid it for supplies.` });
  const train = w.pilots.filter((p) => p.status === 'active' && (canPromote(p) || canLearnTalent(p))).length;
  if (train) out.push({ who: 'ace', place: 'crew', kind: 'todo', text: `${plural(train, 'pilot')} can train.` });
  const able = w.soldiers.filter((x) => canTrain(x)).length;
  if (able) out.push({ who: 'general', place: 'crew', kind: 'todo', text: `${plural(able, 'soldier')} can learn an ability.` });
  const { hangar, stock } = w.squadron;
  const spare = Object.keys(stock).filter((id) => stock[id] && hangar.some((h) => !fitProblem(h, id, stock, w.turn))).reduce((n, id) => n + stock[id], 0);
  if (spare) out.push({ who: 'ace', place: 'hangar', kind: 'todo', text: `${plural(spare, 'spare part')} in the armory, ready to fit.` });

  const ships = w.fleets.flatMap((f) => f.ships.map((_, i): W.ShipRef => ({ fleet: f.id, i })));
  const hurt = ships.filter((ship) => { const c = W.price(w, { kind: 'repair', ship }); return c !== null && c <= w.supplies; }).length;
  if (hurt) out.push({ who: 'engineer', place: 'shipyard', kind: 'todo', text: `${plural(hurt, 'ship')} can be repaired.` });
  if (W.fleetsAt(w, 'haven').length && !W.leader(w) && commandersOf('coalition').some((c) => W.commanderCost(w, c.id) <= w.supplies)) out.push({ who: 'engineer', place: 'shipyard', kind: 'todo', text: 'Your fleets have no commander.' });
  const cheapest = Math.min(...Object.keys(W.BUILD).map((typeId) => W.price(w, { kind: 'build', typeId }) ?? Infinity));
  if (cheapest <= w.supplies) out.push({ who: 'engineer', place: 'shipyard', kind: 'todo', text: `${plural(W.SLIPS - w.yard.length, 'slip')} free, and you can afford a ship.` });
  return out;
}

/** The bar's badge for a place: "!" for an alarm, else how many things there are to do. */
export function badgeFor(list: Notice[], place: WarPlace): { badge?: string; why?: string } {
  const mine = list.filter((n) => n.place === place && n.kind !== 'news');
  return mine.length ? { badge: mine.some((n) => n.kind === 'alarm') ? '!' : String(mine.length), why: mine.map((n) => n.text).join(' ') } : {};
}
