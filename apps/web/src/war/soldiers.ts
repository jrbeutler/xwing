// The war's soldiers: who they are, what a mission does to them, and the hospital they share with the pilots.
import { CLASSES, MAX_DOWNS, SQUAD, SQUAD_SIZE, type ClassId, type GroundReport } from '@xw/ground';

export interface Soldier {
  id: string; name: string; cls: ClassId; xp: number; kills: number; missions: number;
  /** Times gone down since they were last treated: the third is death. */
  downs: number;
  /** In a hospital bed until this turn begins. */
  bed: number | null;
  dead: boolean;
}
export const BEDS = 3, MAX_SOLDIERS = 8;
const EXTRA = ['Juno Hale', 'Tarn Oake', 'Rhea Sandoval', 'Corin Vey', 'Noor Adeyemi', 'Bram Kessler', 'Ilse Varga', 'Dov Marek', 'Suri Lang', 'Pell Arden'];
const make = (n: number, cls: ClassId, name: string): Soldier => ({ id: `s${n}`, name, cls, xp: 0, kills: 0, missions: 0, downs: 0, bed: null, dead: false });
/** One of each role, and a second assault. */
export const startingSoldiers = (): Soldier[] => [...SQUAD, { cls: 'assault' as const, name: EXTRA[0] }].map((x, i) => make(i + 1, x.cls, x.name));
/** The next recruit: `n` have joined so far. */
export const recruitSoldier = (n: number, cls: ClassId): Soldier => make(n + 1, cls, EXTRA[(n - SQUAD.length) % EXTRA.length]);
export const alive = (xs: Soldier[]) => xs.filter((x) => !x.dead);
export const canFight = (x: Soldier) => !x.dead && x.bed === null;
/** The next time they go down will kill them. */
export const atRisk = (x: Soldier) => x.downs >= MAX_DOWNS - 1;
/** Who to send unless the player says otherwise: the least hurt, one of each role first. */
export function suggestSquad(xs: Soldier[]): string[] {
  const order: ClassId[] = ['assault', 'medic', 'comms', 'sharpshooter', 'heavy'];
  const fit = xs.filter(canFight).sort((a, b) => a.downs - b.downs || order.indexOf(a.cls) - order.indexOf(b.cls));
  const first = fit.filter((x, i) => fit.findIndex((y) => y.cls === x.cls) === i);
  return [...first, ...fit.filter((x) => !first.includes(x))].slice(0, SQUAD_SIZE).map((x) => x.id);
}
/** What a mission did to those who went, `ids` in the order of the report. */
export const applyGroundReport = (xs: Soldier[], ids: string[], r: GroundReport): Soldier[] => xs.map((x) => {
  const g = r.soldiers[ids.indexOf(x.id)];
  if (!g) return x;
  return { ...x, kills: x.kills + g.kills, missions: x.missions + 1, downs: g.downs, dead: !g.home, xp: x.xp + (g.home ? 2 + (r.won ? 1 : 0) + g.kills : 0) };
});
export const roleName = (x: Soldier) => CLASSES[x.cls].name;
