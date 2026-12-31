// The ring of choices around the chosen soldier. Tap a wedge, or press, slide to one and let go.
import { FRIENDLY, type Aimed, type Item } from './radialItems';
import { icon } from './radialIcons';

/** Outer and inner radius (px). The hole shows the soldier, and closes the ring. */
export const OUT = 104, IN = 36;
export interface Box { left: number; top: number; right: number; bottom: number }

/** Where the ring's middle goes: on the soldier, or as near as keeps all of it inside. */
export function ringCentre(at: { x: number; y: number }, box: Box, r = OUT) {
  const fit = (v: number, lo: number, hi: number) => (hi < lo ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));
  return { x: fit(at.x, box.left + r, box.right - r), y: fit(at.y, box.top + r, box.bottom - r) };
}
/** Which of `n` wedges a point is over, the first at the top and going clockwise; -1 in the hole or well outside. */
export function wedgeAt(dx: number, dy: number, n: number): number {
  const d = Math.hypot(dx, dy);
  if (!n || d < IN || d > OUT + 14) return -1;
  return ((Math.round((Math.atan2(dx, -dy) / (Math.PI * 2)) * n) % n) + n) % n;
}
const point = (a: number, r: number) => `${(Math.sin(a) * r).toFixed(1)} ${(-Math.cos(a) * r).toFixed(1)}`;
function sector(i: number, n: number) {
  const step = (Math.PI * 2) / n, a = (i - 0.5) * step, b = (i + 0.5) * step, big = step > Math.PI ? 1 : 0, go = 1.5 / OUT, gi = 1.5 / IN;
  return `M${point(a + go, OUT)}A${OUT} ${OUT} 0 ${big} 1 ${point(b - go, OUT)}L${point(b - gi, IN)}A${IN} ${IN} 0 ${big} 0 ${point(a + gi, IN)}Z`;
}

