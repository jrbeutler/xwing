// The way in: a start menu (Campaign or Skirmish), and the campaign's screens with progress saved in this browser:
// naming the officer, the training track, graduation, the act's mission board and checklist, the end of the campaign,
// and every mission's briefing. Only the screens live here; main.ts plays the missions.
import {
  ACT, FINALE, PILOTS, SHIP_TYPES, TALENT_COST, TRAINING, UPGRADES, campaignOver, canFly, canLearnTalent, canPromote, commandLine, goalProgress,
  lockedMissions, stage,
  findCampaignMission, freeTalentSlots, defaultOfficerPortrait, isPortrait, PORTRAIT_SEEDS, PORTRAITS_BY_SEX, STORY_PORTRAITS, portraitOf, learnTalent, missionAsFlown, missionBoard, newCampaign, prepareCrew, promote, promoteCost,
  recordMission, talentOptions, withRoster, officerLost, MAX_INITIATIVE, POD_LIFE,
  withHangar, gearFor, fitProblem, fitGear, removeGear, renameShip, loadoutCost, requisitionLimit, gearCost, emptySlots, trainedFor,
  type CampaignMission, type CampaignProgress, type Grant, type MissionDef, type PilotReport, type RosterPilot, type HangarShip, type Squadron, type Stock, type ShipType, type Maneuver, type Bearing, type Difficulty,
} from '@xw/engine';
import { CLASSES, MAX_DOWNS, SQUAD_SIZE, WOMEN, type ClassId } from '@xw/ground';
import { atRisk, BEDS, canFight, MAX_SOLDIERS, roleName, type Soldier } from './war/soldiers';
import { soldierFace } from './soldierFaces';
import { ask } from './dialog';
import { hideBar, showBar } from './shell';
import type { DeckPerson, DeckView, Room } from './commandShip';
import { ACTION_NAMES } from './setup';
import { portraitHtml, portraitImg } from './portraits';
// `pips` here is the difficulty pips helper; the upgrade-icon pips (held / needed) are imported as `itemPips`.
import { badge, grantItems, itemInfo, lootGrid, pips as itemPips } from './upgradeIcons';

const PROGRESS_KEY = 'xw-campaign';
/**
 * Training progress, the officer's name and the face the player chose for them (a portrait seed; absent: one
 * from their name), and the campaign after graduation (absent until then).
 */
interface Progress { done: string[]; skipped: boolean; officer: string; officerPortrait?: number; campaign: CampaignProgress | null }

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function loadProgress(): Progress {
  try {
    const p = JSON.parse(localStorage.getItem(PROGRESS_KEY) ?? '{}') as Partial<Progress>;
    const c = p.campaign;
    const done = Array.isArray(p.done) ? p.done : [];
    // Lock used to be taught in Wingmen: a cadet who passed it doesn't need the Lock-on lesson.
    if (done.includes('training-4') && !done.includes('training-lock')) done.push('training-lock');
    return {
      done, skipped: !!p.skipped, officer: typeof p.officer === 'string' ? p.officer : '',
      ...(isPortrait(p.officerPortrait) ? { officerPortrait: p.officerPortrait } : {}),
      campaign: c && Array.isArray(c.flags) && Array.isArray(c.history) ? c : null,
    };
  } catch { return { done: [], skipped: false, officer: '', campaign: null }; }
}
function saveProgress(p: Progress) {
  try { localStorage.setItem(PROGRESS_KEY, JSON.stringify(p)); } catch { /* storage unavailable: progress lasts this visit */ }
}
/** The officer's name, for their ship in every mission. */
export const officerName = () => loadProgress().officer || 'Cadet';
/** `{officer}` in command's lines becomes the officer's name. */
const named = (s: string) => esc(s).replace(/\{officer\}/g, esc(officerName()));

/** Record a won training mission. */
export function markDone(id: string) {
  const p = loadProgress();
  if (!p.done.includes(id)) p.done.push(id);
  saveProgress(p);
}
/** Record a flown campaign mission (once: the board then moves on), and bank the pilots' experience. */
export function recordCampaign(id: string, result: 'win' | 'loss', report: PilotReport[]) {
  const p = loadProgress();
  if (p.campaign) saveProgress({ ...p, campaign: recordMission(p.campaign, id, result, report) });
  chosenCrew = undefined;
  chosenShips = undefined;
}
/** The squadron as it stands (for the debrief). */
export const currentRoster = (): RosterPilot[] => { const c = loadProgress().campaign; return c ? withRoster(c).roster : []; };
/** A training mission can be played once every mission before it is done (or training was skipped). */
export const unlocked = (m: MissionDef, p = loadProgress()) => p.skipped || TRAINING.filter((x) => x.number < m.number).every((x) => p.done.includes(x.id));
/** The training mission after this one, if any. */
export const nextMission = (m: MissionDef) => (TRAINING.includes(m) ? TRAINING.find((x) => x.number === m.number + 1) : undefined);
const trainingDone = (p: Progress) => p.skipped || TRAINING.every((m) => p.done.includes(m.id));

/** A full-screen panel like the squad builder's; returns it and a function that removes it. */
function overlay(id: string, html: string) {
  document.getElementById(id)?.remove();
  const root = document.createElement('div');
  root.id = id;
  root.className = 'menu-screen';
  root.innerHTML = `<div class="menu-inner">${html}</div>`;
  document.body.appendChild(root);
  return { root, close: () => root.remove() };
}

/** The campaign button's second line: where the campaign stands. */
function campaignStatus(p: Progress) {
  if (p.campaign) {
    return campaignOver(p.campaign) ? 'Campaign complete. See how it ended, or start again.' : `Lieutenant ${esc(p.officer)} · ${actLine(p.campaign)}`;
  }
  if (p.officer) return trainingDone(p) ? `Cadet ${esc(p.officer)} · training complete: take command` : `Cadet ${esc(p.officer)} · training: ${TRAINING.filter((m) => p.done.includes(m.id)).length} of ${TRAINING.length} missions done`;
  return 'Train as a new officer in nine short missions, then lead a squadron where every choice counts.';
}

/** The training button: enrol first, then the lessons in order, then any of them again. */
export function openSchool(go: CampaignNav) {
  const p = loadProgress();
  if (!p.officer) return openNaming(go);
  openTraining(go, trainingDone(p));
}

/** The main menu. `war` is where the war in progress stands, if there is one. */
export function openStart(go: { campaign(): void; school(): void; skirmish(): void; quick(): void; fleet(): void; ground(): void; war(): void }, war: string | null) {
  const p = loadProgress(), lessons = TRAINING.filter((m) => p.done.includes(m.id)).length;
  const { root, close } = overlay('start', '');
  const page = (sub: string, choices: [string, string, string, (() => void) | null, boolean?][], back?: () => void) => {
    root.querySelector('.menu-inner')!.innerHTML = `<h1 class="menu-title">Squadron Tactics</h1><p class="hint menu-sub">${sub}</p>
      <div class="menu-choices">${choices.map(([id, name, text, , main]) => `<button class="menu-choice${main ? ' primary' : ''}" id="st-${id}"><b>${name}</b><span>${text}</span></button>`).join('')}</div>
      ${back ? '<button class="opt mini menu-back">Back</button>' : ''}`;
    for (const [id, , , act] of choices) root.querySelector<HTMLButtonElement>(`#st-${id}`)!.onclick = () => { if (act) { close(); act(); } else battles(); };
    if (back) root.querySelector<HTMLButtonElement>('.menu-back')!.onclick = back;
    root.querySelector<HTMLButtonElement>('.menu-choice')!.focus();
  };
  const home = () => page('Fly the fighters. Command the fleet. Win the war.', [
    ['war', war ? 'Continue the war' : 'Start a war', war ?? 'Command a task force: scout, prepare, and fight fleet and squadron battles over five systems.', go.war, true],
    ['campaign', p.campaign ? 'Continue campaign' : 'Campaign', campaignStatus(p), go.campaign],
    ['battles', 'Quick battle', 'One fight: a random squad, one you build, a fleet, or troops on the ground.', null],
    ['school', 'Training', p.officer ? (trainingDone(p) ? 'Fly any of the nine lessons again.' : `Nine short lessons · ${lessons} done`) : 'Learn to fly in nine short lessons.', go.school],
  ]);
  const battles = () => page('Quick battle', [
    ['quick', 'Fly now', 'Straight in against the AI: your last squad, or a random one.', go.quick, true],
    ['skirmish', 'Build a squad', 'Choose ships, pilots and gear. Fight the AI, a friend on this device, or online.', go.skirmish],
    ['fleet', 'Fleet battle', 'Capital ships, against the AI or a friend on this device.', go.fleet],
    ['ground', 'Ground battle', 'First try-out: lead four soldiers in to sabotage a reactor, and get them out.', go.ground],
  ], home);
  home();
}

