// The star map's controls (rules in rules.ts, advice in advice.ts, the hologram in warMap.ts). Three things can be on show: every
// world, with the best order for each leader; one world, with a card for each thing to do there; or one order, ready to give.
// It only builds the page: `data-act` buttons are handled in warUi.ts.
import './shipyard.css';
import './map.css';
import { COMMANDERS, FLEET_SHIPS, FLEET_UPGRADES, SQUADRONS } from '@xw/fleet';
import { CLASSES, MAX_DOWNS, SQUAD_SIZE } from '@xw/ground';
import { portraitImg } from '../portraits';
import { soldierFace } from '../soldierFaces';
import { odds, oddsText, type Advice, type OrderKind } from './advice';
import { attention } from './attention';
import * as W from './rules';
import type { Crew, Leader, MissionKind, Plan, SystemId, War } from './rules';
import { hullPips as pips, shipNames } from './shipyard';
import { atRisk, canFight, roleName } from './soldiers';

/** `fleet`: that fleet's ships, to rearrange. */
export type Sheet = Exclude<OrderKind, 'move'> | 'defend' | 'fleet';
export interface MapState {
  w: War; advice: Advice[];
  /** The world being looked at, and the order being given there. */
  at: SystemId | null; sheet: Sheet | null; fleet: number; plan: Plan | null;
  crew(kind: MissionKind): Crew; squad: string[];
  news: War['log'];
}

const nameOf = (t: string) => (FLEET_SHIPS[t] ?? SQUADRONS[t]).name;
/** "Marauder Gunship, 2 × Cutter Raider". */
export const list = (types: string[]) => [...new Set(types)].map((t) => { const n = types.filter((x) => x === t).length; return `${n > 1 ? `${n} × ` : ''}${nameOf(t)}`; }).join(', ') || 'none';
/** A fleet's name; a star marks the main one where there are several. */
export const fleetTag = (w: War, id: number) => `${W.fleetName(id)}${w.fleets.length > 1 && id === w.main ? ' ★' : ''}`;
/** What a ship carries into battle: its commander and upgrades. */
const fitted = (x: Pick<W.WarShip, 'commander' | 'upgrades'>) => { const g = [...(x.commander ? [`★ ${COMMANDERS[x.commander].name}`] : []), ...(x.upgrades ?? []).map((u) => FLEET_UPGRADES[u].name)]; return g.length ? `<small class="yd-fit">${g.join(', ')}</small>` : ''; };
export const fleetCard = (w: War, f: W.Fleet) => { const names = shipNames(w); return `<ul class="war-units">${f.ships.map((x, i) => { const h = W.fullHull(x); return `<li><span>${names({ fleet: f.id, i })}${x.commander ? ` <small>★ ${COMMANDERS[x.commander].name}</small>` : ''}</span>${pips(h - x.damage, h)}</li>`; }).join('')}${f.squadrons.length ? `<li><span>${list(f.squadrons)}</span></li>` : ''}</ul>`; };

