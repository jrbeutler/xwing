// Range rules by simulation: how each rule set changes the feel of a fight, measured over AI-vs-AI games.
//
//   npx vite-node packages/engine/scripts/ranges.ts -- <variant> [games] [first seed]
//
// Prints one JSON line per matchup with engagement metrics: game length, timeouts, how often a ship gets a
// shot, where shots happen (range bands), which weapons fire, damage per round, first kill, and the win rate
// of an ordnance-heavy squad against a gun-heavy one.
import { aiDecide, apply, autoDeploy, createGame, generateObstacles, viewFor, UPGRADES, RANGE_RULES } from '../src/index';
import { RANGE_AI } from '../src/ai';
import { loadoutCost } from '../src/hangar';
import type { Command, GameState } from '../src/types';
import type { Squad, SquadShip } from '../src/squad';

const ship = (pilotId: string, shipType: string, upgrades: string[] = []): SquadShip => ({ pilotId, shipType, upgrades });
const kestrel = (u: string[] = []) => ship('vale-nine', 'kestrel', u);
const javelin = (u: string[] = []) => ship('lance-four', 'javelin', u);
const wasp = (u: string[] = []) => ship('grunt-seven', 'wasp', u);

/** Ordnance and cannon ranges as data, so a variant can rewrite them. */
type Reach = Record<string, [number, number] | [number, number, number]>;
const NOW_REACH: Reach = {
  'proton-torpedoes': [2, 3], 'ion-torpedoes': [2, 3], 'concussion-missiles': [2, 3], 'rocket-pods': [1, 2],
  'heavy-laser-cannon': [2, 3], 'ion-cannon': [1, 3], autocannon: [1, 2],
};
const LONG_REACH: Reach = {
  ...NOW_REACH, 'proton-torpedoes': [3, 4], 'ion-torpedoes': [3, 4], 'concussion-missiles': [2, 4], 'heavy-laser-cannon': [3, 4],
};

interface Variant { note: string; edges?: number[]; attack: Record<number, number>; defense: Record<number, number>; primaryMax?: number; reach: Reach; ai: 'fixed' | 'derived' }
const NOW = { attack: { 0: -1, 1: -1, 2: 1 }, defense: { 4: 1 } };
const CLOSE = { attack: { 1: 1, 2: 1 }, defense: {}, primaryMax: 3 };
export const VARIANTS: Record<string, Variant> = {
  now: { note: 'Current rules: lasers best at range 2, reach 4; ordnance 2-3', ...NOW, reach: NOW_REACH, ai: 'fixed' },
  'now-derived': { note: 'Current rules, AI tables derived from the rules', ...NOW, reach: NOW_REACH, ai: 'derived' },
  'long-ordnance': { note: 'Current lasers; torpedoes 3-4, missiles 2-4, heavy laser 3-4', ...NOW, reach: LONG_REACH, ai: 'derived' },
  'close-lasers': { note: 'Lasers +1 at range 1-2, none at 3, out of reach at 4; long ordnance', ...CLOSE, reach: LONG_REACH, ai: 'derived' },
  'close-lasers-r4': { note: 'Lasers +1 at 1-2, none at 3, -1 at 4; long ordnance', attack: { 1: 1, 2: 1, 4: -1 }, defense: {}, reach: LONG_REACH, ai: 'derived' },
  'close-even': { note: 'close-lasers with four even 9 cm bands (range 1 deeper)', edges: [90, 180, 270, 360], ...CLOSE, reach: LONG_REACH, ai: 'derived' },
  'falloff-even': { note: 'falloff with four even 9 cm bands', edges: [90, 180, 270, 360], attack: { 1: 1, 3: -1 }, defense: {}, primaryMax: 3, reach: LONG_REACH, ai: 'derived' },
  'close-even-guns': {
    note: 'close-even, with close-range gear: Autocannon 3 dice at 0-2, Rocket Pods 4 dice at 0-1', edges: [90, 180, 270, 360], ...CLOSE,
    reach: { ...LONG_REACH, autocannon: [0, 2, 3], 'rocket-pods': [0, 1, 4] }, ai: 'derived',
  },
  'close-even-guns4': {
    note: 'close-even-guns, Autocannon 4 dice at 0-2', edges: [90, 180, 270, 360], ...CLOSE,
    reach: { ...LONG_REACH, autocannon: [0, 2, 4], 'rocket-pods': [0, 1, 4] }, ai: 'derived',
  },
  falloff: { note: 'Lasers +1 at 1, none at 2, -1 at 3, out of reach at 4; long ordnance', attack: { 1: 1, 3: -1 }, defense: {}, primaryMax: 3, reach: LONG_REACH, ai: 'derived' },
};

function useVariant(v: Variant) {
  if (v.edges) RANGE_RULES.edges = v.edges;
  RANGE_RULES.attack = v.attack;
  RANGE_RULES.defense = v.defense;
  RANGE_RULES.primaryMax = v.primaryMax;
  for (const [id, [lo, hi, attack]] of Object.entries(v.reach)) {
    const w = UPGRADES[id].weapon!;
    w.minRange = lo;
    w.maxRange = hi;
    if (attack !== undefined) w.attack = attack;
  }
  RANGE_AI.mode = v.ai;
}