export interface CampaignNav {
  /** Brief a training mission. */
  train(m: MissionDef): void;
  /** Brief a mission from the board. */
  fly(m: CampaignMission): void;
  back(): void;
  /** The command ship opened (true) or closed: the battle view can stop drawing meanwhile. */
  deck?(open: boolean): void;
}

/** The campaign: whichever screen comes next (name, training, graduation, the board, or the end). */
export function openCampaign(go: CampaignNav) {
  const p = loadProgress();
  if (!p.officer) return openNaming(go);
  if (p.campaign) return campaignOver(p.campaign) ? openEnding(p, go) : openDeck(go);
  if (trainingDone(p)) return openGraduation(p, go);
  openTraining(go);
}

/** A new campaign starts by naming the officer. */
function openNaming(go: CampaignNav) {
  const { root, close } = overlay('campaign', `
    <div class="briefing-card">
      <div class="finale-kicker">Flight school · Enrolment</div>
      <h1>Name your officer</h1>
      <p class="quote">"Another cadet. Name, for the roster?"<span class="hint"> Commander Ress</span></p>
      <p>You fly as this officer in every mission: their ship carries the name.</p>
      <div class="name-row"><span id="cp-face-now"></span><input id="cp-name" class="name-input" maxlength="24" placeholder="e.g. Rhea Sol" autocomplete="off" aria-label="Officer's name"></div>
      <div class="face-pick" role="group" aria-labelledby="cp-face-label">
        <div class="face-head"><span id="cp-face-label">Choose a face</span><span class="hint" id="cp-face-page"></span></div>
        <div class="face-row">
          <button type="button" class="opt mini face-nav" id="cp-face-prev" aria-label="Previous faces">‹</button>
          <div class="face-grid" id="cp-faces"></div>
          <button type="button" class="opt mini face-nav" id="cp-face-next" aria-label="More faces">›</button>
        </div>
      </div>
      <div class="finale-buttons"><button class="opt" id="cp-back">Back</button><button class="go" id="cp-go" disabled>Enrol</button></div>
    </div>`);
  const input = root.querySelector<HTMLInputElement>('#cp-name')!, ok = root.querySelector<HTMLButtonElement>('#cp-go')!;
  // The face: one from the name until the player picks one. The story pilots' faces are theirs alone.
  const faces = PORTRAIT_SEEDS.filter((s) => !Object.values(STORY_PORTRAITS).includes(s));
  const PAGE = 12, pages = Math.ceil(faces.length / PAGE);
  let face: number | undefined, page = 0;
  const shown = () => face ?? defaultOfficerPortrait(input.value.trim() || 'Cadet');
  const grid = root.querySelector<HTMLElement>('#cp-faces')!, now = root.querySelector<HTMLElement>('#cp-face-now')!;
  const label = root.querySelector<HTMLElement>('#cp-face-page')!;
  const drawFaces = () => {
    const sel = shown();
    now.innerHTML = portraitHtml(sel, input.value.trim() || 'Your officer', 64, undefined, 'officer-face');
    grid.innerHTML = faces.slice(page * PAGE, page * PAGE + PAGE).map((s) =>
      `<button type="button" class="face${s === sel ? ' on' : ''}" data-face="${s}" aria-pressed="${s === sel}" aria-label="Face ${faces.indexOf(s) + 1} of ${faces.length}">${portraitHtml(s, '', 52)}</button>`).join('');
    label.textContent = `${page + 1} / ${pages}`;
    grid.querySelectorAll<HTMLButtonElement>('[data-face]').forEach((b) => {
      b.onclick = () => { face = Number(b.dataset.face); drawFaces(); grid.querySelector<HTMLButtonElement>(`[data-face="${face}"]`)?.focus(); };
    });
  };
  /** Show the page with the chosen face on it. */
  const toChosen = () => { page = Math.max(0, Math.floor(faces.indexOf(shown()) / PAGE)); drawFaces(); };
  root.querySelector<HTMLButtonElement>('#cp-face-prev')!.onclick = () => { page = (page + pages - 1) % pages; drawFaces(); };
  root.querySelector<HTMLButtonElement>('#cp-face-next')!.onclick = () => { page = (page + 1) % pages; drawFaces(); };
  toChosen();
  input.oninput = () => { ok.disabled = !input.value.trim(); if (face === undefined) toChosen(); else drawFaces(); };
  const enrol = () => {
    const officer = input.value.trim().slice(0, 24);
    if (!officer) return;
    saveProgress({ ...loadProgress(), officer, officerPortrait: shown() });
    close();
    openCampaign(go);
  };
  ok.onclick = enrol;
  input.onkeydown = (e) => { if (e.key === 'Enter') enrol(); };
  root.querySelector<HTMLButtonElement>('#cp-back')!.onclick = () => { close(); go.back(); };
  input.focus();
}

/** The training track: done, next up, or locked. `replay`: opened from the board, to fly a lesson again. */
export function openTraining(go: CampaignNav, replay = false) {
  const p = loadProgress();
  const next = replay ? undefined : TRAINING.find((m) => !p.done.includes(m.id) && unlocked(m, p));
  const row = (m: MissionDef) => {
    const done = p.done.includes(m.id), open = replay || unlocked(m, p);
    const state = done ? 'done' : open ? 'open' : 'locked';
    return `<li><button class="choice mission ${state}${m === next ? ' next rec' : ''}" data-play="${m.id}" ${open ? '' : 'disabled'}>
      <span class="mission-no">${done ? '✓' : m.number}</span>
      <span class="mission-text"><b>${esc(m.title)}</b><span>${esc(m.teaches)}</span></span>
      <span class="choice-tag">${open ? (done ? 'Replay' : 'Play') : 'Locked'}</span>
    </button></li>`;
  };
  const { root, close } = overlay('campaign', `
    <div class="setup-head"><h1>Flight School</h1><button class="opt mini" id="cp-back">Back</button></div>
    <p class="hint">${replay ? 'Fly any lesson again. Replays don\'t change the campaign.'
      : `Cadet ${esc(p.officer)}: each mission teaches one new rule. Win it to unlock the next, and graduate after the last. Already know how to play? Skip ahead.`}</p>
    <ol class="mission-list">${TRAINING.map(row).join('')}</ol>
    ${replay ? '' : '<div class="row"><button class="opt mini" id="cp-skip">Skip training and graduate</button></div>'}`);
  root.querySelector<HTMLButtonElement>('#cp-back')!.onclick = () => { close(); replay && p.campaign ? openDeck(go, 'cmd') : go.back(); };
  root.querySelector<HTMLButtonElement>('#cp-skip')?.addEventListener('click', async () => {
    if (!await ask('Skip the training missions and graduate now?', 'Skip training', 'You can still replay any lesson later from the mission board.')) return;
    saveProgress({ ...loadProgress(), skipped: true });
    close();
    openCampaign(go);
  });
  root.querySelectorAll<HTMLButtonElement>('[data-play]').forEach((b) => {
    b.onclick = () => { close(); go.train(TRAINING.find((m) => m.id === b.dataset.play)!); };
  });
  (root.querySelector<HTMLButtonElement>('.mission.next[data-play]') ?? root.querySelector<HTMLButtonElement>('#cp-back'))!.focus();
}

/** Training is over: the cadet is commissioned and takes command. */
function openGraduation(p: Progress, go: CampaignNav) {
  const { root, close } = overlay('campaign', `
    <div class="briefing-card graduation">
      <div class="finale-kicker">Flight school · Graduation</div>
      <div class="officer-title">${portraitHtml(p.officerPortrait ?? defaultOfficerPortrait(p.officer), p.officer, 72, undefined, 'officer-face')}<h1>Lieutenant ${esc(p.officer)}</h1></div>
      <p class="quote">"You came in a cadet and you leave an officer. The Outer Reach needs pilots who think. Go and lead some."<span class="hint"> Commander Ress</span></p>
      <p>From here on you command a squadron of four bare Kestrels. Nothing is handed out: every ship and every piece of gear is
        <b>earned</b> by winning missions. Get the squadron ready, and the Showdown with the Syndicate opens. Each board offers a few
        missions and you fly <b>one</b>. What happens shapes the missions that come next and who flies them.</p>
      <div class="finale-buttons"><button class="opt" id="cp-back">Back</button><button class="go" id="cp-go">Take command</button></div>
    </div>`);
  root.querySelector<HTMLButtonElement>('#cp-back')!.onclick = () => { close(); go.back(); };
  root.querySelector<HTMLButtonElement>('#cp-go')!.onclick = () => {
    saveProgress({ ...loadProgress(), campaign: newCampaign(p.officer, p.officerPortrait) });
    close();
    openCampaign(go);
  };
  root.querySelector<HTMLButtonElement>('#cp-go')!.focus();
}

const pips = (n: number) => `<span class="pips" title="Difficulty ${n} of 3" aria-label="Difficulty ${n} of 3">${'●'.repeat(n)}${'○'.repeat(3 - n)}</span>`;
const resultMark = (r: 'win' | 'loss') => (r === 'win' ? '<span class="won">✓ won</span>' : '<span class="lost">✗ lost</span>');

