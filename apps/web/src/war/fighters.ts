// Forces, Fighters: fit out your fighters and buy more, one at a time (rules in rules.ts and the engine's hangar, the 3D view in
// flightline.ts). The fighter is the menu: its slots are wired to the hull, and one tap buys and fits. Nothing here takes a turn.
import './shipyard.css';
import './crew.css';
import './fighters.css';
import { SHIP_TYPES, UPGRADES, gearCost, loadoutCost, renameShip, requisitionLimit, type HangarShip, type SlotType } from '@xw/engine';
import { itemIcon, itemInfo } from '../upgradeIcons';
import { flightline, type Bolt, type Craft } from './flightline';
import * as W from './rules';
import type { War } from './rules';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
/** Slots on top of the hull stand above it on the screen; the rest hang beneath. */
const ON_TOP: SlotType[] = ['droid', 'sensor', 'gunner', 'turret', 'crew', 'modification'];
const HULLS = Object.keys(W.FIGHTERS);
const ROLE: Record<string, string> = { kestrel: 'The all-rounder: cannon and torpedo.', javelin: 'Quick and hard to hit, but fragile.', anvil: 'Slow and tough, with room for bombs.' };
const nthOf = (b: Bolt) => Number(b.slice(b.lastIndexOf('-') + 1)), slotOf = (b: Bolt) => b.slice(0, b.lastIndexOf('-')) as SlotType;

/** The last fighter looked at, so coming back finds it again. */
let picked = '';

