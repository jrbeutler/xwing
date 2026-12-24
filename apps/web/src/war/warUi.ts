// The war map demo's screen (rules in rules.ts): the map, the selected system's choices with their stakes, and
// the fleet. Battles are played by the fleet and squadron games through WarNav, or auto-resolved.
import { FLEET_SHIPS, SQUADRONS } from '@xw/fleet';
import type { CampaignMission } from '@xw/engine';
import { ask } from '../dialog';
import { autoFleet, autoMission } from './auto';
import * as W from './rules';
import type { FleetFight, FleetReport, MissionResult, Purchase, SystemId, War } from './rules';

export interface WarNav {
  fight(f: FleetFight, done: (r: FleetReport) => void): void;
  fly(m: CampaignMission, done: (r: MissionResult) => void): void;
  back(): void;
}

const KEY = 'xw-war';
const seed = () => (Math.random() * 2 ** 31) | 0;
function load(): War | null {
  try { const w = JSON.parse(localStorage.getItem(KEY) ?? 'null') as War | null; return w?.v === 1 ? w : null; } catch { return null; }
}
const save = (w: War) => { try { localStorage.setItem(KEY, JSON.stringify(w)); } catch { /* storage unavailable: the war lasts this visit */ } };

const nameOf = (t: string) => (FLEET_SHIPS[t] ?? SQUADRONS[t]).name;
/** "Marauder Gunship, 2 × Cutter Raider". */
const list = (types: string[]) => [...new Set(types)].map((t) => { const n = types.filter((x) => x === t).length; return `${n > 1 ? `${n} × ` : ''}${nameOf(t)}`; }).join(', ') || 'none';

let war: War | null = null;
/** How many log lines were there before the last action: the rest are news. */
let seen = 0;

