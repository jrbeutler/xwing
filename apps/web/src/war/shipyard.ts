// Forces, Ships: refit and repair your capital ships, choose a commander, build and recruit (rules in rules.ts, the
// 3D view in dock.ts). The ship is the menu: its slots are buttons wired to the hull, and cards come up from below. Nothing here takes a turn; every change is saved into the war as it is made.
import './shipyard.css';
import { COMMANDERS, FLEET_SHIPS, FLEET_UPGRADES, SQUADRONS, commandersOf, slotsOf, upgradesFor, type FleetUpgradeSlot } from '@xw/fleet';
import { SLOT_NAME, gearBadge, gearIcon, gearName } from '../fleet/gearIcons';
import { dock, type Berth, type Mount } from './dock';
import * as W from './rules';
import type { ShipRef, War } from './rules';

export const hullPips = (n: number, of: number) => `<i class="war-pips" title="Hull ${n} of ${of}">${'<u class="f"></u>'.repeat(n)}${'<u></u>'.repeat(of - n)}</i>`;
/** The capital ships' names, numbered where there are several of a kind. */
export const shipNames = (w: War) => (ref: ShipRef) => {
  const x = W.shipAt(w, ref)!, name = FLEET_SHIPS[x.typeId].name;
  return w.fleets.flatMap((f) => f.ships).filter((y) => y.typeId === x.typeId).length > 1 ? `${name} ${x.no}` : name;
};
const refOf = (key: string): ShipRef | null => { const m = /^fleet-(\d+)-(\d+)$/.exec(key); return m ? { fleet: Number(m[1]), i: Number(m[2]) } : null; };

/** The slots above the ship and below it (beside it on a wide screen). */
const ABOVE: Mount[] = ['commander', 'officer', 'hangar'], BELOW: Mount[] = ['gunnery', 'weapon', 'systems'];

