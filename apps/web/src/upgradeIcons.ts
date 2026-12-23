// Icons for gear and ships the squadron can earn: slot badges (a tinted tile holding a line glyph, solid once
// earned) and loot tiles (a card with a bigger duotone glyph, the name under it, lit once earned). Items are
// upgrade ids or `ship:<hull>`, as in the campaign's checklist and grants. Names always stay available as text:
// a badge carries a title and an aria-label; a tile shows the name. An item with no glyph falls back to its slot's
// glyph, then to its initials.
import { SHIP_TYPES, UPGRADES, itemName, type Grant, type SlotType } from '@xw/engine';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

// 24×24 glyph bodies: stroke = currentColor. Parts with class "f" are fills only, shown in loot tiles (duotone).
const missile = '<path class="f" d="M6 10h10l4.5 2-4.5 2H6z"/><path d="M6 10h10l4.5 2-4.5 2H6z"/><path d="M8 10 6 6.5H4.5L6 10M8 14l-2 3.5H4.5L6 14"/><path d="M3 12H1.5"/>';
const torpedo = '<circle class="f" cx="15.5" cy="12" r="4.5"/><circle cx="15.5" cy="12" r="4.5"/><circle cx="15.5" cy="12" r="1.6" fill="currentColor"/><path d="M2.5 12h7M4 8.5h6M4 15.5h6"/>';
const shield = 'M12 3 5 6v6c0 4 3 7 7 9 4-2 7-5 7-9V6z';
const bust = '<circle class="f" cx="12" cy="7.5" r="3.5"/><circle cx="12" cy="7.5" r="3.5"/><path d="M4.5 21v-1.5a5.5 5.5 0 0 1 5.5-5.5h4a5.5 5.5 0 0 1 5.5 5.5V21"/>';
const reticle = (cx: number, cy: number, r: number) =>
  `<circle cx="${cx}" cy="${cy}" r="${r}"/><path d="M${cx} ${cy - r - 2}v3M${cx} ${cy + r - 1}v3M${cx - r - 2} ${cy}h3M${cx + r - 1} ${cy}h3"/>`;
const bolt = (x: number, y: number, s = 1) => // a lightning bolt, top at (x, y), about 4×10 at s = 1
  `<path d="M${x} ${y}l${-3 * s} ${5.5 * s}h${4 * s}l${-3 * s} ${6.5 * s}"/>`;
const dome = (y = 18) => `<path class="f" d="M5 ${y}a7 7 0 0 1 14 0z"/><path d="M3 ${y}h18M5 ${y}a7 7 0 0 1 14 0"/>`;
const bombCase = '<circle class="f" cx="11" cy="14" r="6.5"/><circle cx="11" cy="14" r="6.5"/><path d="M15.5 9.5 18 7"/><path d="M19 3v1.5M22 6.5h-1.5M21.3 4.2l-1 1"/>';
const droidBody = '<path class="f" d="M6 11a6 6 0 0 1 12 0v7H6z"/><path d="M6 11a6 6 0 0 1 12 0v7H6z"/><path d="M6 11h12"/><circle cx="12" cy="7.5" r="1.3" fill="currentColor"/><path d="M4 13v7M20 13v7M3 20h2.5M18.5 20H21M10 14h4"/>';