/** Where the act stands, in a line: "Act I: The Outer Reach · mission 4 · 3 of 7 ready". */
function actLine(c: CampaignProgress) {
  const goal = goalProgress(c);
  return `Act I: ${ACT.title} · mission ${stage(c) + 1} · ${goal.filter((g) => g.done).length} of ${goal.length} ready`;
}

/** What the campaign has flown so far: one line per mission. */
function historyHtml(c: CampaignProgress) {
  if (!c.history.length) return '';
  return `<details class="legend"><summary>Campaign so far</summary><ol class="history">${c.history.map((h) => {
    const m = findCampaignMission(h.mission)!;
    return `<li><b>${esc(m.title)}</b> ${resultMark(h.result)}<br><span class="hint">${esc(m.outcome[h.result].text)}</span></li>`;
  }).join('')}</ol></details>`;
}

// ---------------------------------------------------------------------------
// The command ship: the campaign's home. Its hangar shows the squadron's ships; its rooms hold the menus:
// command (the act's missions and checklist), crew quarters (spending experience), the med bay, and each ship's pad.
// ---------------------------------------------------------------------------

/** Pilots with experience they could spend right now. */
const canSpend = (p: RosterPilot) => canPromote(p) || canLearnTalent(p);
const talentName = (id: string) => UPGRADES[id]?.name ?? id;

/** Why a pilot can't fly the mission at `at` (or ''). */
function unfitReason(p: RosterPilot, at: number) {
  if (p.status === 'lost') return 'Lost';
  if (p.status === 'captured') return 'Captured';
  if (!canFly(p, at)) return 'Injured: sits out this mission';
  return '';
}

/** One pilot's numbers: initiative, talents, experience. */
function pilotStats(p: RosterPilot) {
  const talents = p.talents.length ? p.talents.map(talentName).join(', ') : 'no talents';
  const ability = p.card ? PILOTS[p.card]?.ability : undefined;
  const signature = ability ? ` · <span title="${esc(ability.text)}">${esc(ability.name)}: ${esc(ability.text)}</span>` : '';
  return `<span class="hint">Initiative ${p.initiative} · ${esc(talents)}${signature} · ${p.xp} XP · ${p.kills} kill${p.kills === 1 ? '' : 's'} · ${p.missions} mission${p.missions === 1 ? '' : 's'}</span>`;
}

const gearName = (id: string) => UPGRADES[id]?.name ?? id;
const hullName = (hull: string) => SHIP_TYPES[hull]?.name ?? hull;
/** A ship's line: its hull and loadout. */
const shipSummary = (h: HangarShip) => `${hullName(h.hull)}${h.upgrades.length ? ` · ${h.upgrades.map(gearName).join(', ')}` : ' · no gear'}`;

/** The hangar ship whose fitting list is open (kept open across refits). */
let openShip: string | undefined;

/** One ship on its pad: its name (editable), a gear-points meter, its loadout (each item can come off) and the armory's gear that fits it. */
function shipRow(h: HangarShip, armory: string[], stock: Stock, at: number) {
  const limit = requisitionLimit(h, at), used = loadoutCost(h);
  const chips = h.upgrades.map((u) => `<span class="gear-chip">${badge(u, { size: 'sm', earned: true, decorative: true })}${esc(gearName(u))} <small>${gearCost(u, h.hull)} pts</small><button class="chip-x" data-unfit="${h.id}" data-gear="${u}" aria-label="Take ${esc(gearName(u))} off">✕</button></span>`).join('');
  const options = gearFor(h, armory).filter((u) => !h.upgrades.includes(u));
  const free = emptySlots(h);
  const list = options.length
    ? `<details class="talents fit" data-ship="${h.id}" ${openShip === h.id ? 'open' : ''}><summary>Fit gear · ${options.length} in the armory</summary><ul>${options.map((u) => {
      const why = fitProblem(h, u, stock, at), spare = stock[u] ?? 0;
      return `<li><button class="choice gear-choice" data-fit="${h.id}" data-gear="${u}" ${why ? 'disabled' : ''}>${badge(u, { decorative: true })}<span class="gear-choice-text"><b>${esc(gearName(u))} · ${gearCost(u, h.hull)} pts <small class="hint">${esc(UPGRADES[u].slot)} · ${spare} spare</small></b><span>${esc(UPGRADES[u].text ?? '')}${why ? ` <i>${esc(why)}</i>` : ''}</span></span></button></li>`;
    }).join('')}</ul></details>`
    : '';
  const pct = (n: number) => `${Math.min(100, (n / Math.max(1, limit)) * 100)}%`;
  return `<li class="pilot-row ship-row">
    <label class="ship-name"><span class="sr-only">Name</span><input data-rename="${h.id}" value="${esc(h.name)}" maxlength="24" autocomplete="off" spellcheck="false" aria-label="Ship name"></label>
    <div class="gear-meter" title="Gear: ${used} of ${limit} points used">
      <span class="gm-label">Gear</span><span class="gm-track"><i style="width:${pct(used)}"></i></span><span class="gm-val"><b>${used}</b> / ${limit} pts</span>
    </div>
    ${statLine(h)}
    ${chips ? `<div class="gear-chips">${chips}</div>` : ''}
    <span class="hint">${chips ? '' : 'No gear fitted · '}${free.length ? `Free slots: ${esc(free.join(', '))}` : 'Every slot is full'}</span>
    ${list}
  </li>`;
}

// ---------------------------------------------------------------------------
// Ship stat graphs: the hull's numbers as bars against the best of any hull a squadron can fly,
// and its maneuver dial as a grid of speeds by bearings.
// ---------------------------------------------------------------------------

const FLYABLE = Object.values(SHIP_TYPES).filter((t) => !t.campaignOnly);
const topSpeed = (t: ShipType) => Math.max(0, ...t.dial.filter((m) => m.bearing === 'straight').map((m) => m.speed));
const attackOf = (t: ShipType) => Math.max(0, ...t.primaries.map((p) => p.attack));
const STATS: { name: string; short: string; of: (t: ShipType) => number; help: string }[] = [
  { name: 'Attack', short: 'ATK', of: attackOf, help: 'Dice rolled by its primary weapon' },
  { name: 'Agility', short: 'AGI', of: (t) => t.agility, help: 'Dice rolled to dodge an attack' },
  { name: 'Hull', short: 'HULL', of: (t) => t.hull, help: 'Damage it takes before it is destroyed' },
  { name: 'Shields', short: 'SHD', of: (t) => t.shields, help: 'Damage soaked up before the hull' },
  { name: 'Top speed', short: 'SPD', of: topSpeed, help: 'Fastest straight on its dial' },
];
const statMax = (of: (t: ShipType) => number) => Math.max(1, ...FLYABLE.map(of));

/** The hull's stats as bars of pips, one per point: each track runs to the best of any flyable hull, on one shared scale. */
function statGraph(t: ShipType) {
  const scale = Math.max(...STATS.map((s) => statMax(s.of)));
  const rows = STATS.map((s) => {
    const v = s.of(t), max = statMax(s.of), best = FLYABLE.filter((x) => s.of(x) === max).map((x) => x.name).join(', ');
    return `<li title="${esc(`${s.name} ${v}: ${s.help}. Highest: ${max} (${best})`)}">
      <span class="sg-name">${s.name}</span>
      <span class="sg-wrap"><span class="sg-track" style="width:${(max / scale) * 100}%">${Array.from({ length: max }, (_, i) => `<i class="${i < v ? 'on' : ''}"></i>`).join('')}</span></span>
      <b class="sg-val">${v}</b></li>`;
  }).join('');
  return `<ul class="stat-graph" aria-label="Ship stats">${rows}</ul>`;
}

/** A ship's stats where its gear changes them (Hull Plating, Shield Booster): only shown when something changed. */
function statLine(h: HangarShip) {
  const t = SHIP_TYPES[h.hull];
  const plus = (k: 'hull' | 'shields') => h.upgrades.reduce((n, u) => n + (UPGRADES[u]?.stats?.[k] ?? 0), 0);
  const parts = (['hull', 'shields'] as const).filter((k) => plus(k)).map((k) => `${k === 'hull' ? 'Hull' : 'Shields'} <b>${t[k] + plus(k)}</b> <small>(+${plus(k)})</small>`);
  return parts.length ? `<span class="ship-stats">${parts.join(' · ')}</span>` : '';
}

const DIAL_COLS: { bearings: Bearing[]; glyph: string; name: string }[] = [
  { bearings: ['turnLeft'], glyph: '↰', name: 'Turn left' },
  { bearings: ['bankLeft'], glyph: '↖', name: 'Bank left' },
  { bearings: ['straight', 'stop'], glyph: '↑', name: 'Straight' },
  { bearings: ['bankRight'], glyph: '↗', name: 'Bank right' },
  { bearings: ['turnRight'], glyph: '↱', name: 'Turn right' },
];
const SPECIAL: Partial<Record<Bearing, string>> = {
  kturn: 'K-turn', sloopLeft: 'Loop left', sloopRight: 'Loop right', trollLeft: 'Roll left', trollRight: 'Roll right',
  reverseStraight: 'Reverse', reverseBankLeft: 'Reverse left', reverseBankRight: 'Reverse right',
};
const DIFF_NAME: Record<Difficulty, string> = { blue: 'easy (clears stress)', white: 'normal', red: 'hard (gives stress)' };

