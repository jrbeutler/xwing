// The ring's icons: one hand, drawn on a 24-unit square with a round 1.7 line, in the colour of the text around them.
const ICONS = {
  move: '<path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>',
  rifle: '<path d="M2 10h13v-1h7v3h-6l-1 2h-3l-1 5H8l1-5H7l-2 2H2z"/>',
  shotgun: '<path d="M2 9h20v3H2zM11 14h7M2 12v5l6-3 1-2"/>',
  cannon: '<path d="M3 8h9v8H3zM12 9h10M12 12h10M12 15h10M6 16l-2 5"/>',
  sniper: '<path d="M2 12h20M7 12l-2 6H2v-5M10 12l-1 5M9 6h8v3H9zM11 9v3M15 9v3"/>',
  melee: '<path d="M20 3 9.5 13.5l1.5 1.5L21 5z"/><path d="m7 12 5 5M8.5 15.5 4 20"/>',
  pistol: '<path d="M4 6h17v5h-9l-1 2H9l-1 7H4l2-9-2-2z"/>',
  revive: '<path d="M12 20S4 15 4 9a4 4 0 0 1 8-1 4 4 0 0 1 8 1c0 6-8 11-8 11zM5 12h4l2-3 2 5 1-2h5"/>',
  overwatch: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  hunker: '<path d="M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6zM8 12h8"/>',
  rungun: '<path d="M4 5l7 7-7 7M12 5l7 7-7 7"/>',
  suppress: '<path d="M3 6h10M3 12h13M3 18h10M16 4l3 2-3 2M19 10l3 2-3 2M16 16l3 2-3 2"/>',
  grenade: '<circle cx="11" cy="15" r="6"/><path d="M9 6h4v3H9zM13 7l5-2 2 5M8 15h6"/>',
  rocket: '<path d="M14 4c3-2 6-1 6-1s1 3-1 6l-7 7-5-5zM8 13l-4 1 3-5h4M11 16l-1 4 5-3v-4M6 18l-3 3"/>',
  strike: '<path d="M12 2l2 6 7 4v2l-7-1-1 4 2 2H9l2-2-1-4-7 1v-2l7-4z"/><path d="M5 22h14"/>',
  heal: '<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/>',
  plant: '<path d="M3 11h18v9H3zM7 11V8h7M17 3v3M21 5l-2 2M13 4l1.5 2"/><circle cx="12" cy="15.5" r="2.2"/>',
  carry: '<circle cx="9" cy="5" r="2.5"/><path d="M9 8v7l-3 6M9 15l3 6M9 11l6-2M13 5h8M15 9l5 2"/>',
  evac: '<path d="M11 4H4v16h7M9 12h12M16 7l5 5-5 5"/>',
  item: '<path d="M12 3l8 5v8l-8 5-8-5V8zM4 8l8 5 8-5M12 13v8"/>',
  random: '<path d="M4 4h16v16H4z"/><path d="M8.5 8.5h.01M15.5 8.5h.01M12 12h.01M8.5 15.5h.01M15.5 15.5h.01" stroke-width="2.6"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  prev: '<path d="M15 5l-7 7 7 7"/>',
  next: '<path d="M9 5l7 7-7 7"/>',
};
export type IconId = keyof typeof ICONS;
export const icon = (id: IconId) => `<svg class="xicon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[id] ?? ICONS.item}</svg>`;
