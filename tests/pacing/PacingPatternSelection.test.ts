import { describe, expect, it } from 'vitest';
import {
  calculateDifficulty,
  filterPatternsForDifficulty,
} from '../../src/difficulty/DifficultySystem';
import { createHazardPattern, type HazardPattern } from '../../src/generation/HazardPattern';
import { scheduleNextPattern } from '../../src/generation/PatternSpawnScheduler';
import { validatePattern } from '../../src/generation/PatternValidator';
import { createRunGenerationState } from '../../src/generation/RunGenerationState';
import { filterPatternsForPacing } from '../../src/pacing/PacingPatternSelection';
import { calculatePacing, type PacingSnapshot } from '../../src/pacing/PacingSystem';
import {
  PROTOTYPE_HAZARD_PATTERN_FIXTURES,
  PROTOTYPE_LINE_PATTERN,
  PROTOTYPE_OFFSET_PAIR_PATTERN,
} from '../support/HazardPatternSamples';
import { M5_DIFFICULTY_CONFIG, M5_PACING_CONFIG } from '../support/M5PolicyTuning';
import { TEST_ENCOUNTER_PROFILE } from '../support/TestEncounterProfile';

// Authored sparse content for headless pacing evidence.
const BREATHER_PATTERN = createHazardPattern({
  id: 'pacing-sparse',
  runLength: 500,
  profile: TEST_ENCOUNTER_PROFILE,
  entries: [
    {
      id: 'sparse-1',
      type: 'placeholder-barrier',
      hitbox: { left: 200, right: 248, top: 160, bottom: 208 },
    },
  ],
});
const SECOND_BREATHER_PATTERN = createHazardPattern({
  ...BREATHER_PATTERN,
  id: 'pacing-sparse-alternative',
  runLength: 700,
});
const CATALOG = Object.freeze([
  ...PROTOTYPE_HAZARD_PATTERN_FIXTURES,
  BREATHER_PATTERN,
  SECOND_BREATHER_PATTERN,
]);

const fitPacingAt = (
  catalog: ReadonlyArray<Readonly<HazardPattern>>,
  distance: number,
): ReadonlyArray<Readonly<HazardPattern>> =>
  filterPatternsForPacing(catalog, calculatePacing(distance, M5_PACING_CONFIG), distance);

