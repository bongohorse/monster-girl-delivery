import type { FlightTuningValues } from '../../src/config/FlightTuningConfig';
import type { RunMotionValues } from '../../src/config/RunMotionConfig';
import { PROTOTYPE_PATTERN_REACHABILITY_CONTEXT } from '../../src/generation/FlightReachability';

/** Fixed values for tests of the simulation maths, so retuning the game does not rewrite them. */
export const TEST_FLIGHT_TUNING: Readonly<FlightTuningValues> = Object.freeze({
  gravity: 1_600,
  thrust: 2_600,
  maxFallVelocity: 700,
  maxRiseVelocity: 550,
});

export const TEST_RUN_MOTION: Readonly<RunMotionValues> = Object.freeze({ baseScrollSpeed: 350 });

/** Reachability context of the live run, held at the fixed test tuning. */
export const TEST_REACHABILITY_CONTEXT = Object.freeze({
  ...PROTOTYPE_PATTERN_REACHABILITY_CONTEXT,
  flightTuning: TEST_FLIGHT_TUNING,
});
