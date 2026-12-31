// Fleet battle screens: the fleet builder, the battle (decision panel, ship cards, log, banners) and the end
// screen. Drives @xw/fleet through apply/pending/log, and FleetScene for the table.
import { orderTimeline, type OrderStep } from './orders';
import { carrierFor } from './launch';
import {
  COMMANDERS, FLEET_UPGRADES, baseEngineering, commandersOf, fleetEffects, maxShields, shipHull, shipPoints, slotsOf, tokenLimit, upgradesFor, ADJACENT, COMMANDS, zoneDice as zoneDiceOf, DAMAGE_CARDS, SQUADRONS, canDeployAt, shipTopSpeed, faceDamage, commandableSquadrons, concentrateColor, damageOdds, hasKeyword, isEngaged, legalSquadronMove, moveReach, sqDefOf, squadronAttackOptions, squadronsOf, type FleetSquadron, type Keyword, FLEET_SHIPS, TABLE_SIZES, ZONES, type TableSize, applyRepairs, canBank, hasToken, navigateAllowance, REPAIR_COST, apply, attackOptions, chooseManeuver, createFleetGame, defOf, expectedDamage, fleetDecide,
  gearNavigate, maneuverOptions, shipPolygon, legalManeuver, MAX_CLICKS, SPEED_SEGMENT, resolveDefense, resolveManeuver, shipById, shipsOf, spendableTokens, suggestDefense, suggestLocks, toolPath, topSpeed,
  type Command, type DefenseKind, type RepairAction, type DicePool, type Die, type DieColor, type Faction, type FleetCommand, type FleetEvent,
  type FleetShip, type FleetState, type PlayerId, type Spend, type Zone,
  isVeteran, squadronHull,
} from '@xw/fleet';
import { FleetScene, TEAM, basesShown, loadFleetModels, setTableSize } from './fleetScene';
import { convexHull } from '@xw/core';
import type { ShotLook } from '@xw/engine';
import { ask } from '../dialog';
import { ICONS } from '../icons';
import type { RadialItem } from '../scene';
import { handoff, hideHandoff } from '../handoff';
import { SIDE_FACTION, chosenPoints, loadChoice, randomFleet, removeShip, saveChoice, type FleetChoice } from './fleetChoice';
import { SLOT_NAME, gearBadge, gearChip, gearIcon, gearName, gearTag } from './gearIcons';
import { fleetReport, type FleetFight, type FleetReport } from '../war/rules';
import { LESSONS, academyDone, markLesson, type CoachOn, type Lesson } from './academy';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const ZONE_NAME: Record<Zone, string> = { front: 'front', left: 'left side', right: 'right side', rear: 'rear' };
/** The fighter game's ☰ Menu "Ring menu" phone setting; both games share it. */
const ringSetting = () => { try { return localStorage.getItem('xw-phone-controls') === 'ring'; } catch { return false; } };
const TOKEN_NAME: Record<DefenseKind, string> = { brace: 'Brace', redirect: 'Redirect', evade: 'Evade', contain: 'Contain', scatter: 'Scatter' };
/** What each defense token does, for its help popup (hold it on a phone, rest the mouse on it). */
const TOKEN_HELP: Record<DefenseKind, string> = {
  brace: 'Halve the damage from this attack (rounded up). Best against a big volley.',
  redirect: 'Move some of the damage onto the shields of a zone next to the one that was hit, so one zone\'s shields don\'t run out. You choose which zone.',
  evade: 'Dodge one shot. At <b>long range</b> the heaviest hit is cancelled. At <b>medium range</b> it is fired again (it may still land). <b>No use at close range.</b>',
  contain: 'Stops a critical hit from dealing a face-up damage card (the damage still counts).',
  scatter: 'The squadron breaks formation: the whole attack misses.',
};
/** Shared by every token popup: how spending one works. */
const TOKEN_RULES = '<br><span class="hint">Tap to use it. A <b>ready</b> token turns <b>exhausted</b> when used and comes back next round; using an <b>exhausted</b> one throws it away for good. One of each kind per attack.</span>';
/** A token's help popup: what it does, and how spending works. */
const tokenHelp = (k: DefenseKind) => esc(TOKEN_HELP[k] + TOKEN_RULES);
/** What a die face means on screen: shots, not dice. */
const SHOT: Record<Die['face'], { word: string; tag: string }> = {
  blank: { word: 'miss', tag: 'MISS' }, hit: { word: 'hit', tag: 'HIT' }, crit: { word: 'critical hit', tag: 'CRIT' },
  acc: { word: 'lock-on', tag: 'LOCK' }, hit2: { word: 'heavy hit', tag: 'HIT ×2' }, hitcrit: { word: 'heavy critical', tag: 'CRIT ×2' },
};
/** "6 shots: 3 hits, 1 critical hit, 2 misses". */
function volley(dice: Die[]) {
  const order: Die['face'][] = ['hit2', 'hitcrit', 'hit', 'crit', 'acc', 'blank'];
  const parts = order.map((f) => {
    const n = dice.filter((d) => d.face === f).length;
    if (!n) return '';
    const w = SHOT[f].word;
    return `${n} ${n > 1 ? (w === 'miss' ? 'misses' : `${w}s`) : w}`;
  }).filter(Boolean);
  return `${dice.length} shot${dice.length === 1 ? '' : 's'}: ${parts.join(', ')}`;
}
const shotDamage = (dice: Die[]) => dice.reduce((a, d) => a + ({ blank: 0, acc: 0, hit: 1, crit: 1, hit2: 2, hitcrit: 2 })[d.face], 0);
const shotChips = (dice: Die[]) => `<div class="fl-shots">${dice.map((d) => `<span class="fl-shot ${d.face}">${SHOT[d.face].tag}</span>`).join('')}</div>`;
export const COMMAND_INFO: Record<Command, { name: string; icon: string; dial: string; token: string }> = {
  navigate: { name: 'Navigate', icon: '➤', dial: 'change speed by 1 and turn one joint an extra click', token: 'change speed by 1' },
  concentrate: { name: 'Concentrate Fire', icon: '✸', dial: 'fire one more gun on an attack', token: 're-fire a missed shot' },
  repair: { name: 'Repair', icon: '✚', dial: 'engineering points to fix shields and hull', token: 'half the engineering points' },
  squadron: { name: 'Squadron', icon: '✈', dial: 'send nearby squadrons into action now (up to its squadron value)', token: 'send one squadron into action' },
};
/** One line on what an order does when it is carried out (the long form is in COMMAND_INFO). */
const COMMAND_HELP: Record<Command, string> = {
  navigate: 'Change speed by 1 and turn more sharply.',
  concentrate: 'One more gun on an attack.',
  repair: 'Restore shields and patch the hull.',
  squadron: 'Send nearby squadrons into action.',
};
const cmdChip = (c: Command | 'hidden', extra = '') => c === 'hidden' ? `<span class="fl-cmd hidden${extra}">?</span>` : `<span class="fl-cmd ${c}${extra}" data-tip="${COMMAND_INFO[c].name}" data-help="${esc(COMMAND_HELP[c])}">${COMMAND_INFO[c].icon}</span>`;
const KEYWORD_HELP: Record<Keyword, string> = {
  bomber: 'Bomber: its critical hits hurt ships (other squadrons only do plain hits).',
  escort: 'Escort: squadrons it engages must attack it first.',
  swarm: 'Swarm: fires a missed shot again at a squadron already engaged with another of yours.',
  rogue: 'Rogue: moves and attacks in the same turn.',
  heavy: 'Heavy: doesn\'t tie up enemy squadrons.',
};
const FACTION_NAME: Record<Faction, string> = { coalition: 'Coalition', syndicate: 'Syndicate' };

/**
 * Each die as a weapon, drawn with the squadron game's effects: red dice are turbolasers, blue dice ion cannons,
 * black dice missile batteries; a ship's flak at squadrons is lasers; fighters fire lasers, and bombers attacking
 * a ship launch torpedoes.
 */
function shotLook(a: FleetShip | FleetSquadron, d: FleetShip | FleetSquadron, color: DieColor): ShotLook {
  const ship = (u: FleetShip | FleetSquadron) => 'shields' in u;
  if (!ship(a)) return !ship(d) ? 'laser' : hasKeyword(a as FleetSquadron, 'bomber') ? 'torpedo' : color === 'black' ? 'missile' : 'laser';
  if (!ship(d)) return 'laser';
  return color === 'blue' ? 'ion' : color === 'black' ? 'missile' : 'laser';
}
/** The screen angle halfway between two (degrees clockwise from screen-up), the short way round. */
const midBearing = (a: number, b: number) => { const d = ((b - a + 540) % 360) - 180; return (a + d / 2 + 360) % 360; };
/** How to read a popup: hold on a phone, hover with a mouse. */
const holdHint = () => matchMedia('(hover: none)').matches ? 'Hold a token to see what it does.' : 'Rest the mouse on a token to see what it does.';

/**
 * Help popups for anything marked with data-help (defense tokens, orders), as on the squadron game's ring:
 * a finger held on it, or a mouse resting on it, shows what it does. A hold doesn't also tap it.
 */
function wireHelp(root: HTMLElement, scene: FleetScene) {
  let timer = 0, held: HTMLElement | null = null;
  const target = (e: Event) => (e.target as HTMLElement).closest?.<HTMLElement>('[data-help]') ?? null;
  const tip = (el: HTMLElement) => scene.showTip(el, el.dataset.tip ?? '', el.dataset.help);
  root.addEventListener('pointerdown', (e) => {
    clearTimeout(timer);
    held = null;
    const el = target(e);
    if (!el || e.pointerType === 'mouse') return;
    timer = window.setTimeout(() => { held = el; tip(el); }, 450);
  });
  const release = () => { clearTimeout(timer); if (held) scene.hideTip(2500); };
  root.addEventListener('pointerup', release);
  root.addEventListener('pointercancel', release);
  root.addEventListener('click', (e) => {
    if (held && held.contains(e.target as Node)) { e.stopPropagation(); e.preventDefault(); }
    held = null;
  }, true);
  root.addEventListener('contextmenu', (e) => { if (target(e)) e.preventDefault(); });
  root.addEventListener('pointerover', (e) => {
    const el = target(e);
    if (!el || e.pointerType !== 'mouse') return;
    clearTimeout(timer);
    timer = window.setTimeout(() => tip(el), 350);
  });
  root.addEventListener('pointerout', (e) => {
    const el = target(e);
    if (!el || e.pointerType !== 'mouse' || el.contains(e.relatedTarget as Node)) return;
    clearTimeout(timer);
    scene.hideTip();
  });
}

/** Guns by reach: long-range turbolasers fire at any range, medium batteries at medium or close, close-range guns only up close. */
const GUN_NAME: Record<DieColor, string> = { red: 'long', blue: 'medium', black: 'close' };
const gunsHtml = (p: DicePool) => (['red', 'blue', 'black'] as DieColor[]).filter((c) => p[c])
  .map((c) => `<span class="fl-gun ${c}">${p[c]} ${GUN_NAME[c]}</span>`).join(' ') || '<span class="fl-gun">none</span>';
const gunCount = (p: DicePool) => (p.red ?? 0) + (p.blue ?? 0) + (p.black ?? 0);

// ---------------------------------------------------------------------------
// The fleet builder
// ---------------------------------------------------------------------------

