import { describe, expect, it, vi } from 'vitest';
import { BEHIND_COURIER_DISTANCE } from '../../src/game/PrototypeFlightLayout';
import { FIRST_DELIVERY_PROTECTED_INTERVALS } from '../../src/generation/FirstDeliveryRoute';
import {
  advanceGeneratedHazardStream,
  clearHazardStream,
  createGeneratedHazardStream,
  PROTOTYPE_LIVE_RUN_SEED,
  PROTOTYPE_MINIMUM_ADMISSION_DISTANCE,
  planGeneratedHazardMotion,
} from '../../src/generation/GeneratedHazardStream';
import { createHazardPattern } from '../../src/generation/HazardPattern';
import { PROTOTYPE_M6_TRIAL_HAZARD_PATTERN_CATALOG } from '../../src/generation/M6MoltenSpikeTrial';
import { PROTOTYPE_PLAYER_COLLISION_EXTENTS } from '../../src/systems/HazardCollision';
import {
  PROTOTYPE_HAZARD_PATTERN_FIXTURES,
  PROTOTYPE_ZAPPER_PATTERN,
} from '../support/HazardPatternSamples';
import { TEST_FLIGHT_TUNING, TEST_RUN_MOTION } from '../support/SimulationTuning';
import { TEST_ENCOUNTER_PROFILE } from '../support/TestEncounterProfile';
import { createSteadyPolicyConfig, createTestStreamContext } from '../support/TestStreamContext';

const STEADY_CONTEXT = createTestStreamContext(PROTOTYPE_HAZARD_PATTERN_FIXTURES, {
  policy: createSteadyPolicyConfig('high'),
});

describe('reserved delivery handoff', () => {
  it.each([PROTOTYPE_LIVE_RUN_SEED, 'delivery-seed-a', 'delivery-seed-b'])(
    'keeps the entire approach free of generated hazards for %s',
    (seed) => {
      const protectedInterval = { start: 1_050, end: 2_650 };
      const context = createTestStreamContext(PROTOTYPE_M6_TRIAL_HAZARD_PATTERN_CATALOG, {
        protectedIntervals: [protectedInterval],
      });
      let stream = createGeneratedHazardStream(seed, context, TEST_RUN_MOTION);
      let sawAfter = false;
      for (let distance = 0; distance <= 3_600; distance += 100) {
        stream = advanceGeneratedHazardStream(
          stream,
          distance,
          context,
          TEST_RUN_MOTION,
          distance === 0 ? 0 : 100 / TEST_RUN_MOTION.baseScrollSpeed,
        );
        expect(
          stream.spawns.some(
            (spawn) =>
              spawn.hitbox.left <= protectedInterval.end &&
              spawn.hitbox.right >= protectedInterval.start,
          ),
        ).toBe(false);
        sawAfter ||= stream.spawns.some((spawn) => spawn.hitbox.left > protectedInterval.end);
      }
      expect(sawAfter).toBe(true);
    },
  );

  it('reserves the pickup and later handoff separately across repeat routes', () => {
    const context = createTestStreamContext(PROTOTYPE_M6_TRIAL_HAZARD_PATTERN_CATALOG, {
      protectedIntervals: FIRST_DELIVERY_PROTECTED_INTERVALS,
    });
    for (const seed of [PROTOTYPE_LIVE_RUN_SEED, 'delivery-seed-a', 'delivery-seed-b']) {
      let stream = createGeneratedHazardStream(seed, context, TEST_RUN_MOTION);
      for (let distance = 0; distance <= 20_200; distance += 100) {
        stream = advanceGeneratedHazardStream(
          stream,
          distance,
          context,
          TEST_RUN_MOTION,
          distance === 0 ? 0 : 100 / TEST_RUN_MOTION.baseScrollSpeed,
        );
        for (const routeIndex of [0, 1]) {
          for (const interval of FIRST_DELIVERY_PROTECTED_INTERVALS) {
            const start = interval.start + routeIndex * interval.repeatDistance;
            const end = interval.end + routeIndex * interval.repeatDistance;
            expect(
              stream.spawns.some(
                (spawn) => spawn.hitbox.left <= end && spawn.hitbox.right >= start,
              ),
            ).toBe(false);
          }
        }
      }
    }
  });
});

const UPWARD_ONLY_PATTERN = createHazardPattern({
  id: 'upward-only',
  runLength: 300,
  profile: TEST_ENCOUNTER_PROFILE,
  entries: [
    {
      id: 'lower-wall',
      type: 'placeholder-barrier',
      hitbox: { left: 100, right: 148, top: 180, bottom: 342 },
    },
  ],
});

