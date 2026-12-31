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
import { hullPips as pips, openShipyard, shipNames } from './shipyard';
import { warMap, type MapGroup, type MapView } from './warMap';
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

const nameOf = (t: string) => (FLEET_SHIPS[t] ?? SQUADRONS[t]).name;
/** "Marauder Gunship, 2 × Cutter Raider". */
const list = (types: string[]) => [...new Set(types)].map((t) => { const n = types.filter((x) => x === t).length; return `${n > 1 ? `${n} × ` : ''}${nameOf(t)}`; }).join(', ') || 'none';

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
  const onDeck = (p: WarPlace) => p === 'hangar' || p === 'crew' || p === 'med', roomOf = (p: WarPlace) => (p === 'crew' || p === 'med' ? p : undefined), atTable = (p: WarPlace) => p === 'bridge' || p === 'map', view = (p: WarPlace) => (p === 'map' ? 'map' : 'bridge');
  let picked: SystemId = war.attack ?? W.mainFleet(war).at;
  /** The attack being planned at `picked`. */
  let plan: Plan | null = null;
  const map = warMap();
  map.onPick = (id) => { if (war!.attack || war!.result) return; picked = id as SystemId; plan = null; draw(); };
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
  const close = () => { gone = true; leave(); hideBar(); };
  let gone = false;
  /** The fold-out lists left open, so a redraw keeps them. */
  const folds = new Set<string>();
  const keep = (next: War) => { war = next; save(next); };
  function enter() {
    if (atTable(place)) { document.body.append(root); map.look(view(place), false); draw(); }
    else if (onDeck(place)) openBay();
    else yard = openShipyard({ get: () => war!, keep: (next) => { keep(next); bar(); } });
    bar();
  }
  /** To another place: one camera move where the two share a view, otherwise a short fade. */
  function goTo(to: WarPlace) {
    if (to === place || root.classList.contains('war-busy')) return;
    const from = place;
    place = to;
    if (atTable(from) && atTable(to)) { if (to !== 'map') plan = null; map.look(view(to), true); draw(); }
    else if (onDeck(from) && onDeck(to)) { deck?.room(roomOf(to)); bar(); }
    else { bar(); travel(() => { if (!gone) { leave(); enter(); } }); }
  }
  const commit = (next: War) => {
    seen = war!.log.length;
    war = next;
    save(next);
    plan = null;
    if (next.attack) picked = next.attack;
  };
  /** Apply a change here, or after a battle (which closes this screen and opens it again). */
  const here = (next: War) => { commit(next); draw(); };
  /** Rearranging fleets: nothing happens in the war, so the panel stays where it was. */
  const arrange = (next: War) => { seen = war!.log.length; keep(next); draw(true); };
  const after = (next: War) => { commit(next); openWar(nav, 'map'); };
  /** The AI plays both sides; the browser gets a moment to show that it's working. */
  const auto = (work: () => War) => {
    root.querySelector('.war-side')!.innerHTML = '<p class="hint">Resolving the battle…</p>';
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
  /** The ship bay: fit fighters, train pilots, buy gear. Everything there is saved into the war as it happens. */
  const openBay = () => {
    deck = openWarDeck(() => {
      const w = war!;
      return { roster: w.pilots, squadron: w.squadron, at: w.turn, unit: 'turn', captured: w.prison ? `Held at ${W.SYSTEMS[w.prison.at].name} until turn ${w.prison.until}. Break them out, or take the system.` : '',
        save: (x) => keep({ ...w, ...(x.roster ? { pilots: x.roster } : {}), ...(x.squadron ? { squadron: { ...w.squadron, hangar: x.squadron.hangar, stock: x.squadron.stock } } : {}) }),
        troops: {
          soldiers: w.soldiers, free: W.freeBeds(w), supplies: w.supplies,
          canTreat: (id) => W.canTreat(w, id), treat: (id) => keep(W.treat(war!, id)),
          recruit: W.price(w, { kind: 'soldier', cls: 'assault' }) ?? (alive(w.soldiers).length >= MAX_SOLDIERS ? 'The quarters are full.' : 'Only with your main fleet at Haven.'),
          hire: (cls) => keep(W.buy(war!, { kind: 'soldier', cls })),
        } };
    }, {
      stores: (body, refresh) => {
        const w = war!;
        const item = (p: Purchase, name: string, text: string, key: string) => { const c = W.price(w, p); return `<li><button class="choice" data-buy="${key}" ${c === null || c > w.supplies ? 'disabled' : ''}><b>${name} · ${c ?? '–'} supplies</b><span>${text}</span></button></li>`; };
        body.innerHTML = `<h2>Quartermaster</h2><p class="lead">${w.supplies} supplies · +${W.income(w)} a turn</p>
          <p class="hint">Gear goes to the armory: fit it at a ship's pad. Buying and fitting take no time.${W.canPlay(w) ? '' : ' The stores are closed until the raiders are answered.'}</p>
          <h3>Fighters · ${w.squadron.hangar.length} of ${W.MAX_FIGHTERS}</h3><ul class="war-stores">${Object.keys(W.FIGHTERS).map((h) => item({ kind: 'fighter', hull: h }, SHIP_TYPES[h].name, `${w.squadron.hangar.filter((x) => x.hull === h).length} in the hangar`, `fighter:${h}`)).join('')}</ul>
          <h3>Gear</h3><ul class="war-stores">${W.GEAR.map((g) => item({ kind: 'gear', id: g }, UPGRADES[g].name, `<em>${UPGRADES[g].slot} slot${w.squadron.stock[g] ? ` · ${w.squadron.stock[g]} spare` : ''}.</em> ${UPGRADES[g].text ?? ''}`, `gear:${g}`)).join('')}</ul>`;
        body.querySelectorAll<HTMLButtonElement>('[data-buy]').forEach((b) => {
          b.onclick = () => { const [kind, id] = b.dataset.buy!.split(':'); keep(W.buy(w, kind === 'gear' ? { kind, id } : { kind: 'fighter', hull: id })); refresh(); };
        });
      },
      changed: bar,
      moved: (r) => { place = r === 'crew' || r === 'med' ? r : 'hangar'; bar(); },
      failed: () => goTo('bridge'),
    }, roomOf(place));
  };

  /** A fleet's name; a star marks the main one where there are several. */
  const fleetTag = (w: War, id: number) => `${W.fleetName(id)}${w.fleets.length > 1 && id === w.main ? ' ★' : ''}`;
  const mapView = (w: War): MapView => {
    const raiders = W.raidersSeen(w).map((x) => ({ ...x, at: x.id === w.attacker ? w.attack! : x.at })), main = W.mainFleet(w);
    return {
      here: { at: main.at, ships: main.ships.map((x) => x.typeId) },
      lanes: W.SYSTEM_IDS.flatMap((a) => W.SYSTEMS[a].links.filter((b) => a < b).map((b): [string, string] => [a, b])),
      next: w.attack || w.systems.relay.owner !== 'you' ? [] : raiders.flatMap((x): [string, string][] => (x.next ? [[x.at, x.next]] : [])),
      systems: W.SYSTEM_IDS.map((id) => {
        const d = W.SYSTEMS[id], s = w.systems[id], intel = W.intelOf(w, id), groups: MapGroup[] = [];
        const mine = W.fleetsAt(w, id);
        for (const f of mine) groups.push({ side: 'you', ships: f.ships.map((x) => x.typeId), squadrons: f.squadrons });
        if (s.owner === 'enemy') groups.push(intel ? { side: 'enemy', ships: s.ships, squadrons: intel === 2 ? s.squadrons : [] } : { side: 'enemy', ships: null, squadrons: [] });
        for (const x of raiders) if (x.at === id) groups.push({ side: 'raiders', ships: x.ships, squadrons: x.squadrons });
        const fighters = s.owner === 'you' ? '' : intel === 2 ? list(s.squadrons) : intel ? `${s.squadrons.length} squadron${s.squadrons.length === 1 ? '' : 's'}, type unknown` : 'No reports';
        const marks = [s.cut && 'Relays down', s.crippled && 'Ship crippled', s.dark && 'Reactor gone', W.holdsOrbit(w, id) && 'Orbit held', s.skies > 0 && 'Skies held', w.prison?.at === id && 'Pilots held here'].filter(Boolean).join(' · ');
        return { id, x: d.x, y: d.y, owner: s.owner, known: intel > 0, picked: id === picked, near: s.owner === 'you' ? W.inReach(w, id).length > 0 : W.canOrder(w, 'admiral') && W.inReach(w, id).length > 0, hit: w.attack === id, groups,
          label: `<b>${d.name}</b><span class="a${s.owner === 'you' || !intel ? 1 : s.alert}">${s.owner === 'you' ? d.role : intel ? W.ALERT_NAME[s.alert] : 'Unknown'}</span>${mine.map((f) => `<small class="fl">${fleetTag(w, f.id)}</small>`).join('')}${d.pays ? `<small class="pay">+${d.pays} a turn</small>` : ''}${fighters ? `<small>${fighters}</small>` : ''}${marks ? `<small class="mk">${marks}</small>` : ''}` };
      }),
    };
  };

  /** One choice: what it is, what's at stake, and its buttons. */
  const option = (title: string, lines: string[], buttons: string) =>
    `<div class="war-opt"><b>${title}</b>${lines.map((l) => `<p>${l}</p>`).join('')}<div class="war-btns">${buttons}</div></div>`;
  const btn = (act: string, label: string, main = false, off = false) => `<button class="${main ? 'go' : 'opt mini'}" data-act="${act}" ${off ? 'disabled' : ''}>${label}</button>`;

  const dice = (d: Partial<Record<string, number>>) => Object.entries(d).map(([c, n]) => `<i class="war-die ${c}">${n}</i>`).join('');
  /** What is known to be there: hull for ships; hull, speed and guns (against fighters, against ships) for squadrons. */
  const forces = (w: War, id: SystemId) => {
    const intel = W.intelOf(w, id), s = w.systems[id];
    if (!intel) return '<p>Nobody has looked. Send spies, or move closer.</p>';
    const d = W.defenseOf(w, id, plan?.approach), from = (f: string) => (f === 'raiders' ? ' <span class="war-warn">raiders</span>' : f === 'alert' ? ' <span class="hint">on alert</span>' : '');
    const ships = d.ships.map((x) => { const h = FLEET_SHIPS[x.typeId].hull; const own = intel === 2 ? fitted(x) : ''; return `<li><span>${nameOf(x.typeId)}${from(x.from)}${own}</span>${pips(h, h)}</li>`; }).join('');
    const sq = intel === 2 ? d.squadrons.map((x) => { const q = SQUADRONS[x.typeId]; return `<li><span>${q.name}${from(x.from)}</span><small>hull ${q.hull} · speed ${q.speed} · fighters ${dice(q.antiSquadron)} ships ${dice(q.battery)}</small></li>`; }).join('')
      : `<li><span>${d.squadrons.length} squadron${d.squadrons.length === 1 ? '' : 's'}</span><small>type unknown</small></li>`;
    return `<ul class="war-units">${ships}${sq}<li><span>Ground troops</span><small>${intel === 2 ? `${s.garrison} companies` : 'unknown'}</small></li></ul>
      ${s.crippled ? '<p class="good">The biggest ship starts at half hull.</p>' : ''}${intel === 2 ? `<p class="good">Spies' report good through turn ${s.intelUntil}: they place their ships first.</p>` : ''}`;
  };
  const crewLine = (w: War, kind: MissionKind) => `<span class="war-crew">${crewOf(w, kind).pilots.map((id) => portraitImg(w.pilots.find((p) => p.id === id)!, 26)).join('')}<span class="hint">+ medic</span>${btn(`crew-${kind}`, 'Change crew')}</span>`;
  const mission = (w: War, id: SystemId, kind: Exclude<MissionKind, 'defend'>, title: string, lines: string[], done: string | null) => {
    if (done) return `<p class="hint">${title}: ${done}.</p>`;
    if (!W.canFlyMission(w, id, kind)) return W.fightersReady(w) || w.used.ace ? '' : `<p class="hint">${title}: the fighters are resting this turn.</p>`;
    const pay = W.rewardOf(id, kind);
    return option(title, [...lines, ...(pay ? [`<span class="war-pay">Reward: ${W.rewardText(pay)}</span>`] : [])], btn(`fly-${kind}`, 'Fly it', true) + btn(`auto-${kind}`, 'Auto-resolve') + crewLine(w, kind));
  };
  /** What a ship carries into battle: its commander and upgrades. */
  const fitted = (x: Pick<W.WarShip, 'commander' | 'upgrades'>) => { const g = [...(x.commander ? [`★ ${COMMANDERS[x.commander].name}`] : []), ...(x.upgrades ?? []).map((u) => FLEET_UPGRADES[u].name)]; return g.length ? `<small class="yd-fit">${g.join(', ')}</small>` : ''; };
  const LEAD = 'A leader adds 1 hull. A veteran (initiative 4 or more) also adds one shot to each attack.';
  /** Who leads each squadron that goes. */
  const leaders = (w: War, p: Plan) => {
    const able = W.canLeadSquadrons(w, p.ships.map((x) => x.fleet)), now = W.leadersOf(w, p);
    if (!able.length) return `<div class="war-opt"><b>Squadron leaders</b><p class="hint">${W.fightersReady(w) ? 'Your pilots are with the main fleet, which isn\'t in this attack.' : 'Your pilots are resting this turn.'}</p></div>`;
    return `<div class="war-opt"><b>Squadron leaders</b>${p.squadrons.map((x, i) => `<label class="war-lead"><span>${nameOf(W.fleetOf(w, x.fleet)!.squadrons[x.i])}</span><select data-lead="${i}"><option value="">No leader</option>${able.map((q) => `<option value="${q.id}" ${now[i]?.id === q.id ? 'selected' : ''}>${q.name} · initiative ${q.initiative}</option>`).join('')}</select></label>`).join('')}
      <p class="hint">${LEAD} If the squadron is destroyed, its leader is picked up if you win and captured if you don't.</p></div>`;
  };
  const planPanel = (w: War, id: SystemId, p: Plan) => {
    const check = (what: string, ref: W.ShipRef, on: boolean, label: string) => `<button class="war-pick ${on ? 'on' : ''}" aria-pressed="${on}" data-act="plan-${what}-${ref.fleet}-${ref.i}">${label}</button>`;
    const bad = W.planProblem(w, id, p), names = shipNames(w);
    return `<div class="war-opt"><b>Who goes <small>${p.ships.length} of up to ${W.MAX_SHIPS} ships</small></b>${W.inReach(w, id).map((f) => `<p class="hint">${fleetTag(w, f.id)}, from ${W.SYSTEMS[f.at].name}</p><div class="war-shop">
        ${f.ships.map((x, i) => { const h = W.fullHull(x), ref = { fleet: f.id, i }; return check('ship', ref, p.ships.some(W.sameRef(ref)), `${names(ref)} ${pips(h - x.damage, h)}${fitted(x)}`); }).join('')}
        ${f.squadrons.map((t, i) => check('sq', { fleet: f.id, i }, p.squadrons.some(W.sameRef({ fleet: f.id, i })), nameOf(t))).join('')}</div>`).join('')}<p class="hint">Whoever stays behind is safe.</p></div>
      ${p.squadrons.length ? leaders(w, p) : ''}
      <div class="war-opt"><b>How you come in</b><div class="war-approach">${(Object.keys(W.APPROACHES) as W.Approach[]).map((a) => `<button class="war-pick ${p.approach === a ? 'on' : ''}" aria-pressed="${p.approach === a}" data-act="plan-how-${a}"><b>${W.APPROACHES[a].name}</b><small>${W.APPROACHES[a].text}</small></button>`).join('')}</div></div>
      <div class="war-opt"><b>They will have</b>${forces(w, id)}</div>
      ${bad ? `<p class="war-warn">${bad}</p>` : ''}<div class="war-btns">${btn('fight', 'Launch the attack', true, !!bad)}${btn('fight-auto', 'Auto-resolve', false, !!bad)}${btn('plan-cancel', 'Back')}</div>`;
  };
  /** What holding a system is worth, so it can be weighed before attacking. */
  const worth = (id: SystemId) => { const d = W.SYSTEMS[id]; return `<p>${d.gives}${d.pays ? ` <span class="war-pay">Pays +${d.pays} ${d.pays === 1 ? 'supply' : 'supplies'} a turn to whoever holds it.</span>` : ''}</p>`; };
  const enemyPanel = (w: War, id: SystemId) => {
    const s = w.systems[id], going = W.inReach(w, id), intel = W.intelOf(w, id);
    if (plan) return planPanel(w, id, plan);
    const jail = w.prison?.at === id ? mission(w, id, 'rescue', 'Break out the prisoners', [`${W.listed(W.held(w).map((p) => p.name))}: gone for good after turn ${w.prison.until}.`, 'Taking the system frees them too.'], null) || `<p class="war-warn">${W.listed(W.held(w).map((p) => p.name))} held here until turn ${w.prison.until}.</p>` : '';
    const over = W.fleetsAt(w, id), orbit = W.holdsOrbit(w, id), used = (x: W.Leader) => `The ${W.LEADERS[x].name} has given this turn's order.`;
    /** One of the three steps to taking a world. */
    const stage = (n: number, title: string, done: string, body: string) => `<li class="${done ? 'done' : ''}"><i>${done ? '✓' : n}</i><div><b>${title}</b>${done ? `<p class="good">${done}</p>` : body}</div></li>`;
    const wait = (text: string) => `<p class="hint">${text}</p>`;
    const space = !going.length ? wait('No fleet that can still act is next door.')
      : !W.needsBattle(w, id) ? `<p>Nobody guards it. Move a fleet in.</p><div class="war-btns">${going.map((f) => btn(`move-${f.id}-${id}`, `Send ${fleetTag(w, f.id)}`, true)).join('')}</div>`
      : w.used.admiral ? wait(used('admiral'))
      : `<p>Win: your fleet holds its orbit. Lose: its alert rises, and your ships keep their damage.</p><p class="war-pay">Salvage for each ship destroyed: Cutter +${W.SALVAGE.cutter}, Marauder +${W.SALVAGE.marauder}.</p><div class="war-btns">${btn('plan', 'Plan the attack', true)}</div>`;
    const noSkies = W.skiesProblem(w, id) ?? (w.used.ace ? used('ace') : !W.fightersReady(w) ? 'The fighters are resting this turn.' : !W.canFlyMission(w, id, 'skies') ? 'Your fighters are with the main fleet, too far away.' : null);
    const skies = noSkies ? wait(noSkies) : `<p>Destroy the air defenses. Win: soldiers can land, with one air strike, or two if nobody is lost.</p><p>Lose: another company digs in.</p><div class="war-btns">${btn('fly-skies', 'Fly it', true)}${btn('auto-skies', 'Auto-resolve')}</div>${crewLine(w, 'skies')}`;
    const noLand = W.groundProblem(w, id, 'capital');
    const capital = noLand ? wait(noLand) : `<p>Win: ${W.SYSTEMS[id].name} is yours, and a company stays to hold it.</p><p>Lose: another company digs in, but you keep the skies.</p>${squadOf(w).some((x) => w.soldiers.find((y) => y.id === x)!.cls === 'comms') ? `<p class="war-pay">${s.skies === 2 ? 'Two air strikes' : 'One air strike'} to call.</p>` : '<p class="war-warn">No comms specialist is going, so nobody can call an air strike.</p>'}${squadPick(w)}<div class="war-btns">${btn('ground-capital', 'Send them in', true)}${btn('gauto-capital', 'Auto-resolve')}</div>`;
    const noRaid = W.groundProblem(w, id, 'raid');
    return `${intel ? `<p class="war-level a${s.alert}"><b>${W.ALERT_NAME[s.alert]}.</b> ${W.ALERT_TEXT[s.alert]}</p>` : ''}${worth(id)}
      <ol class="war-stages">${stage(1, 'Space', orbit ? 'You hold its orbit while a fleet stays here. They can\'t bring in more soldiers.' : '', space)}${stage(2, 'Skies', s.skies ? `Yours while you hold its orbit${s.skies === 2 ? ', and won without a loss' : ''}.` : '', skies)}${stage(3, 'Capital', '', capital)}</ol>
      ${forces(w, id)}${jail}${over.map((f) => fleetPanel(w, f)).join('')}
      <h3>Prepare the way</h3>
      ${mission(w, id, 'spy', 'Spy flight', ['Win: see every fighter and company for 4 turns, and they place their ships first.', 'Lose, or leave a pilot behind: its alert rises.'], s.spied ? (intel === 2 ? 'done, the report is above' : 'done, and out of date') : null)}
      ${orbit ? '' : mission(w, id, 'sabotage', 'Sabotage', ['Win: its biggest ship starts the battle at half hull.', 'Lose, or leave a pilot behind: its alert rises.'], s.sabotaged ? (s.crippled ? 'done, its biggest ship is crippled' : 'done, and it failed') : null)}
      ${orbit ? '' : mission(w, id, 'strike', 'Strike the relays', ['Win: raiders next door can\'t reinforce it, and its alert drops.', 'Lose, or leave a pilot behind: its alert <b>rises</b> instead.'], s.struck ? (s.cut ? 'done, its calls for help are cut off' : 'done, and it failed') : null)}
      ${mission(w, id, 'convoy', 'Raid a supply convoy', ['Win: destroy both freighters and take their cargo.', 'Lose, or leave a pilot behind: its alert rises.'], w.turn < w.convoyOn ? `the next one runs on turn ${w.convoyOn}` : null)}
      ${s.skies ? '' : noRaid ? wait(`Reactor raid: ${noRaid[0].toLowerCase()}${noRaid.slice(1)}`) : option('Raid the reactor', ['Soldiers slip in, blow it up and get out. No air strikes.', 'Win: its air defenses have fewer fighters.', 'Lose, or leave someone behind: its alert rises.', squadPick(w)], btn('ground-raid', 'Send them in', true) + btn('gauto-raid', 'Auto-resolve'))}
      <p class="hint">Each leader gives one order a turn: the Admiral attacks, the Ace flies missions, the General sends soldiers. Pilots and soldiers travel with your main fleet.</p>`;
  };
  /** How often they have gone down since treatment. */
  const downs = (x: Soldier) => (x.downs ? `<small class="${atRisk(x) ? 'war-warn' : ''}">down ${x.downs} of ${MAX_DOWNS}${atRisk(x) ? ': once more kills them' : ''}</small>` : '');
  /** Who goes: up to four of those fit to. */
  const squadPick = (w: War) => {
    const now = squadOf(w), fit = w.soldiers.filter(canFight);
    return `<div class="war-shop war-squad" role="group" aria-label="Soldiers to send">${fit.map((x) => `<button class="war-pick ${now.includes(x.id) ? 'on' : ''}" aria-pressed="${now.includes(x.id)}" data-act="squad-${x.id}" ${!now.includes(x.id) && now.length >= SQUAD_SIZE ? 'disabled' : ''}>${soldierFace(x, 40, x.downs ? 'injured' : undefined)}<span>${x.name} <small>${roleName(x)}</small>${downs(x)}</span></button>`).join('')}</div><span class="hint">${now.length} of ${SQUAD_SIZE} going</span>`;
  };
  /** The soldiers, and the hospital they share with the pilots. */
  /** One of your fleets: what is in it, where it can go, and how it can be rearranged with others here. */
  const fleetPanel = (w: War, f: W.Fleet) => {
    const to = f.moved ? [] : W.SYSTEMS[f.at].links.filter((x) => W.canMove(w, f.id, x)), names = shipNames(w), key = `fleet-${f.id}`;
    const others = W.fleetsAt(w, f.at).filter((x) => x !== f);
    const places: (number | 'new')[] = [...others.map((x) => x.id), 'new'];
    const row = (what: 'ships' | 'squadrons', i: number, label: string) => {
      const ref = { fleet: f.id, i }, can = places.filter((x) => !W.transferProblem(w, what, ref, x));
      return can.length ? `<li><span>${label}</span><span class="war-btns">${can.map((x) => btn(`send-${what}-${f.id}-${i}-${x}`, `→ ${x === 'new' ? 'New fleet' : W.fleetName(x)}`)).join('')}</span></li>` : '';
    };
    const moves = f.ships.map((_, i) => row('ships', i, names({ fleet: f.id, i }))).join('') + f.squadrons.map((t, i) => row('squadrons', i, nameOf(t))).join('');
    return `<div class="war-opt war-fleet"><b>${fleetTag(w, f.id)}<small>${f.moved ? 'done for this turn' : 'can move'}</small></b>${fleetCard(w, f)}
      ${w.fleets.length > 1 && f.id === w.main ? '<p class="hint">★ The command ship is here, with your pilots, fighters and soldiers.</p>' : ''}
      ${to.length ? `<div class="war-btns"><span class="hint">Move to</span>${to.map((x) => btn(`move-${f.id}-${x}`, W.SYSTEMS[x].name)).join('')}</div>` : ''}
      ${others.some((x) => x.moved !== f.moved) ? '<p class="hint">Joining ships that have already moved uses up a fleet\'s own move.</p>' : ''}
      ${others.filter((x) => W.canMerge(w, x.id, f.id) && (f.id === w.main || x.id > f.id)).map((x) => btn(`merge-${x.id}-${f.id}`, `Merge ${W.fleetName(x.id)} into this one`)).join('')}
      ${W.canLead(w, f.id) ? btn(`main-${f.id}`, 'Bring the command ship here') : ''}
      ${moves ? `<details data-fold="${key}" ${folds.has(key) ? 'open' : ''}><summary>Split up or swap ships</summary><ul class="war-units">${moves}</ul></details>` : ''}</div>`;
  };
  const yourPanel = (w: War, id: SystemId) => {
    const here = W.fleetsAt(w, id), come = W.inReach(w, id);
    return `${worth(id)}${here.map((f) => fleetPanel(w, f)).join('')}
      ${come.length ? option('Move a fleet here', ['A fleet moves one system a turn, and defends the system it ends at.'], come.map((f) => btn(`move-${f.id}-${id}`, `${fleetTag(w, f.id)}, from ${W.SYSTEMS[f.at].name}`)).join('')) : here.length ? '' : '<p class="hint">No fleet can get here this turn.</p>'}
      ${here.length ? '' : `<p class="hint">${id === 'haven' ? 'Only the home guard defends Haven.' : 'No fleet defends this system. Your fighters can, if raiders come.'}</p>`}`;
  };
  const attackPanel = (w: War) => {
    const id = w.attack!, name = W.SYSTEMS[id].name, r = w.raiders.find((x) => x.id === w.attacker)!, here = W.fleetsAt(w, id), f = W.fleetFight(w, id);
    const who = `<p>${list(r.ships)} with ${list(r.squadrons)}.</p>`;
    const stake = id === 'haven' ? 'Lose: Haven falls and <b>the war is lost</b>.' : w.systems[id].owner === 'enemy' ? 'Lose: your ships fall back to Haven, and its orbit and skies are lost.' : `Lose: ${name} falls.`;
    if (here.length || id === 'haven') return `${who}${option(here.length ? `${W.listed(here.map((x) => W.fleetName(x.id)))} ${here.length > 1 ? 'are' : 'is'} here${f.mine.ships.includes(null) ? ', with the home guard' : ''}` : 'No fleet is here: the home guard fights', [`You have: ${list(f.setup.fleets.p1)}.`, ...(f.mine.leaders.some(Boolean) ? [`Leading your squadrons: ${W.listed(f.setup.leaders!.p1.flatMap((x) => (x ? [x.name] : [])))}.`] : []), `Win: the raiders are driven off.`, stake], btn('fight', 'Command it', true) + btn('fight-auto', 'Auto-resolve'))}`;
    return `${who}${W.canScramble(w) ? option('Send the squadron', ['Win: they hold the system, then rest for a turn.', stake], btn('fly-defend', 'Fly it', true) + btn('auto-defend', 'Auto-resolve') + crewLine(w, 'defend')) : '<p class="war-warn">No fleet is here, and the fighters are still resting.</p>'}
      ${option('Let it fall', [`You lose ${name} without a fight. You can take it back.`], btn('abandon', 'Pull out'))}`;
  };

  const line = (l: War['log'][number], text = l.text) => `<li class="${l.good === undefined ? '' : l.good ? 'good' : 'bad'}">${text}</li>`;
  const endPanel = (w: War) => `<h2 class="war-end ${w.result}">${w.result === 'won' ? 'War won' : 'War lost'}</h2><p class="lead">${W.LEVELS[w.level].name}</p><p>${w.why}</p>${btn('new', 'Start a new war', true)}`;
  const fleetCard = (w: War, f: W.Fleet) => { const names = shipNames(w); return `<ul class="war-units">${f.ships.map((x, i) => { const h = W.fullHull(x); return `<li><span>${names({ fleet: f.id, i })}${x.commander ? ` <small>★ ${COMMANDERS[x.commander].name}</small>` : ''}</span>${pips(h - x.damage, h)}</li>`; }).join('')}${f.squadrons.length ? `<li><span>${list(f.squadrons)}</span></li>` : ''}</ul>`; };
  /** Ending the turn, always in the same place, and what would go unused. */
  const endBar = (w: War) => { const idle = w.fleets.filter((f) => !f.moved).length; return `<div class="war-endturn"><span class="hint">${(() => { const left = (Object.keys(W.LEADERS) as W.Leader[]).filter((x) => !w.used[x]).map((x) => W.LEADERS[x].name); return left.length ? `Orders left: ${left.join(', ')}` : 'All orders given'; })()} · ${idle ? `${idle} of ${w.fleets.length} fleet${w.fleets.length > 1 ? 's' : ''} can move` : 'fleets done'}</span>${btn('end', 'End turn', true)}</div>`; };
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
    const w = war!, sys = W.SYSTEMS[picked], s = w.systems[picked], news = place === 'map' ? w.log.slice(seen) : [];
    const panel = w.result ? endPanel(w) : place === 'bridge' ? bridgePanel(w)
      : `<h2>${plan ? `Plan: ${sys.name}` : w.attack ? `Raiders attack ${sys.name}` : sys.name}</h2><p class="lead">${w.attack ? 'Answer it to end the turn' : `${sys.role}${s.owner === 'you' ? ' · yours' : ''}`}</p>${w.attack ? attackPanel(w) : s.owner === 'you' ? yourPanel(w, picked) : enemyPanel(w, picked)}`;
    const scroll = root.querySelector('.war-side')?.scrollTop ?? 0;
    root.innerHTML = `<div class="war-stage"></div><header class="ix-head"><div><h1>${place === 'bridge' ? 'The Long Watch' : 'Star map'}</h1><p>${place === 'bridge' ? 'Bridge' : ''}</p></div></header>
      <aside class="ix-panel war-side">${news.length ? `<ul class="war-news">${news.map((l) => line(l)).join('')}</ul>` : ''}${panel}${W.canPlay(w) && !plan ? endBar(w) : ''}</aside>`;
    root.querySelector('.war-stage')!.append(map.el);
    root.querySelector('.war-side')!.scrollTop = plan || stay ? scroll : 0;
    root.querySelectorAll<HTMLDetailsElement>('[data-fold]').forEach((x) => { x.ontoggle = () => { if (x.open) folds.add(x.dataset.fold!); else folds.delete(x.dataset.fold!); }; });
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

  async function act(a: string) {
    if (root.classList.contains('war-busy')) return;
    const w = war!, id = picked;
    if (a === 'go-map') goTo('map');
    else if (a.startsWith('todo-')) { const n = attention(w)[Number(a.slice(5))]; if (n?.at) picked = n.at; if (n) goTo(n.place); }
    else if (a === 'new' || a === 'new-ask') {
      const level = await pickLevel(!w.result);
      if (!level) return;
      war = W.newWar(seed(), level); seen = 0; crews = {}; squad = null; plan = null; picked = 'haven'; save(war); leave(); place = 'bridge'; enter();
    }
    else if (a === 'fight' || a === 'fight-auto') fight(id, a === 'fight');
    else if (a.startsWith('fly-') || a.startsWith('auto-')) { const [how, kind] = a.split('-'); fly(w.attack ?? id, kind as MissionKind, how === 'fly'); }
    else if (a.startsWith('crew-')) chooseCrew(a.slice(5) as MissionKind);
    else if (a === 'plan') { plan = W.fullPlan(w, id); draw(); }
    else if (a === 'plan-cancel') { plan = null; draw(); }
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
    else if (a.startsWith('move-')) { const [, f, to] = a.split('-'); picked = to as SystemId; here(W.move(w, Number(f), to as SystemId)); }
    else if (a.startsWith('send-')) { const [, what, f, i, to] = a.split('-'); arrange(W.transfer(w, what as 'ships' | 'squadrons', { fleet: Number(f), i: Number(i) }, to === 'new' ? 'new' : Number(to))); }
    else if (a.startsWith('merge-')) { const [, from, to] = a.split('-'); arrange(W.merge(w, Number(from), Number(to))); }
    else if (a.startsWith('main-')) arrange(W.makeMain(w, Number(a.slice(5))));
    else if (a === 'end') here(W.endTurn(w));
    else if (a === 'abandon') here(W.abandon(w));
  }
  enter();
}
