import { describe, expect, it } from 'vitest';
import { PROTOTYPE_PATTERN_REACHABILITY_CONTEXT } from '../../src/generation/FlightReachability';
import {
  createLiveEncounterPolicyState,
  evaluateLiveEncounterReadability,
  scaleLiveEncounterRunMotion,
  selectLiveEncounterCandidates,
} from '../../src/generation/LiveEncounterPolicy';
import { M5_AUTHORED_PRESSURE_ENCOUNTER_SEGMENTS } from '../../src/generation/M5AuthoredPressureEncounterSegments';
import { PROTOTYPE_M6_TRIAL_HAZARD_PATTERN_CATALOG } from '../../src/generation/M6MoltenSpikeTrial';
import { scheduleNextPattern } from '../../src/generation/PatternSpawnScheduler';
import { validatePattern } from '../../src/generation/PatternValidator';
import { createRunGenerationState } from '../../src/generation/RunGenerationState';
import { M5_POLICY_CONFIG } from '../support/M5PolicyTuning';

const countCollectibles = (pattern: (typeof M5_AUTHORED_PRESSURE_ENCOUNTER_SEGMENTS)[number]) =>
  (pattern.collectiblePaths ?? []).reduce((total, path) => total + path.points.length, 0);

const evaluateAt = (
  pattern: (typeof M5_AUTHORED_PRESSURE_ENCOUNTER_SEGMENTS)[number],
  runDistance: number,
) => {
  const state = createLiveEncounterPolicyState(
    runDistance,
    PROTOTYPE_PATTERN_REACHABILITY_CONTEXT,
    M5_POLICY_CONFIG,
  );
  const selection = selectLiveEncounterCandidates([pattern], runDistance, state, M5_POLICY_CONFIG);
  const scrollSpeed = scaleLiveEncounterRunMotion(
    { baseScrollSpeed: 350 },
    runDistance,
    M5_POLICY_CONFIG,
  ).baseScrollSpeed;
  const evaluations = evaluateLiveEncounterReadability(
    [...selection.primaryCatalog, ...selection.deferredCatalog],
    state,
    selection.pacing,
    0,
    runDistance,
    runDistance,
    scrollSpeed,
    PROTOTYPE_PATTERN_REACHABILITY_CONTEXT.playerExtents,
    M5_POLICY_CONFIG,
  );
  return { evaluations, selection };
};

describe('M5 authored pressure encounter segments', () => {
  it('adds five unique pressure segments to the live catalog', () => {
    expect(M5_AUTHORED_PRESSURE_ENCOUNTER_SEGMENTS).toHaveLength(5);
    expect(new Set(M5_AUTHORED_PRESSURE_ENCOUNTER_SEGMENTS.map((pattern) => pattern.id)).size).toBe(
      5,
    );
    expect(
      new Set(
        M5_AUTHORED_PRESSURE_ENCOUNTER_SEGMENTS.map((pattern) => pattern.profile.varietyFamilyId),
      ).size,
    ).toBe(5);

    for (const pattern of M5_AUTHORED_PRESSURE_ENCOUNTER_SEGMENTS) {
      expect(pattern.entries).toHaveLength(2);
      expect(PROTOTYPE_M6_TRIAL_HAZARD_PATTERN_CATALOG).toContain(pattern);
    }
  });

  it.each(M5_AUTHORED_PRESSURE_ENCOUNTER_SEGMENTS)(
    '$id passes existing geometry, reachability and collectible-route validation',
    (pattern) => {
      expect(validatePattern(pattern)).toEqual({ valid: true, issues: [] });
    },
  );

  it.each(M5_AUTHORED_PRESSURE_ENCOUNTER_SEGMENTS)(
    '$id schedules deterministically through the existing scheduler',
    (pattern) => {
      const schedule = () =>
        scheduleNextPattern({
          catalog: [pattern],
          patternStartDistance: 8_000,
          reachability: PROTOTYPE_PATTERN_REACHABILITY_CONTEXT,
          state: createRunGenerationState('m5-pressure-segment'),
        });
      const first = schedule();
      const replay = schedule();

      expect(replay).toEqual(first);
      expect(first).toMatchObject({ status: 'accepted', patternId: pattern.id });
      if (first.status !== 'accepted') {
        throw new Error(`Expected ${pattern.id} to schedule.`);
      }
      expect(first.spawns).toHaveLength(2);
    },
  );

  it.each(M5_AUTHORED_PRESSURE_ENCOUNTER_SEGMENTS)(
    '$id is withheld before tier two and admitted during tier-two High pressure',
    (pattern) => {
      const early = evaluateAt(pattern, 6_400);
      expect(early.selection).toMatchObject({
        difficulty: { tierIndex: 1 },
        pacing: { intensity: 'high' },
        primaryCatalog: [],
        deferredCatalog: [],
      });

      const high = evaluateAt(pattern, 7_200);
      expect(high.selection).toMatchObject({
        difficulty: { tierIndex: 2 },
        pacing: { intensity: 'high' },
        primaryCatalog: [pattern],
      });
      expect(high.evaluations[0]).toMatchObject({
        intrinsicallyEligible: true,
        decision: { status: 'reserved' },
      });
    },
  );

  it('keeps every pressure route sparse and single-purpose', () => {
    for (const pattern of M5_AUTHORED_PRESSURE_ENCOUNTER_SEGMENTS) {
      const collectibleCount = countCollectibles(pattern);
      expect(pattern.collectiblePaths).toHaveLength(1);
      expect(collectibleCount).toBeGreaterThan(5);
      expect(collectibleCount).toBeLessThanOrEqual(20);
    }
  });
});
