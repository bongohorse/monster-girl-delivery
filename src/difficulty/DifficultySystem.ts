import type { FlightTuningValues } from '../config/FlightTuningConfig';
import { assertNonNegativeFinite, assertPositiveFinite } from '../config/NumberChecks';
import { validateOnce } from '../config/ValidateOnce';
import type { HazardPattern } from '../generation/HazardPattern';
import {
  type PatternValidationConstraints,
  PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS,
} from '../generation/PatternValidator';

export interface DifficultyParameters {
  readonly maximumHazardsPer1000Distance: number;
  readonly maximumPatternEntries: number;
  readonly minimumReactionSpacing: number;
  readonly minimumReactionTimeSeconds: number;
  readonly minimumVerticalCorridor: number;
  readonly scrollSpeedMultiplier: number;
}

export interface DifficultyTierDefinition extends DifficultyParameters {
  readonly id: string;
  readonly startDistance: number;
}

export interface DifficultyConfig {
  readonly tiers: ReadonlyArray<Readonly<DifficultyTierDefinition>>;
}

export interface DifficultySnapshot extends DifficultyParameters {
  readonly capped: boolean;
  readonly nextTierStartDistance: number | null;
  readonly tierId: string;
  readonly tierIndex: number;
}

const createTier = (definition: DifficultyTierDefinition): Readonly<DifficultyTierDefinition> =>
  Object.freeze({ ...definition });

/** Long runs keep getting faster: one step every second wave after the opening tiers. */
const LATE_TIERS = Object.freeze({
  count: 10,
  distance: 10_800,
  firstIndex: 10,
  firstStartDistance: 58_200,
  reactionStepSeconds: 0.03,
  scrollSpeedStep: 0.1,
});

const createLateTier = (step: number): Readonly<DifficultyTierDefinition> =>
  createTier({
    id: `tier-${LATE_TIERS.firstIndex + step}`,
    startDistance: LATE_TIERS.firstStartDistance + step * LATE_TIERS.distance,
    scrollSpeedMultiplier: Math.round((2 + (step + 1) * LATE_TIERS.scrollSpeedStep) * 100) / 100,
    minimumReactionTimeSeconds:
      Math.round((1.45 - (step + 1) * LATE_TIERS.reactionStepSeconds) * 100) / 100,
    minimumReactionSpacing: 88,
    minimumVerticalCorridor: 88,
    maximumPatternEntries: 5,
    maximumHazardsPer1000Distance: 7,
  });

/**
 * PROTOTYPE progression. The run doubles its speed within about 100 seconds and then climbs on in
 * smaller steps, to three times its opening speed after 15 km. Each tier starts shortly before the
 * calm stretch of a wave (`PROTOTYPE_WAVE_TUNING`), early enough that no encounter behind it has been
 * admitted yet. The stream keeps the old speed until the wave has cleared, so the faster speed
 * arrives with the calm and the next wave is built for it; anything announcing it must watch the
 * applied speed.
 */
