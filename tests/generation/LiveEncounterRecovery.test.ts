import { describe, expect, it } from 'vitest';
import { PROTOTYPE_FLIGHT_TUNING_DEFAULTS } from '../../src/config/FlightTuningConfig';
import { PROTOTYPE_RUN_MOTION_DEFAULTS } from '../../src/config/RunMotionConfig';
import { laser } from '../../src/generation/EncounterParts';
import { PROTOTYPE_PATTERN_REACHABILITY_CONTEXT as REACHABILITY } from '../../src/generation/FlightReachability';
import {
  advanceGeneratedHazardStream,
  clearHazardStream,
  createGeneratedHazardStream,
  type GeneratedHazardStreamContext,
  PROTOTYPE_MINIMUM_ADMISSION_DISTANCE,
  planGeneratedHazardMotion,
} from '../../src/generation/GeneratedHazardStream';
import { createHazardPattern } from '../../src/generation/HazardPattern';
import type { LiveEncounterPolicyConfig } from '../../src/generation/LiveEncounterPolicy';
import {
  PROTOTYPE_TIMED_PULSE_PATTERN,
  PROTOTYPE_ZAPPER_PATTERN,
} from '../../src/generation/PrototypeHazardPatternFixtures';
import { LIVE_STREAM_CONTEXT } from '../support/LiveCourseHarness';
import { M5_POLICY_CONFIG } from '../support/M5PolicyTuning';
import { TEST_ENCOUNTER_PROFILE } from '../support/TestEncounterProfile';

