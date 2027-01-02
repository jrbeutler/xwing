// Playing a ground mission: choosing soldiers and what they do, and showing what happened in order.
import { soldierFace } from '../soldierFaces';
import { HIGH_GROUND, lift, applyGround, BLAST, blocked, canStop, canThrow, CLASSES, costOf, coverFrom, createGroundGame, EVERY, faces, FUSE, groundDecide, inBlast, inStrike, canMark, canStrikeHere, groundReport, HOLD, HOLD_REACH, holding, key, landing, line, healOf, LANDINGS, onMap, route, same, sees, shotAt, shotFrom, stride, targetsOf, unitOf, up, vision, walk, makeMap, MAPS,
  type AbilityId, type GroundCommand, type GroundEvent, type GroundMap, type GroundState, type Tile, type Unit, type Way, type GroundReport, type Goal, type Recruit, PERKS, SQUAD, SQUAD_SIZE, STRIKE, LOW, MAX_DOWNS, atExit, leaving } from '@xw/ground';
import { loadSoldiers } from './trooper';
import { ask } from '../dialog';
import { GroundScene } from './groundScene';
import { loadDetail, type Detail } from './battlefield';
import { OUT, Radial, ringCentre } from './radial';
import { icon } from './radialIcons';
import { AIMED, FRIENDLY, ITEMS, ringItems, THROWN, type Aimed, type Thrown } from './radialItems';
import './ground.css';

/** idle: nothing chosen yet (the ring may be open). walk: choosing where to go. */
type Mode = { kind: 'idle' } | { kind: 'walk'; to: Tile | null } | { kind: 'target'; what: Aimed; id: string } | { kind: 'throw'; what: Thrown; at: Tile | null };
const GRAPHICS = ['Simple', 'Detailed', 'Full'];
/** What this device was last set to; to begin with, everything, or a step less on a phone or tablet. */
function graphics(): Detail {
  let was: string | null = null; try { was = localStorage.getItem('xw-ground-graphics'); } catch { /* storage unavailable */ }
  return was === '0' || was === '1' || was === '2' ? (Number(was) as Detail) : matchMedia('(pointer: fine)').matches ? 2 : 1;
}
/** The colour of each kind of ground on the sketch of a place. */
const THEMES: Record<string, string> = { dust: '#8a7361', ice: '#7c98b4', jungle: '#4d714c', station: '#3b4656' };
function sketch(m: GroundMap) {
  const box = (p: { x: number; y: number; w?: number; h?: number }, fill: string) => `<rect x="${p.x}" y="${m.h - p.y - (p.h ?? 1)}" width="${p.w ?? 1}" height="${p.h ?? 1}" fill="${fill}"/>`;
  return `<svg viewBox="0 0 ${m.w} ${m.h}" aria-hidden="true" style="background:${THEMES[m.theme] ?? '#6b7480'}">${m.floors.map((f) => box(f, 'rgba(10,16,28,.35)')).join('')}${m.pieces.map((p) => box(p, p.look === 'reactor' ? '#6fffd2' : p.look === 'roof' || p.look === 'ladder' ? (p.look === 'roof' ? '#e8c25a' : '#a98a3c') : p.high ? '#141c28' : 'rgba(20,28,40,.6)')).join('')}${m.evac.map((e) => box(e, 'rgba(79,208,255,.75)')).join('')}${m.starts.map((e) => box(e, '#fff')).join('')}${box(m.reactor, '#6fffd2')}</svg>`;
}

/** A mission set by the war: who goes, where, and who hears how it went. */
export interface GroundBattle {
  title: string; map: GroundMap; goal: Goal; team: Recruit[]; seed: number;
  strikes: number;
  /** Enemies more, or fewer, than the map has. */
  extra: number;
  /** The fighters overhead: what each flies, and the pilot's name. */
  flyers: { hull: string; name: string }[];
  done(r: GroundReport): void;
}
const FLYERS = [{ hull: 'kestrel', name: 'Vale' }, { hull: 'kestrel', name: 'Brandt' }];
const GOALS: Record<Goal, { name: string; spot: string; about: string }> = {
  sabotage: { name: 'Sabotage', spot: 'Reactor', about: 'Blow up the reactor, then get out.' },
  capital: { name: 'Take the capital', spot: 'Command center', about: `Take the command center, and hold it for ${HOLD} rounds.` },
};

