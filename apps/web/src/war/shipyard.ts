// The shipyard: refit and repair your capital ships, choose a commander, and build new hulls (rules in rules.ts, the
// 3D view in dock.ts). Nothing here takes a turn; every change is saved into the war as it is made.
import { COMMANDERS, FLEET_SHIPS, FLEET_UPGRADES, SQUADRONS, commandersOf, slotsOf, upgradesFor, type FleetUpgradeSlot } from '@xw/fleet';
import { SLOT_NAME, gearBadge } from '../fleet/gearIcons';
import { dock, type Berth } from './dock';
import * as W from './rules';
import type { ShipRef, War } from './rules';

export const hullPips = (n: number, of: number) => `<i class="war-pips" title="Hull ${n} of ${of}">${'<u class="f"></u>'.repeat(n)}${'<u></u>'.repeat(of - n)}</i>`;
/** The capital ships' names, numbered where there are several of a kind. */
export const shipNames = (w: War) => (ref: ShipRef) => {
  const x = W.shipAt(w, ref)!, name = FLEET_SHIPS[x.typeId].name;
  return w.fleets.flatMap((f) => f.ships).filter((y) => y.typeId === x.typeId).length > 1 ? `${name} ${x.no}` : name;
};
const refOf = (key: string): ShipRef | null => { const m = /^fleet-(\d+)-(\d+)$/.exec(key); return m ? { fleet: Number(m[1]), i: Number(m[2]) } : null; };