export function openWar(nav: WarNav) {
  document.getElementById('war')?.remove();
  war ??= load() ?? W.newWar(seed());
  seen = Math.min(seen, war.log.length);
  const root = document.createElement('div');
  root.id = 'war';
  root.className = 'menu-screen';
  document.body.appendChild(root);
  let picked: SystemId = war.attack ?? war.fleet.at;

  const close = () => root.remove();
  const commit = (next: War) => {
    seen = war!.log.length;
    war = next;
    save(next);
    if (next.attack) picked = next.attack;
  };
  /** Apply a change here, or after a battle (which closes this screen and opens it again). */
  const here = (next: War) => { commit(next); draw(); };
  const after = (next: War) => { commit(next); openWar(nav); };
  /** The AI plays both sides; the browser gets a moment to show that it's working. */
  const auto = (work: () => War) => {
    root.querySelector('.war-side')!.innerHTML = '<p class="hint">Resolving the battle…</p>';
    root.classList.add('war-busy');
    setTimeout(() => { root.classList.remove('war-busy'); here(work()); }, 60);
  };
  const fight = (id: SystemId, play: boolean) => {
    const w = war!, f = W.fleetFight(w, id);
    if (play) { close(); nav.fight(f, (r) => after(W.afterFleet(w, f, r))); } else auto(() => W.afterFleet(w, f, autoFleet(f, seed())));
  };
  const strike = (id: SystemId, play: boolean) => {
    const w = war!, m = W.strikeMission(w, id);
    if (play) { close(); nav.fly(m, (r) => after(W.afterStrike(w, id, r))); } else auto(() => W.afterStrike(w, id, autoMission(m, seed())));
  };
  const scramble = (play: boolean) => {
    const w = war!, m = W.defendMission(w, w.attack!);
    if (play) { close(); nav.fly(m, (r) => after(W.afterScramble(w, r))); } else auto(() => W.afterScramble(w, autoMission(m, seed())));
  };

  const mapSvg = (w: War) => {
    const lanes = W.SYSTEM_IDS.flatMap((a) => W.SYSTEMS[a].links.filter((b) => a < b).map((b) => {
      const p = W.SYSTEMS[a], q = W.SYSTEMS[b];
      return `<line x1="${p.x}" y1="${p.y}" x2="${q.x}" y2="${q.y}"/>`;
    })).join('');
    const nodes = W.SYSTEM_IDS.map((id) => {
      const d = W.SYSTEMS[id], s = w.systems[id];
      const tags = `${s.cut ? '📡✕ ' : ''}${s.foothold ? '⚑' : ''}`;
      return `<g class="war-node ${s.owner} ${id === picked ? 'on' : ''} ${W.reachable(w, id) ? 'near' : ''} ${w.attack === id ? 'hit' : ''}" data-sys="${id}" role="button" tabindex="0"
          aria-label="${d.name}, ${s.owner === 'you' ? 'yours' : `enemy, ${W.ALERT_NAME[s.alert]}`}" transform="translate(${d.x} ${d.y})">
        <circle class="war-hit" r="52"/><circle class="war-ring" r="32"/><circle class="war-dot" r="20"/>
        <text y="54" class="war-name">${d.name}</text>
        <text y="72" class="war-alert a${s.alert}">${s.owner === 'you' ? d.role : `${W.ALERT_NAME[s.alert]} ${tags}`}</text></g>`;
    }).join('');
    const f = W.SYSTEMS[w.fleet.at];
    const fleet = `<g class="war-fleet" transform="translate(${f.x} ${f.y - 48})"><path d="M0 -11 L10 9 L0 4 L-10 9 Z"/><text y="-17">Your fleet</text></g>`;
    let raiders = '';
    if (w.raiders) {
      const at = W.SYSTEMS[w.attack ?? w.raiders.at];
      const near = w.fleet.at === (w.attack ?? w.raiders.at);
      const next = w.raiders.next;
      if (!w.attack && next && w.systems.relay.owner === 'you') {
        const q = W.SYSTEMS[next], dx = q.x - at.x, dy = q.y - at.y, l = Math.hypot(dx, dy);
        raiders = `<line class="war-next" marker-end="url(#war-arrow)" x1="${at.x + (dx / l) * 42}" y1="${at.y + (dy / l) * 42}" x2="${q.x - (dx / l) * 48}" y2="${q.y - (dy / l) * 48}"/>`;
      }
      raiders += `<g class="war-raiders" transform="translate(${at.x + (near ? 44 : 0)} ${at.y - 46})"><path d="M0 11 L10 -9 L0 -4 L-10 -9 Z"/><text y="-17">Raiders</text></g>`;
    }
    return `<svg class="war-map" viewBox="0 0 720 400" aria-label="War map"><defs><marker id="war-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0L10 5L0 10z"/></marker></defs>
      <g class="war-lanes">${lanes}</g>${nodes}${raiders}${fleet}</svg>`;
  };

  /** One choice: what it is, what's at stake, and its buttons. */
  const option = (title: string, lines: string[], buttons: string) =>
    `<div class="war-opt"><b>${title}</b>${lines.map((l) => `<p>${l}</p>`).join('')}<div class="war-btns">${buttons}</div></div>`;
  const btn = (act: string, label: string, main = false, off = false) => `<button class="${main ? 'go' : 'opt mini'}" data-act="${act}" ${off ? 'disabled' : ''}>${label}</button>`;
  const oddsText = (o: ReturnType<typeof W.landingOdds>) => `<b>${o.chance}%</b> landing <span class="hint">(${o.parts.map((p) => `${p.label} ${p.value >= 0 ? '+' : ''}${p.value}`).join(', ')})</span>`;

  const enemyPanel = (w: War, id: SystemId) => {
    const s = w.systems[id], d = W.defenseOf(w, id), near = W.reachable(w, id);
    const level = `<p class="war-level a${s.alert}"><b>${W.ALERT_NAME[s.alert]}.</b> ${W.ALERT_TEXT[s.alert]}</p>`;
    const def = `Defense now: ${list(d.ships.map((x) => x.typeId))}${d.ships.length ? ` with ${list(d.squadrons.map((x) => x.typeId))}` : ''}.${d.raiders ? ' <span class="war-warn">Includes the raiders.</span>' : ''}`;
    if (!near) return `${level}<p>${def}</p><p>${s.garrison} companies on the ground.</p><p class="hint">Out of reach. Move your fleet next to it first.</p>`;
    const battle = W.needsBattle(w, id);
    return `${level}
      ${battle ? option('A · Attack with the fleet', [def, `Win: your troops land. ${oddsText(W.landingOdds(w, id))}`, 'Lose: it goes up one alert level, and your ships keep their damage.'], btn('fight', 'Command it', true) + btn('fight-auto', 'Auto-resolve'))
        : option('A · Land the troops', ['Its orbit is undefended.', oddsText(W.landingOdds(w, id)), 'Fail: you lose a company.'], btn('land', 'Land', true, !w.troops))}
      ${s.struck ? `<p class="hint">B · Relay strike: done${s.cut ? ', its calls for help are cut off' : ', and it failed'}.</p>`
        : option('B · Squadron strikes the relays', ['Win: raiders next door can\'t reinforce it, and its alert drops one level.', 'Win but lose a fighter: still cut off, but its alert <b>rises</b> one level.', 'Lose: its alert rises one level.'],
          W.fightersReady(w) ? btn('strike', 'Fly it', true) + btn('strike-auto', 'Auto-resolve') : '<span class="hint">The fighters are resting this turn.</span>')}
      ${s.raided ? `<p class="hint">C · Way station raid: done${s.foothold ? ', you hold it (+35% landing)' : ', and it failed'}.</p>`
        : (() => { const o = W.raidOdds(w, id); return option('C · Troops take the way station', [`<b>${o.clean}%</b> unseen: +35% landing, and its alert drops one level.`, `<b>${o.seen}%</b> seen: +35% landing, but its alert rises.`, `<b>${o.fail}%</b> beaten: lose a company, and its alert rises.`], btn('raid', 'Send them', true, !w.troops)); })()}
      <p class="hint">Each choice takes the whole turn. B and C can be tried once each here.</p>`;
  };
  const shop = (w: War) => {
    const item = (p: Purchase, label: string, act: string) => { const c = W.price(w, p); return c === null ? '' : `<button class="opt mini" data-act="${act}" ${c > w.supplies ? 'disabled' : ''}>${label} <em>${c}</em></button>`; };
    const coalition = Object.values(SQUADRONS).filter((q) => q.faction === 'coalition');
    const items = w.fleet.ships.map((x, i) => item({ kind: 'repair', ship: i }, `Repair ${nameOf(x.typeId)}`, `buy-repair-${i}`)).join('')
      + item({ kind: 'lancer' }, '+ Lancer Corvette', 'buy-lancer') + item({ kind: 'troops' }, '+ Company', 'buy-troops')
      + coalition.map((q) => item({ kind: 'squadron', typeId: q.id }, `+ ${q.name}`, `buy-squadron-${q.id}`)).join('');
    return items ? `<div class="war-opt"><b>Spend supplies <span class="hint">takes no time</span></b><div class="war-shop">${items}</div></div>` : '';
  };
  const yourPanel = (w: War, id: SystemId) => {
    const gives = `<p>${W.SYSTEMS[id].gives}</p>`;
    if (w.fleet.at === id) return `${gives}${shop(w)}${option('Hold here', ['End the turn without moving. Your fleet defends this system.'], btn('hold', 'End turn'))}<p class="hint">To act, pick a system joined to this one.</p>`;
    return gives + (W.reachable(w, id) ? option('Move the fleet here', ['Takes the turn. Your fleet defends the system it is at.'], btn('move', 'Move', true)) : '<p class="hint">Out of reach this turn: the fleet moves one system at a time.</p>');
  };
  const attackPanel = (w: War) => {
    const id = w.attack!, name = W.SYSTEMS[id].name, r = w.raiders!;
    const who = `<p>${list(r.ships)} with ${list(r.squadrons)}.</p>`;
    const stake = id === 'haven' ? 'Lose: Haven falls and <b>the war is lost</b>.' : `Lose: ${name} falls.`;
    if (w.fleet.at === id || id === 'haven') return `${who}${option(w.fleet.at === id ? 'Your fleet is here' : 'Your fleet is away: the home guard fights', [`Win: the raiders are driven off.`, stake], btn('fight', 'Command it', true) + btn('fight-auto', 'Auto-resolve'))}`;
    return `${who}${W.canScramble(w) ? option('Send the squadron', ['Win: they hold the system, then rest for a turn.', stake], btn('scramble', 'Fly it', true) + btn('scramble-auto', 'Auto-resolve')) : '<p class="war-warn">Your fleet is away and the fighters are still resting.</p>'}
      ${option('Let it fall', [`You lose ${name} without a fight. You can take it back.`], btn('abandon', 'Pull out'))}`;
  };

  function draw() {
    const w = war!, sys = W.SYSTEMS[picked], s = w.systems[picked];
    const news = w.log.slice(seen);
    const line = (l: War['log'][number]) => `<li class="${l.good === undefined ? '' : l.good ? 'good' : 'bad'}">${l.text}</li>`;
    const panel = w.result ? `<h2 class="war-end ${w.result}">${w.result === 'won' ? 'War won' : 'War lost'}</h2><p>${w.why}</p>${btn('new', 'Start a new war', true)}`
      : `<h2>${w.attack ? `Raiders attack ${sys.name}` : sys.name} <small>${w.attack ? 'answer it to end the turn' : s.owner === 'you' ? 'yours' : sys.role}</small></h2>${w.attack ? attackPanel(w) : s.owner === 'you' ? yourPanel(w, picked) : enemyPanel(w, picked)}`;
    root.innerHTML = `<div class="menu-inner war-inner">
      <header class="war-head"><h1>War map <small class="menu-new">demo</small></h1>
        <div class="war-stats"><span><b>Turn ${w.turn}</b> of ${W.LAST_TURN}</span><span>Supplies <b>${w.supplies}</b> (+${W.income(w)})</span><span>Troops <b>${w.troops}</b></span></div>
        <div class="war-headbtns"><button class="opt mini" data-act="new-ask">New war</button><button class="opt mini" data-act="back">Main menu</button></div></header>
      <p class="hint war-goal">Take <b>Blackreef</b> before the Tyrant arrives at the end of turn ${W.LAST_TURN}. Don't lose <b>Haven</b>. One action a turn.</p>
      <div class="war-cols"><div class="war-main">${mapSvg(w)}
        ${news.length ? `<ul class="war-news">${news.map(line).join('')}</ul>` : ''}
        <div class="war-force"><b>Your fleet</b> <span class="hint">at ${W.SYSTEMS[w.fleet.at].name}</span>
          <ul>${w.fleet.ships.map((x) => { const h = FLEET_SHIPS[x.typeId].hull; return `<li>${nameOf(x.typeId)} <span class="${x.damage ? 'war-warn' : 'hint'}">hull ${h - x.damage}/${h}</span></li>`; }).join('')}<li>${list(w.fleet.squadrons)}</li></ul></div>
        ${w.log.length ? `<details class="war-log"><summary>War log</summary><ul>${[...w.log].reverse().map((l) => line({ ...l, text: `Turn ${l.turn}: ${l.text}` })).join('')}</ul></details>` : ''}</div>
        <aside class="war-side">${panel}</aside></div></div>`;
    root.querySelectorAll<SVGGElement>('[data-sys]').forEach((g) => {
      const pick = () => { if (war!.attack || war!.result) return; picked = g.dataset.sys as SystemId; draw(); };
      g.onclick = pick;
      g.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } };
    });
    root.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((b) => { b.onclick = () => void act(b.dataset.act!); });
  }

  async function act(a: string) {
    if (root.classList.contains('war-busy') && a !== 'back') return;
    const w = war!, id = picked;
    if (a === 'back') { close(); nav.back(); }
    else if (a === 'new' || (a === 'new-ask' && await ask('Start a new war?', 'New war', 'This war will be lost.'))) { war = W.newWar(seed()); seen = 0; picked = 'haven'; save(war); draw(); }
    else if (a === 'fight' || a === 'fight-auto') fight(id, a === 'fight');
    else if (a === 'strike' || a === 'strike-auto') strike(id, a === 'strike');
    else if (a === 'scramble' || a === 'scramble-auto') scramble(a === 'scramble');
    else if (a === 'land') here(W.landAgain(w, id));
    else if (a === 'raid') here(W.raid(w, id));
    else if (a === 'move') here(W.move(w, id));
    else if (a === 'hold') here(W.hold(w));
    else if (a === 'abandon') here(W.abandon(w));
    else if (a === 'buy-lancer') here(W.buy(w, { kind: 'lancer' }));
    else if (a === 'buy-troops') here(W.buy(w, { kind: 'troops' }));
    else if (a.startsWith('buy-repair-')) here(W.buy(w, { kind: 'repair', ship: Number(a.slice(11)) }));
    else if (a.startsWith('buy-squadron-')) here(W.buy(w, { kind: 'squadron', typeId: a.slice(13) }));
  }
  draw();
}