export function openFleet(back: () => void) {
  const choice = loadChoice();
  document.getElementById('fleet-setup')?.remove();
  const root = document.createElement('div');
  root.id = 'fleet-setup';
  root.className = 'menu-screen';
  document.body.appendChild(root);

  /** The open gear list, by its key ("p1:0:officer", "p1:commander"), so a redraw keeps it open. */
  let openPick: string | null = null;
  /** A slot: what's in it, or a list of what fits. */
  const slotPick = (key: string, label: string, current: string | null, options: { id: string; name: string; points: number; text: string }[], room: number) => {
    const now = current ? options.find((o) => o.id === current) : undefined;
    const left = room + (now?.points ?? 0);
    return `<details class="upick fl-pickslot" data-pick="${key}" ${openPick === key ? 'open' : ''}>
      <summary class="slot pick${now ? ' filled' : ''}">${now ? `${gearBadge(now.id)} ${esc(now.name)} <em>${now.points}</em>` : `+ ${label}`}</summary>
      <ul>${now ? `<li><button class="upick-opt" data-fit="${key}:"><span><b>None</b><small>Take ${esc(now.name)} off</small></span></button></li>` : ''}
      ${options.map((o) => `<li><button class="upick-opt${o.points > left ? ' dear' : ''}${o === now ? ' on' : ''}" data-fit="${key}:${o.id}" ${o.points > left ? 'disabled' : ''}>
        ${gearBadge(o.id)}<span><b>${esc(o.name)}</b> <em>${o.points}</em><small>${esc(o.text)}</small></span></button></li>`).join('')}</ul></details>`;
  };
  /** The commander, and each ship with its upgrade slots. */
  const gearHtml = (pid: 'p1' | 'p2', faction: Faction, room: number) => {
    const list = choice.fleets[pid], lead = choice.commanders[pid];
    if (!list.length) return '';
    const names = list.map((t, i) => { const n = FLEET_SHIPS[t].name; return list.filter((x) => x === t).length > 1 ? `${n} ${list.slice(0, i + 1).filter((x) => x === t).length}` : n; });
    return `<div class="fl-group">Commander and upgrades <small>the commander helps every ship until the flagship is lost</small></div>
      <div class="fl-fit"><div class="fl-fit-name"><b>Commander</b>${lead && list.length > 1 ? `<label class="hint">aboard <select data-flag="${pid}">${names.map((n, i) => `<option value="${i}" ${i === lead.ship ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>` : ''}</div>
        <div class="fl-fit-slots">${slotPick(`${pid}:commander`, 'Commander', lead?.id ?? null, commandersOf(faction), room)}</div></div>
      ${list.map((t, i) => `<div class="fl-fit"><div class="fl-fit-name"><b>${esc(names[i])}</b>${lead?.ship === i ? '<small class="fl-flag">★ flagship</small>' : ''}</div>
        <div class="fl-fit-slots">${slotsOf(t).map((slot) => slotPick(`${pid}:${i}:${slot}`, SLOT_NAME[slot], choice.upgrades[pid][i].find((u) => FLEET_UPGRADES[u].slot === slot) ?? null, upgradesFor(t).filter((u) => u.slot === slot), room)).join('')}</div></div>`).join('')}`;
  };

  const side = (pid: 'p1' | 'p2', faction: Faction) => {
    const list = choice.fleets[pid], wings = choice.squadrons[pid];
    const pts = chosenPoints(choice, pid);
    const who = pid === 'p1' ? (choice.versus === 'ai' ? 'You' : 'Player 1') : (choice.versus === 'ai' ? 'AI' : 'Player 2');
    const counter = (kind: 'ship' | 'sq', id: string, n: number, cost: number) => `<div class="fl-count">
      <button class="opt mini" data-side="${pid}" data-kind="${kind}" data-del="${id}" ${n ? '' : 'disabled'} aria-label="Remove">−</button><span>${n}</span>
      <button class="opt mini" data-side="${pid}" data-kind="${kind}" data-add="${id}" ${pts + cost > choice.budget ? 'disabled' : ''} aria-label="Add">+</button></div>`;
    const rows = shipsOf(faction).map((d) => `<div class="fl-hullrow">
        <div class="fl-hullinfo"><b>${esc(d.name)}</b> <span class="fl-pts">${d.points}</span>
          <small>${esc(d.role)}</small>
          <small class="fl-stats">Hull ${d.hull} · speed 1–${topSpeed(d)} · ${d.defense.map((k) => TOKEN_NAME[k]).join(', ')}</small>
          <small class="fl-stats">Guns · front ${gunsHtml(d.zones.front.dice)} · sides ${gunsHtml(d.zones.left.dice)} · rear ${gunsHtml(d.zones.rear.dice)}</small></div>
        ${counter('ship', d.id, list.filter((t) => t === d.id).length, d.points)}
      </div>`).join('');
    const sqRows = squadronsOf(faction).map((d) => `<div class="fl-hullrow">
        <div class="fl-hullinfo"><b>${esc(d.name)}</b> <span class="fl-pts">${d.points}</span>
          <small>${esc(d.role)}</small>
          <small class="fl-stats">Hull ${d.hull} · speed ${d.speed} · ${d.defense.map((k) => TOKEN_NAME[k]).join(', ')}${d.keywords.length ? ` · ${d.keywords.map((k) => k[0].toUpperCase() + k.slice(1)).join(', ')}` : ''}</small>
          <small class="fl-stats">Guns · vs squadrons ${gunsHtml(d.antiSquadron)} · vs ships ${gunsHtml(d.battery)}</small></div>
        ${counter('sq', d.id, wings.filter((t) => t === d.id).length, d.points)}
      </div>`).join('');
    return `<div class="fl-side ${pid}">
      <h3><span class="${pid}c">${FACTION_NAME[faction]}</span> · ${who} <span class="fl-total ${pts > choice.budget ? 'over' : ''}">${pts} / ${choice.budget}</span></h3>
      <div class="fl-group">Ships</div>${rows}
      <div class="fl-group">Squadrons <small>fighter groups: tie up enemy squadrons, bombers hurt ships</small></div>${sqRows}
      ${gearHtml(pid, faction, choice.budget - pts)}
      <button class="opt mini" data-random="${pid}">Random fleet</button>
    </div>`;
  };

  const draw = () => {
    const ok = (['p1', 'p2'] as const).every((p) => choice.fleets[p].length && chosenPoints(choice, p) <= choice.budget);
    root.innerHTML = `<div class="menu-inner fl-setup">
      <h1 class="menu-title">Fleet battle</h1>
      <button class="menu-choice primary fl-academy-btn" id="fl-academy"><b>${academyDone().length ? `Fleet Academy · ${academyDone().length} of ${LESSONS.length} lessons done` : 'New to fleet battles? Start the Fleet Academy'}</b>
        <span>Six short lessons, one idea each, with a coach to walk you through.</span></button>
      <p class="hint menu-sub">Capital ships and their squadrons over six rounds. Each ship fires from two of its four hull zones, then flies on at its speed; squadrons fight after the ships. Destroy the most fleet points to win.</p>
      <div class="fl-row">
        <div class="fl-seg"><button class="opt mini ${choice.versus === 'ai' ? 'confirm' : ''}" data-vs="ai">vs AI</button><button class="opt mini ${choice.versus === 'human' ? 'confirm' : ''}" data-vs="human">2 players</button></div>
        <label>Fleet points <select id="fl-budget">${[150, 200, 250, 300].map((b) => `<option ${b === choice.budget ? 'selected' : ''}>${b}</option>`).join('')}</select></label>
        <label>Battlefield <select id="fl-table">${(Object.keys(TABLE_SIZES) as TableSize[]).map((t) => `<option value="${t}" ${t === choice.table ? 'selected' : ''}>${TABLE_SIZES[t].label}</option>`).join('')}</select></label>
        <label class="fl-check"><input type="checkbox" id="fl-obst" ${choice.obstacles ? 'checked' : ''}> Obstacles</label>
        <label class="fl-check"><input type="checkbox" id="fl-dep" ${choice.deploy ? 'checked' : ''}> Place my own ships</label>
        <small class="hint fl-tablehint">${choice.table === 'small' ? 'The fleets start closer: contact comes a round sooner.' : choice.table === 'large' ? 'A long approach, with the most room to maneuver.' : 'Two or three rounds to plan your approach.'}</small>
      </div>
      <div class="fl-fleets">${side('p1', 'coalition')}${side('p2', 'syndicate')}</div>
      <div class="fl-row"><button class="opt mini" id="fl-back">Back</button><button class="go" id="fl-start" ${ok ? '' : 'disabled'}>Start battle</button></div>
    </div>`;
    root.querySelectorAll<HTMLButtonElement>('[data-vs]').forEach((b) => b.onclick = () => { choice.versus = b.dataset.vs as FleetChoice['versus']; draw(); });
    root.querySelector<HTMLSelectElement>('#fl-budget')!.onchange = (e) => { choice.budget = Number((e.target as HTMLSelectElement).value); draw(); };
    root.querySelector<HTMLInputElement>('#fl-obst')!.onchange = (e) => { choice.obstacles = (e.target as HTMLInputElement).checked; };
    root.querySelector<HTMLInputElement>('#fl-dep')!.onchange = (e) => { choice.deploy = (e.target as HTMLInputElement).checked; };
    root.querySelector<HTMLSelectElement>('#fl-table')!.onchange = (e) => { choice.table = (e.target as HTMLSelectElement).value as TableSize; draw(); };
    const listOf = (b: HTMLButtonElement) => (b.dataset.kind === 'sq' ? choice.squadrons : choice.fleets)[b.dataset.side as 'p1'];
    root.querySelectorAll<HTMLButtonElement>('[data-add]').forEach((b) => b.onclick = () => {
      listOf(b).push(b.dataset.add!);
      if (b.dataset.kind === 'ship') choice.upgrades[b.dataset.side as 'p1'].push([]);
      draw();
    });
    root.querySelectorAll<HTMLButtonElement>('[data-del]').forEach((b) => b.onclick = () => {
      const l = listOf(b), i = l.lastIndexOf(b.dataset.del!);
      if (b.dataset.kind === 'ship') removeShip(choice, b.dataset.side as 'p1', i); else l.splice(i, 1);
      openPick = null;
      draw();
    });
    root.querySelectorAll<HTMLDetailsElement>('[data-pick]').forEach((d) => d.ontoggle = () => {
      if (d.open) {
        openPick = d.dataset.pick!;
        root.querySelectorAll<HTMLDetailsElement>('[data-pick][open]').forEach((o) => { if (o !== d) o.open = false; });
      } else if (openPick === d.dataset.pick) openPick = null;
    });
    root.querySelectorAll<HTMLButtonElement>('[data-fit]').forEach((b) => b.onclick = () => {
      const parts = b.dataset.fit!.split(':'), pid = parts[0] as 'p1' | 'p2', id = parts[parts.length - 1];
      if (parts[1] === 'commander') {
        // Aboard the most valuable ship unless you've picked one.
        const list = choice.fleets[pid], big = list.reduce((m, t, i) => (FLEET_SHIPS[t].points > FLEET_SHIPS[list[m]].points ? i : m), 0);
        choice.commanders[pid] = id ? { id, ship: choice.commanders[pid]?.ship ?? big } : null;
      } else {
        const i = Number(parts[1]);
        choice.upgrades[pid][i] = [...choice.upgrades[pid][i].filter((u) => FLEET_UPGRADES[u].slot !== parts[2]), ...(id ? [id] : [])];
      }
      openPick = null;
      draw();
    });
    root.querySelectorAll<HTMLSelectElement>('[data-flag]').forEach((sel) => sel.onchange = () => { choice.commanders[sel.dataset.flag as 'p1']!.ship = Number(sel.value); draw(); });
    root.querySelectorAll<HTMLButtonElement>('[data-random]').forEach((b) => b.onclick = () => {
      const pid = b.dataset.random as 'p1' | 'p2';
      const r = randomFleet(SIDE_FACTION[pid], choice.budget);
      choice.fleets[pid] = r.ships;
      choice.squadrons[pid] = r.squadrons;
      choice.upgrades[pid] = r.upgrades;
      choice.commanders[pid] = r.commander;
      openPick = null;
      draw();
    });
    root.querySelector<HTMLButtonElement>('#fl-back')!.onclick = () => { root.remove(); back(); };
    root.querySelector<HTMLButtonElement>('#fl-start')!.onclick = () => { saveChoice(choice); root.remove(); void startBattle(choice, back); };
    root.querySelector<HTMLButtonElement>('#fl-academy')!.onclick = () => { root.remove(); openAcademy(back); };
  };
  draw();
}

// ---------------------------------------------------------------------------
// The battle
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Fleet Academy: the lesson list and briefings (lessons in academy.ts)
// ---------------------------------------------------------------------------

function menuScreen(id: string, html: string) {
  document.getElementById(id)?.remove();
  const root = document.createElement('div');
  root.id = id;
  root.className = 'menu-screen';
  root.innerHTML = `<div class="menu-inner">${html}</div>`;
  document.body.appendChild(root);
  return root;
}

/** The lessons, with what each teaches and which are done. */
export function openAcademy(back: () => void) {
  const done = academyDone();
  const next = LESSONS.find((l) => !done.includes(l.id));
  const root = menuScreen('fleet-academy', `
    <h1 class="menu-title">Fleet Academy</h1>
    <p class="hint menu-sub">Learn fleet battles one idea at a time. A coach explains each new thing the first time it comes up.</p>
    <div class="menu-choices">${LESSONS.map((l, i) => `
      <button class="menu-choice ${l === next ? 'primary' : ''}" data-lesson="${l.id}">
        <b>${i + 1}. ${esc(l.title)} ${done.includes(l.id) ? '<span class="fl-done">✓ done</span>' : ''}</b>
        <span>${esc(l.teaches)}</span>
      </button>`).join('')}
    </div>
    <div class="fl-row"><button class="opt mini" id="fa-back">Back</button></div>`);
  root.querySelectorAll<HTMLButtonElement>('[data-lesson]').forEach((b) => b.onclick = () => { root.remove(); openBriefing(LESSONS.find((l) => l.id === b.dataset.lesson)!, back); });
  root.querySelector<HTMLButtonElement>('#fa-back')!.onclick = () => { root.remove(); openFleet(back); };
}

function openBriefing(lesson: Lesson, back: () => void) {
  const n = LESSONS.indexOf(lesson) + 1;
  const root = menuScreen('fleet-briefing', `
    <p class="hint menu-sub">Fleet Academy · lesson ${n} of ${LESSONS.length}</p>
    <h1 class="menu-title">${esc(lesson.title)}</h1>
    <p class="fl-brief">${lesson.briefing}</p>
    <p class="fl-goal"><b>Goal:</b> ${esc(lesson.goal.text)}</p>
    <div class="fl-row"><button class="opt mini" id="fb-back">Lessons</button><button class="go" id="fb-go">Start</button></div>`);
  root.querySelector<HTMLButtonElement>('#fb-back')!.onclick = () => { root.remove(); openAcademy(back); };
  root.querySelector<HTMLButtonElement>('#fb-go')!.onclick = () => {
    root.remove();
    const t = lesson.setup.table ?? TABLE_SIZES.standard;
    const table = (Object.keys(TABLE_SIZES) as TableSize[]).find((k) => TABLE_SIZES[k].w === t.w) ?? 'standard';
    const choice: FleetChoice = {
      versus: 'ai', budget: 999, table, fleets: lesson.setup.fleets as FleetChoice['fleets'],
      squadrons: { p1: lesson.setup.squadrons?.p1 ?? [], p2: lesson.setup.squadrons?.p2 ?? [] },
      upgrades: { p1: [], p2: [] }, commanders: { p1: null, p2: null },
      obstacles: !!lesson.setup.obstacles, deploy: !!lesson.setup.deploy,
    };
    void startBattle(choice, () => openAcademy(back), lesson);
  };
}

/** A battle for the war map: its forces are given, it can't be replayed, and leaving it means withdrawing. */
export function fightWarBattle(fight: FleetFight, done: (r: FleetReport) => void) {
  const choice: FleetChoice = {
    versus: 'ai', budget: 999, table: 'standard', fleets: fight.setup.fleets as FleetChoice['fleets'], squadrons: fight.setup.squadrons as FleetChoice['squadrons'],
    upgrades: { p1: [], p2: [] }, commanders: { p1: null, p2: null }, obstacles: true, deploy: true,
  };
  void startBattle(choice, () => {}, undefined, { fight, done });
}

async function startBattle(choice: FleetChoice, back: () => void, lesson?: Lesson, war?: { fight: FleetFight; done: (r: FleetReport) => void }) {
  const root = document.createElement('div');
  root.id = 'fleet';
  root.innerHTML = `<div class="fl-view"></div>
    <header class="fl-hud"><button class="fl-menubtn" aria-label="Menu">☰<span class="mb-t"> Menu</span></button><span class="fl-round"></span><span class="fl-turn"></span><button class="fl-actbtn" aria-controls="fl-roster" aria-expanded="false" title="Who still has to act this round" hidden></button><button class="fl-viewbtn"></button><button class="fl-logbtn" aria-controls="fl-log">Log</button><button class="fl-recenter" hidden>Recenter</button></header>
    <aside class="fl-panel"><div class="fl-coach" hidden></div><div class="fl-ordline" hidden></div><div class="fl-decision"></div><div class="fl-card"></div></aside>
    <section class="fl-log" id="fl-log" aria-label="Battle log"></section>
    <div class="fl-banner"></div>
    <div class="fl-roster" id="fl-roster" role="group" aria-label="Who still has to act" hidden></div>
    <div class="fl-menu" hidden>
      <button class="opt" data-m="speed">Animation speed: <b>1×</b></button>
      <button class="opt" data-m="ring" title="Actions and attacks in a ring around the ship, instead of buttons in the panel">Ring menu: <b>Off</b></button>
      <button class="opt" data-m="bases" title="The bases under the ships; the shield bubbles show the hull zones without them">Bases: <b>On</b></button>
      <button class="opt" data-m="leave">${war ? 'Withdraw the fleet' : 'Leave battle'}</button>
    </div>`;
  document.body.appendChild(root);
  const $ = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
  const table = lesson?.setup.table ?? TABLE_SIZES[choice.table] ?? TABLE_SIZES.standard;
  setTableSize(table);
  const scene = new FleetScene($('.fl-view'));
  // Dev builds only: lets a test slow the animations down to look at them.
  if (import.meta.env.DEV) (window as unknown as { fleetScene?: FleetScene }).fleetScene = scene;
  const viewBtn = $<HTMLButtonElement>('.fl-viewbtn');
  try { if (localStorage.getItem('xw-fleet-cam') === 'tactical') scene.camMode = 'tactical'; } catch { /* storage unavailable */ }
  const drawViewBtn = () => {
    viewBtn.textContent = scene.camMode === 'follow' ? 'Tactical map' : 'Follow';
    viewBtn.title = scene.camMode === 'follow' ? 'See the battle from above: ranges, arcs and where enemies can move' : 'Follow each ship as it acts';
  };
  drawViewBtn();
  const recenterBtn = $<HTMLButtonElement>('.fl-recenter');
  recenterBtn.onclick = () => scene.recenter();
  scene.onFree = (free) => { recenterBtn.hidden = !free; };
  viewBtn.onclick = () => {
    scene.camMode = scene.camMode === 'follow' ? 'tactical' : 'follow';
    try { localStorage.setItem('xw-fleet-cam', scene.camMode); } catch { /* storage unavailable */ }
    drawViewBtn();
    drawTactical();
    const focus = state.active ? state.ships.find((x) => x.id === state.active!.shipId) : null;
    if (scene.camMode === 'follow' && focus) void scene.focusShip(focus); else void scene.overview(true);
  };
  /** During an attack in follow mode: how to glide back after the damage. */
  const decisionEl = $('.fl-decision'), cardEl = $('.fl-card'), logEl = $('.fl-log'), bannerEl = $('.fl-banner');
  // The log covers part of the battle: on a touch screen or a small window it stays away until asked for. The choice is remembered.
  const logBtn = $<HTMLButtonElement>('.fl-logbtn');
  const showLog = (on: boolean) => {
    logEl.hidden = !on;
    logBtn.setAttribute('aria-expanded', String(on));
    logBtn.title = on ? 'Hide the battle log' : 'Show the battle log';
    if (on) logEl.scrollTop = logEl.scrollHeight;
  };
  let logPref: string | null = null;
  try { logPref = localStorage.getItem('xw-fleet-log'); } catch { /* storage unavailable */ }
  showLog(logPref ? logPref === 'on' : !matchMedia('(pointer: coarse), (max-width: 1100px)').matches);
  logBtn.onclick = () => {
    showLog(logEl.hidden);
    try { localStorage.setItem('xw-fleet-log', logEl.hidden ? 'off' : 'on'); } catch { /* storage unavailable */ }
  };
  const roundEl = $('.fl-round'), turnEl = $('.fl-turn'), menuEl = $('.fl-menu');
  wireHelp(root, scene);
  decisionEl.innerHTML = '<p class="hint">Loading ships…</p>';
  await loadFleetModels();

  const players = [
    { id: 'p1', name: choice.versus === 'ai' ? 'You' : 'Player 1', faction: 'coalition' as const },
    { id: 'p2', name: war ? 'Syndicate' : lesson ? 'Enemy' : choice.versus === 'ai' ? 'AI' : 'Player 2', faction: 'syndicate' as const },
  ];
  // ---- the coach (Fleet Academy lessons) ----
  const coachEl = $('.fl-coach');
  const coached = new Set<CoachOn>();
  /** Tips waiting behind the one on screen (two can trigger at once, e.g. the start of a lesson and its first decision). */
  const coachQueue: Lesson['tips'] = [];
  const showTip = (tip: Lesson['tips'][number]) => {
    coachEl.innerHTML = `<div class="fl-coach-kicker">Coach${coachQueue.length ? ` · ${coachQueue.length} more` : ''}</div><b>${tip.title}</b><p>${tip.text}</p><button class="opt mini" id="fl-coach-ok">${coachQueue.length ? 'Next' : 'Got it'}</button>`;
    coachEl.hidden = false;
    coachEl.querySelector<HTMLButtonElement>('#fl-coach-ok')!.onclick = () => {
      const next = coachQueue.shift();
      if (next) showTip(next); else coachEl.hidden = true;
    };
  };
  const coach = (on: CoachOn) => {
    if (!lesson || coached.has(on)) return;
    const tip = lesson.tips.find((t) => t.on === on);
    if (!tip) return;
    coached.add(on);
    if (coachEl.hidden) showTip(tip);
    else { coachQueue.push(tip); coachEl.querySelector('.fl-coach-kicker')!.textContent = `Coach · ${coachQueue.length} more`; coachEl.querySelector<HTMLButtonElement>('#fl-coach-ok')!.textContent = 'Next'; }
  };
  /** The enemy's decisions: the normal AI, or a drone that never fires. */
  const enemyDecide = (st: FleetState): FleetCommand => {
    const p = st.pending!;
    if (lesson?.enemy === 'drone') {
      if (p.kind === 'attack') return { type: 'endAttacks', player: p.player };
      if (p.kind === 'squadron') return p.canMove ? fleetDecide(st) : { type: 'squadronDone', player: p.player };
    }
    return fleetDecide(st);
  };
  const isAi = (pid: PlayerId) => choice.versus === 'ai' && pid === 'p2';
  let state: FleetState;
  let shown = 0;
  let busy = false;
  let alive = true;
  let cardShip: string | null = null;
  /** Squadrons on the table by the rules but still to be shown launching from their carrier. */
  let aboard = new Set<string>();
  /** Whose dials the card may show: vs the AI always yours; with two players only while that player sets them. */
  let viewer: PlayerId | null = choice.versus === 'ai' ? 'p1' : null;
  const pendingPlayer = () => { const p = state.pending; return !p ? null : p.kind === 'commands' ? p.players[0] : p.player; };

  const newGame = () => {
    const seed = (Math.random() * 2 ** 31) | 0;
    state = lesson
      ? createFleetGame({ seed, players, ...lesson.setup })
      : war ? createFleetGame({ seed, players, ...war.fight.setup })
      : createFleetGame({ seed, players, fleets: choice.fleets, squadrons: choice.squadrons, upgrades: choice.upgrades, commanders: choice.commanders, table: { w: table.w, h: table.h }, obstacles: choice.obstacles, deploy: choice.deploy });
    if (lesson?.place) for (const [id, pose] of Object.entries(lesson.place)) { const u = unitById(id); if (u) u.pose = { ...pose }; }
    if (lesson?.speeds) for (const [id, v] of Object.entries(lesson.speeds)) { const u = state.ships.find((x) => x.id === id); if (u) u.speed = v; }
    coached.clear();
    coachQueue.length = 0;
    coachEl.hidden = true;
    shown = 0;
    scene.clearShips();
    scene.clearOverlay();
    scene.clearMove();
    logEl.innerHTML = '';
    scene.setObstacles(state.obstacles);
    // Squadrons with a carrier start the battle in its bay and launch (placing them by hand, as each is placed).
    aboard = new Set(state.undeployed.length ? [] : state.squadrons.filter((q) => carrierFor(q, state.ships)).map((q) => q.id));
    syncScene();
    scene.overview();
    void step();
  };

  const leave = (withdrew = false) => {
    hideHandoff();
    alive = false;
    scene.dispose();
    root.remove();
    document.getElementById('fleet-over')?.remove();
    if (war) war.done(fleetReport(state, withdrew)); else back();
  };
  $('.fl-menubtn').onclick = (e) => { e.stopPropagation(); menuEl.hidden = !menuEl.hidden; };
  root.addEventListener('pointerdown', (e) => { if (!rosterEl.hidden && !(e.target as HTMLElement).closest('.fl-roster, .fl-actbtn')) openRoster(false); });
  root.addEventListener('pointerdown', (e) => { if (!menuEl.hidden && !menuEl.contains(e.target as Node) && !(e.target as HTMLElement).closest('.fl-menubtn')) menuEl.hidden = true; });
  const drawRingBtn = () => { $('[data-m="ring"]').innerHTML = `Ring menu: <b>${ringSetting() ? 'On' : 'Off'}</b>`; };
  drawRingBtn();
  const drawBasesBtn = () => { $('[data-m="bases"]').innerHTML = `Bases: <b>${basesShown() ? 'On' : 'Off'}</b>`; };
  drawBasesBtn();
  menuEl.querySelectorAll<HTMLButtonElement>('[data-m]').forEach((b) => b.onclick = async () => {
    const m = b.dataset.m;
    if (m === 'bases') { scene.setBasesShown(!basesShown()); drawBasesBtn(); return; }
    if (m === 'speed') { scene.speed = scene.speed === 1 ? 2 : 1; b.innerHTML = `Animation speed: <b>${scene.speed}×</b>`; return; }
    if (m === 'ring') {
      const on = !ringSetting();
      try { localStorage.setItem('xw-phone-controls', on ? 'ring' : 'bar'); } catch { /* storage unavailable */ }
      drawRingBtn();
      menuEl.hidden = true;
      // Switch the decision on screen over now.
      if (state.pending && !busy) { scene.clearChips(); renderDecision(); }
      return;
    }
    menuEl.hidden = true;
    if (m !== 'leave') return;
    if (war && state.phase !== 'over') {
      const cost = war.fight.kind === 'guard' || war.fight.at === 'haven' ? 'Haven will fall and the war is lost.' : war.fight.kind === 'defend' ? 'The system will fall, and each ship takes 1 damage on the way out.' : 'The attack fails, and each ship takes 1 damage on the way out.';
      if (await ask('Withdraw the fleet?', 'Withdraw', cost)) leave(state.phase as string !== 'over');
    } else if (state.phase === 'over' || await ask('Leave this battle?', 'Leave')) leave();
  });

  /** A ship or a squadron, by id. */
  const unitById = (id: string): FleetShip | FleetSquadron => state.ships.find((x) => x.id === id) ?? state.squadrons.find((x) => x.id === id)!;
  const isSq = (id: string) => state.squadrons.some((q) => q.id === id);
  const isShipUnit = (u: FleetShip | FleetSquadron): u is FleetShip => 'shields' in u;
  const shipName = (id: string) => { const s = unitById(id); return `<span class="${s.owner}c">${esc(s.name)}</span>`; };
  /** "Tyrant Dreadnought's front" for a hull zone, or just the squadron's name. */
  const aimName = (id: string, zone: Zone | null) => (zone ? `${shipName(id)}'s ${ZONE_NAME[zone]}` : shipName(id));
  const log = (html: string, hl = false) => {
    const d = document.createElement('div');
    d.innerHTML = html;
    if (hl) d.className = 'hl';
    logEl.appendChild(d);
    logEl.scrollTop = logEl.scrollHeight;
  };
  let bannerTimer = 0;
  const banner = (html: string, cls = '', ms = 1400) => {
    clearTimeout(bannerTimer);
    bannerEl.innerHTML = html;
    bannerEl.className = `fl-banner show ${cls}`;
    bannerTimer = window.setTimeout(() => { bannerEl.className = 'fl-banner'; }, ms / scene.speed);
  };
  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms / scene.speed));

  /** Still to act in the phase being played: the ones their name plates outline and the top bar counts. */
  const isReady = (u: FleetShip | FleetSquadron) => !u.destroyed && !u.activated && acting() !== u.id && state.phase === (isSq(u.id) ? 'squadron' : 'ship');
  const acting = () => state.active?.shipId ?? state.activeSquadron?.id ?? null;
  const actBtn = $<HTMLButtonElement>('.fl-actbtn'), rosterEl = $('.fl-roster');
  const openRoster = (on: boolean) => { rosterEl.hidden = !on; actBtn.setAttribute('aria-expanded', String(on)); };
  const drawRoster = () => {
    const playing = state.phase === 'ship' || state.phase === 'squadron';
    actBtn.hidden = !playing;
    if (!playing) { openRoster(false); return; }
    const count = (id: string) => [...state.ships, ...state.squadrons].filter((u) => u.owner === id && isReady(u)).length;
    actBtn.innerHTML = `To act: ${players.map((p) => `<b class="${p.id}c">${count(p.id)}</b>`).join(' · ')}`;
    const row = (u: FleetShip | FleetSquadron) => {
      const [cls, text] = acting() === u.id ? ['acting', 'Acting now'] : u.activated ? ['done', '✓ Done'] : isReady(u) ? ['ready', 'To act'] : ['', 'After the ships'];
      return `<li><button data-look="${u.id}" class="${cls}"><span class="${u.owner}c">${esc(u.name)}</span><small>${text}</small></button></li>`;
    };
    rosterEl.innerHTML = players.map((p) => {
      const of = (units: (FleetShip | FleetSquadron)[]) => units.filter((u) => u.owner === p.id && !u.destroyed).map(row).join('');
      return `<div><h4 class="${p.id}c">${esc(p.name)}</h4><ul>${of(state.ships)}${of(state.squadrons)}</ul></div>`;
    }).join('');
  };
  actBtn.onclick = () => openRoster(rosterEl.hidden);
  rosterEl.onclick = (e) => {
    const id = (e.target as HTMLElement).closest<HTMLElement>('[data-look]')?.dataset.look;
    if (!id) return;
    openRoster(false);
    scene.lookAt(unitById(id));
  };

  const hud = () => {
    drawRoster();
    // As in the squadron game: "Round 2 · Ships".
    const phase = { deploy: 'Deployment', command: 'Orders', ship: 'Ships', squadron: 'Squadrons', over: 'Over' }[state.phase];
    roundEl.textContent = `Round ${Math.min(state.round, state.maxRounds)} of ${state.maxRounds} · ${phase}`;
    const p = state.pending, pid = pendingPlayer();
    turnEl.hidden = !p || !pid || p.kind === 'commands' || choice.versus === 'ai';
    turnEl.innerHTML = !p || !pid ? '' : `<span class="${pid}c">${esc(players.find((x) => x.id === pid)!.name)}</span>`;
  };

  /** On the tactical map: outlines, where each enemy could move next, and ranges round the ship in hand. */
  const drawTactical = () => {
    if (scene.camMode !== 'tactical' || state.phase === 'deploy') { scene.showTactical(null); return; }
    const me = pendingPlayer() ?? 'p1';
    const mine = choice.versus === 'ai' ? 'p1' : me;
    const live = state.ships.filter((s) => !s.destroyed);
    const focus = state.active?.shipId ?? live.find((s) => s.id === cardShip)?.id;
    scene.showTactical(live.map((ship) => {
      // Its orders are hidden, so allow for everything it could do: a Navigate order, a saved token and its gear.
      const gear = gearNavigate(ship, true);
      const reach = ship.owner === mine || ship.activated ? null
        : convexHull(maneuverOptions(ship, { speed: 1 + (ship.commandTokens.includes('navigate') ? 1 : 0) + gear.speed, yaw: true }).flatMap((m) => shipPolygon(ship, toolPath(ship, ship.pose, m.clicks).final)));
      return { ship, reach, focus: ship.id === focus };
    }));
  };

  const syncScene = () => {
    const hidden = new Set([...state.undeployed, ...aboard]);
    scene.sync(state.ships, { active: state.active?.shipId ?? null, activated: (s) => s.activated, ready: isReady, hidden });
    scene.syncSquadrons(state.squadrons, { active: state.activeSquadron?.id ?? null, activated: (q) => q.activated, ready: isReady, hidden });
    drawRoster();
    drawTactical();
  };

  /** The battle opens: every carrier launches its squadrons, watched from beside the first player's (or the only) one. */
  async function openingLaunch() {
    const wings = state.squadrons.filter((q) => aboard.has(q.id)).map((q) => ({ q, ship: carrierFor(q, state.ships)! }));
    if (!wings.length) return;
    for (const ship of new Set(wings.map((w) => w.ship))) log(`${shipName(ship.id)} launches ${wings.filter((w) => w.ship === ship).map((w) => shipName(w.q.id)).join(', ')}.`);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { aboard.clear(); syncScene(); return; }
    const lead = wings.find((w) => w.q.owner === state.players[0].id) ?? wings[0];
    const film = scene.camMode === 'follow';
    if (film) scene.viewLaunch(lead.ship, wings.filter((w) => w.ship === lead.ship).map((w) => w.q));
    hud();
    banner('LAUNCHING SQUADRONS', 'round');
    decisionEl.innerHTML = '<div class="fl-row"><button class="opt mini" id="fl-skip">Skip launch</button></div>';
    decisionEl.querySelector<HTMLButtonElement>('#fl-skip')!.onclick = () => void scene.finishLaunch();
    aboard.clear();
    await Promise.all(wings.map((w) => scene.launchSquadron(w.q, w.ship, Math.min(2, Math.max(1, wings.filter((x) => x.ship === w.ship).length / 2.5)))));
    if (!alive) return;
    decisionEl.innerHTML = '';
    if (film && scene.camMode === 'follow') await scene.overview(true);
  }

  // ---- presenting events ----
  /** Ships flying and guns firing: the panel, with nothing to choose in it, gets out of the way until they are done. */
  const WATCH = new Set<FleetEvent['type']>(['moved', 'squadronMoved', 'attack']);
  const panelEl = $('.fl-panel');
  async function present(e: FleetEvent) {
    switch (e.type) {
      case 'round':
        if (e.round > 1) { banner(`Round ${e.round}`, 'round'); log(`<b>Round ${e.round}</b>`, true); await pause(700); }
        else { log('<b>Round 1</b>', true); await openingLaunch(); coach('start'); }
        if (e.round === 2) coach('round2');
        if (e.round === state.maxRounds && e.round > 1) coach('lastRound');
        break;
      case 'activate': {
        log(`${shipName(e.shipId)} activates.`);
        cardShip = e.shipId;
        if (scene.camMode === 'follow') await scene.focusShip(shipById(state, e.shipId));
        break;
      }
      case 'attack': {
        const a = unitById(e.attacker), d = unitById(e.defender);
        scene.clearOverlay();
        scene.highlightTarget(a, e.from, TEAM[a.owner] ?? 0xffffff, 0.35);
        scene.highlightTarget(d, e.zone, 0xff5a5a, 0.5);
        // Ship attacks pull back to show both ships from above; squadron skirmishes stay in the current view.
        if (scene.camMode === 'follow' && e.from) await scene.frameAttack(a, d);
        await scene.animateShots(a, e.from, d, e.zone, e.dice.map((x) => shotLook(a, d, x.color)), e.dice.map((x) => x.face === 'blank'));
        const how = e.from ? `fires its ${ZONE_NAME[e.from]} guns at` : 'attacks';
        log(`${shipName(e.attacker)} ${how} ${aimName(e.defender, e.zone)} (${e.from ? `${e.range} range` : 'close'}${e.obstructed ? ', obstructed' : ''}${e.concentrate ? ', Concentrate Fire' : ''}): ${volley(e.dice)}.${e.gear?.length ? ` ${e.gear.map(gearTag).join(' ')}` : ''}${e.refired ? ` (${e.refired} missed shot${e.refired > 1 ? 's' : ''} fired again)` : ''}`);
        break;
      }
      case 'squadronPhase':
        coach('squadronPhase');
        banner('SQUADRONS', 'round');
        log('<b>Squadrons</b>: players take turns, two squadrons each. Each moves or attacks.', true);
        if (scene.camMode === 'follow') void scene.overview(true);
        await pause(700);
        break;
      case 'squadronActivate': {
        const q = unitById(e.squadronId);
        log(e.commandedBy ? `${shipName(e.commandedBy)} orders ${shipName(e.squadronId)} into action.` : `${shipName(e.squadronId)} activates.`);
        cardShip = e.squadronId;
        if (scene.camMode === 'follow') await scene.focusShip(q);
        break;
      }
      case 'squadronMoved':
        await scene.animateSquadronMove(e.squadronId, e.from, e.to);
        syncScene();
        break;
      case 'deployed': {
        const u = unitById(e.unitId);
        log(`${shipName(e.unitId)} deploys${e.speed !== undefined ? ` at speed ${e.speed}` : ''}.`);
        const carrier = isShipUnit(u) ? null : carrierFor(u, state.ships, state.undeployed);
        aboard.delete(e.unitId);
        // It launches while the next unit is being placed.
        if (carrier) void scene.launchSquadron(u as FleetSquadron, carrier);
        syncScene();
        break;
      }
      case 'obstacle': {
        const what = { asteroid: 'an asteroid field: a damage card', debris: 'a debris field: 2 damage (shields first)', station: 'the station: repairs' }[e.kind];
        log(`${shipName(e.shipId)} ends on ${what}.`);
        coach('obstacle');
        await scene.impact(unitById(e.shipId), null, e.kind !== 'station');
        syncScene();
        break;
      }
      case 'damageCard': {
        if (!e.faceUp) break;
        const c = DAMAGE_CARDS[e.card];
        log(`<b class="fl-hulldmg">Critical damage</b> on ${shipName(e.shipId)}: <b>${c.name}</b>. ${c.text}`);
        banner(`CRITICAL: ${c.name.toUpperCase()}`, 'hull', 1800);
        coach('damageCard');
        await pause(600);
        break;
      }
      case 'fire':
        log(`The hull fire on ${shipName(e.shipId)} does 1 damage, then it's put out.`);
        await scene.impact(unitById(e.shipId), null, true);
        syncScene();
        break;
      case 'swarm':
        log(`Swarm: ${shipName(e.squadronId)} fires a missed shot again, now a ${SHOT[e.to].word}.`);
        break;
      case 'locks': {
        const d = unitById(e.defender);
        log(`Lock-on blocks ${e.tokens.map((i) => TOKEN_NAME[d.tokens[i].kind]).join(' and ')}.`);
        break;
      }
      case 'damage': {
        const d = unitById(e.defender);
        const used = e.spent.map((sp) => sp.kind === 'redirect' ? `Redirect to ${ZONE_NAME[sp.zone!]}` : sp.kind === 'evade' ? (sp.reroll ? `Evade (a hit re-aimed: ${SHOT[sp.reroll].word})` : 'Evade (dodged the heaviest hit)') : TOKEN_NAME[sp.kind]);
        const sh = Object.entries(e.shields).map(([z, n]) => `${n} on ${ZONE_NAME[z as Zone]} shields`);
        const parts = [...sh, ...(e.hull ? [`<b class="fl-hulldmg">${e.hull} hull</b>`] : [])];
        const atk = unitById(e.attacker);
        await Promise.all([
          ...Object.keys(e.shields).map((z) => scene.impact(d, z as Zone, false, atk)),
          ...(e.hull ? [scene.impact(d, e.zone, true, atk, e.hull >= 2)] : []),
        ]);
        log(`${used.length ? `${used.join(', ')}. ` : ''}${e.total ? parts.join(', ') : 'No damage'}.`);
        if (Object.keys(e.shields).length) coach('shieldsHit');
        if (e.zone || !isSq(e.defender) || e.hull) banner(e.total ? (e.hull ? `${e.hull} HULL DAMAGE` : 'SHIELDS HIT') : 'NO DAMAGE', e.hull ? 'hull' : '');
        syncScene();
        scene.clearOverlay();
        break;
      }
      case 'moved': {
        await scene.animateMove(e.shipId, e.path);
        const clicks = e.clicks.some((c) => c) ? ` (${clickText(e.clicks)})` : '';
        log(`${shipName(e.shipId)} moves at speed ${e.speed}${clicks}${e.shortened ? `, stopped short by ${e.shortened}` : ''}.`);
        syncScene();
        break;
      }
      case 'collision': {
        const a = unitById(e.shipId), b = unitById(e.other);
        log(`${shipName(e.shipId)} collides with ${shipName(e.other)}: 1 damage each.`);
        await Promise.all([scene.impact(a, 'front', true), scene.impact(b, 'front', true)]);
        syncScene();
        break;
      }
      case 'retreated':
        log(`<b>${shipName(e.shipId)} leaves the battle.</b> The enemy scores half its points.`, true);
        banner(`${esc(unitById(e.shipId).name)} RETREATS`, 'destroyed', 1800);
        // It flies off the field: pull back to the battle rather than watch where it was.
        if (scene.camMode === 'follow') void scene.overview(true);
        await scene.retreat(e.shipId);
        break;
      case 'destroyed':
        log(`<b>${shipName(e.shipId)} is destroyed.</b>`, true);
        banner(`${esc(unitById(e.shipId).name)} DESTROYED`, 'destroyed', 1800);
        await scene.explode(e.shipId);
        break;
      case 'commands':
        log(`${esc(players.find((p) => p.id === e.player)!.name)} gave${choice.versus === 'ai' && e.player === 'p1' ? '' : ''} orders.`);
        break;
      case 'reveal': {
        const info = COMMAND_INFO[e.command];
        log(`${shipName(e.shipId)}'s order: ${info.icon} ${info.name}${e.banked ? ', saved as a token' : ''}.`);
        banner(`${info.icon} ${info.name.toUpperCase()}${e.banked ? ' · TOKEN' : ''}`, 'cmd', 1100);
        await pause(500);
        break;
      }
      case 'repair':
        log(`${shipName(e.shipId)} repairs${e.token ? ' (with its token)' : ''}: ${e.actions.map(repairText).join(', ')}.`);
        syncScene();
        break;
      case 'reroll':
        log(`Concentrate Fire token: a ${SHOT[e.from].word} fired again, now a ${SHOT[e.to].word}.`);
        break;
      case 'commandToken':
        if (e.command === 'navigate') log(`${shipName(e.shipId)} spends its Navigate token.`);
        break;
      case 'gear': {
        const did = e.did === 'shield' ? `recovers ${e.n} on its ${ZONE_NAME[e.zone!]} shields` : e.did === 'token' ? `gets a ${COMMAND_INFO[e.command!].name} token` : 'keeps the critical hit\'s damage card face down';
        log(`${gearTag(e.source)}: ${shipName(e.shipId)} ${did}.`);
        syncScene();
        // A ship's own gear gets a banner; a commander's round-start help for the whole fleet stays in the log.
        if (!COMMANDERS[e.source]) { banner(`${gearIcon(e.source, 22)} ${esc(gearName(e.source)).toUpperCase()}`, 'cmd', 1100); await pause(500); }
        break;
      }
      case 'commanderLost':
        log(`<b>${gearTag(e.commander)} is lost with the flagship.</b> The rest of the fleet fights on without them.`, true);
        banner(`${gearIcon(e.commander, 22)} COMMANDER LOST`, 'destroyed', 1600);
        await pause(700);
        break;
      case 'over':
        break;
    }
  }
  function repairText(r: RepairAction) {
    return r.kind === 'hull' ? '1 hull' : r.kind === 'recover' ? `a ${ZONE_NAME[r.zone]} shield` : `a shield ${ZONE_NAME[r.from]} → ${ZONE_NAME[r.to]}`;
  }

  // ---- the loop ----
  async function step() {
    if (busy || !alive) return;
    busy = true;
    // Squadrons placed several at once stay out of sight until each one's own launch.
    for (const e of state.log.slice(shown)) if (e.type === 'deployed' && isSq(e.unitId) && carrierFor(unitById(e.unitId), state.ships, state.undeployed)) aboard.add(e.unitId);
    while (shown < state.log.length && alive) {
      const e = state.log[shown++];
      if (WATCH.has(e.type)) panelEl.classList.add('away');
      await present(e);
    }
    // The computer's next move follows at once: stay clear until there is something to choose.
    const next = state.pending;
    if (!next || next.kind === 'commands' || !isAi(next.player)) panelEl.classList.remove('away');
    busy = false;
    if (!alive) return;
    syncScene();
    hud();
    if (state.phase === 'over') { decisionEl.innerHTML = ''; showCard(); return lesson ? showLessonOver() : showOver(); }
    const p = state.pending!;
    // Lessons before orders are taught: the player's orders are given and carried out for them.
    if (lesson?.autoOrders) {
      const order = lesson.autoOrders;
      if (p.kind === 'commands' && p.players.includes('p1')) {
        const dials = Object.fromEntries(state.ships.filter((sh) => sh.owner === 'p1' && !sh.destroyed).map((sh) => [sh.id, Array(Math.max(0, defOf(sh).command - sh.dials.length)).fill(order)]));
        act({ type: 'setDials', player: 'p1', dials });
        return;
      }
      if (p.kind === 'reveal' && p.player === 'p1') { act({ type: 'reveal', player: 'p1', bank: false }); return; }
    }
    if (p.kind === 'commands') {
      if (state.round > 1 && p.players.length === state.players.length) void scene.overview(true);
      const ai = p.players.find(isAi);
      if (ai) { act(enemyDecide({ ...state, pending: { kind: 'commands', players: [ai] } })); return; }
      const who = p.players[0];
      if (choice.versus === 'human') {
        viewer = null;
        decisionEl.innerHTML = '';
        cardEl.innerHTML = '';
        handoff({ cls: who, title: esc(players.find((x) => x.id === who)!.name), text: `Round ${state.round}: give your ships their orders in secret.`, button: 'Ready', onReady: () => { viewer = who; renderDecision(); } });
        return;
      }
      viewer = who;
      renderDecision();
      return;
    }
    if (choice.versus === 'human') viewer = null;
    if (isAi(p.player)) {
      decisionEl.innerHTML = `<h2><span class="p2c">${esc(players[1].name)}</span> is thinking…</h2>`;
      showCard();
      await pause(350);
      if (alive) act(enemyDecide(state));
      return;
    }
    renderDecision();
  }

  function act(cmd: FleetCommand) {
    try { state = apply(state, cmd); } catch (err) { console.error(err); }
    drawPlan(null);
    scene.clearChips();
    scene.setRings({});
    scene.setOdds({});
    scene.clearOverlay();
    scene.clearMove();
    scene.onBoard = null;
    scene.onBoardHover = null;
    scene.boardFirst = false;
    scene.showDeployZone(null);
    void step();
  }

  // ---- decisions ----
  function renderDecision() {
    const p = state.pending!;
    // Through a ship's whole turn, its orders stay in view.
    const acts = state.active && p.kind !== 'commands' ? shipById(state, state.active.shipId) : null;
    drawPlan(acts && acts.owner === pendingPlayer() ? acts : null);
    scene.clearOverlay();
    scene.clearMove();
    scene.clearChips();
    scene.setRings({});
    scene.setOdds({});
    scene.onBoard = null;
    scene.onBoardHover = null;
    scene.boardFirst = false;
    scene.onShip = (id) => { cardShip = id; showCard(); drawTactical(); };
    const coachFor: Partial<Record<string, CoachOn>> = {
      deploy: 'deploy', commands: 'orders', activate: 'activate', reveal: 'reveal', repair: 'repair', reroll: 'refire', attack: 'attack',
      locks: 'locks', defend: 'defend', maneuver: 'maneuver', squadronCommand: 'squadronCommand', squadron: 'squadron',
    };
    const on = coachFor[p.kind];
    if (on) coach(on);
    if (p.kind === 'squadron' && isEngaged(state, unitById(p.squadronId) as FleetSquadron)) coach('engaged');
    if (p.kind === 'deploy') renderDeploy(unitById(p.unitId));
    else if (p.kind === 'commands') renderCommands(p.players[0]);
    else if (p.kind === 'reveal') renderReveal(shipById(state, p.shipId), p.command);
    else if (p.kind === 'repair') renderRepair(shipById(state, p.shipId), p.points, p.tokenPoints);
    else if (p.kind === 'reroll') renderReroll();
    else if (p.kind === 'activate') renderActivate(p.player);
    else if (p.kind === 'attack') renderAttack(shipById(state, p.shipId));
    else if (p.kind === 'locks') renderLocks(p.count);
    else if (p.kind === 'defend') renderDefend();
    else if (p.kind === 'maneuver') renderManeuver(shipById(state, p.shipId));
    else if (p.kind === 'squadronCommand') renderSquadronCommand(shipById(state, p.shipId), p.left, p.token);
    else if (p.kind === 'squadronActivate') renderSquadronActivate(p.player, p.left);
    else if (p.kind === 'squadron') renderSquadron(unitById(p.squadronId) as FleetSquadron, p.canMove, p.canAttack);
    showCard();
  }

  function seatTag(pid: PlayerId) {
    return choice.versus === 'human' ? `<span class="${pid}c">${esc(players.find((x) => x.id === pid)!.name)}</span>: ` : '';
  }

  // ---- shared bits, as in the squadron game: rings, the action ring (desktop) or tiles (phones) ----
  const GREEN = 0x7cf0c5, RED = 0xff4d4d, DIM_RED = 0x8a3030;
  const compactUi = () => document.documentElement.classList.contains('compact');
  /** Desktops always use the ring; phones only with the ☰ Menu's Ring menu setting (shared with the fighter game). */
  const useRing = () => !compactUi() || ringSetting();
  /** Action buttons: the ring around the unit, or tiles in the panel on phones. */
  function actionChoice(pose: FleetShip['pose'], items: RadialItem[], caption: string, into: HTMLElement, unitId?: string) {
    if (useRing()) { scene.showRadial(pose, items, { caption, unitId }); if (compactUi()) void scene.focusShip({ pose } as FleetShip); return; }
    scene.clearChips();
    const row = document.createElement('div');
    row.className = 'bar-buttons grid';
    row.style.setProperty('--cols', String(Math.min(4, items.length)));
    for (const it of items) {
      const el = document.createElement('button');
      el.className = it.cls === 'danger' ? 'danger' : it.active ? 'primary' : '';
      el.innerHTML = `${it.icon}<span>${it.label}</span>${it.badge !== undefined ? `<small>${it.badge}${it.cls === 'pct' ? ' best shot' : ''}</small>` : ''}`;
      el.disabled = !!it.disabled;
      if (it.help) { el.dataset.tip = it.title ?? it.label; el.dataset.help = it.help; }
      el.onclick = it.onClick;
      row.appendChild(el);
    }
    into.appendChild(row);
  }
  const unitCard = (u: FleetShip | FleetSquadron, status: string, sel = false) =>
    `<button class="card fl-unit ${sel ? 'sel' : ''}" data-unit="${u.id}"><b class="${u.owner}c">${esc(u.name)}</b><small>${status}</small></button>`;

  // ---- orders at a glance ----
  const planEl = $('.fl-ordline');
  /** The ship's orders in a row: last round's, this round's, the ones planned next, and its tokens. `more` goes under it. */
  function drawPlan(ship: FleetShip | null, draft: Command[] = [], more = '') {
    planEl.hidden = !ship || !!lesson?.autoOrders;
    if (!ship) { planEl.innerHTML = ''; return; }
    const secret = viewer !== ship.owner, all = orderTimeline(state, ship, draft);
    const steps = [...all.filter((o) => o.when === 'past').slice(-1), ...all.filter((o) => o.when !== 'past')];
    const step = (o: OrderStep) => {
      const c = secret && o.when !== 'past' && !(o.when === 'now' && state.active?.shipId === ship.id) ? 'hidden' : o.command!;
      const when = o.when === 'now' ? 'This round' : o.when === 'past' ? 'Last round' : o.round === state.round + 1 ? 'Next round' : `Round ${o.round}`;
      return `<li class="${o.when}${o.draft ? ' draft' : ''}"><small>${when}</small><span>${cmdChip(c)}${c === 'hidden' ? 'Secret' : COMMAND_INFO[c].name}</span>${o.saved ? '<small>saved as a token</small>' : ''}</li>`;
    };
    planEl.innerHTML = `${draft.length ? '' : `<h3><span class="${ship.owner}c">${esc(ship.name)}</span>: orders</h3>`}<ol>${steps.map(step).join('')}</ol>
      ${ship.commandTokens.length ? `<p class="fl-ordtok">Saved tokens: ${ship.commandTokens.map((c) => `${cmdChip(c, ' token')}${COMMAND_INFO[c].name}`).join(' ')}</p>` : ''}${more}`;
  }
  /** What a ship is set to do this round, for its card in the list. */
  const orderNow = (s: FleetShip) => {
    const o = lesson?.autoOrders || viewer !== s.owner ? undefined : orderTimeline(state, s).find((x) => x.when === 'now');
    return o?.command && o.command !== 'hidden' ? `<span class="fl-unitorder">${cmdChip(o.command)}${COMMAND_INFO[o.command].name}</span>` : '';
  };

  /** Who can act now, as buttons; then those already done, a line each. */
  const readyCard = (u: FleetShip | FleetSquadron, status: string) =>
    `<button class="card fl-unit ready" data-unit="${u.id}"><b class="${u.owner}c">${esc(u.name)}</b><small>${status}</small><span class="fl-unitgo">Activate</span></button>`;
  const doneList = (units: (FleetShip | FleetSquadron)[]) => units.length
    ? `<ul class="fl-unitsdone" aria-label="Done this round">${units.map((u) => `<li>✓ <span>${esc(u.name)}: done this round</span></li>`).join('')}</ul>` : '';

  function renderActivate(pid: PlayerId) {
    const mine = state.ships.filter((s) => s.owner === pid && !s.destroyed);
    const ready = mine.filter((s) => !s.activated);
    scene.setRings(Object.fromEntries(ready.map((s) => [s.id, GREEN])));
    const go = (id: string) => act({ type: 'activate', player: pid, shipId: id });
    decisionEl.innerHTML = `<h2>${seatTag(pid)}Activate a ship <small class="fl-of">${ready.length} ready</small></h2>
      <p class="hint">Tap a yellow card, or the ship itself. It fires up to twice, from two different hull zones, then moves. Players take turns, one ship each.</p>
      ${ready.map((s) => readyCard(s, `${orderNow(s)}${shipSummary(s)}`)).join('')}${doneList(mine.filter((s) => s.activated))}`;
    // Show every ship there is to choose from, not just the last one to act.
    if (scene.camMode === 'follow') void scene.overview(true);
    decisionEl.querySelectorAll<HTMLButtonElement>('[data-unit]').forEach((b) => {
      const id = b.dataset.unit!;
      b.disabled = !ready.some((s) => s.id === id);
      b.onclick = () => go(id);
      b.onmouseenter = () => { cardShip = id; showCard(); drawTactical(); };
    });
    scene.onShip = (id) => { if (ready.some((s) => s.id === id)) go(id); else { cardShip = id; showCard(); drawTactical(); } };
  }

  /** Attacking, as in the squadron game: pick a weapon (here a hull zone) from the ring, then tap a red-ringed target. */
  function renderAttack(ship: FleetShip) {
    const opts = attackOptions(state, ship);
    const fired = state.active!.fired.length;
    const suggested = fleetDecide(state);
    const cfReady = state.active!.dial === 'concentrate' && !state.active!.concentrateDial;
    let cf = suggested.type === 'attack' ? !!suggested.concentrate : cfReady;
    let zone: Zone | null = null;
    let sel = -1;
    const hold = () => act({ type: 'endAttacks', player: ship.owner });
    const fire = (i: number) => {
      if (i < 0) return;
      const color = cfReady && cf ? concentrateColor(opts[i].pool) : undefined;
      act({ type: 'attack', player: ship.owner, from: opts[i].from, target: opts[i].target, zone: opts[i].zone, ...(color ? { concentrate: color } : {}) });
    };
    const zoneOpts = () => opts.map((o, i) => ({ o, i })).filter((x) => x.o.from === zone);
    const pickZone = (z: Zone) => {
      zone = z;
      const list = zoneOpts();
      const sug = suggested.type === 'attack' && suggested.from === z ? list.find((x) => x.o.target === suggested.target && x.o.zone === suggested.zone) : undefined;
      sel = (sug ?? list.reduce((b, x) => (throughPct(x.o) > throughPct(b.o) ? x : b), list[0])).i;
      draw();
    };
    const draw = () => {
      scene.clearOverlay();
      scene.clearChips();
      if (zone === null) {
        // Step 1: the weapons ring. Each zone shows how many guns it has; zones with nothing in reach are greyed.
        scene.setRings({ [ship.id]: GREEN });
        scene.setOdds({});
        for (const z of new Set(opts.map((o) => o.from))) scene.highlightZone(ship, z, TEAM[ship.owner] ?? 0xffffff, 0.25);
        // Each zone shows its best shot: the chance to break through a target's shields (or destroy a squadron).
        const bestPct = (z: Zone) => Math.max(0, ...opts.filter((o) => o.from === z).map((o) => throughPct(o)));
        const preview = (z: Zone | null) => {
          scene.clearOverlay();
          if (!z) { scene.setRings({ [ship.id]: GREEN }); scene.setOdds({}); for (const zz of new Set(opts.map((o) => o.from))) scene.highlightZone(ship, zz, TEAM[ship.owner] ?? 0xffffff, 0.25); return; }
          const list = opts.filter((o) => o.from === z);
          scene.showArc(ship, z);
          scene.setRings({ [ship.id]: GREEN, ...Object.fromEntries(list.map((o) => [o.target, RED])) });
          scene.setOdds(Object.fromEntries(list.map((o) => [o.target, oddsShort(bestFor(list, o.target))])));
        };
        const sugZone = suggested.type === 'attack' ? suggested.from : null;
        const items: RadialItem[] = ZONES.map((z) => {
          const n = opts.filter((o) => o.from === z).length;
          const guns = gunCount(zoneDiceOf(ship, z));
          const firedHere = state.active!.fired.includes(z);
          return {
            icon: ICONS.lasers, label: ZONE_NAME[z].replace(' side', ''), badge: n && !firedHere ? `${bestPct(z)}%` : undefined,
            disabled: !n || firedHere, active: z === sugZone, cls: 'pct',
            title: n && !firedHere ? `Fire from the ${ZONE_NAME[z]}: best shot ${bestPct(z)}%` : firedHere ? `The ${ZONE_NAME[z]} has fired` : `Nothing in the ${ZONE_NAME[z]} arc`,
            help: n && !firedHere
              ? `${guns} gun${guns > 1 ? 's' : ''}, ${n} target${n > 1 ? 's' : ''} in reach. ${bestPct(z)}% is its best shot: the chance to break through a target's shields (or destroy a squadron). Then tap a ringed enemy.`
              : firedHere ? 'Each hull zone fires once per turn.' : 'No enemy is inside this zone\'s arc and in range.',
            onHover: (on) => preview(on ? z : null),
            onClick: () => pickZone(z),
            // Each button sits in its zone's direction on screen: Front at the bow, Rear behind.
            angle: scene.screenBearing(ship.pose, ship.pose.h + { front: 0, left: Math.PI / 2, right: -Math.PI / 2, rear: Math.PI }[z]),
          };
        });
        // Hold sits halfway (on screen) between the rear and the right-hand zone buttons.
        items.push({ icon: ICONS.holdFire, label: fired ? 'Done' : 'Hold', title: fired ? 'Done firing: move' : 'Hold fire: move', cls: 'danger', onClick: hold,
          angle: midBearing(scene.screenBearing(ship.pose, ship.pose.h + Math.PI), scene.screenBearing(ship.pose, ship.pose.h - Math.PI / 2)) });
        decisionEl.innerHTML = `<h2>${seatTag(ship.owner)}<span class="${ship.owner}c">${esc(ship.name)}</span>: attack ${fired + 1} of 2</h2>
          <p class="hint">Pick a hull zone to fire from on the ring around your ship${compactUi() ? ' (hold a button for help)' : ' (hover one to see its targets)'}. Each zone's percentage is its best shot: the chance to break through a target's shields. Each zone fires once; a ship fires up to twice.</p>`;
        actionChoice(ship.pose, items, 'Fire from which hull zone?', decisionEl, ship.id);
        return;
      }
      // Step 2: targets for that zone get red rings and odds on their plates; tap one, or cycle with ‹ ›.
      const list = zoneOpts();
      const o = opts[sel], t = unitById(o.target);
      scene.setRings({ [ship.id]: GREEN, ...Object.fromEntries(list.map((x) => [x.o.target, x.o.target === o.target ? RED : DIM_RED])) });
      scene.setOdds(Object.fromEntries(list.map((x) => [x.o.target, oddsShort(x.o.target === o.target ? o : bestFor(list.map((y) => y.o), x.o.target))])));
      scene.showArc(ship, zone);
      scene.highlightTarget(t, o.zone, 0xff5a5a, 0.55);
      scene.showLine(ship, zone, t, o.zone);
      cardShip = t.id;
      showCard();
      const k = list.findIndex((x) => x.i === sel);
      decisionEl.innerHTML = `<h2>${seatTag(ship.owner)}<span class="${ship.owner}c">${esc(ship.name)}</span>: fire from the ${ZONE_NAME[zone]}</h2>
        <div class="fl-sight"><div class="fl-sight-row">
          <button class="gs-nav" data-nav="-1" aria-label="Previous target" ${list.length < 2 ? 'disabled' : ''}>&#8249;</button>
          <div class="fl-sight-main"><div class="fl-sight-name">${o.zone ? aimName(o.target, o.zone) : `${shipName(o.target)} <small>(squadron)</small>`} <small class="hint">${k + 1} / ${list.length}</small></div>
            <div class="odds">${oddsText(o, cfReady && cf)} · ${o.range} range${o.obstructed ? ' · obstructed' : ''}</div></div>
          <button class="gs-nav" data-nav="1" aria-label="Next target" ${list.length < 2 ? 'disabled' : ''}>&#8250;</button></div></div>
        ${cfReady ? `<label class="fl-row fl-check fl-cf"><input type="checkbox" id="fl-cf" ${cf ? 'checked' : ''}> ${cmdChip('concentrate')} Concentrate Fire: one more gun on this attack</label>` : ''}
        <div class="fl-row"><button class="opt mini" id="fl-back">Back</button><button class="opt mini" id="fl-hold">Hold fire</button><button class="go" id="fl-fire">Fire</button></div>`;
      decisionEl.querySelectorAll<HTMLButtonElement>('[data-nav]').forEach((b) => b.onclick = () => { sel = list[(k + Number(b.dataset.nav) + list.length) % list.length].i; draw(); });
      decisionEl.querySelector<HTMLInputElement>('#fl-cf')?.addEventListener('change', (e) => { cf = (e.target as HTMLInputElement).checked; draw(); });
      decisionEl.querySelector<HTMLButtonElement>('#fl-back')!.onclick = () => { zone = null; draw(); };
      decisionEl.querySelector<HTMLButtonElement>('#fl-hold')!.onclick = hold;
      decisionEl.querySelector<HTMLButtonElement>('#fl-fire')!.onclick = () => fire(sel);
    };
    // Tapping a ringed target picks it (again: its next zone in reach).
    scene.onShip = (id) => {
      if (zone === null) { cardShip = id; showCard(); return; }
      const list = zoneOpts().filter((x) => x.o.target === id);
      if (!list.length) { cardShip = id; showCard(); return; }
      const cur = list.findIndex((x) => x.i === sel);
      sel = list[(cur + 1) % list.length].i;
      draw();
    };
    // Always start on the ring: pick the hull zone (the suggested one is highlighted), then the target.
    draw();
  }

  /** What the odds need to know about a shot; `refires` and `gear` come from upgrades and commanders. */
  type ShotOdds = { pool: DicePool; target: string; zone: Zone | null; refires?: number; gear?: string[] };
  /** A shot's headline number: the chance to break through the shields facing it (hull damage), or to destroy a squadron. */
  function throughPct(o: ShotOdds) {
    const shields = o.zone ? (unitById(o.target) as FleetShip).shields[o.zone] : 0;
    return Math.round(damageOdds(o.pool, o.zone ? shields : (sqDefOf(unitById(o.target) as FleetSquadron).hull - unitById(o.target).damage) - 1, undefined, o.refires).through * 100);
  }
  /** The best of a zone's options against one target (its zones can differ). */
  function bestFor<T extends ShotOdds>(list: T[], target: string): T {
    return list.filter((o) => o.target === target).reduce((b, o) => (throughPct(o) > throughPct(b) ? o : b));
  }
  /** The odds line on a target's name plate. */
  function oddsShort(o: ShotOdds) {
    const shields = o.zone ? (unitById(o.target) as FleetShip).shields[o.zone] : 0;
    return `<b>${throughPct(o)}%</b> ${o.zone ? (shields ? 'through' : 'hull') : 'kill'}`;
  }

  /** "4 guns · likely 2–4 damage · 70% to break through 3 shields". */
  function oddsText(o: ShotOdds, extraGun = false, weakCrits = false) {
    const gear = o.gear?.length ? ` · ${o.gear.map(gearTag).join(' ')}` : '';
    const pool = { ...o.pool };
    const add = extraGun ? concentrateColor(pool) : undefined;
    if (add) pool[add] = (pool[add] ?? 0) + 1;
    if (!o.zone) {
      const q = unitById(o.target) as FleetSquadron;
      const left = squadronHull(q) - q.damage;
      const odds = damageOdds(pool, left - 1, undefined, o.refires);
      const r = odds.low === odds.high ? `${odds.low}` : `${odds.low}–${odds.high}`;
      return `${gunsHtml(pool)} guns · likely ${r} damage · ${Math.round(odds.through * 100)}% to destroy it (${left} hull left)${gear}`;
    }
    const shields = shipById(state, o.target).shields[o.zone];
    // A squadron without Bomber: critical hits don't hurt ships, so they're left out of the odds.
    const odds = damageOdds(pool, shields, weakCrits ? faceDamage({ weakCrits }) : undefined, o.refires);
    const pct = Math.round(odds.through * 100);
    const range = odds.low === odds.high ? `${odds.low}` : `${odds.low}–${odds.high}`;
    return `${gunsHtml(pool)} guns · likely ${range} damage · ${pct}% to ${shields ? `break through ${shields} shield${shields > 1 ? 's' : ''}` : 'hit the hull'}${gear}`;
  }

  function attackHeader() {
    const atk = state.attack!;
    const dmg = atk.weakCrits ? atk.dice.reduce((a, d) => a + ({ blank: 0, acc: 0, hit: 1, crit: 0, hit2: 2, hitcrit: 1 })[d.face], 0) : shotDamage(atk.dice);
    return `<div class="fl-tray">${shipName(atk.attacker)} → ${aimName(atk.defender, atk.zone)} · ${atk.from ? `${atk.range} range` : 'close'}
      ${shotChips(atk.dice)}<div class="fl-volley">${volley(atk.dice)} · <b>${dmg} damage</b> before defenses${atk.weakCrits ? ' (critical hits don\'t hurt ships without Bomber)' : ''}</div></div>`;
  }

  function tokenChip(s: FleetShip | FleetSquadron, i: number, on: boolean, disabled = false, note = '') {
    const t = s.tokens[i];
    return `<button class="fl-token ${t.state} ${on ? 'on' : ''} ${disabled ? 'off' : ''}" data-t="${i}" ${disabled ? 'aria-disabled="true"' : ''} data-tip="${TOKEN_NAME[t.kind]}" data-help="${tokenHelp(t.kind)}">${TOKEN_NAME[t.kind]}<small>${note || (t.state === 'exhausted' ? 'exhausted: spending discards it' : 'ready')}</small></button>`;
  }

  function renderLocks(count: number) {
    const atk = state.attack!;
    const d = unitById(atk.defender);
    const lockable = d.tokens.map((_, i) => i).filter((i) => d.tokens[i].state !== 'discarded');
    let sel = suggestLocks(state, d, atk, count);
    const a = unitById(atk.attacker);
    scene.highlightTarget(d, atk.zone, 0xff5a5a, 0.5);
    const draw = () => {
      decisionEl.innerHTML = `<h2>${seatTag(a.owner)}Lock-on: block ${count === 1 ? 'a defense token' : `${count} defense tokens`}</h2>
        ${attackHeader()}
        <p class="hint">Your gunners got ${count === 1 ? 'a lock-on' : `${count} lock-ons`}: a shot that locks onto the target's systems. Pick ${count === 1 ? 'one of its defense tokens' : `${count} of its defense tokens`}: ${shipName(d.id)} can't use ${count === 1 ? 'it' : 'them'} against this attack. Block the one that would save it the most damage (the suggested one is lit). ${holdHint()}</p>
        <div class="fl-tokens">${lockable.map((i) => tokenChip(d, i, sel.includes(i))).join('')}</div>
        <button class="go" id="fl-ok">Lock ${sel.length ? sel.map((i) => TOKEN_NAME[d.tokens[i].kind]).join(' and ') : 'nothing'}</button>`;
      decisionEl.querySelectorAll<HTMLButtonElement>('.fl-token').forEach((b) => b.onclick = () => {
        const i = Number(b.dataset.t);
        sel = sel.includes(i) ? sel.filter((x) => x !== i) : [...sel, i].slice(-count);
        draw();
      });
      decisionEl.querySelector<HTMLButtonElement>('#fl-ok')!.onclick = () => act({ type: 'lock', player: a.owner, tokens: sel });
    };
    draw();
  }

  function renderDefend() {
    const atk = state.attack!;
    const d = unitById(atk.defender);
    const usable = spendableTokens(d, atk);
    const best = () => suggestDefense(state, d, atk);
    let spend: Spend[] = best();
    scene.highlightTarget(d, atk.zone, 0xff5a5a, 0.5);
    cardShip = d.id;
    const draw = () => {
      const r = resolveDefense(d, atk, spend, () => 'blank');
      const evade = spend.find((sp) => d.tokens[sp.token].kind === 'evade');
      const redirect = spend.find((sp) => d.tokens[sp.token].kind === 'redirect');
      const dz = atk.zone, ds = 'shields' in d ? d.shields : null;
      const preview = r.total === 0 ? 'No damage' : [
        ...Object.entries(r.shields).map(([z, n]) => `${n} on ${ZONE_NAME[z as Zone]} shields`),
        ...(r.hull ? [`<b class="fl-hulldmg">${r.hull} hull</b>`] : []),
      ].join(', ');
      decisionEl.innerHTML = `<h2>${seatTag(d.owner)}Defend <span class="${d.owner}c">${esc(d.name)}</span></h2>
        ${attackHeader()}
        <p class="hint">Tap defense tokens to use them against this attack; the damage line below updates. ${holdHint()} <b>Best defense</b> picks for you.</p>
        <div class="fl-tokens">${d.tokens.map((t, i) => t.state === 'discarded' ? '' : tokenChip(d, i, spend.some((sp) => sp.token === i), !usable.includes(i),
          atk.locked.includes(i) ? 'blocked by a lock-on' : t.kind === 'evade' && atk.range === 'close' ? 'no use at close range' : '')).join('')}</div>
        ${evade ? `<p class="hint">Evade ${atk.range === 'long' ? 'dodges the heaviest hit' : 'makes the heaviest hit re-aim (it may still land)'}.</p>` : ''}
        ${redirect && dz && ds ? `<div class="fl-row">Redirect to: ${ADJACENT[dz].map((z) => `<button class="opt mini ${redirect.zone === z ? 'confirm' : ''}" data-z="${z}">${ZONE_NAME[z]} (${ds[z]})</button>`).join('')}</div>` : ''}
        <p class="fl-preview">Damage: ${preview}${r.crit ? ', and the first damage card lands <b class="fl-hulldmg">face up</b> (a critical hit)' : ''}${r.containedBy ? ` · ${gearTag(r.containedBy)} keeps the critical hit face down` : ''}${evade && atk.range === 'medium' ? ' <small>(if the re-aimed shot misses)</small>' : ''}</p>
        <div class="fl-row"><button class="opt mini" id="fl-best">Best defense</button><button class="go" id="fl-ok">Take it</button></div>`;
      decisionEl.querySelectorAll<HTMLButtonElement>('.fl-token').forEach((b) => b.onclick = () => {
        if (b.classList.contains('off')) return;
        const i = Number(b.dataset.t), kind = d.tokens[i].kind;
        const had = spend.some((sp) => sp.token === i);
        spend = spend.filter((sp) => d.tokens[sp.token].kind !== kind);
        if (!had) {
          const sp: Spend = { token: i };
          if (kind === 'evade') sp.die = atk.dice.reduce((bi, x, k) => (dmg(x) > dmg(atk.dice[bi]) ? k : bi), 0);
          if (kind === 'redirect' && atk.zone && 'shields' in d) { const sh = d.shields; sp.zone = [...ADJACENT[atk.zone]].sort((a, b) => sh[b] - sh[a])[0]; }
          spend.push(sp);
        }
        draw();
      });
      decisionEl.querySelectorAll<HTMLButtonElement>('[data-z]').forEach((b) => b.onclick = () => { redirect!.zone = b.dataset.z as Zone; draw(); });
      decisionEl.querySelector<HTMLButtonElement>('#fl-best')!.onclick = () => { spend = best(); draw(); };
      decisionEl.querySelector<HTMLButtonElement>('#fl-ok')!.onclick = () => act({ type: 'defend', player: d.owner, spend });
    };
    draw();
  }
  const dmg = (d: Die) => ({ blank: 0, acc: 0, hit: 1, crit: 1, hit2: 2, hitcrit: 2 })[d.face];

  function clickText(clicks: number[]) {
    return clicks.map((c) => (c === 0 ? '·' : c > 0 ? `↰${c}` : `↱${-c}`)).join(' ');
  }

  function renderManeuver(ship: FleetShip) {
    const sug = chooseManeuver(state, ship);
    const def = defOf(ship);
    const tokenHeld = hasToken(ship, 'navigate');
    let useToken = sug.useToken;
    let speed = sug.speed;
    let clicks = [...sug.clicks];
    const nav = () => navigateAllowance(state, ship, useToken);
    const legal = (sp: number, cl: number[]) => legalManeuver(ship, sp, cl, nav());
    const minSpeed = () => Math.max(0, ship.speed - nav().speed);
    const maxSpeed = () => Math.min(shipTopSpeed(ship), ship.speed + nav().speed);
    const chart = (sp: number) => (sp ? def.speedChart[sp - 1] : []);
    /** How far each joint may bend right now: its chart limit, plus Navigate's extra click if no other joint has it. */
    const limits = () => chart(speed).map((base, j) => {
      const bonusFree = nav().yaw && base < MAX_CLICKS && clicks.every((c, k) => k === j || Math.abs(c) <= chart(speed)[k]);
      return base + (bonusFree ? 1 : 0);
    });
    /** Change speed, keeping each joint's bend where it still fits. */
    const setSpeed = (sp: number) => {
      const next: number[] = [];
      for (let j = 0; j < sp; j++) {
        const want = clicks[j] ?? 0;
        const tryIt = [...next, want, ...Array(sp - j - 1).fill(0)];
        next.push(legal(sp, tryIt) ? want : Math.max(-chart(sp)[j], Math.min(chart(sp)[j], want)));
      }
      speed = sp;
      clicks = next;
    };
    /** How far a move turns: heading change, then how far it slides sideways (positive = to the ship's left). */
    const turnOf = (final: { x: number; y: number; h: number }) => {
      const h = ship.pose.h;
      const dh = Math.atan2(Math.sin(final.h - h), Math.cos(final.h - h));
      const side = -Math.sin(h) * (final.x - ship.pose.x) + Math.cos(h) * (final.y - ship.pose.y);
      return dh + side * 0.0005;
    };
    /** Every distinct move at this speed, from hardest right to hardest left: the quick-turn slider's stops. */
    const quickTurns = () => {
      const all = maneuverOptions(ship, nav()).filter((m) => m.speed === speed)
        .map((m) => ({ clicks: m.clicks, final: toolPath(ship, ship.pose, m.clicks).final }));
      all.sort((x, y) => x.clicks.reduce((a, c) => a + Math.abs(c), 0) - y.clicks.reduce((a, c) => a + Math.abs(c), 0));
      const out: typeof all = [];
      for (const o of all) if (!out.some((q) => Math.hypot(q.final.x - o.final.x, q.final.y - o.final.y) < 3 && Math.abs(q.final.h - o.final.h) < 0.05)) out.push(o);
      return out.sort((a, b) => turnOf(a.final) - turnOf(b.final));
    };
    const bendWord = (c: number) => (c === 0 ? 'straight' : `${c > 0 ? '↰' : '↱'} ${Math.abs(c)}`);
    const go = () => { scene.showEdge(null); act({ type: 'maneuver', player: ship.owner, speed, clicks, ...(useToken ? { useToken: true } : {}) }); };
    const draw = () => {
      const mv = resolveManeuver(state, ship, clicks);
      const bad = mv.offTable || !!mv.collided;
      const lim = limits();
      scene.showRuler(ship, clicks, lim, bad);
      scene.showGhost(ship, mv.final, mv.path, bad);
      const room = Math.min(mv.final.x, state.table.w - mv.final.x, mv.final.y, state.table.h - mv.final.y);
      const nearEdge = !mv.offTable && room < SPEED_SEGMENT * 3;
      scene.showEdge(mv.offTable ? 'out' : nearEdge ? 'near' : null);
      const n = nav();
      // Gear that changes this move, with or without a Navigate order.
      const dialNow = state.active?.dial === 'navigate';
      const byGear = fleetEffects(ship, 'navigate').filter((x) => x.effect.when === 'always' || dialNow).map((x) => x.source);
      const isSug = useToken === sug.useToken && speed === sug.speed && clicks.join() === sug.clicks.join();
      const notes = [
        mv.offTable ? '<b class="fl-warn">Leaves the battle: this ship retreats and can\'t come back. The enemy scores half its points.</b>' : '',
        nearEdge ? '<b class="fl-warn">Close to the edge of the battle. Plan a turn, or it will retreat.</b>' : '',
        mv.collided ? `<b class="fl-warn">Runs into ${shipName(mv.collided)}: stops ${mv.shortened} short, and both ships take 1 damage.</b>` : '',
      ].filter(Boolean).join('<br>');
      const speedHelp = n.speed
        ? `${byGear.length ? byGear.map((g) => esc(gearName(g))).join(' and ') : 'Navigate'} lets this ship change speed by ${n.speed === 1 ? '1' : `up to ${n.speed}`} now. The new speed stays for the next rounds. Top speed ${shipTopSpeed(ship)}.`
        : 'Ships keep their speed. Only a Navigate order (or a Navigate token) changes it, so plan turns ahead.';
      const jointHelp = 'Each joint of the ruler bends a few clicks left or right. How far depends on the ship and its speed: faster ships bend less. The faint lines show the joint\'s range. Bending early makes a wide sweep; bending late a short hook; left then right slides sideways.';
      const turns = speed ? quickTurns() : [];
      const t = turnOf(toolPath(ship, ship.pose, clicks).final);
      let at = 0;
      turns.forEach((q, k) => { if (Math.abs(turnOf(q.final) - t) < Math.abs(turnOf(turns[at].final) - t)) at = k; });
      // Speed can only change with Navigate: without it, just say the speed (hold it for why).
      decisionEl.innerHTML = `<h2>${seatTag(ship.owner)}<span class="${ship.owner}c">${esc(ship.name)}</span>: move${n.speed ? '' : ` <small class="fl-speed-plain" data-tip="Speed" data-help="${esc(speedHelp)}">at speed ${speed}</small>`}</h2>
        ${n.speed ? `<div class="fl-speedrow">
          <button class="opt mini" id="fl-slow" ${speed > minSpeed() ? '' : 'disabled'} aria-label="Slower">−</button>
          <span class="fl-speed-now" data-tip="Speed" data-help="${esc(speedHelp)}">Speed <b>${speed}</b>${speed !== ship.speed ? ` <small>(was ${ship.speed})</small>` : ''}</span>
          <button class="opt mini" id="fl-fast" ${speed < maxSpeed() ? '' : 'disabled'} aria-label="Faster">+</button>
          <small class="hint">${dialNow || useToken ? 'Navigate: speed can change' : 'speed can change'}</small>
        </div>` : ''}
        ${byGear.length ? `<div class="fl-gearrow">${byGear.map((g) => gearChip(g)).join('')}</div>` : ''}
        ${tokenHeld ? `<label class="fl-row fl-check"><input type="checkbox" id="fl-navtok" ${useToken ? 'checked' : ''}> ${cmdChip('navigate')} Spend the Navigate token: change speed by 1</label>` : ''}
        ${speed ? `<div class="fl-joints" style="--n:${speed}">${clicks.map((c, j) => `
          <div class="fl-jointctl">
            <small data-tip="Joint ${j + 1}" data-help="${esc(jointHelp)}">Joint ${j + 1}</small>
            <div class="fl-jrow">
              <button class="opt mini" data-j="${j}" data-d="1" ${legal(speed, clicks.map((x, k) => (k === j ? x + 1 : x))) ? '' : 'disabled'} aria-label="Joint ${j + 1} left">◀</button>
              <b>${bendWord(c)}</b>
              <button class="opt mini" data-j="${j}" data-d="-1" ${legal(speed, clicks.map((x, k) => (k === j ? x - 1 : x))) ? '' : 'disabled'} aria-label="Joint ${j + 1} right">▶</button>
            </div>
            <div class="fl-pips">${Array.from({ length: lim[j] * 2 + 1 }, (_, k) => lim[j] - k).map((v) => `<i class="${v === c ? 'on' : ''}${Math.abs(v) > chart(speed)[j] ? ' nav' : ''}"></i>`).join('')}</div>
          </div>`).join('')}</div>
        ${turns.length > 1 ? `<label class="fl-quick"><span>Quick turn</span><span class="hint">left</span><input type="range" id="fl-quick" min="0" max="${turns.length - 1}" value="${turns.length - 1 - at}" step="1"><span class="hint">right</span></label>` : ''}`
        : '<p class="hint">Speed 0: the ship holds its position.</p>'}
        ${notes ? `<p>${notes}</p>` : ''}
        <div class="fl-row">${isSug ? '<small class="hint">suggested move</small>' : '<button class="opt mini" id="fl-sug">Suggested</button>'}<button class="go" id="fl-go">Set move</button></div>`;
      const q = <T extends HTMLElement>(sel: string) => decisionEl.querySelector<T>(sel);
      const slow = q<HTMLButtonElement>('#fl-slow'), fast = q<HTMLButtonElement>('#fl-fast');
      if (slow) slow.onclick = () => { setSpeed(speed - 1); draw(); };
      if (fast) fast.onclick = () => { setSpeed(speed + 1); draw(); };
      q<HTMLInputElement>('#fl-navtok')?.addEventListener('change', (e) => {
        useToken = (e.target as HTMLInputElement).checked;
        setSpeed(Math.max(minSpeed(), Math.min(maxSpeed(), speed)));
        draw();
      });
      decisionEl.querySelectorAll<HTMLButtonElement>('[data-j]').forEach((b) => b.onclick = () => {
        const j = Number(b.dataset.j), d = Number(b.dataset.d);
        clicks = clicks.map((x, k) => (k === j ? x + d : x));
        draw();
      });
      q<HTMLInputElement>('#fl-quick')?.addEventListener('input', (e) => {
        const v = Number((e.target as HTMLInputElement).value);
        clicks = [...turns[turns.length - 1 - v].clicks];
        draw();
      });
      const sugBtn = q<HTMLButtonElement>('#fl-sug');
      if (sugBtn) sugBtn.onclick = () => { useToken = sug.useToken; speed = sug.speed; clicks = [...sug.clicks]; draw(); };
      q<HTMLButtonElement>('#fl-go')!.onclick = go;
    };
    scene.setRings({ [ship.id]: GREEN });
    scene.hideLabelOf(ship.id);
    if (scene.camMode === 'follow') void scene.focusMove(ship, maxSpeed() * SPEED_SEGMENT);
    draw();
  }

  // ---- commands ----
  function suggestionFor<K extends FleetCommand['type']>(st: FleetState, type: K) {
    const c = fleetDecide(st);
    return (c.type === type ? c : null) as Extract<FleetCommand, { type: K }> | null;
  }

  /** Orders, one ship at a time: what it does in each round it plans ahead, in plain words. */
  function renderCommands(pid: PlayerId) {
    const sug = suggestionFor({ ...state, pending: { kind: 'commands', players: [pid] } }, 'setDials')!;
    const picks: Record<string, Command[]> = structuredClone(sug.dials);
    const ships = state.ships.filter((sh) => sh.owner === pid && !sh.destroyed && picks[sh.id]?.length);
    // The Squadron order only matters with squadrons to send.
    const cmdList = COMMANDS.filter((c) => c !== 'squadron' || state.squadrons.some((q) => q.owner === pid && !q.destroyed));
    let k = 0, furthest = 0;
    const roundsText = (a: number, b: number) => (a === b ? `round ${a}` : `rounds ${a}–${b}`);
    const draw = () => {
      const sh = ships[k];
      const def = defOf(sh);
      const have = sh.dials.length;
      const first = state.round + have; // the round the first new order is for
      const last = first + picks[sh.id].length - 1;
      cardShip = sh.id;
      showCard();
      scene.clearOverlay();
      scene.setRings({ [sh.id]: GREEN });
      if (scene.camMode === 'follow') void scene.focusShip(sh);
      const intro = have === 0 && def.command > 1
        ? `This ship gives its orders ${def.command} rounds ahead. Choose what it will do in each of ${roundsText(first, last)}.`
        : have === 0
          ? `Choose what this ship will do this round.`
          : `It already has orders for ${roundsText(state.round, first - 1)}. Choose its order for round ${first}.`;
      decisionEl.innerHTML = `<h2>${seatTag(pid)}Orders for <span class="${sh.owner}c">${esc(sh.name)}</span>
          ${ships.length > 1 ? `<small class="fl-of">ship ${k + 1} of ${ships.length}</small>` : ''}</h2>
        <p class="hint">${intro} When the ship activates, that round's order is revealed: carry it out then, or save it as a token for a later turn.</p>
        ${gearRow(sh)}
        ${picks[sh.id].map((c, i) => `<div class="fl-order"><div class="fl-order-round">Round ${first + i}</div>
          <div class="fl-cmdrow ${cmdList.length === 4 ? 'four' : ''}">${cmdList.map((x) => `<button class="fl-cmdbtn ${x} ${x === c ? 'on' : ''}" data-i="${i}" data-c="${x}">
            ${cmdChip(x)}<b>${COMMAND_INFO[x].name}</b></button>`).join('')}</div>
          <small class="fl-cmdhelp">${COMMAND_INFO[c].name}: ${COMMAND_HELP[c]}</small>
        </div>`).join('')}
        <div class="fl-row">
          ${k > 0 ? '<button class="opt mini" id="fl-prev">Back</button>' : ''}
          <button class="opt mini" id="fl-sug">Use suggestions${ships.length > 1 ? ' for all' : ''}</button>
          <button class="go" id="fl-next">${k < ships.length - 1 ? 'Next ship' : 'Done: start the round'}</button>
        </div>`;
      // The rest of the fleet, so orders can be matched up: tap a ship to go back to it.
      const others = state.ships.filter((x) => x.owner === pid && !x.destroyed && x.id !== sh.id);
      drawPlan(sh, picks[sh.id], others.length ? `<div class="fl-ordfleet">${others.map((x) => {
        const at = ships.indexOf(x), seen = at < 0 || at <= furthest;
        const now = orderTimeline(state, x, seen ? picks[x.id] ?? [] : []);
        return `<button class="opt mini" ${at < 0 ? 'disabled' : `data-ship="${at}"`}><b>${esc(x.name)}</b> ${now.filter((o) => o.when !== 'past').map((o) => cmdChip(o.command!)).join('')}${seen ? '' : '<small>not chosen yet</small>'}</button>`;
      }).join('')}</div>` : '');
      planEl.querySelectorAll<HTMLButtonElement>('[data-ship]').forEach((b) => b.onclick = () => { k = Number(b.dataset.ship); furthest = Math.max(furthest, k); draw(); });
      decisionEl.querySelectorAll<HTMLButtonElement>('.fl-cmdbtn').forEach((b) => b.onclick = () => {
        picks[sh.id][Number(b.dataset.i)] = b.dataset.c as Command;
        draw();
      });
      decisionEl.querySelector<HTMLButtonElement>('#fl-prev')?.addEventListener('click', () => { k--; draw(); });
      decisionEl.querySelector<HTMLButtonElement>('#fl-sug')!.onclick = () => act({ type: 'setDials', player: pid, dials: structuredClone(sug.dials) });
      decisionEl.querySelector<HTMLButtonElement>('#fl-next')!.onclick = () => {
        if (k < ships.length - 1) { k++; furthest = Math.max(furthest, k); draw(); } else act({ type: 'setDials', player: pid, dials: picks });
      };
    };
    draw();
  }

  function renderReveal(ship: FleetShip, c: Command) {
    const info = COMMAND_INFO[c];
    const sug = suggestionFor(state, 'reveal');
    const bankable = canBank(ship, c);
    const why = sug?.bank
      ? (c === 'concentrate' ? 'Nothing is in range to shoot, so save it.' : c === 'repair' ? 'Nothing needs repairing, so save it.' : c === 'squadron' ? 'No squadrons are close enough to hear it, so save it.' : 'Save it for later.')
      : '';
    decisionEl.innerHTML = `<h2>${seatTag(ship.owner)}<span class="${ship.owner}c">${esc(ship.name)}</span>'s order: ${cmdChip(c)} ${info.name}</h2>
      <button class="choice${sug?.bank ? '' : ' rec'}" id="fl-spend"><b>Carry it out now</b><span>${info.dial[0].toUpperCase()}${info.dial.slice(1)}, this turn.</span></button>
      <button class="choice${sug?.bank ? ' rec' : ''}" id="fl-bank" ${bankable ? '' : 'disabled'}><b>Save it as a token</b><span>Keep it to ${info.token} on a later turn.${bankable ? '' : ` <i>It can't: it already holds a ${info.name} token, or as many tokens as it can (${tokenLimit(ship)}).</i>`}</span></button>
      ${why ? `<p class="hint">Suggested: ${why}</p>` : ''}`;
    const spend = () => act({ type: 'reveal', player: ship.owner, bank: false });
    const bank = () => act({ type: 'reveal', player: ship.owner, bank: true });
    decisionEl.querySelector<HTMLButtonElement>('#fl-bank')!.onclick = bank;
    decisionEl.querySelector<HTMLButtonElement>('#fl-spend')!.onclick = spend;
    scene.setRings({ [ship.id]: GREEN });
    const icon = { navigate: ICONS.boost, concentrate: ICONS.focus, repair: ICONS.repair, squadron: ICONS.coordinate }[c];
    if (useRing()) scene.showRadial(ship.pose, [
      { icon, label: 'Carry out', title: `Carry out ${info.name} now`, help: `${info.dial[0].toUpperCase()}${info.dial.slice(1)}, this turn.`, active: !sug?.bank, onClick: spend },
      { icon: ICONS.reload, label: 'Save', title: 'Save it as a token', help: `Keep it to ${info.token} on a later turn.`, active: !!sug?.bank, disabled: !bankable, onClick: bank },
    ], { caption: `${info.name}: carry it out, or save it?`, unitId: ship.id });
  }

  function renderRepair(ship: FleetShip, points: number, tokenPoints: number) {
    const def = defOf(ship);
    const sug = suggestionFor(state, 'repair');
    let useToken = sug?.useToken ?? false;
    let plan: RepairAction[] = sug?.actions ? [...sug.actions] : [];
    const after = () => { const c = structuredClone(ship); applyRepairs(c, plan); return c; };
    const spent = () => plan.reduce((a, r) => a + REPAIR_COST[r.kind], 0);
    const draw = () => {
      const budget = points + (useToken ? tokenPoints : 0);
      if (spent() > budget) plan = [];
      const c = after();
      const left = budget - spent();
      const choices: { r: RepairAction; label: string }[] = [];
      if (c.damage > 0) choices.push({ r: { kind: 'hull' }, label: 'Repair 1 hull' });
      for (const z of ZONES) if (c.shields[z] < maxShields(ship, z)) {
        choices.push({ r: { kind: 'recover', zone: z }, label: `Recover a ${ZONE_NAME[z]} shield` });
        for (const f of ADJACENT[z]) if (c.shields[f] > 0) choices.push({ r: { kind: 'move', from: f, to: z }, label: `Move a shield ${ZONE_NAME[f]} → ${ZONE_NAME[z]}` });
      }
      decisionEl.innerHTML = `<h2>${seatTag(ship.owner)}<span class="${ship.owner}c">${esc(ship.name)}</span>: repair</h2>
        <p class="hint">Engineering points: ${left} of ${budget} left. Move a shield to the next zone for 1, recover a shield for 2, repair a hull damage for 3.</p>
        ${tokenPoints ? `<label class="fl-row fl-check"><input type="checkbox" id="fl-reptok" ${useToken ? 'checked' : ''}> ${cmdChip('repair')} Spend the Repair token: +${tokenPoints} points</label>` : ''}
        ${plan.length ? `<div class="fl-plan">${plan.map((r) => `<span>${repairText(r)}</span>`).join('')} <button class="opt mini" id="fl-clear">Clear</button></div>` : ''}
        ${choices.map((ch, i) => `<button class="opt" data-r="${i}" ${REPAIR_COST[ch.r.kind] > left ? 'disabled' : ''}>${ch.label} <span class="odds">${REPAIR_COST[ch.r.kind]}</span></button>`).join('') || '<p class="hint">Nothing to repair.</p>'}
        <div class="fl-row"><button class="opt mini" id="fl-sug">Suggested</button><button class="go" id="fl-ok">${plan.length ? 'Repair' : 'Skip'}</button></div>`;
      decisionEl.querySelector<HTMLInputElement>('#fl-reptok')?.addEventListener('change', (e) => { useToken = (e.target as HTMLInputElement).checked; draw(); });
      decisionEl.querySelector<HTMLButtonElement>('#fl-clear')?.addEventListener('click', () => { plan = []; draw(); });
      decisionEl.querySelectorAll<HTMLButtonElement>('[data-r]').forEach((b) => b.onclick = () => { plan.push(choices[Number(b.dataset.r)].r); draw(); });
      decisionEl.querySelector<HTMLButtonElement>('#fl-sug')!.onclick = () => { useToken = sug?.useToken ?? false; plan = sug?.actions ? [...sug.actions] : []; draw(); };
      decisionEl.querySelector<HTMLButtonElement>('#fl-ok')!.onclick = () => act({ type: 'repair', player: ship.owner, useToken: useToken && plan.length > 0 && spent() > points, actions: plan });
    };
    draw();
  }

  function renderReroll() {
    const atk = state.attack!;
    const a = shipById(state, atk.attacker);
    const die = suggestionFor(state, 'reroll')?.die ?? null;
    // Nothing missed: nothing to fire again, so keep the token without asking.
    if (die === null) { act({ type: 'reroll', player: a.owner, die: null }); return; }
    decisionEl.innerHTML = `<h2>${seatTag(a.owner)}${cmdChip('concentrate')} Fire a missed shot again?</h2>
      ${attackHeader()}
      <button class="choice rec" id="fl-ok"><b>Fire again</b><span>Spend the Concentrate Fire token to fire one ${atk.dice[die].face === 'blank' ? 'missed shot' : 'unneeded lock-on'} again.</span></button>
      <button class="choice" id="fl-keep"><b>Keep the token</b><span>Save it for a later attack.</span></button>`;
    decisionEl.querySelector<HTMLButtonElement>('#fl-keep')!.onclick = () => act({ type: 'reroll', player: a.owner, die: null });
    decisionEl.querySelector<HTMLButtonElement>('#fl-ok')!.onclick = () => act({ type: 'reroll', player: a.owner, die });
  }

  // ---- deployment ----
  function renderDeploy(u: FleetShip | FleetSquadron) {
    const ship = isShipUnit(u) ? u : null;
    const near = u.owner === state.players[0].id;
    scene.showDeployZone(near);
    let spot: { x: number; y: number } | null = null;
    let speed = ship ? Math.min(2, shipTopSpeed(ship)) : 0;
    const left = state.undeployed.filter((id) => unitById(id).owner === u.owner).length;
    const show = (p: { x: number; y: number } | null, ok = true) => {
      if (!p) { scene.clearGhost(); return; }
      if (ship) scene.showGhost(ship, { x: p.x, y: p.y, h: ship.pose.h }, [{ x: p.x, y: p.y, h: ship.pose.h }], !ok);
      else scene.showSquadronGhost(p, ok, u as FleetSquadron);
    };
    const draw = () => {
      decisionEl.innerHTML = `<h2>${seatTag(u.owner)}Deploy <span class="${u.owner}c">${esc(u.name)}</span></h2>
        <p class="hint">Tap inside your zone (the lit band) to place it. Players take turns placing one ship or squadron at a time. Keep clear of obstacles.</p>
        ${ship ? `<div class="fl-row">Starting speed: ${Array.from({ length: shipTopSpeed(ship) + 1 }, (_, v) => `<button class="opt mini ${v === speed ? 'confirm' : ''}" data-speed="${v}">${v}</button>`).join('')}</div>` : ''}
        <div class="fl-row"><button class="opt mini" id="fl-auto">Place ${left > 1 ? `all ${left} of mine` : 'it'} automatically</button>
          <button class="go" id="fl-place" ${spot ? '' : 'disabled'}>${spot ? 'Deploy here' : 'Tap your zone'}</button></div>`;
      decisionEl.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((b) => b.onclick = () => { speed = Number(b.dataset.speed); draw(); });
      decisionEl.querySelector<HTMLButtonElement>('#fl-auto')!.onclick = () => { scene.showDeployZone(null); act({ type: 'autoDeploy', player: u.owner }); };
      decisionEl.querySelector<HTMLButtonElement>('#fl-place')!.onclick = () => {
        if (!spot) return;
        scene.showDeployZone(null);
        act({ type: 'deploy', player: u.owner, unitId: u.id, x: spot.x, y: spot.y, ...(ship ? { speed } : {}) });
      };
    };
    scene.boardFirst = true;
    scene.onBoard = (p) => {
      if (canDeployAt(state, u, p)) { spot = p; show(p); draw(); }
      else show(p, false);
    };
    scene.onBoardHover = (p) => { if (!spot) show(p, canDeployAt(state, u, p)); };
    cardShip = u.id;
    draw();
  }

  // ---- squadrons ----
  function squadronLine(q: FleetSquadron) {
    const def = sqDefOf(q);
    return `${q.leader ? `<b class="fl-lead">★ ${esc(q.leader.name)}</b> · ` : ''}hull ${squadronHull(q) - q.damage}/${squadronHull(q)} · speed ${def.speed}${def.keywords.length ? ` · ${def.keywords.join(', ')}` : ''}${isEngaged(state, q) ? ' · <b class="fl-warn">engaged</b>' : ''}`;
  }

  function renderSquadronCommand(ship: FleetShip, left: number, token: boolean) {
    const list = commandableSquadrons(state, ship);
    const sug = suggestionFor(state, 'commandSquadron');
    scene.setRings({ [ship.id]: GREEN, ...Object.fromEntries(list.map((q) => [q.id, GREEN])) });
    const pick = (id: string | null) => act({ type: 'commandSquadron', player: ship.owner, squadronId: id });
    const count = left ? `up to ${left} more squadron${left > 1 ? 's' : ''}${token ? ' (one more with its Squadron token)' : ''}` : 'one squadron with its Squadron token';
    decisionEl.innerHTML = `<h2>${seatTag(ship.owner)}${cmdChip('squadron')} <span class="${ship.owner}c">${esc(ship.name)}</span>: Squadron order</h2>
      <p class="hint">Tap a ringed squadron (or its card) to send it into action now: ${count}. Each can move and attack, in either order, and then sits out the squadron phase.</p>
      ${list.map((q) => unitCard(q, squadronLine(q), sug?.squadronId === q.id)).join('')}
      <div class="fl-row"><button class="opt mini ${sug && !sug.squadronId ? 'confirm' : ''}" id="fl-done">Done: on to the ship's attacks</button></div>`;
    decisionEl.querySelectorAll<HTMLButtonElement>('[data-unit]').forEach((b) => {
      b.onclick = () => pick(b.dataset.unit!);
      b.onmouseenter = () => { cardShip = b.dataset.unit!; showCard(); };
    });
    decisionEl.querySelector<HTMLButtonElement>('#fl-done')!.onclick = () => pick(null);
    scene.onShip = (id) => { if (list.some((q) => q.id === id)) pick(id); else { cardShip = id; showCard(); drawTactical(); } };
  }

  function renderSquadronActivate(pid: PlayerId, left: number) {
    const mine = state.squadrons.filter((q) => q.owner === pid && !q.destroyed);
    const ready = mine.filter((q) => !q.activated);
    scene.setRings(Object.fromEntries(ready.map((q) => [q.id, GREEN])));
    const pick = (id: string) => act({ type: 'activateSquadron', player: pid, squadronId: id });
    decisionEl.innerHTML = `<h2>${seatTag(pid)}Activate a squadron <small class="fl-of">${ready.length} ready</small></h2>
      <p class="hint">Tap a yellow card, or the squadron itself. ${left > 1 ? `You activate ${left}, then the other player does.` : 'One more this turn.'} Each moves <i>or</i> attacks (Rogue both). A squadron next to an enemy squadron is <b>engaged</b>: it can't fly away and can only fight the squadrons engaging it.</p>
      ${ready.map((q) => readyCard(q, squadronLine(q))).join('')}${doneList(mine.filter((q) => q.activated))}`;
    if (scene.camMode === 'follow') void scene.overview(true);
    decisionEl.querySelectorAll<HTMLButtonElement>('[data-unit]').forEach((b) => {
      const id = b.dataset.unit!;
      b.disabled = !ready.some((q) => q.id === id);
      b.onclick = () => pick(id);
      b.onmouseenter = () => { cardShip = id; showCard(); drawTactical(); };
    });
    scene.onShip = (id) => { if (ready.some((q) => q.id === id)) pick(id); else { cardShip = id; showCard(); drawTactical(); } };
  }

  /** A squadron's turn: Move, Attack or Done from the ring (tiles on phones), then the table for where or whom. */
  function renderSquadron(q: FleetSquadron, canMove: boolean, canAttack: boolean) {
    const def = sqDefOf(q);
    const a = state.activeSquadron!;
    const both = a.commanded || def.keywords.includes('rogue');
    const opts = canAttack ? squadronAttackOptions(state, q) : [];
    const sug = fleetDecide(state);
    let mode: 'menu' | 'move' | 'attack' = 'menu';
    let sel = sug.type === 'squadronAttack' ? opts.findIndex((o) => o.target === sug.target && o.zone === (sug.zone ?? null)) : 0;
    let spot: { x: number; y: number } | null = sug.type === 'squadronMove' ? { x: sug.x, y: sug.y } : null;
    cardShip = q.id;
    const engaged = isEngaged(state, q);
    const done = () => act({ type: 'squadronDone', player: q.owner });
    const draw = () => {
      scene.clearOverlay();
      scene.clearChips();
      scene.clearGhost();
      scene.setOdds({});
      scene.boardFirst = false;
      scene.onBoard = null;
      const head = `<h2>${seatTag(q.owner)}<span class="${q.owner}c">${esc(q.name)}</span>: ${canMove && canAttack ? (both ? 'move and attack' : 'move or attack') : canMove ? 'move' : 'attack'}</h2>`;
      if (mode === 'menu') {
        scene.setRings({ [q.id]: GREEN });
        decisionEl.innerHTML = `${head}<p class="hint">${both ? 'It can move and attack, in either order.' : 'It can move or attack, not both.'}${engaged ? ' <b>Engaged</b>: it can\'t move away, and can only attack the squadrons engaging it.' : ''}</p>`;
        const items: RadialItem[] = [
          { icon: ICONS.boost, label: 'Move', title: canMove ? 'Move' : engaged ? 'Engaged: it can\'t move away' : 'It can\'t move now', help: `Fly anywhere inside its circle (distance ${def.speed}). Then tap to choose the spot.`, disabled: !canMove, active: sug.type === 'squadronMove', onClick: () => { mode = 'move'; draw(); } },
          { icon: ICONS.lasers, label: 'Attack', title: canAttack ? `Attack: ${opts.length} target${opts.length > 1 ? 's' : ''}` : 'Nothing right next to it to attack', help: 'Attack something right next to it. Then tap a ringed target.', disabled: !canAttack, active: sug.type === 'squadronAttack', onClick: () => { mode = 'attack'; draw(); } },
          { icon: ICONS.skip, label: a.moved || a.attacked ? 'Done' : 'Skip', title: a.moved || a.attacked ? 'Done with this squadron' : 'Skip this squadron', cls: 'danger', onClick: done },
        ];
        actionChoice(q.pose, items, 'Move, attack, or done', decisionEl, q.id);
        return;
      }
      if (mode === 'move') {
        scene.setRings({ [q.id]: GREEN });
        scene.showReach(q, moveReach(q));
        scene.showSquadronGhost(spot, true, q);
        decisionEl.innerHTML = `${head}<p class="hint">Tap inside its circle to choose where it flies, then <b>Set move</b>.</p>
          <div class="fl-row"><button class="opt mini" id="fl-back">Back</button><button class="go" id="fl-move" ${spot ? '' : 'disabled'}>${spot ? 'Set move' : 'Tap inside the circle'}</button></div>`;
        decisionEl.querySelector<HTMLButtonElement>('#fl-back')!.onclick = () => { mode = 'menu'; draw(); };
        decisionEl.querySelector<HTMLButtonElement>('#fl-move')!.onclick = () => { if (spot) act({ type: 'squadronMove', player: q.owner, x: spot.x, y: spot.y }); };
        scene.boardFirst = true;
        scene.onBoard = (p) => {
          const dx = p.x - q.pose.x, dy = p.y - q.pose.y, d = Math.hypot(dx, dy), r = moveReach(q);
          const pt = d > r ? { x: q.pose.x + (dx / d) * r, y: q.pose.y + (dy / d) * r } : p;
          if (legalSquadronMove(state, q, pt.x, pt.y)) { spot = pt; draw(); } else scene.showSquadronGhost(pt, false);
        };
        return;
      }
      // Attack: targets red-ringed with odds on their plates; tap one, or cycle with ‹ ›.
      if (sel < 0 || sel >= opts.length) sel = 0;
      const o = opts[sel], t = unitById(o.target);
      const weak = !!o.zone && !def.keywords.includes('bomber');
      scene.setRings({ [q.id]: GREEN, ...Object.fromEntries(opts.map((x) => [x.target, x.target === o.target ? RED : DIM_RED])) });
      scene.setOdds(Object.fromEntries(opts.map((x) => [x.target, oddsShort(x)])));
      scene.highlightTarget(t, o.zone, 0xff5a5a, 0.55);
      scene.showLine(q, null, t, o.zone);
      decisionEl.innerHTML = `${head}
        <div class="fl-sight"><div class="fl-sight-row">
          <button class="gs-nav" data-nav="-1" aria-label="Previous target" ${opts.length < 2 ? 'disabled' : ''}>&#8249;</button>
          <div class="fl-sight-main"><div class="fl-sight-name">${o.zone ? aimName(o.target, o.zone) : `${shipName(o.target)} <small>(squadron)</small>`} <small class="hint">${sel + 1} / ${opts.length}</small></div>
            <div class="odds">${oddsText(o, false, weak)}${o.obstructed ? ' · obstructed' : ''}</div></div>
          <button class="gs-nav" data-nav="1" aria-label="Next target" ${opts.length < 2 ? 'disabled' : ''}>&#8250;</button></div></div>
        <div class="fl-row"><button class="opt mini" id="fl-back">Back</button><button class="go" id="fl-fire">Attack</button></div>`;
      decisionEl.querySelectorAll<HTMLButtonElement>('[data-nav]').forEach((b) => b.onclick = () => { sel = (sel + Number(b.dataset.nav) + opts.length) % opts.length; draw(); });
      decisionEl.querySelector<HTMLButtonElement>('#fl-back')!.onclick = () => { mode = 'menu'; draw(); };
      decisionEl.querySelector<HTMLButtonElement>('#fl-fire')!.onclick = () => act({ type: 'squadronAttack', player: q.owner, target: o.target, ...(o.zone ? { zone: o.zone } : {}) });
    };
    scene.onShip = (id) => {
      if (mode !== 'attack') { cardShip = id; showCard(); return; }
      const hits = opts.map((x, i) => ({ x, i })).filter((y) => y.x.target === id);
      if (!hits.length) { cardShip = id; showCard(); return; }
      const cur = hits.findIndex((y) => y.i === sel);
      sel = hits[(cur + 1) % hits.length].i;
      draw();
    };
    draw();
  }

  // ---- ship card ----
  /** The commander aboard or leading, and the ship's upgrades, as chips. */
  function gearRow(s: FleetShip) {
    if (!s.commander && !s.upgrades.length) return '';
    return `<div class="fl-gearrow">${s.commander ? `${gearChip(s.commander)}${s.flagship ? '<small class="fl-flag">★ flagship</small>' : ''}` : ''}${s.upgrades.map((u) => gearChip(u.id, u.uses)).join('')}</div>`;
  }
  function shipSummary(s: FleetShip) {
    const def = defOf(s);
    return `hull ${shipHull(s) - s.damage}/${shipHull(s)} · speed ${s.speed} · shields ${ZONES.map((z) => s.shields[z]).join('/')}`;
  }
  function showCard() {
    const id = cardShip ?? state.active?.shipId ?? null;
    const s = id ? state.ships.find((x) => x.id === id) ?? state.squadrons.find((x) => x.id === id) : null;
    if (!s) { cardEl.innerHTML = ''; return; }
    if (!isShipUnit(s)) {
      const def = sqDefOf(s);
      cardEl.innerHTML = `<div class="fl-shipcard ${s.destroyed ? 'gone' : ''}">
        <h3><span class="${s.owner}c">${esc(s.name)}</span>${'retreated' in s && s.retreated ? ' · retreated' : s.destroyed ? ' · destroyed' : s.activated ? ' · done this round' : ''}</h3>
        <small class="hint">${esc(def.role)} · ${def.points} pts</small>
        <div class="fl-sqstats"><span>Hull <b>${squadronHull(s) - s.damage}/${squadronHull(s)}</b></span><span>Speed <b>${def.speed}</b></span></div>
        ${s.leader ? `<p class="hint fl-kw"><b class="fl-lead">★ ${esc(s.leader.name)}</b> leads: 1 more hull${isVeteran(s) ? ', and as a veteran, one more shot in each attack' : ''}.</p>` : ''}
        <div class="fl-sqstats"><span>vs squadrons ${gunsHtml(def.antiSquadron)}</span><span>vs ships ${gunsHtml(def.battery)}</span></div>
        ${def.keywords.map((k) => `<p class="hint fl-kw">${KEYWORD_HELP[k]}</p>`).join('')}
        <div class="fl-tokens small">${s.tokens.map((t) => `<span class="fl-token ${t.state}" data-tip="${TOKEN_NAME[t.kind]}" data-help="${tokenHelp(t.kind)}">${TOKEN_NAME[t.kind]}</span>`).join('')}</div>
      </div>`;
      return;
    }
    const def = defOf(s);
    const zone = (z: Zone) => `<div class="fl-z ${z} ${s.shields[z] ? '' : 'down'}"><b>${s.shields[z]}</b><span>${gunsHtml(def.zones[z].dice)}</span></div>`;
    const seeDials = viewer === s.owner;
    const revealed = state.active?.shipId === s.id && state.active.dial ? `<span class="fl-slot"><small>now</small>${cmdChip(state.active.dial, ' spent')}</span>` : '';
    const stack = s.destroyed ? '' : `<div class="fl-cmdline"><span class="hint">Orders</span>${revealed}${s.dials.map((d) => cmdChip(seeDials ? d : 'hidden')).join('')}
      <span class="hint">Tokens</span>${s.commandTokens.map((c) => cmdChip(c, ' token')).join('') || '<small class="hint">none</small>'}</div>`;
    cardEl.innerHTML = `<div class="fl-shipcard ${s.destroyed ? 'gone' : ''}">
      <h3><span class="${s.owner}c">${esc(s.name)}</span>${'retreated' in s && s.retreated ? ' · retreated' : s.destroyed ? ' · destroyed' : s.activated ? ' · done this round' : ''}</h3>
      <small class="hint">${esc(def.role)} · ${shipPoints(s)} pts · command ${def.command}, engineering ${baseEngineering(s)}</small>
      <div class="fl-zones">${zone('front')}${zone('left')}<div class="fl-zc">Hull<br><b>${shipHull(s) - s.damage}/${shipHull(s)}</b><br>Speed ${s.speed}</div>${zone('right')}${zone('rear')}</div>
      ${stack}
      ${gearRow(s)}
      ${s.cards.length ? `<div class="fl-cards">${s.cards.filter((c) => c.faceUp).map((c) => `<div class="fl-dcard"><b>${DAMAGE_CARDS[c.id].name}</b>${c.zone ? ` <small>(${ZONE_NAME[c.zone]})</small>` : ''}<small>${DAMAGE_CARDS[c.id].text}</small></div>`).join('')}
        ${s.cards.some((c) => !c.faceUp) ? `<small class="hint">${s.cards.filter((c) => !c.faceUp).length} more damage card${s.cards.filter((c) => !c.faceUp).length > 1 ? 's' : ''} face down (just damage)</small>` : ''}</div>` : ''}
      <div class="fl-tokens small">${s.tokens.map((t) => `<span class="fl-token ${t.state}" data-tip="${TOKEN_NAME[t.kind]}" data-help="${tokenHelp(t.kind)}">${TOKEN_NAME[t.kind]}</span>`).join('')}</div>
    </div>`;
  }

  // ---- the end ----
  /** The end of a lesson: did you meet the goal? Then on to the next one, or try again. */
  function showLessonOver() {
    const l = lesson!;
    const mine = state.ships.filter((x) => x.owner === 'p1');
    const theirs = state.ships.filter((x) => x.owner === 'p2');
    const ok = l.goal.kind === 'destroy' ? theirs.every((x) => x.destroyed && !x.retreated)
      : l.goal.kind === 'survive' ? mine.some((x) => !x.destroyed)
        : state.result?.winner === 'p1';
    if (ok) markLesson(l.id);
    const i = LESSONS.indexOf(l);
    const next = LESSONS[i + 1];
    coachEl.hidden = true;
    const el = document.createElement('div');
    el.id = 'fleet-over';
    el.className = 'menu-screen';
    el.innerHTML = `<div class="menu-inner">
      <p class="hint menu-sub">Fleet Academy · lesson ${i + 1} of ${LESSONS.length}</p>
      <h1 class="menu-title">${ok ? 'Lesson complete' : 'Not this time'}</h1>
      <p class="fl-brief">${ok ? (next ? `Well done. Next: <b>${esc(next.title)}</b> (${esc(next.teaches)}).` : 'You\'ve finished the Fleet Academy. Build your own fleet and take on the AI from the Fleet battle screen.') : `The goal was: ${esc(l.goal.text)} Try again: the coach will be there.`}</p>
      <div class="fl-row"><button class="opt mini" id="fo-lessons">Lessons</button><button class="opt mini" id="fo-retry">Try again</button>
        ${ok && next ? '<button class="go" id="fo-next">Next lesson</button>' : ok ? '<button class="go" id="fo-done">Fleet battle</button>' : ''}</div>
    </div>`;
    document.body.appendChild(el);
    const close = () => { el.remove(); alive = false; scene.dispose(); root.remove(); };
    el.querySelector<HTMLButtonElement>('#fo-lessons')!.onclick = () => { close(); back(); };
    el.querySelector<HTMLButtonElement>('#fo-retry')!.onclick = () => { el.remove(); newGame(); };
    el.querySelector<HTMLButtonElement>('#fo-next')?.addEventListener('click', () => { close(); openBriefing(next!, () => back()); });
    el.querySelector<HTMLButtonElement>('#fo-done')?.addEventListener('click', () => { close(); back(); });
  }

  /** The end of a war map battle: what it cost, then back to the map. */
  function showWarOver() {
    const r = fleetReport(state), won = r.won || (r.drew && war!.fight.kind !== 'attack');
    const mine = state.ships.filter((x) => x.owner === 'p1');
    const el = document.createElement('div');
    el.id = 'fleet-over';
    el.className = 'menu-screen';
    el.innerHTML = `<div class="menu-inner">
      <p class="hint menu-sub">${esc(war!.fight.title)}</p><h1 class="menu-title">${won ? 'Victory' : 'Defeat'}</h1>
      <p class="hint menu-sub">${state.result!.winner ? '' : 'A draw goes to the defender. '}Points ${state.result!.score.p1} to ${state.result!.score.p2}</p>
      <ul class="war-toll">${mine.map((x, i) => `<li>${esc(x.name)}: ${r.mine[i].lost ? '<b class="fl-warn">lost</b>' : `hull ${shipHull(x) - r.mine[i].damage}/${shipHull(x)}${x.retreated ? ' (retreated)' : ''}`}</li>`).join('')}</ul>
      <div class="fl-row"><button class="go" id="fo-war">War map</button></div></div>`;
    document.body.appendChild(el);
    el.querySelector<HTMLButtonElement>('#fo-war')!.onclick = () => leave();
  }

  function showOver() {
    if (war) return showWarOver();
    const r = state.result!;
    const name = (pid: PlayerId) => players.find((p) => p.id === pid)!.name;
    const title = !r.winner ? 'Draw' : choice.versus === 'ai' ? (r.winner === 'p1' ? 'Victory' : 'Defeat') : `${FACTION_NAME[players.find((p) => p.id === r.winner)!.faction]} wins`;
    const el = document.createElement('div');
    el.id = 'fleet-over';
    el.className = 'menu-screen';
    el.innerHTML = `<div class="menu-inner">
      <h1 class="menu-title">${title}</h1>
      <p class="hint menu-sub">Fleet points scored (destroyed ships, and half for ships that retreat or are down to half their hull):</p>
      <div class="fl-score">${players.map((p) => `<div><span class="${p.id}c">${esc(name(p.id))}</span><b>${r.score[p.id]}</b></div>`).join('')}</div>
      <div class="fl-row"><button class="opt mini" id="fo-board">Look at the battle</button><button class="opt mini" id="fo-new">New fleets</button><button class="opt mini" id="fo-menu">Main menu</button><button class="go" id="fo-again">Rematch</button></div>
    </div>`;
    document.body.appendChild(el);
    el.querySelector<HTMLButtonElement>('#fo-again')!.onclick = () => { el.remove(); newGame(); };
    el.querySelector<HTMLButtonElement>('#fo-board')!.onclick = () => {
      el.remove();
      decisionEl.innerHTML = `<h2>${title}</h2><div class="fl-row"><button class="go" id="fl-again">Rematch</button><button class="opt mini" id="fl-leave">Leave</button></div>`;
      decisionEl.querySelector<HTMLButtonElement>('#fl-again')!.onclick = newGame;
      decisionEl.querySelector<HTMLButtonElement>('#fl-leave')!.onclick = () => leave();
    };
    el.querySelector<HTMLButtonElement>('#fo-new')!.onclick = () => { el.remove(); alive = false; scene.dispose(); root.remove(); openFleet(back); };
    el.querySelector<HTMLButtonElement>('#fo-menu')!.onclick = () => { el.remove(); leave(); };
  }

  newGame();
}
