import type { LogicalHazardSpawnInstance } from '../generation/PatternSpawnScheduler';
import {
  isPrototypeZapperHazard,
  resolvePrototypeZapperGeometry,
} from '../hazards/PrototypeZapperHazard';
import type { TelegraphedHazardSimulationState } from '../hazards/TelegraphedHazardSimulation';

/** Within this distance of a Zapper its hum becomes audible. */
const HUM_REACH = 260;

/** What the hazards on stage sound like right now. Counts, so a rising number is a new event. */
export interface HazardSoundscape {
  readonly beams: number;
  readonly charges: number;
  readonly humLevel: number;
  readonly launches: number;
  readonly locks: number;
  readonly warnings: number;
}

export const SILENT_SOUNDSCAPE: Readonly<HazardSoundscape> = Object.freeze({
  beams: 0,
  charges: 0,
  humLevel: 0,
  launches: 0,
  locks: 0,
  warnings: 0,
});

/** Reads authoritative hazard state for feedback only; it never changes or times a hazard. */
export const readHazardSoundscape = (
  spawns: ReadonlyArray<Readonly<LogicalHazardSpawnInstance>>,
  telegraphed: Readonly<TelegraphedHazardSimulationState>,
  runDistance: number,
  positionY: number,
  simulationSeconds: number,
): Readonly<HazardSoundscape> => {
  let nearest = HUM_REACH;
  for (const spawn of spawns) {
    if (!isPrototypeZapperHazard(spawn)) continue;
    const geometry = resolvePrototypeZapperGeometry(spawn, simulationSeconds);
    if (!geometry) continue;
    for (const { center } of [geometry.endpointA, geometry.endpointB]) {
      nearest = Math.min(nearest, Math.hypot(center.x - runDistance, center.y - positionY));
    }
  }
  const counts = { beams: 0, charges: 0, launches: 0, locks: 0, warnings: 0 };
  for (const { laserLifecycle, lifecycle } of telegraphed.instances) {
    if (laserLifecycle) {
      if (laserLifecycle.complete) continue;
      if (laserLifecycle.phase === 'charge') counts.charges += 1;
      if (laserLifecycle.phase === 'on') counts.beams += 1;
      continue;
    }
    if (lifecycle.phase === 'warning') counts.warnings += 1;
    if (lifecycle.phase === 'lock') counts.locks += 1;
    if (lifecycle.phase === 'active') counts.launches += 1;
  }
  return { ...counts, humLevel: 1 - nearest / HUM_REACH };
};
