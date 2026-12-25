import { describe, expect, it } from 'vitest';
import type { EncounterStreamObservation } from '../../src/generation/EncounterStreamObservation';
import {
  createGeneratedHazardStream,
  PROTOTYPE_LIVE_RUN_SEED,
  planGeneratedHazardMotion,
} from '../../src/generation/GeneratedHazardStream';
import { createHazardPattern } from '../../src/generation/HazardPattern';
import { createRunGenerationState } from '../../src/generation/RunGenerationState';
import type { SeedInput } from '../../src/generation/SeededPrng';
import {
  PROTOTYPE_CORRIDOR_PATTERN,
  PROTOTYPE_HAZARD_PATTERN_FIXTURES,
} from '../support/HazardPatternSamples';
import { TEST_RUN_MOTION } from '../support/SimulationTuning';
import { TEST_ENCOUNTER_PROFILE } from '../support/TestEncounterProfile';
import { createSteadyPolicyConfig, createTestStreamContext } from '../support/TestStreamContext';

const FROM_THE_START = { minimumTierIndex: 0, maximumTierIndex: null };

const CONTEXT = createTestStreamContext(
  PROTOTYPE_HAZARD_PATTERN_FIXTURES.map((pattern) =>
    createHazardPattern({
      ...pattern,
      profile: { ...pattern.profile, difficultyTierRange: FROM_THE_START },
    }),
  ),
  { policy: createSteadyPolicyConfig('high') },
);

const REPRESENTATIVE_TRACES: ReadonlyArray<{
  readonly expected: ReadonlyArray<string>;
  readonly normalizedSeed: number;
  readonly seed: SeedInput;
}> = [
  {
    seed: 60,
    normalizedSeed: 60,
    expected: [
      'prototype-line at 928',
      'prototype-corridor at 1702',
      'prototype-offset-pair at 2218',
      'prototype-corridor at 2888.8',
      'prototype-line at 3404.8',
      'prototype-corridor at 4178.8',
    ],
  },
  {
    seed: 61,
    normalizedSeed: 61,
    expected: [
      'prototype-corridor at 928',
      'prototype-line at 1444',
      'prototype-corridor at 2218',
      'prototype-offset-pair at 2734',
      'prototype-corridor at 3404.8',
      'prototype-line at 3920.8',
    ],
  },
  {
    seed: 62,
    normalizedSeed: 62,
    expected: [
      'prototype-corridor at 928',
      'prototype-offset-pair at 1444',
      'prototype-corridor at 2114.8',
      'prototype-line at 2630.8',
      'prototype-corridor at 3404.8',
      'prototype-offset-pair at 3920.8',
    ],
  },
  {
    seed: PROTOTYPE_LIVE_RUN_SEED,
    normalizedSeed: 3_433_278_918,
    expected: [
      'prototype-corridor at 928',
      'prototype-offset-pair at 1444',
      'prototype-corridor at 2114.8',
      'prototype-offset-pair at 2630.8',
      'prototype-corridor at 3301.6',
      'prototype-offset-pair at 3817.6',
    ],
  },
];

const collectAcceptedTrace = (seed: SeedInput): ReadonlyArray<string> => {
  const trace: string[] = [];
  const context = {
    ...CONTEXT,
    observeEncounter: (event: Readonly<EncounterStreamObservation>) => {
      if (event.schedule?.status !== 'accepted') return;
      const startDistance = Math.round(event.patternStartDistance * 10) / 10;
      trace.push(`${event.schedule.patternId} at ${startDistance}`);
    },
  };
  let stream = createGeneratedHazardStream(seed, context, TEST_RUN_MOTION);
  while (trace.length < 6) {
    stream = planGeneratedHazardMotion(stream, context, TEST_RUN_MOTION, 0.05).stream;
  }
  return trace;
};

describe('seeded run validation evidence', () => {
  it.each(REPRESENTATIVE_TRACES)(
    'replays seed $seed with the recorded encounters at the recorded places',
    ({ expected, normalizedSeed, seed }) => {
      expect(createRunGenerationState(seed).seed).toBe(normalizedSeed);
      expect(collectAcceptedTrace(seed)).toEqual(expected);
    },
  );

  it('keeps rejected candidates out of the accepted live spawn stream', () => {
    const blocked = createHazardPattern({
      id: 'blocked-validation-pattern',
      runLength: 300,
      profile: { ...TEST_ENCOUNTER_PROFILE, varietyFamilyId: 'test-blocked' },
      entries: [
        {
          id: 'blocked-top',
          type: 'placeholder-barrier',
          hitbox: { left: 100, right: 148, top: 48, bottom: 220 },
        },
        {
          id: 'blocked-bottom',
          type: 'placeholder-barrier',
          hitbox: { left: 100, right: 148, top: 200, bottom: 342 },
        },
      ],
    });
    const corridor = createHazardPattern({
      ...PROTOTYPE_CORRIDOR_PATTERN,
      profile: { ...PROTOTYPE_CORRIDOR_PATTERN.profile, difficultyTierRange: FROM_THE_START },
    });
    const rejected: string[] = [];
    const context = createTestStreamContext([blocked, corridor], {
      policy: createSteadyPolicyConfig('high'),
      observeEncounter: ({ schedule }) => {
        rejected.push(...(schedule?.rejections.map(({ patternId }) => patternId) ?? []));
      },
    });
    for (let seed = 0; seed < 12; seed += 1) {
      const { spawns } = createGeneratedHazardStream(seed, context, TEST_RUN_MOTION);
      expect(spawns.map(({ entryId }) => entryId)).toEqual(['corridor-top', 'corridor-bottom']);
    }
    expect(rejected.length).toBeGreaterThan(0);
    expect(new Set(rejected)).toEqual(new Set([blocked.id]));
  });
});