export function openFighters(o: { get(): War; keep(w: War): void }) {
  const view = flightline(), ui = view.ui;
  let slot: Bolt | null = null, dir = 1, said = 0, naming = false;
  /** The hull being looked at among those for sale. */
  let trying = HULLS[0];

  const say = (text: string) => {
    const t = ui.querySelector<HTMLElement>('.sy-toast')!, mine = ++said;
    t.textContent = text; t.classList.add('on');
    setTimeout(() => { if (mine === said) ui.querySelector('.sy-toast')?.classList.remove('on'); }, 2200);
  };
  const keysOf = (w: War) => [...w.squadron.hangar.map((h) => h.id), 'buy'];
  const shipOf = (w: War) => w.squadron.hangar.find((h) => h.id === picked);
  /** Everything that goes in a kind of slot: what is sold, and anything else brought home. */
  const choices = (w: War, s: SlotType, hull: string) => [...new Set([...W.GEAR, ...w.squadron.armory])].filter((g) => UPGRADES[g]?.slot === s).sort((a, b) => gearCost(a, hull) - gearCost(b, hull));
  /** A hull's slots, leaving out any that nothing is made for. */
  const slotsOf = (w: War, hull: string): Bolt[] => {
    const n: Partial<Record<SlotType, number>> = {};
    return SHIP_TYPES[hull].slots.map((s) => `${s}-${n[s] = (n[s] ?? -1) + 1}` as Bolt).filter((b) => choices(w, slotOf(b), hull).length);
  };
  const fitted = (x: HangarShip, b: Bolt): string | undefined => W.inSlot(x, slotOf(b))[nthOf(b)];
  const craft = (w: War): Craft => {
    const x = shipOf(w);
    return x ? { key: x.id, hull: x.hull, gear: Object.fromEntries(slotsOf(w, x.hull).flatMap((b) => { const id = fitted(x, b); return id ? [[b, id]] : []; })) } : { key: `buy:${trying}`, hull: trying, gear: {} };
  };
  const room = (w: War, x: HangarShip) => requisitionLimit(x, w.turn) - loadoutCost(x);

  const chip = (w: War, x: HangarShip, b: Bolt) => {
    const id = fitted(x, b), s = slotOf(b), open = id ? [] : choices(w, s, x.hull).filter((g) => !W.gearPlan(w, x.id, s, nthOf(b), g).why), can = open.length > 0, spare = open.some((g) => w.squadron.stock[g]);
    return `<button class="sy-chip${id ? ' filled' : ''}${can ? ' can' : ''}" data-slot="${b}">${id ? `<em class="cr-ic">${itemIcon(id, 24)}</em>` : '<i aria-hidden="true">+</i>'}<span><small>${s === 'modification' ? 'Mod' : itemInfo(choices(w, s, x.hull)[0]).slotLabel}</small><b>${id ? esc(itemInfo(id).name) : spare ? '<mark>Spare ready</mark>' : 'Empty'}</b></span></button>`;
  };
  const tray = (title: string, note: string, cards: string[], close: boolean) =>
    `<section class="sy-tray" aria-label="${title}"><header><h2>${title} <small>${note}</small></h2>${close ? '<button data-act="shut" aria-label="Back to the fighter">×</button>' : ''}</header><ul class="sy-cards">${cards.join('')}</ul></section>`;
  const num = (n: number, what: string, more = 0) => `<em class="${more ? 'up' : ''}">${n + more}<small>${what}</small></em>`;
  const stats = (hull: string, ups: string[] = []) => {
    const t = SHIP_TYPES[hull], plus = (k: 'hull' | 'shields') => ups.reduce((n, u) => n + (UPGRADES[u]?.stats?.[k] ?? 0), 0);
    return num(t.hull, 'hull', plus('hull')) + num(t.shields, 'shields', plus('shields')) + num(t.agility, 'agility');
  };

  function gearCards(w: War, x: HangarShip, b: Bolt) {
    const s = slotOf(b), on = fitted(x, b), free = room(w, x) + (on ? gearCost(on, x.hull) : 0);
    return choices(w, s, x.hull).map((g) => {
      const u = UPGRADES[g], mine = g === on, p = W.gearPlan(w, x.id, s, nthOf(b), g), pts = gearCost(g, x.hull), spare = w.squadron.stock[g] ?? 0;
      const label = mine ? 'Take off' : w.result ? 'The war is over' : x.upgrades.includes(g) ? 'On this fighter' : pts > free ? `${count(pts, 'point')} · ${free} free` : p.why ? (W.waitsFor(w) ? 'Stores are closed' : p.why) : p.cost ? `Buy and fit · ${p.cost}` : 'Fit · free';
      return `<li class="sy-card${mine ? ' on' : ''}"><div class="sy-art">${itemIcon(g, 40)}<span class="fl-pts">${count(pts, 'point')}${u.charges ? ` · ${u.charges} ${u.charges === 1 ? 'use' : 'uses'}` : ''}${spare ? ` · ${spare} spare` : ''}</span></div><b>${esc(u.name)}</b><p>${esc(u.text ?? '')}</p><button data-act="${mine ? 'off' : `fit-${g}`}" ${(mine ? !!w.result : !!p.why) ? 'disabled' : ''}>${label}</button></li>`;
    });
  }

  const strip = (w: War) => `<nav class="cr-faces fl-strip" aria-label="Fighters">${w.squadron.hangar.map((h) => {
    const n = h.upgrades.length;
    return `<button data-who="${h.id}" aria-label="${esc(h.name)}" ${h.id === picked ? 'aria-current="true"' : ''}>${itemIcon(`ship:${h.hull}`, 28)}<small aria-hidden="true">${'<b></b>'.repeat(n)}</small></button>`;
  }).join('')}<button data-who="buy" class="cr-add" aria-label="Buy a fighter" ${picked === 'buy' ? 'aria-current="true"' : ''}>+</button></nav>`;

  function draw() {
    const w = o.get(), keys = keysOf(w);
    if (!keys.includes(picked)) { picked = keys[0]; slot = null; }
    const x = shipOf(w), fresh = ui.dataset.open !== `${picked}/${slot}`, was = ui.querySelector('.sy-cards')?.scrollLeft ?? 0, along = ui.querySelector('.cr-faces')?.scrollLeft;
    let top = '', under = '', plate = '';
    if (x && slot) {
      const on = fitted(x, slot), free = room(w, x);
      under = tray(itemInfo(choices(w, slotOf(slot), x.hull)[0]).slotLabel, `${count(free, 'gear point')} free${on ? `, ${free + gearCost(on, x.hull)} with this one off` : ''}`, gearCards(w, x, slot), true);
    } else if (x) {
      const all = slotsOf(w, x.hull), up = all.filter((b) => ON_TOP.includes(slotOf(b))), low = all.filter((b) => !up.includes(b)), many = Math.max(up.length, low.length) > 3 ? ' fl-many' : '';
      const row = (bs: Bolt[]) => `<div class="sy-chips${many}">${bs.map((b) => chip(w, x, b)).join('')}</div>`;
      top = row(up); under = row(low);
      const used = loadoutCost(x), of = requisitionLimit(x, w.turn), later = w.turn < 10 ? ' More from turn 10.' : '';
      plate = `<div class="sy-plate"><button data-act="prev" aria-label="Previous">‹</button><div>${naming ? `<input class="fl-name" maxlength="24" value="${esc(x.name)}" aria-label="Name this fighter">` : `<h1><button data-act="name" aria-label="Rename ${esc(x.name)}">${esc(x.name)}<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M4 20l1-5L16 4l4 4L9 19z"/></svg></button></h1>`}
        <div class="fl-stats">${stats(x.hull, x.upgrades)}</div><button class="cr-xp fl-used${used >= of ? ' done' : ''}" data-act="points" data-say="A fighter carries ${of} points of gear for now.${later}"><i style="width:${Math.min(100, (100 * used) / of)}%"></i><span>${used} of ${of} gear points</span></button></div><button data-act="next" aria-label="Next">›</button></div>`;
    } else {
      const n = w.squadron.hangar.length, why = w.result ? 'The war is over' : n >= W.MAX_FIGHTERS ? 'The hangar is full' : W.waitsFor(w) ? `Waiting until ${W.waitsFor(w)}` : '';
      under = tray('Buy a fighter', why || `${n} of ${W.MAX_FIGHTERS} in the hangar`, HULLS.map((h) => {
        const c = W.price(w, { kind: 'fighter', hull: h }), have = w.squadron.hangar.filter((y) => y.hull === h).length;
        return `<li class="sy-card" data-hull="${h}"><div class="sy-art">${stats(h)}</div><b>${SHIP_TYPES[h].name}</b><p>${ROLE[h]} ${count(slotsOf(w, h).length, 'slot')}, ${have} in the hangar.</p><button data-act="buy-${h}" ${c === null || c > w.supplies ? 'disabled' : ''}>${c === null ? 'Not now' : c > w.supplies ? `${c} supplies · ${c - w.supplies} short` : `Buy · ${c}`}</button></li>`;
      }), false);
    }
    ui.innerHTML = `<div class="sy-top">${top}</div><div class="sy-under${fresh ? ' fresh' : ''}"><p class="sy-toast${plate ? '' : ' in'}" role="status"></p>${under}${plate}${slot ? '' : strip(w)}</div>`;
    ui.dataset.open = `${picked}/${slot}`;
    if (!fresh) ui.querySelector('.sy-cards')?.scrollTo({ left: was });
    const row = ui.querySelector<HTMLElement>('.cr-faces'), here = row?.querySelector<HTMLElement>('[aria-current]');
    if (row && here) { if (along !== undefined) row.scrollLeft = along; row.scrollTo({ left: here.offsetLeft - (row.clientWidth - here.offsetWidth) / 2, behavior: along === undefined ? 'auto' : 'smooth' }); }
    view.show(craft(w), slot, dir);

    ui.querySelectorAll<HTMLButtonElement>('[data-slot]').forEach((b) => { b.onclick = () => {
      const now = o.get(), k = b.dataset.slot as Bolt, y = shipOf(now)!;
      // Of two alike, the first empty one is filled first.
      slot = `${slotOf(k)}-${Math.min(nthOf(k), W.inSlot(y, slotOf(k)).length)}` as Bolt;
      draw(); ui.querySelector<HTMLElement>('[data-act=shut]')?.focus({ preventScroll: true });
    }; });
    ui.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((b) => { b.onclick = () => (b.dataset.say ? say(b.dataset.say) : act(b.dataset.act!)); });
    ui.querySelectorAll<HTMLButtonElement>('[data-who]').forEach((b) => { b.onclick = () => go(b.dataset.who!); });
    // The one on the pad is the card in front, or the one pointed at.
    const sale = Array.from(ui.querySelectorAll<HTMLElement>('[data-hull]')), list = sale[0]?.parentElement;
    if (list) {
      const mark = () => sale.forEach((c) => c.classList.toggle('try', c.dataset.hull === trying));
      const look = (h: string) => { if (h === trying || picked !== 'buy') return; dir = HULLS.indexOf(h) > HULLS.indexOf(trying) ? 1 : -1; trying = h; mark(); view.show(craft(o.get()), null, dir); };
      mark();
      sale.forEach((c) => { c.onclick = () => look(c.dataset.hull!); });
      let wait = 0;
      list.onscroll = () => { clearTimeout(wait); wait = window.setTimeout(() => {
        const far = list.scrollWidth - list.clientWidth;
        if (list.isConnected && far > 40) look(HULLS[Math.round((list.scrollLeft / far) * (HULLS.length - 1))]);
      }, 110); };
    }
    const name = ui.querySelector<HTMLInputElement>('.fl-name');
    if (name) {
      let off = false;
      const done = (save: boolean) => { if (off) return; off = true; naming = false; const now = o.get(); if (save && name.value.trim() && name.value.trim() !== x!.name) o.keep({ ...now, squadron: { ...now.squadron, hangar: renameShip(now.squadron.hangar, x!.id, name.value) } }); if (view.root.isConnected) draw(); };
      name.onblur = () => done(true);
      name.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') done(true); else if (e.key === 'Escape') done(false); };
      name.focus(); name.select();
    }
    const p = ui.querySelector<HTMLElement>('.sy-plate');
    if (p) { let x0: number | null = null; p.onpointerdown = (e) => { x0 = e.clientX; }; p.onpointerup = (e) => { const d = x0 === null ? 0 : e.clientX - x0; x0 = null; if (!naming && Math.abs(d) > 40) step(d < 0 ? 1 : -1); }; }
  }
  const go = (key: string) => { if (key === picked) return; const keys = keysOf(o.get()); dir = keys.indexOf(key) > keys.indexOf(picked) ? 1 : -1; picked = key; slot = null; draw(); };
  const step = (d: number) => { const keys = keysOf(o.get()); picked = keys[(keys.indexOf(picked) + d + keys.length) % keys.length]; dir = d; slot = null; draw(); };

  function act(a: string) {
    if (a === 'prev' || a === 'next') return step(a === 'next' ? 1 : -1);
    if (a === 'name') { naming = true; return draw(); }
    if (a === 'shut') { const was = slot; slot = null; draw(); ui.querySelector<HTMLElement>(`[data-slot="${was}"]`)?.focus({ preventScroll: true }); return; }
    const w = o.get(), id = a.slice(a.indexOf('-') + 1);
    let n = w, text = '';
    if (a.startsWith('fit-')) { n = W.outfit(w, picked, slotOf(slot!), nthOf(slot!), id); text = `${UPGRADES[id].name} fitted`; }
    else if (a === 'off') { n = W.outfit(w, picked, slotOf(slot!), nthOf(slot!), null); text = 'Back in the armory'; }
    else if (a.startsWith('buy-')) n = W.buy(w, { kind: 'fighter', hull: id });
    if (n === w) return;
    o.keep(n);
    if (a.startsWith('buy-')) {
      const x = n.squadron.hangar[n.squadron.hangar.length - 1];
      if (trying !== id) { trying = id; view.show(craft(w), null, 1); }
      view.claim(x.id);
      picked = x.id; text = `${x.name} is yours`;
    }
    draw();
    const spent = w.supplies - n.supplies;
    say(`${text}${spent ? ` · ${spent} ${spent === 1 ? 'supply' : 'supplies'}` : ''}`);
    navigator.vibrate?.(15);
  }
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && slot) act('shut');
    else if (!slot && !naming && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) step(e.key === 'ArrowRight' ? 1 : -1);
  };
  addEventListener('keydown', key);
  view.onFlick = step;
  delete ui.dataset.open;
  draw();
  view.open();
  return { close: () => { removeEventListener('keydown', key); view.close(); } };
}