const MOTION = { baseScrollSpeed: 350 };
const POLICY: LiveEncounterPolicyConfig = {
  ...M5_POLICY_CONFIG,
  difficulty: {
    tiers: [
      {
        id: 'test',
        startDistance: 0,
        scrollSpeedMultiplier: 1,
        minimumReactionTimeSeconds: 2,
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
        intensity: 'low',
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
};
const LOW_EXIT = createHazardPattern({
  id: 'forced-low-exit',
  runLength: 300,
  profile: TEST_ENCOUNTER_PROFILE,
  entries: [
    {
      id: 'upper-wall',
      type: 'placeholder-barrier',
      hitbox: { left: 100, right: 300, top: 48, bottom: 240 },
    },
  ],
});
const HIGH_ENTRY = createHazardPattern({
  id: 'forced-high-entry',
  runLength: 300,
  profile: TEST_ENCOUNTER_PROFILE,
  entries: [
    {
      id: 'lower-wall',
      type: 'placeholder-barrier',
      hitbox: { left: 70, right: 300, top: 150, bottom: 342 },
    },
  ],
});
const contextFor = (
  catalog: GeneratedHazardStreamContext['catalog'],
): GeneratedHazardStreamContext => ({ catalog, policy: POLICY, reachability: REACHABILITY });

describe('live stream recovery regressions', () => {
  it('keeps the entire default second breather empty and resumes pressure after its boundary', () => {
    const context = {
      catalog: [PROTOTYPE_ZAPPER_PATTERN],
      policy: M5_POLICY_CONFIG,
      reachability: REACHABILITY,
    };
    let state = createGeneratedHazardStream('breather-lead-in', context, MOTION);
    let breatherFrames = 0;
    let sawExactBoundary = false;
    let sawReservedPressureAfterBoundary = false;
    let sawZapperSpawnAfterBoundary = false;
    while (state.runDistance < 4_800) {
      const speed = state.schedulingWindow.scrollSpeed;
      const boundary =
        state.runDistance < 2_500 ? 2_500 : state.runDistance < 3_900 ? 3_900 : 4_800;
      const distance = Math.min(state.runDistance + speed * 0.05, boundary);
      state = advanceGeneratedHazardStream(
        state,
        distance,
        context,
        MOTION,
        (distance - state.runDistance) / speed,
      );
      if (distance >= 2_500 && distance < 3_900) {
        breatherFrames += 1;
        expect(state.policy?.pacing.intensity).toBe('breather');
        // The generator may pre-reserve a future next-phase encounter, but no readability window
        // may be active during the breather itself.
        expect(
          state.policy?.readability.reservations.every(
            (reservation) =>
              reservation.activeWindow.startSeconds > 0 || reservation.activeWindow.endSeconds <= 0,
          ),
        ).toBe(true);
      }
      if (distance === 3_900) {
        sawExactBoundary = true;
        expect(state.policy?.pacing.intensity).toBe('medium');
      }
      if (distance >= 3_900 && distance < 4_800) {
        sawReservedPressureAfterBoundary ||= Boolean(
          state.policy?.readability.reservations.some(
            (reservation) => reservation.patternId === PROTOTYPE_ZAPPER_PATTERN.id,
          ),
        );
        sawZapperSpawnAfterBoundary ||= state.spawns.some(
          (spawn) => spawn.patternId === PROTOTYPE_ZAPPER_PATTERN.id,
        );
      }
    }
    expect(breatherFrames).toBeGreaterThan(50);
    expect(sawExactBoundary).toBe(true);
    expect(sawReservedPressureAfterBoundary).toBe(true);
    expect(sawZapperSpawnAfterBoundary).toBe(true);
    expect(state.policy?.pacing.intensity).toBe('breather');
  });

  it('resumes after readability expiry with a fresh minimum reaction horizon', () => {
    const pulse = createHazardPattern({
      ...PROTOTYPE_TIMED_PULSE_PATTERN,
      profile: {
        ...PROTOTYPE_TIMED_PULSE_PATTERN.profile,
        difficultyTierRange: { minimumTierIndex: 0, maximumTierIndex: null },
      },
    });
    const context = contextFor([pulse]);
    let state = createGeneratedHazardStream('readability-recovery', context, MOTION);
    expect(state.scheduledPatternCount).toBe(1);
    let blocked = false;
    let resumed = false;
    for (let frame = 0; frame < 300; frame += 1) {
      const previous = state;
      state = advanceGeneratedHazardStream(
        state,
        state.runDistance + 350 / 60,
        context,
        MOTION,
        1 / 60,
      );
      if (state.scheduledPatternCount === 1 && state.runDistance > 620) blocked = true;
      if (state.scheduledPatternCount > previous.scheduledPatternCount) {
        resumed = true;
        for (const spawn of state.spawns.filter((spawn) => !previous.spawns.includes(spawn))) {
          expect(spawn.approachTiming.meetsMinimumReactionTime).toBe(true);
          expect(spawn.approachTiming.timeToImpactSeconds).toBeGreaterThanOrEqual(2);
        }
      }
    }
    expect(blocked).toBe(true);
    expect(resumed).toBe(true);
    expect(state.status).toBe('active');
  });

  it('conditions accepted exits on geometry and recovers from an incompatible next entry', () => {
    const run = () => {
      const initial = createGeneratedHazardStream(
        'transition-recovery',
        contextFor([LOW_EXIT]),
        MOTION,
      );
      expect(initial.scheduledPatternCount).toBe(1);
      expect(initial.policy?.exitEnvelope.states.every((state) => state.positionY >= 264)).toBe(
        true,
      );
      const nextContext = contextFor([HIGH_ENTRY]);
      // Encounters of a run are wider than authored, so the first one ends later.
      const rejected = advanceGeneratedHazardStream(initial, 390, nextContext, MOTION, 390 / 350);
      expect(rejected.scheduledPatternCount).toBe(1);
      expect(rejected.generationState).not.toEqual(initial.generationState);
      expect(rejected.status).toBe('active');
      expect(rejected.nextPatternStartDistance).toBeGreaterThan(initial.nextPatternStartDistance);
      let recovered = rejected;
      for (let frame = 0; frame < 180; frame += 1) {
        recovered = advanceGeneratedHazardStream(
          recovered,
          recovered.runDistance + 350 / 60,
          nextContext,
          MOTION,
          1 / 60,
        );
      }
      expect(recovered.scheduledPatternCount).toBeGreaterThan(1);
      expect(recovered.spawns.some((spawn) => spawn.patternId === HIGH_ENTRY.id)).toBe(true);
      return recovered;
    };
    expect(run()).toEqual(run());
  });

  it.each([175, 500])(
    'drains pending content before applying speed %s and flight tuning',
    (requestedSpeed) => {
      const context = contextFor([LOW_EXIT]);
      const initial = createGeneratedHazardStream('parameter-recovery', context, MOTION);
      const requestedTuning = { ...PROTOTYPE_FLIGHT_TUNING_DEFAULTS, gravity: 1200 };
      const changedContext = {
        ...context,
        reachability: { ...REACHABILITY, flightTuning: requestedTuning },
      };
      const requestedMotion = { baseScrollSpeed: requestedSpeed };
      let state = advanceGeneratedHazardStream(initial, 0, changedContext, requestedMotion);
      expect(state.schedulingWindow.scrollSpeed).toBe(350);
      expect(state.policy?.flightTuning).toEqual(PROTOTYPE_FLIGHT_TUNING_DEFAULTS);
      expect(state.policy?.exitEnvelope).toEqual(initial.policy?.exitEnvelope);
      expect(state.policy?.readability).toEqual(initial.policy?.readability);
      for (let frame = 0; frame < 240 && state.schedulingWindow.scrollSpeed === 350; frame += 1) {
        state = advanceGeneratedHazardStream(
          state,
          state.runDistance + 350 / 60,
          changedContext,
          requestedMotion,
          1 / 60,
        );
        if (state.schedulingWindow.scrollSpeed === 350) expect(state.scheduledPatternCount).toBe(1);
      }
      expect(state.schedulingWindow.scrollSpeed).toBe(requestedSpeed);
      expect(state.policy?.flightTuning).toEqual(requestedTuning);
      expect(state.runDistance).toBeGreaterThanOrEqual(
        initial.policy?.exitEnvelope.runDistance ?? 0,
      );
      expect(state.spawns.every((spawn) => spawn.approachTiming.meetsMinimumReactionTime)).toBe(
        true,
      );
    },
  );

  it.each([
    ['slower scroll', { baseScrollSpeed: 875 }, PROTOTYPE_FLIGHT_TUNING_DEFAULTS],
    [
      'stronger gravity',
      { baseScrollSpeed: 900 },
      { ...PROTOTYPE_FLIGHT_TUNING_DEFAULTS, gravity: 830 },
    ],
  ])(
    'starts afresh ahead of the courier when a late laser held back a %s',
    (_name, motion, flightTuning) => {
      const [tier] = POLICY.difficulty.tiers;
      if (!tier) throw new Error('Expected one test tier.');
      const context: GeneratedHazardStreamContext = {
        catalog: [
          createHazardPattern({
            id: 'late-laser',
            runLength: 400,
            profile: TEST_ENCOUNTER_PROFILE,
            entries: [laser('floor-laser', 336)],
          }),
        ],
        policy: {
          ...POLICY,
          difficulty: { tiers: [{ ...tier, minimumReactionTimeSeconds: 1.15 }] },
        },
        reachability: REACHABILITY,
      };
      let state = createGeneratedHazardStream('late-tuning', context, { baseScrollSpeed: 900 });
      const tuned = {
        ...context,
        catalog: [HIGH_ENTRY],
        reachability: { ...REACHABILITY, flightTuning },
      };
      const planned = state.nextPatternStartDistance;
      // The beam outlasts the encounter, so the run passes the next start while the change waits.
      for (let frame = 0; frame < 400 && state.scheduledPatternCount === 1; frame += 1) {
        const plan = planGeneratedHazardMotion(state, tuned, motion, 1 / 60);
        state = advanceGeneratedHazardStream(plan.stream, plan.endRunDistance, tuned, motion);
      }

      expect(state.runDistance).toBeGreaterThan(planned);
      const admitted = state.spawns[state.spawns.length - 1];
      expect(state.scheduledPatternCount).toBe(2);
      expect(
        (admitted?.patternStartDistance ?? 0) -
          (admitted?.approachTiming.observedAtRunDistance ?? 0),
      ).toBeGreaterThanOrEqual(PROTOTYPE_MINIMUM_ADMISSION_DISTANCE);
    },
  );

  // Seen with the Director panel: one step up on the climb speed, taken back two seconds later.
  it('starts afresh ahead of the courier when a held back change is taken back', () => {
    const motion = PROTOTYPE_RUN_MOTION_DEFAULTS;
    const flightTuning = { ...PROTOTYPE_FLIGHT_TUNING_DEFAULTS, maxRiseVelocity: 625 };
    const tuned: GeneratedHazardStreamContext = {
      ...LIVE_STREAM_CONTEXT,
      baseFlightTuning: flightTuning,
      reachability: { ...REACHABILITY, flightTuning },
    };
    let state = clearHazardStream(
      createGeneratedHazardStream(12, LIVE_STREAM_CONTEXT, motion),
      140_000,
    );
    for (let frame = 0; frame < 15 * 60; frame += 1) {
      const context = frame >= 10 * 60 && frame < 12 * 60 ? tuned : LIVE_STREAM_CONTEXT;
      const { scheduledPatternCount } = state;
      const plan = planGeneratedHazardMotion(state, context, motion, 1 / 60);
      state = advanceGeneratedHazardStream(plan.stream, plan.endRunDistance, context, motion);
      if (state.scheduledPatternCount === scheduledPatternCount || frame < 10 * 60) continue;
      const admitted = state.spawns[state.spawns.length - 1];
      expect((admitted?.patternStartDistance ?? 0) - state.runDistance).toBeGreaterThan(
        PROTOTYPE_MINIMUM_ADMISSION_DISTANCE - state.schedulingWindow.scrollSpeed / 60,
      );
    }
  });
});