/** The matchups: a mixed mirror, and ordnance-heavy against gun-heavy squads of about the same gear points. */
const MIXED: Squad = { ships: [kestrel(['proton-torpedoes']), javelin(['concussion-missiles']), wasp(), kestrel(['hull-plating'])] };
const ORDNANCE: Squad = { ships: [kestrel(['proton-torpedoes']), kestrel(['proton-torpedoes']), javelin(['concussion-missiles']), javelin(['concussion-missiles'])] };
const GUNS: Squad = { ships: [kestrel(['autocannon', 'hull-plating']), kestrel(['autocannon', 'shield-booster']), javelin(['rocket-pods', 'hull-plating']), javelin(['rocket-pods'])] };
export const MATCHUPS: { id: string; a: Squad; b: Squad }[] = [
  { id: 'mixed-mirror', a: MIXED, b: MIXED },
  { id: 'ordnance-vs-guns', a: ORDNANCE, b: GUNS },
];

interface Stats {
  rounds: number; timeout: boolean; winner: string; shots: number; shipRounds: number; byBand: number[];
  primary: number; ordnance: number; cannon: number; damage: number; firstKill: number | null; kills: number;
}

const CANNONS = new Set(['heavy-laser-cannon', 'ion-cannon', 'autocannon']);

/** Play one AI-vs-AI game and read its log. */
function play(seed: number, a: Squad, b: Squad): Stats {
  const near = autoDeploy(a, 'near'), far = autoDeploy(b, 'far');
  let g: GameState = createGame({
    seed,
    players: [{ id: 'p1', name: 'A', faction: 'coalition' }, { id: 'p2', name: 'B', faction: 'syndicate' }],
    squads: { p1: a.ships.map((s, i) => ({ ...s, pose: near[i] })), p2: b.ships.map((s, i) => ({ ...s, pose: far[i] })) },
    obstacles: generateObstacles({ rng: seed ^ 0x5eed }),
  });
  let shipRounds = 0, round = -1, firstKill: number | null = null, seen = 0;
  const st: Stats = { rounds: 0, timeout: false, winner: 'draw', shots: 0, shipRounds: 0, byBand: [0, 0, 0, 0, 0], primary: 0, ordnance: 0, cannon: 0, damage: 0, firstKill: null, kills: 0 };
  for (let n = 0; n < 6000 && g.phase !== 'over'; n++) {
    if (g.round !== round) { round = g.round; if (round >= 1) shipRounds += g.ships.filter((s) => !s.destroyed).length; }
    const d = g.pending!;
    const who = d.kind === 'planning' ? d.waitingOn[0] : d.playerId;
    g = apply(g, aiDecide({ ...viewFor(g, who), rng: g.rng }, who) as Command);
    for (const e of g.log.slice(seen)) {
      if (e.type === 'attack') {
        st.shots++;
        st.byBand[Math.min(4, e.range)]++;
        if (!e.weapon) st.primary++; else if (CANNONS.has(e.weapon)) st.cannon++; else st.ordnance++;
        st.damage += e.shieldDamage + e.hullDamage;
      }
    }
    seen = g.log.length;
    const dead = g.ships.filter((s) => s.destroyed).length;
    if (dead > st.kills) { st.kills = dead; firstKill ??= g.round; }
  }
  const alive = (p: string) => g.ships.some((s) => s.owner === p && !s.destroyed);
  return { ...st, rounds: g.round, timeout: alive('p1') && alive('p2'), winner: g.winner ?? 'draw', shipRounds, firstKill };
}

const args = process.argv.slice(2).filter((x) => x !== '--');
if (args.length) {
  const v = VARIANTS[args[0]];
  if (!v) throw new Error(`unknown variant ${args[0]}: ${Object.keys(VARIANTS).join(', ')}`);
  useVariant(v);
  const games = Number(args[1]) || 60, seed0 = Number(args[2]) || 1;
  for (const mu of MATCHUPS) {
    const t0 = Date.now();
    const all: Stats[] = [];
    let aScore = 0;
    for (let i = 0; i < games; i++) {
      const swap = i % 2 === 1; // alternate sides so the deployment edge doesn't favour one squad
      const r = play(seed0 + i * 7919, swap ? mu.b : mu.a, swap ? mu.a : mu.b);
      all.push(r);
      const aSide = swap ? 'p2' : 'p1';
      aScore += r.winner === 'draw' ? 0.5 : r.winner === aSide ? 1 : 0;
    }
    const sum = (f: (s: Stats) => number) => all.reduce((x, s) => x + f(s), 0);
    const shots = sum((s) => s.shots), rounds = sum((s) => s.rounds);
    const fk = all.filter((s) => s.firstKill !== null);
    console.log(JSON.stringify({
      variant: args[0], matchup: mu.id, games,
      rounds: +(rounds / games).toFixed(2),
      timeouts: +(sum((s) => +s.timeout) / games).toFixed(2),
      shotsPerShipRound: +(shots / sum((s) => s.shipRounds)).toFixed(3),
      damagePerRound: +(sum((s) => s.damage) / rounds).toFixed(2),
      firstKillRound: fk.length ? +(fk.reduce((x, s) => x + s.firstKill!, 0) / fk.length).toFixed(2) : null,
      kills: +(sum((s) => s.kills) / games).toFixed(2),
      bandShare: [0, 1, 2, 3, 4].map((b) => +(sum((s) => s.byBand[b]) / shots).toFixed(3)),
      weaponShare: { primary: +(sum((s) => s.primary) / shots).toFixed(3), ordnance: +(sum((s) => s.ordnance) / shots).toFixed(3), cannon: +(sum((s) => s.cannon) / shots).toFixed(3) },
      aWinRate: +(aScore / games).toFixed(3),
      gearPts: [mu.a, mu.b].map((q) => q.ships.reduce((x, s) => x + loadoutCost({ hull: s.shipType, upgrades: s.upgrades }), 0)),
      secs: (Date.now() - t0) / 1000,
    }));
  }
}