/** The maneuver dial as a grid: speeds down the side, bearings across, each cell coloured by difficulty. */
function dialGraph(t: ShipType) {
  const speeds = [...new Set(t.dial.map((m) => m.speed))].sort((a, b) => b - a);
  const cell = (m: Maneuver | undefined, label: string) => m
    ? `<td class="d-${m.difficulty}" title="${esc(`${label} ${m.speed}: ${DIFF_NAME[m.difficulty]}`)}">${m.bearing === 'stop' ? '■' : DIAL_COLS.find((c) => c.bearings.includes(m.bearing))?.glyph ?? ''}</td>`
    : '<td></td>';
  const rows = speeds.map((sp) => `<tr><th scope="row">${sp}</th>${DIAL_COLS.map((c) => {
    const m = t.dial.find((x) => x.speed === sp && c.bearings.includes(x.bearing));
    return cell(m, m?.bearing === 'stop' ? 'Stop' : c.name);
  }).join('')}</tr>`).join('');
  const special = t.dial.filter((m) => SPECIAL[m.bearing]).map((m) => `<li class="d-${m.difficulty}" title="${esc(DIFF_NAME[m.difficulty])}">${SPECIAL[m.bearing]} ${m.speed}</li>`).join('');
  return `<div class="dial-graph">
    <table aria-label="Maneuver dial"><tbody>${rows}</tbody></table>
    <div class="dial-side">
      ${special ? `<ul class="dial-special">${special}</ul>` : ''}
      <ul class="dial-key"><li class="d-blue">Easy</li><li class="d-white">Normal</li><li class="d-red">Hard</li></ul>
    </div>
  </div>`;
}

/** Whether the pad overlay shows the maneuver chart (off until asked for; kept while the ship stays open). */
let showDial = false;

/** Over the 3D view while a pad is open: the hull's stat graph, and a button that shows its maneuvers. */
function hullOverlay(el: HTMLElement, hull: string) {
  const t = SHIP_TYPES[hull];
  const cols = STATS.map((s) => {
    const v = s.of(t), max = statMax(s.of);
    return `<li title="${esc(`${s.name} ${v} of ${max}: ${s.help}`)}"><span class="ov-k">${s.short}</span><b>${v}</b>
      <span class="ov-pips">${Array.from({ length: max }, (_, i) => `<i class="${i < v ? 'on' : ''}"></i>`).join('')}</span></li>`;
  }).join('');
  el.innerHTML = `
    <div class="ov-strip">
      <ul class="ov-stats" aria-label="Ship stats">${cols}</ul>
      <button class="ov-btn${showDial ? ' on' : ''}" aria-pressed="${showDial}">Maneuvers</button>
    </div>
    ${showDial ? `<div class="ov-card ov-dial">${dialGraph(t)}</div>` : ''}`;
  el.querySelector<HTMLButtonElement>('.ov-btn')!.onclick = () => { showDial = !showDial; hullOverlay(el, hull); };
}

/** The hull's action bar: red actions marked, linked actions as "Focus → Rotate". */
function actionChips(t: ShipType) {
  const name = (a: { type: ShipType['actions'][number]['type']; red?: boolean }) => `<span class="${a.red ? 'red-act' : ''}">${ACTION_NAMES[a.type]}</span>`;
  return `<ul class="ix-chips">${t.actions.map((a) => `<li>${a.linked ? `${name(a)} → ${name(a.linked)}` : name(a)}</li>`).join('')}</ul>`;
}

/** The squadron the ship's rooms show and change: the campaign's, or the war's. */
export interface Home {
  roster: RosterPilot[]; squadron: Squadron;
  /** The mission (or turn) it is now: who is fit, and each ship's requisition limit. */
  at: number; unit: 'mission' | 'turn';
  /** What a captured pilot can hope for. */
  captured: string;
  save(change: { roster?: RosterPilot[]; squadron?: Pick<Squadron, 'hangar' | 'stock'> }): void;
  /** The soldiers who share the crew quarters and the med bay (the war has them; the campaign doesn't). */
  troops?: Troops;
}
export interface Troops {
  soldiers: Soldier[];
  /** Med bay beds with nobody in them, pilots counted. */
  free: number;
  canTreat(id: string): boolean; treat(id: string): void;
  /** What a recruit costs in supplies, or why there can't be one now. */
  recruit: number | string; supplies: number; hire(cls: ClassId): void;
}
const campaignHome = (): Home => {
  const { p, c, at } = deckState();
  return {
    roster: c.roster, squadron: c, at, unit: 'mission', captured: 'A rescue may come up on the board: their only chance.',
    save: (x) => saveProgress({ ...p, campaign: { ...c, ...(x.roster ? { roster: x.roster } : {}), ...(x.squadron ? { hangar: x.squadron.hangar, stock: x.squadron.stock } : {}) } }),
  };
};

/** The campaign as the ship shows it, with the roster and hangar filled in. */
function deckState() {
  const p = loadProgress();
  const c = withHangar(withRoster(p.campaign!));
  return { p, c, at: c.history.length };
}

/** What the ship shows: the squadron's ships, and a count on each room with something waiting. */
function deckView(): DeckView {
  const { p, c } = deckState(), over = campaignOver(c);
  return squadronView(campaignHome(), {
    title: 'The Long Watch',
    sub: `Lieutenant ${p.officer}${over ? '' : ` · ${actLine(c)}`}`,
    cmd: over ? undefined : '!',
  });
}
/** The ship with a squadron aboard: its fighters on the pads, and a count on each room with something waiting. */
function squadronView(h: Home, head: { title: string; sub: string; cmd?: string; cmdName?: string }): DeckView {
  const active = h.roster.filter((x) => x.status === 'active'), fit = active.filter((x) => canFly(x, h.at)), hurt = active.filter((x) => !canFly(x, h.at));
  const train = active.filter(canSpend).length, men = h.troops?.soldiers ?? [], beds = men.filter((x) => !x.dead && x.bed !== null), up = men.filter(canFight).map(offDuty), pilots = fit.map(aboard);
  return {
    title: head.title, sub: head.sub, cmdName: head.cmdName, ships: h.squadron.hangar,
    badges: { crew: train ? String(train) : undefined, med: hurt.length + beds.length ? String(hurt.length + beds.length) : undefined, cmd: head.cmd },
    // who the rooms show: fit pilots in the crew quarters, the injured in the med bay's beds. Standing pilots get a
    // woman's body for a woman's face; anyone lying down (a bunk, a bed) or in the bacta pod uses the one patient
    // model, a man's body, whatever their face: there is no woman's patient model yet.
    // A pilot and a soldier talk at the table; the next pilot has the bunk.
    crew: { fit: up.length ? [...pilots.slice(0, 1), up[0], ...pilots.slice(1), ...up.slice(1)] : pilots, hurt: [...hurt.map(aboard), ...beds.map(offDuty)] },
  };
}
const aboard = (x: RosterPilot): DeckPerson => ({ id: x.id, female: PORTRAITS_BY_SEX.female.includes(portraitOf(x)) });

const offDuty = (x: Soldier): DeckPerson => ({ id: x.id, female: WOMEN.includes(x.name.split(' ')[0]), soldier: true });

/** The command ship during a war: the same rooms, with the war's squadron and a quartermaster in the command center. */
export interface WarDeck { room(r?: Room): void; refresh(): void; close(): void }
export function openWarDeck(home: () => Home, o: { stores(body: HTMLElement, refresh: () => void): void; changed(): void; moved(r: Room | null): void; failed(): void }, room?: Room): WarDeck {
  let ship: typeof import('./commandShip') | null = null, gone = false;
  const view = () => squadronView(home(), { title: 'The Long Watch', sub: '', cmdName: 'Quartermaster' });
  const refresh = () => { ship?.refreshCommandShip(view()); o.changed(); };
  const show = (r?: Room) => {
    room = r;
    ship?.openCommandShip(view(), {
      moved: o.moved,
      render: (x, hull, body) => {
        if (x === 'cmd') return o.stores(body, refresh);
        if (x === 'crew') return crewRoom(body, refresh, home());
        if (x === 'med') return medBay(body, home(), refresh);
        if (hull) shipBay(body, hull, refresh, home());
      },
      overlay: (hull, el) => hullOverlay(el, hull),
    }, r);
  };
  void import('./commandShip').then((m) => { if (gone) return; ship = m; show(room); }, (e) => { console.error(e); if (!gone) o.failed(); });
  return { room: show, refresh, close: () => { gone = true; ship?.closeCommandShip(); } };
}