/** A glyph per upgrade id. */
const UPGRADE_GLYPHS: Record<string, string> = {
  // Talents: pilot skills.
  marksman: `${reticle(12, 12, 6.5)}<circle class="f" cx="12" cy="12" r="6.5"/><circle cx="12" cy="12" r="1.8" fill="currentColor"/>`,
  'crack-shot': `<path class="f" d="${shield}"/><path d="${shield}"/><path d="M12.5 4.5 10 10l3.5 2-2.5 6.5"/>`,
  elusive: '<path class="f" d="M16 3 10.5 19l5.5-3 5.5 3z"/><path d="M16 3 10.5 19l5.5-3 5.5 3z"/><path d="M8 6 4.5 16M6.5 18.5 6 20M4 5 2.5 9"/>',
  outmaneuver: '<path class="f" d="M6 20V10a6 6 0 0 1 12 0v5"/><path d="M6 20V10a6 6 0 0 1 12 0v5"/><path d="M14.5 12.5 18 16l3.5-3.5"/><path d="M9.5 20H3"/>',
  hotshot: '<path class="f" d="M12 2.5c.5 3.5 6 6 6 11.5a6 6 0 0 1-12 0c0-3 1.5-4.5 2.5-6.5.8 1.8 1.5 3 2.8 3.5C11.5 8 12 5.5 12 2.5z"/><path d="M12 2.5c.5 3.5 6 6 6 11.5a6 6 0 0 1-12 0c0-3 1.5-4.5 2.5-6.5.8 1.8 1.5 3 2.8 3.5C11.5 8 12 5.5 12 2.5z"/><path d="M12 20a2.5 2.5 0 0 1-2.5-2.5c0-1.5 1.5-2.5 2.5-4 1 1.5 2.5 2.5 2.5 4A2.5 2.5 0 0 1 12 20z"/>',
  'ordnance-specialist': '<path class="f" d="M5 5h10l4.5 2-4.5 2H5z"/><path d="M5 5h10l4.5 2-4.5 2H5z"/><path d="M2 7h1M6 15.5l6-3 6 3M6 20.5l6-3 6 3"/>',
  'payload-expert': `${bombCase}<path d="M11 11v6M8 14h6"/>`,
  'steady-gunner': '<path d="M20 12a8 8 0 1 1-3-6.2"/><path d="M20.5 2.5 20 7l-4.5-.5"/><circle class="f" cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/>',
  'signal-jammer': '<path d="M5 17a9 9 0 0 1 0-10M8 14.5a5 5 0 0 1 0-5M19 7a9 9 0 0 1 0 10M16 9.5a5 5 0 0 1 0 5"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><path d="M4 21 20 3"/>',
  'damage-control': '<path class="f" d="M14.5 5.5a4 4 0 0 0-5 5L4 16l4 4 5.5-5.5a4 4 0 0 0 5-5l-2.5 2.5-3-1-1-3 2.5-2.5z"/><path d="M14.5 5.5a4 4 0 0 0-5 5L4 16l4 4 5.5-5.5a4 4 0 0 0 5-5l-2.5 2.5-3-1-1-3 2.5-2.5z"/>',
  // Torpedoes and missiles.
  'proton-torpedoes': torpedo,
  'ion-torpedoes': `<circle class="f" cx="15" cy="12" r="5.5"/><circle cx="15" cy="12" r="5.5"/>${bolt(16.5, 7.5, 0.85)}<path d="M2.5 12h6M3.5 8h5M3.5 16h5"/>`,
  'concussion-missiles': missile,
  'rocket-pods': '<path class="f" d="M4 3.5h10l4 2.5-4 2.5H4zM4 15.5h10l4 2.5-4 2.5H4z"/><path d="M4 3.5h10l4 2.5-4 2.5H4zM4 15.5h10l4 2.5-4 2.5H4zM7 9.5h10l4 2.5-4 2.5H7z"/><path d="M1.5 6h1M1.5 18h1M4 12h1.5"/>',
  // Turrets.
  'dorsal-turret': `${dome()}<path d="M10.5 11.5 16 5M13.5 12.5 19 7"/><path d="M5 21h14"/>`,
  'ion-turret': `<path class="f" d="M3 18a6 6 0 0 1 12 0z"/><path d="M1.5 18h15M3 18a6 6 0 0 1 12 0"/><path d="M9 12 13 8"/>${bolt(20, 3, 0.9)}<path d="M5 21h8"/>`,
  // Devices.
  'proton-bomb': `${bombCase}<circle cx="11" cy="14" r="2.3" fill="currentColor"/>`,
  'ion-bomb': `${bombCase}${bolt(12.3, 9.8, 0.75)}`,
  'proximity-mine': '<circle class="f" cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4M5 5l2.8 2.8M16.2 16.2 19 19M19 5l-2.8 2.8M7.8 16.2 5 19"/>',
  // Cannons.
  'heavy-laser-cannon': '<rect class="f" x="2" y="7.5" width="7" height="9" rx="1.5"/><rect x="2" y="7.5" width="7" height="9" rx="1.5"/><path d="M9 10h7v4H9"/><path d="M16 12h1.5M19.5 12h3"/><path d="M19 8.5l1.5 1M19 15.5l1.5-1"/>',
  'ion-cannon': `<rect class="f" x="2.5" y="9" width="8" height="6" rx="1.5"/><rect x="2.5" y="9" width="8" height="6" rx="1.5"/><path d="M10.5 12h4"/><path d="M19 5l-3 6h4l-3 7"/>`,
  autocannon: '<rect class="f" x="2.5" y="8" width="7" height="8" rx="1.5"/><rect x="2.5" y="8" width="7" height="8" rx="1.5"/><path d="M9.5 9.5h9M9.5 12h11M9.5 14.5h9"/><path d="M21.5 8.5l1-1M21.5 15.5l1 1"/>',
  // Crew.
  'tactical-officer': `${bust}<path d="M9 19.5l3-2.2 3 2.2"/>`,
  'combat-medic': '<path class="f" d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/><path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/>',
  'intelligence-agent': '<path class="f" d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="1" fill="currentColor"/>',
  // Gunners.
  'second-gunner': `<circle class="f" cx="9" cy="9" r="5"/>${reticle(9, 9, 5)}<circle cx="15.5" cy="15.5" r="4.5"/><circle cx="15.5" cy="15.5" r="1.3" fill="currentColor"/>`,
  'gunnery-chief': `<circle class="f" cx="12" cy="12" r="7"/>${reticle(12, 12, 7)}<path d="M8.8 11.5 12 9l3.2 2.5M8.8 15 12 12.5l3.2 2.5"/>`,
  // Droids.
  'repair-droid': droidBody,
  'patch-droid': '<path class="f" d="M5.6 13.9 13.9 5.6a3 3 0 0 1 4.5 4.5l-8.3 8.3a3 3 0 0 1-4.5-4.5z"/><path d="M5.6 13.9 13.9 5.6a3 3 0 0 1 4.5 4.5l-8.3 8.3a3 3 0 0 1-4.5-4.5z"/><path d="M9.5 9.5 14.5 14.5"/><circle cx="11" cy="12" r=".7" fill="currentColor"/><circle cx="12" cy="11" r=".7" fill="currentColor"/><circle cx="13" cy="12" r=".7" fill="currentColor"/><circle cx="12" cy="13" r=".7" fill="currentColor"/>',
  'nav-droid': '<circle cx="12" cy="12" r="9"/><path class="f" d="M15.5 8.5 13.4 13.4 8.5 15.5l2.1-4.9z"/><path d="M15.5 8.5 13.4 13.4 8.5 15.5l2.1-4.9z"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2"/>',
  // Sensors.
  'fire-control-system': '<path d="M3.5 9V3.5H9M15 3.5h5.5V9M20.5 15v5.5H15M9 20.5H3.5V15"/><circle class="f" cx="12" cy="12" r="3.5"/><circle cx="12" cy="12" r="3.5"/><circle cx="12" cy="12" r="1.1" fill="currentColor"/>',
  'targeting-computer': '<rect class="f" x="7" y="7" width="10" height="10" rx="1.5"/><rect x="7" y="7" width="10" height="10" rx="1.5"/><path d="M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4"/><path d="M10 12h4"/>',
  'collision-scanner': '<path class="f" d="M12 12V3a9 9 0 0 1 9 9z"/><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/><path d="M12 12 18.4 5.6"/><circle cx="8" cy="15.5" r="1.4" fill="currentColor"/><circle cx="16" cy="16" r=".9" fill="currentColor"/>',
  // Modifications.
  'hull-plating': '<path d="M12 2.5 20.5 7.5v9L12 21.5 3.5 16.5v-9z"/><path class="f" d="M12 7 16.5 9.5v5L12 17l-4.5-2.5v-5z"/><path d="M12 7 16.5 9.5v5L12 17l-4.5-2.5v-5z"/><circle cx="7" cy="8.5" r=".8" fill="currentColor"/><circle cx="17" cy="8.5" r=".8" fill="currentColor"/><circle cx="7" cy="15.5" r=".8" fill="currentColor"/><circle cx="17" cy="15.5" r=".8" fill="currentColor"/>',
  'shield-booster': `<path class="f" d="${shield}"/><path d="${shield}"/><path d="M12 9v6M9 12h6"/>`,
  'stealth-coating': '<path class="f" d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><path d="M2 12s4-7 10-7c1.6 0 3 .4 4.3 1M22 12s-4 7-10 7c-1.6 0-3-.4-4.3-1"/><path d="M9.5 14.5a3 3 0 0 1 5-5"/><path d="M4 20 20 4"/>',
};

