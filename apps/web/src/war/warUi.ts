// The war's places (rules in rules.ts), under one command bar: the bridge, the star map, the hangar, the pilots, the
// soldiers and the shipyard. The bridge and the map share a view: the map is the hologram on the bridge's table. Battles are played by
// the fleet, squadron and ground games through WarNav, or auto-resolved.
import { COMMANDERS, FLEET_SHIPS, FLEET_UPGRADES, SQUADRONS } from '@xw/fleet';
import { SHIP_TYPES, UPGRADES, type CampaignMission } from '@xw/engine';
import { soldierFace } from '../soldierFaces';
import { crewPicker, openWarDeck, type WarDeck } from '../campaign';
import { portraitImg } from '../portraits';
import { hideBar, showBar, showSub, travel } from '../shell';
import { attention, badgeFor, type WarPlace } from './attention';
import { autoFleet, autoMission, autoSoldiers } from './auto';
import { CLASSES, MAX_DOWNS, SQUAD_SIZE, type ClassId, type GroundReport } from '@xw/ground';
import { alive, atRisk, BEDS, canFight, MAX_SOLDIERS, roleName, suggestSquad, type Soldier } from './soldiers';
import { openCrew } from './crew';
import { openFighters } from './fighters';
import { hullPips as pips, openShipyard, shipNames } from './shipyard';
import { warMap, type MapGroup, type MapView } from './warMap';
import { advise } from './advice';
import { fleetCard, fleetTag, leaderIcon, list, mapPage, type Sheet } from './mapUi';
import * as W from './rules';
import type { Crew, FleetFight, FleetReport, GroundFight, GroundKind, MissionKind, MissionResult, Plan, Purchase, SystemId, War } from './rules';

export interface WarNav {
  fight(f: FleetFight, done: (r: FleetReport) => void): void;
  fly(m: CampaignMission, done: (r: MissionResult) => void): void;
  ground(f: GroundFight, done: (r: GroundReport) => void): void;
  back(): void;
}

const KEY = 'xw-war';
const seed = () => (Math.random() * 2 ** 31) | 0;
function load(): War | null {
  try { return W.restoreWar(JSON.parse(localStorage.getItem(KEY) ?? 'null')); } catch { return null; }
}
const save = (w: War) => { try { localStorage.setItem(KEY, JSON.stringify(w)); } catch { /* storage unavailable: the war lasts this visit */ } };

let war: War | null = null;
/** How many log lines were there before the last action: the rest are news. */
let seen = 0;
/** Crews the player chose, by mission, until one can no longer fly. */
let crews: Partial<Record<MissionKind, Crew>> = {};
/** The soldiers the player chose, until one can no longer go. */
let squad: string[] | null = null;
const squadOf = (w: War) => (squad && W.squadStands(w, squad) ? squad : suggestSquad(w.soldiers));
const crewOf = (w: War, kind: MissionKind): Crew => { const c = crews[kind]; return c && W.crewStands(w, kind, c) ? c : W.suggestCrew(w, kind); };
const PLACE_NAME: Record<WarPlace, string> = { bridge: 'Bridge', map: 'Map', hangar: 'Fighters', crew: 'Crew', med: 'Med bay', shipyard: 'Ships' };
/** The parts of Forces: everything you own. They share one place on the bar. */
const FORCES: WarPlace[] = ['shipyard', 'hangar', 'crew', 'med'];
const MISSION_NAME: Record<MissionKind, string> = { skies: 'Battle for the skies', spy: 'Spy flight', strike: 'Relay strike', sabotage: 'Sabotage', rescue: 'Jailbreak', convoy: 'Convoy raid', defend: 'Defense' };

/** Where the war in progress stands, for the main menu; null if there is none. */
export function warStatus(): string | null {
  const w = war ?? load();
  return !w || w.result ? null : `${W.LEVELS[w.level].name} · turn ${w.turn} of ${W.LAST_TURN} · ${w.fleets.length > 1 ? 'main fleet' : 'fleet'} at ${W.SYSTEMS[W.mainFleet(w).at].name}${w.attack ? ` · raiders at ${W.SYSTEMS[w.attack].name}!` : ''}`;
}

