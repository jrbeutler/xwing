// How much there is to draw, chosen in a battle's menu or the war's, and remembered: 0 Simple, 1 Detailed, 2 Full. Phones and tablets start at 1.
export type Detail = 0 | 1 | 2;
export const GRAPHICS = ['Simple', 'Detailed', 'Full'];
const KEY = 'xw-ground-graphics';
export function graphics(): Detail {
  let was: string | null = null; try { was = localStorage.getItem(KEY); } catch { /* storage unavailable */ }
  return was === '0' || was === '1' || was === '2' ? Number(was) as Detail : matchMedia('(pointer: fine)').matches ? 2 : 1;
}
export function setGraphics(d: Detail) { try { localStorage.setItem(KEY, String(d)); } catch { /* storage unavailable */ } }