/** A glyph per hull (top views, nose up). */
const SHIP_GLYPHS: Record<string, string> = {
  /** Javelin: an interceptor wedge. */
  javelin: '<path d="M12 3 4 20l8-4 8 4z"/><path d="M12 3v13"/><path class="f" d="M12 3 4 20l8-4 8 4z"/>',
  /** Kestrel: a long fuselage, wings with a gun at each tip. */
  kestrel: '<path class="f" d="M12 2.5l1.7 4V18L12 21l-1.7-3V6.5z"/><path d="M12 2.5l1.7 4V18L12 21l-1.7-3V6.5z"/><path d="M10.3 12.5H4.5v3.5l5.8-1M13.7 12.5h5.8v3.5l-5.8-1"/><path d="M4.5 7.5v10M19.5 7.5v10"/>',
  /** Wasp: a round cockpit between bent wings. */
  wasp: '<circle class="f" cx="12" cy="12" r="3.2"/><circle cx="12" cy="12" r="3.2"/><path d="M8.8 12H6M15.2 12H18"/><path d="M7.5 3.5 5 12l2.5 8.5M16.5 3.5 19 12l-2.5 8.5"/>',
  /** Anvil: a cockpit on a neck between two engine nacelles. */
  anvil: '<path class="f" d="M12 2.5c-1.4 0-2.3 1-2.3 2.8V10h4.6V5.3c0-1.8-.9-2.8-2.3-2.8z"/><path d="M12 2.5c-1.4 0-2.3 1-2.3 2.8V10h4.6V5.3c0-1.8-.9-2.8-2.3-2.8zM10.5 10v7h3v-7"/><path d="M7.5 12h9"/><rect x="4.5" y="8" width="3" height="13" rx="1.5"/><rect x="16.5" y="8" width="3" height="13" rx="1.5"/>',
  /** Bulwark: a heavy gunship with a turret on top. */
  bulwark: '<path class="f" d="M9 3h6l1 4v3h4l1 2v5l-1 1h-4v1.5L15 21H9l-1-2.5V18H4l-1-1v-5l1-2h4V7z"/><path d="M9 3h6l1 4v3h4l1 2v5l-1 1h-4v1.5L15 21H9l-1-2.5V18H4l-1-1v-5l1-2h4V7z"/><circle cx="12" cy="13" r="2.3"/><path d="M12 10.7V6.5"/>',
  /** Wayfarer: a broad freighter with its cockpit forward. */
  wayfarer: '<path class="f" d="M8 9a6.4 6.4 0 1 0 8 0z"/><path d="M8 9V3h2.5v4.8h3V3H16v6"/><path d="M8 9a6.4 6.4 0 1 0 8 0"/><circle cx="12" cy="14" r="2.2"/><path d="M18.2 11h2.3v3h-2"/>',
  /** Medevac Tender: a long hull with a medical cross. */
  medic: '<rect class="f" x="6" y="2.5" width="12" height="19" rx="4"/><rect x="6" y="2.5" width="12" height="19" rx="4"/><path d="M12 8v8M8 12h8"/>',
};

