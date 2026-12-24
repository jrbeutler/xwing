// The war's places (rules in rules.ts), under one command bar: the bridge, the star map, the hangar, the pilots and the
// shipyard. The bridge and the map share a view: the map is the hologram on the bridge's table. Battles are played by
// the fleet and squadron games through WarNav, or auto-resolved.
import { COMMANDERS, FLEET_SHIPS, FLEET_UPGRADES, SQUADRONS } from '@xw/fleet';
import { SHIP_TYPES, UPGRADES, type CampaignMission } from '@xw/engine';
import { crewPicker, openWarDeck, type WarDeck } from '../campaign';
import { ask } from '../dialog';
import { portraitImg } from '../portraits';
import { hideBar, showBar, travel } from '../shell';
import { attention, badgeFor, type WarPlace } from './attention';
import { autoFleet, autoMission } from './auto';
import { hullPips as pips, openShipyard, shipNames } from './shipyard';
import { warMap, type MapGroup, type MapView } from './warMap';
import * as W from './rules';
import type { Crew, FleetFight, FleetReport, MissionKind, MissionResult, Plan, Purchase, SystemId, War } from './rules';

export interface WarNav {
  fight(f: FleetFight, done: (r: FleetReport) => void): void;
  fly(m: CampaignMission, done: (r: MissionResult) => void): void;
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
const crewOf = (w: War, kind: MissionKind): Crew => { const c = crews[kind]; return c && W.crewStands(w, kind, c) ? c : W.suggestCrew(w, kind); };
const PLACE_NAME: Record<WarPlace, string> = { bridge: 'Bridge', map: 'Map', hangar: 'Hangar', pilots: 'Pilots', shipyard: 'Shipyard' };
const MISSION_NAME: Record<MissionKind, string> = { spy: 'Spy flight', strike: 'Relay strike', sabotage: 'Sabotage', rescue: 'Jailbreak', convoy: 'Convoy raid', defend: 'Defense' };

/** Where the war in progress stands, for the main menu; null if there is none. */
export function warStatus(): string | null {
  const w = war ?? load();
  return !w || w.result ? null : `Turn ${w.turn} of ${W.LAST_TURN} · the fleet is at ${W.SYSTEMS[w.fleet.at].name}${w.attack ? ` · raiders at ${W.SYSTEMS[w.attack].name}!` : ''}`;
}

export function openWar(nav: WarNav, start: WarPlace) {
  document.getElementById('war')?.remove();
  if (!war) { war = load() ?? W.newWar(seed()); seen = war.log.length; }
  seen = Math.min(seen, war.log.length);
  const root = document.createElement('div');
  root.id = 'war';
  root.className = 'war-screen';
  let place: WarPlace = start, deck: WarDeck | null = null, yard: { close(): void } | null = null;
  const onDeck = (p: WarPlace) => p === 'hangar' || p === 'pilots', atTable = (p: WarPlace) => p === 'bridge' || p === 'map';
  let picked: SystemId = war.attack ?? war.fleet.at;
  /** The attack being planned at `picked`. */
  let plan: Plan | null = null;
  const map = warMap();
  map.onPick = (id) => { if (war!.attack || war!.result) return; picked = id as SystemId; plan = null; draw(); };
  map.onTable = () => goTo('map');

  /** The bar, brought up to date with the war. */
  const bar = () => {
    const w = war!, todo = attention(w), on = (id: WarPlace) => badgeFor(todo, id);
    showBar({
      on: place,
      places: [
        { id: 'bridge', label: 'Bridge', icon: 'bridge' }, { id: 'map', label: 'Map', icon: 'map', ...on('map') }, { id: 'hangar', label: 'Hangar', icon: 'hangar', ...on('hangar') },
        { id: 'pilots', label: 'Pilots', icon: 'pilots', ...on('pilots') }, { id: 'shipyard', label: 'Shipyard', icon: 'shipyard', ...on('shipyard') },
      ],
      stats: [{ label: 'Turn', value: `${w.turn}/${W.LAST_TURN}` }, { label: 'Supplies', value: `${w.supplies} <small>+${W.income(w)}</small>` }, { label: 'Troops', value: String(w.troops) }],
      menu: [{ label: 'New war', act: () => void act('new-ask') }, { label: 'Main menu', act: () => { close(); nav.back(); } }],
      go: (id) => goTo(id as WarPlace),
    });
  };
  /** Take the current place off the screen. */
  const leave = () => { root.remove(); deck?.close(); deck = null; yard?.close(); yard = null; };
  /** Off to a battle. */
  const close = () => { gone = true; leave(); hideBar(); };
  let gone = false;
  const keep = (next: War) => { war = next; save(next); };
  function enter() {
    if (atTable(place)) { document.body.append(root); map.look(place as 'bridge' | 'map', false); draw(); }
    else if (onDeck(place)) openBay();
    else yard = openShipyard({ get: () => war!, keep: (next) => { keep(next); bar(); } });
    bar();
  }
  /** To another place: one camera move where the two share a view, otherwise a short fade. */
  function goTo(to: WarPlace) {
    if (to === place || root.classList.contains('war-busy')) return;
    const from = place;
    place = to;
    if (atTable(from) && atTable(to)) { if (to === 'bridge') plan = null; map.look(to as 'bridge' | 'map', true); draw(); }
    else if (onDeck(from) && onDeck(to)) { deck?.room(to === 'pilots' ? 'crew' : undefined); bar(); }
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
        save: (x) => keep({ ...w, ...(x.roster ? { pilots: x.roster } : {}), ...(x.squadron ? { squadron: { ...w.squadron, hangar: x.squadron.hangar, stock: x.squadron.stock } } : {}) }) };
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
      moved: (r) => { place = r === 'crew' || r === 'med' ? 'pilots' : 'hangar'; bar(); },
      failed: () => goTo('bridge'),
    }, place === 'pilots' ? 'crew' : undefined);
  };

  const mapView = (w: War): MapView => {
    const raidersAt = W.raidersSeen(w) ? w.attack ?? w.raiders!.at : null;
    return {
      here: { at: w.fleet.at, ships: w.fleet.ships.map((x) => x.typeId) },
      lanes: W.SYSTEM_IDS.flatMap((a) => W.SYSTEMS[a].links.filter((b) => a < b).map((b): [string, string] => [a, b])),
      next: raidersAt && !w.attack && w.raiders!.next && w.systems.relay.owner === 'you' ? [raidersAt, w.raiders!.next] : null,
      systems: W.SYSTEM_IDS.map((id) => {
        const d = W.SYSTEMS[id], s = w.systems[id], intel = W.intelOf(w, id), groups: MapGroup[] = [];
        if (w.fleet.at === id) groups.push({ side: 'you', ships: w.fleet.ships.map((x) => x.typeId), squadrons: w.fleet.squadrons });
        else if (id === 'haven' && w.reserve.length) groups.push({ side: 'you', ships: w.reserve.map((x) => x.typeId), squadrons: [] });
        if (s.owner === 'enemy') groups.push(intel ? { side: 'enemy', ships: s.ships, squadrons: intel === 2 ? s.squadrons : [] } : { side: 'enemy', ships: null, squadrons: [] });
        if (raidersAt === id) groups.push({ side: 'raiders', ships: w.raiders!.ships, squadrons: w.raiders!.squadrons });
        const fighters = s.owner === 'you' ? '' : intel === 2 ? list(s.squadrons) : intel ? `${s.squadrons.length} squadron${s.squadrons.length === 1 ? '' : 's'}, type unknown` : 'No reports';
        const marks = [s.cut && 'Relays down', s.crippled && 'Ship crippled', s.foothold && 'Way station held', w.prison?.at === id && 'Pilots held here'].filter(Boolean).join(' · ');
        return { id, x: d.x, y: d.y, owner: s.owner, known: intel > 0, picked: id === picked, near: W.reachable(w, id), hit: w.attack === id, groups,
          label: `<b>${d.name}</b><span class="a${s.owner === 'you' || !intel ? 1 : s.alert}">${s.owner === 'you' ? d.role : intel ? W.ALERT_NAME[s.alert] : 'Unknown'}</span>${d.pays ? `<small class="pay">+${d.pays} a turn</small>` : ''}${fighters ? `<small>${fighters}</small>` : ''}${marks ? `<small class="mk">${marks}</small>` : ''}` };
      }),
    };
  };

  /** One choice: what it is, what's at stake, and its buttons. */
  const option = (title: string, lines: string[], buttons: string) =>
    `<div class="war-opt"><b>${title}</b>${lines.map((l) => `<p>${l}</p>`).join('')}<div class="war-btns">${buttons}</div></div>`;
  const btn = (act: string, label: string, main = false, off = false) => `<button class="${main ? 'go' : 'opt mini'}" data-act="${act}" ${off ? 'disabled' : ''}>${label}</button>`;
  const oddsText = (o: ReturnType<typeof W.landingOdds>) => `<b>${o.chance}%</b> landing <span class="hint">(${o.parts.map((p) => `${p.label} ${p.value >= 0 ? '+' : ''}${p.value}`).join(', ')})</span>`;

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
  /** Without a spy's report the garrison is a guess, so the odds are a range. */
  const landing = (w: War, id: SystemId, p?: Plan) => {
    if (W.intelOf(w, id) === 2) return oddsText(W.landingOdds(w, id, p));
    const [lo, hi] = [5, 2].map((n) => W.landingOdds(w, id, p, n).chance);
    return `<b>${lo}–${hi}%</b> landing <span class="hint">(ground troops unknown)</span>`;
  };
  const crewLine = (w: War, kind: MissionKind) => `<span class="war-crew">${crewOf(w, kind).pilots.map((id) => portraitImg(w.pilots.find((p) => p.id === id)!, 26)).join('')}<span class="hint">+ medic</span>${btn(`crew-${kind}`, 'Change crew')}</span>`;
  const mission = (w: War, id: SystemId, kind: Exclude<MissionKind, 'defend'>, title: string, lines: string[], done: string | null) => {
    if (done) return `<p class="hint">${title}: ${done}.</p>`;
    if (!W.canFlyMission(w, id, kind)) return W.fightersReady(w) ? '' : `<p class="hint">${title}: the fighters are resting this turn.</p>`;
    const pay = W.rewardOf(id, kind);
    return option(title, [...lines, ...(pay ? [`<span class="war-pay">Reward: ${W.rewardText(pay)}</span>`] : [])], btn(`fly-${kind}`, 'Fly it', true) + btn(`auto-${kind}`, 'Auto-resolve') + crewLine(w, kind));
  };
  /** What a ship carries into battle: its commander and upgrades. */
  const fitted = (x: Pick<W.WarShip, 'commander' | 'upgrades'>) => { const g = [...(x.commander ? [`★ ${COMMANDERS[x.commander].name}`] : []), ...(x.upgrades ?? []).map((u) => FLEET_UPGRADES[u].name)]; return g.length ? `<small class="yd-fit">${g.join(', ')}</small>` : ''; };
  const planPanel = (w: War, id: SystemId, p: Plan) => {
    const check = (what: string, i: number, on: boolean, label: string) => `<button class="war-pick ${on ? 'on' : ''}" aria-pressed="${on}" data-act="plan-${what}-${i}">${label}</button>`;
    const bad = W.planProblem(w, p);
    return `<div class="war-opt"><b>Who goes</b><div class="war-shop">${w.fleet.ships.map((x, i) => { const h = W.fullHull(x); return check('ship', i, p.ships.includes(i), `${shipNames(w).fleet[i]} ${pips(h - x.damage, h)}${fitted(x)}`); }).join('')}
        ${w.fleet.squadrons.map((t, i) => check('sq', i, p.squadrons.includes(i), nameOf(t))).join('')}</div><p class="hint">Whoever stays behind is safe.</p></div>
      <div class="war-opt"><b>How you come in</b><div class="war-approach">${(Object.keys(W.APPROACHES) as W.Approach[]).map((a) => `<button class="war-pick ${p.approach === a ? 'on' : ''}" aria-pressed="${p.approach === a}" data-act="plan-how-${a}"><b>${W.APPROACHES[a].name}</b><small>${W.APPROACHES[a].text}</small></button>`).join('')}</div></div>
      <div class="war-opt"><b>Landing force</b><div class="war-btns">${btn('plan-troops-down', '−', false, p.troops < 1)}<b>${p.troops}</b> of ${w.troops} companies${btn('plan-troops-up', '+', false, p.troops >= w.troops)}</div><p>${landing(w, id, p)}</p><p class="hint">A failed landing costs a third of them.</p></div>
      <div class="war-opt"><b>They will have</b>${forces(w, id)}</div>
      ${bad ? `<p class="war-warn">${bad}</p>` : ''}<div class="war-btns">${btn('fight', 'Launch the attack', true, !!bad)}${btn('fight-auto', 'Auto-resolve', false, !!bad)}${btn('plan-cancel', 'Back')}</div>`;
  };
  /** What holding a system is worth, so it can be weighed before attacking. */
  const worth = (id: SystemId) => { const d = W.SYSTEMS[id]; return `<p>${d.gives}${d.pays ? ` <span class="war-pay">Pays +${d.pays} ${d.pays === 1 ? 'supply' : 'supplies'} a turn to whoever holds it.</span>` : ''}</p>`; };
  const enemyPanel = (w: War, id: SystemId) => {
    const s = w.systems[id], near = W.reachable(w, id), intel = W.intelOf(w, id);
    if (plan) return planPanel(w, id, plan);
    const jail = w.prison?.at === id ? mission(w, id, 'rescue', 'Break out the prisoners', [`${W.listed(W.held(w).map((p) => p.name))}: gone for good after turn ${w.prison.until}.`, 'Taking the system frees them too.'], null) || `<p class="war-warn">${W.listed(W.held(w).map((p) => p.name))} held here until turn ${w.prison.until}.</p>` : '';
    return `${intel ? `<p class="war-level a${s.alert}"><b>${W.ALERT_NAME[s.alert]}.</b> ${W.ALERT_TEXT[s.alert]}</p>` : ''}${worth(id)}${forces(w, id)}${jail}
      ${near ? (W.needsBattle(w, id) ? option('Attack with the fleet', [`Win: your troops land. ${landing(w, id)}`, 'Lose: its alert rises, and your ships keep their damage.', `<span class="war-pay">Salvage for each ship destroyed: Cutter +${W.SALVAGE.cutter}, Marauder +${W.SALVAGE.marauder}.</span>`], btn('plan', 'Plan the attack', true))
        : option('Land the troops', ['Its orbit is undefended.', landing(w, id), 'Fail: you lose a third of your companies.'], btn('land', 'Land', true, !w.troops))) : ''}
      ${mission(w, id, 'spy', 'Spy flight', ['Win: see every fighter and company for 4 turns, +20% landing, and they place their ships first.', 'Lose, or leave a pilot behind: its alert rises.'], s.spied ? (intel === 2 ? 'done, the report is above' : 'done, and out of date') : null)}
      ${mission(w, id, 'sabotage', 'Sabotage', ['Win: its biggest ship starts the battle at half hull.', 'Lose, or leave a pilot behind: its alert rises.'], s.sabotaged ? (s.crippled ? 'done, its biggest ship is crippled' : 'done, and it failed') : null)}
      ${mission(w, id, 'strike', 'Strike the relays', ['Win: raiders next door can\'t reinforce it, and its alert drops.', 'Lose, or leave a pilot behind: its alert <b>rises</b> instead.'], s.struck ? (s.cut ? 'done, its calls for help are cut off' : 'done, and it failed') : null)}
      ${mission(w, id, 'convoy', 'Raid a supply convoy', ['Win: destroy both freighters and take their cargo.', 'Lose, or leave a pilot behind: its alert rises.'], w.turn < w.convoyOn ? `the next one runs on turn ${w.convoyOn}` : null)}
      ${s.raided ? `<p class="hint">Way station raid: done${s.foothold ? ', you hold it (+35% landing)' : ', and it failed'}.</p>`
        : near ? (() => { const o = W.raidOdds(w, id); return option('Troops take the way station', [`<b>${o.clean}%</b> unseen: +35% landing, and its alert drops.`, `<b>${o.seen}%</b> seen: +35% landing, but its alert rises.`, `<b>${o.fail}%</b> beaten: lose a company, and its alert rises.`], btn('raid', 'Send them', true, !w.troops)); })() : ''}
      <p class="hint">${near ? 'Each choice takes the whole turn. Each mission can be tried once here; convoys run every few turns.' : 'Too far for the fleet. Spies can reach two systems away; everything else needs you next door.'}</p>`;
  };
  const yourPanel = (w: War, id: SystemId) => {
    const gives = worth(id);
    if (w.fleet.at === id) return `${gives}${option('Hold here', ['End the turn without moving. Your fleet defends this system.'], btn('hold', 'End turn', true))}<p class="hint">To act, pick a system joined to this one.</p>`;
    return gives + (W.reachable(w, id) ? option('Move the fleet here', ['Takes the turn. Your fleet defends the system it is at.'], btn('move', 'Move', true)) : '<p class="hint">Out of reach this turn: the fleet moves one system at a time.</p>');
  };
  const attackPanel = (w: War) => {
    const id = w.attack!, name = W.SYSTEMS[id].name, r = w.raiders!;
    const who = `<p>${list(r.ships)} with ${list(r.squadrons)}.</p>`;
    const stake = id === 'haven' ? 'Lose: Haven falls and <b>the war is lost</b>.' : `Lose: ${name} falls.`;
    if (w.fleet.at === id || id === 'haven') return `${who}${option(w.fleet.at === id ? 'Your fleet is here' : 'Your fleet is away: the home guard fights', [`Win: the raiders are driven off.`, stake], btn('fight', 'Command it', true) + btn('fight-auto', 'Auto-resolve'))}`;
    return `${who}${W.canScramble(w) ? option('Send the squadron', ['Win: they hold the system, then rest for a turn.', stake], btn('fly-defend', 'Fly it', true) + btn('auto-defend', 'Auto-resolve') + crewLine(w, 'defend')) : '<p class="war-warn">Your fleet is away and the fighters are still resting.</p>'}
      ${option('Let it fall', [`You lose ${name} without a fight. You can take it back.`], btn('abandon', 'Pull out'))}`;
  };

  const line = (l: War['log'][number], text = l.text) => `<li class="${l.good === undefined ? '' : l.good ? 'good' : 'bad'}">${text}</li>`;
  const endPanel = (w: War) => `<h2 class="war-end ${w.result}">${w.result === 'won' ? 'War won' : 'War lost'}</h2><p>${w.why}</p>${btn('new', 'Start a new war', true)}`;
  const fleetCard = (w: War) => `<ul class="war-units">${w.fleet.ships.map((x, i) => { const h = W.fullHull(x); return `<li><span>${shipNames(w).fleet[i]}${x.commander ? ` <small>★ ${COMMANDERS[x.commander].name}</small>` : ''}</span>${pips(h - x.damage, h)}</li>`; }).join('')}<li><span>${list(w.fleet.squadrons)}</span></li></ul>`;
  /** The bridge: the war at a glance, and what needs doing, each a way to the place that does it. */
  const bridgePanel = (w: War) => {
    const todo = attention(w);
    return `<h2>${w.turn === 1 && !w.log.length ? 'Welcome aboard' : `Turn ${w.turn}`}</h2>
      <p class="lead">Take <b>Blackreef</b> before the Tyrant arrives at the end of turn ${W.LAST_TURN}. Don't lose <b>Haven</b>.</p>
      ${btn('go-map', 'Open the star map', true)}
      <h3>Needs your attention</h3>
      ${todo.length ? `<ul class="war-todo">${todo.map((n, i) => `<li><button class="${n.kind}" data-act="todo-${i}"><span>${n.text}</span><small>${PLACE_NAME[n.place]} ›</small></button></li>`).join('')}</ul>` : '<p class="ix-empty">Nothing waiting. The next move is yours.</p>'}
      <h3>Your fleet <small>at ${W.SYSTEMS[w.fleet.at].name}</small></h3>${fleetCard(w)}
      ${w.log.length ? `<h3>War log</h3><ul class="war-log">${[...w.log].reverse().map((l) => line(l, `<small>Turn ${l.turn}</small> ${l.text}`)).join('')}</ul>` : ''}`;
  };

  function draw() {
    const w = war!, sys = W.SYSTEMS[picked], s = w.systems[picked], news = place === 'map' ? w.log.slice(seen) : [];
    const panel = w.result ? endPanel(w) : place === 'bridge' ? bridgePanel(w)
      : `<h2>${plan ? `Plan: ${sys.name}` : w.attack ? `Raiders attack ${sys.name}` : sys.name}</h2><p class="lead">${w.attack ? 'Answer it to end the turn' : `${sys.role}${s.owner === 'you' ? ' · yours' : ''}`}</p>${w.attack ? attackPanel(w) : s.owner === 'you' ? yourPanel(w, picked) : enemyPanel(w, picked)}`;
    const scroll = root.querySelector('.war-side')?.scrollTop ?? 0;
    root.innerHTML = `<div class="war-stage"></div><header class="ix-head"><div><h1>${place === 'bridge' ? 'The Long Watch' : 'Star map'}</h1><p>${place === 'bridge' ? 'Bridge' : ''}</p></div></header>
      <aside class="ix-panel war-side">${news.length ? `<ul class="war-news">${news.map((l) => line(l)).join('')}</ul>` : ''}${panel}</aside>`;
    root.querySelector('.war-stage')!.append(map.el);
    root.querySelector('.war-side')!.scrollTop = plan ? scroll : 0;
    map.show(mapView(w));
    root.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((b) => { b.onclick = () => void act(b.dataset.act!); });
    bar();
  }

  async function act(a: string) {
    if (root.classList.contains('war-busy')) return;
    const w = war!, id = picked;
    if (a === 'go-map') goTo('map');
    else if (a.startsWith('todo-')) { const n = attention(w)[Number(a.slice(5))]; if (n?.at) picked = n.at; if (n) goTo(n.place); }
    else if (a === 'new' || (a === 'new-ask' && await ask('Start a new war?', 'New war', 'This war will be lost.'))) { war = W.newWar(seed()); seen = 0; crews = {}; plan = null; picked = 'haven'; save(war); leave(); place = 'bridge'; enter(); }
    else if (a === 'fight' || a === 'fight-auto') fight(id, a === 'fight');
    else if (a.startsWith('fly-') || a.startsWith('auto-')) { const [how, kind] = a.split('-'); fly(w.attack ?? id, kind as MissionKind, how === 'fly'); }
    else if (a.startsWith('crew-')) chooseCrew(a.slice(5) as MissionKind);
    else if (a === 'plan') { plan = W.fullPlan(w); draw(); }
    else if (a === 'plan-cancel') { plan = null; draw(); }
    else if (a.startsWith('plan-') && plan) {
      const [, what, v] = a.split('-');
      const flip = (xs: number[], i: number) => (xs.includes(i) ? xs.filter((x) => x !== i) : [...xs, i].sort((p, q) => p - q));
      if (what === 'ship') plan = { ...plan, ships: flip(plan.ships, Number(v)) };
      else if (what === 'sq') plan = { ...plan, squadrons: flip(plan.squadrons, Number(v)) };
      else if (what === 'how') plan = { ...plan, approach: v as Plan['approach'] };
      else plan = { ...plan, troops: plan.troops + (v === 'up' ? 1 : -1) };
      draw();
    }
    else if (a === 'land') here(W.landAgain(w, id));
    else if (a === 'raid') here(W.raid(w, id));
    else if (a === 'move') here(W.move(w, id));
    else if (a === 'hold') here(W.hold(w));
    else if (a === 'abandon') here(W.abandon(w));
  }
  enter();
}