describe('pacing pattern selection', () => {
  it('keeps recovery sparse, also at capped difficulty', () => {
    const difficulty = calculateDifficulty(27_600, M5_DIFFICULTY_CONFIG);
    const breather = calculatePacing(27_600, M5_PACING_CONFIG);
    const allowed = filterPatternsForDifficulty(CATALOG, difficulty);

    expect(difficulty.capped).toBe(true);
    expect(breather).toMatchObject({
      intensity: 'breather',
      maximumPatternEntries: 1,
      maximumHazardsPer1000Distance: 2,
      phaseEndDistance: 29_200,
    });
    expect(allowed).toContain(PROTOTYPE_LINE_PATTERN);
    expect(fitPacingAt(allowed, 27_600)).toEqual([BREATHER_PATTERN, SECOND_BREATHER_PATTERN]);
    expect(validatePattern(BREATHER_PATTERN).valid).toBe(true);
  });

  it('holds back a pattern for its intensity, its entries or its density alone', () => {
    const pattern = PROTOTYPE_OFFSET_PAIR_PATTERN;
    const high = calculatePacing(6_400, M5_PACING_CONFIG);
    const fits = (limits: Partial<PacingSnapshot>) =>
      filterPatternsForPacing([pattern], { ...high, ...limits }, 6_400).length === 1;

    expect(fits({})).toBe(true);
    expect(fits({ intensity: 'breather' })).toBe(false);
    expect(fits({ maximumPatternEntries: 1 })).toBe(false);
    expect(fits({ maximumHazardsPer1000Distance: 3 })).toBe(false);
  });

  it('accepts exact pressure/window limits and rejects patterns crossing the next phase', () => {
    expect(fitPacingAt([BREATHER_PATTERN], 1_100)).toEqual([BREATHER_PATTERN]);
    expect(fitPacingAt([BREATHER_PATTERN], 1_100.001)).toEqual([]);

    // A challenge candidate that otherwise fits high pressure cannot spill into guaranteed recovery.
    expect(fitPacingAt([PROTOTYPE_OFFSET_PAIR_PATTERN], 13_280)).toEqual([
      PROTOTYPE_OFFSET_PAIR_PATTERN,
    ]);
    expect(fitPacingAt([PROTOTYPE_OFFSET_PAIR_PATTERN], 13_281)).toEqual([]);
    expect(fitPacingAt(CATALOG, 13_799)).toEqual([]);
  });

  it('does not silently relax recovery limits when the catalog has no sparse content', () => {
    expect(fitPacingAt(PROTOTYPE_HAZARD_PATTERN_FIXTURES, 0)).toEqual([]);
  });

  it('preserves difficulty restrictions even during high pressure', () => {
    const strictDifficulty = {
      ...calculateDifficulty(0),
      maximumPatternEntries: 1,
      maximumHazardsPer1000Distance: 2,
    };
    expect(fitPacingAt(filterPatternsForDifficulty(CATALOG, strictDifficulty), 11_500)).toEqual([
      BREATHER_PATTERN,
      SECOND_BREATHER_PATTERN,
    ]);
  });

  it('keeps unsafe geometry subject to scheduler rejection even when pacing eligibility passes', () => {
    const blocked = createHazardPattern({
      ...BREATHER_PATTERN,
      id: 'blocked-sparse',
      entries: [
        {
          id: 'wall',
          type: 'placeholder-barrier',
          hitbox: { left: 200, right: 248, top: 48, bottom: 342 },
        },
      ],
    });
    const catalog = fitPacingAt([blocked], 0);
    expect(catalog).toEqual([blocked]);
    const schedule = scheduleNextPattern({
      catalog,
      patternStartDistance: 0,
      state: createRunGenerationState('blocked-pacing'),
    });
    expect(schedule.status).toBe('exhausted');
    expect(
      schedule.rejections.every((rejection) =>
        rejection.issues.some((issue) => issue.code === 'vertical-route-blocked'),
      ),
    ).toBe(true);
  });

  it.each(['pacing-replay', 42, 0])(
    'replays pacing and validated encounters from seed %s',
    (seed) => {
      const replay = () => {
        let state = createRunGenerationState(seed);
        let distance = 0;
        const trace = [];

        for (let cycle = 0; cycle < 20; cycle += 1) {
          for (const phase of M5_PACING_CONFIG.phases) {
            const pacing = calculatePacing(distance, M5_PACING_CONFIG);
            const catalog = filterPatternsForPacing(
              filterPatternsForDifficulty(
                CATALOG,
                calculateDifficulty(distance, M5_DIFFICULTY_CONFIG),
              ),
              pacing,
              distance,
            );
            const schedule = scheduleNextPattern({
              catalog,
              patternStartDistance: distance,
              state,
            });
            expect(schedule.status).toBe('accepted');
            if (schedule.status !== 'accepted')
              throw new Error('Expected eligible validated content.');
            expect(schedule.nextPatternStartDistance).toBeLessThanOrEqual(pacing.phaseEndDistance);
            if (pacing.intensity === 'breather') {
              expect(schedule.spawns).toHaveLength(1);
              expect([BREATHER_PATTERN.id, SECOND_BREATHER_PATTERN.id]).toContain(
                schedule.patternId,
              );
            }
            trace.push({ pacing, schedule });
            state = schedule.state;
            distance += phase.distanceLength;
          }
        }
        return trace;
      };
      expect(replay()).toEqual(replay());
    },
  );
});
