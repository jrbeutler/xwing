// The bridge's controls (the room in bridge.ts, what people say in briefing.ts). On show is the whole room with the first thing to
// do, someone and what they have to say, the fleet through the window, or the log. `data-act` buttons are handled in warUi.ts.
import './shipyard.css';
import './map.css';
import './bridge.css';
import type { Voice } from './attention';
import type { BridgeView, Tag } from './bridge';
import { briefs, first, VOICE, type Brief, type Item } from './briefing';
import { fleetCard, fleetTag, leaderIcon, orderLabel } from './mapUi';
import * as W from './rules';
import type { War } from './rules';

const svg = (d: string, size: number) => `<svg class="ui-ic" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const icon = (who: Voice, size = 20) => (who === 'engineer' ? svg('<path d="M14.5 6.5a4.5 4.5 0 0 1 5.8-1.2l-3 3 1.4 1.4 3-3a4.5 4.5 0 0 1-6 5.8L8 20.2a2.2 2.2 0 0 1-3.2-3.2l7.7-7.7a4.5 4.5 0 0 1 2-2.8z" transform="translate(-1 0)"/>', size) : who === 'medic' ? svg('<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/>', size) : leaderIcon(who, size));
const act = (a: string, label: string, cls = '') => `<button class="${cls}" data-act="${a}">${label}</button>`;

const GO = { shipyard: 'Go to Ships', hangar: 'Go to Fighters', crew: 'Go to Crew', med: 'Go to the Med bay', map: 'Show me', bridge: '' };
const label = (x: Item) => (x.order ? orderLabel(x.order.kind!) : GO[x.place]);

/** Over each head: who they are, and how many things they have for you. */
export const tagsOf = (list: Brief[]): Tag[] => list.map((b) => ({
  who: b.who, cls: b.alarm ? 'bad' : b.count ? 'can' : '', html: `${icon(b.who, 16)}<b>${VOICE[b.who].name}</b>${b.count ? `<i>${b.alarm ? '!' : b.count}</i>` : ''}`,
  label: `${VOICE[b.who].name}${b.count ? `: ${b.items[0].text}` : ''}`,
}));

function room(w: War) {
  const list = briefs(w), top = first(list), left = W.LAST_TURN - w.turn + 1, rest = list.reduce((n, b) => n + b.count, 0) - 1;
  const say = top && top.item.kind !== 'news' ? `<button class="br-first${top.item.kind === 'alarm' ? ' bad' : ''}" data-act="item-${top.who}-${list.find((b) => b.who === top.who)!.items.indexOf(top.item)}">
      <span class="mp-who">${icon(top.who)}${VOICE[top.who].name}</span><b>${top.item.text}</b><em>${label(top.item)} ›</em></button>` : '<p class="br-first done"><b>Nothing is waiting.</b> End the turn on the star map when you are ready.</p>';
  const hint = w.turn === 1 && !w.log.length ? 'This is your crew. Tap anyone to hear what they need.' : rest > 0 ? `${rest} more ${rest === 1 ? 'thing' : 'things'} to do. Tap your crew.` : '';
  return { top: `<p class="mp-goal">Take <b>Blackreef</b> · ${left === 1 ? 'last turn' : `${left} turns left`}</p>`,
    under: `<div class="br-dock">${hint ? `<p class="br-hint">${hint}</p>` : ''}${say}<div class="br-row">${act('go-map', 'Open the star map', 'mp-main quiet')}${act('face-window', 'Fleet', 'mp-small quiet')}${act('face-log', 'Log', 'mp-small quiet')}</div></div>` };
}

function person(w: War, who: Voice) {
  const b = briefs(w).find((x) => x.who === who)!, [main, ...more] = b.items, i = (x: Item) => b.items.indexOf(x);
  return { top: '', under: `<div class="br-dock"><div class="sy-plate"><button data-act="prev" aria-label="Previous">‹</button><div><h1>${VOICE[who].name}</h1><p>${VOICE[who].job}</p></div><button data-act="next" aria-label="Next">›</button></div>
    <blockquote class="br-line${b.alarm ? ' bad' : ''}">${main ? main.text : b.line}</blockquote>
    ${more.length ? `<ul class="br-more">${more.map((x) => `<li><button class="${x.kind}" data-act="item-${who}-${i(x)}"><span>${x.text}</span><em>›</em></button></li>`).join('')}</ul>` : ''}
    <div class="br-row">${main ? act(`item-${who}-0`, label(main), 'mp-main') : ''}${act('room', 'Back to the bridge', main ? 'mp-small quiet' : 'mp-main quiet')}</div></div>` };
}

const tray = (title: string, sub: string, body: string) => `<section class="sy-tray" aria-label="${title}"><header><h2>${title}<small>${sub}</small></h2><button data-act="room" aria-label="Back to the bridge">×</button></header>${body}</section>`;
const line = (l: War['log'][number]) => `<li class="${l.good === undefined ? '' : l.good ? 'good' : 'bad'}"><small>Turn ${l.turn}</small> ${l.text}</li>`;

export function bridgePage(w: War, spot: BridgeView): string {
  const v = w.result ? { top: '', under: `<div class="br-dock br-end"><h2 class="war-end ${w.result}">${w.result === 'won' ? 'War won' : 'War lost'}</h2><p>${w.why}</p><p class="br-hint">${W.LEVELS[w.level].name} · turn ${w.turn}</p><div class="br-row">${act('new', 'Start a new war', 'mp-main')}</div></div>` }
    : spot === 'all' ? room(w)
    : spot === 'window' ? { top: '', under: tray(w.fleets.length > 1 ? 'Your fleets' : 'Your fleet', `${w.fleets.reduce((n, f) => n + f.ships.length, 0)} ships`, `<ul class="sy-cards">${w.fleets.map((f) => `<li class="sy-card br-fleet"><b>${fleetTag(w, f.id)}</b><small>At ${W.SYSTEMS[f.at].name}</small>${fleetCard(w, f)}</li>`).join('')}</ul>`) }
    : spot === 'log' ? { top: '', under: tray('War log', `${W.LEVELS[w.level].name} war`, w.log.length ? `<ul class="war-log mp-scroll br-log" tabindex="0">${[...w.log].reverse().map(line).join('')}</ul>` : '<p class="mp-note">Nothing has happened yet.</p>') }
    : person(w, spot);
  return `<div class="sy-ui mp-ui br-ui"><div class="sy-top">${v.top}</div><div class="sy-under">${v.under}</div></div>`;
}
