// Auto-resolve: the AI plays both sides of a real battle, without showing it.
import { aiDecide, apply, missionGame, viewFor, type CampaignMission, type GameState } from '@xw/engine';
import { apply as fleetApply, createFleetGame, fleetDecide, type FleetPlayer } from '@xw/fleet';
import { autoGround, createGroundGame, MAPS, type GroundReport } from '@xw/ground';
import { fleetReport, missionResult, type FleetFight, type FleetReport, type GroundFight, type MissionResult } from './rules';

export const WAR_PLAYERS: FleetPlayer[] = [{ id: 'p1', name: 'You', faction: 'coalition' }, { id: 'p2', name: 'Syndicate', faction: 'syndicate' }];

export function autoFleet(f: FleetFight, seed: number): FleetReport {
  let s = createFleetGame({ ...f.setup, seed, players: WAR_PLAYERS });
  for (let i = 0; s.pending && i < 5000; i++) s = fleetApply(s, fleetDecide(s));
  return fleetReport(s);
}

export function autoMission(m: CampaignMission, seed: number): MissionResult {
  let s: GameState = missionGame(m, seed);
  for (let i = 0; s.pending && i < 5000; i++) {
    const d = s.pending, p = d.kind === 'planning' ? d.waitingOn[0] : d.playerId;
    s = apply(s, aiDecide({ ...viewFor(s, p), rng: s.rng }, p)!);
  }
  return missionResult(s);
}

export const autoSoldiers = (f: GroundFight): GroundReport => autoGround(createGroundGame({ seed: f.seed, map: MAPS.find((m) => m.id === f.map), team: f.team, goal: f.goal, strikes: f.strikes, extra: f.extra }));