export const PROTOTYPE_DIFFICULTY_CONFIG: Readonly<DifficultyConfig> = Object.freeze({
  tiers: Object.freeze([
    createTier({
      id: 'tier-0',
      startDistance: 0,
      scrollSpeedMultiplier: 1,
      minimumReactionTimeSeconds: 2,
      minimumReactionSpacing: 96,
      minimumVerticalCorridor: 96,
      maximumPatternEntries: 4,
      maximumHazardsPer1000Distance: 7,
    }),
    createTier({
      id: 'tier-1',
      startDistance: 4_200,
      scrollSpeedMultiplier: 1.1,
      minimumReactionTimeSeconds: 1.95,
      minimumReactionSpacing: 96,
      minimumVerticalCorridor: 96,
      maximumPatternEntries: 4,
      maximumHazardsPer1000Distance: 7,
    }),
    createTier({
      id: 'tier-2',
      startDistance: 9_600,
      scrollSpeedMultiplier: 1.21,
      minimumReactionTimeSeconds: 1.9,
      minimumReactionSpacing: 94,
      minimumVerticalCorridor: 94,
      maximumPatternEntries: 4,
      maximumHazardsPer1000Distance: 7,
    }),
    createTier({
      id: 'tier-3',
      startDistance: 15_000,
      scrollSpeedMultiplier: 1.33,
      minimumReactionTimeSeconds: 1.85,
      minimumReactionSpacing: 92,
      minimumVerticalCorridor: 92,
      maximumPatternEntries: 4,
      maximumHazardsPer1000Distance: 7,
    }),
    createTier({
      id: 'tier-4',
      startDistance: 20_400,
      scrollSpeedMultiplier: 1.45,
      minimumReactionTimeSeconds: 1.8,
      minimumReactionSpacing: 90,
      minimumVerticalCorridor: 90,
      maximumPatternEntries: 4,
      maximumHazardsPer1000Distance: 7,
    }),
    createTier({
      id: 'tier-5',
      startDistance: 25_800,
      scrollSpeedMultiplier: 1.57,
      minimumReactionTimeSeconds: 1.72,
      minimumReactionSpacing: 88,
      minimumVerticalCorridor: 88,
      maximumPatternEntries: 5,
      maximumHazardsPer1000Distance: 7,
    }),
    createTier({
      id: 'tier-6',
      startDistance: 31_200,
      scrollSpeedMultiplier: 1.69,
      minimumReactionTimeSeconds: 1.65,
      minimumReactionSpacing: 88,
      minimumVerticalCorridor: 88,
      maximumPatternEntries: 5,
      maximumHazardsPer1000Distance: 7,
    }),
    createTier({
      id: 'tier-7',
      startDistance: 36_600,
      scrollSpeedMultiplier: 1.8,
      minimumReactionTimeSeconds: 1.58,
      minimumReactionSpacing: 88,
      minimumVerticalCorridor: 88,
      maximumPatternEntries: 5,
      maximumHazardsPer1000Distance: 7,
    }),
    createTier({
      id: 'tier-8',
      startDistance: 42_000,
      scrollSpeedMultiplier: 1.9,
      minimumReactionTimeSeconds: 1.52,
      minimumReactionSpacing: 88,
      minimumVerticalCorridor: 88,
      maximumPatternEntries: 5,
      maximumHazardsPer1000Distance: 7,
    }),
    createTier({
      id: 'tier-9',
      startDistance: 47_400,
      scrollSpeedMultiplier: 2,
      minimumReactionTimeSeconds: 1.45,
      minimumReactionSpacing: 88,
      minimumVerticalCorridor: 88,
      maximumPatternEntries: 5,
      maximumHazardsPer1000Distance: 7,
    }),
    ...Array.from({ length: LATE_TIERS.count }, (_, step) => createLateTier(step)),
  ]),
});

const assertValidParameters = (parameters: Readonly<DifficultyParameters>): void => {
  assertPositiveFinite(parameters.maximumHazardsPer1000Distance, 'maximumHazardsPer1000Distance');

  if (
    !Number.isSafeInteger(parameters.maximumPatternEntries) ||
    parameters.maximumPatternEntries <= 0
  ) {
    throw new RangeError('maximumPatternEntries must be a positive safe integer.');
  }

  assertNonNegativeFinite(parameters.minimumReactionSpacing, 'minimumReactionSpacing');
  assertPositiveFinite(parameters.minimumReactionTimeSeconds, 'minimumReactionTimeSeconds');
  assertPositiveFinite(parameters.minimumVerticalCorridor, 'minimumVerticalCorridor');
  assertPositiveFinite(parameters.scrollSpeedMultiplier, 'scrollSpeedMultiplier');
};

const assertMonotonicProgression = (
  previous: Readonly<DifficultyTierDefinition>,
  current: Readonly<DifficultyTierDefinition>,
): void => {
  if (
    current.scrollSpeedMultiplier < previous.scrollSpeedMultiplier ||
    current.maximumPatternEntries < previous.maximumPatternEntries ||
    current.maximumHazardsPer1000Distance < previous.maximumHazardsPer1000Distance ||
    current.minimumReactionTimeSeconds > previous.minimumReactionTimeSeconds ||
    current.minimumReactionSpacing > previous.minimumReactionSpacing ||
    current.minimumVerticalCorridor > previous.minimumVerticalCorridor
  ) {
    throw new RangeError(
      'Difficulty tiers must progress monotonically in their intended directions.',
    );
  }
};

