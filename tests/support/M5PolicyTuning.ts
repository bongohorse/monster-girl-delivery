import type { DifficultyConfig } from '../../src/difficulty/DifficultySystem';
import {
  type LiveEncounterPolicyConfig,
  PROTOTYPE_LIVE_ENCOUNTER_POLICY_CONFIG,
} from '../../src/generation/LiveEncounterPolicy';
import type { PacingConfig } from '../../src/pacing/PacingSystem';

/**
 * Frozen M5 rhythm. Policy, scheduling and M5 content tests assert exact boundaries against this
 * fixture, so tuning the live run no longer rewrites tests of the machinery. The live values have
 * their own evidence in `tests/generation/LiveRunRhythm.test.ts`.
 */
export const M5_PACING_CONFIG: Readonly<PacingConfig> = Object.freeze({
  phases: Object.freeze([
    Object.freeze({
      intensity: 'breather',
      distanceLength: 1_600,
      maximumPatternEntries: 1,
      maximumHazardsPer1000Distance: 2,
    }),
    Object.freeze({
      intensity: 'low',
      distanceLength: 900,
      maximumPatternEntries: 1,
      maximumHazardsPer1000Distance: 2,
    }),
    Object.freeze({
      intensity: 'breather',
      distanceLength: 1_400,
      maximumPatternEntries: 1,
      maximumHazardsPer1000Distance: 2,
    }),
    Object.freeze({
      intensity: 'medium',
      distanceLength: 900,
      maximumPatternEntries: 1,
      maximumHazardsPer1000Distance: 2,
    }),
    Object.freeze({
      intensity: 'breather',
      distanceLength: 1_600,
      maximumPatternEntries: 1,
      maximumHazardsPer1000Distance: 2,
    }),
    Object.freeze({
      intensity: 'high',
      distanceLength: 2_300,
      maximumPatternEntries: 2,
      maximumHazardsPer1000Distance: 4,
    }),
    Object.freeze({
      intensity: 'breather',
      distanceLength: 2_800,
      maximumPatternEntries: 1,
      maximumHazardsPer1000Distance: 2,
    }),
    Object.freeze({
      intensity: 'peak',
      distanceLength: 2_300,
      maximumPatternEntries: 2,
      maximumHazardsPer1000Distance: 4,
    }),
  ]),
});

export const M5_DIFFICULTY_CONFIG: Readonly<DifficultyConfig> = Object.freeze({
  tiers: Object.freeze([
    Object.freeze({
      id: 'tier-0',
      startDistance: 0,
      scrollSpeedMultiplier: 1,
      minimumReactionTimeSeconds: 2,
      minimumReactionSpacing: 96,
      minimumVerticalCorridor: 96,
      maximumPatternEntries: 3,
      maximumHazardsPer1000Distance: 5,
    }),
    Object.freeze({
      id: 'tier-1',
      startDistance: 3_000,
      scrollSpeedMultiplier: 1.12,
      minimumReactionTimeSeconds: 1.95,
      minimumReactionSpacing: 96,
      minimumVerticalCorridor: 96,
      maximumPatternEntries: 3,
      maximumHazardsPer1000Distance: 5,
    }),
    Object.freeze({
      id: 'tier-2',
      startDistance: 7_000,
      scrollSpeedMultiplier: 1.25,
      minimumReactionTimeSeconds: 1.9,
      minimumReactionSpacing: 94,
      minimumVerticalCorridor: 94,
      maximumPatternEntries: 3,
      maximumHazardsPer1000Distance: 5,
    }),
    Object.freeze({
      id: 'tier-3',
      startDistance: 12_000,
      scrollSpeedMultiplier: 1.38,
      minimumReactionTimeSeconds: 1.85,
      minimumReactionSpacing: 92,
      minimumVerticalCorridor: 92,
      maximumPatternEntries: 4,
      maximumHazardsPer1000Distance: 5.5,
    }),
    Object.freeze({
      id: 'tier-4',
      startDistance: 18_000,
      scrollSpeedMultiplier: 1.5,
      minimumReactionTimeSeconds: 1.8,
      minimumReactionSpacing: 90,
      minimumVerticalCorridor: 90,
      maximumPatternEntries: 4,
      maximumHazardsPer1000Distance: 5.5,
    }),
    Object.freeze({
      id: 'tier-5',
      startDistance: 26_000,
      scrollSpeedMultiplier: 1.6,
      minimumReactionTimeSeconds: 1.75,
      minimumReactionSpacing: 88,
      minimumVerticalCorridor: 88,
      maximumPatternEntries: 5,
      maximumHazardsPer1000Distance: 6,
    }),
  ]),
});

export const M5_POLICY_CONFIG: Readonly<LiveEncounterPolicyConfig> = Object.freeze({
  ...PROTOTYPE_LIVE_ENCOUNTER_POLICY_CONFIG,
  difficulty: M5_DIFFICULTY_CONFIG,
  pacing: M5_PACING_CONFIG,
  fullRestSpeedMultiplier: 2,
  restSeconds: 0,
});
