// Icons for fleet upgrades and commanders, in the same style as the squadron game's (../upgradeIcons.ts): a line
// glyph on a tile tinted by slot. Names are always shown beside them.
import { COMMANDERS, FLEET_UPGRADES, gearOf, type FleetUpgradeSlot } from '@xw/fleet';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export const SLOT_NAME: Record<FleetUpgradeSlot | 'commander', string> = {
  officer: 'Officer', gunnery: 'Gun crew', weapon: 'Weapon', hangar: 'Hangar', systems: 'Systems', commander: 'Commander',
};
const SLOT_COLOR: Record<FleetUpgradeSlot | 'commander', string> = {
  officer: '--slot-crew', gunnery: '--slot-gun', weapon: '--slot-ord', hangar: '--slot-ship', systems: '--slot-mod', commander: '--slot-talent',
};

const bust = '<circle cx="10" cy="8" r="3.5"/><path d="M3 21v-1.5A5.5 5.5 0 0 1 8.5 14h3a5.5 5.5 0 0 1 5.5 5.5V21"/>';
const shield = '<path d="M12 3 5 6v6c0 4 3 7 7 9 4-2 7-5 7-9V6z"/>';
/** A peaked cap over a collar: the commanders, each with their own mark on the chest. */
const officer = (mark: string) => `<path d="M6 7.5 7.5 3.5h9L18 7.5zM7 7.5c0 3.5 2 5.5 5 5.5s5-2 5-5.5"/><path d="M3 21.5c0-4 2.5-6.5 6-7M21 21.5c0-4-2.5-6.5-6-7"/>${mark}`;

/** 24×24 glyph bodies, by upgrade or commander id. */
const GLYPHS: Record<string, string> = {
  'veteran-helm': '<circle cx="12" cy="12" r="5.5"/><circle cx="12" cy="12" r="1.5"/><path d="M12 2v8.5M12 13.5V22M2 12h8.5M13.5 12H22M5 5l3 3M16 16l3 3M19 5l-3 3M8 16l-3 3"/>',
  'signals-officer': `${bust}<path d="M16 9.5a3 3 0 0 0 0-4M19 11.5a6.5 6.5 0 0 0 0-8"/>`,
  'damage-control-chief': `${bust}<path d="M19 3v6M16 6h6"/>`,
  'master-gunner': '<circle cx="12" cy="12" r="6.5"/><path d="M12 2.5v5M12 16.5v5M2.5 12h5M16.5 12h5"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/>',
  'flak-crews': '<path d="M5 20h9M7 20l1-5h3l1 5M9 15l6-8M11.5 16l6-8"/><path d="M19 2v3M21.5 4.5h-3M4 5v3M5.5 6.5h-3"/>',
  'forward-spotters': '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.8"/>',
  'long-turbolasers': '<rect x="2.5" y="8" width="6" height="8" rx="1.5"/><path d="M8.5 10.5h13M8.5 13.5h13M18.5 9v6"/>',
  'ion-batteries': '<circle cx="12" cy="12" r="8.5"/><path d="M13.5 5.5 9 12.5h6l-4.5 6"/>',
  'siege-missiles': '<path d="M4 7h11l4.5 2L15 11H4zM4 14h11l4.5 2-4.5 2H4zM4 7 2.5 5M4 11l-1.5 2M4 18l-1.5 2"/>',
  'hangar-crews': '<path d="M3 20V9l9-5 9 5v11"/><path d="M7 20v-8h10v8M12 13.5 9.5 18.5l2.5-1.2 2.5 1.2z"/>',
  'relay-antennas': '<path d="M12 12v9M8 21h8"/><circle cx="12" cy="10" r="2"/><path d="M7.5 14.5a6.5 6.5 0 0 1 0-9M16.5 5.5a6.5 6.5 0 0 1 0 9M4.5 17a10.5 10.5 0 0 1 0-14M19.5 3a10.5 10.5 0 0 1 0 14"/>',
  'strike-coordinator': '<path d="M12 2.5 8.5 10l3.5-1.7 3.5 1.7zM5.5 11.5 2 19l3.5-1.7L9 19zM18.5 11.5 15 19l3.5-1.7L22 19z"/>',
  'armor-belt': '<path d="M4 5h16v5H4zM4 14h16v5H4z"/><path d="M9 5v5M15 5v5M12 14v5M7 14v5M17 14v5"/>',
  'flank-shields': '<path d="M12 4 9.5 10v9h5v-9z"/><path d="M6 5c-3 4-3 10 0 14M18 5c3 4 3 10 0 14"/>',
  'emergency-shields': `${shield}<path d="M13 7l-3.5 5h4.5l-3 5"/>`,
  'blast-doors': '<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M12 4v4l-2.5 2.5L12 13l-2.5 2.5L12 18v2M6 9v6M18 9v6"/>',
  'maneuver-thrusters': '<path d="M12 3 8.5 9v6h7V9z"/><path d="M8.5 11H4.5M15.5 13h4M6 8.5 3.5 11 6 13.5M18 10.5l2.5 2.5-2.5 2.5M10 18v3M14 18v3"/>',
  voss: officer('<path d="M9.5 21.5 12 16.5l2.5 5M12 16.5v5"/>'),
  reth: officer('<path d="M12 16l-2.5 1v1.8c0 1.4 1 2.4 2.5 3.2 1.5-.8 2.5-1.8 2.5-3.2V17z"/>'),
  okoro: officer('<path d="M7.5 18.5 12 17l4.5 1.5L12 21.5z"/>'),
  venn: officer('<path d="M9.5 16.5l5 5M14.5 16.5l-5 5"/>'),
  tarrin: officer('<circle cx="12" cy="19" r="2.2"/><path d="M12 15.8v1M12 21.2v1M8.8 19h1M14.2 19h1"/>'),
  krell: officer('<path d="M12 16l.9 2.1 2.1.4-1.5 1.5.4 2.2-1.9-1.1-1.9 1.1.4-2.2L9 18.5l2.1-.4z"/>'),
};