const ROOM_PLACE: Record<Room, string> = { cmd: 'missions', crew: 'pilots', med: 'med', bay: 'hangar' };
/** The command ship, with a room open if given. The command bar goes with it. */
function openDeck(go: CampaignNav, room?: Room) {
  document.getElementById('campaign')?.remove();
  void import('./commandShip').then((ship) => {
    go.deck?.(true);
    const leave = () => { hideBar(); ship.closeCommandShip(); go.deck?.(false); };
    const bar = (r: Room | null) => {
      const { c } = deckState(), v = deckView();
      showBar({
        on: r ? ROOM_PLACE[r] : 'hangar',
        places: [
          { id: 'missions', label: 'Missions', icon: 'missions', ...(v.badges.cmd ? { badge: v.badges.cmd, why: 'Missions to fly' } : {}) },
          { id: 'hangar', label: 'Hangar', icon: 'hangar' },
          { id: 'pilots', label: 'Pilots', icon: 'pilots', ...(v.badges.crew ? { badge: v.badges.crew, why: 'Pilots who can train' } : {}) },
          { id: 'med', label: 'Med bay', icon: 'med', ...(v.badges.med ? { badge: v.badges.med, why: 'Pilots recovering' } : {}) },
        ],
        stats: campaignOver(c) ? [] : [{ label: 'Mission', value: String(stage(c) + 1) }],
        menu: [{ label: 'Flight school', act: () => { leave(); openTraining(go, true); } }, { label: 'Main menu', act: () => { leave(); go.back(); } }],
        go: (id) => { const r = (Object.keys(ROOM_PLACE) as Room[]).find((x) => ROOM_PLACE[x] === id)!; show(r === 'bay' ? undefined : r); },
      });
    };
    const refresh = () => { ship.refreshCommandShip(deckView()); bar(here); };
    let here: Room | null = room ?? null;
    const moved = (r: Room | null) => { here = r; bar(r); };
    const show = (r?: Room) => {
      ship.openCommandShip(deckView(), {
        moved,
        render: (x, hull, body) => {
          if (x === 'cmd') return commandRoom(body, go, leave);
          if (x === 'crew') return crewRoom(body, refresh);
          if (x === 'med') return medBay(body);
          if (hull) shipBay(body, hull, refresh);
        },
        overlay: (hull, el) => hullOverlay(el, hull),
      }, r);
      moved(r ?? null);
    };
    show(room);
  }, (e) => { console.error(e); go.back(); });
}

/**
 * The command center: the act's checklist (what the squadron must earn before the Showdown), the missions it can
 * fly now, and the ones it can't fly yet with what they need. Choosing one goes on to who flies it, in which ship.
 */
function commandRoom(body: HTMLElement, go: CampaignNav, leave: () => void) {
  const { c } = deckState();
  if (campaignOver(c)) { body.innerHTML = '<h2>Command center</h2><p class="lead">The act is over.</p>'; return; }
  const goal = goalProgress(c), ready = goal.every((g) => g.done);
  const card = (m: CampaignMission) => {
    const { notes } = missionAsFlown(m, c);
    const finale = FINALE.missions.some((x) => x.id === m.id);
    return `<li class="board-card${finale ? ' finale' : ''}">
      <div class="board-head"><b>${finale ? '⚔️ ' : ''}${esc(m.title)}</b>${pips(m.difficulty)}</div>
      ${finale ? '<p class="hint tag">The Showdown: this ends Act I</p>' : ''}
      <p>${esc(m.summary)}</p>
      <p class="hint">At stake: ${esc(m.stakes)}</p>
      ${rewardHtml(m)}
      ${notes.map((n) => `<p class="hint note">${esc(n)}</p>`).join('')}
      <button class="go mini" data-fly="${m.id}">Choose crew</button>
    </li>`;
  };
  const locked = lockedMissions(c).map(({ mission: m, missing }) => `<li class="board-card locked">
      <div class="board-head"><b>🔒 ${esc(m.title)}</b>${pips(m.difficulty)}</div>
      <p>${esc(m.summary)}</p>
      <p class="hint warn">Needs: ${missing.map((item) => gainChip({ item, count: 1 })).join('')}</p>
      ${rewardHtml(m)}
    </li>`).join('');
  body.innerHTML = `
    <h2>Command center</h2>
    <p class="lead">Act I: ${esc(ACT.title)} · mission ${stage(c) + 1}</p>
    <p class="quote">"${named(commandLine(c))}"<span class="hint"> Command</span></p>
    <section class="goal${ready ? ' ready' : ''}" aria-label="Readiness for the Showdown">
      <h3>${ready ? 'Ready for the Showdown' : `Before the Showdown · ${goal.filter((g) => g.done).length} of ${goal.length}`}</h3>
      <ul>${goal.map((g) => { const info = itemInfo(g.item); return `<li class="${g.done ? 'done' : ''}" style="--c:var(${info.colorVar})">${badge(g.item, { earned: g.done, decorative: true })}
        <span class="goal-name">${esc(g.label)}${g.done ? ' <span class="done-cue" aria-hidden="true">✓</span><span class="sr-only"> done</span>' : ''}<small>${esc(info.slotLabel)}</small></span>${itemPips(g.have, g.count)}</li>`; }).join('')}</ul>
      <p class="hint">${ready
        ? 'The squadron has everything it needs. Fly the Showdown when you are ready, or take one more job first.'
        : 'Nothing is handed out: win missions to earn what is still missing. Gear on a ship that is shot down is lost with it. Missed a reward? Another chance will come up.'}</p>
    </section>
    <p class="hint">Choose one mission, then pick who flies, and in which ship. Missions you pass over may not come up again.</p>
    <ul class="board">${missionBoard(c).map(card).join('')}</ul>
    ${locked ? `<h3 class="locked-head">Not yet</h3><ul class="board">${locked}</ul>` : ''}
    ${historyHtml(c)}
    <div class="ix-actions"><button class="opt mini" data-school>Flight school (replay a lesson)</button></div>`;
  body.querySelectorAll<HTMLButtonElement>('[data-fly]').forEach((b) => {
    b.onclick = () => { leave(); openCrew(findCampaignMission(b.dataset.fly!)!, go); };
  });
  body.querySelector<HTMLButtonElement>('[data-school]')!.onclick = () => { leave(); openTraining(go, true); };
}

/** Which half of the crew quarters is showing, where soldiers share them. */
let bunks: 'pilots' | 'soldiers' = 'pilots';
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const downsText = (x: Soldier) => (x.downs ? `Down ${x.downs} of ${MAX_DOWNS}${atRisk(x) ? ': once more kills them' : ''}` : '');
/** A soldier's row, the same as a pilot's: face, name, how they are, their record. */
function soldierRow(x: Soldier, h: Home, how: { note?: string; under?: string; actions?: string; bed?: boolean }) {
  const why = how.note ?? downsText(x);
  return `<li class="pilot-row has-face${x.dead || (x.bed !== null && !how.bed) ? ' unfit' : ''}">
      ${soldierFace(x, 52, x.dead ? 'lost' : x.bed !== null || x.downs ? 'injured' : undefined)}
      <div class="pilot-body">
        <div class="pilot-head"><b>${esc(x.name)}</b>${why ? `<span class="hint warn">${why}</span>` : ''}</div>
        ${how.under ?? `<span class="hint">${esc(roleName(x))} · ${x.xp} XP · ${count(x.kills, 'kill')} · ${count(x.missions, 'mission')}</span>`}
        ${how.actions ? `<div class="pilot-actions">${how.actions}</div>` : ''}
      </div>
    </li>`;
}
const treatBtn = (x: Soldier, t: Troops) => (x.downs ? `<button class="${atRisk(x) ? 'go' : 'opt'} mini" data-treat="${x.id}" ${t.canTreat(x.id) ? '' : 'disabled'}>${t.free ? `Treat · ${count(x.downs, 'turn')} in the med bay` : 'Every bed is taken'}</button>` : '');
const bindTreat = (body: HTMLElement, t: Troops, refresh: () => void) => body.querySelectorAll<HTMLButtonElement>('[data-treat]').forEach((b) => { b.onclick = () => { t.treat(b.dataset.treat!); refresh(); }; });
const bunkTabs = () => `<div class="crew-tabs" role="group" aria-label="Who to show">${(['pilots', 'soldiers'] as const).map((x) => `<button aria-pressed="${bunks === x}" data-bunks="${x}">${x === 'pilots' ? 'Pilots' : 'Soldiers'}</button>`).join('')}</div>`;

