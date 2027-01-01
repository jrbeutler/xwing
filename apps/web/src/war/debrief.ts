// What a battle brought (debriefUi.ts shows it): who fought and what became of them, the ships, what was won, and what can be done
// with it now. It compares the war before and after, so it decides nothing and can't disagree with the rules.
import { FLEET_SHIPS, FLEET_UPGRADES, SQUADRONS } from '@xw/fleet';
import { canLearnTalent, canPromote, freeTalentSlots, MAX_INITIATIVE, promoteCost, TALENT_COST, talentOptions, UPGRADES, type RosterPilot } from '@xw/engine';
import { MAX_DOWNS, type GroundReport } from '@xw/ground';
import type { WarPlace } from './attention';
import { shipNames } from './names';
import * as W from './rules';
import type { FleetFight, FleetReport, GroundFight, MissionKind, MissionResult, SystemId, War } from './rules';
import { atRisk, canTrain, TRAIN_XP, type Soldier } from './soldiers';

/** The battle that was fought. `ids`: the pilots who flew. */
export type Fought = { kind: 'fleet'; f: FleetFight; r: FleetReport } | { kind: 'mission'; mission: MissionKind; at: SystemId; ids: string[]; r: MissionResult } | { kind: 'ground'; f: GroundFight; r: GroundReport };
export type Fate = 'home' | 'hurt' | 'down' | 'lost' | 'captured';
export interface Fighter {
  /** As in Crew: `p:` and a pilot's id, or `s:` and a soldier's. */
  key: string; name: string; pilot?: RosterPilot; soldier?: Soldier; fate: Fate; /** What to say of it. */ note: string;
  xp: number; kills: number;
  /** Experience banked before and after, and what the next step costs; null if there is none. */
  from: number; to: number; need: number | null; /** They can learn something now. */ ready: boolean;
}
export interface Hull { name: string; typeId: string; was: number; hull: number; of: number; lost: boolean }
/** Something the battle leaves to do or to know. */
export interface Gain { kind: 'world' | 'part' | 'learn' | 'hurt' | 'repair' | 'alarm' | 'free'; tag: string; title: string; text: string; label?: string; go?: { place: WarPlace; key?: string; at?: SystemId } }
export interface Results { won: boolean; place: string; headline: string; next: string; tally: { text: string; good?: boolean }[]; fighters: Fighter[]; ships: Hull[]; gains: Gain[]; report: War['log'] }

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const first = (name: string) => name.split(' ')[0];

/** What a pilot is saving for: the cheaper of a talent and the next initiative. */
const pilotNeed = (p: RosterPilot) => { const c = [...(p.initiative < MAX_INITIATIVE ? [promoteCost(p)] : []), ...(freeTalentSlots(p) && talentOptions(p).length ? [TALENT_COST] : [])]; return c.length ? Math.min(...c) : null; };
/** `shot`: shot down and picked up. The officer flies on without the med bay, so only the battle's report tells. */
function pilotOf(was: RosterPilot, now: RosterPilot, turn: number, shot: boolean): Fighter {
  const hurt = (now.injuredUntil ?? 0) > turn && now.injuredUntil !== was.injuredUntil, fate: Fate = now.status === 'active' ? (hurt ? 'hurt' : shot ? 'down' : 'home') : now.status;
  return { key: `p:${now.id}`, name: now.name, pilot: now, fate, note: { home: '', down: 'Shot down', hurt: `Back turn ${now.injuredUntil}`, lost: 'Lost', captured: 'Captured' }[fate],
    xp: now.xp - was.xp, kills: now.kills - was.kills, from: was.xp, to: now.xp, need: pilotNeed(now), ready: canPromote(now) || canLearnTalent(now) };
}
function soldierOf(was: Soldier, now: Soldier): Fighter {
  const fate: Fate = now.dead ? 'lost' : now.downs > was.downs ? 'down' : 'home';
  return { key: `s:${now.id}`, name: now.name, soldier: now, fate, note: fate === 'lost' ? 'Killed' : fate === 'down' ? `Down ${now.downs} of ${MAX_DOWNS}` : '',
    xp: now.xp - was.xp, kills: now.kills - was.kills, from: was.xp, to: now.xp, need: now.trained ? null : TRAIN_XP, ready: canTrain(now) };
}

const MISSION: Record<MissionKind, [won: (n: string) => string, lost: (n: string) => string]> = {
  skies: [(n) => `The skies over ${n} are yours`, (n) => `${n} still holds its skies`], spy: [(n) => `You can see everything at ${n}`, () => 'The spy flight failed'],
  strike: [(n) => `${n} can't call for help`, () => 'The relay strike failed'], sabotage: [(n) => `${n}'s biggest ship is crippled`, () => 'The sabotage failed'],
  rescue: [() => 'Your pilots are free', () => 'The jailbreak failed'], convoy: [() => 'The convoy is yours', () => 'The convoy got through'], defend: [(n) => `${n} is safe`, (n) => `${n} has fallen`],
};