/** A generic glyph per slot, for upgrades without their own. */
const SLOT_GLYPHS: Record<SlotType | 'ship', string> = {
  talent: '<path class="f" d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4l-5.3 3 1.2-6-4.5-4.1 6-.7z"/><path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4l-5.3 3 1.2-6-4.5-4.1 6-.7z"/>',
  modification: '<path class="f" d="M12 2.5 20.5 7.5v9L12 21.5 3.5 16.5v-9z"/><path d="M12 2.5 20.5 7.5v9L12 21.5 3.5 16.5v-9z"/><circle cx="12" cy="12" r="3.5"/>',
  missile, torpedo,
  turret: `${dome()}<path d="M12 11 19 4"/>`,
  device: bombCase,
  cannon: '<rect class="f" x="2.5" y="8" width="8" height="8" rx="1.5"/><rect x="2.5" y="8" width="8" height="8" rx="1.5"/><path d="M10.5 12h11"/>',
  crew: bust,
  gunner: `${bust}<circle cx="18.5" cy="5.5" r="2.5"/>`,
  droid: droidBody,
  sensor: '<path d="M5 19a10 10 0 0 1 0-14M8.5 15.5a5 5 0 0 1 0-7M19 5a10 10 0 0 1 0 14M15.5 8.5a5 5 0 0 1 0 7"/><circle class="f" cx="12" cy="12" r="2"/><circle cx="12" cy="12" r="2"/>',
  ship: SHIP_GLYPHS.javelin,
};

