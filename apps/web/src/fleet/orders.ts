// A ship's orders as a timeline: what it did lately, what it does this round, what is planned next.
import type { Command, FleetShip, FleetState } from '@xw/fleet';

export interface OrderStep {
  round: number;
  when: 'past' | 'now' | 'next';
  /** Null for a round still without an order. */
  command: Command | 'hidden' | null;
  /** Saved as a token instead of carried out. */
  saved?: boolean;
  /** Being chosen now, not given yet. */
  draft?: boolean;
}

/** Revealed orders (public) come from the battle's log; later ones from the ship's dials, then `draft` ones being picked. */
export function orderTimeline(s: FleetState, ship: FleetShip, draft: Command[] = []): OrderStep[] {
  const steps: OrderStep[] = [];
  let round = 1;
  for (const e of s.log) {
    if (e.type === 'round') round = e.round;
    else if (e.type === 'reveal' && e.shipId === ship.id) steps.push({ round, when: round === s.round ? 'now' : 'past', command: e.command, saved: e.banked });
  }
  // Revealed, and waiting for the player to carry it out or save it.
  const p = s.pending;
  if (p?.kind === 'reveal' && p.shipId === ship.id) steps.push({ round: s.round, when: 'now', command: p.command });
  // Once the ship has started its turn, this round's dial is gone from the stack.
  const from = s.round + (ship.activated || s.active?.shipId === ship.id ? 1 : 0);
  [...ship.dials, ...draft].forEach((command, i) => {
    if (from + i <= s.maxRounds) steps.push({ round: from + i, when: from + i === s.round ? 'now' : 'next', command, ...(i >= ship.dials.length ? { draft: true } : {}) });
  });
  return steps;
}