/** Did it go your way, what to call it, and what it opens. */
function outcome(b: War, a: War, x: Fought): { won: boolean; headline: string; next: string } {
  const at = x.kind === 'mission' ? x.at : x.f.at, n = W.SYSTEMS[at].name;
  if (x.kind === 'mission') return { won: x.r.won, headline: MISSION[x.mission][x.r.won ? 0 : 1](n), next: x.r.won && x.mission === 'skies' ? 'Your soldiers can take its capital next turn.' : x.r.won && x.mission === 'spy' ? `The report is good through turn ${a.systems[at].intelUntil}.` : '' };
  if (x.kind === 'ground') {
    if (x.f.kind === 'raid') return { won: x.r.won, headline: x.r.won ? `${n}'s reactor is gone` : 'The reactor raid failed', next: x.r.won ? 'Fewer fighters will defend its skies.' : '' };
    return { won: x.r.won, headline: x.r.won ? `${n} is yours` : `${n}'s capital held`, next: x.r.won ? '' : 'You still hold its skies. Try again next turn.' };
  }
  if (x.f.kind === 'attack') return { won: x.r.won, headline: x.r.won ? `You hold ${n}'s orbit` : x.r.withdrew ? `You withdrew from ${n}` : `The attack on ${n} failed`, next: !x.r.won ? (x.f.plan.chain ? 'The squadron never got to launch.' : '') : a.chain ? `Now its skies, before they recover.${a.chain.clean ? ' No ship was lost, so they are a fighter short.' : ''}` : 'Win its skies next turn.' };
  const safe = a.result !== 'lost' && a.systems[at].owner === b.systems[at].owner && (x.r.won || x.r.drew || a.systems[at].owner === 'you' || W.holdsOrbit(a, at));
  return { won: safe, headline: safe ? `${n} is safe` : b.systems[at].owner === 'you' ? `${n} has fallen` : `You lost ${n}'s orbit`, next: '' };
}