/** The soldiers' half of the crew quarters: their records, and new recruits. */
function soldierBunks(body: HTMLElement, refresh: () => void, home: Home, t: Troops) {
  const here = t.soldiers.filter((x) => !x.dead), roles = [...new Set(t.soldiers.map((x) => x.cls))];
  body.innerHTML = `
    <h2>Crew quarters</h2>${bunkTabs()}
    <p class="lead">${here.length} of ${MAX_SOLDIERS} soldiers. Up to ${SQUAD_SIZE} go on a mission. Going down ${MAX_DOWNS} times without treatment is death.</p>
    <ul class="pilot-list">${here.map((x) => soldierRow(x, home, x.bed !== null ? { note: `In the med bay: ${count(x.bed - home.at, 'more turn')}` } : { actions: treatBtn(x, t) })).join('')}</ul>
    <h3>Recruit</h3>${typeof t.recruit === 'string' ? `<p class="hint">${t.recruit}</p>` : `<p class="hint">${t.recruit} supplies each. You have ${t.supplies}.</p><div class="pilot-actions">${roles.map((c) => `<button class="opt mini" data-hire="${c}" ${(t.recruit as number) > t.supplies ? 'disabled' : ''}>${esc(CLASSES[c].name)}</button>`).join('')}</div>`}`;
  bindTreat(body, t, refresh);
  body.querySelectorAll<HTMLButtonElement>('[data-hire]').forEach((b) => { b.onclick = () => { t.hire(b.dataset.hire as ClassId); refresh(); }; });
}

/** Crew quarters: each pilot's record, and experience to spend on initiative or talents. */
function crewRoom(body: HTMLElement, refresh: () => void, home = campaignHome()) {
  const { at } = home, c = home;
  const tabs = () => body.querySelectorAll<HTMLButtonElement>('[data-bunks]').forEach((b) => { b.onclick = () => { bunks = b.dataset.bunks as typeof bunks; body.scrollTop = 0; crewRoom(body, refresh, home); }; });
  if (home.troops && bunks === 'soldiers') { soldierBunks(body, refresh, home, home.troops); tabs(); return; }
  const row = (x: RosterPilot) => {
    const why = unfitReason(x, at);
    const promo = x.initiative >= MAX_INITIATIVE ? '' : `<button class="${canPromote(x) ? 'go' : 'opt'} mini" data-promote="${x.id}" ${canPromote(x) ? '' : 'disabled'}>Initiative ${x.initiative + 1} · ${promoteCost(x)} XP</button>`;
    const slots = freeTalentSlots(x);
    const learn = slots === 0
      ? `<span class="hint">${x.initiative < 3 ? 'Talent slot at initiative 3' : x.initiative < 5 ? 'Second talent slot at initiative 5' : 'Talent slots full'}</span>`
      : `<details class="talents"><summary class="${canLearnTalent(x) ? 'ready' : ''}">Learn a talent · ${TALENT_COST} XP</summary><ul>${talentOptions(x).map((t) =>
        `<li><button class="choice" data-learn="${x.id}" data-talent="${t}" ${canLearnTalent(x, t) ? '' : 'disabled'}><b>${esc(talentName(t))}</b><span>${esc(UPGRADES[t].text ?? '')}</span></button></li>`).join('')}</ul></details>`;
    return `<li class="pilot-row has-face${why ? ' unfit' : ''}">
      ${portraitImg(x, 52, canFly(x, at) ? undefined : 'injured')}
      <div class="pilot-body">
        <div class="pilot-head"><b>${x.officer ? '★ ' : ''}${esc(x.name)}</b>${why ? `<span class="hint warn">${why}</span>` : ''}</div>
        ${pilotStats(x)}
        <div class="pilot-actions">${promo}${learn}</div>
      </div>
    </li>`;
  };
  const active = c.roster.filter((x) => x.status === 'active');
  body.innerHTML = `
    <h2>Crew quarters</h2>${home.troops ? bunkTabs() : ''}
    <p class="lead">Pilots earn experience for coming home: 2 XP, +1 for a win, +1 per kill (you +1 for leading). Spend it on initiative (twice the new value)
      or on talents (${TALENT_COST} XP; one slot at initiative 3, a second at 5).</p>
    <ul class="pilot-list">${active.map(row).join('')}</ul>`;
  const save = (roster: RosterPilot[]) => { home.save({ roster }); refresh(); };
  tabs();
  body.querySelectorAll<HTMLButtonElement>('[data-promote]').forEach((b) => { b.onclick = () => save(promote(c.roster, b.dataset.promote!)); });
  body.querySelectorAll<HTMLButtonElement>('[data-learn]').forEach((b) => { b.onclick = () => save(learnTalent(c.roster, b.dataset.learn!, b.dataset.talent!)); });
}

/** The med bay: pilots and soldiers recovering, soldiers who need treatment, and those lost or missing. */
function medBay(body: HTMLElement, home = campaignHome(), refresh = () => {}) {
  const { at } = home, c = home;
  const hurt = c.roster.filter((x) => x.status === 'active' && !canFly(x, at));
  const gone = c.roster.filter((x) => x.status !== 'active');
  const left = (x: RosterPilot) => Math.max(1, (x.injuredUntil ?? 0) - at);
  const t = home.troops, men = t?.soldiers ?? [], beds = men.filter((x) => !x.dead && x.bed !== null), worn = men.filter((x) => canFight(x) && x.downs).sort((a, b) => b.downs - a.downs), dead = men.filter((x) => x.dead);
  body.innerHTML = `
    <h2>Med bay</h2>
    <p class="lead">Pilots shot down eject. Picked up by the medic, they recover here and sit out the next ${home.unit}.${t ? ` Soldiers who have gone down are treated here, a turn for each time. ${t.free} of ${BEDS} beds free.` : ''}</p>
    ${hurt.length + beds.length ? `<ul class="pilot-list">${hurt.map((x) => `<li class="pilot-row has-face">
      ${portraitImg(x, 52, 'injured')}
      <div class="pilot-body">
        <div class="pilot-head"><b>${esc(x.name)}</b><span class="hint warn">Recovering</span></div>
        <div class="ix-bar hurt"><i style="width:${left(x) > 1 ? 25 : 60}%"></i></div>
        <span class="hint">Sits out the next ${left(x) > 1 ? `${left(x)} ${home.unit}s` : home.unit}.</span>
      </div>
    </li>`).join('')}${beds.map((x) => soldierRow(x, home, { bed: true, note: 'Recovering', under: `<div class="ix-bar hurt"><i style="width:${x.bed! - at > 1 ? 25 : 60}%"></i></div><span class="hint">${esc(roleName(x))}. Back in ${count(x.bed! - at, 'turn')}, good as new.</span>` })).join('')}</ul>` : `<p class="ix-empty">Every bed is empty${t ? '.' : ': the whole squadron is fit to fly.'}</p>`}
    ${worn.length ? `<h3>Needs treatment</h3><ul class="pilot-list">${worn.map((x) => soldierRow(x, home, { actions: treatBtn(x, t!) })).join('')}</ul>` : ''}
    ${gone.length + dead.length ? `<h3>Fallen and missing</h3><ul class="pilot-list">${gone.map((x) => `<li class="pilot-row has-face unfit">
      ${portraitImg(x, 52)}
      <div class="pilot-body">
        <div class="pilot-head"><b>${esc(x.name)}</b><span class="hint warn">${x.status === 'captured' ? 'Captured' : 'Lost'}</span></div>
        ${x.status === 'captured' ? `<span class="hint">${esc(home.captured)}</span>` : ''}
        ${pilotStats(x)}
      </div>
    </li>`).join('')}${dead.map((x) => soldierRow(x, home, { note: 'Killed in action' })).join('')}</ul>` : ''}`;
  if (t) bindTreat(body, t, refresh);
}

/** What a mission's win brings the squadron, for its card on the board. */
function rewardHtml(m: CampaignMission) {
  const items = grantItems(m.outcome.win.grant);
  return items.length ? `<p class="hint reward">🎁 Win to gain: ${items.map(gainChip).join('')}</p>` : '';
}

/** An item inline: a small badge, its name, and how many when more than one. */
const gainChip = ({ item, count, names }: { item: string; count: number; names?: string[] }) =>
  `<span class="ub-item">${badge(item, { size: 'sm', decorative: true })}${esc(itemInfo(item).name)}${names?.length ? ` (${esc(names.join(', '))})` : ''}${count > 1 ? ` <small>×${count}</small>` : ''}</span>`;

/** The armory: each item the squadron has had, with its spares and how many are fitted. */
function armoryHtml(c: Squadron) {
  if (!c.armory.length) return '<p class="hint">Armory: empty.</p>';
  const fitted = (u: string) => c.hangar.filter((h) => h.upgrades.includes(u)).length;
  const row = (u: string) => `<li><b>${esc(gearName(u))}</b> <span class="hint">${c.stock[u] ?? 0} spare · ${fitted(u)} fitted</span></li>`;
  return `<details class="talents armory"><summary>Armory · ${Object.values(c.stock).reduce((a, n) => a + n, 0)} spare</summary><ul>${c.armory.map(row).join('')}</ul></details>`;
}