const svg = (body: string, size: number) => `<svg class="ui-ic" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
const LEADER_ICON: Record<Leader, string> = {
  admiral: '<path d="M2 14h20l-4 5H6z"/><path d="M7 14v-4h7v4M10 10V6"/>', ace: '<path d="M12 2l2 7 7 6v2l-7-2v4l2 2H8l2-2v-4l-7 2v-2l7-6z"/>', general: '<path d="M4 15a8 8 0 0 1 16 0v2H4z"/><path d="M12 7v5M4 17l2 3h12l2-3"/>',
};
export const leaderIcon = (l: Leader, size = 22) => svg(LEADER_ICON[l], size);
const LEADER_OF: Record<Exclude<Sheet, 'fleet'>, Leader> = { attack: 'admiral', breakthrough: 'admiral', skies: 'ace', spy: 'ace', strike: 'ace', sabotage: 'ace', rescue: 'ace', convoy: 'ace', defend: 'ace', capital: 'general', raid: 'general' };

/** What each order is called, and what rides on it. */
const ORDER: Record<Exclude<Sheet, 'fleet' | 'defend'>, { title: string; card: string; win: string; lose: string; pick: string }> = {
  attack: { title: 'Attack its fleet', card: 'Destroy the ships in orbit.', win: 'Your fleet holds its orbit. Ships you destroy are salvaged for supplies.', lose: 'Its alert rises, and your ships keep their damage.', pick: 'Plan the attack' },
  breakthrough: { title: 'Breakthrough', card: 'Win its space, then its skies at once. It saves a turn, and takes the order of both the Admiral and the Ace.', win: 'The squadron goes straight for the skies. Lose no ship and the defense is a fighter short.', lose: 'The squadron never launches, and both orders are spent.', pick: 'Plan the breakthrough' },
  skies: { title: 'Win its skies', card: 'Your fighters destroy the air defenses, so soldiers can land.', win: 'Soldiers can land next turn, with an air strike. Two if nobody is lost.', lose: 'Another company digs in.', pick: 'Choose pilots' },
  capital: { title: 'Take its capital', card: 'Your soldiers storm the command center.', win: 'The world is yours, and a company stays to hold it.', lose: 'Another company digs in. You keep the skies.', pick: 'Choose soldiers' },
  spy: { title: 'Spy flight', card: 'See everything there for 4 turns. They also place their ships first.', win: 'You see every fighter and company for 4 turns, and they place their ships first.', lose: 'Its alert rises. The same if a pilot is left behind.', pick: 'Choose pilots' },
  sabotage: { title: 'Sabotage', card: 'Its biggest ship starts the battle at half hull.', win: 'Its biggest ship starts the battle at half hull.', lose: 'Its alert rises. The same if a pilot is left behind.', pick: 'Choose pilots' },
  strike: { title: 'Strike the relays', card: 'Stop raiders next door from coming to help.', win: 'Raiders next door can\'t reinforce it, and its alert drops.', lose: 'Its alert rises. The same if a pilot is left behind.', pick: 'Choose pilots' },
  convoy: { title: 'Raid a convoy', card: 'Destroy both freighters and take the cargo.', win: 'You take the cargo.', lose: 'Its alert rises. The same if a pilot is left behind.', pick: 'Choose pilots' },
  rescue: { title: 'Break out the prisoners', card: 'Your captured pilots are held here.', win: 'Your pilots come home.', lose: 'They stay prisoners. Taking the world frees them too.', pick: 'Choose pilots' },
  raid: { title: 'Raid the reactor', card: 'Fewer fighters will defend its skies. Soldiers may be lost.', win: 'Its air defenses have fewer fighters.', lose: 'Its alert rises. The same if a soldier is left behind.', pick: 'Choose soldiers' },
};

/** What the button that opens an order says. */
export const orderLabel = (kind: OrderKind) => (kind === 'move' ? 'Show the move' : ORDER[kind].pick);

const act = (a: string, label: string, cls = '', off = false) => `<button class="${cls}" data-act="${a}" ${off ? 'disabled' : ''}>${label}</button>`;
const card = (o: { icon?: string; tag?: string; title: string; text: string; foot: string; cls?: string }) =>
  `<li class="sy-card ${o.cls ?? ''}">${o.icon || o.tag ? `<div class="mp-kind">${o.icon ?? ''}<span>${o.tag ?? ''}</span></div>` : ''}<b>${o.title}</b>${o.text}${o.foot}</li>`;
const para = (t: string) => `<p>${t}</p>`;
const tray = (title: string, sub: string, body: string, close: string) =>
  `<section class="sy-tray" aria-label="${title}"><header><h2>${title}<small>${sub}</small></h2><button data-act="${close}" aria-label="Back">×</button></header>${body}</section>`;
const cards = (xs: string[]) => `<ul class="sy-cards">${xs.join('')}</ul>`;
const dice = (d: Partial<Record<string, number>>) => Object.entries(d).map(([c, n]) => `<i class="war-die ${c}">${n}</i>`).join('');

/** What is known to be there: hull for ships; hull, speed and guns (against fighters, against ships) for squadrons. */
function forces(w: War, id: SystemId, approach?: Plan['approach']) {
  const intel = W.intelOf(w, id), s = w.systems[id];
  if (!intel) return para('Nobody has looked. Send spies, or move closer.');
  const d = W.defenseOf(w, id, approach), from = (f: string) => (f === 'raiders' ? ' <span class="war-warn">raiders</span>' : f === 'alert' ? ' <small>on alert</small>' : '');
  const ships = d.ships.map((x) => { const h = FLEET_SHIPS[x.typeId].hull; return `<li><span>${nameOf(x.typeId)}${from(x.from)}${intel === 2 ? fitted(x) : ''}</span>${pips(h, h)}</li>`; }).join('');
  const sq = intel === 2 ? d.squadrons.map((x) => { const q = SQUADRONS[x.typeId]; return `<li><span>${q.name}${from(x.from)}<small class="yd-fit">hull ${q.hull} · speed ${q.speed} · ${dice(q.antiSquadron)} fighters · ${dice(q.battery)} ships</small></span></li>`; }).join('')
    : `<li><span>${d.squadrons.length} squadron${d.squadrons.length === 1 ? '' : 's'}, type unknown</span></li>`;
  return `<ul class="war-units mp-scroll">${ships}${sq}<li><span>${intel === 2 ? `${s.garrison} ${s.garrison === 1 ? 'company' : 'companies'} on the ground` : 'Ground troops unknown'}</span></li>${s.crippled ? '<li class="good">Its biggest ship starts at half hull.</li>' : ''}${intel === 2 ? `<li class="good">Spies' report good through turn ${s.intelUntil}.</li>` : ''}</ul>`;
}

/** Every world: what each leader can best do, then the end of the turn. */
function overview(s: MapState) {
  const { w } = s, left = s.advice.filter((a) => a.at).length, unused = s.advice.filter((a) => !a.given).length;
  const order = (a: Advice) => {
    const on = !!a.at, done = a.given && !on;
    return `<button class="mp-order${on ? ' can' : ''}${done ? ' done' : ''}" data-act="advice-${a.leader}"${on || done ? '' : ' data-idle="1"'}><span class="mp-who">${done ? svg('<path d="M5 13l4 4L19 7"/>', 20) : leaderIcon(a.leader, 20)}${W.LEADERS[a.leader].name}</span><b>${a.text}</b></button>`;
  };
  const loud = attention(w).filter((n) => n.place === 'map' && n.kind === 'alarm');
  return `${loud.map((n) => `<button class="mp-alarm" data-act="see-${n.at}">${n.text} ›</button>`).join('')}
    <div class="mp-orders" role="group" aria-label="Best orders this turn">${s.advice.map(order).join('')}</div>
    <div class="mp-end"><span>${left ? 'Tap an order, or any world' : unused ? 'Nothing pressing. Tap a world to look' : 'All orders given'}</span>${act('end', 'End turn', `mp-main${left ? ' quiet' : ''}`)}</div>`;
}

/** The three steps to taking a world. */
const track = (w: War, id: SystemId) => {
  const s = w.systems[id], orbit = W.holdsOrbit(w, id), at = s.owner === 'you' ? 3 : !orbit ? 0 : !s.skies ? 1 : 2;
  return `<span class="mp-track" role="img" aria-label="${['Space', 'Skies', 'Capital'].map((x, i) => `${x}: ${i < at ? 'won' : i === at ? 'next' : 'later'}`).join(', ')}">${['Space', 'Skies', 'Capital'].map((x, i) => `<i class="${i < at ? 'won' : i === at ? 'now' : ''}">${i < at ? '✓ ' : ''}${x}</i>`).join('')}</span>`;
};

function fleetCards(w: War, id: SystemId): string[] {
  return W.fleetsAt(w, id).map((f) => {
    const to = f.moved ? [] : W.SYSTEMS[f.at].links.filter((x) => W.canMove(w, f.id, x));
    return card({ icon: leaderIcon('admiral', 18), tag: f.moved ? 'Done for this turn' : 'Can move', title: fleetTag(w, f.id), text: fleetCard(w, f), cls: 'mp-wide mp-mine',
      foot: `<div class="mp-row">${to.map((x) => act(`move-${f.id}-${x}`, `To ${W.SYSTEMS[x].name}`, 'mp-small')).join('')}${act(`fleet-${f.id}`, 'Arrange', 'mp-small quiet')}</div>` });
  });
}
const incoming = (w: War, id: SystemId) => W.inReach(w, id).filter((f) => W.canMove(w, f.id, id)).map((f) => card({ icon: leaderIcon('admiral', 18), tag: 'Takes no order', title: `Bring in the ${fleetTag(w, f.id)}`, text: para(w.systems[id].owner === 'you' ? `It moves here from ${W.SYSTEMS[f.at].name}, and defends this world.` : `Nobody guards it. Moving in takes its orbit.`), foot: act(`move-${f.id}-${id}`, 'Move here') }));

/** Why the step a world is at can't be taken now, or null. */
function stepProblem(w: War, id: SystemId, step: 'attack' | 'skies' | 'capital'): string | null {
  const used = (x: Leader) => `The ${W.LEADERS[x].name} has given this turn's order.`;
  if (step === 'attack') return !W.inReach(w, id).length ? 'No fleet that can still act is next door.' : w.used.admiral ? used('admiral') : null;
  if (step === 'capital') return W.groundProblem(w, id, 'capital');
  return W.skiesProblem(w, id) ?? (w.used.ace ? used('ace') : !W.fightersReady(w) ? 'The fighters are resting this turn.' : !W.canFlyMission(w, id, 'skies') ? 'Your fighters are with the main fleet, too far away.' : null);
}
function world(s: MapState, id: SystemId) {
  const { w } = s, sys = W.SYSTEMS[id], x = w.systems[id], intel = W.intelOf(w, id), gives = `<span class="mp-gives">${sys.gives}${sys.pays ? ` <em>+${sys.pays} supplies a turn.</em>` : ''}</span>`;
  const own = [...fleetCards(w, id), ...incoming(w, id)];
  if (x.owner === 'you') {
    return tray(sys.name, `${sys.role} · yours`, `${gives}${own.length ? cards(own) : `<p class="mp-note">${id === 'haven' ? 'Only the home guard defends Haven.' : 'No fleet defends this world, and none can get here this turn. Your fighters can answer if raiders come.'}</p>`}`, 'out');
  }
  const order = (kind: Exclude<Sheet, 'fleet' | 'defend'>, o: { tag?: string; why?: string | null; cls?: string; extra?: string } = {}) => {
    const d = ORDER[kind], pay = LEADER_OF[kind] === 'ace' ? W.rewardOf(id, kind as MissionKind) : null, best = s.advice.some((a) => a.at === id && a.kind === kind);
    return card({ icon: leaderIcon(LEADER_OF[kind], 18), tag: o.tag ?? (best ? 'Best move' : W.LEADERS[LEADER_OF[kind]].name), title: d.title, text: para(`${d.card}${o.extra ? ` ${o.extra}` : ''}${pay ? ` <em>Reward: ${W.rewardText(pay)}.</em>` : ''}`), cls: `${o.cls ?? ''}${best ? ' mp-best' : ''}`, foot: o.why ? `<span class="mp-why">${o.why}</span>` : act(`open-${kind}`, d.pick) });
  };
  const orbit = W.holdsOrbit(w, id), moveIn = incoming(w, id), step = !orbit ? 'attack' : !x.skies ? 'skies' : 'capital';
  const next = step === 'attack' && !W.needsBattle(w, id) ? (moveIn.length ? moveIn : [card({ icon: leaderIcon('admiral', 18), tag: 'Next step', title: 'Move in', text: para('Nobody guards it. A fleet next door can take its orbit.'), foot: '<span class="mp-why">No fleet that can still move is next door.</span>' })])
    : [order(step, { tag: 'Next step', why: stepProblem(w, id, step), cls: 'mp-next', extra: step === 'attack' && W.inReach(w, id).length ? `<strong>${oddsText(odds(w, id))}.</strong>` : '' })];
  // Two orders in one: on offer while both leaders have theirs to give.
  const both = W.breakthroughProblem(w, id) ? [] : [order('breakthrough', { tag: 'Admiral and Ace' })];
  const side = (['rescue', 'sabotage', 'spy', 'convoy', 'strike'] as const).filter((k) => W.canFlyMission(w, id, k) && !(orbit && (k === 'sabotage' || k === 'strike'))).map((k) => order(k, k === 'rescue' ? { extra: `${W.listed(W.held(w).map((p) => p.name))}, until turn ${w.prison!.until}.` } : {}));
  const raid = !x.skies && !W.groundProblem(w, id, 'raid') ? [order('raid')] : [];
  const marks = [W.ALERT_NAME[x.alert], x.struck && x.cut && 'relays down', x.dark && 'reactor gone'].filter(Boolean).join(' · ');
  return tray(sys.name, `${sys.role}${intel ? ` · ${marks}` : ' · nobody has looked'}`, `${track(w, id)}${cards([...next, ...both, ...side, ...raid, card({ tag: intel === 2 ? 'All of it' : 'What can be seen', title: 'Who is there', text: forces(w, id), foot: '', cls: 'mp-wide' }), ...fleetCards(w, id)])}`, 'out');
}

