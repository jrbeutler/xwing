// Damage cards: the deck, dealing cards to ships, what face-up cards do, and the helpers the rules read them through.
import { nextInt } from '@xw/core';
import { DAMAGE_CARDS, topSpeed } from './content';
import { baseEngineering } from './effects';
import { defOf } from './geometry';
import type { DicePool, DieColor, FleetShip, FleetState, Zone } from './types';
import { ZONES } from './types';

/** A freshly shuffled deck (Fisher–Yates with the battle's RNG). */
export function shuffledDeck(s: { rng: number }): string[] {
  const deck: string[] = [];
  for (const c of Object.values(DAMAGE_CARDS)) for (let i = 0; i < c.count; i++) deck.push(c.id);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = nextInt(s, i + 1);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function draw(s: FleetState): string {
  if (!s.deck.length) s.deck = shuffledDeck(s);
  return s.deck.pop()!;
}

export const faceUp = (ship: Pick<FleetShip, 'cards'>, id: string) => ship.cards.some((c) => c.faceUp && c.id === id);

/** Top speed after damage (Damaged Engines: one lower, never below 1). */
export const shipTopSpeed = (ship: FleetShip) => Math.max(1, topSpeed(defOf(ship)) - (faceUp(ship, 'engines') ? 1 : 0));

/** Engineering after damage (Damaged Repair Bay: halved, rounded down). */
export const engineeringOf = (ship: FleetShip) => (faceUp(ship, 'repairBay') ? Math.floor(baseEngineering(ship) / 2) : baseEngineering(ship));

/** A zone's guns after damage (Damaged Battery: one fewer, the least valuable). */
export function zoneDice(ship: FleetShip, zone: Zone): DicePool {
  const out = { ...defOf(ship).zones[zone].dice };
  const hits = ship.cards.filter((c) => c.faceUp && c.id === 'battery' && c.zone === zone).length;
  for (let k = 0; k < hits; k++) {
    for (const c of ['red', 'blue', 'black'] as DieColor[]) if (out[c]) { out[c]!--; if (!out[c]) delete out[c]; break; }
  }
  return out;
}

/**
 * Deal `n` damage cards to a ship: face down, except the first when `faceUpFirst` (a critical hit that got through).
 * A face-up card's one-off effects happen now. Returns how many cards were dealt in all (Structural Damage adds one).
 */
export function dealCards(s: FleetState, ship: FleetShip, n: number, faceUpFirst: boolean, zone?: Zone): number {
  let dealt = 0;
  for (let i = 0; i < n; i++) {
    const id = draw(s);
    const up = faceUpFirst && i === 0;
    const card = { id, faceUp: up, ...(up && zone ? { zone } : {}) };
    ship.cards.push(card);
    ship.damage++;
    dealt++;
    s.log.push({ type: 'damageCard', shipId: ship.id, card: id, faceUp: up, ...(card.zone ? { zone: card.zone } : {}) });
    if (!up) continue;
    if (id === 'shields') for (const z of ZONES) ship.shields[z] = Math.max(0, ship.shields[z] - 1);
    if (id === 'controls') { const t = ship.tokens.find((x) => x.state === 'ready'); if (t) t.state = 'exhausted'; }
    if (id === 'engines') ship.speed = Math.min(ship.speed, shipTopSpeed(ship));
    if (id === 'structural') dealt += dealCards(s, ship, 1, false);
  }
  return dealt;
}

/** Repair one hull damage: discard a card, a face-up one first. */
export function discardCard(ship: FleetShip) {
  const i = ship.cards.findIndex((c) => c.faceUp);
  ship.cards.splice(i >= 0 ? i : ship.cards.length - 1, 1);
  ship.damage = Math.max(0, ship.damage - 1);
}
