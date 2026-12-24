// What needs the player before the turn ends, and which place deals with it. The bridge lists it; the command bar counts it.
import { FLEET_SHIPS, commandersOf } from '@xw/fleet';
import { canLearnTalent, canPromote, fitProblem } from '@xw/engine';
import * as W from './rules';
import type { War } from './rules';

export type WarPlace = 'bridge' | 'map' | 'hangar' | 'pilots' | 'shipyard';
/** `alarm`: it can cost you something. `todo`: worth doing. `news`: only worth knowing, so the bar doesn't count it. */
export interface Notice { place: WarPlace; kind: 'alarm' | 'todo' | 'news'; text: string; /** The system to show on the map. */ at?: W.SystemId }

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function attention(w: War): Notice[] {
  if (w.result) return [];
  const out: Notice[] = [], name = (id: W.SystemId) => W.SYSTEMS[id].name;
  if (w.attack) out.push({ place: 'map', kind: 'alarm', at: w.attack, text: `Raiders are attacking ${name(w.attack)}. Answer them to end the turn.` });
  if (w.prison) out.push({ place: 'map', kind: 'alarm', at: w.prison.at, text: `${W.listed(W.held(w).map((p) => p.name))} held at ${name(w.prison.at)}. Free them by turn ${w.prison.until}.` });
  if (!w.attack && w.raiders?.next && w.systems.relay.owner === 'you') out.push({ place: 'map', kind: 'news', at: w.raiders.next, text: `Raiders are heading for ${name(w.raiders.next)}.` });
  if (w.attack) return out; // everything else waits until the raiders are answered

  const convoy = W.SYSTEM_IDS.find((id) => W.canFlyMission(w, id, 'convoy'));
  if (convoy) out.push({ place: 'map', kind: 'news', at: convoy, text: `A supply convoy is passing ${name(convoy)}. Raid it for supplies.` });
  const train = w.pilots.filter((p) => p.status === 'active' && (canPromote(p) || canLearnTalent(p))).length;
  if (train) out.push({ place: 'pilots', kind: 'todo', text: `${plural(train, 'pilot')} can train.` });
  const { hangar, stock } = w.squadron;
  const spare = Object.keys(stock).filter((id) => stock[id] && hangar.some((h) => !fitProblem(h, id, stock, w.turn))).reduce((n, id) => n + stock[id], 0);
  if (spare) out.push({ place: 'hangar', kind: 'todo', text: `${plural(spare, 'spare part')} in the armory, ready to fit.` });

  const home = w.fleet.at === 'haven';
  const hurt = w.fleet.ships.filter((_, ship) => { const c = W.price(w, { kind: 'repair', ship }); return c !== null && c <= w.supplies; }).length;
  if (hurt) out.push({ place: 'shipyard', kind: 'todo', text: `${plural(hurt, 'ship')} can be repaired.` });
  if (w.reserve.length && !home) out.push({ place: 'shipyard', kind: 'news', text: `${W.listed(w.reserve.map((x) => FLEET_SHIPS[x.typeId].name))} waiting at Haven for the fleet.` });
  if (home && !W.leader(w) && commandersOf('coalition').some((c) => W.commanderCost(w, c.id) <= w.supplies)) out.push({ place: 'shipyard', kind: 'todo', text: 'The fleet has no commander.' });
  const cheapest = Math.min(...Object.keys(W.BUILD).map((typeId) => W.price(w, { kind: 'build', typeId }) ?? Infinity));
  if (cheapest <= w.supplies) out.push({ place: 'shipyard', kind: 'todo', text: `${plural(W.SLIPS - w.yard.length, 'slip')} free, and you can afford a ship.` });
  return out;
}

/** The bar's badge for a place: "!" for an alarm, else how many things there are to do. */
export function badgeFor(list: Notice[], place: WarPlace): { badge?: string; why?: string } {
  const mine = list.filter((n) => n.place === place && n.kind !== 'news');
  return mine.length ? { badge: mine.some((n) => n.kind === 'alarm') ? '!' : String(mine.length), why: mine.map((n) => n.text).join(' ') } : {};
}