const assertValidDifficultyConfig = validateOnce<DifficultyConfig>((config) => {
  if (config.tiers.length === 0) {
    throw new RangeError('Difficulty config must contain at least one tier.');
  }

  const ids = new Set<string>();

  for (const [index, tier] of config.tiers.entries()) {
    if (tier.id.trim().length === 0 || ids.has(tier.id)) {
      throw new TypeError('Difficulty tier ids must be non-empty and unique.');
    }
    ids.add(tier.id);
    assertNonNegativeFinite(tier.startDistance, 'Difficulty tier startDistance');
    assertValidParameters(tier);

    if (index === 0 && tier.startDistance !== 0) {
      throw new RangeError('The first difficulty tier must start at run distance zero.');
    }

    const previous = config.tiers[index - 1];

    if (previous !== undefined) {
      if (tier.startDistance <= previous.startDistance) {
        throw new RangeError('Difficulty tier start distances must increase strictly.');
      }
      assertMonotonicProgression(previous, tier);
    }
  }
});

/** Derives the difficulty from logical run distance alone. It holds until `nextTierStartDistance`. */
export const calculateDifficulty = (
  runDistance: number,
  config: Readonly<DifficultyConfig> = PROTOTYPE_DIFFICULTY_CONFIG,
): Readonly<DifficultySnapshot> => {
  assertNonNegativeFinite(runDistance, 'Difficulty runDistance');
  assertValidDifficultyConfig(config);

  let tierIndex = 0;

  for (let index = 1; index < config.tiers.length; index += 1) {
    const tier = config.tiers[index];

    if (tier === undefined || runDistance < tier.startDistance) {
      break;
    }
    tierIndex = index;
  }

  const tier = config.tiers[tierIndex];

  if (tier === undefined) {
    throw new RangeError('Difficulty config did not resolve a tier.');
  }

  const nextTier = config.tiers[tierIndex + 1];

  return Object.freeze({
    capped: nextTier === undefined,
    maximumHazardsPer1000Distance: tier.maximumHazardsPer1000Distance,
    maximumPatternEntries: tier.maximumPatternEntries,
    minimumReactionSpacing: tier.minimumReactionSpacing,
    minimumReactionTimeSeconds: tier.minimumReactionTimeSeconds,
    minimumVerticalCorridor: tier.minimumVerticalCorridor,
    nextTierStartDistance: nextTier?.startDistance ?? null,
    scrollSpeedMultiplier: tier.scrollSpeedMultiplier,
    tierId: tier.id,
    tierIndex,
  });
};

const FLIGHT_ACCELERATION_RESPONSE_GAIN = 0.45;
const FLIGHT_VELOCITY_RESPONSE_GAIN = 0.2;

/**
 * Keeps some extra vertical authority as horizontal reaction time shrinks without making late-run
 * input twitchy. World speed remains the difficulty authority; flight only follows a softened share
 * of that increase so the one-button arc keeps the same general feel throughout the run.
 */
export const scaleFlightTuningForDifficulty = (
  baseFlightTuning: Readonly<FlightTuningValues>,
  difficulty: Readonly<DifficultySnapshot>,
): Readonly<FlightTuningValues> => {
  const speedIncrease = difficulty.scrollSpeedMultiplier - 1;
  const accelerationMultiplier = 1 + speedIncrease * FLIGHT_ACCELERATION_RESPONSE_GAIN;
  const velocityMultiplier = 1 + speedIncrease * FLIGHT_VELOCITY_RESPONSE_GAIN;
  return Object.freeze({
    gravity: baseFlightTuning.gravity * accelerationMultiplier,
    thrust: baseFlightTuning.thrust * accelerationMultiplier,
    maxFallVelocity: baseFlightTuning.maxFallVelocity * velocityMultiplier,
    maxRiseVelocity: baseFlightTuning.maxRiseVelocity * velocityMultiplier,
  });
};

export const createDifficultyPatternValidationConstraints = (
  difficulty: Readonly<DifficultySnapshot>,
): Readonly<PatternValidationConstraints> =>
  Object.freeze({
    ...PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS,
    minimumReactionSpacing: difficulty.minimumReactionSpacing,
    minimumVerticalCorridor: difficulty.minimumVerticalCorridor,
  });

/** Narrows candidate availability only; callers must still run geometry/reachability validation. */
export const filterPatternsForDifficulty = (
  catalog: ReadonlyArray<Readonly<HazardPattern>>,
  difficulty: Readonly<DifficultySnapshot>,
): ReadonlyArray<Readonly<HazardPattern>> =>
  catalog.filter(
    ({ entries, profile, runLength }) =>
      difficulty.tierIndex >= profile.minimumTierIndex &&
      entries.length <= difficulty.maximumPatternEntries &&
      (entries.length / runLength) * 1_000 <= difficulty.maximumHazardsPer1000Distance,
  );