export function openGround(back: () => void, war?: GroundBattle) {
  const root = document.createElement('div');
  root.id = 'ground';
  root.innerHTML = `<div class="fl-view"></div>
    <header class="fl-hud"><button class="fl-menubtn" aria-label="Menu">☰</button><span class="fl-round">Ground mission</span><span class="xgoaltext"></span><button class="fl-logbtn" aria-expanded="false">Log</button></header>
    <section class="fl-log" aria-label="Mission log" hidden></section><div class="fl-banner" role="status"></div>
    <footer class="xbar"><div class="xcard" hidden></div><div class="xteam"></div></footer>
    <div class="xover"><div><p>Landing the team…</p></div></div>
    <div class="fl-menu" hidden><button class="opt" data-m="speed">Animation speed: <b>1×</b></button><button class="opt" data-m="graphics" hidden></button><button class="opt" data-m="help">How to play</button><button class="opt" data-m="again">Start again</button><button class="opt" data-m="leave">Leave mission</button></div>`;
  document.body.append(root);
  const $ = <E extends HTMLElement>(q: string) => root.querySelector<E>(q)!;
  const logEl = $('.fl-log'), menu = $('.fl-menu'), bannerEl = $('.fl-banner'), card = $('.xcard'), team = $('.xteam'), overEl = $('.xover');
  let goal: Goal = war?.goal ?? 'sabotage', squad = SQUAD.slice(0, SQUAD_SIZE).map((x) => x.cls);
  const flyers = war?.flyers.length ? war.flyers : FLYERS;
  let s: GroundState, place: GroundMap, picking = false, ringOpen = false, scene: GroundScene | undefined, live = true, busy = true, run = 0, speed = 1;
  let sel: string | null = null, mode: Mode = { kind: 'idle' }, ways = new Map<number, Way>();
  /** The modifiers behind the chance to hit are open. */
  let whyOpen = false;
  /** The player's own shot is playing: nothing comes back over the view until it is done. */
  let quiet = false;
  /** Enemies on the view just now. */
  let shown = new Set<string>();

  const ring = new Radial(root, (id) => aim(id), () => { ringOpen = false; render(); });
  // The menu and the log open over the ring.
  root.append(logEl, menu, overEl);
  // Tell the view what the bars cover, so that it can frame a shot clear of them.
  const measure = () => { if (scene && !root.classList.contains('quiet')) scene.bars = { top: $('.fl-hud').getBoundingClientRect().bottom, bottom: root.clientHeight - $('.xbar').getBoundingClientRect().top }; };
  const sizes = new ResizeObserver(measure);
  for (const el of [root, $('.fl-hud'), $('.xbar')]) sizes.observe(el);
  const fine = matchMedia('(pointer: fine)').matches;
  const last = (u: Unit) => u.name.split(' ').at(-1)!;
  const who = (u: Unit) => `<span class="${u.side}c">${u.side === 'p1' ? last(u) : u.name}</span>`;
  const log = (h: string, strong = false) => { const d = document.createElement('div'); d.innerHTML = h; if (strong) d.className = 'hl'; logEl.append(d); logEl.scrollTop = logEl.scrollHeight; };
  let bannerT = 0;
  const banner = (t: string, k = '', ms = 1500) => { bannerEl.textContent = t; bannerEl.className = `fl-banner show ${k}`; clearTimeout(bannerT); bannerT = window.setTimeout(() => { bannerEl.className = 'fl-banner'; }, ms / speed); };
  const pips = (u: Unit) => `<span class="xhp${u.maxHp > 12 ? ' many' : ''}">${'<i></i>'.repeat(u.hp)}${'<i class="x"></i>'.repeat(Math.max(0, u.maxHp - u.hp))}</span>`;

  /** Bring the view in line with these units, as they stood at some moment. */
  function draw(units: Unit[]) {
    const now = { ...s, units }, mine = up(now, 'p1');
    shown = new Set(units.filter((u) => u.side === 'p2' && mine.some((m) => sees(now, m, u))).map((u) => u.id));
    scene!.sync(units, (u) => {
      const cover = Math.max(...faces(now, u)), on = u.side === 'p1' || shown.has(u.id) || (u.status === 'dead' && fallen.has(u.id));
      const marks = `${u.overwatch ? '<em>◉</em>' : ''}${u.hunkered || u.low ? '<em>⛊</em>' : ''}${u.suppressedBy ? '<em class="bad">≋</em>' : ''}${u.stopped ? '<em class="bad">⤓</em>' : ''}${u.side === 'p2' && !u.awake ? '<em>?</em>' : ''}`;
      return { shown: on, cover: faces(now, u), pose: u.hunkered || u.low || u.stopped || u.suppressedBy || cover === 1 ? 'kneel' : 'ready', cls: `${u.id === sel ? 'sel' : ''} ${u.status}`,
        html: u.status === 'down' ? `<b>${last(u)}</b><em class="bad">${u.bleed > 1 ? 'down' : 'down: last turn'}</em>` : `<b>${u.side === 'p1' ? last(u) : u.name}</b>${pips(u)}${marks}` };
    });
    scene!.setFog(vision(now, 'p1'));
  }
  /** The units after taking damage that the event tells of (its own snapshot is from just before). */
  const hurt = (units: Unit[], hits: { id: string; damage: number }[]) => units.map((u) => { const h = hits.find((x) => x.id === u.id); return h ? { ...u, hp: Math.max(0, u.hp - h.damage) } : u; });
  /** Enemies seen to fall: their bodies stay in view. */
  const fallen = new Set<string>();

  async function present(e: GroundEvent) {
    const v = scene!, u = (id: string) => e.units.find((x) => x.id === id)!, at = (id: string) => shown.has(id) || u(id).side === 'p1';
    switch (e.type) {
      case 'turn': draw(e.units); if (e.side === 'p2') { banner('ENEMY TURN', 'hull'); await v.tween(500); } else { banner(`ROUND ${e.round} · YOUR TURN`, 'round'); log(`<b>Round ${e.round}</b>`, true); } break;
      case 'move': {
        const now = { ...s, units: e.units }, mine = up(now, 'p1'), x = u(e.id), seen = e.path.map((t) => x.side === 'p1' || mine.some((m) => sees(now, m, t)));
        if (x.side === 'p2' && seen.some(Boolean)) await v.look(e.path[seen.indexOf(true)], { ms: 300 });
        await v.move(e.id, e.path, seen, e.scamper || x.side === 'p2');
        draw(e.units);
        break;
      }
      case 'spotted': {
        draw(e.units);
        const first = u(e.ids[0]);
        banner(`${e.ids.length} ${e.ids.length > 1 ? 'ENEMIES' : 'ENEMY'} SPOTTED`, 'hull'); log(`${who(u(e.by))} finds ${e.ids.map((i) => who(u(i))).join(', ')}.`, true);
        await v.look(first); v.alert(e.ids); await v.tween(650);
        break;
      }
      case 'shot': {
        const a = u(e.id), b = u(e.target);
        if (at(e.id)) await v.shoulder(e.id, e.target, undefined, e.from); else await v.look(b);
        if (e.how === 'overwatch') { banner('OVERWATCH', 'round', 900); await v.tween(200); }
        if (e.how === 'cover') { banner('COVERING FIRE', 'round', 1100); await v.tween(250); }
        if (e.how === 'finish') { banner('FINISHING SHOT', 'round', 1100); await v.tween(250); }
        if (e.how === 'melee') await v.strikeAt(e.id, e.target, e.hit); else await v.fire(e.id, e.target, e.hit, e.crit, e.how === 'sidearm' ? 'pistol' : CLASSES[a.cls].weapon.kind, e);
        v.float(e.target, e.hit ? `${e.crit ? 'CRIT ' : ''}−${e.damage}` : 'MISS', e.hit ? (e.crit ? 'crit' : 'hit') : 'miss');
        if (e.hit) draw(hurt(e.units, [{ id: e.target, damage: e.damage }]));
        log(`${at(e.id) ? who(a) : 'Someone unseen'} ${e.how === 'overwatch' ? 'reacts at' : e.how === 'cover' ? 'gives covering fire at' : e.how === 'finish' ? 'finishes off' : e.how === 'melee' ? 'strikes at' : 'fires at'} ${who(b)} (${e.chance}%): ${e.hit ? `<b>${e.crit ? 'critical, ' : ''}${e.damage} damage</b>` : 'miss'}.`);
        await v.tween(650);
        break;
      }
      case 'called': { draw(e.units); v.marked(s.incoming.map((x) => x.at)); banner('AIR STRIKE CALLED', 'round', 1300); log(`${who(u(e.id))} calls an air strike. It lands when your turn ends.`, true); await v.signal(e.id); break; }
      case 'blast': {
        if (e.how === 'strike') {
          await v.look(e.at, { ms: 450, dist: 30 });
          banner(`${flyers[0].name.toUpperCase()}: COMING IN HOT`, 'round', 2200);
          await v.strike(e.at, flyers.map((f) => f.hull), e.broken);
        } else { await v.look(e.at, { ms: 350 }); await v.blast(e.id, e.at, e.how, BLAST[e.how].radius, e.broken); }
        for (const h of e.hits) v.float(h.id, `−${h.damage}`, 'hit');
        draw(hurt(e.units, e.hits));
        log(`${e.how === 'strike' ? `<b>Air strike</b> (${flyers.map((f) => f.name).join(', ')})` : `${who(u(e.id))}: ${e.how}`}. ${e.hits.map((h) => `${who(u(h.id))} −${h.damage}`).join(', ') || 'Nobody hit'}${e.broken.length ? '; cover destroyed' : ''}.`);
        await v.tween(500);
        break;
      }
      case 'fell': {
        const x = u(e.id); if (at(e.id)) fallen.add(e.id);
        draw(e.units);
        if (x.side === 'p1') { banner(e.dead ? `${last(x).toUpperCase()} IS DEAD` : `${last(x).toUpperCase()} IS DOWN`, 'destroyed', 2200); await v.tween(700); }
        log(`<b>${who(x)} ${x.side === 'p2' ? 'is killed' : e.dead ? 'is dead' : 'is down: revive them before your turn ends'}.</b>`, true);
        await v.tween(400);
        break;
      }
      case 'stopped': { draw(e.units); const x = u(e.id); v.float(e.id, 'STOPPED', x.side === 'p2' ? 'good' : 'hit'); log(`<b>${who(x)} is stopped, and dives for cover.</b>`); await v.tween(250); break; }
      case 'healed': { const x = u(e.target); await v.heal(e.id, e.target); draw(e.units); v.float(e.target, e.revived ? 'REVIVED' : `${x.hp} HP`, 'good'); log(`${who(u(e.id))} ${e.revived ? 'revives' : 'treats'} ${who(x)}.`); await v.tween(120); break; }
      case 'did': {
        // Only what can be seen takes time, or shows at all.
        if (!at(e.id)) { draw(e.units); break; }
        if (e.what === 'suppress') await v.shoulder(e.id, e.target!);
        if (e.what === 'evac') { v.float(e.id, 'OUT', 'good'); log(`${who(u(e.id))} gets out${e.target ? ` with ${who(u(e.target))}` : ''}.`); }
        else { v.float(e.id, ITEMS[e.what].name.toUpperCase(), 'good'); log(`${who(u(e.id))}: ${ITEMS[e.what].name.toLowerCase()}${e.target ? ` ${who(u(e.target))}` : ''}.`); }
        if (e.what === 'suppress') await v.suppress(e.id, e.target!);
        else if (e.what === 'carry') await v.lift(e.id, e.target!);
        else if (e.what === 'evac') await v.leave(e.id);
        else if (e.what === 'overwatch' || e.what === 'rungun') await v.signal(e.id);
        draw(e.units);
        await v.tween(e.what === 'hunker' ? 450 : 80);
        break;
      }
      case 'perk': { draw(e.units); v.float(e.id, `${PERKS[e.what].name.toUpperCase()} · +1 ACTION`, 'good'); log(`${who(u(e.id))}: ${PERKS[e.what].name.toLowerCase()}, one more action.`); await v.look(u(e.id), { ms: 300 }); await v.signal(e.id); await v.tween(300); break; }
      case 'bleeding': { const x = u(e.id); draw(e.units); log(`${who(x)} is down, and must be revived next turn.`); break; }
      case 'planted': await v.plant(e.id); draw(e.units); if (s.goal === 'capital') { v.hold(HOLD); banner(`COMMAND CENTER TAKEN · HOLD IT ${HOLD} ROUNDS`, 'round', 2600); log(`<b>The command center is ours. Keep someone within ${HOLD_REACH} tiles of it for ${HOLD} rounds.</b>`, true); await v.tween(1100); break; } v.goals(true); banner(`CHARGE SET · ${FUSE} ROUNDS TO GET OUT`, 'destroyed', 2600); log('<b>The charge is set. Get everyone to the way out.</b>', true); await v.look(s.map.evac[4], { ms: 900 }); await v.tween(1100); break;
      case 'reinforced': draw(e.units); banner('MORE ENEMIES ARRIVE', 'hull', 1800); log('<b>More enemies have arrived.</b>', true); await v.tween(900); break;
      case 'warned': if (e.what === 'blowing') log(`The reactor blows in ${e.rounds}.`, true); if (e.what === 'holding') { v.hold(e.rounds); log(`Hold the command center: ${e.rounds} more.`, true); } break;
      case 'holdLost': v.hold(null); banner('COMMAND CENTER LOST', 'hull', 2000); log('<b>Nobody was left to hold the command center. Take it again.</b>', true); await v.tween(900); break;
      case 'over': draw(e.units); break;
    }
  }
  async function play(c: GroundCommand) {
    if (busy || !scene) return;
    const mine = run, actor = 'unit' in c ? c.unit : null;
    busy = true; quiet = mode.kind === 'target'; mode = { kind: 'idle' }; scene.showReach([]); scene.showPath(null); render();
    const step = async (c: GroundCommand) => { s = applyGround(s, c); for (const e of s.log) { await present(e); if (!live || mine !== run) return false; } return true; };
    if (!await step(c)) return;
    while (!s.over && s.turn === 'p2') if (!await step(groundDecide(s))) return;
    draw(s.units);
    if (s.over) { busy = false; return finish(); }
    // Stay with the soldier the player chose, even when they are done: only the player moves on to another.
    busy = false;
    if (actor && ['shoot', 'sidearm', 'melee', 'grenade', 'rocket', 'strike'].includes(c.type)) await scene.back();
    if (!live || mine !== run || busy) return;
    if (!actor) { pick(sel, true, false); return; }
    if (unitOf(s, actor).status !== 'up') { sel = null; scene.picked = null; draw(s.units); return render(); }
    pick(actor, unitOf(s, actor).ap > 0 && (c.type !== 'move' || !roomFor(actor)));
  }
  /** Whether the ring fits around a soldier where they stand on the screen, or the camera should go to them. */
  const ringBox = () => ({ left: 6, top: $('.fl-hud').getBoundingClientRect().bottom + 6, right: root.clientWidth - 6, bottom: team.getBoundingClientRect().top - 6 });
  function roomFor(id: string) { const p = scene!.screen(id, 1), b = ringBox(); if (!p) return false; const c = ringCentre(p, b); return Math.hypot(c.x - p.x, c.y - p.y) < 12; }

  // ---- choosing ----
  const me = () => { const u = sel ? unitOf(s, sel) : null; return u?.status === 'up' ? u : null; };
  function pick(id: string | null, look = true, open = true) {
    if (busy || !scene) return;
    sel = id && unitOf(s, id).status === 'up' ? id : up(s, 'p1')[0]?.id ?? null;
    mode = { kind: 'idle' };
    const u = me();
    // A spent soldier has nothing to offer, unless the team can leave.
    ringOpen = open && !!u && (u.ap > 0 || !blocked(s, u, 'evac'));
    scene.picked = sel;
    draw(s.units);
    if (u && look) void scene.look(u);
    render();
  }
  /** A tap on a soldier or their button: the one already chosen opens and closes their ring. */
  function tapSoldier(id: string) {
    if (busy || !scene) return;
    if (id !== sel) return pick(id);
    if (mode.kind !== 'idle') return cancel();
    ringOpen = !ringOpen;
    render();
  }
  function aim(what: AbilityId | 'move') {
    const u = me();
    if (busy || !u) return;
    if (what === 'move') { if (u.ap < 1) return; leaveAim(); mode = { kind: 'walk', to: null }; }
    else if (blocked(s, u, what)) return;
    else if (THROWN.includes(what)) { leaveAim(); mode = { kind: 'throw', what: what as Thrown, at: null }; }
    else if (AIMED.includes(what)) {
      const list = targetsOf(s, u, what as Aimed);
      if (!list.length) return;
      return target(what as Aimed, best(u, what as Aimed, list).id);
    } else if (what === 'evac') {
      const left = s.units.filter((x) => x.side === 'p1' && x.status === 'down' && !atExit(s, x)).map(last);
      return void ask(`Leave without ${left.join(' and ')}? They will be lost.`, 'Leave now').then((yes) => { if (yes && live) void play({ type: 'evac', unit: u.id }); });
    } else return void play({ type: what, unit: u.id } as GroundCommand);
    render();
  }
  /** Come back from over the soldier's shoulder, if the view went there. */
  const leaveAim = () => { if (mode.kind === 'target') void scene!.back(); };
  const odds = (u: Unit, t: Unit, what: Aimed) => shotAt(s, u, t, { how: what === 'sidearm' || what === 'melee' ? what : 'shot' });
  const best = (u: Unit, what: Aimed, list: Unit[]) => (what === 'heal' || what === 'revive' ? list.slice().sort((a, b) => a.hp - b.hp)[0] : what === 'carry' ? list[0] : list.slice().sort((a, b) => odds(u, b, what)!.chance - odds(u, a, what)!.chance)[0]);
  function target(what: Aimed, id: string) { mode = { kind: 'target', what, id }; render(); if (!FRIENDLY.includes(what)) { const way = line(s, me()!, unitOf(s, id))?.from; void scene!.shoulder(sel!, id, undefined, way); void scene!.face(sel!, id, way); } }
  /** Back a step: from aiming or choosing a tile to the ring, and from the ring to nothing. */
  function cancel() {
    if (mode.kind === 'idle') ringOpen = false;
    else { leaveAim(); mode = { kind: 'idle' }; ringOpen = true; }
    render();
  }
  function confirm() {
    const u = me();
    if (!u || busy) return;
    if (mode.kind === 'target') void play({ type: mode.what, unit: u.id, target: mode.id });
    else if (mode.kind === 'throw' && mode.at && lands(u, mode.at, mode.what)) void play({ type: mode.what, unit: u.id, at: mode.at });
    else if (mode.kind === 'walk' && mode.to) void play({ type: 'move', unit: u.id, to: mode.to });
  }
  const lands = (u: Unit, at: Tile, what: Thrown) => (what === 'strike' ? canMark(s, u, at) : canThrow(s, u, at, what));
  const showArea = (at: Tile | null, what: Thrown, ok = true) => (what === 'strike' ? scene!.showStrike(at, ok) : scene!.showBlast(at, BLAST[what].radius, ok));
  const grade = (chance: number) => (chance >= 65 ? 'good' : chance >= 40 ? 'fair' : 'poor');
  /** What waits on a tile: the way there, its cover, and who would see or flank a soldier on it. */
  function preview(t: Tile | null) {
    const u = me(), w = t ? ways.get(key(t)) : undefined;
    if (!u || !t || !canStop(w)) { scene!.showPath(null); return null; }
    const foes = up(s, 'p2').filter((f) => f.awake && shown.has(f.id) && sees(s, f, t)), flank = foes.filter((f) => !coverFrom(s, t, f)).length;
    scene!.showPath(route(ways, t), faces(s, t), Math.ceil(w.cost / stride(u)), flank > 0);
    const used = Math.ceil(w.cost / stride(u)), shots = up(s, 'p2').filter((f) => shown.has(f.id)).map((f) => ({ f, o: shotFrom(s, u, t, f, used) }));
    scene!.showChances(shots.map(({ f, o }) => ({ id: f.id, text: o ? `${o.chance}%` : 'No shot', grade: !o ? 'none' : `${grade(o.chance)}${o.now ? '' : ' later'}` })));
    return { used, high: lift(s, t) === 1, cover: Math.max(...faces(s, t)), foes: foes.length, flank, shots: shots.flatMap(({ f, o }) => (o ? [{ f, o }] : [])).sort((a, b) => b.o.chance - a.o.chance), known: shots.length };
  }
  /** The same in words, for the card: it covers enemies off the screen too. */
  function about(p: ReturnType<typeof preview>) {
    if (!p) return '<p>Tap where to go.</p>';
    const cover = `<p><b>${['No cover', 'Half cover', 'Full cover'][p.cover]}</b>${p.high ? ` · <b class="xhigh">High ground: +${HIGH_GROUND}% to hit those below</b>` : ''}${p.foes ? ` · ${p.flank ? `<b class="xbad">flanked by ${p.flank}</b>` : `covered from ${p.foes === 1 ? 'the enemy' : `all ${p.foes}`} in sight`}` : ''}</p>`;
    if (!p.known) return cover;
    if (!p.shots.length) return `${cover}<p><small>No shot from here.</small></p>`;
    const more = p.shots.length - 3, later = !p.shots.some((x) => x.o.now);
    return `${cover}<p>Hit: ${p.shots.slice(0, 3).map(({ f, o }) => `${who(f)} <b>${o.chance}%</b>${o.how === 'sidearm' ? ' (sidearm)' : !o.now && !later ? ' (next turn)' : ''}`).join(' · ')}${more > 0 ? ` · ${more} more` : ''}${later ? ' <small>(next turn: too few actions left)</small>' : ''}</p>`;
  }

  function render() {
    if (!scene) return;
    const u = me(), own = s.units.filter((x) => x.side === 'p1');
    root.classList.toggle('busy', busy);
    // While something is being aimed, its bar takes the squad's place.
    root.classList.toggle('aiming', !busy && !!u && mode.kind !== 'idle');
    root.classList.toggle('shooting', busy ? quiet : mode.kind === 'target' && !FRIENDLY.includes(mode.what));
    root.classList.toggle('quiet', busy && quiet);
    $('.fl-round').textContent = `Round ${s.round}`;
    const land = landing(s), safe = (x: Unit) => atExit(s, x.status === 'carried' ? own.find((y) => y.carrying === x.id) ?? x : x), there = own.filter((x) => x.status === 'out' || (x.status !== 'dead' && safe(x)));
    $('.xgoaltext').innerHTML = s.goal === 'capital' ? (s.fuse !== null ? (holding(s) ? `<b class="xgood">Hold the command center: ${s.fuse}</b>` : '<b class="xbad">Get back to the command center</b>') : `Take the command center${land > 0 && land <= 3 ? ` · <b class="xbad">enemies arrive in ${land}</b>` : ''}`)
      : s.fuse !== null ? `<b class="xbad">Reactor blows in ${s.fuse}</b> · ${there.length} of ${own.filter((x) => x.status !== 'dead').length} at the way out` : `Set a charge on the reactor${land > 0 && land <= 3 ? ` · <b class="xbad">enemies arrive in ${land}</b>` : ''}`;
    team.innerHTML = own.map((x, i) => `<button data-u="${x.id}" class="${x.id === sel ? 'on' : ''} ${x.status} ${x.status === 'up' && !x.ap ? 'spent' : ''}" ${x.status === 'up' ? '' : 'disabled'} title="${[`${CLASSES[x.cls].name}: ${CLASSES[x.cls].blurb}`, ...x.perks.map((p) => `${PERKS[p].name}: ${PERKS[p].about}`)].join('\n')}">${soldierFace(x, 38, x.status === 'dead' ? 'lost' : x.hp ? undefined : 'injured')}<b>${last(x)}</b><small>${x.status === 'up' ? (leaving(s) && there.includes(x) ? 'At the exit' : CLASSES[x.cls].name) : { down: 'Revive now', dead: 'Dead', carried: 'Carried', out: 'Got out' }[x.status]}</small>${pips(x)}<span class="xap">${'<i></i>'.repeat(x.status === 'up' ? x.ap : 0)}</span><kbd>${i + 1}</kbd></button>`).join('')
      + `<button class="xend" data-end ${up(s, 'p1').some((x) => x.ap > 0) ? '' : 'data-ready'}><b>End turn</b></button>`;
    team.querySelectorAll<HTMLButtonElement>('[data-u]').forEach((b) => { b.onclick = () => tapSoldier(b.dataset.u!); });
    team.querySelector<HTMLButtonElement>('[data-end]')!.onclick = () => void play({ type: 'endTurn' });
    scene.select(busy ? null : sel);
    if (busy || !u) { root.classList.remove('ringing'); ring.show(null, false); card.hidden = true; scene.choices = new Set(); return; }

    // Where they can go, outlined only while choosing where to
    const step = stride(u);
    ways = u.ap ? walk(s, u, step * u.ap) : new Map();
    const free = [...ways.values()].filter(canStop);
    if (mode.kind === 'walk') scene.showReach(Array.from({ length: u.ap }, (_, i) => free.filter((w) => Math.ceil(w.cost / step) === i + 1).map((w) => w.t)));
    else scene.showReach([]);

    ring.show(mode.kind === 'idle' && ringOpen ? ringItems(s, u) : null, fine);
    root.classList.toggle('ringing', mode.kind === 'idle' && ringOpen);
    drawCard(u);
    follow();
  }
  /** The ring keeps to its soldier as the camera moves, clear of the bars above and below. */
  function follow() {
    if (!scene || !sel || busy || mode.kind !== 'idle' || !ringOpen) { scene?.clearTags(null); return ring.follow(null, { left: 0, top: 0, right: 0, bottom: 0 }); }
    ring.follow(scene.screen(sel, 1), ringBox());
    scene.clearTags(ring.el.hidden ? null : ring.centre, OUT);
  }
  function drawCard(u: Unit) {
    let html = '', go = '', off = false, steps = '', shot = '', why = '';
    // Not the soldier already chosen: a tap on the tile behind them would land on their body.
    scene!.choices = new Set(up(s, 'p1').filter((x) => x !== u).map((x) => x.id));
    if (mode.kind === 'idle') {
      // Tapping them again opens and closes the ring; tapping an enemy in range aims at it.
      scene!.showPath(null);
      scene!.choices.add(u.id);
      for (const t of blocked(s, u, 'shoot') ? [] : targetsOf(s, u, 'shoot')) scene!.choices.add(t.id);
    } else if (mode.kind === 'walk') {
      for (const t of blocked(s, u, 'shoot') ? [] : targetsOf(s, u, 'shoot')) scene!.choices.add(t.id);
      const p = preview(mode.to);
      html = `<div class="xinfo">${about(p)}</div>`;
      if (p) go = p.used > 1 ? `Move (${p.used} actions)` : 'Move (1 action)';
      else html += `<p class="xkey">${Array.from({ length: u.ap }, (_, i) => `<span data-n="${i + 1}">${i + 1} ${i ? 'actions' : 'action'}</span>`).join('')}</p>`;
    } else if (mode.kind === 'throw') {
      const { at, what } = mode, ok = !!at && lands(u, at, what), hit = at ? (what === 'strike' ? inStrike(s, at) : inBlast(s, at, what)).filter((x) => x.side === 'p1' || shown.has(x.id)) : [], own = hit.filter((x) => x.side === 'p1');
      scene!.choices = new Set();
      showArea(at, what, ok);
      html = at ? (ok ? `<p><b>${what === 'strike' ? STRIKE.damage : BLAST[what].damage} damage</b> to ${hit.length ? hit.map(who).join(', ') : 'nobody in sight'}. Breaks soft cover.${what === 'strike' ? ' Lands when your turn ends.' : ''}${own.length ? ' <b class="xbad">That includes your own.</b>' : ''}</p>` : '<p class="xbad">Out of range or sight.</p>') : `<p>Tap where the ${what === 'strike' ? 'fighters should hit' : `${what} should land`}.</p>`;
      go = what === 'strike' ? 'Call it in' : what === 'rocket' ? 'Launch' : 'Throw'; off = !ok;
    } else {
      const { what, id } = mode, t = unitOf(s, id), all = targetsOf(s, u, what);
      scene!.showPath(null);
      scene!.choices = new Set(all.map((x) => x.id));
      const many = FRIENDLY.includes(what) ? 'patient' : 'target', nth = all.length > 1 ? `${all.findIndex((x) => x.id === id) + 1} of ${all.length}` : '', of = nth && ` <small>${nth}</small>`;
      if (nth) steps = `<button class="opt xstep" data-prev aria-label="Previous ${many}">${icon('prev')}</button><button class="opt xstep" data-next aria-label="Next ${many}">${icon('next')}</button>`;
      if (what === 'heal') { html = `<p>${who(t)} gets <b>${Math.min(healOf(u), t.maxHp - t.hp)} health</b> back (${t.hp} of ${t.maxHp} now).${of}</p>`; go = 'Use'; }
      else if (what === 'revive') { html = `<p>Get ${who(t)} up again with ${Math.ceil(t.maxHp / 2)} health. ${u.perks.includes('rally') ? 'They get two actions right away.' : 'They get one action right away.'} Until your next turn they are ${-LOW}% harder to hit.${of}</p>`; go = 'Revive'; }
      else if (what === 'carry') { html = `<p>Carry ${who(t)}: moves slower, and can't fire.${of}</p>`; go = 'Pick up'; }
      else {
        const o = odds(u, t, what)!, n = costOf(u, what);
        if (what === 'suppress') { html = `<p>Pin ${who(t)}: −30 aim, and a shot at them if they move.${of}</p>`; scene!.showChances([{ id, text: '', grade: '', on: true }]); }
        else {
          scene!.showChances(all.map((x) => { const c = odds(u, x, what)!.chance; return { id: x.id, text: `${c}%`, grade: grade(c), on: x.id === id }; }));
          html = `<p><b>${who(t)}</b> ${pips(t)}</p><p><small>${what === 'melee' ? 'Cover is no help' : o.cover ? `${o.cover === 2 ? 'Full' : 'Half'} cover` : t.awake ? '<b class="xgood">Flanked</b>' : '<b class="xgood">Unaware</b>'}${nth && ` · ${nth}`}</small></p>`;
          why = o.why.map(([k, n]) => `<span>${k} <b>${n > 0 ? '+' : '−'}${Math.abs(n)}</b></span>`).join('');
          shot = `<button class="xodds" data-why aria-expanded="${whyOpen}" aria-controls="xwhy" title="What makes up the chance to hit"><span><b>${o.chance}%</b>to hit</span><span><b>${o.min}–${o.max}</b>damage</span><span><b>${o.crit}%</b>critical</span></button>`;
        }
        go = `${what === 'suppress' ? 'Suppress' : what === 'melee' ? 'Strike' : 'Fire'} <small>${n} ${n > 1 ? 'actions' : 'action'}</small>`;
      }
    }
    card.hidden = !html;
    if (!html) return;
    card.classList.toggle('one', !go);
    card.innerHTML = `<div class="xsay">${html}</div>${shot}${steps}<button class="opt" data-no>Back</button>${go ? `<button class="go" data-go ${off ? 'disabled' : ''}>${go}</button>` : ''}${why ? `<div class="xwhy" id="xwhy" ${whyOpen ? '' : 'hidden'}>${why}</div>` : ''}`;
    const on = (q: string, f: () => void) => { const b = card.querySelector<HTMLButtonElement>(q); if (b) b.onclick = f; };
    on('[data-no]', cancel); on('[data-go]', confirm); on('[data-prev]', () => cycle(-1)); on('[data-next]', () => cycle(1));
    on('[data-why]', () => { whyOpen = !whyOpen; card.querySelector<HTMLElement>('#xwhy')!.hidden = !whyOpen; card.querySelector('[data-why]')!.setAttribute('aria-expanded', String(whyOpen)); });
  }
  function cycle(by = 1) {
    const u = me();
    if (!u) return;
    if (mode.kind === 'target') { const all = targetsOf(s, u, mode.what), i = all.findIndex((x) => x.id === (mode as { id: string }).id); target(mode.what, all[(i + by + all.length) % all.length].id); }
    else { const r = up(s, 'p1').filter((x) => x.ap > 0), i = r.findIndex((x) => x.id === sel); if (r.length) pick(r[(i + by + r.length) % r.length].id); }
  }

  // ---- start, help and the end ----
  const help = () => `<h2>${GOALS[goal].name}</h2><p>${goal === 'capital' ? `Four soldiers. Stand next to the command console and take it, then keep someone within ${HOLD_REACH} tiles of it for ${HOLD} rounds. They counterattack at once. ` : 'Four soldiers. Find the reactor, stand next to it and set a charge, then get everyone to the way out within ' + FUSE + ' rounds. The mission ends when the last of them is there. '}More enemies arrive from round ${LANDINGS}, then every ${EVERY} rounds.</p>
    <ul><li><b>Tap a soldier</b> for their ring of choices; tap again to close it. Press and slide to a choice, or just tap it.</li>
    <li><b>Three actions each,</b> in any order. Moving into the blue area costs one, yellow two and violet three. Most guns cost one action and can fire again and again. The long rifle and the repeater cost two, but hit far more often.</li>
    <li><b>Cover is life.</b> Low cover makes you 25% harder to hit, high cover 45%, but only from the side it faces. From any other side, or in the open, you are <b>flanked</b>: easier to hit, and critical hits are likely.</li>
    <li><b>Take the high ground.</b> Ladders lead up to some roofs (gold on the small maps), and climbing one takes as long as two steps. From up there you see over walls, hit anyone below ${HIGH_GROUND}% more often, and the roof's edge is half cover against them. Nobody can jump down: the ladders are the only way.</li>
    <li><b>Up close,</b> the long rifle and the repeater are clumsy and often miss. Right beside an enemy, anyone can strike hand to hand: one action, and cover is no help against it.</li>
    <li><b>Overwatch</b> fires at the first enemy who moves. A hit ends their turn and sends them diving for cover, and anyone else on overwatch waits for the next one. The same goes for you.</li><li><b>Explosives never miss,</b> and destroy soft cover.</li>
    <li><b>A downed soldier</b> must be revived before your next turn ends. Anyone beside them can do it, and they get up with half their health and one action, enough to reach cover. Until your next turn they are ${-LOW}% harder to hit. ${MAX_DOWNS} times down without a stay in the hospital is death.</li>
    <li><b>Air strikes</b> need a comms specialist, and fighters who hold the skies. They mark a 3 by 3 area, and it is hit when your turn ends. Nobody is hit inside a station.</li>
    <li><b>Stim packs</b> give health back. The medic carries three, the assault one. Everyone has one grenade.</li>
    <li><b>Special abilities</b> work by themselves:<ul>${SQUAD.flatMap((t) => CLASSES[t.cls].perks.map((p) => `<li><b>${PERKS[p].name}</b> (${CLASSES[t.cls].name.toLowerCase()}): ${PERKS[p].about}</li>`)).join('')}</ul></li></ul>`;
  function sheet(html: string, buttons: [string, () => void][]) {
    overEl.hidden = false;
    overEl.innerHTML = `<div>${html}<div class="xgo">${buttons.map(([t], i) => `<button class="${i === buttons.length - 1 ? 'go' : 'opt'}">${t}</button>`).join('')}</div></div>`;
    overEl.querySelectorAll<HTMLButtonElement>('.xgo button').forEach((b, i) => { b.onclick = () => { overEl.hidden = true; buttons[i][1](); }; });
  }
  /** Today's ground at each place: what is shown is what will be fought over. */
  let grounds: GroundMap[] = [];
  const fresh = (id: string) => makeMap(id, (Math.random() * 2 ** 31) | 0);
  /** Where to fight. */
  function places(keep = false) {
    picking = true;
    if (!keep) grounds = MAPS.map((m) => fresh(m.id));
    overEl.hidden = false;
    const full = squad.length === SQUAD_SIZE;
    overEl.innerHTML = `<div><h2>Ground mission</h2><div class="xpick">${(Object.keys(GOALS) as Goal[]).map((g) => `<button data-goal="${g}" aria-pressed="${g === goal}"><b>${GOALS[g].name}</b><small>${GOALS[g].about}</small></button>`).join('')}</div>
      <h3>Your squad <small>${squad.length} of ${SQUAD_SIZE}${full ? (squad.includes('comms') ? ' · two air strikes to call' : ' · no air strikes without a comms specialist') : ': choose who goes'}</small></h3><div class="xpick xsquad">${SQUAD.map((x) => `<button data-cls="${x.cls}" aria-pressed="${squad.includes(x.cls)}">${soldierFace(x, 38)}<span><b>${CLASSES[x.cls].name}</b><small>${CLASSES[x.cls].blurb}</small></span></button>`).join('')}</div>
      <h3>Choose the ground to start <small>never the same twice</small><button class="opt mini" data-fresh>New layouts</button></h3><div class="xmaps">${grounds.map((m) => `<button data-map="${m.id}" ${full ? '' : 'disabled'}>${sketch(m)}<span><b>${m.name}</b><small>${m.blurb}</small></span></button>`).join('')}<button data-map="random" ${full ? '' : 'disabled'}>${icon('random')}<span><b>Anywhere</b><small>One of these, picked at random.</small></span></button></div><div class="xgo"><button class="opt" data-back>Main menu</button></div></div>`;
    const again = () => { const box = overEl.firstElementChild!, at = box.scrollTop; places(true); overEl.firstElementChild!.scrollTop = at; };
    overEl.querySelector<HTMLButtonElement>('[data-fresh]')!.onclick = () => { grounds = MAPS.map((m) => fresh(m.id)); again(); };
    overEl.querySelectorAll<HTMLButtonElement>('[data-goal]').forEach((b) => { b.onclick = () => { goal = b.dataset.goal as Goal; again(); }; });
    // Whoever is chosen past the fourth takes the place of the one chosen longest ago.
    overEl.querySelectorAll<HTMLButtonElement>('[data-cls]').forEach((b) => { b.onclick = () => { const c = b.dataset.cls as Unit['cls']; squad = squad.includes(c) ? squad.filter((x) => x !== c) : [...squad, c].slice(-SQUAD_SIZE); again(); }; });
    overEl.querySelectorAll<HTMLButtonElement>('[data-map]').forEach((b) => { b.onclick = () => begin(grounds.find((m) => m.id === b.dataset.map) ?? grounds[Math.floor(Math.random() * grounds.length)]); });
    overEl.querySelector<HTMLButtonElement>('[data-back]')!.onclick = leave;
  }
  function finish() {
    render();
    const o = s.over!, own = s.units.filter((u) => u.side === 'p1');
    sheet(`<h2>${o.won ? 'Mission complete' : 'Mission failed'}</h2><p>${o.why}</p><ul class="xroll">${own.map((u) => `<li class="${u.status}">${soldierFace(u, 40, u.status === 'dead' ? 'lost' : u.hp ? undefined : 'injured')}<b>${u.name}</b> <small>${CLASSES[u.cls].name}</small><span>${u.status === 'out' ? (u.hp ? 'Got out' : 'Carried out') : u.status === 'dead' ? 'Lost' : u.status === 'up' ? 'Safe' : 'Wounded'} · ${u.kills} ${u.kills === 1 ? 'kill' : 'kills'}</span></li>`).join('')}</ul><p>${s.units.filter((u) => u.side === 'p2' && u.status === 'dead').length} enemies killed in ${s.round} rounds.</p>`, war ? [['Continue', leave]] : [['Main menu', leave], ['Another place', () => places()], ['Fight again', () => begin(fresh(place.id))]]);
  }
  let detail = graphics();
  /** Build the view of the battle as it stands. */
  function stage() {
    const was = scene, pieces = s.pieces;
    was?.dispose();
    $('.fl-view').replaceChildren();
    scene = new GroundScene($('.fl-view'), was ? { ...s.map, pieces } : s.map, GOALS[goal].spot, detail);
    if (was) scene.lookFrom(was);
    scene.speed = speed;
    scene.onFrame = follow;
    measure();
    if (import.meta.env.DEV) (window as unknown as { __gr?: unknown }).__gr = { scene, get s() { return s; }, set s(v) { s = v; }, get busy() { return busy; }, get mode() { return mode; }, get ringOpen() { return ringOpen; }, pick, draw: () => draw(s.units) };
    scene.onUnit = (id) => {
      if (busy) return;
      const x = unitOf(s, id);
      if (mode.kind === 'target') { if (mode.id !== id) target(mode.what, id); }
      else if (x.side === 'p2') target('shoot', id); else tapSoldier(id);
    };
    scene.onTile = (t, touch) => {
      const u = me();
      if (busy || !u || !onMap(s, t)) return;
      if (mode.kind === 'throw') { mode = { ...mode, at: t }; render(); return; }
      // With the ring up, a tap on the ground puts it away; on their own tile it brings it back.
      if (mode.kind === 'idle') { if (same(t, u) || ringOpen) tapSoldier(u.id); return; }
      if (mode.kind !== 'walk') return;
      if (same(t, u)) return cancel();
      if (!canStop(ways.get(key(t)))) { if (mode.to) { mode = { kind: 'walk', to: null }; scene!.showPath(null); render(); } return; }
      // A mouse has already shown the way by pointing; a finger shows it first, and a second tap goes.
      if (!touch || (mode.to && same(mode.to, t))) { mode = { kind: 'walk', to: t }; confirm(); } else { mode = { kind: 'walk', to: t }; render(); }
    };
    scene.onHover = (t) => { if (busy || !me()) return; if (mode.kind === 'throw') { if (t && onMap(s, t)) showArea(t, mode.what, lands(me()!, t, mode.what)); else showArea(mode.at, mode.what, !mode.at || lands(me()!, mode.at, mode.what)); } else if (mode.kind === 'walk' && !mode.to) { const p = preview(t), el = card.querySelector('.xinfo'); if (el) el.innerHTML = about(p); } };
    draw(s.units); scene.goals(false); scene.showExit(goal === 'sabotage');
    const g = menu.querySelector<HTMLElement>('[data-m=graphics]')!;
    g.hidden = false; g.innerHTML = `Graphics: <b>${GRAPHICS[detail]}</b>`;
  }
  /** Draw the battle with more or less detail. Nothing else about it changes. */
  async function redraw(d: Detail) {
    const mine = run;
    detail = d; try { localStorage.setItem('xw-ground-graphics', String(d)); } catch { /* storage unavailable */ }
    menu.querySelector('[data-m=graphics]')!.innerHTML = `Graphics: <b>${GRAPHICS[d]}</b>`;
    busy = true;
    await loadDetail(s.map.theme, d).catch(() => banner('COULD NOT LOAD', 'hull'));
    if (!live || mine !== run) return;
    stage(); scene!.marked(s.incoming.map((x) => x.at));
    if (goal === 'capital' && s.fuse !== null) scene!.hold(s.fuse);
    busy = false; render();
  }
  async function begin(map: GroundMap) {
    const mine = ++run; busy = true; place = map; picking = false; ring.show(null, false);
    if (detail) { overEl.hidden = false; overEl.innerHTML = '<div><p>Landing the team…</p></div>'; }
    // If it can't be loaded, the plain view does.
    await loadDetail(map.theme, detail).catch(() => {});
    if (!live || mine !== run) return;
    scene?.dispose(); scene = undefined;
    logEl.replaceChildren(); fallen.clear(); shown.clear();
    s = createGroundGame(war ? { seed: war.seed, map, goal, team: war.team, strikes: war.strikes, extra: war.extra }
      : { seed: (Math.random() * 2 ** 31) | 0, map, goal, team: SQUAD.filter((x) => squad.includes(x.cls)), strikes: squad.includes('comms') && canStrikeHere(map) ? 2 : 0 });
    sel = 'a1'; mode = { kind: 'idle' };
    stage();
    void scene!.look(s.units[0], { dist: 24, ms: 0 });
    busy = false; overEl.hidden = true;
    let read = false; try { read = localStorage.getItem('xw-ground-help') === 'tactics'; } catch { /* storage unavailable */ }
    pick('a1');
    if (!read) sheet(help(), [['Start', () => { try { localStorage.setItem('xw-ground-help', 'tactics'); } catch { /* storage unavailable */ } }]]);
  }
  const keys = (e: KeyboardEvent) => {
    if (!live || !scene || busy || !overEl.hidden || e.metaKey || e.ctrlKey || (e.target as HTMLElement).closest?.('input, select, dialog')) return;
    const n = Number(e.key), own = s.units.filter((u) => u.side === 'p1'), u = me();
    const item = u && !e.altKey ? ringItems(s, u).find((i) => i.key === e.key.toLowerCase()) : undefined;
    if (n >= 1 && n <= own.length) { if (own[n - 1].status === 'up') tapSoldier(own[n - 1].id); }
    else if (e.key === 'Tab') { e.preventDefault(); cycle(e.shiftKey ? -1 : 1); }
    else if (mode.kind === 'target' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) cycle(e.key === 'ArrowLeft' ? -1 : 1);
    else if (e.key === 'Escape') cancel();
    else if (e.key === 'Enter' && !card.hidden) { e.preventDefault(); confirm(); }
    else if (item && !item.why) aim(item.id);
  };
  addEventListener('keydown', keys);
  function leave() { live = false; sizes.disconnect(); run++; removeEventListener('keydown', keys); scene?.dispose(); root.remove(); if (war) war.done(s ? groundReport(s) : { won: false, rounds: 0, soldiers: war.team.map((x) => ({ home: true, kills: 0, downs: x.downs ?? 0 })) }); else back(); }

  if (war) { $('.fl-hud .xgoaltext').before(Object.assign(document.createElement('span'), { className: 'xplace', textContent: war.title })); menu.querySelector<HTMLElement>('[data-m=again]')!.hidden = true; menu.querySelector('[data-m=leave]')!.textContent = 'Withdraw'; }
  $('.fl-menubtn').onclick = () => { menu.hidden = !menu.hidden; };
  root.addEventListener('pointerdown', (e) => { if (!(e.target as HTMLElement).closest('.fl-menu, .fl-menubtn')) menu.hidden = true; });
  $('.fl-logbtn').onclick = () => { logEl.hidden = !logEl.hidden; $('.fl-logbtn').setAttribute('aria-expanded', String(!logEl.hidden)); logEl.scrollTop = logEl.scrollHeight; };
  menu.querySelectorAll<HTMLButtonElement>('button').forEach((b) => { b.onclick = async () => {
    const m = b.dataset.m;
    if (m === 'speed') { speed = speed === 1 ? 2 : 1; if (scene) scene.speed = speed; b.innerHTML = `Animation speed: <b>${speed}×</b>`; return; }
    if (m === 'graphics') {
      if (busy || !scene || s.over) return;
      // The charge on the reactor is part of the view it was set in.
      if (goal === 'sabotage' && s.fuse !== null) { banner('NOT WITH THE CHARGE SET'); return; }
      menu.hidden = true; mode = { kind: 'idle' }; void redraw(((detail + 2) % 3) as Detail); return;
    }
    menu.hidden = true;
    if (m === 'help') { if (picking) sheet(help(), [['Back', () => places(true)]]); else if (overEl.hidden) sheet(help(), [['Back to the mission', () => {}]]); }
    else if (m === 'again') { if (scene && !picking && await ask('Start this mission again?', 'Start again')) begin(place); }
    else if (!scene || s.over || await ask(war ? 'Withdraw? The mission fails. Whoever is standing gets away; anyone down is lost.' : 'Leave this mission?', war ? 'Withdraw' : 'Leave')) leave();
  }; });
  void loadSoldiers().then(() => { if (!live) return; if (war) begin(war.map); else places(); }, () => sheet('<p>The soldiers could not be loaded. Check your connection and try again.</p>', [['Main menu', leave]]));
}
