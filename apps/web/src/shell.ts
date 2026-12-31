// The command bar: the same way round every place in a war or a campaign (along the top, or the bottom of a phone).
// Each place is a full-screen view under it; `travel` covers the change between two of them.
import './shell.css';

export type PlaceIcon = 'bridge' | 'map' | 'hangar' | 'pilots' | 'shipyard' | 'missions' | 'med';
export interface Place { id: string; label: string; icon: PlaceIcon; /** Something there needs the player: a count or "!". */ badge?: string; /** What the badge means, for a tooltip and screen readers. */ why?: string }
export interface Bar {
  places: Place[];
  /** The place on show. */
  on: string;
  /** Always in the same spot: turn, supplies... */
  stats: { label: string; value: string }[];
  /** The ☰ menu. */
  menu: { label: string; act(): void }[];
  go(id: string): void;
}

const PATHS: Record<PlaceIcon, string> = {
  bridge: '<path d="M3 15l4-8h10l4 8M3 15h18v4H3zM9 11h6"/>',
  map: '<circle cx="12" cy="12" r="3"/><ellipse cx="12" cy="12" rx="10" ry="4.5"/><circle cx="20" cy="9.4" r="1.2"/>',
  hangar: '<path d="M12 3l2 7 7 5v2l-7-2-1 4h-2l-1-4-7 2v-2l7-5z"/>',
  pilots: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-5 3.5-7 8-7s8 2 8 7"/>',
  shipyard: '<path d="M4 21V5h16v16M4 9h16M8 15l4-3 4 3-4 3z"/>',
  missions: '<circle cx="12" cy="12" r="8"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>',
  med: '<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/>',
};
const icon = (i: PlaceIcon) => `<svg viewBox="0 0 24 24" aria-hidden="true">${PATHS[i]}</svg>`;

let el: HTMLElement | null = null;
let shut: ((e: Event) => void) | null = null;

/** Show the bar, or bring it up to date. */
export function showBar(b: Bar) {
  if (!el) { el = document.createElement('header'); el.id = 'cmdbar'; }
  if (!el.isConnected) { document.body.append(el); document.body.classList.add('has-bar'); }
  // Redrawn as places change: keep the keyboard where it was.
  const held = el.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.place : undefined;
  el.innerHTML = `<nav aria-label="Places">${b.places.map((p) => `<button data-place="${p.id}" ${p.id === b.on ? 'class="on" aria-current="page"' : ''} ${p.why ? `title="${p.why}"` : ''}>
      ${icon(p.icon)}<span>${p.label}</span>${p.badge ? `<i${p.badge === "!" ? " class=\"bad\"" : ""}>${p.badge}</i>` : ''}${p.why ? `<span class="sr-only">${p.why}</span>` : ''}</button>`).join('')}</nav>
    <div class="cb-side"><ul>${b.stats.map((s) => `<li>${s.label} <b>${s.value}</b></li>`).join('')}</ul>
      <details class="cb-menu"><summary aria-label="Menu">☰</summary><div>${b.menu.map((m, i) => `<button data-menu="${i}">${m.label}</button>`).join('')}</div></details></div>`;
  el.querySelectorAll<HTMLButtonElement>('[data-place]').forEach((x) => { x.onclick = () => { if (x.dataset.place !== b.on) b.go(x.dataset.place!); }; });
  const menu = el.querySelector<HTMLDetailsElement>('.cb-menu')!;
  el.querySelectorAll<HTMLButtonElement>('[data-menu]').forEach((x) => { x.onclick = () => { menu.open = false; b.menu[Number(x.dataset.menu)].act(); }; });
  if (shut) removeEventListener('pointerdown', shut);
  addEventListener('pointerdown', shut = (e) => { if (!menu.contains(e.target as Node)) menu.open = false; });
  if (held) el.querySelector<HTMLElement>(`[data-place="${held}"]`)?.focus();
}

let sub: HTMLElement | null = null;
/** The tabs within a place, over the top of its view; null takes them away. */
export function showSub(b: { on: string; label: string; tabs: { id: string; label: string; badge?: string; why?: string }[]; go(id: string): void } | null) {
  document.body.classList.toggle('has-sub', !!b);
  if (!b) { sub?.remove(); return; }
  if (!sub) { sub = document.createElement('nav'); sub.id = 'subbar'; }
  if (!sub.isConnected) document.body.append(sub);
  sub.setAttribute('aria-label', b.label);
  const held = sub.contains(document.activeElement);
  sub.innerHTML = b.tabs.map((t) => `<button data-tab="${t.id}" ${t.id === b.on ? 'class="on" aria-current="page"' : ''}>${t.label}${t.badge ? `<i>${t.badge}</i><span class="sr-only">${t.why ?? ''}</span>` : ''}</button>`).join('');
  sub.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((x) => { x.onclick = () => { if (x.dataset.tab !== b.on) b.go(x.dataset.tab!); }; });
  if (held) sub.querySelector<HTMLElement>('.on')?.focus();
}

/** Take the bar away: a battle or the main menu is next. */
export function hideBar() {
  if (shut) removeEventListener('pointerdown', shut);
  shut = null;
  el?.remove();
  showSub(null);
  document.body.classList.remove('has-bar');
}

const calm = matchMedia('(prefers-reduced-motion: reduce)');
let trip = 0;
/**
 * Change places behind a short fade. The next place comes up at once when `swap` has run, so a quick second press
 * is never kept waiting: it just starts its own trip.
 */
export function travel(swap: () => void) {
  if (calm.matches) { swap(); return; }
  const mine = ++trip;
  let veil = document.getElementById('veil');
  if (!veil) { veil = document.createElement('div'); veil.id = 'veil'; document.body.append(veil); void veil.offsetWidth; }
  veil.classList.add('on');
  setTimeout(() => {
    if (mine !== trip) return;
    swap();
    requestAnimationFrame(() => requestAnimationFrame(() => { if (mine === trip) veil!.classList.remove('on'); }));
  }, 170);
}
