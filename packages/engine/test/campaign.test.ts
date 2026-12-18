// The campaign after training: boards built from where the squadron stands, gear earned and never handed out,
// missions locked until their gear is held, lost rewards offered again, earlier results changing the forces,
// and every mission (written or generated) playable to a result.
import { describe, expect, it } from 'vitest';
import { aiDecide } from '../src/index';
import { shipPolygon } from '../src/combat';
import { apply, viewFor } from '../src/game';
import { polygonDistance, polygonsOverlap } from '../src/geometry';
import {
  FINALE, OPERATIONS, actReady, awaitingRescue, campaignOver, commandLine, findCampaignMission, generatedMission, goalProgress, held, lockedMissions, missingFor,
  missionAsFlown, missionBoard, newCampaign, recordMission, stage, withHangar, type CampaignMission, type CampaignProgress,
} from '../src/campaign';
import { missionGame, OFFICER_TAG, TRAINING } from '../src/training';
import type { Command, GameState } from '../src/types';

function playOut(g: GameState, steps = 5000): GameState {
  for (let n = 0; n < steps && g.phase !== 'over'; n++) {
    const d = g.pending!;
    const who = d.kind === 'planning' ? d.waitingOn[0] : d.playerId;
    g = apply(g, aiDecide({ ...viewFor(g, who), rng: g.rng }, who)! as Command);
  }
  return g;
}

/** A seeded random number in [0, 1). */
const rand = (seed: number) => { let x = seed; return () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648); };

/** Play a campaign with random choices and results (won with chance `pWin`), checking every board on the way. */
function randomCampaign(seed: number, pWin: number, visit: (p: CampaignProgress) => void, limit = 80): CampaignProgress {
  const r = rand(seed);
  let p = newCampaign('Test');
  for (let n = 0; n < limit && !campaignOver(p); n++) {
    visit(p);
    const board = missionBoard(p);
    p = recordMission(p, board[Math.floor(r() * board.length)].id, r() < pWin ? 'win' : 'loss');
  }
  return p;
}

const written = () => OPERATIONS.flatMap((o) => o.missions);

