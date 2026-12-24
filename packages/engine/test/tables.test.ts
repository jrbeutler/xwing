// Tables of any size, and the ambushes along an escort's lane.
import { describe, expect, it } from 'vitest';
import { aiDecide } from '../src/index';
import { shipPolygon } from '../src/combat';
import { ambush, apply, createGame, generateObstacles, inBounds, resolveMovement, viewFor } from '../src/game';
import { polygonsOverlap } from '../src/geometry';
import { findCampaignMission, FINALE, missionAsFlown, newCampaign, OPERATIONS } from '../src/campaign';
import { BATTLE_TABLE, LANE_TABLE, SKIRMISH_TABLE, SMALL_TABLE, tableOf } from '../src/maneuvers';
import { autoDeploy, canDeployAt } from '../src/squad';
import { missionGame, TRAINING } from '../src/training';
import type { GameState } from '../src/types';

const players: any = [{ id: 'p1', name: 'A', faction: 'coalition' }, { id: 'p2', name: 'B', faction: 'syndicate' }];
const flown = (id: string, seed = 7) => missionGame(missionAsFlown(findCampaignMission(id)!, newCampaign('X')).def, seed);

describe('table size', () => {
  it('a game without one (an old save) plays on the small table', () => {
    const g = createGame({ seed: 1, players, squads: { p1: [], p2: [] } });
    expect(g.table).toBeUndefined();
    expect(tableOf(g)).toEqual(SMALL_TABLE);
  });

  it('a move past the small table\'s edge flees there, and stays in the battle on a bigger one', () => {
    const at = (table?: typeof SKIRMISH_TABLE) => {
      const g = createGame({ seed: 1, players, squads: { p1: [{ pilotId: 'vale-nine', shipType: 'kestrel', pose: { x: 860, y: 450, h: 0 } }], p2: [] }, table });
      return resolveMovement(g, g.ships[0], { bearing: 'straight', speed: 3, difficulty: 'white' }).fled;
    };
    expect(at()).toBe(true);
    expect(at(SKIRMISH_TABLE)).toBe(false);
  });

  it('both squads deploy inside their own edges, and obstacles stay on the table', () => {
    const q = { ships: [0, 1, 2].map(() => ({ pilotId: 'vale-nine', shipType: 'kestrel', upgrades: [] })) };
    for (const side of ['near', 'far'] as const) for (const p of autoDeploy(q, side, SKIRMISH_TABLE)) expect(canDeployAt(p, 40, side, [], SKIRMISH_TABLE)).toBe(true);
    const obs = generateObstacles({ rng: 5 }, { asteroid: 5, debris: 2, gas: 2 }, SKIRMISH_TABLE);
    expect(obs).toHaveLength(9);
    for (const o of obs) expect(inBounds(o.polygon, SKIRMISH_TABLE)).toBe(true);
  });

  it('campaign battles are bigger than the lessons, and escorts run down a long lane', () => {
    for (const m of [...OPERATIONS, FINALE].flatMap((o) => o.missions)) {
      expect(m.table!.w, m.id).toBe(1200);
      expect(m.table!.h, m.id).toBeGreaterThanOrEqual(BATTLE_TABLE.h);
      if (m.teaches === 'Escort') { expect(m.table).toEqual(LANE_TABLE); expect(m.ambushes!.length).toBeGreaterThan(0); }
      for (const z of m.zones ?? []) expect(z.y0 === 0 || z.y1 === m.table!.h, m.id).toBe(true);
    }
  });
});

describe('ambushes', () => {
  const enemies = (g: GameState) => g.ships.filter((x) => x.owner === 'p2').length;
  const cargo = (g: GameState) => g.ships.find((x) => x.tags?.includes('cargo'))!;

  it('are announced when the freighter gets far enough, and jump in a round later, clear of everything', () => {
    const g = flown('op3-ore'), n = enemies(g), a = g.mission!.ambushes![0];
    ambush(g);
    expect(a.arriveAt).toBeUndefined();
    cargo(g).pose = { x: 600, y: a.at + 10, h: Math.PI / 2 };
    ambush(g);
    expect(a.arriveAt).toBe(g.round + 1);
    expect(enemies(g)).toBe(n);
    expect(g.log.some((e) => e.type === 'message' && e.title === 'Ambush warning')).toBe(true);
    g.round++;
    ambush(g);
    expect(a.sprung).toBe(true);
    expect(enemies(g)).toBe(n + a.enemy.length);
    const sh = g.ships.at(-1)!;
    expect(inBounds(shipPolygon(sh), tableOf(g))).toBe(true);
    for (const o of g.obstacles) expect(polygonsOverlap(shipPolygon(sh), o.polygon)).toBe(false);
    ambush(g);
    expect(enemies(g)).toBe(n + a.enemy.length); // once only
  });

  it('never spring once the freighter is gone', () => {
    const g = flown('op3-ore'), n = enemies(g);
    cargo(g).pose.y = 1500;
    cargo(g).destroyed = true;
    ambush(g);
    expect(g.mission!.ambushes!.every((a) => a.arriveAt === undefined)).toBe(true);
    expect(enemies(g)).toBe(n);
  });

  it('a homeward one waits for the ship to come down the lane', () => {
    const g = flown('op3-rescue'), a = g.mission!.ambushes![0], kord = g.ships.find((x) => x.tags?.includes('survivor'))!;
    expect(kord.pose.y).toBeGreaterThan(a.at);
    ambush(g);
    expect(a.arriveAt).toBeUndefined();
    kord.pose.y = a.at - 5;
    ambush(g);
    expect(a.arriveAt).toBe(g.round + 1);
  });

  it('an escort won takes the freighter past every ambush, in more than the few rounds it used to', () => {
    let wins = 0, rounds = 0;
    for (let seed = 1; seed <= 16; seed++) {
      let g = missionGame(TRAINING.find((m) => m.id === 'training-8')!, seed * 101);
      for (let n = 0; n < 6000 && g.phase !== 'over'; n++) {
        const d = g.pending!, who = d.kind === 'planning' ? d.waitingOn[0] : d.playerId;
        g = apply(g, aiDecide({ ...viewFor(g, who), rng: g.rng }, who)!);
      }
      if (g.mission!.result !== 'win') continue;
      wins++; rounds += g.round;
      expect(g.mission!.ambushes!.every((a) => a.sprung)).toBe(true);
    }
    expect(wins).toBeGreaterThan(3);
    expect(rounds / wins).toBeGreaterThanOrEqual(7);
  }, 120000);
});