describe('generated hazard motion planning', () => {
  const EMPTY_CONTEXT = createTestStreamContext([]);

  it('splits an exact difficulty-speed boundary without consuming generation state', () => {
    const initial = createGeneratedHazardStream('motion-boundary', EMPTY_CONTEXT, TEST_RUN_MOTION);
    const beforeBoundary = advanceGeneratedHazardStream(
      initial,
      2_990,
      EMPTY_CONTEXT,
      TEST_RUN_MOTION,
      2_990 / TEST_RUN_MOTION.baseScrollSpeed,
      false,
    );
    const plan = planGeneratedHazardMotion(beforeBoundary, EMPTY_CONTEXT, TEST_RUN_MOTION, 0.1);

    expect(plan.segments).toHaveLength(2);
    const firstSegment = plan.segments[0];
    const secondSegment = plan.segments[1];
    expect(firstSegment?.startRunDistance).toBeCloseTo(2_990, 12);
    expect(firstSegment?.endRunDistance).toBeCloseTo(3_000, 12);
    expect(firstSegment?.scrollSpeed).toBeCloseTo(350, 12);
    expect(firstSegment?.flightTuning).toEqual(TEST_FLIGHT_TUNING);
    expect(firstSegment?.durationSeconds).toBeCloseTo(10 / 350, 12);
    expect(secondSegment?.startRunDistance).toBeCloseTo(3_000, 12);
    expect(secondSegment?.endRunDistance).toBeCloseTo(3_028, 12);
    expect(secondSegment?.scrollSpeed).toBeCloseTo(392, 12);
    expect(secondSegment?.flightTuning.gravity).toBeCloseTo(1_686.4, 10);
    expect(secondSegment?.flightTuning.thrust).toBeCloseTo(2_740.4, 10);
    expect(secondSegment?.flightTuning.maxFallVelocity).toBeCloseTo(716.8, 10);
    expect(secondSegment?.flightTuning.maxRiseVelocity).toBeCloseTo(563.2, 10);
    expect(plan.stream.runDistance).toBeCloseTo(3_028, 12);
    expect(plan.stream.generationState).toBe(beforeBoundary.generationState);
    expect(plan.stream.scheduledPatternCount).toBe(beforeBoundary.scheduledPatternCount);
  });

  it('keeps zero-delta plans stationary and emits no synthetic Director observations', () => {
    const observeEncounter = vi.fn();
    const context = createTestStreamContext([PROTOTYPE_ZAPPER_PATTERN], {
      observeEncounter,
      policy: createSteadyPolicyConfig('low'),
    });
    const state = createGeneratedHazardStream('motion-observer', context, TEST_RUN_MOTION);
    expect(state.scheduledPatternCount).toBeGreaterThan(0);
    observeEncounter.mockClear();

    const zero = planGeneratedHazardMotion(state, context, TEST_RUN_MOTION, 0);
    expect(zero.segments).toEqual([]);
    expect(zero.stream).toBe(state);

    const planned = planGeneratedHazardMotion(state, context, { baseScrollSpeed: 700 }, 0.05);
    expect(observeEncounter).not.toHaveBeenCalled();
    expect(planned.stream.generationState).toBe(state.generationState);
    expect(planned.stream.scheduledPatternCount).toBe(state.scheduledPatternCount);
    // Planning-only metadata updates must not clone the unchanged authoritative spawn stream.
    expect(planned.stream.spawns).toBe(state.spawns);
    expect(planned.stream.schedulingWindow.scrollSpeed).toBe(state.schedulingWindow.scrollSpeed);
  });
});

