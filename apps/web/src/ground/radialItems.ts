// What goes on a soldier's ring: made from their class's abilities and what they can do just now.
import { abilitiesOf, blocked, CLASSES, costOf, targetsOf, type AbilityId, type GroundState, type Unit } from '@xw/ground';
import type { IconId } from './radialIcons';

export type Aimed = 'shoot' | 'sidearm' | 'melee' | 'suppress' | 'heal' | 'revive' | 'carry';
export type Thrown = 'grenade' | 'rocket' | 'strike';
export const AIMED: AbilityId[] = ['shoot', 'sidearm', 'melee', 'suppress', 'heal', 'revive', 'carry'];
/** Aimed at comrades. */
export const FRIENDLY: AbilityId[] = ['heal', 'revive', 'carry'];
export const THROWN: AbilityId[] = ['grenade', 'rocket', 'strike'];

/** A new ability needs only a line here. `key` is its letter on a keyboard (1-4 pick soldiers). */
export const ITEMS: Record<AbilityId | 'move', { name: string; icon: IconId; about: string; key: string }> = {
  move: { name: 'Move', icon: 'move', key: 'm', about: 'Shows where they can go. Blue takes one action, yellow two, violet three.' },
  shoot: { name: 'Fire', icon: 'rifle', key: 'f', about: 'Aim at an enemy in sight. Fire as often as there are actions for.' },
  sidearm: { name: 'Sidearm', icon: 'pistol', key: 'p', about: 'A pistol shot at an enemy close by. Fire as often as there are actions for.' },
  melee: { name: 'Melee', icon: 'melee', key: 'k', about: 'Strike an enemy right beside them. One action. Cover is no help against it.' },
  overwatch: { name: 'Overwatch', icon: 'overwatch', key: 'o', about: 'Needs one action and ends the turn. Fires at the first enemy who moves in sight, with +10 aim. A hit stops them and ends their turn.' },
  revive: { name: 'Revive', icon: 'revive', key: 'r', about: 'Get the downed soldier beside them up again, with half their health and one action.' },
  hunker: { name: 'Hunker', icon: 'hunker', key: 'h', about: 'Ends the turn. Much harder to hit in cover.' },
  rungun: { name: 'Run & gun', icon: 'rungun', key: 'n', about: 'One extra action this turn. Then it needs a few rounds.' },
  suppress: { name: 'Suppress', icon: 'suppress', key: 'u', about: 'Ends the turn. The target aims worse (−30), and is shot at if it moves.' },
  grenade: { name: 'Grenade', icon: 'grenade', key: 'g', about: 'One action. Never misses. Hurts everyone near, and destroys soft cover.' },
  rocket: { name: 'Rocket', icon: 'rocket', key: 't', about: 'One action. A big blast at long range. Never misses.' },
  strike: { name: 'Air strike', icon: 'strike', key: 'i', about: 'One action. Marks a 3 by 3 area in sight. The fighters hit it when the turn ends, friends included.' },
  heal: { name: 'Stim pack', icon: 'heal', key: 'e', about: 'Give 4 health back, to themselves or a soldier beside them. One action.' },
  plant: { name: 'Set charge', icon: 'plant', key: 'c', about: 'Set the charge on the reactor, then get everyone to the way out.' },
  carry: { name: 'Carry', icon: 'carry', key: 'y', about: 'Pick up the downed soldier beside them.' },
  evac: { name: 'Leave now', icon: 'evac', key: 'x', about: 'Everyone standing is at the way out. Leave without whoever is down.' },
};
/** The things that only the right moment offers: they stand out. */
const SITUATIONAL: AbilityId[] = ['melee', 'revive', 'plant', 'carry', 'evac'];
export const MOST = 8;

export interface Item {
  id: AbilityId | 'move'; name: string; icon: IconId; about: string; key: string;
  /** Why it can't be used now, or null. */
  why: string | null;
  /** Actions to fire, uses left or rounds to wait. */
  left: string;
  /** How many it could be used on, for things that are aimed. */
  count: number | null;
  hot: boolean;
}

export function ringItems(s: GroundState, u: Unit): Item[] {
  const c = CLASSES[u.cls];
  const item = (id: AbilityId): Item => {
    const no = blocked(s, u, id), aimed = AIMED.includes(id), count = aimed && !no ? targetsOf(s, u, id as Aimed).length : null;
    const gun = id === 'shoot', info = ITEMS[id] ?? { name: id, icon: 'item', about: '', key: '' };
    return {
      ...info, id, count, hot: SITUATIONAL.includes(id), name: gun ? c.weapon.name : info.name, icon: gun ? c.weapon.kind : info.icon,
      why: no ?? (count === 0 ? (id === 'heal' ? 'Nobody hurt beside them' : 'No enemy in sight') : null),
      left: gun ? `${costOf(u, id)} ${costOf(u, id) > 1 ? 'actions' : 'action'}` : id in u.uses ? `×${u.uses[id] ?? 0}` : id === 'strike' ? `×${s.strikes}` : id === 'rungun' && u.cooldown ? `${u.cooldown} rds` : '',
    };
  };
  const move: Item = { ...ITEMS.move, id: 'move', why: u.ap < 1 ? 'No actions left' : null, left: '', count: null, hot: false };
  const rest = abilitiesOf(u)
    .filter((a) => a !== 'shoot' && !(a in u.uses && !u.uses[a]))
    .map(item);
  for (const a of SITUATIONAL) if (!blocked(s, u, a) && (!AIMED.includes(a) || targetsOf(s, u, a as Aimed).length)) rest.push(item(a));
  // Spent soldiers are offered little but what still works; a crowded ring loses the least useful first.
  let out = [move, item('shoot'), ...rest.filter((i) => u.ap > 0 || !i.why)];
  const spare = [...out.slice(2).filter((i) => i.why).reverse(), ...['hunker', 'carry', 'overwatch'].flatMap((id) => out.slice(2).filter((i) => i.id === id && !i.why))];
  for (const i of spare) if (out.length > MOST) out = out.filter((x) => x !== i);
  return out;
}
