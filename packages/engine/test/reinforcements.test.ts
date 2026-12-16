// Hold-out missions: when the enemy is cut down to its last ship with rounds still to survive, a fresh wave of
// its starting ships is announced and arrives at its home edge a round later, so there is always something to hold out against.
import { describe, expect, it } from 'vitest';
import { aiDecide } from '../src/index';
import { shipPolygon } from '../src/combat';
import { apply, reinforce, viewFor } from '../src/game';
import { polygonDistance, polygonsOverlap } from '../src/geometry';
import { findCampaignMission, missionAsFlown, newCampaign } from '../src/campaign';
import { PILOTS } from '../src/content';
import { missionGame } from '../src/training';
import type { Command, GameState } from '../src/types';

const game = (id: string, seed = 7) => missionGame(missionAsFlown(findCampaignMission(id)!, newCampaign('Test')).def, seed);
const enemyOf = (g: GameState) => g.ships.filter((x) => x.owner !== g.mission!.player);
const kill = (g: GameState, n: number) => enemyOf(g).slice(0, n).forEach((x) => { x.destroyed = true; x.removed = true; });

/** Play with the AI on both sides until round `round` starts (or the game ends). */
function playTo(g: GameState, round: number): GameState {
  for (let n = 0; n < 5000 && g.phase !== 'over' && g.round < round; n++) {
    const d = g.pending!;
    const who = d.kind === 'planning' ? d.waitingOn[0] : d.playerId;
    g = apply(g, aiDecide({ ...viewFor(g, who), rng: g.rng }, who)! as Command);
  }
  return g;
}

describe('reinforcements', () => {
  it('a hold-out mission keeps its enemy force in reserve; other missions do not', () => {
    const hold = game('op4-hold');
    expect(hold.mission!.reserve?.length).toBe(3);
    expect(hold.mission!.reserveStart).toBe(3);
    expect(game('op2-sweep').mission!.reserve).toBeUndefined();
  });

  it('down to its last ship, the enemy\'s wave is announced at the end of the round and arrives a round later', () => {
    let g = game('op4-hold');
    const before = g.ships.length;
    kill(g, 2);
    g = playTo(g, 2);
    expect(g.phase).not.toBe('over');
    // End of round 1: a warning, no ships yet.
    expect(g.ships).toHaveLength(before);
    expect(g.mission!.reinforceAt).toBe(2);
    expect(g.log.some((e) => e.type === 'reinforcementsWarning' && e.count === 2 && e.arriveAfter === 2)).toBe(true);
    expect(g.log.some((e) => e.type === 'message' && e.title === 'Reinforcements inbound')).toBe(true);
    expect(g.log.some((e) => e.type === 'reinforcements')).toBe(false);
    // End of round 2: they fly in.
    g = playTo(g, 3);
    expect(g.phase).not.toBe('over');
    const arrived = g.ships.slice(before);
    expect(arrived).toHaveLength(2);
    expect(arrived.map((x) => x.name)).toEqual(['Reinforcement 1', 'Reinforcement 2']);
    expect(g.mission!.reinforceAt).toBeUndefined();
    expect(g.log.filter((e) => e.type === 'reinforcementsWarning')).toHaveLength(1);
    expect(g.log.some((e) => e.type === 'message' && e.title === 'Enemy reinforcements')).toBe(true);
    for (const sh of arrived) {
      expect(sh.owner).not.toBe(g.mission!.player);
      expect(PILOTS[sh.pilotId].unique).toBeFalsy();
      expect(sh.hull).toBe(sh.maxHull);
      expect(sh.shields).toBe(sh.maxShields);
      expect(sh.pose.y).toBeGreaterThan(700); // the enemy's (far) edge
      for (const o of g.ships) if (o !== sh && !o.destroyed) expect(polygonDistance(shipPolygon(sh), shipPolygon(o)).d).toBeGreaterThan(0);
      for (const ob of g.obstacles) expect(polygonsOverlap(shipPolygon(sh), ob.polygon)).toBe(false);
    }
    expect(new Set(g.ships.map((x) => x.id)).size).toBe(g.ships.length);
  });

  it('no warning while two or more enemy ships are still flying', () => {
    const g = game('op4-hold');
    kill(g, 1);
    expect(reinforce(g)).toBeNull();
  });

  it('the wave still arrives if the last enemy ship falls during the warning round', () => {
    const g = game('op4-hold');
    kill(g, 2);
    expect(reinforce(g)).toBe('warned');
    kill(g, 3);
    expect(reinforce(g)).toBeNull(); // same round: not yet
    g.round = 2;
    expect(reinforce(g)).toBe('arrived');
  });

  it('no warning when the wave would arrive with no round left to fight', () => {
    const g = game('op4-hold');
    kill(g, 2);
    g.round = 7; // arriving at the end of round 8 would be too late
    expect(reinforce(g)).toBeNull();
    g.round = 6;
    expect(reinforce(g)).toBe('warned');
    g.round = 7;
    expect(reinforce(g)).toBe('arrived');
  });

  it('waves keep coming: cut down again, the enemy announces and sends another', () => {
    const g = game('op4-hold');
    kill(g, 3);
    expect(reinforce(g)).toBe('warned');
    g.round = 2;
    expect(reinforce(g)).toBe('arrived');
    kill(g, enemyOf(g).length);
    g.round = 3;
    expect(reinforce(g)).toBe('warned');
    g.round = 4;
    expect(reinforce(g)).toBe('arrived');
    expect(g.mission!.waves).toBe(2);
    expect(enemyOf(g).filter((x) => !x.destroyed).map((x) => x.name)).toEqual(['Reinforcement 3', 'Reinforcement 4']);
  });

  it('a hold-out mission still plays to a result with reinforcements on', () => {
    for (const seed of [1, 2, 3]) {
      const g = playTo(game('op4-hold', seed), 99);
      expect(g.phase).toBe('over');
      expect(g.mission!.result).not.toBeNull();
    }
  });
});
