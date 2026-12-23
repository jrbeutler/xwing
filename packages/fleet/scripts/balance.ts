// Fleet balance by simulation: AI against AI across faction matchups (each one from both seats), reporting
// how often each hull is destroyed, how many points it gives away on average, and wins by faction.
//
//   npx vite-node packages/fleet/scripts/balance.ts -- [games per matchup] [small|standard|large]
import { apply, createFleetGame, defOf, fleetDecide, pointsScored, TABLE_SIZES, type TableSize } from '../src/index';

const games = Number(process.argv.slice(2).find((a) => /^\d+$/.test(a)) ?? 12);
const size = (process.argv.slice(2).find((a) => a in TABLE_SIZES) ?? 'standard') as TableSize;
const table = { w: TABLE_SIZES[size].w, h: TABLE_SIZES[size].h };
const players = [{ id: 'p1', name: 'A', faction: 'coalition' as const }, { id: 'p2', name: 'B', faction: 'syndicate' as const }];
const matchups = [['bastion,lancer', 'tyrant,cutter'], ['warden,lancer,lancer', 'marauder,cutter,cutter'], ['bastion,warden', 'tyrant,marauder']];
const stats: Record<string, { n: number; dead: number; given: number }> = {};
const wins: Record<string, number> = { coalition: 0, syndicate: 0, draw: 0 };
const cmds: Record<string, number> = {};
let offTable = 0, collisions = 0;
for (const [c, sy] of matchups) for (const [a, b] of [[c, sy], [sy, c]]) for (let seed = 1; seed <= games; seed++) {
  let s = createFleetGame({ seed, players, table, fleets: { p1: a.split(','), p2: b.split(',') } });
  while (s.pending) s = apply(s, fleetDecide(s));
  for (const e of s.log) {
    if (e.type === 'moved' && e.offTable) offTable++;
    if (e.type === 'collision') collisions++;
    if (e.type === 'reveal') cmds[`${e.command}${e.banked ? ' (banked)' : ''}`] = (cmds[`${e.command}${e.banked ? ' (banked)' : ''}`] ?? 0) + 1;
    if (e.type === 'commandToken') cmds[`${e.command} token spent`] = (cmds[`${e.command} token spent`] ?? 0) + 1;
  }
  for (const sh of s.ships) {
    const k = (stats[sh.typeId] ??= { n: 0, dead: 0, given: 0 });
    k.n++; k.dead += sh.destroyed ? 1 : 0; k.given += pointsScored(sh);
  }
  const w = s.result!.winner;
  wins[w ? defOf(s.ships.find((x) => x.owner === w)!).faction : 'draw']++;
}
for (const [t, k] of Object.entries(stats)) {
  console.log(`${t.padEnd(9)} ${String(defOf({ typeId: t }).points).padStart(4)} pts  destroyed ${(k.dead / k.n * 100).toFixed(0).padStart(3)}%  gives away ${(k.given / k.n).toFixed(1)}`);
}
console.log(wins);
console.log('ships retreated', offTable, 'collisions', collisions);
console.log(cmds);