/** A pad in the hangar: every ship of that hull, to name and fit with gear from the armory. */
function shipBay(body: HTMLElement, hull: string, refresh: () => void, home = campaignHome()) {
  const { at } = home, c = home.squadron;
  const ships = c.hangar.filter((h) => h.hull === hull);
  const t = SHIP_TYPES[hull];
  body.innerHTML = `
    <h2>${esc(hullName(hull))}</h2>
    <p class="lead">${t.class[0].toUpperCase()}${t.class.slice(1)} · ${t.size} base · ${ships.length} in the hangar</p>
    ${actionChips(t)}
    <h3>Your ships</h3>
    ${ships.some((h) => gearFor(h, c.armory).some((u) => !h.upgrades.includes(u))) ? '' : `<p class="hint">No spare gear in the armory fits these ships. ${home.unit === 'turn' ? 'The quartermaster in the command center sells more.' : 'Win missions to earn more.'}</p>`}
    <ul class="pilot-list">${ships.map((h) => shipRow(h, c.armory, c.stock, at)).join('')}</ul>
    ${armoryHtml(c)}
    <details class="talents how"><summary>How gear works</summary><p class="hint">Gear is limited: each set goes on one ship. Fit spares from the armory
      to a free slot, up to the ship's requisition limit, or take gear off one ship to fit it to another. A ship shot down is lost with its gear.
      ${home.unit === 'turn' ? 'The quartermaster sells spares.' : 'Missions won bring spares.'}</p></details>`;
  const save = (st: Pick<Squadron, 'hangar' | 'stock'>) => { home.save({ squadron: st }); refresh(); };
  body.querySelectorAll<HTMLButtonElement>('[data-fit]').forEach((b) => { b.onclick = () => { openShip = b.dataset.fit; save(fitGear(c, b.dataset.fit!, b.dataset.gear!, at)); }; });
  body.querySelectorAll<HTMLButtonElement>('[data-unfit]').forEach((b) => { b.onclick = () => { openShip = b.dataset.unfit; save(removeGear(c, b.dataset.unfit!, b.dataset.gear!)); }; });
  body.querySelectorAll<HTMLDetailsElement>('details[data-ship]').forEach((d) => { d.ontoggle = () => { if (d.open) openShip = d.dataset.ship; else if (openShip === d.dataset.ship) openShip = undefined; }; });
  body.querySelectorAll<HTMLInputElement>('[data-rename]').forEach((i) => {
    i.onchange = () => { if (i.value.trim()) save({ hangar: renameShip(c.hangar, i.dataset.rename!, i.value), stock: c.stock }); else i.value = c.hangar.find((h) => h.id === i.dataset.rename)?.name ?? ''; };
    i.onkeydown = (e) => { if (e.key === 'Enter') i.blur(); };
  });
}

/** The pilots picked for the mission being briefed (roster ids, officer first), and their ships (hangar ids, same order). */
let chosenCrew: string[] | undefined;
let chosenShips: string[] | undefined;

/** Before the briefing: who flies, in which ship. The officer is picked first, but can stay aboard to give the wingmen the flying time. */
function openCrew(m: CampaignMission, go: CampaignNav) {
  const before = loadProgress();
  const had = withRoster(before.campaign!).roster.length, hadShips = withHangar(before.campaign!).hangar.length;
  const { progress, seats, crew, ships } = prepareCrew(m, before.campaign!);
  saveProgress({ ...before, campaign: progress });
  const roster = progress.roster!, hangar = progress.hangar!, at = progress.history.length;
  const officerFlies = roster.some((x) => x.officer && canFly(x, at));
  // Most missions leave the officer's seat to the player; a few need them in the cockpit.
  const officerMust = !!m.officerRequired && officerFlies;
  const joined = roster.slice(had), newShips = hangar.slice(hadShips);
  const keep = chosenCrew?.length === seats && chosenCrew.every((id) => roster.some((x) => x.id === id && canFly(x, at)))
    && (!officerMust || chosenCrew.some((id) => roster.find((x) => x.id === id)?.officer));
  crewPicker({
    title: `${m.title}: who flies?`, ok: 'Briefing', roster, hangar, at, seats, officerMust,
    crew: keep ? chosenCrew! : crew, ships: keep && chosenShips?.length === seats ? chosenShips : ships,
    intro: `<p class="hint">${seats} ship${seats === 1 ? '' : 's'} to crew. ${officerMust ? `Command wants you in the cockpit for this one: you fly, and pick ${seats - 1} wingm${seats - 1 === 1 ? 'a' : 'e'}n.`
      : officerFlies ? `Pick ${seats} pilot${seats === 1 ? '' : 's'}. You can fly, or stay aboard and give a wingman the seat (and the experience).` : `You are a prisoner: pick ${seats} pilots to come and get you.`}
      Choose each pilot's ship from the hangar. Your pilots are fighter pilots: in a bomber or freighter they fly at 1 lower initiative.
      Your medic ship flies with you. Pilots shot down eject: the medic has ${POD_LIFE} rounds to pick them up, or they are lost (captured, if the mission is lost).</p>
    ${joined.length ? `<p class="hint note face-note">Replacements joined the squadron: ${joined.map((x) => `<span class="face-tag">${portraitImg(x, 28)}${esc(x.name)}</span>`).join(' ')}</p>` : ''}
    ${newShips.length ? `<p class="hint note">Standard Kestrels arrived to fill the hangar: ${newShips.map((x) => esc(x.name)).join(', ')}.</p>` : ''}`,
    back: () => openDeck(go, 'cmd'),
    done: (c, s) => { chosenCrew = c; chosenShips = s; go.fly(m); },
  });
}

/** Choose who flies and in which ship; `done` gets roster ids (the officer first) and hangar ids in the same order. */
export function crewPicker(o: {
  title: string; intro: string; ok: string; roster: RosterPilot[]; hangar: HangarShip[]; at: number; seats: number; officerMust?: boolean;
  crew: string[]; ships: string[]; back(): void; done(crew: string[], ships: string[]): void;
}) {
  const { roster, hangar, at, seats, officerMust } = o;
  const picked = new Set(o.crew);
  // Each picked pilot's ship: the last choice if it still stands, else the default for their seat.
  const shipOf = new Map<string, string>();
  o.crew.forEach((id, i) => { if (o.ships[i] && hangar.some((h) => h.id === o.ships[i])) shipOf.set(id, o.ships[i]); });
  const freeShip = () => hangar.find((h) => ![...shipOf.values()].includes(h.id))?.id;
  for (const id of picked) if (!shipOf.has(id)) { const f = freeShip(); if (f) shipOf.set(id, f); }
  const { root, close } = overlay('campaign', `
    <div class="setup-head"><h1>${esc(o.title)}</h1><button class="opt mini" id="cp-back">Back</button></div>
    ${o.intro}
    <ul class="pilot-list" id="cp-pilots"></ul>
    <div class="row"><span class="hint" id="cp-count"></span><button class="go" id="cp-go">${esc(o.ok)}</button></div>`);
  const list = root.querySelector<HTMLElement>('#cp-pilots')!;
  const count = root.querySelector<HTMLElement>('#cp-count')!, ok = root.querySelector<HTMLButtonElement>('#cp-go')!;
  const render = () => {
    list.innerHTML = roster.filter((x) => x.status === 'active').map((x) => {
      const why = unfitReason(x, at), on = picked.has(x.id);
      const sid = shipOf.get(x.id), ship = hangar.find((h) => h.id === sid);
      const off = ship && !trainedFor(x, ship.hull) ? `<span class="hint warn">Not trained for ${esc(SHIP_TYPES[ship.hull].class)}s: initiative ${Math.max(1, x.initiative - 1)}</span>` : '';
      const select = on ? `<label class="ship-pick"><span class="hint">Ship</span><select data-ship-for="${x.id}">${hangar.map((h) => {
        const by = [...shipOf.entries()].find(([pid, s]) => s === h.id && pid !== x.id)?.[0];
        const who = by ? ` (${roster.find((r) => r.id === by)?.name ?? ''})` : '';
        return `<option value="${h.id}" ${h.id === sid ? 'selected' : ''}>${esc(h.name)}: ${esc(shipSummary(h))}${esc(who)}</option>`;
      }).join('')}</select></label>${off}` : '';
      return `<li class="crew-row"><button class="choice pilot-pick${why ? ' unfit' : ''}${on ? ' on' : ''}" data-pick="${x.id}" ${why || (x.officer && officerMust) ? 'disabled' : ''} aria-pressed="${on}">
        <span class="pick-box">${on ? '✓' : ''}</span>
        ${portraitImg(x, 48, canFly(x, at) ? undefined : 'injured')}
        <span class="mission-text"><span class="pilot-head"><b>${x.officer ? '★ ' : ''}${esc(x.name)}</b>${why ? `<i>${why}</i>` : x.officer ? `<span>${officerMust ? 'You · required' : on ? 'You' : 'You · staying aboard'}</span>` : ''}</span>${pilotStats(x)}</span>
      </button>${select}</li>`;
    }).join('');
    count.textContent = `${picked.size} of ${seats} picked`;
    ok.disabled = picked.size !== seats || [...picked].some((id) => !shipOf.has(id));
    list.querySelectorAll<HTMLButtonElement>('[data-pick]').forEach((b) => {
      b.onclick = () => {
        const id = b.dataset.pick!;
        if (picked.has(id)) { picked.delete(id); shipOf.delete(id); }
        else if (picked.size < seats) { picked.add(id); const f = freeShip(); if (f) shipOf.set(id, f); }
        else return;
        render();
        list.querySelector<HTMLButtonElement>(`[data-pick="${id}"]`)?.focus();
      };
    });
    list.querySelectorAll<HTMLSelectElement>('[data-ship-for]').forEach((sel) => {
      sel.onchange = () => {
        const id = sel.dataset.shipFor!, mine = shipOf.get(id);
        // Taking a ship another pilot has: they get this pilot's old one.
        const other = [...shipOf.entries()].find(([pid, s]) => s === sel.value && pid !== id)?.[0];
        if (other) { if (mine) shipOf.set(other, mine); else shipOf.delete(other); }
        shipOf.set(id, sel.value);
        render();
        list.querySelector<HTMLSelectElement>(`[data-ship-for="${id}"]`)?.focus();
      };
    });
  };
  render();
  root.querySelector<HTMLButtonElement>('#cp-back')!.onclick = () => { close(); o.back(); };
  ok.onclick = () => {
    const officer = roster.find((x) => x.officer)!.id;
    const wingmen = roster.filter((x) => picked.has(x.id) && x.id !== officer).map((x) => x.id);
    const crew = picked.has(officer) ? [officer, ...wingmen] : wingmen;
    close();
    o.done(crew, crew.map((id) => shipOf.get(id)!));
  };
  ok.focus();
}

