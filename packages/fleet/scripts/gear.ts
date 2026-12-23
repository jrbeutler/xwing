// What fleet gear is worth, by simulation: AI against AI, the same battles with and without one upgrade (on the
// first ship that takes it) or commander, from both seats. "swing" is the change in the points margin (scored minus
// given away) for the side that has it; compare it with the cost. Noisy: +/- is one standard error.
//
//   npx vite-node packages/fleet/scripts/gear.ts -- [games per seat and matchup] [id ...]
import { COMMANDERS, FLEET_UPGRADES, apply, createFleetGame, fleetDecide, pointsScored, refitProblem, type Faction } from '../src/index';

const args = process.argv.slice(2).filter((a) => a !== '--');
const games = Number(args.find((a) => /^\d+$/.test(a)) ?? 10);
const only = args.filter((a) => FLEET_UPGRADES[a] || COMMANDERS[a]);
const sides: Record<Faction, { ships: string[]; sq: string[] }[]> = {
  coalition: [{ ships: ['bastion', 'lancer'], sq: ['kestrelSq', 'anvilSq'] }, { ships: ['warden', 'lancer', 'lancer'], sq: ['kestrelSq', 'anvilSq'] }],
  syndicate: [{ ships: ['tyrant', 'cutter'], sq: ['waspSq', 'hammerSq'] }, { ships: ['marauder', 'cutter', 'cutter'], sq: ['waspSq', 'hammerSq'] }],
};
/** The margin for `faction` (gear's own points left out, so it isn't charged twice). */
function margin(faction: Faction, m: number, seat: 0 | 1, seed: number, up?: string, cmd?: string) {
  const other: Faction = faction === 'coalition' ? 'syndicate' : 'coalition';
  const mine = sides[faction][m], theirs = sides[other][m];
  const me = seat ? 'p2' : 'p1', you = seat ? 'p1' : 'p2';
  const at = up ? mine.ships.findIndex((t) => !refitProblem(t, [up])) : -1;
  if (up && at < 0) return null;
  let s = createFleetGame({
    seed, players: [{ id: 'p1', name: 'A', faction: seat ? other : faction }, { id: 'p2', name: 'B', faction: seat ? faction : other }],
    fleets: { [me]: mine.ships, [you]: theirs.ships }, squadrons: { [me]: mine.sq, [you]: theirs.sq },
    upgrades: { [me]: mine.ships.map((_, i) => (i === at ? [up!] : [])), [you]: [] },
    commanders: { [me]: cmd ? { id: cmd, ship: 0 } : null, [you]: null },
  });
  while (s.pending) s = apply(s, fleetDecide(s));
  const plain = (x: (typeof s.ships)[number]) => pointsScored({ ...x, upgrades: x.upgrades.filter((u) => u.id === 'armor-belt'), commander: null }) - (x.upgrades.some((u) => u.id === 'armor-belt') && x.destroyed ? FLEET_UPGRADES['armor-belt'].points : 0);
  return s.ships.reduce((a, x) => a + (x.owner === me ? -plain(x) : plain(x)), 0);
}
const base = new Map<string, number>();
function measure(id: string, factions: Faction[], up?: string, cmd?: string) {
  const d: number[] = [];
  for (const f of factions) for (const m of [0, 1]) for (const seat of [0, 1] as const) for (let seed = 1; seed <= games; seed++) {
    const k = `${f}${m}${seat}${seed}`;
    const w = margin(f, m, seat, seed, up, cmd);
    if (w === null) continue;
    if (!base.has(k)) base.set(k, margin(f, m, seat, seed)!);
    d.push(w - base.get(k)!);
  }
  if (!d.length) return;
  const mean = d.reduce((a, b) => a + b, 0) / d.length;
  const se = Math.sqrt(d.reduce((a, b) => a + (b - mean) ** 2, 0) / d.length / d.length);
  console.log(`${id.padEnd(22)} ${String((FLEET_UPGRADES[id] ?? COMMANDERS[id]).points).padStart(3)} pts  swing ${mean.toFixed(1).padStart(6)} +/- ${se.toFixed(1)}  (${d.length} games)`);
}
for (const id of Object.keys(FLEET_UPGRADES)) if (!only.length || only.includes(id)) measure(id, ['coalition', 'syndicate'], id);
for (const c of Object.values(COMMANDERS)) if (!only.length || only.includes(c.id)) measure(c.id, [c.faction], undefined, c.id);
