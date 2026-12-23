// Fleet Academy: short lessons that teach the fleet battle one idea at a time (like the squadron game's flight
// school). Each lesson is a small set-up battle with a briefing, coach tips the first time something happens, and a
// goal. Lessons before orders are taught set your orders for you.
import type { Command, FleetSetup } from '@xw/fleet';
import type { Pose } from '@xw/core';

/** When a coach tip appears: the first time this decision comes up for you, or this happens in the battle. */
export type CoachOn =
  | 'start' | 'activate' | 'attack' | 'maneuver' | 'orders' | 'reveal' | 'repair' | 'refire' | 'defend' | 'locks'
  | 'damageCard' | 'shieldsHit' | 'squadronPhase' | 'squadron' | 'squadronCommand' | 'engaged' | 'deploy' | 'obstacle'
  | 'round2' | 'lastRound';

export interface Lesson {
  id: string;
  title: string;
  /** One line for the lesson list. */
  teaches: string;
  /** The briefing: what this lesson is about, and the goal. Short. */
  briefing: string;
  goal: { kind: 'destroy' | 'survive' | 'win'; text: string };
  setup: Omit<FleetSetup, 'seed' | 'players'>;
  /** Where units start (by id), when not the default line-up. */
  place?: Record<string, Pose>;
  /** Starting speeds (by ship id), when not the set-up's speed. */
  speeds?: Record<string, number>;
  /** The enemy: a drone that never fires, or the normal AI. */
  enemy: 'drone' | 'ai';
  /** Your orders are set and carried out for you (this command every round), until a lesson teaches them. */
  autoOrders?: Command;
  tips: { on: CoachOn; title: string; text: string }[];
}

const UP = Math.PI / 2, DOWN = -Math.PI / 2;

