// What each person on the bridge has to say: their best order this turn and whatever else is theirs to report. It sorts
// advice.ts and attention.ts by who says it, and decides nothing itself.
import { advise, type Advice } from './advice';
import { attention, type Notice, type Voice, type WarPlace } from './attention';
import * as W from './rules';
import type { SystemId, War } from './rules';

export const VOICES: Voice[] = ['admiral', 'ace', 'general', 'engineer', 'medic'];
export const VOICE: Record<Voice, { name: string; job: string }> = {
  admiral: { name: 'Admiral', job: 'Commands your fleets' }, ace: { name: 'Ace', job: 'Leads the fighters' }, general: { name: 'General', job: 'Leads the soldiers' },
  engineer: { name: 'Engineer', job: 'Builds and repairs ships' }, medic: { name: 'Medic', job: 'Runs the med bay' },
};
/** One thing to do, and where. `order`: one of the turn's best orders. `news` can wait for ever. */
export interface Item { text: string; kind: Notice['kind']; place: WarPlace; at?: SystemId; order?: Advice }
/** `line`: what they say when there is nothing to do. */
export interface Brief { who: Voice; line: string; items: Item[]; alarm: boolean; /** How many things are worth doing. */ count: number }

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
function idle(w: War, who: Voice, advice: Advice[]): string {
  if (who === 'engineer') return w.yard.length ? `${plural(w.yard.length, 'ship')} on the slips, and nothing else I can do with ${w.supplies} supplies.` : `The yard is quiet. ${w.supplies} supplies won't buy a ship.`;
  if (who === 'medic') {
    const b = W.inBed(w), hurt = b.soldiers.length + b.pilots.length;
    return `${hurt ? `${plural(hurt, 'patient')} recovering.` : 'Nobody is hurt.'}${W.freeBeds(w) ? '' : ' Every bed is taken.'}`;
  }
  return advice.find((a) => a.leader === who)!.text;
}

export function briefs(w: War): Brief[] {
  const notes = attention(w), advice = advise(w), rank = { alarm: 0, todo: 1, news: 2 };
  return VOICES.map((who) => {
    const order = W.waitsFor(w) ? undefined : advice.find((a) => a.leader === who && a.at);
    // An order says the same as the notice about its world, unless that is an alarm.
    const mine: Item[] = notes.filter((n) => n.who === who && !(order && n.place === 'map' && n.at === order.at && n.kind !== 'alarm'));
    const items = [...(order ? [{ text: order.text, kind: 'todo' as const, place: 'map' as const, at: order.at, order }] : []), ...mine].sort((a, b) => rank[a.kind] - rank[b.kind]);
    return { who, items, line: idle(w, who, advice), alarm: items.some((x) => x.kind === 'alarm'), count: items.filter((x) => x.kind !== 'news').length };
  });
}

/** The one thing to do first: an alarm, then the orders in the order they are best given, then the rest. */
export function first(list: Brief[]): { who: Voice; item: Item } | null {
  const all = list.flatMap((b) => b.items.map((item) => ({ who: b.who, item }))), turn: Voice[] = ['general', 'ace', 'admiral', 'medic', 'engineer'];
  const worth = (x: { who: Voice; item: Item }) => (x.item.kind === 'alarm' ? 0 : x.item.order ? 10 : x.item.kind === 'todo' ? 20 : 30) + turn.indexOf(x.who);
  return all.sort((a, b) => worth(a) - worth(b))[0] ?? null;
}