export function results(b: War, a: War, x: Fought): Results {
  const at = x.kind === 'mission' ? x.at : x.f.at, { won, headline, next } = outcome(b, a, x), report = a.log.slice(b.log.length), gains: Gain[] = [], tally: Results['tally'] = [];
  const ids = x.kind === 'mission' ? x.ids : x.kind === 'fleet' ? x.f.mine.leaders.flatMap((id) => (id ? [id] : [])) : [];
  const shot = new Set(x.kind === 'mission' ? x.r.report?.flatMap((p) => (p.outcome === 'rescued' ? [p.pilotId] : [])) : x.kind === 'fleet' ? x.f.mine.leaders.flatMap((id, i) => (id && x.r.mySquadrons[i] ? [id] : [])) : []);
  const fighters = [
    ...ids.flatMap((id) => { const was = b.pilots.find((p) => p.id === id), now = a.pilots.find((p) => p.id === id); return was && now ? [pilotOf(was, now, a.turn, shot.has(id))] : []; }),
    ...(x.kind === 'ground' ? x.f.ids.flatMap((id) => { const was = b.soldiers.find((s) => s.id === id), now = a.soldiers.find((s) => s.id === id); return was && now ? [soldierOf(was, now)] : []; }) : []),
  ];
  const names = shipNames(b), ships = x.kind !== 'fleet' ? [] : x.f.mine.ships.flatMap((ref, i): Hull[] => {
    const r = x.r.mine[i], ship = ref && W.shipAt(b, ref), typeId = ship ? ship.typeId : x.f.setup.fleets.p1[i], of = ship ? W.fullHull(ship) : FLEET_SHIPS[typeId]?.hull;
    return r && of ? [{ name: ref ? names(ref) : `${FLEET_SHIPS[typeId].name} (home guard)`, typeId, was: of - (ship ? ship.damage : 0), hull: r.lost ? 0 : of - r.damage, of, lost: r.lost }] : [];
  });

  // The count.
  const pay = a.supplies - b.supplies, kills = fighters.reduce((n, p) => n + p.kills, 0);
  if (pay > 0) tally.push({ text: `+${count(pay, 'supply', 'supplies')}`, good: true });
  if (x.kind === 'fleet') {
    const sunk = x.r.theirs.filter(Boolean).length, shot = x.r.theirSquadrons.filter(Boolean).length;
    if (sunk || shot) tally.push({ text: `Destroyed ${[sunk && count(sunk, 'ship'), shot && count(shot, 'squadron')].filter(Boolean).join(', ')}`, good: true });
    const gone = x.r.mySquadrons.flatMap((d, i) => (d ? [SQUADRONS[x.f.setup.squadrons!.p1[i]].name] : []));
    if (gone.length) tally.push({ text: `Lost ${W.listed(gone)}`, good: false });
  } else if (kills) tally.push({ text: count(kills, 'kill'), good: true });
  if (won && x.kind !== 'fleet' && fighters.every((p) => p.fate === 'home')) tally.push({ text: 'Nobody hurt', good: true });

  // What is left to do, the worst news first.
  if (a.attack && a.attack !== b.attack) gains.push({ kind: 'alarm', tag: 'Raiders', title: `${W.SYSTEMS[a.attack].name} is under attack`, text: 'Another group has arrived. They have to be answered.' });
  if (a.prison && fighters.some((p) => p.fate === 'captured')) gains.push({ kind: 'alarm', tag: 'Captured', title: `${W.listed(fighters.filter((p) => p.fate === 'captured').map((p) => first(p.name)))} can be saved`, text: `Held at ${W.SYSTEMS[a.prison.at].name}. Free them by turn ${a.prison.until}.`, ...(a.attack || a.result ? {} : { label: 'See on the map', go: { place: 'map' as const, at: a.prison.at } }) });
  const freed = b.pilots.filter((p) => p.status === 'captured' && a.pilots.some((y) => y.id === p.id && y.status === 'active'));
  if (freed.length) gains.push({ kind: 'free', tag: 'Home again', title: `${W.listed(freed.map((p) => p.name))} ${freed.length > 1 ? 'are' : 'is'} free`, text: 'They need a rest in the med bay first.' });
  if (b.systems[at].owner === 'enemy' && a.systems[at].owner === 'you') { const d = W.SYSTEMS[at]; gains.push({ kind: 'world', tag: 'World taken', title: d.name, text: `${d.gives}${d.pays ? ` +${count(d.pays, 'supply', 'supplies')} a turn.` : ''}` }); }
  if (!a.result) {
    for (const id of Object.keys(a.squadron.stock)) if ((a.squadron.stock[id] ?? 0) > (b.squadron.stock[id] ?? 0) && x.kind === 'mission') gains.push({ kind: 'part', tag: 'New fighter gear', title: UPGRADES[id].name, text: UPGRADES[id].text ?? '', label: 'Fit it', go: { place: 'hangar' } });
    for (const id of Object.keys(a.stores)) if ((a.stores[id] ?? 0) > (b.stores[id] ?? 0) && x.kind === 'mission') gains.push({ kind: 'part', tag: 'New ship upgrade', title: FLEET_UPGRADES[id].name, text: FLEET_UPGRADES[id].text ?? '', label: 'See your ships', go: { place: 'shipyard' } });
    for (const p of fighters.filter((y) => y.ready)) gains.push({ kind: 'learn', tag: 'Ready to train', title: p.name, text: p.soldier ? 'Can learn an ability. Pick one of two.' : canLearnTalent(p.pilot!) ? 'Can learn a talent.' : `Can reach initiative ${p.pilot!.initiative + 1}, and shoot sooner.`, label: `Train ${first(p.name)}`, go: { place: 'crew', key: p.key } });
    const worn = fighters.flatMap((p) => (p.soldier && p.fate === 'down' ? [p.soldier] : [])), risk = worn.filter(atRisk);
    if (worn.length) gains.push({ kind: 'hurt', tag: 'Hurt', title: W.listed(worn.map((s) => first(s.name))), text: risk.length ? `Going down once more kills ${W.listed(risk.map((s) => first(s.name)))}.` : 'The third time down kills. Treatment clears the count.', label: worn.some((s) => W.canTreat(a, s.id)) ? 'Treat them' : 'See the med bay', go: { place: 'med' } });
    const mend = a.fleets.flatMap((f) => f.ships.map((_, i) => W.price(a, { kind: 'repair', ship: { fleet: f.id, i } }))).filter((c) => c !== null && c <= a.supplies).length;
    if (mend && ships.some((s) => !s.lost && s.hull < s.was)) gains.push({ kind: 'repair', tag: 'Damaged', title: `${count(mend, 'ship')} can be repaired`, text: `You have ${count(a.supplies, 'supply', 'supplies')}.`, label: 'Repair', go: { place: 'shipyard' } });
  }
  return { won, place: x.kind === 'mission' ? W.SYSTEMS[at].name : x.f.title, headline, next, tally, fighters, ships, gains, report };
}
