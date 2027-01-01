import { FLEET_SHIPS } from '@xw/fleet';
import * as W from './rules';
import type { ShipRef, War } from './rules';

/** The capital ships' names, numbered where there are several of a kind. */
export const shipNames = (w: War) => (ref: ShipRef) => {
  const x = W.shipAt(w, ref)!, name = FLEET_SHIPS[x.typeId].name;
  return w.fleets.flatMap((f) => f.ships).filter((y) => y.typeId === x.typeId).length > 1 ? `${name} ${x.no}` : name;
};