export const gearName = (id: string) => gearOf(id)?.name ?? id;
const slotOf = (id: string): FleetUpgradeSlot | 'commander' | undefined => (COMMANDERS[id] ? 'commander' : FLEET_UPGRADES[id]?.slot);
export const hasGlyph = (id: string) => !!GLYPHS[id];

/** Its glyph, tinted by slot. Decorative: the name goes beside it. */
export const gearIcon = (id: string, size = 16) =>
  `<svg class="ui-ic" style="color:var(${SLOT_COLOR[slotOf(id) ?? 'systems']})" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${GLYPHS[id] ?? ''}</svg>`;

/** Its glyph on a slot-coloured tile; dashed when it's used up. */
export const gearBadge = (id: string, on = true) =>
  `<span class="ub ub-sm${on ? ' is-earned' : ''}" style="--c:var(${SLOT_COLOR[slotOf(id) ?? 'systems']})" aria-hidden="true">${gearIcon(id).replace(/ style="[^"]*"/, '')}</span>`;

/** Icon and name, for logs and odds lines. */
export const gearTag = (id: string) => `<span class="fl-geartag">${gearIcon(id, 14)}${esc(gearName(id))}</span>`;

/** A chip with its badge and name; hold or hover it for what it does. */
export function gearChip(id: string, uses?: number) {
  const left = uses === undefined ? '' : ` <small>${uses ? `${uses} left` : 'used up'}</small>`;
  const slot = slotOf(id);
  return `<span class="fl-gear${uses === 0 ? ' spent' : ''}" data-tip="${esc(gearName(id))}" data-help="${esc(`${slot ? `<b>${SLOT_NAME[slot]}.</b> ` : ''}${esc(gearOf(id)?.text ?? '')}`)}">${gearBadge(id, uses !== 0)}${esc(gearName(id))}${left}</span>`;
}