/** Choose how hard a new war is; null if the player backs out. `losing`: a war in progress would be given up. */
function pickLevel(losing: boolean): Promise<W.Level | null> {
  document.getElementById('war-level')?.remove();
  const root = document.createElement('div');
  root.id = 'war-level';
  root.className = 'menu-screen ask-screen';
  root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', 'Choose a difficulty');
  root.innerHTML = `<div class="briefing-card war-levels"><h2>How hard a war?</h2>${losing ? '<p class="war-warn">Starting a new war gives up the one in progress.</p>' : ''}
    ${(Object.keys(W.LEVELS) as W.Level[]).map((k) => { const l = W.LEVELS[k]; return `<button class="menu-choice" data-level="${k}"><b>${l.name}</b><span>${l.text}</span><span>${l.supplies} supplies, +${l.income} a turn · second raiders on turn ${l.secondRaid} · enemy upgrades from turn ${l.refits[0]}</span></button>`; }).join('')}
    <button class="opt" data-level="">Cancel</button></div>`;
  document.body.append(root);
  root.querySelector<HTMLButtonElement>('[data-level=normal]')!.focus();
  return new Promise((resolve) => {
    const done = (v: W.Level | null) => { removeEventListener('keydown', key, true); root.remove(); resolve(v); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); done(null); } };
    addEventListener('keydown', key, true);
    root.querySelectorAll<HTMLButtonElement>('[data-level]').forEach((b) => { b.onclick = () => done((b.dataset.level || null) as W.Level | null); });
  });
}