describe('campaign boards', () => {
  it('every board offers 2-5 flyable missions, never one the squadron lacks the gear for, and the act always ends', () => {
    const offered = new Set<string>();
    let flown = 0;
    for (let seed = 1; seed <= 120; seed++) {
      const p = randomCampaign(seed, 0.4 + (seed % 5) * 0.12, (q) => {
        const board = missionBoard(q), st = withHangar(q);
        // A captured officer leaves only their rescue.
        expect(board.length, `stage ${stage(q)}`).toBeGreaterThanOrEqual(awaitingRescue(q).some((x) => x.officer) ? 1 : 2);
        expect(board.length).toBeLessThanOrEqual(5);
        expect(new Set(board.map((m) => m.id)).size).toBe(board.length);
        for (const m of board) {
          expect(missingFor(m, st), m.id).toEqual([]);
          expect(findCampaignMission(m.id)?.id, m.id).toBe(m.id); // rebuilt from the id alone
          offered.add(m.id);
        }
        for (const x of lockedMissions(q)) expect(board.some((m) => m.id === x.mission.id)).toBe(false);
        // The Showdown only once the checklist is done.
        if (!awaitingRescue(q).some((x) => x.officer)) expect(board.some((m) => FINALE.missions.includes(m)), `stage ${stage(q)}`).toBe(actReady(q));
      });
      expect(campaignOver(p), `seed ${seed}`).toBe(true);
      flown += p.history.length;
    }
    // Story missions need particular results; every written mission comes up in some campaign.
    expect(written().filter((m) => !offered.has(m.id)).map((m) => m.id)).toEqual([]);
    console.log(`120 random campaigns, ${(flown / 120).toFixed(1)} missions each on average`);
  }, 120000);

  it('nothing is handed out: a new squadron has four bare Kestrels, and a lost mission earns nothing', () => {
    const p = withHangar(newCampaign('Rhea'));
    expect(p.hangar.map((h) => h.hull)).toEqual(['kestrel', 'kestrel', 'kestrel', 'kestrel']);
    expect(p.hangar.flatMap((h) => h.upgrades)).toEqual([]);
    expect(Object.values(p.stock).reduce((a, b) => a + b, 0)).toBe(0);
    const lost = withHangar(recordMission(newCampaign('Rhea'), 'op1-supply-run', 'loss'));
    expect(lost.hangar.flatMap((h) => h.upgrades)).toEqual([]);
    expect(Object.values(lost.stock).reduce((a, b) => a + b, 0)).toBe(0);
    expect(commandLine(lost)).toMatch(/went badly/);
    const won = recordMission(newCampaign('Rhea'), 'op1-supply-run', 'win');
    expect(held(withHangar(won), 'hull-plating')).toBe(2);
    expect(goalProgress(won).find((g) => g.item === 'hull-plating')!.done).toBe(true);
  });

  it('a mission that needs gear is locked until the squadron earns it', () => {
    let p = newCampaign('Rhea');
    p = recordMission(p, 'op1-raider-hunt', 'win');
    p = recordMission(p, 'op2-hold-relay', 'win');
    // Picket Line needs Concussion Missiles: locked, and says so.
    expect(missionBoard(p).map((m) => m.id)).not.toContain('op3-pickets');
    expect(lockedMissions(p).find((x) => x.mission.id === 'op3-pickets')?.missing).toEqual(['concussion-missiles']);
    p = recordMission(p, 'op3-ore', 'win'); // the ore hauler's captain pays in missile racks
    expect(lockedMissions(p).map((x) => x.mission.id)).not.toContain('op3-pickets');
    expect(missingFor(findCampaignMission('op3-pickets')!, withHangar(p))).toEqual([]);
  });

  it('a lost reward comes back: when no written mission can still earn an item, a generated one does', () => {
    let p = newCampaign('Rhea');
    p = recordMission(p, 'op1-raider-hunt', 'win');
    p = recordMission(p, 'op2-sweep', 'loss'); // the only written mission that brings Javelins
    const gen = missionBoard(p).find((m) => m.id.startsWith('gen-'));
    expect(gen?.id).toBe('gen-2-ship:javelin');
    const won = recordMission(p, gen!.id, 'win');
    expect(held(withHangar(won), 'ship:javelin')).toBe(1);
  });

  it('a result sets its flags; a mission not on the board is ignored', () => {
    let p = newCampaign('Rhea');
    p = recordMission(p, 'op1-listening-post', 'win');
    expect(p.flags).toEqual(['intel']);
    expect(missionBoard(p).map((m) => m.id)).toContain('op2-depot-strike');
    expect(recordMission(p, 'op2-convoy-ambush', 'win')).toBe(p); // needs the supplies lost
    expect(recordMission(p, 'op1-listening-post', 'win')).toBe(p); // flown already
  });

  it('gear gets its coach tip the first time it flies, and not again', () => {
    const p = recordMission(newCampaign('Rhea'), 'op1-supply-run', 'win');
    const fitted = { ...p, hangar: p.hangar!.map((h, i) => (i === 0 ? { ...h, upgrades: ['hull-plating'] } : h)), stock: { 'hull-plating': 1 } };
    const m = missionBoard(fitted)[0];
    const tip = (q: CampaignProgress) => missionAsFlown(m, q).def.triggers?.some((t) => 'message' in t && t.message.title === 'New gear');
    expect(tip(fitted)).toBe(true);
    expect(tip({ ...fitted, introduced: ['hull-plating'] })).toBe(false);
  });

  it('earlier results add or remove ships', () => {
    const assault = findCampaignMission('op4-assault')!;
    const plain = missionAsFlown(assault, { ...newCampaign('X'), flags: [] });
    const backed = missionAsFlown(assault, { ...newCampaign('X'), flags: ['supplies', 'kord-rescued', 'raiders-bold'] });
    expect(plain.notes).toEqual([]);
    expect(backed.def.player.length).toBe(plain.def.player.length + 2);
    expect(backed.def.enemy.length).toBe(plain.def.enemy.length + 1);
    expect(backed.notes.length).toBe(3);
    const relay = findCampaignMission('op2-hold-relay')!;
    expect(missionAsFlown(relay, { ...newCampaign('X'), flags: ['raiders-thinned'] }).def.enemy.length).toBe(relay.enemy.length - 1);
  });
});