/** Colors (CSS vars in style.css) by slot. */
const SLOT_COLOR: Record<SlotType | 'ship', string> = {
  missile: '--slot-ord', torpedo: '--slot-ord', device: '--slot-ord', cannon: '--slot-gun', turret: '--slot-gun',
  modification: '--slot-mod', crew: '--slot-crew', gunner: '--slot-crew', droid: '--slot-crew', talent: '--slot-talent',
  sensor: '--slot-sensor', ship: '--slot-ship',
};
const SLOT_LABEL: Record<SlotType | 'ship', string> = {
  talent: 'Talent', modification: 'Modification', missile: 'Missile', torpedo: 'Torpedo', turret: 'Turret', device: 'Device',
  cannon: 'Cannon', crew: 'Crew', gunner: 'Gunner', droid: 'Droid', sensor: 'Sensor', ship: 'Ship',
};

export interface ItemInfo {
  /** "Hull Plating", "Javelin Interceptor"; the id itself when unknown. */
  name: string;
  /** The upgrade's slot, `ship` for a ship, undefined when unknown. */
  slot?: SlotType | 'ship';
  /** "Modification", "Ship"; empty when unknown. */
  slotLabel: string;
  /** The CSS var holding the slot's color ("--slot-mod"). */
  colorVar: string;
}

const hullOfItem = (item: string) => (item.startsWith('ship:') ? item.slice(5) : undefined);

/** An item's name, slot and color. Never throws: unknown items get their id as name and a muted color. */
export function itemInfo(item: string): ItemInfo {
  const slot: ItemInfo['slot'] = hullOfItem(item) !== undefined ? 'ship' : UPGRADES[item]?.slot;
  return { name: itemName(item), slot, slotLabel: slot ? SLOT_LABEL[slot] ?? '' : '', colorVar: slot ? SLOT_COLOR[slot] ?? '--muted' : '--muted' };
}

/** Where an item's glyph comes from: its own, its slot's (or ship class's), or none (initials are shown). */
export function glyphFor(item: string): { kind: 'item' | 'slot' | 'initials'; body: string } {
  const hull = hullOfItem(item);
  if (hull !== undefined) {
    if (SHIP_GLYPHS[hull]) return { kind: 'item', body: SHIP_GLYPHS[hull] };
    const cls = SHIP_TYPES[hull]?.class;
    return { kind: 'slot', body: cls === 'bomber' ? SHIP_GLYPHS.anvil : cls === 'freighter' ? SHIP_GLYPHS.wayfarer : SLOT_GLYPHS.ship };
  }
  if (UPGRADE_GLYPHS[item]) return { kind: 'item', body: UPGRADE_GLYPHS[item] };
  const slot = UPGRADES[item]?.slot;
  if (slot && SLOT_GLYPHS[slot]) return { kind: 'slot', body: SLOT_GLYPHS[slot] };
  return { kind: 'initials', body: '' };
}

/** Up to two initials of a name: "Tactical Officer" → "TO", "Fire-Control System" → "FC". */
export const initials = (name: string) =>
  name.split(/[\s\-_:]+/).filter(Boolean).slice(0, 2).map((w) => [...w][0]!.toUpperCase()).join('') || '?';

/** An item's icon: its SVG glyph at `size` px, or its initials. Decorative (the caller supplies the name). `tint`: in its slot's color. */
export function itemIcon(item: string, size = 24, tint = false): string {
  const style = tint ? ` style="color:var(${itemInfo(item).colorVar})"` : '';
  const g = glyphFor(item);
  if (g.kind === 'initials') return `<span class="ub-fb"${style} aria-hidden="true">${esc(initials(itemInfo(item).name))}</span>`;
  return `<svg class="ui-ic"${style} viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${g.body.replaceAll('class="f"', 'class="f" stroke="none"')}</svg>`;
}