export function openWar(nav: WarNav, start: WarPlace) {
  document.getElementById('war')?.remove();
  war ??= load();
  if (!war) {
    void pickLevel(false).then((level) => { if (!level) return nav.back(); war = W.newWar(seed(), level); seen = 0; save(war); openWar(nav, start); });
    return;
  }
  seen = Math.min(seen, war.log.length);
  const root = document.createElement('div');
  root.id = 'war';
  root.className = 'war-screen';
  let force: WarPlace = 'shipyard';
  let place: WarPlace = start, deck: WarDeck | null = null, yard: { close(): void } | null = null;
  const atTable = (p: WarPlace) => p === 'bridge' || p === 'map', view = (p: WarPlace) => (p === 'map' ? 'map' : 'bridge');
  let picked: SystemId = war.attack ?? W.mainFleet(war).at;
  /** Looking at `picked` from close by; the order being given there; the fleet being arranged; and an attack's plan. */
  let inside = !!war.attack, sheet: Sheet | null = null, fleet = 0, plan: Plan | null = null;
  const map = warMap();
  map.onPick = (id) => { if (war!.attack || war!.result || (!id && !inside)) return; if (id) return look(id as SystemId); back(); };
  map.onTable = () => goTo('map');

  /** The bar, brought up to date with the war. */
  const bar = () => {
    const w = war!, todo = attention(w), on = (id: WarPlace) => badgeFor(todo, id), inForces = FORCES.includes(place);
    if (inForces) force = place;
    const mine = todo.map((n) => (FORCES.includes(n.place) ? { ...n, place: 'shipyard' as const } : n));
    showSub(inForces ? { on: place, label: 'Forces', tabs: FORCES.map((id) => ({ id, label: PLACE_NAME[id], ...on(id) })), go: (id) => goTo(id as WarPlace) } : null);
    showBar({
      on: inForces ? 'forces' : place,
      places: [
        { id: 'bridge', label: 'Bridge', icon: 'bridge' }, { id: 'map', label: 'Map', icon: 'map', ...on('map') }, { id: 'forces', label: 'Forces', icon: 'hangar', ...badgeFor(mine, 'shipyard') },
      ],
      stats: [{ label: 'Turn', value: `${w.turn}/${W.LAST_TURN}` }, { label: 'Supplies', value: `${w.supplies} <small>+${W.income(w)}</small>` }, { label: 'Companies', value: String(w.troops) }],
      menu: [{ label: 'New war', act: () => void act('new-ask') }, { label: 'Main menu', act: () => { close(); nav.back(); } }],
      go: (id) => goTo(id === 'forces' ? force : id as WarPlace),
    });
  };
  /** Take the current place off the screen. */
  const leave = () => { root.remove(); deck?.close(); deck = null; yard?.close(); yard = null; };
  /** Off to a battle. */
  const close = () => { gone = true; leave(); hideBar(); sized.disconnect(); removeEventListener('keydown', key); };
  let gone = false;
  /** Fly in to a world, with an order open if given. */
  const look = (id: SystemId, open: Sheet | null = null) => { seen = war!.log.length; picked = id; inside = true; sheet = open; plan = open === 'attack' ? W.fullPlan(war!, id) : null; draw(); };
  /** One step back: from an order to its world, and from there to the whole map. */
  const back = () => { if (sheet) { sheet = null; plan = null; } else inside = false; draw(); };
  const keep = (next: War) => { war = next; save(next); };
  function enter() {
    if (atTable(place)) { document.body.append(root); map.look(view(place), false); draw(); }
    else if (place === 'med') openBay();
    else yard = (place === 'crew' ? openCrew : place === 'hangar' ? openFighters : openShipyard)({ get: () => war!, keep: (next) => { keep(next); bar(); } });
    bar();
  }
  /** To another place: one camera move where the two share a view, otherwise a short fade. */
  function goTo(to: WarPlace) {
    if (to === place || root.classList.contains('war-busy')) return;
    const from = place;
    place = to;
    if (atTable(from) && atTable(to)) { if (to !== 'map') { plan = null; sheet = null; inside = false; } map.look(view(to), true); draw(); }
    else { bar(); travel(() => { if (!gone) { leave(); enter(); } }); }
  }
  const commit = (next: War) => {
    seen = war!.log.length;
    war = next;
    save(next);
    plan = null; sheet = null; inside = !!next.attack;
    if (next.attack) picked = next.attack;
  };
  /** Apply a change here, or after a battle (which closes this screen and opens it again). */
  const here = (next: War) => { commit(next); draw(); };
  /** Rearranging fleets: nothing happens in the war, so the panel stays where it was. */
  const arrange = (next: War) => { seen = war!.log.length; keep(next); draw(true); };
  const after = (next: War) => { commit(next); openWar(nav, 'map'); };
  /** The AI plays both sides; the browser gets a moment to show that it's working. */
  const auto = (work: () => War) => {
    root.querySelector('.sy-under')!.innerHTML = '<p class="mp-note" role="status">Resolving the battle…</p>';
    root.classList.add('war-busy');
    setTimeout(() => { root.classList.remove('war-busy'); here(work()); }, 60);
  };
  const fight = (id: SystemId, play: boolean) => {
    const w = war!, f = W.fleetFight(w, id, plan ?? undefined);
    if (play) { close(); nav.fight(f, (r) => after(W.afterFleet(w, f, r))); } else auto(() => W.afterFleet(w, f, autoFleet(f, seed())));
  };
  const fly = (id: SystemId, kind: MissionKind, play: boolean) => {
    const w = war!, m = W.warMission(w, id, kind, crewOf(w, kind));
    const done = (r: MissionResult) => (kind === 'defend' ? W.afterScramble(w, r) : W.afterMission(w, id, kind, r));
    if (play) { close(); nav.fly(m, (r) => after(done(r))); } else auto(() => done(autoMission(m, seed())));
  };
  const assault = (id: SystemId, kind: GroundKind, play: boolean) => {
    const w = war!, f = W.groundFight(w, id, kind, squadOf(w));
    if (play) { close(); nav.ground(f, (r) => after(W.afterGround(w, f, r))); } else auto(() => W.afterGround(w, f, autoSoldiers(f)));
  };

  /** Choose who flies a mission, then come back to the map with it still open. */
  const chooseCrew = (kind: MissionKind) => {
    const w = war!, c = crewOf(w, kind);
    crewPicker({
      title: `${MISSION_NAME[kind]}: who flies?`, ok: 'Confirm crew', roster: w.pilots, hangar: w.squadron.hangar, at: w.turn, seats: c.pilots.length, crew: c.pilots, ships: c.ships,
      intro: `<p class="hint">Pick ${c.pilots.length} pilots and their ships. This mission suits: ${[...new Set(W.MISSION_HULLS[kind])].map((h) => { const n = W.MISSION_HULLS[kind].filter((x) => x === h).length; return `${n > 1 ? `${n} × ` : ''}${SHIP_TYPES[h].name}`; }).join(', ')}. The Medevac flies too.
        Pilots fly bombers at 1 lower initiative. A fighter shot down is lost with its gear.</p>`,
      back: () => {}, done: (pilots, ships) => { crews[kind] = { pilots, ships }; draw(); },
    });
  };
  /** The med bay, aboard the command ship. Everything there is saved into the war as it happens. */
  const openBay = () => {
    deck = openWarDeck(() => {
      const w = war!;
      return { roster: w.pilots, squadron: w.squadron, at: w.turn, unit: 'turn', captured: w.prison ? `Held at ${W.SYSTEMS[w.prison.at].name} until turn ${w.prison.until}. Break them out, or take the system.` : '',
        save: (x) => keep({ ...w, ...(x.roster ? { pilots: x.roster } : {}), ...(x.squadron ? { squadron: { ...w.squadron, hangar: x.squadron.hangar, stock: x.squadron.stock } } : {}) }),
        troops: {
          soldiers: w.soldiers, free: W.freeBeds(w),
          canTreat: (id) => W.canTreat(w, id), treat: (id) => keep(W.treat(war!, id)),
        } };
    }, {
      changed: bar,
      moved: (r) => { if (r !== 'med') goTo(r === 'crew' ? r : 'hangar'); },
      failed: () => goTo('bridge'),
    }, 'med');
  };

  const mapView = (w: War): MapView => {
    const raiders = W.raidersSeen(w).map((x) => ({ ...x, at: x.id === w.attacker ? w.attack! : x.at })), main = W.mainFleet(w);
    const tips = W.canPlay(w) && !w.result ? advise(w).filter((a) => a.at) : [];
    return {
      go: tips.flatMap((a): [string, string][] => { const from = a.kind === 'move' ? W.fleetOf(w, a.fleet!)!.at : a.kind === 'attack' ? W.inReach(w, a.at!)[0].at : null; return from ? [[from, a.at!]] : []; }),
      here: { at: main.at, ships: main.ships.map((x) => x.typeId) },
      lanes: W.SYSTEM_IDS.flatMap((a) => W.SYSTEMS[a].links.filter((b) => a < b).map((b): [string, string] => [a, b])),
      next: w.attack || w.systems.relay.owner !== 'you' ? [] : raiders.flatMap((x): [string, string][] => (x.next ? [[x.at, x.next]] : [])),
      systems: W.SYSTEM_IDS.map((id) => {
        const d = W.SYSTEMS[id], s = w.systems[id], intel = W.intelOf(w, id), groups: MapGroup[] = [];
        const mine = W.fleetsAt(w, id);
        for (const f of mine) groups.push({ side: 'you', ships: f.ships.map((x) => x.typeId), squadrons: f.squadrons });
        if (s.owner === 'enemy') groups.push(intel ? { side: 'enemy', ships: s.ships, squadrons: intel === 2 ? s.squadrons : [] } : { side: 'enemy', ships: null, squadrons: [] });
        for (const x of raiders) if (x.at === id) groups.push({ side: 'raiders', ships: x.ships, squadrons: x.squadrons });
        const marks = [s.cut && 'Relays down', s.crippled && 'Ship crippled', s.dark && 'Reactor gone', W.holdsOrbit(w, id) && (s.skies ? 'Skies held' : 'Orbit held'), w.prison?.at === id && 'Pilots held here'].filter(Boolean).join(' · ');
        return { id, x: d.x, y: d.y, owner: s.owner, known: intel > 0, picked: inside && id === picked, near: s.owner === 'you' ? W.inReach(w, id).length > 0 : W.canOrder(w, 'admiral') && W.inReach(w, id).length > 0, hit: w.attack === id, groups,
          label: `<b>${d.name}</b><span class="a${s.owner === 'you' || !intel ? 1 : s.alert}">${s.owner === 'you' ? d.role : intel ? W.ALERT_NAME[s.alert] : 'Unknown'}</span>${mine.map((f) => `<small class="fl">${fleetTag(w, f.id)}</small>`).join('')}${d.pays ? `<small class="pay">+${d.pays} a turn</small>` : ''}${marks ? `<small class="mk">${marks}</small>` : ''}${tips.some((a) => a.at === id) ? `<span class="mp-pins">${tips.filter((a) => a.at === id).map((a) => `<i class="mp-pin">${leaderIcon(a.leader, 15)}</i>`).join('')}</span>` : ''}` };
      }),
    };
  };

  const btn = (act: string, label: string, main = false, off = false) => `<button class="${main ? 'go' : 'opt mini'}" data-act="${act}" ${off ? 'disabled' : ''}>${label}</button>`;

  const line = (l: War['log'][number], text = l.text) => `<li class="${l.good === undefined ? '' : l.good ? 'good' : 'bad'}">${text}</li>`;
  const endPanel = (w: War) => `<h2 class="war-end ${w.result}">${w.result === 'won' ? 'War won' : 'War lost'}</h2><p class="lead">${W.LEVELS[w.level].name}</p><p>${w.why}</p>${btn('new', 'Start a new war', true)}`;
  /** The bridge: the war at a glance, and what needs doing, each a way to the place that does it. */
  const bridgePanel = (w: War) => {
    const todo = attention(w);
    return `<h2>${w.turn === 1 && !w.log.length ? 'Welcome aboard' : `Turn ${w.turn}`}</h2>
      <p class="lead">Take <b>Blackreef</b> before the Tyrant arrives at the end of turn ${W.LAST_TURN}. Don't lose <b>Haven</b>.</p>
      <p class="hint">Difficulty: ${W.LEVELS[w.level].name}. To change it, start a new war from the ☰ menu.</p>
      ${btn('go-map', 'Open the star map', true)}
      <h3>Needs your attention</h3>
      ${todo.length ? `<ul class="war-todo">${todo.map((n, i) => `<li><button class="${n.kind}" data-act="todo-${i}"><span>${n.text}</span><small>${PLACE_NAME[n.place]} ›</small></button></li>`).join('')}</ul>` : '<p class="ix-empty">Nothing waiting. The next move is yours.</p>'}
      ${w.fleets.map((f) => `<h3>${fleetTag(w, f.id)} <small>at ${W.SYSTEMS[f.at].name}</small></h3>${fleetCard(w, f)}`).join('')}
      ${w.log.length ? `<h3>War log</h3><ul class="war-log">${[...w.log].reverse().map((l) => line(l, `<small>Turn ${l.turn}</small> ${l.text}`)).join('')}</ul>` : ''}`;
  };

  function draw(stay = false) {
    const w = war!, onMap = place === 'map' && !w.result, scroll = root.querySelector('.war-side')?.scrollTop ?? 0;
    const was = root.querySelector<HTMLElement>('.mp-ui'), key = `${inside && picked}/${sheet}/${fleet}`, same = was?.dataset.open === key, along = was?.querySelector('.sy-cards')?.scrollLeft ?? 0, down = Array.from(was?.querySelectorAll('.mp-scroll') ?? [], (x) => x.scrollTop);
    root.classList.toggle('on-map', onMap);
    root.innerHTML = `<div class="war-stage"></div>${onMap ? mapPage({ w, advice: advise(w), at: inside ? picked : null, sheet, fleet, plan, crew: (kind) => crewOf(w, kind), squad: squadOf(w), news: w.log.slice(seen) })
      : `<header class="ix-head"><div><h1>The Long Watch</h1><p>Bridge</p></div></header><aside class="ix-panel war-side">${w.result ? endPanel(w) : bridgePanel(w)}</aside>`}`;
    root.querySelector('.war-stage')!.append(map.el);
    const ui = root.querySelector<HTMLElement>('.mp-ui'), side = root.querySelector<HTMLElement>('.war-side');
    if (ui) {
      ui.dataset.open = key;
      if (same) { ui.querySelector('.sy-cards')?.scrollTo({ left: along }); ui.querySelectorAll('.mp-scroll').forEach((x, i) => { x.scrollTop = down[i] ?? 0; }); } else ui.querySelector('.sy-under')!.classList.add('fresh');
    }
    if (side) side.scrollTop = stay ? scroll : 0;
    measure();
    map.focus(onMap && inside ? picked : null);
    map.show(mapView(w));
    root.querySelectorAll<HTMLSelectElement>('[data-lead]').forEach((b) => {
      b.onchange = () => {
        const i = Number(b.dataset.lead), now = W.leadersOf(w, plan!).map((x) => x?.id ?? null), id = b.value || null, k = id ? now.indexOf(id) : -1;
        // Already leading another squadron: the two swap.
        if (k >= 0) now[k] = now[i];
        now[i] = id;
        plan = { ...plan!, leaders: now };
        draw();
      };
    });
    root.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((b) => { b.onclick = () => void act(b.dataset.act!); });
    bar();
  }

  /** Tell the hologram what the controls cover. */
  const measure = () => {
    const ui = root.querySelector<HTMLElement>('.mp-ui'), side = root.querySelector<HTMLElement>('.war-side');
    const under = ui?.querySelector<HTMLElement>('.sy-under');
    // On a short, wide screen the orders stand beside the map.
    if (under && under.offsetWidth < ui!.clientWidth * 0.6) return map.clear({ top: 0, bottom: 0, right: under.offsetWidth });
    if (ui) return map.clear({ top: ui.querySelector('.mp-news') ? 50 : ui.querySelector<HTMLElement>('.sy-top')!.offsetHeight, bottom: ui.querySelector<HTMLElement>('.sy-under')!.offsetHeight, right: 0 });
    if (!side) return;
    const beside = side.offsetWidth < root.clientWidth - 40;
    map.clear({ top: 0, bottom: beside ? 0 : side.offsetHeight, right: beside ? side.offsetWidth : 0 });
  };
  const sized = new ResizeObserver(() => measure());
  sized.observe(root);
  const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && root.isConnected && place === 'map' && inside && !war!.attack && !document.querySelector('dialog[open], #war-level, .overlay')) back(); };
  addEventListener('keydown', key);

  async function act(a: string) {
    if (root.classList.contains('war-busy')) return;
    const w = war!, id = picked;
    if (a === 'go-map') goTo('map');
    else if (a.startsWith('todo-')) { const n = attention(w)[Number(a.slice(5))]; if (n?.at) { picked = n.at; inside = true; sheet = null; plan = null; } if (n) goTo(n.place); }
    else if (a.startsWith('advice-')) {
      const x = advise(w).find((y) => y.leader === a.slice(7));
      if (x?.at) { if (x.kind === 'move') { fleet = x.fleet!; look(x.at); } else look(x.at, x.kind!); }
      else if (x?.leader === 'admiral') goTo('shipyard');
    }
    else if (a.startsWith('see-')) look(a.slice(4) as SystemId);
    else if (a.startsWith('open-')) look(id, a.slice(5) as Sheet);
    else if (a.startsWith('fleet-')) { fleet = Number(a.slice(6)); look(id, 'fleet'); }
    else if (a === 'out' || a === 'shut') back();
    else if (a === 'read') { seen = w.log.length; draw(); }
    else if (a === 'new' || a === 'new-ask') {
      const level = await pickLevel(!w.result);
      if (!level) return;
      war = W.newWar(seed(), level); seen = 0; crews = {}; squad = null; plan = null; sheet = null; inside = false; picked = 'haven'; save(war); leave(); place = 'bridge'; enter();
    }
    else if (a === 'fight' || a === 'fight-auto') fight(id, a === 'fight');
    else if (a.startsWith('fly-') || a.startsWith('auto-')) { const [how, kind] = a.split('-'); fly(w.attack ?? id, kind as MissionKind, how === 'fly'); }
    else if (a.startsWith('crew-')) chooseCrew(a.slice(5) as MissionKind);
    else if (a.startsWith('plan-') && plan) {
      const [, what, v, i] = a.split('-'), ref = { fleet: Number(v), i: Number(i) };
      const flip = (xs: W.ShipRef[]) => (xs.some(W.sameRef(ref)) ? xs.filter((x) => !W.sameRef(ref)(x)) : [...xs, ref]);
      if (what === 'ship') plan = { ...plan, ships: flip(plan.ships) };
      else if (what === 'sq') {
        // Leaders stay with their squadrons; one that joins gets the best pilot still free.
        const was = plan, now = W.leadersOf(w, was).map((x) => x?.id ?? null), squadrons = flip(was.squadrons);
        const spare = W.canLeadSquadrons(w, was.ships.map((x) => x.fleet)).find((x) => !now.includes(x.id))?.id ?? null;
        plan = { ...was, squadrons, ...(was.leaders ? { leaders: squadrons.map((x) => { const k = was.squadrons.findIndex(W.sameRef(x)); return k < 0 ? spare : now[k]; }) } : {}) };
      }
      else plan = { ...plan, approach: v as Plan['approach'] };
      draw();
    }
    else if (a.startsWith('ground-') || a.startsWith('gauto-')) { const [how, kind] = a.split('-'); assault(id, kind as GroundKind, how === 'ground'); }
    else if (a.startsWith('squad-')) { const x = a.slice(6), now = squadOf(w); if (now.length > 1 || !now.includes(x)) squad = now.includes(x) ? now.filter((y) => y !== x) : [...now, x]; draw(true); }
    else if (a.startsWith('move-')) { const [, f, to] = a.split('-'); here(W.move(w, Number(f), to as SystemId)); }
    else if (a.startsWith('send-')) { const [, what, f, i, to] = a.split('-'); arrange(W.transfer(w, what as 'ships' | 'squadrons', { fleet: Number(f), i: Number(i) }, to === 'new' ? 'new' : Number(to))); }
    else if (a.startsWith('merge-')) { const [, from, to] = a.split('-'); arrange(W.merge(w, Number(from), Number(to))); }
    else if (a.startsWith('main-')) arrange(W.makeMain(w, Number(a.slice(5))));
    else if (a === 'end') here(W.endTurn(w));
    else if (a === 'abandon') here(W.abandon(w));
  }
  enter();
}