/** A generated mission of every kind, early and late in the act. */
const generated = () => [0, 1, 2, 3, 4].flatMap((n) => [generatedMission(n, 'hull-plating'), generatedMission(n + 8, 'ion-cannon')]);

describe('the officer', () => {
  it('every mission has exactly one officer ship, flown under the officer\'s name', () => {
    const missions = [...TRAINING, ...written(), ...FINALE.missions, ...generated()];
    for (const m of missions) {
      expect(m.player.filter((e) => e.tags?.includes(OFFICER_TAG)).length, m.id).toBe(1);
      const g = missionGame(m, 1, { officer: 'Rhea Sol' });
      expect(g.ships.filter((s) => s.name === 'Rhea Sol').length, m.id).toBe(1);
    }
  });
});

/** Each mission with no earlier results, and with every extra that applies to it. */
const variants = (m: CampaignMission) => {
  const all = [...new Set((m.extras ?? []).flatMap((x) => x.any))];
  return [missionAsFlown(m, { ...newCampaign('X'), flags: [] }).def, ...(all.length ? [missionAsFlown(m, { ...newCampaign('X'), flags: all }).def] : [])];
};

describe('campaign missions are sound', () => {
  for (const m of [...written(), ...FINALE.missions, ...generated()]) {
    it(`${m.id}: no ship starts on an obstacle, a marker or another ship`, () => {
      for (const def of variants(m)) {
        const g = missionGame(def, 1);
        for (const s of g.ships) {
          const poly = shipPolygon(s, s.pose);
          for (const o of g.obstacles) expect(polygonsOverlap(poly, o.polygon), `${s.name} on ${o.id}`).toBe(false);
          for (const t of g.ships) if (t !== s) expect(polygonsOverlap(poly, shipPolygon(t, t.pose)), `${s.name} on ${t.name}`).toBe(false);
        }
        for (const mk of g.mission!.markers) for (const o of g.obstacles) {
          expect(polygonDistance(o.polygon, [{ x: mk.x, y: mk.y }]).d, `${mk.id} in ${o.id}`).toBeGreaterThan(mk.r + 20);
        }
      }
    });
  }
});

describe('every campaign mission plays to a result', () => {
  for (const m of [...written(), ...FINALE.missions, ...generated()]) {
    it(`${m.id} (difficulty ${m.difficulty})`, () => {
      for (const def of variants(m)) {
        let wins = 0;
        const n = 8;
        for (let seed = 1; seed <= n; seed++) {
          const g = playOut(missionGame(def, seed * 131));
          expect(g.phase, `seed ${seed}`).toBe('over');
          expect(g.mission!.result).not.toBeNull();
          if (g.mission!.result === 'win') wins++;
        }
        // A hard mission can go 0 for 8 with the AI flying for the player: try more seeds before calling it unwinnable.
        for (let seed = n + 1; wins === 0 && seed <= 40; seed++) if (playOut(missionGame(def, seed * 131)).mission!.result === 'win') wins++;
        expect(wins, `${m.id} with ${def.player.length} v ${def.enemy.length}`).toBeGreaterThan(0);
        console.log(`${m.id} ${def.player.length}v${def.enemy.length}: ${wins}/${n} wins with the AI flying for the player`);
      }
    }, 240000);
  }
});