describe('generated hazard stream', () => {
  it('pre-fills and advances multiple deterministic patterns from run distance', () => {
    const initial = createGeneratedHazardStream('stream-progress', STEADY_CONTEXT, TEST_RUN_MOTION);
    const advanced = advanceGeneratedHazardStream(initial, 1_000, STEADY_CONTEXT, TEST_RUN_MOTION);

    expect(initial.scheduledPatternCount).toBe(1);
    expect(initial.spawns.length).toBeGreaterThan(1);
    expect(advanced.scheduledPatternCount).toBeGreaterThan(initial.scheduledPatternCount);
    expect(advanced.nextPatternStartDistance).toBeGreaterThan(initial.nextPatternStartDistance);
    expect(advanced.runDistance).toBe(1_000);
  });

  it('reproduces the same logical sequence when restarted from the same seed', () => {
    const first = createGeneratedHazardStream('same-run-seed', STEADY_CONTEXT, TEST_RUN_MOTION);
    const progressed = advanceGeneratedHazardStream(first, 900, STEADY_CONTEXT, TEST_RUN_MOTION);
    const restarted = createGeneratedHazardStream('same-run-seed', STEADY_CONTEXT, TEST_RUN_MOTION);
    const replayedProgress = advanceGeneratedHazardStream(
      restarted,
      900,
      STEADY_CONTEXT,
      TEST_RUN_MOTION,
    );

    expect(restarted).toEqual(first);
    expect(replayedProgress).toEqual(progressed);
  });

  it('checks an encounter against the reaction time of the difficulty', () => {
    const create = (minimumReactionTimeSeconds: number) => {
      const observeEncounter = vi.fn();
      const stream = createGeneratedHazardStream(
        'stream-reachability',
        createTestStreamContext([UPWARD_ONLY_PATTERN], {
          observeEncounter,
          policy: createSteadyPolicyConfig('high', minimumReactionTimeSeconds),
        }),
        TEST_RUN_MOTION,
      );
      expect(stream.schedulingWindow.minimumReactionTimeSeconds).toBe(minimumReactionTimeSeconds);
      return { kinds: observeEncounter.mock.calls.map(([event]) => event.kind), stream };
    };

    const unreachable = create(0.1);
    expect(unreachable.kinds).toEqual(['scheduler-rejected']);
    expect(unreachable.stream.spawns).toEqual([]);

    const reachable = create(2);
    expect(reachable.kinds).toEqual(['accepted']);
    expect(reachable.stream.spawns).not.toHaveLength(0);
  });

  it('admits every encounter out of view and with its reaction time', () => {
    const stream = createGeneratedHazardStream('admission-timing', STEADY_CONTEXT, TEST_RUN_MOTION);
    expect(stream.schedulingWindow).toEqual({
      minimumReactionDistance: 700,
      minimumReactionTimeSeconds: 2,
      scrollSpeed: 350,
    });
    expect(stream.spawns.length).toBeGreaterThan(0);
    expect(stream.spawns.every((spawn) => spawn.approachTiming.meetsMinimumReactionTime)).toBe(
      true,
    );

    const getLead = (baseScrollSpeed: number): number => {
      const [spawn] = createGeneratedHazardStream('admission-timing', STEADY_CONTEXT, {
        baseScrollSpeed,
      }).spawns;
      return (spawn?.patternStartDistance ?? 0) - PROTOTYPE_PLAYER_COLLISION_EXTENTS.right;
    };
    expect(getLead(350)).toBe(PROTOTYPE_MINIMUM_ADMISSION_DISTANCE);
    // Faster runs need more room than the widest screen, so the reaction time decides.
    expect(getLead(600)).toBe(1_200);
  });

  it.each([175, 700])('keeps the applied speed over %i while an encounter is ahead', (speed) => {
    const initial = createGeneratedHazardStream('speed-change', STEADY_CONTEXT, TEST_RUN_MOTION);
    const deferred = advanceGeneratedHazardStream(initial, 0, STEADY_CONTEXT, {
      baseScrollSpeed: speed,
    });

    expect(initial.spawns.length).toBeGreaterThan(0);
    expect(deferred).toBe(initial);
  });

  it('commits newly reachable encounters at the same distance after a planning-only advance', () => {
    const initial = createGeneratedHazardStream('planning-commit', STEADY_CONTEXT, TEST_RUN_MOTION);
    const preview = advanceGeneratedHazardStream(
      initial,
      1_000,
      STEADY_CONTEXT,
      TEST_RUN_MOTION,
      1_000 / TEST_RUN_MOTION.baseScrollSpeed,
      false,
    );
    const committed = advanceGeneratedHazardStream(
      preview,
      preview.runDistance,
      STEADY_CONTEXT,
      TEST_RUN_MOTION,
      0,
      true,
    );

    expect(preview.scheduledPatternCount).toBe(initial.scheduledPatternCount);
    expect(committed.scheduledPatternCount).toBeGreaterThan(preview.scheduledPatternCount);
    expect(committed.runDistance).toBe(preview.runDistance);
  });

  it('reuses the frozen spawn array when a forward commit changes no spawn membership', () => {
    const initial = createGeneratedHazardStream(
      'stable-spawn-array',
      STEADY_CONTEXT,
      TEST_RUN_MOTION,
    );
    const advanced = advanceGeneratedHazardStream(
      initial,
      initial.runDistance + 1,
      STEADY_CONTEXT,
      TEST_RUN_MOTION,
    );

    expect(advanced.runDistance).toBe(initial.runDistance + 1);
    expect(advanced.scheduledPatternCount).toBe(initial.scheduledPatternCount);
    expect(advanced.spawns).toBe(initial.spawns);
    expect(Object.isFrozen(advanced.spawns)).toBe(true);
  });

  it('fills up again behind the place where Director tools have cleared it', () => {
    const context = createTestStreamContext(PROTOTYPE_M6_TRIAL_HAZARD_PATTERN_CATALOG);
    const running = createGeneratedHazardStream('clear', context, TEST_RUN_MOTION);
    const ahead = running.runDistance + 10_000;
    const cleared = clearHazardStream(running, ahead);
    expect(cleared.spawns).toEqual([]);
    let refilled = cleared;
    while (refilled.spawns.length === 0 && refilled.runDistance < ahead + 3_000) {
      refilled = advanceGeneratedHazardStream(
        refilled,
        refilled.runDistance + 10,
        context,
        TEST_RUN_MOTION,
        10 / TEST_RUN_MOTION.baseScrollSpeed,
      );
    }
    expect(refilled.spawns.length).toBeGreaterThan(0);
    const nearest = Math.min(...refilled.spawns.map(({ hitbox }) => hitbox.left));
    expect(nearest - refilled.runDistance).toBeGreaterThanOrEqual(
      refilled.schedulingWindow.minimumReactionDistance,
    );
  });

  it('returns the same state without duplicate spawns at repeated run distance', () => {
    const initial = createGeneratedHazardStream('no-duplicates', STEADY_CONTEXT, TEST_RUN_MOTION);
    const advanced = advanceGeneratedHazardStream(initial, 700, STEADY_CONTEXT, TEST_RUN_MOTION);
    const repeated = advanceGeneratedHazardStream(advanced, 700, STEADY_CONTEXT, TEST_RUN_MOTION);

    expect(repeated).toBe(advanced);
    expect(new Set(repeated.spawns).size).toBe(repeated.spawns.length);
  });

  it('does not consume generation state for zero-delta progress', () => {
    const initial = createGeneratedHazardStream('paused-stream', STEADY_CONTEXT, TEST_RUN_MOTION);
    const paused = advanceGeneratedHazardStream(initial, 0, STEADY_CONTEXT, TEST_RUN_MOTION);

    expect(paused).toBe(initial);
    expect(paused.generationState).toBe(initial.generationState);
  });

  it('removes hazards only after they leave the fixed logical retention window', () => {
    const initial = createGeneratedHazardStream(
      'retention-window',
      STEADY_CONTEXT,
      TEST_RUN_MOTION,
    );
    const firstSpawn = initial.spawns[0];

    expect(firstSpawn).toBeDefined();
    if (!firstSpawn) {
      throw new Error('Expected the initial stream to contain a hazard.');
    }

    const advanced = advanceGeneratedHazardStream(
      initial,
      firstSpawn.hitbox.right + BEHIND_COURIER_DISTANCE + 1,
      STEADY_CONTEXT,
      TEST_RUN_MOTION,
    );

    expect(advanced.spawns).not.toBe(initial.spawns);
    expect(Object.isFrozen(advanced.spawns)).toBe(true);
    expect(advanced.spawns).not.toContain(firstSpawn);
    expect(advanced.spawns.every((spawn) => spawn.runDistance >= firstSpawn.runDistance)).toBe(
      true,
    );
  });

  it('rejects invalid or backward progress', () => {
    const initial = createGeneratedHazardStream(
      'invalid-progress',
      STEADY_CONTEXT,
      TEST_RUN_MOTION,
    );

    expect(() =>
      advanceGeneratedHazardStream(initial, -1, STEADY_CONTEXT, TEST_RUN_MOTION),
    ).toThrow(RangeError);
    expect(() =>
      advanceGeneratedHazardStream(initial, Number.NaN, STEADY_CONTEXT, TEST_RUN_MOTION),
    ).toThrow(RangeError);
    expect(() =>
      advanceGeneratedHazardStream(
        initial,
        initial.runDistance - 1,
        STEADY_CONTEXT,
        TEST_RUN_MOTION,
      ),
    ).toThrow(RangeError);
    for (const elapsedSeconds of [-1, Number.POSITIVE_INFINITY]) {
      expect(() =>
        advanceGeneratedHazardStream(initial, 0, STEADY_CONTEXT, TEST_RUN_MOTION, elapsedSeconds),
      ).toThrow(RangeError);
    }
  });

  it('keeps immutable logical output independent of viewport state', () => {
    const stream = createGeneratedHazardStream('logical-stream', STEADY_CONTEXT, TEST_RUN_MOTION);

    expect(Object.isFrozen(stream)).toBe(true);
    expect(Object.isFrozen(stream.spawns)).toBe(true);
    expect(JSON.stringify(stream)).not.toMatch(/viewport|screen|phaser/i);
  });
});