export class Radial {
  readonly el = document.createElement('div');
  private tip = document.createElement('div');
  private items: Item[] = [];
  private drawn = '';
  private lit = -1;
  private pointer: number | null = null;
  centre = { x: 0, y: 0 };
  private held = 0;
  /** `choose` a wedge that can be used; `close` when the middle is tapped. */
  constructor(host: HTMLElement, private choose: (id: Item['id']) => void, private close: () => void) {
    this.el.className = 'xring'; this.el.hidden = true;
    this.tip.className = 'xtip'; this.tip.hidden = true; this.tip.setAttribute('role', 'status');
    host.append(this.el, this.tip);
    const at = (e: PointerEvent) => { const r = this.el.getBoundingClientRect(); return { dx: e.clientX - r.left - r.width / 2, dy: e.clientY - r.top - r.height / 2 }; };
    const over = (e: PointerEvent) => { const p = at(e); return wedgeAt(p.dx, p.dy, this.items.length); };
    // Stops the browser making a click of the touch, which would land on whatever the choice brings up under the finger.
    this.el.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
    this.el.addEventListener('contextmenu', (e) => e.preventDefault());
    this.el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || this.pointer !== null) return;
      e.preventDefault();
      this.pointer = e.pointerId;
      try { this.el.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
      this.light(over(e));
    });
    this.el.addEventListener('pointermove', (e) => { if (this.pointer === e.pointerId || (this.pointer === null && e.pointerType === 'mouse')) this.light(over(e)); });
    this.el.addEventListener('pointerleave', (e) => { if (this.pointer === null && e.pointerType === 'mouse') this.light(-1); });
    this.el.addEventListener('pointercancel', () => { this.pointer = null; this.light(-1); });
    this.el.addEventListener('pointerup', (e) => {
      if (this.pointer !== e.pointerId) return;
      this.pointer = null;
      const i = over(e), p = at(e);
      if (i >= 0) this.use(i);
      else if (Math.hypot(p.dx, p.dy) < IN) this.close();
      else this.light(-1);
    });
  }
  private use(i: number) {
    const it = this.items[i];
    if (!it) return;
    if (it.why) { this.light(i); clearTimeout(this.held); this.held = window.setTimeout(() => this.light(-1), 2600); }
    else this.choose(it.id);
  }
  /** Name the wedge pointed at, and say what it does or why it can't be used. */
  private light(i: number) {
    clearTimeout(this.held);
    this.lit = i;
    this.el.querySelectorAll('[data-i]').forEach((x) => x.classList.toggle('lit', Number((x as HTMLElement).dataset.i) === i));
    const it = this.items[i];
    this.tip.hidden = !it || this.el.hidden;
    if (!it) return;
    const many = it.count && !FRIENDLY.includes(it.id as Aimed) ? ` · ${it.count} ${it.count > 1 ? 'targets' : 'target'}` : '';
    this.tip.innerHTML = `<b>${it.name}${it.left ? ` <small>${it.left}</small>` : ''}${many}</b><span>${it.about}</span>${it.why ? `<em>${it.why}</em>` : ''}`;
  }
  /** Show these choices, or none. `keys` writes each one's letter on it. */
  show(items: Item[] | null, keys: boolean) {
    this.items = items ?? [];
    const sig = JSON.stringify(items);
    if (!items) { this.hide(); this.drawn = ''; return; }
    if (sig === this.drawn) return;
    this.drawn = sig;
    const n = items.length, size = OUT * 2 + 4, mid = (IN + OUT) / 2 + 1;
    this.el.innerHTML = `<svg viewBox="${-size / 2} ${-size / 2} ${size} ${size}" width="${size}" height="${size}">${items.map((it, i) => `<path data-i="${i}" class="${it.why ? 'off' : ''} ${it.hot ? 'hot' : ''}" d="${sector(i, n)}"/>`).join('')}<line class="xlead"/></svg>`
      + items.map((it, i) => {
        const a = (i / n) * Math.PI * 2, x = size / 2 + Math.sin(a) * mid, y = size / 2 - Math.cos(a) * mid;
        const badge = it.count && !FRIENDLY.includes(it.id as Aimed) ? `<i>${it.count}</i>` : '';
        const sub = it.id === 'shoot' && it.count === 0 ? `${it.left} · none` : it.left;
        return `<button data-i="${i}" data-a="${it.id}" class="${it.why ? 'off' : ''} ${it.hot ? 'hot' : ''}" style="left:${x.toFixed(1)}px;top:${y.toFixed(1)}px" aria-disabled="${!!it.why}" aria-label="${it.name}${it.left ? `, ${it.left}` : ''}${it.why ? `. ${it.why}` : ''}">${icon(it.icon)}<span>${it.name}</span>${sub ? `<small>${sub}</small>` : ''}${badge}${keys ? `<kbd>${it.key}</kbd>` : ''}</button>`;
      }).join('') + `<button class="xhub" aria-label="Close the choices">${icon('close')}</button>`;
    // Pointers are handled above; these are for the keyboard, and for scripts.
    this.el.querySelectorAll<HTMLButtonElement>('button').forEach((b) => {
      b.onclick = (e) => { if (e.detail) return; if (b.dataset.i) this.use(Number(b.dataset.i)); else this.close(); };
      if (b.dataset.i) { b.onfocus = () => this.light(Number(b.dataset.i)); b.onblur = () => this.light(-1); }
    });
    this.tip.hidden = true; this.lit = -1;
  }
  hide() { this.el.hidden = true; this.tip.hidden = true; this.pointer = null; this.lit = -1; }
  /** Each frame: keep the ring on its soldier and inside `box`, with the caption wherever there is room. */
  follow(at: { x: number; y: number } | null, box: Box) {
    if (!at || !this.items.length) { this.el.hidden = true; this.tip.hidden = true; return; }
    this.el.hidden = false;
    const c = ringCentre(at, box);
    if (Math.abs(c.x - this.centre.x) > 0.5 || Math.abs(c.y - this.centre.y) > 0.5 || !this.el.style.left) { this.centre = c; this.el.style.left = `${c.x}px`; this.el.style.top = `${c.y}px`; }
    // Held in from an edge, a line points back to the soldier.
    const dx = at.x - c.x, dy = at.y - c.y, d = Math.hypot(dx, dy), line = this.el.querySelector('line')!;
    const k = d > 24 ? [IN / d, Math.min(1, IN / d + 0.45)] : [0, 0];
    line.setAttribute('x1', String(dx * k[0])); line.setAttribute('y1', String(dy * k[0])); line.setAttribute('x2', String(dx * k[1])); line.setAttribute('y2', String(dy * k[1]));
    if (this.tip.hidden) return;
    const w = this.tip.offsetWidth, h = this.tip.offsetHeight, x = Math.min(box.right - w, Math.max(box.left, c.x - w / 2));
    let p: [number, number];
    if (c.y + OUT + 4 + h <= box.bottom) p = [x, c.y + OUT + 4];
    else if (c.y - OUT - 4 - h >= box.top) p = [x, c.y - OUT - 4 - h];
    else {
      const y = Math.min(box.bottom - h, Math.max(box.top, c.y - h / 2));
      p = c.x + OUT + 6 + w <= box.right ? [c.x + OUT + 6, y] : c.x - OUT - 6 - w >= box.left ? [c.x - OUT - 6 - w, y] : [x, box.top];
    }
    this.tip.style.transform = `translate(${p[0]}px, ${p[1]}px)`;
  }
}
