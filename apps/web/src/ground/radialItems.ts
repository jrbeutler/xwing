// What goes on a soldier's ring: made from their class's abilities and what they can do just now.
import { blocked, CLASSES, targetsOf, type AbilityId, type GroundState, type Unit } from '@xw/ground';
import type { IconId } from './radialIcons';

export type Aimed = 'shoot' | 'sidearm' | 'suppress' | 'heal' | 'carry';
export type Thrown = 'grenade' | 'rocket';
export const AIMED: AbilityId[] = ['shoot', 'sidearm', 'suppress', 'heal', 'carry'];
export const THROWN: AbilityId[] = ['grenade', 'rocket'];

/** A new ability needs only a line here. `key` is its letter on a keyboard (1-4 pick soldiers). */
export const ITEMS: Record<AbilityId | 'move', { name: string; icon: IconId; about: string; key: string }> = {
  move: { name: 'Move', icon: 'move', key: 'm', about: 'Shows where they can go. Blue costs one action, yellow both.' },
  shoot: { name: 'Fire', icon: 'rifle', key: 'f', about: 'Aim at an enemy in sight. One action, and one attack a turn.' },
  sidearm: { name: 'Sidearm', icon: 'pistol', key: 'p', about: 'A pistol shot at an enemy close by. One action, and one attack a turn.' },
  overwatch: { name: 'Overwatch', icon: 'overwatch', key: 'o', about: 'Ends the turn. Fires at the first enemy who moves in sight.' },
  reload: { name: 'Reload', icon: 'reload', key: 'r', about: 'Fill the gun again. One action.' },
  hunker: { name: 'Hunker', icon: 'hunker', key: 'h', about: 'Ends the turn. Much harder to hit in cover.' },
  rungun: { name: 'Run & gun', icon: 'rungun', key: 'n', about: 'This turn, can still fire after a dash.' },
  suppress: { name: 'Suppress', icon: 'suppress', key: 'u', about: 'Ends the turn. The target aims worse (−30), and is shot at if it moves.' },
  grenade: { name: 'Grenade', icon: 'grenade', key: 'g', about: 'One action. Never misses. Hurts everyone near, and destroys soft cover.' },
  rocket: { name: 'Rocket', icon: 'rocket', key: 't', about: 'One action. A big blast at long range. Never misses.' },
  heal: { name: 'Heal', icon: 'heal', key: 'e', about: 'Treat a soldier beside them, or stop one bleeding out.' },
  plant: { name: 'Set charge', icon: 'plant', key: 'c', about: 'Set the charge on the reactor, then get out.' },
  carry: { name: 'Carry', icon: 'carry', key: 'y', about: 'Pick up the downed soldier beside them.' },
  evac: { name: 'Get out', icon: 'evac', key: 'x', about: 'Leave the mission from the way out.' },
};
/** The things that only the right moment offers: they stand out. */
const SITUATIONAL: AbilityId[] = ['plant', 'carry', 'evac'];
export const MOST = 8;

export interface Item {
  id: AbilityId | 'move'; name: string; icon: IconId; about: string; key: string;
  /** Why it can't be used now, or null. */
  why: string | null;
  /** Ammo, uses left or rounds to wait. */
  left: string;
  /** How many it could be used on, for things that are aimed. */
  count: number | null;
  hot: boolean;
}

export function ringItems(s: GroundState, u: Unit): Item[] {
  const c = CLASSES[u.cls], dry = !u.ammo && c.abilities.includes('reload');
  const item = (id: AbilityId): Item => {
    const no = blocked(s, u, id), aimed = AIMED.includes(id), count = aimed && !no ? targetsOf(s, u, id as Aimed).length : null;
    const gun = id === 'shoot', info = ITEMS[id] ?? { name: id, icon: 'item', about: '', key: '' };
    return {
      ...info, id, count, hot: SITUATIONAL.includes(id), name: gun ? c.weapon.name : info.name, icon: gun ? c.weapon.kind : info.icon,
      why: no ?? (count === 0 ? (id === 'heal' ? 'Nobody hurt beside them' : 'No enemy in sight') : null),
      left: gun ? `${u.ammo}/${c.weapon.clip}` : id in c.uses ? `×${u.uses[id] ?? 0}` : id === 'rungun' && u.cooldown ? `${u.cooldown} rds` : '',
    };
  };
  const move: Item = { ...ITEMS.move, id: 'move', why: u.ap < 1 ? 'No actions left' : null, left: '', count: null, hot: false };
  // An empty gun gives its place to reloading it.
  const empty = dry ? item('reload') : null;
  const gun = empty ? { ...empty, hot: !empty.why, left: `0/${c.weapon.clip}` } : item('shoot');
  const rest = c.abilities
    .filter((a) => a !== 'shoot' && !(a === 'reload' && (dry || u.ammo >= c.weapon.clip)) && !(a in c.uses && !u.uses[a]))
    .map(item);
  for (const a of SITUATIONAL) if (!blocked(s, u, a) && (a !== 'carry' || targetsOf(s, u, 'carry').length)) rest.push(item(a));
  // Spent soldiers are offered little but what still works; a crowded ring loses the least useful first.
  let out = [move, gun, ...rest.filter((i) => u.ap > 0 || !i.why)];
  const spare = [...out.slice(2).filter((i) => i.why).reverse(), ...['hunker', 'reload', 'overwatch'].flatMap((id) => out.slice(2).filter((i) => i.id === id && !i.why))];
  for (const i of spare) if (out.length > MOST) out = out.filter((x) => x !== i);
  return out;
}
