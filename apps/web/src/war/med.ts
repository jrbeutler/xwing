// Forces, Med bay: who is in bed, who should be, and who is gone (rules in rules.ts, the 3D view in ward.ts).
// Treating someone takes no order; they are away until they are well.
import './shipyard.css';
import './crew.css';
import './med.css';
import { PORTRAITS_BY_SEX, portraitOf, type RosterPilot } from '@xw/engine';
import { MAX_DOWNS, WOMEN } from '@xw/ground';
import { portraitImg } from '../portraits';
import { soldierFace } from '../soldierFaces';
import { skinOf, soldierSkin } from './pilotLooks';
import * as W from './rules';
import type { SystemId, War } from './rules';
import { atRisk, BEDS, canFight, roleName, type Soldier } from './soldiers';
import { ward, type Patient, type WardView } from './ward';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
type InBed = { id: string; name: string; back: number; pilot?: RosterPilot; soldier?: Soldier };

/** Which bed each one has, by id, so nobody changes beds when another comes or goes. */
let beds: (string | null)[] = [];

/** `map`: show a world on the map. */
export function openMed(o: { get(): War; keep(w: War): void; map(at: SystemId): void }) {
  const view = ward(), ui = view.ui;
  let look: WardView = 'all', said = 0;

  const say = (text: string) => {
    const t = ui.querySelector<HTMLElement>('.sy-toast')!, mine = ++said;
    t.textContent = text; t.classList.add('on');
    setTimeout(() => { if (mine === said) ui.querySelector('.sy-toast')?.classList.remove('on'); }, 2400);
  };
  /** The beds as they stand; more than three when a whole flight was shot down. */
  function settle(w: War): (InBed | null)[] {
    const b = W.inBed(w), all: InBed[] = [...b.pilots.map((p) => ({ id: p.id, name: p.name, back: p.injuredUntil!, pilot: p })), ...b.soldiers.map((x) => ({ id: x.id, name: x.name, back: x.bed!, soldier: x }))];
    beds = Array.from({ length: Math.max(BEDS, beds.length) }, (_, i) => (all.some((x) => x.id === beds[i]) ? beds[i] : null));
    for (const x of all) if (!beds.includes(x.id)) { const i = beds.indexOf(null); if (i < 0) beds.push(x.id); else beds[i] = x.id; }
    while (beds.length > BEDS && beds[beds.length - 1] === null) beds.pop();
    return beds.map((id) => all.find((x) => x.id === id) ?? null);
  }
  const patient = (w: War, x: InBed | null): Patient | null => x && {
    key: x.id, turns: x.back - w.turn, cls: x.soldier?.cls,
    female: x.pilot ? PORTRAITS_BY_SEX.female.includes(portraitOf(x.pilot)) : WOMEN.includes(x.name.split(' ')[0]), skin: x.pilot ? skinOf(portraitOf(x.pilot)) : soldierSkin(x.name), face: x.pilot && portraitOf(x.pilot),
  };
  const face = (x: InBed, size: number) => (x.pilot ? portraitImg(x.pilot, size) : soldierFace(x.soldier!, size));
  const downs = (x: Soldier) => `<span class="md-downs" role="img" aria-label="Down ${x.downs} of ${MAX_DOWNS}">${Array.from({ length: MAX_DOWNS }, (_, i) => `<i class="${i < x.downs ? 'hit' : ''}"></i>`).join('')}</span>`;
  const row = (img: string, name: string, sub: string, foot: string, cls = '') => `<li class="sy-card md-card ${cls}"><div class="md-who">${img}<div><b>${esc(name)}</b><small>${sub}</small></div></div>${foot}</li>`;
  const tray = (title: string, note: string, side: string, cards: string[]) => `<section class="sy-tray" aria-label="${title}"><header><h2>${title} <small>${note}</small></h2>${side}</header>${cards.length ? `<ul class="sy-cards">${cards.join('')}</ul>` : ''}</section>`;

  function everyone(w: War, list: (InBed | null)[]) {
    const free = W.freeBeds(w), worn = w.soldiers.filter((x) => canFight(x) && x.downs).sort((a, b) => b.downs - a.downs), fit = w.soldiers.filter(canFight).length, gone = w.pilots.filter((p) => p.status !== 'active').length + w.soldiers.filter((x) => x.dead).length;
    // With more hurt than there are beds, several have to leave before one is free.
    const backs = list.flatMap((x) => (x ? [x.back] : [])).sort((a, b) => a - b), next = backs[Math.max(0, backs.length - BEDS)];
    const wall = gone ? `<button class="md-more" data-act="wall">Fallen and missing · ${gone}</button>` : '';
    const charts = list.map((x, i) => `<button class="md-chart${x ? ' on' : ''}" data-bed="${i}" aria-label="${x ? `${esc(x.name)}, back on turn ${x.back}` : 'Free bed'}">${x ? `${face(x, 38)}<b>${esc(x.name.split(' ')[0])}</b><small>Back turn ${x.back}</small>` : '<b>Free</b>'}</button>`).join('');
    const why = (x: Soldier) => (W.canTreat(w, x.id) ? '' : w.result ? 'The war is over' : w.attack ? 'Answer the raiders first' : w.chain ? 'Win the skies first' : `No bed until turn ${next}`);
    const cards = worn.map((x) => row(soldierFace(x, 46, 'injured'), x.name, roleName(x), `<p class="md-state${atRisk(x) ? ' cr-warn' : ''}">${downs(x)}${atRisk(x) ? 'Once more kills them' : `Down ${x.downs} of ${MAX_DOWNS}`}</p><button data-act="treat-${x.id}" ${why(x) ? 'disabled' : ''}>${why(x) || `Treat · ${count(x.downs, 'turn')}`}</button>`, atRisk(x) ? 'md-risk' : ''));
    return { charts, top: `<div class="md-head"><h1>Med bay</h1><p>${free ? `${free} of ${BEDS} beds free` : 'Every bed is taken'} · ${count(fit, 'soldier')} on duty</p></div>`,
      under: tray(worn.length ? 'Needs treatment' : list.some(Boolean) ? 'Nobody is waiting' : 'Everyone is fit', worn.length ? 'The third time down kills. Treatment clears the count.' : 'Soldiers who go down in battle can be treated here.', wall, cards) };
  }
  function bedside(w: War, list: (InBed | null)[], i: number) {
    const x = list[i]!, left = x.back - w.turn, all = x.soldier ? Math.max(x.soldier.downs, left) : Math.max(2, left), many = list.filter(Boolean).length > 1;
    const nav = (a: string, label: string, sign: string) => (many ? `<button data-act="${a}" aria-label="${label}">${sign}</button>` : '');
    return { charts: '', top: '', under: `<div class="sy-plate">${nav('prev', 'Previous', '‹')}<div><h1>${esc(x.name)}</h1><p>${x.soldier ? `${roleName(x.soldier)} · went down ${x.soldier.downs === 1 ? 'once' : x.soldier.downs === 2 ? 'twice' : `${x.soldier.downs} times`}` : 'Pilot · shot down and picked up'}</p>
      <div class="md-time" role="img" aria-label="${count(left, 'turn')} to go">${Array.from({ length: all }, (_, k) => `<i class="${k < all - left ? 'done' : k === all - left ? 'now' : ''}"></i>`).join('')}</div><p class="md-back">Back on <b>turn ${x.back}</b>, ${x.soldier ? 'with the count cleared' : 'fit to fly'}</p></div>${nav('next', 'Next', '›')}</div>
      <div class="md-go"><button class="md-more" data-act="all">All beds</button>${x.soldier && W.canDischarge(w, x.id) ? '<button class="md-more" data-act="up">Put back on duty</button>' : ''}</div>` };
  }
  function wall(w: War) {
    const pilots = w.pilots.filter((p) => p.status !== 'active'), rec = (x: { kills: number; missions: number }) => `${count(x.kills, 'kill')} · ${count(x.missions, 'mission')}`;
    const held = pilots.filter((p) => p.status === 'captured'), cards = [
      ...held.map((p) => row(portraitImg(p, 46), p.name, `Pilot · ${rec(p)}`, w.prison ? `<p class="md-state cr-warn">Held at ${W.SYSTEMS[w.prison.at].name} until turn ${w.prison.until}</p><button data-act="map">See on the map</button>` : '<p class="md-state">Captured</p>', 'md-risk')),
      ...w.soldiers.filter((x) => x.dead).map((x) => row(soldierFace(x, 46, 'lost'), x.name, `${roleName(x)} · ${rec(x)}`, '<p class="md-state">Killed in action</p>')),
      ...pilots.filter((p) => p.status !== 'captured').map((p) => row(portraitImg(p, 46), p.name, `Pilot · ${rec(p)}`, '<p class="md-state">Did not come back</p>'))];
    return { charts: '', top: '', under: tray('Fallen and missing', held.length ? 'The missing can still be brought home' : 'Gone, and not forgotten', '<button data-act="all" aria-label="Back to the beds">×</button>', cards) };
  }

  function draw(comer?: string) {
    const w = o.get(), list = settle(w);
    if (typeof look === 'number' && !list[look]) look = 'all';
    const v = look === 'all' ? everyone(w, list) : look === 'wall' ? wall(w) : bedside(w, list, look);
    const fresh = ui.dataset.open !== String(look), along = ui.querySelector('.sy-cards')?.scrollLeft ?? 0;
    ui.innerHTML = `<div class="md-charts${list.length > BEDS ? ' many' : ''}">${v.charts}</div><div class="sy-top">${v.top}</div><div class="sy-under${fresh ? ' fresh' : ''}${look === 'all' ? ' md-all' : ''}"><p class="sy-toast in" role="status"></p>${v.under}</div>`;
    ui.dataset.open = String(look);
    if (!fresh) ui.querySelector('.sy-cards')?.scrollTo({ left: along });
    const people = list.map((x) => patient(w, x)), lost = [...w.soldiers.filter((x) => x.dead).map((x) => x.name), ...w.pilots.filter((p) => p.status === 'lost').map((p) => p.name)];
    const at = comer ? beds.indexOf(comer) : -1;
    if (at >= 0) view.admit(at, people[at]!, people); else view.show(people, look, lost);
    ui.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((b) => { b.onclick = () => act(b.dataset.act!); });
    ui.querySelectorAll<HTMLButtonElement>('[data-bed]').forEach((b) => { b.onclick = () => bed(Number(b.dataset.bed)); });
  }
  const turn = (to: WardView) => { look = to; draw(); };
  function bed(i: number) {
    if (look === 'wall' || look === i) return;
    if (beds[i]) return turn(i);
    if (look !== 'all') return turn('all');
    say(o.get().soldiers.some((x) => W.canTreat(o.get(), x.id)) ? 'Choose who to treat below' : 'Nobody needs this bed now');
  }
  const step = (d: number) => { if (typeof look !== 'number') return; let i = look; do i = (i + d + beds.length) % beds.length; while (!beds[i]); if (i !== look) turn(i); };

  function act(a: string) {
    const w = o.get();
    if (a === 'prev' || a === 'next') return step(a === 'next' ? 1 : -1);
    if (a === 'all' || a === 'wall') return turn(a);
    if (a === 'map') return w.prison ? o.map(w.prison.at) : undefined;
    const id = a === 'up' ? beds[look as number]! : a.slice(6), n = a === 'up' ? W.discharge(w, id) : W.treat(w, id);
    if (n === w) return;
    o.keep(n);
    const x = n.soldiers.find((y) => y.id === id)!;
    if (a === 'up') look = 'all';
    draw(a === 'up' ? undefined : id);
    say(a === 'up' ? `${x.name} is back on duty` : `${x.name} will be back on turn ${x.bed}`);
    navigator.vibrate?.(15);
  }
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && look !== 'all') turn('all');
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') step(e.key === 'ArrowRight' ? 1 : -1);
  };
  addEventListener('keydown', key);
  view.onFlick = step; view.onBed = bed;
  delete ui.dataset.open;
  draw();
  view.open();
  return { close: () => { removeEventListener('keydown', key); view.close(); } };
}