export interface BadgeOpts {
  /** Solid and glowing (earned); otherwise dashed and faint. */
  earned?: boolean;
  /** `md` (40 px, for lists) or `sm` (24 px, inline). Default `md`. */
  size?: 'sm' | 'md';
  /** Tooltip; defaults to the name and slot. */
  title?: string;
  /** The name is already visible next to the badge: hide it from assistive tech (no role or aria-label). */
  decorative?: boolean;
}

/** Style B: a slot-colored tile holding the item's glyph (or initials), with the name as title and aria-label. */
export function badge(item: string, opts: BadgeOpts = {}): string {
  const info = itemInfo(item), size = opts.size ?? 'md';
  const title = opts.title ?? (info.slotLabel ? `${info.name} · ${info.slotLabel}` : info.name);
  const a11y = opts.decorative ? 'aria-hidden="true"' : `role="img" aria-label="${esc(info.name)}"`;
  return `<span class="ub ub-${size}${opts.earned ? ' is-earned' : ''}" style="--c:var(${info.colorVar})" ${a11y} title="${esc(title)}">${itemIcon(item, size === 'sm' ? 16 : 24)}</span>`;
}

/** Small square pips: `have` of `count` filled (in the item's color when given). */
export function pips(have: number, count: number, item?: string): string {
  const n = Math.max(0, Math.min(have, count));
  const style = item ? ` style="--c:var(${itemInfo(item).colorVar})"` : '';
  return `<span class="ub-pips"${style} role="img" aria-label="${n} of ${count}" title="${n} of ${count}">${Array.from({ length: count }, (_, i) => `<i class="ub-pip${i < n ? ' on' : ''}"></i>`).join('')}</span>`;
}

export interface LootOpts {
  /** How many units: shown as ×N. */
  count: number;
  /** How many are held: shows pips when given. */
  have?: number;
  /** Lit (colored, glowing) when earned; dim and grey otherwise. */
  earned: boolean;
  /** Given names of the units (ships): shown in the title and under the name. */
  names?: string[];
}

/** Style C: a card with a big duotone glyph in a glow, the name under it and ×N in the corner. */
export function lootTile(item: string, o: LootOpts): string {
  const info = itemInfo(item), names = (o.names ?? []).join(', ');
  const title = `${info.name}${info.slotLabel ? ` · ${info.slotLabel}` : ''}${names ? ` (${names})` : ''}${o.count > 1 ? ` ×${o.count}` : ''}`;
  const x = o.count > 1
    ? `<span class="loot-x" aria-hidden="true">×${o.count}</span><span class="sr-only">×${o.count}, ${o.earned ? 'earned' : 'not yet earned'}</span>`
    : `<span class="sr-only">${o.earned ? 'earned' : 'not yet earned'}</span>`;
  return `<div class="loot-tile${o.earned ? ' is-earned' : ''}" style="--c:var(${info.colorVar})" title="${esc(title)}">
    ${x}
    <div class="loot-art">${itemIcon(item, 36)}</div>
    <div class="loot-name">${esc(info.name)}</div>${names ? `<div class="loot-names">${esc(names)}</div>` : ''}${o.have !== undefined ? pips(o.have, o.count) : ''}
  </div>`;
}

/** A wrapping grid of loot tiles. */
export function lootGrid(items: ({ item: string } & LootOpts)[]): string {
  return items.length ? `<div class="loot-grid">${items.map((x) => lootTile(x.item, x)).join('')}</div>` : '';
}

/** A grant as items with counts, ships first (`ship:<hull>`); repeated units collapse into one entry, ships keeping their given names. */
export function grantItems(g: Grant | undefined): { item: string; count: number; names?: string[] }[] {
  const out: { item: string; count: number; names?: string[] }[] = [];
  const add = (item: string, name?: string) => {
    let e = out.find((x) => x.item === item);
    if (e) e.count++; else out.push(e = { item, count: 1 });
    if (name) (e.names ??= []).push(name);
  };
  for (const s of g?.ships ?? []) add(`ship:${s.hull}`, s.name);
  for (const u of g?.upgrades ?? []) add(u);
  return out;
}