const stakes = (win: string, lose: string) => `<dl class="mp-stakes"><div><dt>Win</dt><dd>${win}</dd></div><div class="bad"><dt>Lose</dt><dd>${lose}</dd></div></dl>`;
const go = (main: string, a: string, auto: string, off = false, more = '') => `<div class="mp-go">${act(a, main, 'mp-main', off)}${act(auto, 'Auto-resolve', 'mp-small', off)}${more}</div>`;
const crewRow = (s: MapState, kind: MissionKind) => `<div class="mp-team"><ul>${s.crew(kind).pilots.map((p) => { const x = s.w.pilots.find((y) => y.id === p)!; return `<li>${portraitImg(x, 44)}<small>${x.name.split(' ')[0]}</small></li>`; }).join('')}</ul>${act(`crew-${kind}`, 'Change', 'mp-small quiet')}</div>`;

/** One order, ready to give. */
function sheet(s: MapState, id: SystemId) {
  const { w, sheet: kind } = s, sys = W.SYSTEMS[id];
  if (kind === 'fleet') return arrange(w, s.fleet);
  if (kind === 'attack' || kind === 'breakthrough') return s.plan ? attack(s, id, s.plan) : '';
  if (kind === 'defend' || !kind) return '';
  const d = ORDER[kind], pay = LEADER_OF[kind] === 'ace' ? W.rewardOf(id, kind as MissionKind) : null, body = stakes(`${d.win}${pay ? ` <em>Reward: ${W.rewardText(pay)}.</em>` : ''}`, d.lose);
  if (kind === 'capital' || kind === 'raid') {
    const comms = s.squad.some((x) => w.soldiers.find((y) => y.id === x)!.cls === 'comms');
    const strikes = kind === 'raid' ? '' : `<p class="mp-note${comms ? '' : ' war-warn'}">${comms ? `${w.systems[id].skies === 2 ? 'Two air strikes' : 'One air strike'} to call.` : 'No comms specialist is going, so nobody can call an air strike.'}</p>`;
    return tray(d.title, sys.name, `${body}${squadRow(s)}${strikes}${go('Send them in', `ground-${kind}`, `gauto-${kind}`)}`, 'shut');
  }
  return tray(d.title, sys.name, `${body}${crewRow(s, kind)}${go('Fly it', `fly-${kind}`, `auto-${kind}`)}`, 'shut');
}
/** Who goes: up to four of those fit to. */
function squadRow(s: MapState) {
  const fit = s.w.soldiers.filter(canFight), now = s.squad;
  return `<div class="mp-team mp-pick" role="group" aria-label="Soldiers to send, up to ${SQUAD_SIZE}"><ul>${fit.map((x) => { const on = now.includes(x.id); return `<li><button class="${on ? 'on' : ''}" aria-pressed="${on}" aria-label="${x.name}, ${roleName(x)}${x.downs ? `, down ${x.downs} of ${MAX_DOWNS}` : ''}" data-act="squad-${x.id}" ${!on && now.length >= SQUAD_SIZE ? 'disabled' : ''}>${soldierFace(x, 44, x.downs ? 'injured' : undefined)}<small class="${atRisk(x) ? 'war-warn' : ''}">${atRisk(x) ? 'At risk' : CLASSES[x.cls].name.split(' ')[0]}</small></button></li>`; }).join('')}</ul></div>`;
}
function attack(s: MapState, id: SystemId, p: Plan) {
  const { w } = s, bad = W.planProblem(w, id, p), names = shipNames(w), fleets = W.inReach(w, id), many = fleets.length > 1;
  const check = (what: string, ref: W.ShipRef, on: boolean, label: string) => `<button class="war-pick ${on ? 'on' : ''}" aria-pressed="${on}" data-act="plan-${what}-${ref.fleet}-${ref.i}">${label}</button>`;
  const ships = fleets.map((f) => `${many ? `<small>${fleetTag(w, f.id)}</small>` : ''}${f.ships.map((x, i) => { const h = W.fullHull(x), ref = { fleet: f.id, i }; return check('ship', ref, p.ships.some(W.sameRef(ref)), `<span>${names(ref)}${fitted(x)}</span>${pips(h - x.damage, h)}`); }).join('')}`).join('');
  const able = W.canLeadSquadrons(w, p.ships.map((x) => x.fleet)), now = W.leadersOf(w, p);
  const sq = fleets.flatMap((f) => f.squadrons.map((t, i) => { const ref = { fleet: f.id, i }, k = p.squadrons.findIndex(W.sameRef(ref)); return check('sq', ref, k >= 0, `<span>${nameOf(t)}</span>`)
    + (k >= 0 && able.length ? `<label class="mp-lead"><span>Led by</span><select data-lead="${k}" aria-label="Who leads the ${nameOf(t)}"><option value="">Nobody</option>${able.map((q) => `<option value="${q.id}" ${now[k]?.id === q.id ? 'selected' : ''}>${q.name} · ${q.initiative}</option>`).join('')}</select></label>` : ''); })).join('');
  const how = (Object.keys(W.APPROACHES) as W.Approach[]).map((a) => `<button class="war-pick ${p.approach === a ? 'on' : ''}" aria-pressed="${p.approach === a}" data-act="plan-how-${a}"><span>${W.APPROACHES[a].name}<small class="yd-fit">${W.APPROACHES[a].text}</small></span></button>`).join('');
  const pane = (title: string, sub: string, body: string) => `<li class="sy-card mp-wide"><b>${title} <small>${sub}</small></b><div class="mp-scroll">${body}</div></li>`;
  const d = ORDER.breakthrough;
  return tray(p.chain ? `Breakthrough at ${W.SYSTEMS[id].name}` : `Attack ${W.SYSTEMS[id].name}`, `${oddsText(odds(w, id))} if everyone goes`, `${p.chain ? stakes(d.win, d.lose) : ''}${cards([
    pane('Ships', `${p.ships.length} of up to ${W.MAX_SHIPS}`, ships), pane('They have', 'wrecks are salvaged for supplies', forces(w, id, p.approach)),
    ...(sq ? [pane('Squadrons', able.length ? 'a leader adds 1 hull; initiative 4 or more adds a shot' : 'no pilots here to lead them', sq)] : []), pane('Approach', '', how)])}
    ${go('Launch the attack', 'fight', 'fight-auto', !!bad)}${bad ? `<p class="mp-note war-warn">${bad}</p>` : ''}`, 'shut');
}
/** A fleet's ships, to split, swap or merge with others at the same world. */
function arrange(w: War, fleet: number) {
  const f = W.fleetOf(w, fleet);
  if (!f) return '';
  const others = W.fleetsAt(w, f.at).filter((x) => x !== f), places: (number | 'new')[] = [...others.map((x) => x.id), 'new'], names = shipNames(w);
  const row = (what: 'ships' | 'squadrons', i: number, label: string) => {
    const can = places.filter((x) => !W.transferProblem(w, what, { fleet: f.id, i }, x));
    return `<li><span>${label}</span><span class="mp-row">${can.map((x) => act(`send-${what}-${f.id}-${i}-${x}`, `→ ${x === 'new' ? 'New fleet' : W.fleetName(x)}`, 'mp-small quiet')).join('')}</span></li>`;
  };
  const all = [...others.filter((x) => W.canMerge(w, x.id, f.id)).map((x) => act(`merge-${x.id}-${f.id}`, `Merge ${W.fleetName(x.id)} into this one`, 'mp-small')), ...(W.canLead(w, f.id) ? [act(`main-${f.id}`, 'Bring the command ship here', 'mp-small')] : [])];
  return tray(`Arrange ${fleetTag(w, f.id)}`, 'Ships at the same world can change fleets', `<ul class="war-units mp-scroll mp-arrange">${f.ships.map((_, i) => row('ships', i, names({ fleet: f.id, i }))).join('')}${f.squadrons.map((t, i) => row('squadrons', i, nameOf(t))).join('')}</ul>
    ${all.length ? `<div class="mp-row">${all.join('')}</div>` : ''}${others.some((x) => x.moved !== f.moved) ? '<p class="mp-note">Joining ships that have already moved uses up a fleet\'s own move.</p>' : ''}${w.fleets.length > 1 && f.id === w.main ? '<p class="mp-note">★ The command ship is here, with your pilots, fighters and soldiers.</p>' : ''}`, 'shut');
}