/** Your capital ships, one at a time: turn it by hand, tap a slot, fit something. */
export function openShipyard(o: { get(): War; keep(w: War): void }) {
  const view = dock(), ui = view.ui;
  const now = o.get(), docked = W.fleetsAt(now, 'haven')[0];
  let picked = docked ? `fleet-${docked.id}-0` : now.fleets.length ? `fleet-${now.fleets[0].id}-0` : 'build';
  /** The slot whose upgrades are on show. */
  let slot: Mount | null = null;
  let said = 0;

  /** Everything there is to swipe through; recruiting has no berth of its own, so it shows the whole dock. */
  const stops = (w: War): Berth[] => [
    ...w.fleets.flatMap((f) => f.ships.map((x, i) => ({ key: `fleet-${f.id}-${i}`, typeId: x.typeId, gear: { ...(x.commander ? { commander: x.commander } : {}), ...Object.fromEntries((x.upgrades ?? []).map((u) => [FLEET_UPGRADES[u].slot, u])) } }))),
    ...w.yard.map((b, i) => ({ key: `slip-${i}`, typeId: b.typeId, built: Math.max(0.12, Math.min(1, 1 - (b.ready - w.turn) / W.BUILD[b.typeId].turns)) })),
    ...(w.yard.length < W.SLIPS ? [{ key: 'build', typeId: null }] : []),
  ];

  const say = (text: string) => {
    const t = ui.querySelector<HTMLElement>('.sy-toast')!, mine = ++said;
    t.textContent = text; t.classList.add('on');
    setTimeout(() => { if (mine === said) ui.querySelector('.sy-toast')?.classList.remove('on'); }, 2200);
  };
  /** Why a slot can't be changed now, or null. */
  const shut = (w: War, ref: ShipRef, k: Mount) => {
    if (w.result) return 'The war is over.';
    if (w.attack) return 'The dock is closed until the raiders are answered.';
    if (!W.inDock(w, ref)) return `This ship is at ${W.SYSTEMS[W.fleetOf(w, ref.fleet)!.at].name}. Bring it home to Haven to refit it.`;
    return k === 'commander' && W.leaderAway(w) ? `${COMMANDERS[W.leader(w)!].name} is away with another fleet.` : null;
  };
  const choices = (w: War, ref: ShipRef, k: Mount) => (k === 'commander'
    ? commandersOf('coalition').map((c) => ({ id: c.id, name: c.name, text: c.text, cost: W.commanderCost(w, c.id) }))
    : upgradesFor(W.shipAt(w, ref)!.typeId).filter((u) => u.slot === k).map((u) => ({ id: u.id, name: u.name, text: u.text, cost: W.refitCost(w, u.id) })));

  const chip = (w: War, ref: ShipRef, k: Mount, id: string | undefined) => {
    const why = shut(w, ref, k), can = !id && !why && !(k === 'commander' && W.leader(w)) && choices(w, ref, k).some((c) => c.cost <= w.supplies);
    return `<button class="sy-chip${id ? ' filled' : ''}${can ? ' can' : ''}${why ? ' shut' : ''}" data-slot="${k}">${id ? gearBadge(id) : '<i aria-hidden="true">+</i>'}<span><small>${SLOT_NAME[k]}</small><b>${id ? gearName(id) : 'Empty'}</b></span></button>`;
  };
  /** One card in the tray. */
  const card = (art: string, name: string, text: string, act: string, label: string, off = false, on = false) =>
    `<li class="sy-card${on ? ' on' : ''}"><div class="sy-art">${art}</div><b>${name}</b><p>${text}</p><button data-act="${act}" ${off ? 'disabled' : ''}>${label}</button></li>`;
  const priced = (w: War, c: number | null, verb: string) => (c === null ? 'Not now' : c > w.supplies ? `${c} supplies · ${c - w.supplies} short` : c ? `${verb} · ${c}` : `${verb} · free`);
  const tray = (title: string, cards: string, close = false, note = '') =>
    `<section class="sy-tray" aria-label="${title}">${close ? `<header><h2>${title}${note ? ` <small>${note}</small>` : ''}</h2><button data-act="shut" aria-label="Back to the ship">×</button></header>` : ''}<ul class="sy-cards">${cards}</ul></section>`;

  function draw() {
    const w = o.get(), berths = stops(w), keys = [...berths.map((b) => b.key), 'recruit'];
    if (!keys.includes(picked)) { picked = keys[0]; slot = null; }
    const at = keys.indexOf(picked), ref = refOf(picked), x = ref && W.shipAt(w, ref);
    const cards = ui.querySelector('.sy-cards'), scroll = cards?.scrollLeft ?? 0, fresh = ui.dataset.open !== `${picked}/${slot}`;
    let top = '', under = '', title = '', sub = '', body = '';
    if (ref && x) {
      const def = FLEET_SHIPS[x.typeId], has = slotsOf(x.typeId), hull = W.fullHull(x), fix = W.price(w, { kind: 'repair', ship: ref }), f = W.fleetOf(w, ref.fleet)!;
      const fitted = (k: Mount) => (k === 'commander' ? x.commander : (x.upgrades ?? []).find((u) => FLEET_UPGRADES[u].slot === k));
      if (slot) {
        const id = fitted(slot);
        under = tray(SLOT_NAME[slot], choices(w, ref, slot).map((c) => card(gearIcon(c.id, 40), c.name, c.text, c.id === id ? 'off' : `fit-${c.id}`, c.id === id ? (slot === 'commander' ? 'Send ashore' : 'Take off') : priced(w, c.cost, slot === 'commander' ? 'Bring aboard' : 'Fit'), c.id !== id && c.cost > w.supplies, c.id === id)).join(''), true,
          slot === 'commander' ? 'One leads, in battles their ship is in' : '');
      } else {
        const row = (ks: Mount[]) => `<div class="sy-chips">${ks.filter((k) => k === 'commander' || has.includes(k)).map((k) => chip(w, ref, k, fitted(k))).join('')}</div>`;
        top = row(ABOVE); under = row(BELOW);
        title = shipNames(w)(ref); sub = `${def.role} · ${W.fleetName(f.id)}${f.at === 'haven' ? '' : `, at ${W.SYSTEMS[f.at].name}`}`;
        body = `<div class="sy-hull">${hullPips(hull - x.damage, hull)} <span>${hull - x.damage} of ${hull} hull</span>${fix !== null ? `<button data-act="repair" ${fix > w.supplies ? 'disabled' : ''}>Repair 1 · ${fix}</button>` : ''}</div>`;
      }
    } else if (picked === 'build') {
      title = 'Empty slip'; sub = `${W.SLIPS - w.yard.length} of ${W.SLIPS} slips free`;
      under = tray('Build a ship', Object.entries(W.BUILD).map(([t, b]) => { const d = FLEET_SHIPS[t], c = W.price(w, { kind: 'build', typeId: t }); return card(`<em>${d.hull}<small>hull</small></em><em>${slotsOf(t).length}<small>slots</small></em><em>${b.turns}<small>turns</small></em>`, d.name, `${d.role}.`, `build-${t}`, priced(w, c, 'Build'), c === null || c > w.supplies); }).join(''));
    } else if (picked === 'recruit') {
      const to = W.recruits(w), home = W.fleetsAt(w, 'haven').length > 0;
      title = 'Recruits'; sub = w.attack ? 'Waiting until the raiders are answered' : to ? `New squadrons join ${W.fleetName(to.id)}` : home ? 'The fleets here have all they can carry' : 'Bring a fleet home to Haven to take anyone aboard';
      const item = (p: W.Purchase, act: string, name: string, text: string, art: string) => { const c = W.price(w, p); return card(art, name, text, act, priced(w, c, 'Recruit'), c === null || c > w.supplies); };
      under = tray('Recruit', Object.values(SQUADRONS).filter((q) => q.faction === 'coalition').map((q) => item({ kind: 'squadron', typeId: q.id }, `squadron-${q.id}`, q.name, `${w.fleets.flatMap((f) => f.squadrons).filter((y) => y === q.id).length} in your fleets.`, `<em>${q.hull}<small>hull</small></em><em>${q.speed}<small>speed</small></em>`)).join('')
        + item({ kind: 'troops' }, 'troops', 'Company', 'Stays to hold a world you take.', `<em>${w.troops}<small>ready</small></em>`));
    } else {
      const b = w.yard[Number(picked.split('-')[1])], left = b.ready - w.turn;
      title = FLEET_SHIPS[b.typeId].name; sub = left > 0 ? `Building: ready on turn ${b.ready}, ${left} turn${left === 1 ? '' : 's'} to go` : 'Finished, but no fleet at Haven has room for it';
    }
    const plate = title ? `<div class="sy-plate"><button data-act="prev" aria-label="Previous">‹</button><div><h1>${title}</h1><p>${sub}</p>${body}<div class="sy-dots" aria-hidden="true">${keys.map((k, i) => `<i class="${i === at ? 'on' : ''}"></i>`).join('')}</div></div><button data-act="next" aria-label="Next">›</button></div>` : '';
    ui.innerHTML = `<div class="sy-top">${top}</div><div class="sy-under${fresh ? ' fresh' : ''}"><p class="sy-toast${slot ? ' in' : ''}" role="status"></p>${under}${plate}</div>`;
    ui.dataset.open = `${picked}/${slot}`;
    if (!fresh) ui.querySelector('.sy-cards')?.scrollTo({ left: scroll });
    view.show(berths, picked === 'recruit' ? null : picked, slot);

    const step = (d: number) => go(keys[(at + d + keys.length) % keys.length]);
    ui.querySelectorAll<HTMLButtonElement>('[data-slot]').forEach((b) => { b.onclick = () => { const k = b.dataset.slot as Mount, why = shut(o.get(), ref!, k); if (why) say(why); else { slot = k; draw(); ui.querySelector<HTMLElement>('.sy-tray [data-act=shut]')?.focus({ preventScroll: true }); } }; });
    ui.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((b) => { b.onclick = () => act(b.dataset.act!, ref, step); });
    // Swipe the name plate to go to the next ship; dragging the ship itself turns it.
    const p = ui.querySelector<HTMLElement>('.sy-plate');
    if (p) { let x0: number | null = null; p.onpointerdown = (e) => { x0 = e.clientX; }; p.onpointerup = (e) => { const d = x0 === null ? 0 : e.clientX - x0; x0 = null; if (Math.abs(d) > 40) step(d < 0 ? 1 : -1); }; }
  }

  function act(a: string, ref: ShipRef | null, step: (d: number) => void) {
    const w = o.get();
    if (a === 'prev' || a === 'next') return step(a === 'next' ? 1 : -1);
    if (a === 'shut') { slot = null; return draw(); }
    const put = (id: string | null) => (slot === 'commander' ? W.assign(w, ref!, id) : W.refit(w, ref!, slot as FleetUpgradeSlot, id));
    const n = a === 'off' ? put(null) : a.startsWith('fit-') ? put(a.slice(4))
      : W.buy(w, a === 'repair' ? { kind: 'repair', ship: ref! } : a === 'troops' ? { kind: 'troops' } : a.startsWith('squadron-') ? { kind: 'squadron', typeId: a.slice(9) } : { kind: 'build', typeId: a.slice(6) });
    if (n === w) return;
    o.keep(n);
    draw();
    const spent = w.supplies - n.supplies, cost = spent ? ` · ${spent} ${spent === 1 ? 'supply' : 'supplies'}` : '';
    if (a === 'repair') view.mend();
    say(a === 'off' ? (slot === 'commander' ? 'Sent ashore' : 'Taken off, and kept in the stores') : a.startsWith('fit-') ? `${gearName(a.slice(4))} ${slot === 'commander' ? 'is aboard' : 'fitted'}${cost}` : a === 'repair' ? `Hull repaired${cost}` : a.startsWith('build-') ? `Building has begun${cost}` : `Recruited${cost}`);
    navigator.vibrate?.(15);
  }
  const go = (key: string) => { picked = key; slot = null; draw(); };
  const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && slot) { slot = null; draw(); } };
  addEventListener('keydown', key);
  delete ui.dataset.open;
  draw();
  view.open();
  return { close: () => { removeEventListener('keydown', key); view.close(); } };
}
