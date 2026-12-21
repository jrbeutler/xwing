// Squad builder: the screen before a battle. Pick a points budget, add pilots, fit power-ups into
// their slots, and see the AI's squad (or let a second player build theirs). Hands the two squads to `onDeploy`; knows nothing about the board.
import {
  DEFAULT_BUDGET, PILOTS, SHIP_TYPES, UPGRADES, buildAiSquad, effectiveInitiative, fitsSlots, freeSlots, hullOf, isOffClass,
  shipCost, signatureTalents, squadCost, talentSlotCount, upgradeCost, upgradeOptions, validateSquad,
  type ActionType, type PilotDef, type ShipClass, type Squad, type SquadShip, type SlotType,
} from '@xw/engine';

import { onModelsReady, shipPreview } from './preview';
import { badge } from './upgradeIcons';

/** Who flies the second squad: the AI, or a second person on the same device (pass and play). */
/** Against the AI, two people on one device, or two people online (one hosts, the other joins with a code). */
export type Versus = 'ai' | 'human' | 'online';
/**
 * `hints`: whether each human player sees the AI's suggested maneuver while planning (a learning aid). `you`
 * is player 1; `them` is player 2 in a two-player game (ignored against the AI).
 */
export interface BattleSetup {
  budget: number; versus: Versus; player: Squad; opponent: Squad; hints: Record<Side, boolean>;
  /** Against the AI: place the ships yourself before the battle (otherwise they deploy automatically). */
  place?: boolean;
}

const BUDGETS = [50, 75, 100, 150];
const SLOT_LABEL: Record<SlotType, string> = {
  talent: 'Talent', modification: 'Modification', missile: 'Missile', torpedo: 'Torpedo', turret: 'Turret', device: 'Bomb',
  cannon: 'Cannon', crew: 'Crew', gunner: 'Gunner', droid: 'Droid', sensor: 'Sensor',
};
const CLASS_LABEL: Record<ShipClass, string> = { fighter: 'Fighter', bomber: 'Bomber', freighter: 'Freighter' };
const CLASSES: ShipClass[] = ['fighter', 'bomber', 'freighter'];
/** Slot kinds with power-ups available today; the others are shown as coming soon. */
const OPEN_SLOTS = new Set(Object.values(UPGRADES).map((u) => u.slot));

interface Saved { name: string; budget: number; squad: Squad }
const LAST_KEY = 'xw-squad-last', LAST2_KEY = 'xw-squad-last-2', SAVED_KEY = 'xw-squads', VERSUS_KEY = 'xw-versus', HINTS_KEY = 'xw-hints';
const load = <T>(key: string, fallback: T): T => {
  try { const v = localStorage.getItem(key); return v ? (JSON.parse(v) as T) : fallback; } catch { return fallback; }
};
const store = (key: string, v: unknown) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* storage unavailable */ } };

/**
 * Drop anything a saved squad refers to that no longer exists (pilots, hulls or upgrades renamed/removed),
 * and upgrades that no longer fit (e.g. a talent that is now the pilot's signature). Old saves have no hull:
 * the pilot's usual one is used.
 */
const clean = (q: Squad): Squad => ({
  ships: (q?.ships ?? []).filter((s) => PILOTS[s.pilotId]).map((s) => {
    const ship: SquadShip = { pilotId: s.pilotId, shipType: SHIP_TYPES[s.shipType ?? ''] ? s.shipType : PILOTS[s.pilotId].ship, upgrades: [] };
    return { ...ship, upgrades: keepFitting(ship, (s.upgrades ?? []).filter((u) => UPGRADES[u])) };
  }),
});

/** The upgrades from `wanted` that still fit, in order (talents after a hull change, or anything from an old save). */
function keepFitting(s: SquadShip, wanted: string[]): string[] {
  const kept: string[] = [];
  for (const u of wanted) if (fitsSlots({ ...s, upgrades: [...kept, u] })) kept.push(u);
  return kept;
}