/** A breakthrough half done: the fleet has won, and the squadron launches or is called off. */
function follow(s: MapState) {
  const { at, clean } = s.w.chain!, name = W.SYSTEMS[at].name;
  return `<section class="sy-tray" aria-label="Breakthrough at ${name}"><header><h2>Now the skies over ${name}<small>${clean ? 'No ship was lost: they are a fighter short' : 'Their fleet is beaten, and the way is open'}</small></h2></header>
    ${stakes(ORDER.skies.win, `${ORDER.skies.lose} You keep its orbit.`)}${crewRow(s, 'skies')}${go('Fly it', 'fly-skies', 'auto-skies', false, act('calloff', 'Call it off', 'mp-small quiet'))}</section>`;
}

/** Raiders at the door: it has to be answered. */
function raid(s: MapState) {
  const { w } = s, id = w.attack!, name = W.SYSTEMS[id].name, r = w.raiders.find((x) => x.id === w.attacker)!, here = W.fleetsAt(w, id);
  const lose = id === 'haven' ? 'Haven falls and <b>the war is lost</b>.' : w.systems[id].owner === 'enemy' ? 'Your ships fall back to Haven, and its orbit and skies are lost.' : `${name} falls. You can take it back.`;
  const head = (body: string) => `<section class="sy-tray mp-raid" aria-label="Raiders attack ${name}"><header><h2>Raiders attack ${name}<small>${list(r.ships)} with ${list(r.squadrons)}</small></h2></header>${body}</section>`;
  if (here.length || id === 'haven') {
    const f = W.fleetFight(w, id), led = f.mine.leaders.some(Boolean) ? ` Led by ${W.listed(f.setup.leaders!.p1.flatMap((x) => (x ? [x.name] : [])))}.` : '';
    return head(`<p class="mp-note">${here.length ? `You have ${list(f.setup.fleets.p1)}${f.mine.ships.includes(null) ? ', with the home guard' : ''}.` : 'No fleet is here: the home guard fights.'}${led}</p>${stakes('The raiders are driven off.', lose)}${go('Command the defense', 'fight', 'fight-auto')}`);
  }
  const fall = act('abandon', 'Let it fall', 'mp-small quiet');
  return head(W.canScramble(w) ? `${stakes('Your fighters hold the world, then rest for a turn.', lose)}${crewRow(s, 'defend')}${go('Fly it', 'fly-defend', 'auto-defend', false, fall)}` : `<p class="mp-note war-warn">No fleet is here, and the fighters are still resting. ${lose}</p><div class="mp-go">${act('abandon', 'Pull out', 'mp-main')}</div>`);
}

/** The whole page over the hologram. */
export function mapPage(s: MapState): string {
  const { w } = s, news = s.news.length ? `<div class="mp-news" role="status"><ul>${s.news.slice(-5).map((l) => `<li class="${l.good === undefined ? '' : l.good ? 'good' : 'bad'}">${l.text}</li>`).join('')}</ul><button data-act="read" aria-label="Dismiss">×</button></div>` : '';
  const left = W.LAST_TURN - w.turn + 1, goal = s.at || W.waitsFor(w) ? '' : `<p class="mp-goal">Take <b>Blackreef</b> · ${left === 1 ? 'last turn' : `${left} turns left`}</p>`;
  return `<div class="sy-ui mp-ui${W.waitsFor(w) || s.at ? '' : ' mp-all'}"><div class="sy-top">${news || goal}</div><div class="sy-under">${w.attack ? raid(s) : w.chain ? follow(s) : s.at && s.sheet ? sheet(s, s.at) : s.at ? world(s, s.at) : overview(s)}</div></div>`;
}