export const LESSONS: Lesson[] = [
  {
    id: 'zones',
    title: 'Hull zones and firing',
    teaches: 'Activating a ship, its four hull zones, shields and range',
    briefing: 'A capital ship has four <b>hull zones</b>: front, left, right and rear. Each has its own shields and its own guns, and fires into its own arc. A drone is crossing in front of you. It won\'t fire back.',
    goal: { kind: 'destroy', text: 'Destroy the drone.' },
    setup: { fleets: { p1: ['warden'], p2: ['cutter'] }, table: { w: 1600, h: 1400 }, speed: 1, maxRounds: 6 },
    place: { 'p1-0': { x: 457, y: 230, h: UP }, 'p2-0': { x: 230, y: 560, h: 0 } },
    enemy: 'drone',
    autoOrders: 'concentrate',
    tips: [
      { on: 'start', title: 'Your Warden Frigate', text: 'The numbers floating around a ship are its <b>shields</b> in each hull zone (front, left, right, rear); when you aim at a zone, its slice of the shield bubble lights up. The bar on its name plate is its <b>hull</b>: when that runs out, the ship is destroyed. Orders come in a later lesson: for now they\'re set for you.' },
      { on: 'activate', title: 'Activate a ship', text: 'Players take turns activating one ship each. When a ship activates it <b>attacks first, then moves</b>. Ships you can activate have a <b>green ring</b>: tap your Warden (or its card) to activate it.' },
      { on: 'attack', title: 'Fire from a hull zone', text: 'Attacking works as in the squadron game. First pick a <b>hull zone</b> to fire from (the ring of buttons around your ship; on phones, the buttons below). Then the enemies it can hit get a <b>red ring</b> and your odds on their name plate: tap one (or use ‹ ›) and <b>Fire</b>. Each zone fires once, and a ship makes up to two attacks. Guns have a reach: <b>long</b>-range guns fire at any distance, <b>medium</b> ones at medium or close, <b>close</b> ones only up close. Leave <b>Concentrate Fire</b> ticked: it\'s an order (one more gun), explained in lesson 3.' },
      { on: 'shieldsHit', title: 'Shields, then hull', text: 'Damage first knocks out the shields of the zone you hit. Once those are gone, it hits the hull. Hitting the same zone twice is how you break through.' },
      { on: 'maneuver', title: 'Moving', text: 'After attacking, the ship moves. An amber <b>ruler</b> shows its course: one segment per point of speed, with numbered joints. Bend a joint with its <b>◀ ▶</b> buttons (or drag <b>Quick turn</b>); the blue ghost shows where the ship ends up. Then <b>Set move</b>. Capital ships always fly at their speed, so plan to keep the target in your arcs.' },
      { on: 'round2', title: 'A new round', text: 'Each round, every ship activates once. After six rounds the battle ends.' },
    ],
  },
  {
    id: 'speed',
    title: 'Speed and turning',
    teaches: 'The maneuver ruler, speed, the Navigate order and the edge of the battle',
    briefing: 'Big ships turn slowly and must fly at their speed. The <b>Navigate</b> order lets a ship change speed by 1 and turn a little more sharply. For this lesson your orders are all Navigate. The drone is ahead and to your right, crossing slowly in front of you.',
    goal: { kind: 'destroy', text: 'Turn to bring your guns on the drone and destroy it.' },
    setup: { fleets: { p1: ['lancer'], p2: ['cutter'] }, table: { w: 1600, h: 1400 }, speed: 2, maxRounds: 8 },
    place: { 'p1-0': { x: 250, y: 200, h: UP }, 'p2-0': { x: 700, y: 470, h: Math.PI } },
    speeds: { 'p2-0': 1 },
    enemy: 'drone',
    autoOrders: 'navigate',
    tips: [
      { on: 'start', title: 'Your Lancer Corvette', text: 'A corvette is small and fast: it can fly at speed 1 to 4. Its strongest guns are on its <b>sides</b>, so try to pass the enemy broadside.' },
      { on: 'maneuver', title: 'Speed and turning', text: 'Each joint of the ruler bends only so far: the faint lines show its range, and <b>faster ships bend less</b>. Bend early for a wide sweep, late for a short hook, or left then right to slide sideways. With <b>Navigate</b> you can change speed by 1 (− / +) and bend one joint an extra click. The <b>speed you choose stays</b> for the next rounds. A ship that leaves the battle retreats and can\'t come back, so heed the edge warning.' },
      { on: 'attack', title: 'Side guns', text: 'Your corvette\'s left and right zones each have more guns than its front. Turning to put the enemy on your side is often better than chasing it nose first.' },
    ],
  },
  {
    id: 'orders',
    title: 'Orders',
    teaches: 'Planning orders ahead, carrying them out or saving them as tokens',
    briefing: 'Each round starts with <b>orders</b>, given in secret. A big ship gives its orders several rounds ahead. When it activates, that round\'s order is revealed: carry it out, or save it as a token for later. This enemy fires back.',
    goal: { kind: 'destroy', text: 'Destroy the Marauder Gunship.' },
    setup: { fleets: { p1: ['bastion'], p2: ['marauder'] }, table: { w: 1600, h: 1400 }, speed: 2, maxRounds: 6 },
    place: { 'p1-0': { x: 457, y: 190, h: UP }, 'p2-0': { x: 520, y: 720, h: DOWN } },
    enemy: 'ai',
    tips: [
      { on: 'orders', title: 'Give orders', text: 'Your Bastion plans <b>3 rounds ahead</b>. Pick an order for each round:<br><b>Navigate</b>: change speed and turn tighter.<br><b>Concentrate Fire</b>: one more gun on an attack.<br><b>Repair</b>: restore shields and hull.<br>The suggestions are a fine start.' },
      { on: 'reveal', title: 'Carry it out, or save it', text: 'This round\'s order is revealed. <b>Carry it out</b> now, or <b>save it as a token</b> to use on a later turn (a token does a little less). Saving a Concentrate Fire when nothing is in range is a good habit.' },
      { on: 'attack', title: 'Concentrate Fire', text: 'If you carried out Concentrate Fire, tick it on the attack you want to strengthen: it adds one more gun.' },
      { on: 'refire', title: 'A saved token', text: 'A saved Concentrate Fire token lets you fire a missed shot again. Use it now, or keep it for a bigger attack.' },
      { on: 'repair', title: 'Repair', text: 'Repair gives engineering points: move a shield to a neighbouring zone (1), recover a shield (2), or repair hull damage (3). Fix the zone facing the enemy first.' },
    ],
  },
  {
    id: 'defense',
    title: 'Taking fire',
    teaches: 'Defense tokens, lock-ons and critical damage',
    briefing: 'The Tyrant Dreadnought hits hard. When you\'re attacked you can spend <b>defense tokens</b> to soften the blow. A ready token can be spent once and readies again next round; spending it a second time in a round loses it.',
    goal: { kind: 'survive', text: 'Keep your Bastion alive for 4 rounds.' },
    setup: { fleets: { p1: ['bastion'], p2: ['tyrant'] }, table: { w: 1600, h: 1400 }, speed: 1, maxRounds: 4 },
    place: { 'p1-0': { x: 400, y: 260, h: UP }, 'p2-0': { x: 520, y: 640, h: DOWN } },
    enemy: 'ai',
    tips: [
      { on: 'defend', title: 'Defense tokens', text: '<b>Brace</b> halves the damage. <b>Redirect</b> moves damage onto the shields of a neighbouring zone. <b>Evade</b> dodges or re-aims the heaviest hit (not up close). <b>Contain</b> stops a critical hit\'s damage card landing face up. At most one of each kind per attack. <b>Best defense</b> picks for you.' },
      { on: 'locks', title: 'Lock-on', text: 'Your gunners got a lock-on: pick a defense token the enemy can\'t use against this attack. Block the one that would save it the most, usually Brace.' },
      { on: 'damageCard', title: 'Critical damage', text: 'Hull damage comes as damage cards. When an attack with a critical hit gets through, the first card lands <b>face up</b> and does something nasty: slower engines, a damaged battery, a fire... It lasts until repaired. Check the ship card to see what\'s wrong.' },
      { on: 'lastRound', title: 'Last round', text: 'Hold on for this round and you\'ve done it.' },
    ],
  },
  {
    id: 'squadrons',
    title: 'Squadrons',
    teaches: 'Fighter squadrons, engagement, bombers and the Squadron order',
    briefing: '<b>Squadrons</b> are groups of fighters. After all ships have activated, players take turns activating two squadrons each. A squadron <b>moves or attacks</b>. Fighters tie up enemy squadrons; <b>bombers</b> do real damage to ships.',
    goal: { kind: 'win', text: 'Score more fleet points than the enemy (destroyed squadrons count too).' },
    setup: { fleets: { p1: ['warden'], p2: ['cutter'] }, squadrons: { p1: ['kestrelSq', 'anvilSq'], p2: ['waspSq'] }, table: { w: 1600, h: 1400 }, speed: 2, maxRounds: 6 },
    place: {
      'p1-0': { x: 380, y: 180, h: UP }, 'p1-s0': { x: 470, y: 290, h: UP }, 'p1-s1': { x: 530, y: 290, h: UP },
      'p2-0': { x: 520, y: 730, h: DOWN }, 'p2-s0': { x: 450, y: 610, h: DOWN },
    },
    enemy: 'ai',
    tips: [
      { on: 'orders', title: 'The Squadron order', text: 'With squadrons in your fleet there\'s a fourth order: <b>Squadron</b>. When carried out, it sends nearby squadrons into action <b>during the ship\'s turn</b>: each can move and attack. Squadrons ordered this way don\'t act again in the squadron phase.' },
      { on: 'squadronCommand', title: 'Send squadrons in', text: 'Pick the squadrons to send. Only squadrons close to the ship hear the order.' },
      { on: 'squadronPhase', title: 'Squadron phase', text: 'Now each player activates two squadrons at a time. Each one moves <i>or</i> attacks.' },
      { on: 'squadron', title: 'Move or attack', text: 'Pick <b>Move</b> or <b>Attack</b> from the ring around the squadron (on phones, the buttons below). To move, tap inside its circle, then <b>Set move</b>. To attack, it must be right next to its target: tap a red-ringed one. Your <b>Anvil bombers</b> are the ones that hurt ships; your <b>Kestrels</b> protect them.' },
      { on: 'engaged', title: 'Engaged', text: 'A squadron with an enemy squadron right next to it is <b>engaged</b>: it can\'t fly away, and can only fight the squadrons engaging it. Use fighters to tie up enemy fighters so your bombers get through.' },
    ],
  },
  {
    id: 'battle',
    title: 'Full battle',
    teaches: 'Deployment, obstacles, and everything together',
    briefing: 'A full battle. First you <b>deploy</b>: players take turns placing ships and squadrons in their zone. The battlefield has <b>obstacles</b>: ending a move on asteroids or debris damages a ship, the station repairs it, and all of them block line of fire.',
    goal: { kind: 'win', text: 'Score more fleet points than the enemy.' },
    setup: {
      fleets: { p1: ['bastion', 'lancer'], p2: ['marauder', 'cutter'] }, squadrons: { p1: ['kestrelSq', 'anvilSq'], p2: ['waspSq', 'hammerSq'] },
      table: { w: 2400, h: 2000 }, obstacles: true, deploy: true, maxRounds: 8,
    },
    enemy: 'ai',
    tips: [
      { on: 'deploy', title: 'Deployment', text: 'Tap the lit band on your side to place each unit, and choose a ship\'s starting speed. Keep your flagship away from the edges, and your squadrons near the ships that will give them orders. <b>Place automatically</b> if you just want to play.' },
      { on: 'obstacle', title: 'Obstacles', text: 'A ship that ends its move on an obstacle is affected: <b>asteroids</b> deal a damage card, <b>debris</b> 2 damage to shields, the <b>station</b> repairs. Squadrons fly over them unharmed.' },
      { on: 'lastRound', title: 'Last round', text: 'Points count destroyed ships and squadrons, and half for ships that retreat or are down to half their hull. Finish off a damaged ship if you can.' },
    ],
  },
];

const KEY = 'xw-fleet-academy';
export function academyDone(): string[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]') as string[]; } catch { return []; }
}
export function markLesson(id: string) {
  const done = new Set(academyDone());
  done.add(id);
  try { localStorage.setItem(KEY, JSON.stringify([...done])); } catch { /* storage unavailable */ }
}
