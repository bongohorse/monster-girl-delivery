import { PROTOTYPE_FLIGHT_TUNING_DEFAULTS } from '../../src/config/FlightTuningConfig';
import type { GeneratedHazardStreamContext } from '../../src/generation/GeneratedHazardStream';
import {
  type LiveEncounterPolicyConfig,
  PROTOTYPE_LIVE_ENCOUNTER_POLICY_CONFIG,
} from '../../src/generation/LiveEncounterPolicy';
import { LIVE_PROTECTED_INTERVALS } from '../../src/generation/LiveProtectedIntervals';
import { PROTOTYPE_M6_TRIAL_HAZARD_PATTERN_CATALOG } from '../../src/generation/M6MoltenSpikeTrial';
import type { PacingIntensity } from '../../src/pacing/PacingSystem';
import { M5_POLICY_CONFIG } from './M5PolicyTuning';
import { TEST_FLIGHT_TUNING } from './SimulationTuning';

/** Everything a normal run feeds into the stream. */
export const LIVE_STREAM_CONTEXT: Readonly<GeneratedHazardStreamContext> = Object.freeze({
  baseFlightTuning: PROTOTYPE_FLIGHT_TUNING_DEFAULTS,
  catalog: PROTOTYPE_M6_TRIAL_HAZARD_PATTERN_CATALOG,
  policy: PROTOTYPE_LIVE_ENCOUNTER_POLICY_CONFIG,
  protectedIntervals: LIVE_PROTECTED_INTERVALS,
});

/** A stream at the fixed test values; every test names only what it is about. */
export const createTestStreamContext = (
  catalog: GeneratedHazardStreamContext['catalog'],
  overrides: Partial<GeneratedHazardStreamContext> = {},
): Readonly<GeneratedHazardStreamContext> =>
  Object.freeze({
    baseFlightTuning: TEST_FLIGHT_TUNING,
    catalog,
    policy: M5_POLICY_CONFIG,
    protectedIntervals: [],
    ...overrides,
  });

/** One difficulty tier and one endless phase: nothing changes but the encounters themselves. */
export const createSteadyPolicyConfig = (
  intensity: Exclude<PacingIntensity, 'breather'>,
  minimumReactionTimeSeconds = 2,
): Readonly<LiveEncounterPolicyConfig> => ({
  ...M5_POLICY_CONFIG,
  difficulty: {
    tiers: [
      {
        id: 'steady',
        startDistance: 0,
        scrollSpeedMultiplier: 1,
        minimumReactionTimeSeconds,
        minimumReactionSpacing: 96,
        minimumVerticalCorridor: 96,
        maximumPatternEntries: 6,
        maximumHazardsPer1000Distance: 10,
      },
    ],
  },
  pacing: {
    phases: [
      {
        intensity,
        distanceLength: 100_000,
        maximumPatternEntries: 6,
        maximumHazardsPer1000Distance: 10,
      },
      {
        intensity: 'breather',
        distanceLength: 1_000,
        maximumPatternEntries: 1,
        maximumHazardsPer1000Distance: 1,
      },
    ],
  },
});
