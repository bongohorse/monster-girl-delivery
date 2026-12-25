import { describe, expect, it } from 'vitest';
import { PROTOTYPE_FLIGHT_TUNING_DEFAULTS } from '../../src/config/FlightTuningConfig';
import type { LogicalCollectibleSpawnInstance } from '../../src/generation/GeneratedCollectibles';
import { createPrototypeZapperCollisionWorkCounters } from '../../src/systems/HazardCollision';
import { createPrototypeBroadphaseWorkCounters } from '../../src/systems/PrototypeBroadphaseWork';
import { stepPrototypeRun } from '../../src/systems/PrototypeRunSimulation';
import { createAirborneRunState } from '../support/AirborneRunState';
import { createZapperHazard } from '../support/HazardContacts';

const BOUNDS = Object.freeze({ ceilingY: 28, floorY: 362 });
const MOTION = Object.freeze({ baseScrollSpeed: 350 });
const DELTA = 0.05;

// Bounded Director-style stress input, not a claim that AUTO generation admits this density.
// Real Zapper factories, normal flight tuning and the public run authority own all motion/contact.
const hazards = Array.from({ length: 8 }, (_, index) =>
  createZapperHazard({
    centerX: 17.5 + index * 5,
    centerY: index % 2 ? 235 : 155,
    entryId: `zapper-${index}`,
    length: 200,
    rotation: { direction: 'clockwise', speedDegreesPerSecond: 90 },
  }),
);

const collectibles: ReadonlyArray<Readonly<LogicalCollectibleSpawnInstance>> = [34, 38, 42, 46].map(
  (runDistance, pathPointIndex) =>
    Object.freeze({
      intent: 'safe-guide',
      pathId: 'contact-sharing-coins',
      pathPointIndex,
      patternId: 'contact-sharing-stress',
      patternStartDistance: 0,
      runDistance,
      value: 1,
      y: 195,
    }),
);

describe('#331 contact-sharing work evidence', () => {
  it('reuses the live lethal set for all pickups without repeating safe-hazard prefix checks', () => {
    const shared = createPrototypeBroadphaseWorkCounters();
    const liveZapperWork = createPrototypeZapperCollisionWorkCounters();
    const result = stepPrototypeRun(createAirborneRunState(BOUNDS), DELTA, {
      broadphaseWorkCounters: shared,
      zapperCollisionWorkCounters: liveZapperWork,
      collectibles,
      flightBounds: BOUNDS,
      flightTuning: PROTOTYPE_FLIGHT_TUNING_DEFAULTS,
      hazards,
      runMotionTuning: MOTION,
      thrustHeld: false,
    });

    // x(t)=350t, y(t)=195+800t². Coin contact begins at (coinX-18-14)/350,
    // all four in (0, 0.05); y remains inside their pickup band. All must award once.
    expect(result.enteredDead).toBe(false);
    expect(result.state.collectibles?.collectedCount).toBe(4);
    expect(liveZapperWork.collisionCallCount).toBe(hazards.length);
    expect(shared.hazardCandidateCount).toBe(hazards.length);
    expect(shared.hazardCollisionEvaluationCount).toBe(hazards.length);
    expect(shared.collectibleContactResolutionCount).toBe(collectibles.length);
  });
});