/** Initiative badge: the pilot's own, or struck through and lowered when flying outside their class. */
const initBadge = (s: SquadShip) => {
  const p = PILOTS[s.pilotId], eff = effectiveInitiative(s);
  return eff === p.initiative ? `<span class="init">${eff}</span>`
    : `<span class="init off" title="Flying outside their specialty: -1 initiative"><s>${p.initiative}</s> ${eff}</span>`;
};
const talentSummary = (p: PilotDef) => {
  const n = talentSlotCount(p.initiative);
  const sig = (p.talents ?? []).map((t) => UPGRADES[t].name).join(', ');
  return [sig, n ? `${n} talent slot${n > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ');
};

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const uniquesIn = (q: Squad) => new Set(q.ships.map((s) => s.pilotId).filter((p) => PILOTS[p].unique));

/** Hull/shields after stat upgrades, for the ship cards. */
function statLine(s: SquadShip) {
  const t = SHIP_TYPES[hullOf(s)];
  const plus = (k: 'hull' | 'shields') => s.upgrades.reduce((a, u) => a + (UPGRADES[u].stats?.[k] ?? 0), 0);
  const atk = t.primaries.map((w) => `${w.attack}${w.arc === 'rear' ? ' rear' : ''}`).join(' + ');
  return `atk ${atk} · agi ${t.agility} · hull ${t.hull + plus('hull')} · shields ${t.shields + plus('shields')}`;
}

export const ACTION_NAMES: Record<ActionType, string> = {
  focus: 'Focus', evade: 'Evade', lock: 'Lock', barrelRoll: 'Barrel Roll', boost: 'Boost', repair: 'Repair',
  rotateArc: 'Rotate', jam: 'Jam', calculate: 'Calculate', reinforce: 'Reinforce', reload: 'Reload', coordinate: 'Coordinate', recover: 'Recover',
};
/** The hull's action bar: red actions in red, linked actions as "Focus → Rotate". */
function actionLine(s: SquadShip) {
  const name = (a: { type: ActionType; red?: boolean }) => (a.red ? `<span class="red-act">${ACTION_NAMES[a.type]}</span>` : ACTION_NAMES[a.type]);
  return SHIP_TYPES[hullOf(s)].actions.map((a) => (a.linked ? `${name(a)} → ${name(a.linked)}` : name(a))).join(' · ');
}

type Side = 'you' | 'them';

/** A battle with no setup screens: the squad last flown (or a random one) against a fresh AI squad. */
export function quickSetup(): BattleSetup {
  const last = load<{ budget?: number; squad?: Squad }>(LAST_KEY, {});
  const budget = BUDGETS.includes(last.budget ?? 0) ? last.budget! : DEFAULT_BUDGET;
  const seed = () => (Math.random() * 1e9) | 0;
  const mine = clean(last.squad ?? { ships: [] });
  const player = mine.ships.length && !validateSquad(mine, budget).length ? mine : buildAiSquad(seed(), budget);
  const hints = { you: false, them: false, ...load<Partial<Record<Side, boolean>>>(HINTS_KEY, {}) };
  return { budget, versus: 'ai', player, opponent: buildAiSquad(seed(), budget, uniquesIn(player)), hints: { you: hints.you, them: false } };
}

/** `keep`: reopen with this setup (e.g. back from deployment) instead of the last saved squad and a new opponent. */
/** `onMenu`: back to the start menu (shown as a Menu button when given). */
export function openSetup(onDeploy: (s: BattleSetup) => void, keep?: BattleSetup, onMenu?: () => void) {
  const last = load<{ budget?: number; squad?: Squad }>(LAST_KEY, {});
  let budget = keep?.budget ?? (BUDGETS.includes(last.budget ?? 0) ? last.budget! : DEFAULT_BUDGET);
  const lastVersus = load<string>(VERSUS_KEY, 'ai');
  let versus: Versus = keep?.versus ?? (lastVersus === 'human' || lastVersus === 'online' ? lastVersus : 'ai');
  const hints: Record<Side, boolean> = keep?.hints ? { ...keep.hints } : { you: false, them: false, ...load<Partial<Record<Side, boolean>>>(HINTS_KEY, {}) };
  let player: Squad = keep ? structuredClone(keep.player) : clean(last.squad ?? { ships: [] });
  let aiSeed = (Math.random() * 1e9) | 0;
  /** Player 2's own squad, kept apart from the AI's so switching modes loses neither. */
  let second: Squad = keep?.versus === 'human' ? structuredClone(keep.opponent) : clean(load<{ squad?: Squad }>(LAST2_KEY, {}).squad ?? { ships: [] });
  let ai = keep?.versus === 'ai' ? structuredClone(keep.opponent) : buildAiSquad(aiSeed, budget, uniquesIn(player));
  const two = () => versus === 'human';
  const squad = (side: Side) => (side === 'you' ? player : two() ? second : ai);
  const setSquad = (side: Side, q: Squad) => { if (side === 'you') player = q; else second = q; };
  let picking: Side | null = null; // pilot picker open, for this squad
  let upgradePick: string | null = null; // "side:i" of the ship whose upgrade list is open
  const saveName: Record<Side, string> = { you: '', them: '' };
  /** The ship card showing the 3D preview. */
  let selected: { side: Side; i: number } | null = player.ships.length ? { side: 'you', i: 0 } : ai.ships.length ? { side: 'them', i: 0 } : null;
  const isSel = (side: Side, i: number) => selected?.side === side && selected.i === i;

  const root = document.createElement('div');
  root.id = 'setup';
  document.body.appendChild(root);

  /** The AI only rebuilds when it must: new budget, re-roll, or a named pilot the player now flies. */
  const refreshAi = (force = false) => {
    const clash = ai.ships.some((s) => PILOTS[s.pilotId].unique && uniquesIn(player).has(s.pilotId));
    if (force || clash) ai = buildAiSquad(aiSeed, budget, uniquesIn(player));
  };

  /** A squad the players edit: ship cards, pilot picker, random/clear, problems and saved squads. */
  const editableCol = (side: Side, title: string, saved: Saved[]) => {
    const q = squad(side);
    const cost = squadCost(q);
    const problems = validateSquad(q, budget);
    const room = budget - cost;
    const k = side;
    return `<section class="setup-col ${side} edit">
        <div class="col-head"><h2>${title}</h2>
          <label class="hint-toggle" title="While planning, highlight the maneuver the AI would fly for each of your ships, and say why"><input type="checkbox" data-hints="${side}" ${hints[side] ? 'checked' : ''}> 💡 Suggest moves</label>
          <div class="points ${cost > budget ? 'over' : ''}"><b>${cost}</b> / ${budget}<span class="meter"><i style="width:${Math.min(100, (cost / budget) * 100)}%"></i></span></div>
        </div>
        <div class="ships">${q.ships.map((s, i) => shipCard(side, s, i, room)).join('') || '<p class="hint">No ships yet. Add one below, or let the game pick a random squad.</p>'}</div>
        ${picking === side ? pilotPicker(side, room) : ''}
        <div class="row">
          <button class="opt mini" data-add-toggle="${k}">${picking === side ? 'Close' : '+ Add ship'}</button>
          <button class="opt mini" data-random="${k}">Random squad</button>
          ${q.ships.length ? `<button class="opt mini" data-clear="${k}">Clear</button>` : ''}
        </div>
        ${problems.length && q.ships.length ? `<ul class="problems">${problems.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}
        <details class="saved" data-saved="${k}"><summary class="hint">Saved squads (${saved.length})</summary>
          <div class="row"><input data-name="${k}" placeholder="Name this squad" value="${esc(saveName[side])}" maxlength="40"><button class="opt mini" data-save="${k}" ${q.ships.length ? '' : 'disabled'}>Save</button></div>
          ${saved.map((sv, i) => `<div class="saved-row"><span>${esc(sv.name)} <span class="hint">· ${squadCost(clean(sv.squad))} pts · ${clean(sv.squad).ships.length} ships</span></span>
            <button class="opt mini" data-load="${k}:${i}">Load</button><button class="opt mini" data-del="${k}:${i}" aria-label="Delete ${esc(sv.name)}">✕</button></div>`).join('')}
        </details>
      </section>`;
  };

  let render = () => {
    store(LAST_KEY, { budget, squad: player });
    store(LAST2_KEY, { squad: second });
    store(VERSUS_KEY, versus);
    store(HINTS_KEY, hints);
    const problems = [
      ...validateSquad(player, budget).map((p) => (two() ? `Player 1: ${p}` : p)),
      ...(two() ? validateSquad(second, budget).map((p) => `Player 2: ${p}`) : []),
    ];
    const saved = load<Saved[]>(SAVED_KEY, []);
    root.innerHTML = `
      <div class="setup-inner">
        <header class="setup-head">
          <h1>${onMenu ? '<button class="opt mini" id="su-menu" aria-label="Main menu">☰</button> ' : ''}New battle</h1>
          <div class="head-opts">
            <div class="seg" role="radiogroup" aria-label="Opponent">
              ${(['ai', 'human', 'online'] as const).map((v) => `<button role="radio" aria-checked="${versus === v}" class="${versus === v ? 'on' : ''}" data-versus="${v}">${{ ai: 'vs AI', human: '2 players', online: 'Online' }[v]}</button>`).join('')}
            </div>
            <label>Points <select id="su-budget">${BUDGETS.map((b) => `<option ${b === budget ? 'selected' : ''}>${b}</option>`).join('')}</select></label>
          </div>
        </header>
        ${two() ? '<p class="hint versus-note">Two players, one device: take turns at the controls. Before each player plans their moves, a screen asks the other to look away.</p>' : ''}
        <div class="setup-cols ${two() ? 'two' : ''}">
          ${editableCol('you', two() ? '<span class="p1c">Player 1</span> · Coalition' : 'Your squad', saved)}
          ${two() ? editableCol('them', '<span class="p2c">Player 2</span> · Syndicate', saved) : versus === 'online' ? `
          <section class="setup-col them online-note">
            <div class="col-head"><h2>Online opponent</h2></div>
            <p>Play a friend on another device. On the next screen, <b>host</b> a game and send them its code, or <b>join</b> theirs.</p>
            <p class="hint">The host's points limit applies to both squads. The two browsers connect directly: no account needed, but the host's
              tab must stay open for the whole game (a reload resumes it). The host's browser runs the game, so this is for friends.</p>
          </section>` : `
          <section class="setup-col them">
            <div class="col-head"><h2>Opponent (AI)</h2><div class="points"><b>${squadCost(ai)}</b> / ${budget}</div></div>
            <div class="ships">${ai.ships.map((s, i) => aiCard(s, i)).join('')}</div>
            <div class="row"><button class="opt mini" id="su-reroll">Re-roll opponent</button></div>
          </section>`}
        </div>
        <footer class="setup-foot">
          <span class="hint">${problems.length ? esc(problems[0]) : two() ? 'Next: each player places their ships.' : versus === 'online' ? 'Next: host a game or join one.' : 'Your ships deploy along your edge.'}</span>
          ${versus === 'ai' ? `<button class="opt mini" id="su-place" ${problems.length ? 'disabled' : ''}>Place ships</button>` : ''}
          <button class="go" id="su-deploy" ${problems.length ? 'disabled' : ''}>${versus === 'online' ? 'Continue online →' : versus === 'ai' ? 'Start battle →' : 'Deploy →'}</button>
        </footer>
      </div>`;
    wire();
    attachPreview();
  };

  /** Move the live preview canvas into the selected card and show that ship. */
  const attachPreview = () => {
    const ship = selected ? squad(selected.side).ships[selected.i] : undefined;
    const slot = root.querySelector('.preview-slot');
    if (!ship || !slot) return;
    const pv = shipPreview();
    slot.appendChild(pv.canvas);
    pv.show(hullOf(ship), selected!.side === 'them' ? 'red' : 'blue');
    pv.start();
  };

  /** Hull choice: the pilot's specialty first, then other classes (flown at -1 initiative). */
  const hullPicker = (side: Side, s: SquadShip, i: number) => {
    const p = PILOTS[s.pilotId];
    const opt = (id: string) => `<option value="${id}" ${id === hullOf(s) ? 'selected' : ''}>${esc(SHIP_TYPES[id].name)} (${SHIP_TYPES[id].cost})</option>`;
    const hulls = Object.values(SHIP_TYPES).filter((t) => !t.campaignOnly);
    const own = hulls.filter((t) => t.class === p.specialty).map((t) => opt(t.id)).join('');
    const other = hulls.filter((t) => t.class !== p.specialty).map((t) => opt(t.id)).join('');
    return `<select class="hull-pick" data-hull="${side}:${i}" aria-label="Ship for ${esc(p.name)}">
      <optgroup label="${CLASS_LABEL[p.specialty]} (specialty)">${own}</optgroup>
      <optgroup label="Other classes: -1 initiative">${other}</optgroup></select>`;
  };

  const shipCard = (side: Side, s: SquadShip, i: number, room: number) => {
    const p = PILOTS[s.pilotId];
    const sig = signatureTalents(s).map((u) => `<span class="slot full sig" title="Signature talent: comes with ${esc(p.name)}. ${esc(UPGRADES[u].text)}">
        <i>Talent</i> ${esc(UPGRADES[u].name)} <em>★</em></span>`);
    const lost = (p.talents ?? []).filter((u) => !signatureTalents(s).includes(u))
      .map((u) => `<span class="slot soon" title="No talent slot for it at this initiative"><i>Talent</i> <s>${esc(UPGRADES[u].name)}</s></span>`);
    const filled = s.upgrades.map((u, ui) => [UPGRADES[u].slot, `<span class="slot full" title="${esc(UPGRADES[u].text)}">
        ${badge(u, { size: 'sm', earned: true, title: UPGRADES[u].text, decorative: true })}<i>${SLOT_LABEL[UPGRADES[u].slot]}</i> ${esc(UPGRADES[u].name)} <em>${upgradeCost(u, s)}</em>
        <button data-unfit="${side}:${i}:${ui}" aria-label="Remove ${esc(UPGRADES[u].name)}">✕</button></span>`] as const);
    const opts = upgradeOptions(s);
    const of = (xs: readonly (readonly [SlotType, string])[], talent: boolean) => xs.filter(([k]) => (k === 'talent') === talent).map(([, h]) => h);
    // Every free slot is offered from one menu, grouped by slot, instead of a row per slot.
    const free = freeSlots(s);
    const kinds = [...new Set(free)].filter((slot) => OPEN_SLOTS.has(slot));
    const slotName = (slot: SlotType) => (slot === 'talent' ? `${CLASS_LABEL[p.specialty]} talent` : SLOT_LABEL[slot]);
    const groups = kinds.map((slot) => {
      const n = free.filter((x) => x === slot).length;
      const fit = opts.filter((u) => UPGRADES[u].slot === slot);
      return fit.length ? `<li class="upick-group"><h4>${slotName(slot)}${n > 1 ? ` (${n} slots)` : ''}</h4>
        ${fit.map((u) => `<button class="upick-opt${upgradeCost(u, s) > room ? ' dear' : ''}" data-fit-u="${side}:${i}:${u}">
          ${badge(u, { size: 'sm', decorative: true })}<span><b>${esc(UPGRADES[u].name)}</b> <em>${upgradeCost(u, s)}</em><small>${esc(UPGRADES[u].text)}</small></span></button>`).join('')}</li>` : '';
    }).join('');
    // A disclosure list instead of a <select>, so each option can show its slot icon.
    const key = `${side}:${i}`;
    const addUpgrade = groups ? `<details class="upick" data-upick="${key}" ${upgradePick === key ? 'open' : ''}>
        <summary class="slot pick" aria-label="Add an upgrade to ${esc(p.name)}">+ Add upgrade (${kinds.map((k) => SLOT_LABEL[k].toLowerCase()).join(', ')})</summary>
        <ul>${groups}</ul></details>` : '';
    const freeTalent = free.includes('talent') ? ['<span class="hint">talent slot free</span>'] : [];
    const pilotRow = [...sig, ...lost, ...of(filled, true), ...freeTalent];
    const shipRow = [...of(filled, false), addUpgrade];
    return `<div class="sq-ship ${isSel(side, i) ? 'selected' : ''}" data-sel="${side}:${i}">
        ${isSel(side, i) ? '<div class="preview-slot" aria-hidden="true"></div>' : ''}
        <div class="sq-top"><span class="who"><b>${esc(p.name)}</b> ${initBadge(s)}
          <span class="hint">${CLASS_LABEL[p.specialty]} pilot${p.unique ? '' : ' · generic'}</span></span>
          <span class="cost">${shipCost(s)}</span><button class="rm" data-rm="${side}:${i}" aria-label="Remove ${esc(p.name)}">✕</button></div>
        <div class="hull-row">${hullPicker(side, s, i)}${isOffClass(s) ? '<span class="hint off-class">outside specialty: -1 initiative</span>' : ''}</div>
        <div class="stats">${statLine(s)}</div>
        <div class="stats acts">${actionLine(s)}</div>
        ${p.ability ? `<div class="ability"><b>${esc(p.ability.name)}</b> ${esc(p.ability.text)}</div>` : ''}
        <div class="slots"><span class="slot-group">Pilot</span>${pilotRow.join('') || '<span class="hint">no talent slots below initiative 3</span>'}</div>
        <div class="slots"><span class="slot-group">Ship</span>${shipRow.join('')}</div>
      </div>`;
  };

  const aiCard = (s: SquadShip, i: number) => {
    const p = PILOTS[s.pilotId];
    const ups = [
      ...(p.ability ? [`<span class="ab" title="${esc(p.ability.text)}">${esc(p.ability.name)}</span>`] : []),
      ...signatureTalents(s).map((u) => `${esc(UPGRADES[u].name)} ★`), ...s.upgrades.map((u) => esc(UPGRADES[u].name)),
    ];
    return `<div class="sq-ship compact ${isSel('them', i) ? 'selected' : ''}" data-sel="them:${i}">
      ${isSel('them', i) ? '<div class="preview-slot" aria-hidden="true"></div>' : ''}<div class="sq-top"><span class="who"><b>${esc(p.name)}</b> ${initBadge(s)}
      <span class="hint">${esc(SHIP_TYPES[hullOf(s)].name)}</span></span><span class="cost">${shipCost(s)}</span></div>
      ${ups.length ? `<div class="hint">${ups.join(' · ')}</div>` : ''}</div>`;
  };

  /** Pilots by specialty. Each joins in their usual hull; the hull can be changed on the ship card. */
  const pilotPicker = (side: Side, room: number) => {
    const taken = uniquesIn(squad(side));
    const groups = CLASSES.map((c) => {
      const hulls = Object.values(SHIP_TYPES).filter((t) => t.class === c && !t.campaignOnly);
      const pilots = Object.values(PILOTS).filter((p) => p.specialty === c && !p.campaignOnly).sort((a, b) => b.initiative - a.initiative || a.name.localeCompare(b.name));
      if (!pilots.length) return '';
      return `<div class="pick-group"><div class="thumbs">${hulls.map((t) => `<img class="thumb" alt="" title="${esc(t.name)}" src="${shipPreview().thumbnail(t.id)}">`).join('')}</div>
        <h3>${CLASS_LABEL[c]} pilots <span class="hint">fly ${hulls.map((t) => `${esc(t.name)} (${t.cost})`).join(', ')}</span></h3>
        ${pilots.map((p) => {
          const off = p.unique && taken.has(p.id);
          const cost = shipCost({ pilotId: p.id, upgrades: [] });
          const extra = [p.ability?.name ?? '', talentSummary(p)].filter(Boolean).join(' · ');
          return `<button class="opt pick-pilot ${cost > room ? 'dear' : ''}" data-add="${side}:${p.id}" ${off ? 'disabled' : ''}${p.ability ? ` title="${esc(p.ability.name)}: ${esc(p.ability.text)}"` : ''}>
            <b>${esc(p.name)}</b> <span class="init">${p.initiative}</span> <span class="hint">${p.unique ? 'named' : 'generic'} · ${esc(SHIP_TYPES[p.ship].name)}${extra ? ` · ${esc(extra)}` : ''}</span>
            <span class="cost">${cost}</span></button>`;
        }).join('')}</div>`;
    });
    return `<div class="picker"><p class="hint">Pilots fly any ship of their class; another class costs them 1 initiative (and maybe a talent slot). Talents belong to the pilot: 1 slot at initiative 3-4, 2 at 5+. ★ marks a signature talent, which comes with the pilot and fills a slot. Named pilots also have an ability of their own (its text is on the ship's card once added).</p>${groups.join('')}</div>`;
  };

  /** Split a `side:rest` data attribute. */
  const sideOf = (v: string): [Side, string] => { const at = v.indexOf(':'); return [v.slice(0, at) as Side, v.slice(at + 1)]; };
  const each = <T extends HTMLElement>(sel: string, f: (el: T) => void) => root.querySelectorAll<T>(sel).forEach(f);

  const wire = () => {
    const $ = <T extends HTMLElement>(id: string) => root.querySelector<T>(`#${id}`);
    const menu = $<HTMLButtonElement>('su-menu');
    if (menu && onMenu) menu.onclick = () => { root.remove(); onMenu(); };
    $<HTMLSelectElement>('su-budget')!.onchange = (e) => { budget = Number((e.target as HTMLSelectElement).value); refreshAi(true); render(); };
    each<HTMLButtonElement>('[data-versus]', (b) => { b.onclick = () => {
      versus = b.dataset.versus as Versus;
      picking = null;
      if (selected?.side === 'them') selected = null;
      render();
    }; });
    each<HTMLButtonElement>('[data-add-toggle]', (b) => { b.onclick = () => {
      const side = b.dataset.addToggle as Side;
      picking = picking === side ? null : side;
      render();
    }; });
    each<HTMLButtonElement>('[data-random]', (b) => { b.onclick = () => {
      const side = b.dataset.random as Side;
      setSquad(side, buildAiSquad((Math.random() * 1e9) | 0, budget));
      picking = null;
      refreshAi();
      render();
    }; });
    each<HTMLInputElement>('[data-hints]', (box) => { box.onchange = () => { hints[box.dataset.hints as Side] = box.checked; render(); }; });
    each<HTMLButtonElement>('[data-clear]', (b) => { b.onclick = () => { setSquad(b.dataset.clear as Side, { ships: [] }); render(); }; });
    const reroll = $('su-reroll');
    if (reroll) reroll.onclick = () => { aiSeed = (Math.random() * 1e9) | 0; refreshAi(true); render(); };
    const go = (place: boolean) => () => {
      root.remove();
      onDeploy({ budget, versus, player: structuredClone(player), opponent: versus === 'online' ? { ships: [] } : structuredClone(two() ? second : ai), hints: { you: hints.you, them: two() && hints.them }, place });
    };
    $('su-deploy')!.onclick = go(false);
    const place = $('su-place');
    if (place) place.onclick = go(true);
    each<HTMLInputElement>('[data-name]', (input) => { input.oninput = () => { saveName[input.dataset.name as Side] = input.value; }; });
    const reopenSaved = (side: Side) => { const d = root.querySelector<HTMLDetailsElement>(`[data-saved="${side}"]`); if (d) d.open = true; };
    each<HTMLButtonElement>('[data-save]', (b) => { b.onclick = () => {
      const side = b.dataset.save as Side;
      const saved = load<Saved[]>(SAVED_KEY, []);
      saved.unshift({ name: saveName[side].trim() || `Squad ${saved.length + 1}`, budget, squad: squad(side) });
      store(SAVED_KEY, saved.slice(0, 20));
      saveName[side] = '';
      render();
      reopenSaved(side);
    }; });
    each<HTMLButtonElement>('[data-load]', (b) => { b.onclick = () => {
      const [side, i] = sideOf(b.dataset.load!);
      const sv = load<Saved[]>(SAVED_KEY, [])[Number(i)];
      if (!sv) return;
      setSquad(side, clean(sv.squad));
      if (BUDGETS.includes(sv.budget)) budget = sv.budget;
      refreshAi(true);
      render();
    }; });
    each<HTMLButtonElement>('[data-del]', (b) => { b.onclick = () => {
      const [side, i] = sideOf(b.dataset.del!);
      const saved = load<Saved[]>(SAVED_KEY, []);
      saved.splice(Number(i), 1);
      store(SAVED_KEY, saved);
      render();
      reopenSaved(side);
    }; });
    each<HTMLElement>('[data-sel]', (card) => { card.onclick = (e) => {
      if ((e.target as HTMLElement).closest('button, select, input, details')) return;
      const [side, i] = sideOf(card.dataset.sel!);
      selected = { side, i: Number(i) };
      render();
    }; });
    each<HTMLButtonElement>('[data-add]', (b) => { b.onclick = () => {
      const [side, id] = sideOf(b.dataset.add!);
      const q = squad(side);
      q.ships.push({ pilotId: id, shipType: PILOTS[id].ship, upgrades: [] });
      selected = { side, i: q.ships.length - 1 };
      picking = null;
      refreshAi();
      render();
    }; });
    each<HTMLButtonElement>('[data-rm]', (b) => { b.onclick = () => {
      const [side, i] = sideOf(b.dataset.rm!);
      const q = squad(side);
      q.ships.splice(Number(i), 1);
      if (selected?.side === side) selected = q.ships.length ? { side, i: Math.min(selected.i, q.ships.length - 1) } : null;
      render();
    }; });
    each<HTMLButtonElement>('[data-unfit]', (b) => { b.onclick = () => {
      const [side, rest] = sideOf(b.dataset.unfit!);
      const [i, ui] = rest.split(':').map(Number);
      squad(side).ships[i].upgrades.splice(ui, 1);
      render();
    }; });
    each<HTMLSelectElement>('[data-hull]', (sel) => { sel.onchange = () => {
      const [side, i] = sideOf(sel.dataset.hull!);
      const s = squad(side).ships[Number(i)];
      s.shipType = sel.value;
      // A new ship starts bare: the pilot keeps their talents (if they still have the slots), ship upgrades are cleared.
      s.upgrades = keepFitting({ ...s, upgrades: [] }, s.upgrades.filter((u) => UPGRADES[u].slot === 'talent'));
      render();
    }; });
    each<HTMLDetailsElement>('[data-upick]', (d) => { d.ontoggle = () => {
      if (d.open) upgradePick = d.dataset.upick!;
      else if (upgradePick === d.dataset.upick) upgradePick = null;
    }; });
    each<HTMLButtonElement>('[data-fit-u]', (b) => { b.onclick = () => {
      const [side, rest] = sideOf(b.dataset.fitU!);
      const [i, u] = [Number(rest.slice(0, rest.indexOf(':'))), rest.slice(rest.indexOf(':') + 1)];
      squad(side).ships[i].upgrades.push(u);
      upgradePick = null;
      render();
    }; });
  };

  // The opponent can change under the selection (re-roll, budget, mode): keep it pointing at a real ship.
  const baseRender = render;
  const guarded = () => {
    if (selected && selected.i >= squad(selected.side).ships.length) selected = null;
    if (!selected && player.ships.length) selected = { side: 'you', i: 0 };
    if (!selected && squad('them').ships.length) selected = { side: 'them', i: 0 };
    baseRender();
  };
  render = guarded;
  // Picker thumbnails and the live view start with stand-in models; redraw once the real ones load.
  onModelsReady(() => { shipPreview().refresh(); if (root.isConnected) render(); });
  render();
}