export function openShipyard(o: { get(): War; keep(w: War): void }) {
  const view = dock();
  // Start at something there is to see: a ship in dock, or one being built.
  const now = o.get();
  const docked = W.fleetsAt(now, 'haven')[0];
  let picked = docked ? `fleet-${docked.id}-0` : now.yard.length ? 'slip-0' : 'build';
  /** The berth in view: recruiting has none of its own, so the camera stays where it was. */
  let berth = picked;
  /** The open list, so a redraw keeps it open. */
  let open: string | null = null;

  const berths = (w: War): Berth[] => {
    const names = shipNames(w);
    return [
      ...w.fleets.flatMap((f) => f.ships.map((x, i) => ({ key: `fleet-${f.id}-${i}`, typeId: x.typeId, name: names({ fleet: f.id, i }), ...(f.at !== 'haven' ? { away: true, note: `${W.fleetName(f.id)}, away at ${W.SYSTEMS[f.at].name}` } : { note: `${W.fleetName(f.id)}, in dock` }) }))),
      ...w.yard.map((b, i) => ({ key: `slip-${i}`, typeId: b.typeId, name: FLEET_SHIPS[b.typeId].name, note: b.ready > w.turn ? `Building · ready turn ${b.ready}` : 'Finished, waiting for room', built: Math.max(0.12, 1 - (b.ready - w.turn) / W.BUILD[b.typeId].turns) })),
      ...(w.yard.length < W.SLIPS ? [{ key: 'build', typeId: null, name: 'Empty slip', note: 'Build a ship here' }] : []),
    ];
  };

  type Item = { id: string; name: string; text: string; cost: number };
  /** A slot: what is in it, and a list of what fits with its price. */
  const slot = (key: string, label: string, now: string | null, items: Item[], free: string, w: War, can: boolean) => {
    const cur = items.find((x) => x.id === now);
    const head = `<summary class="slot pick${cur ? ' filled' : ''}">${cur ? `${gearBadge(cur.id)} ${cur.name}` : `+ ${label || 'Choose a commander'}`}</summary>`;
    if (!can) return cur ? `<div class="yd-slot">${label ? `<small>${label}</small>` : ''}${gearBadge(cur.id)} <span><b>${cur.name}</b><small>${cur.text}</small></span></div>` : '';
    return `<div class="yd-slot">${label ? `<small>${label}</small>` : ''}<details class="upick fl-pickslot" data-pick="${key}" ${open === key ? 'open' : ''}>${head}
      <ul>${cur ? `<li><button class="upick-opt" data-fit="${key}:"><span><b>None</b><small>Take ${cur.name} off</small></span></button></li>` : ''}
      ${items.map((x) => `<li><button class="upick-opt${x === cur ? ' on' : ''}${x.cost > w.supplies ? ' dear' : ''}" data-fit="${key}:${x.id}" ${x === cur || x.cost > w.supplies ? 'disabled' : ''}>${gearBadge(x.id)}
        <span><b>${x.name}</b> <em>${x === cur ? (key === 'commander' ? 'aboard' : 'fitted') : x.cost ? `${x.cost} supplies` : free}</em><small>${x.text}</small></span></button></li>`).join('')}</ul></details>
      ${cur ? `<p class="hint">${cur.text}</p>` : ''}</div>`;
  };

  const shipPanel = (w: War, ref: ShipRef, name: string) => {
    const x = W.shipAt(w, ref)!, d = FLEET_SHIPS[x.typeId], hull = W.fullHull(x), can = W.inDock(w, ref);
    const leadAway = !can || W.leaderAway(w), at = W.fleetOf(w, ref.fleet)!.at;
    const fix = W.price(w, { kind: 'repair', ship: ref });
    return `<h2>${name}</h2><p class="lead">${d.role} · ${W.fleetName(ref.fleet)}</p>
      <p>Hull ${hullPips(hull - x.damage, hull)} ${hull - x.damage} of ${hull}</p>
      ${fix !== null ? `<button class="opt mini" data-act="repair" ${fix > w.supplies ? 'disabled' : ''}>Repair 1 hull · ${fix} ${fix === 1 ? 'supply' : 'supplies'}</button>` : ''}
      ${can ? '' : `<p class="war-warn">${w.attack ? 'The dock is closed until the raiders are answered.' : `At ${W.SYSTEMS[at].name}. Bring it home to Haven to refit it.`}</p>`}
      <h3>Commander</h3><p class="hint">One leads, in battles their own ship is in, until it is lost.</p>
      ${slot('commander', '', x.commander ?? null, commandersOf('coalition').map((c) => ({ id: c.id, name: c.name, text: c.text, cost: W.commanderCost(w, c.id) })), 'ready', w, !leadAway)
        || `<p class="hint">${W.leader(w) ? `${COMMANDERS[W.leader(w)!].name} is aboard another ship.` : 'None aboard.'}</p>`}
      <h3>Upgrades</h3>
      ${slotsOf(x.typeId).map((sl) => slot(sl, SLOT_NAME[sl], (x.upgrades ?? []).find((u) => FLEET_UPGRADES[u].slot === sl) ?? null,
        upgradesFor(x.typeId).filter((u) => u.slot === sl).map((u) => ({ id: u.id, name: u.name, text: u.text, cost: W.refitCost(w, u.id) })), 'in the stores', w, can)).join('') || '<p class="hint">Nothing fitted.</p>'}
      <p class="hint">What you take off goes to the stores and costs nothing to fit again. A ship that is lost takes its upgrades with it.</p>`;
  };
  const buildPanel = (w: War) => `<h2>Build a ship</h2><p class="lead">${W.SLIPS - w.yard.length} of ${W.SLIPS} slips free</p>
    ${Object.entries(W.BUILD).map(([t, b]) => { const d = FLEET_SHIPS[t], c = W.price(w, { kind: 'build', typeId: t }); return `<div class="ix-card"><h3>${d.name}</h3><p class="meta">${d.role}</p>
      <p class="meta">Hull ${d.hull} · command ${d.command} · squadrons ${d.squadron} · ${slotsOf(t).length} upgrade slots</p>
      <button class="ix-btn" data-act="build-${t}" ${c === null || c > w.supplies ? 'disabled' : ''}>Build · ${b.cost} supplies · ${b.turns} turns</button></div>`; }).join('')}
    <p class="hint">Orders can be sent from anywhere. A new ship starts its own fleet at Haven, or joins a spare one there. You can have ${W.MAX_FLEETS} fleets of up to ${W.MAX_SHIPS} ships: arrange them on the star map.</p>`;
  /** Fighters for fleet battles, and troops for landings: squadrons join a fleet at Haven, troops the main fleet there. */
  const recruitPanel = (w: War) => {
    const item = (p: W.Purchase, act: string, name: string, text: string) => { const c = W.price(w, p); return `<li><button class="choice" data-act="${act}" ${c === null || c > w.supplies ? 'disabled' : ''}><b>${name}${c === null ? '' : ` · ${c} supplies`}</b><span>${text}</span></button></li>`; };
    const to = W.recruits(w), docked = W.fleetsAt(w, 'haven').length > 0;
    return `<h2>Recruit</h2><p class="lead">${W.listed(w.fleets.map((f) => `${W.fleetName(f.id)}: ${f.squadrons.length} of ${W.MAX_SQUADRONS} squadrons`))} · ${w.troops} companies</p>
      ${w.attack ? '<p class="war-warn">Recruiting waits until the raiders are answered.</p>' : docked ? '' : '<p class="war-warn">No fleet is at Haven. Bring one home to take anyone aboard.</p>'}
      <h3>Squadrons</h3><p class="hint">They fly with a fleet in its battles.${to ? ` New ones join ${W.fleetName(to.id)}.` : docked ? ' The fleets here have all they can carry.' : ''}</p>
      <ul class="war-stores">${Object.values(SQUADRONS).filter((q) => q.faction === 'coalition').map((q) => item({ kind: 'squadron', typeId: q.id }, `squadron-${q.id}`, q.name, `Hull ${q.hull} · speed ${q.speed} · ${w.fleets.flatMap((f) => f.squadrons).filter((x) => x === q.id).length} in your fleets`)).join('')}</ul>
      <h3>Troops</h3><ul class="war-stores">${item({ kind: 'troops' }, 'troops', 'Company', 'Companies land to take a system, and raid way stations. They travel with the main fleet, so it has to be at Haven.')}</ul>`;
  };
  const slipPanel = (w: War, i: number) => { const b = w.yard[i], left = b.ready - w.turn; return `<h2>${FLEET_SHIPS[b.typeId].name}</h2><p class="lead">Under construction</p>
    <p>${left > 0 ? `Ready on turn ${b.ready}: ${left} turn${left === 1 ? '' : 's'} to go.` : 'Finished, but no fleet has room for it. Make room in one at Haven.'}</p><p class="hint">It can be refitted as soon as it is finished.</p>`; };

  function draw() {
    const w = o.get(), list = berths(w);
    if (picked !== 'recruit' && !list.some((b) => b.key === picked)) picked = list[0]?.key ?? 'recruit';
    const ref = refOf(picked), name = list.find((b) => b.key === picked)?.name ?? '';
    view.sub(W.listed(w.fleets.map((f) => `${W.fleetName(f.id)} ${f.at === 'haven' ? 'in dock' : `at ${W.SYSTEMS[f.at].name}`}`)));
    if (picked !== 'recruit') berth = picked;
    view.show(list, berth);
    const body = view.body, side = body.parentElement!, scroll = side.scrollTop;
    const tab = (key: string, label: string) => `<button class="${key === picked ? 'on' : ''}" aria-pressed="${key === picked}" data-go="${key}">${label}</button>`;
    const group = (title: string, on: Berth[]) => (on.length ? `<div><small>${title}</small>${on.map((b) => tab(b.key, b.name)).join('')}</div>` : '');
    body.innerHTML = `<nav class="yd-list" aria-label="Shipyard">
      ${w.fleets.map((f) => group(`${W.fleetName(f.id)} · ${f.at === 'haven' ? 'in dock' : `at ${W.SYSTEMS[f.at].name}`}`, list.filter((b) => refOf(b.key)?.fleet === f.id))).join('')}${group('Under construction', list.filter((b) => b.built !== undefined))}
      <div><small>New</small>${list.some((b) => b.key === 'build') ? tab('build', '+ Build a ship') : ''}${tab('recruit', '+ Recruit')}</div></nav>
      ${ref ? shipPanel(w, ref, name) : picked === 'recruit' ? recruitPanel(w) : picked === 'build' ? buildPanel(w) : slipPanel(w, Number(picked.split('-')[1]))}`;
    side.scrollTop = scroll;
    const change = (n: War) => { o.keep(n); draw(); };
    body.querySelectorAll<HTMLButtonElement>('[data-go]').forEach((b) => { b.onclick = () => go(b.dataset.go!); });
    body.querySelectorAll<HTMLDetailsElement>('[data-pick]').forEach((x) => { x.ontoggle = () => {
      if (x.open) { open = x.dataset.pick!; body.querySelectorAll<HTMLDetailsElement>('[data-pick]').forEach((y) => { if (y !== x) y.open = false; }); } else if (open === x.dataset.pick) open = null;
    }; });
    body.querySelectorAll<HTMLButtonElement>('[data-fit]').forEach((b) => { b.onclick = () => {
      const [key, id] = b.dataset.fit!.split(':');
      open = null;
      change(key === 'commander' ? W.assign(o.get(), ref!, id || null) : W.refit(o.get(), ref!, key as FleetUpgradeSlot, id || null));
    }; });
    body.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((b) => { b.onclick = () => {
      const a = b.dataset.act!;
      change(W.buy(o.get(), a === 'repair' ? { kind: 'repair', ship: ref! } : a === 'troops' ? { kind: 'troops' } : a.startsWith('squadron-') ? { kind: 'squadron', typeId: a.slice(9) } : { kind: 'build', typeId: a.slice(6) }));
    }; });
  }
  const go = (key: string) => { picked = key; open = null; view.body.parentElement!.scrollTop = 0; draw(); };
  view.onPick = go;
  draw();
  view.open();
  return { close: () => view.close() };
}