/** The officer's face: the one they have in the campaign, else the one chosen at enrolment. */
const officerFace = (p: Progress) => (p.campaign ? withRoster(p.campaign).roster.find((x) => x.officer)?.portrait : undefined) ?? p.officerPortrait;

/** The Showdown flown (or the officer lost): how the campaign ended, and a fresh start. */
function openEnding(p: Progress, go: CampaignNav) {
  const c = p.campaign!;
  if (officerLost(c)) return openOfficerLost(p, go);
  const won = c.flags.includes('victory');
  const { root, close } = overlay('campaign', `
    <div class="briefing-card">
      <div class="finale-kicker">Campaign complete · ${c.history.filter((h) => h.result === 'win').length} of ${c.history.length} missions won</div>
      <h1>${won ? 'The Outer Reach is safe' : 'The fight goes on'}</h1>
      <p>${esc(findCampaignMission(c.history.at(-1)!.mission)!.outcome[c.history.at(-1)!.result].text)}</p>
      <ol class="history">${c.history.map((h) => `<li><b>${esc(findCampaignMission(h.mission)!.title)}</b> ${resultMark(h.result)}</li>`).join('')}</ol>
      ${withRoster(c).roster.some((x) => x.status === 'lost' || x.status === 'captured') ? `<p class="hint">Lost and missing: ${withRoster(c).roster.filter((x) => x.status === 'lost' || x.status === 'captured').map((x) => esc(x.name)).join(', ')}.</p>` : ''}
      <h3>The squadron</h3>
      <ul class="pilot-list">${withRoster(c).roster.filter((x) => x.missions > 0).map((x) => `<li class="pilot-row has-face${x.status === 'active' ? '' : ' unfit'}">${portraitImg(x, 48)}<div class="pilot-body"><b>${x.officer ? '★ ' : ''}${esc(x.name)}</b>${pilotStats(x)}</div></li>`).join('')}</ul>
      <div class="finale-buttons"><button class="opt" id="cp-back">Back</button><button class="go" id="cp-new">New campaign</button></div>
    </div>`);
  root.querySelector<HTMLButtonElement>('#cp-back')!.onclick = () => { close(); go.back(); };
  root.querySelector<HTMLButtonElement>('#cp-new')!.onclick = async () => {
    if (!await ask('Start a new campaign?', 'New campaign', 'Your officer keeps their training; the squadron and the act start over.')) return;
    saveProgress({ ...loadProgress(), campaign: newCampaign(p.officer, officerFace(p)) });
    close();
    openCampaign(go);
  };
  root.querySelector<HTMLButtonElement>('#cp-new')!.focus();
}

/** The officer was lost: the campaign ends with them. */
function openOfficerLost(p: Progress, go: CampaignNav) {
  const c = withRoster(p.campaign!);
  const fallen = c.roster.filter((x) => x.status === 'lost' && !x.officer);
  const { root, close } = overlay('campaign', `
    <div class="briefing-card">
      <div class="finale-kicker">Campaign over · ${c.history.filter((h) => h.result === 'win').length} of ${c.history.length} missions won</div>
      <div class="officer-title">${portraitHtml(officerFace(p) ?? defaultOfficerPortrait(p.officer), p.officer, 72, 'lost', 'officer-face')}<h1>Lieutenant ${esc(p.officer)} is lost</h1></div>
      <p class="quote">"We searched as long as we could. The squadron flies on, but not under you."<span class="hint"> Command</span></p>
      <ol class="history">${c.history.map((h) => `<li><b>${esc(findCampaignMission(h.mission)!.title)}</b> ${resultMark(h.result)}</li>`).join('')}</ol>
      ${fallen.length ? `<p class="hint face-note">Also lost: ${fallen.map((x) => `<span class="face-tag">${portraitImg(x, 32)}${esc(x.name)}</span>`).join(' ')}</p>` : ''}
      <div class="finale-buttons"><button class="opt" id="cp-back">Back</button><button class="go" id="cp-new">New campaign</button></div>
    </div>`);
  root.querySelector<HTMLButtonElement>('#cp-back')!.onclick = () => { close(); go.back(); };
  root.querySelector<HTMLButtonElement>('#cp-new')!.onclick = async () => {
    if (!await ask('Start a new campaign?', 'New campaign', 'Your officer keeps their training; the squadron and the act start over.')) return;
    saveProgress({ ...loadProgress(), campaign: newCampaign(p.officer, officerFace(p)) });
    close();
    openCampaign(go);
  };
  root.querySelector<HTMLButtonElement>('#cp-new')!.focus();
}

/** Extra lines for a campaign mission's briefing. */
export interface BriefingExtras { kicker: string; notes?: string[]; final?: boolean; grant?: Grant }

/** A mission's briefing: command's words, the idea, the objectives and the forces, then Begin. */
export function openBriefing(m: MissionDef, x: BriefingExtras, go: { begin(): void; back(): void }) {
  const officer = officerName();
  const gains = lootGrid(grantItems(x.grant).map((g) => ({ ...g, earned: false })));
  const ships = (xs: MissionDef['player']) => xs.map((s) => `${esc(s.tags?.includes('officer') ? officer : s.name ?? s.pilotId)} <span class="hint">(${esc(SHIP_TYPES[s.shipType ?? 'kestrel']?.name ?? '')})</span>`).join(', ');
  const { root, close } = overlay('briefing', `
    <div class="briefing-card">
      <div class="finale-kicker">${esc(x.kicker)}</div>
      <h1>${esc(m.title)}</h1>
      ${m.intro ? `<p class="quote">"${named(m.intro)}"<span class="hint"> ${x.final ? 'Command' : 'Commander Ress'}</span></p>` : ''}
      ${m.briefing.map((t) => `<p>${named(t)}</p>`).join('')}
      ${(x.notes ?? []).map((n) => `<p class="hint note">${esc(n)}</p>`).join('')}
      ${gains ? `<h3>Win to gain</h3>${gains}` : ''}
      <h3>Objectives</h3>
      <ul class="objective-list">${m.objectives.map((o) => `<li>${esc(o.label)}</li>`).join('')}</ul>
      <p class="hint">Your ships: ${ships(m.player)}${m.enemy.length ? `<br>Opposition: ${ships(m.enemy)}` : ''}<br>Round limit: ${m.maxRounds}</p>
      ${x.final ? '<p class="hint warn">You fly this mission once. Win or lose, there is no second try at it.</p>' : ''}
      <div class="finale-buttons"><button class="opt" id="br-back">Back</button><button class="go" id="br-go">${x.final ? 'Launch' : 'Begin'}</button></div>
    </div>`);
  root.querySelector<HTMLButtonElement>('#br-back')!.onclick = () => { close(); go.back(); };
  root.querySelector<HTMLButtonElement>('#br-go')!.onclick = () => { close(); go.begin(); };
  root.querySelector<HTMLButtonElement>('#br-go')!.focus();
}

/** A board mission as it will be flown, with its briefing extras. */
export function campaignBriefing(m: CampaignMission): { def: MissionDef; extras: BriefingExtras } {
  const c = loadProgress().campaign ?? newCampaign(officerName(), loadProgress().officerPortrait);
  const { def, notes } = missionAsFlown(m, c, chosenCrew, chosenShips);
  return { def, extras: { kicker: `Act I · mission ${stage(c) + 1}`, notes, final: true, grant: m.outcome.win.grant } };
}
