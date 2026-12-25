import { describe, expect, it } from 'vitest';
import {
  getEncounterStretch,
  stretchEncounterCatalog,
} from '../../src/generation/EncounterVariants';
import {
  advanceGeneratedHazardStream,
  createGeneratedHazardStream,
  type GeneratedHazardStreamContext,
  planGeneratedHazardMotion,
} from '../../src/generation/GeneratedHazardStream';

import {
  type LogicalHazardSpawnInstance,
  scheduleNextPattern,
} from '../../src/generation/PatternSpawnScheduler';
import { PROTOTYPE_MISSILE_PATTERN } from '../../src/generation/PrototypeHazardPatternFixtures';
import { createRunGenerationState } from '../../src/generation/RunGenerationState';
import {
  createTelegraphedHazardSimulationState,
  getCollisionHazardsForTelegraphedSimulation,
  getTelegraphedHazardLifecycle,
  stepTelegraphedHazardSimulation,
  type TelegraphedHazardSimulationState,
} from '../../src/hazards/TelegraphedHazardSimulation';
import { createPrototypeRunState } from '../../src/systems/PrototypeRunSimulation';
import { stepRunMotion } from '../../src/systems/RunMotionSimulation';
import {
  stepVerticalFlight,
  type VerticalFlightBounds,
} from '../../src/systems/VerticalFlightSimulation';
import {
  type FrameSchedule,
  runPartitionedSimulation,
  type ScriptedInputTransition,
  STANDARD_FRAME_SCHEDULES,
} from '../support/FramePartitionHarness';
import { getLethalHazardsForTelegraphedSimulation } from '../support/HazardContacts';
import {
  PROTOTYPE_HAZARD_PATTERN_FIXTURES,
  PROTOTYPE_LASER_PATTERN,
  PROTOTYPE_M4_HAZARD_PATTERN_FIXTURES,
  PROTOTYPE_ZAPPER_PATTERN,
} from '../support/HazardPatternSamples';
import { TEST_FLIGHT_TUNING, TEST_RUN_MOTION } from '../support/SimulationTuning';
import { createSteadyPolicyConfig, createTestStreamContext } from '../support/TestStreamContext';

const SCHEDULE_ENTRIES = Object.entries(STANDARD_FRAME_SCHEDULES);
const FLOATING_POINT_TOLERANCE = 1e-9;
const EPSILON = 1e-12;

/** Drives the stream frame by frame in the order of the Foundation scene. */
const runGeneratedStream = (
  seed: string,
  context: Readonly<GeneratedHazardStreamContext>,
  schedule: FrameSchedule,
  totalDuration: number,
) => {
  let stream = createGeneratedHazardStream(seed, context, TEST_RUN_MOTION);
  let elapsed = 0;
  for (let stepIndex = 0; elapsed < totalDuration - EPSILON; stepIndex += 1) {
    const delta = Math.min(schedule.getNextDelta(elapsed, stepIndex), totalDuration - elapsed);
    stream = advanceGeneratedHazardStream(
      stream,
      stream.runDistance,
      context,
      TEST_RUN_MOTION,
      0,
      false,
    );
    const plan = planGeneratedHazardMotion(stream, context, TEST_RUN_MOTION, delta);
    stream = advanceGeneratedHazardStream(
      plan.stream,
      plan.stream.runDistance,
      context,
      TEST_RUN_MOTION,
    );
    elapsed += delta;
  }
  return { distance: stream.runDistance, elapsed, stream };
};

const FLIGHT_BOUNDS: Readonly<VerticalFlightBounds> = Object.freeze({
  ceilingY: 28,
  floorY: 362,
});

/** The courier at distance 0; a missile starts 348 ahead of her and flies 700 per second. */
const LAYOUT = Object.freeze({ playerRunDistance: 0, playerScreenX: 100, viewportRight: 400 });

/**
 * Advances telegraphed simulation to an exact target time across any frame schedule.
 * Matches live Foundation ordering: target observation is sampled pre-step before
 * simulationDeltaSeconds is stepped.
 */
const runTelegraphedPartitionToTime = (
  schedule: FrameSchedule,
  totalDuration: number,
  spawns: ReadonlyArray<Readonly<LogicalHazardSpawnInstance>>,
  getTarget: (time: number) => { positionY: number; runDistance: number },
): TelegraphedHazardSimulationState => {
  let simState = createTelegraphedHazardSimulationState();
  let elapsed = 0;
  let stepIndex = 0;

  while (elapsed < totalDuration - EPSILON) {
    const nominalDelta = schedule.getNextDelta(elapsed, stepIndex);
    stepIndex += 1;
    const stepDelta = Math.min(nominalDelta, totalDuration - elapsed);

    // Pre-step target observation matching live Foundation ordering
    const preStepTarget = getTarget(elapsed);

    simState = stepTelegraphedHazardSimulation(
      simState,
      spawns,
      stepDelta,
      preStepTarget,
      (delta) => getTarget(elapsed + delta),
    );
    elapsed += stepDelta;
  }

  return simState;
};

/** Flies a scripted course past telegraphed hazards, which observe the courier like in the scene. */
const flyPastTelegraphs = (
  schedule: FrameSchedule,
  totalDuration: number,
  spawns: ReadonlyArray<Readonly<LogicalHazardSpawnInstance>>,
  inputScript: ReadonlyArray<ScriptedInputTransition>,
) => {
  let telegraphed = createTelegraphedHazardSimulationState();
  return runPartitionedSimulation({
    flightBounds: FLIGHT_BOUNDS,
    hazards: ({ flight, motion }, stepDelta, thrustHeld) => {
      telegraphed = stepTelegraphedHazardSimulation(
        telegraphed,
        spawns,
        stepDelta,
        { positionY: flight.positionY, runDistance: motion.distance },
        (delta) => ({
          positionY: stepVerticalFlight(
            flight,
            delta,
            thrustHeld,
            TEST_FLIGHT_TUNING,
            FLIGHT_BOUNDS,
          ).positionY,
          runDistance: stepRunMotion(motion, delta, TEST_RUN_MOTION).distance,
        }),
      );
      return getCollisionHazardsForTelegraphedSimulation(telegraphed, spawns, {
        ...LAYOUT,
        playerRunDistance: motion.distance,
        scrollSpeed: TEST_RUN_MOTION.baseScrollSpeed,
      });
    },
    initialState: createPrototypeRunState(FLIGHT_BOUNDS),
    inputScript,
    schedule,
    totalDuration,
  });
};

describe('system frame partition evidence', () => {
  describe('authority 1: timed/telegraphed hazard lifecycle progression', () => {
    // Authored PROTOTYPE_MISSILE_PATTERN lifecycle durations:
    // warning: 2.20s, lock: 0.80s, active: 3.20s.
    // Cumulative phase boundaries:
    // - warning: [0.00s, 2.20s)
    // - lock:    [2.20s, 3.00s)
    // - active:  [3.00s, 6.20s)
    // - expired: [6.20s, +inf)
    const scheduleResult = scheduleNextPattern({
      catalog: [PROTOTYPE_MISSILE_PATTERN],
      patternStartDistance: 0,
      state: createRunGenerationState('telegraphed-missile-evidence-seed'),
    });

    if (scheduleResult.status !== 'accepted') {
      throw new Error('Expected PROTOTYPE_MISSILE_PATTERN to be accepted.');
    }

    const missileSpawn = scheduleResult.spawns[0];
    const fixedTarget = { positionY: 195, runDistance: 0 };

    it('evaluates warning phase with identical elapsed time and non-lethal state at t=0.80s', () => {
      const targetTime = 0.8;
      const results = SCHEDULE_ENTRIES.map(([name, schedule]) => ({
        name,
        state: runTelegraphedPartitionToTime(
          schedule,
          targetTime,
          [missileSpawn],
          () => fixedTarget,
        ),
      }));

      for (const { state } of results) {
        const lifecycle = getTelegraphedHazardLifecycle(state, missileSpawn);
        expect(lifecycle).not.toBeNull();
        expect(lifecycle?.phase).toBe('warning');
        expect(lifecycle?.elapsedPhaseSeconds).toBeCloseTo(0.8, 9);
        const lethals = getLethalHazardsForTelegraphedSimulation(state, [missileSpawn], LAYOUT);
        expect(lethals).toHaveLength(0);
      }
    });

    it('evaluates lock phase with identical elapsed phase time and non-lethal state at t=2.30s', () => {
      const targetTime = 2.3; // 2.20s + 0.10s into lock
      const results = SCHEDULE_ENTRIES.map(([name, schedule]) => ({
        name,
        state: runTelegraphedPartitionToTime(
          schedule,
          targetTime,
          [missileSpawn],
          () => fixedTarget,
        ),
      }));

      for (const { state } of results) {
        const lifecycle = getTelegraphedHazardLifecycle(state, missileSpawn);
        expect(lifecycle).not.toBeNull();
        expect(lifecycle?.phase).toBe('lock');
        expect(lifecycle?.elapsedPhaseSeconds).toBeCloseTo(0.1, 9);
        const lethals = getLethalHazardsForTelegraphedSimulation(state, [missileSpawn], LAYOUT);
        expect(lethals).toHaveLength(0);
      }
    });

    it('evaluates active phase with identical elapsed phase time and lethal membership at t=3.35s', () => {
      const targetTime = 3.35; // 3.00s + 0.35s into active
      const results = SCHEDULE_ENTRIES.map(([name, schedule]) => ({
        name,
        state: runTelegraphedPartitionToTime(
          schedule,
          targetTime,
          [missileSpawn],
          () => fixedTarget,
        ),
      }));

      for (const { state } of results) {
        const lifecycle = getTelegraphedHazardLifecycle(state, missileSpawn);
        expect(lifecycle).not.toBeNull();
        expect(lifecycle?.phase).toBe('active');
        expect(lifecycle?.elapsedPhaseSeconds).toBeCloseTo(0.35, 9);
        const lethals = getLethalHazardsForTelegraphedSimulation(state, [missileSpawn], LAYOUT);
        expect(lethals).toHaveLength(1);
        // 0.35 seconds after the launch it has come 245 closer.
        expect(lethals[0].hitbox.left).toBeCloseTo(103, 6);
        expect(lethals[0].hitbox.right).toBeCloseTo(167, 6);
        expect(lethals[0].hitbox).toMatchObject({ top: 171, bottom: 219 });
      }
    });

    it('evaluates expired phase with zero elapsed time and non-lethal state at t=6.50s', () => {
      const targetTime = 6.5; // expired after 6.20s
      const results = SCHEDULE_ENTRIES.map(([name, schedule]) => ({
        name,
        state: runTelegraphedPartitionToTime(
          schedule,
          targetTime,
          [missileSpawn],
          () => fixedTarget,
        ),
      }));

      for (const { state } of results) {
        const lifecycle = getTelegraphedHazardLifecycle(state, missileSpawn);
        expect(lifecycle).not.toBeNull();
        expect(lifecycle?.phase).toBe('expired');
        expect(lifecycle?.elapsedPhaseSeconds).toBe(0);
        const lethals = getLethalHazardsForTelegraphedSimulation(state, [missileSpawn], LAYOUT);
        expect(lethals).toHaveLength(0);
      }
    });

    it('produces identical locked target and lethal strike hitbox across all 6 schedules with boundary-sampled target lock', () => {
      // Authored PROTOTYPE_MISSILE_PATTERN has warning duration = 2.20s.
      // Under boundary sampling, the warning -> lock transition samples the player target at the
      // exact boundary time t = 2.20s instead of freezing the pre-step observation.
      // With player moving at vy = 50 px/s (y(t) = 100 + 50 * t) and vx = 350 px/s (x(t) = 350 * t),
      // the frozen target at t = 2.20s is exactly y = 210.000 px, distance = 770.000 across all schedules.
      const strikeSchedule = scheduleNextPattern({
        catalog: [PROTOTYPE_MISSILE_PATTERN],
        patternStartDistance: 0,
        state: createRunGenerationState('target-lock-strike-seed'),
      });

      if (strikeSchedule.status !== 'accepted') {
        throw new Error('Expected PROTOTYPE_MISSILE_PATTERN to be accepted.');
      }

      const strikeSpawn = strikeSchedule.spawns[0];
      const targetTime = 3.2; // warning (2.2s) + lock (0.8s) + active (0.2s)

      const results = Object.fromEntries(
        SCHEDULE_ENTRIES.map(([name, schedule]) => {
          const state = runTelegraphedPartitionToTime(schedule, targetTime, [strikeSpawn], (t) => ({
            positionY: 100 + 50 * t,
            runDistance: 350 * t,
          }));
          const lifecycle = getTelegraphedHazardLifecycle(state, strikeSpawn);
          const [lethal] = getCollisionHazardsForTelegraphedSimulation(state, [strikeSpawn], {
            ...LAYOUT,
            scrollSpeed: 0,
          });
          // The collision sweeps the hitbox through the last frame, however long that is.
          const sweep =
            (lethal?.horizontalVelocity ?? 0) * (lethal?.collisionInterval?.endSeconds ?? 0);
          return [name, { lethalHitbox: lethal?.hitbox, lifecycle, sweep }];
        }),
      );

      // All schedules reach active phase with identical locked targets and hitboxes:
      for (const [_name, result] of Object.entries(results)) {
        expect(result.lifecycle?.phase).toBe('active');
        expect(result.lethalHitbox).toBeDefined();

        expect(
          Math.abs((result.lifecycle?.lockedTarget?.positionY ?? 0) - 210.0),
        ).toBeLessThanOrEqual(FLOATING_POINT_TOLERANCE);
        expect(
          Math.abs((result.lifecycle?.lockedTarget?.runDistance ?? 0) - 770.0),
        ).toBeLessThanOrEqual(FLOATING_POINT_TOLERANCE);
        expect(Math.abs((result.lethalHitbox?.top ?? 0) - 186.0)).toBeLessThanOrEqual(
          FLOATING_POINT_TOLERANCE,
        );
        expect(Math.abs((result.lethalHitbox?.bottom ?? 0) - 234.0)).toBeLessThanOrEqual(
          FLOATING_POINT_TOLERANCE,
        );
        // 0.2 seconds after the launch it has come 140 closer.
        expect(result.sweep).toBeLessThan(0);
        expect((result.lethalHitbox?.left ?? 0) + result.sweep).toBeCloseTo(208, 9);
        expect((result.lethalHitbox?.right ?? 0) + result.sweep).toBeCloseTo(272, 9);
      }

      // Concrete assertions across individual schedules confirm exact values:
      expect(results['30hz'].lifecycle?.lockedTarget?.positionY).toBeCloseTo(210.0, 9);
      expect(results['60hz'].lifecycle?.lockedTarget?.positionY).toBeCloseTo(210.0, 9);
      expect(results['90hz'].lifecycle?.lockedTarget?.positionY).toBeCloseTo(210.0, 9);
      expect(results['120hz'].lifecycle?.lockedTarget?.positionY).toBeCloseTo(210.0, 9);
      expect(results['144hz'].lifecycle?.lockedTarget?.positionY).toBeCloseTo(210.0, 9);
      expect(results.jittered.lifecycle?.lockedTarget?.positionY).toBeCloseTo(210.0, 9);

      expect(results['30hz'].lethalHitbox?.top).toBeCloseTo(186.0, 9);
      expect(results['120hz'].lethalHitbox?.top).toBeCloseTo(186.0, 9);
    });

    it('falls back to pre-step observation when no target resolver is provided', () => {
      const strikeSchedule = scheduleNextPattern({
        catalog: [PROTOTYPE_MISSILE_PATTERN],
        patternStartDistance: 0,
        state: createRunGenerationState('target-lock-strike-seed-fallback'),
      });

      if (strikeSchedule.status !== 'accepted') {
        throw new Error('Expected PROTOTYPE_MISSILE_PATTERN to be accepted.');
      }

      const strikeSpawn = strikeSchedule.spawns[0];
      const targetTime = 3.2;

      const runWithoutResolver = (schedule: FrameSchedule) => {
        let simState = createTelegraphedHazardSimulationState();
        let elapsed = 0;
        let stepIndex = 0;
        while (elapsed < targetTime - EPSILON) {
          const nominalDelta = schedule.getNextDelta(elapsed, stepIndex);
          stepIndex += 1;
          const stepDelta = Math.min(nominalDelta, targetTime - elapsed);
          const preStepTarget = {
            positionY: 100 + 50 * elapsed,
            runDistance: 350 * elapsed,
          };
          simState = stepTelegraphedHazardSimulation(
            simState,
            [strikeSpawn],
            stepDelta,
            preStepTarget,
          );
          elapsed += stepDelta;
        }
        return simState;
      };

      const state30 = runWithoutResolver(STANDARD_FRAME_SCHEDULES['30hz']);
      const state120 = runWithoutResolver(STANDARD_FRAME_SCHEDULES['120hz']);
      const lifecycle30 = getTelegraphedHazardLifecycle(state30, strikeSpawn);
      const lifecycle120 = getTelegraphedHazardLifecycle(state120, strikeSpawn);

      // Unadjusted discrete pre-step sampling exhibits frame-rate lag:
      expect(lifecycle30?.lockedTarget?.positionY).toBeCloseTo(208.333, 3);
      expect(lifecycle120?.lockedTarget?.positionY).toBeCloseTo(210.0, 3);
    });
  });

  describe('authority 2: generated hazard stream & PRNG state across schedules', () => {
    it('produces identical PRNG state, pattern sequence, and spawn geometry in contiguous stream across all 6 schedules in sampled scenario', () => {
      const context = createTestStreamContext(PROTOTYPE_HAZARD_PATTERN_FIXTURES, {
        policy: createSteadyPolicyConfig('high'),
      });

      const seed = 'm3-contiguous-stream-seed';
      const totalDuration = 13.5; // reaches distance 4725 logical distance units at 350 px/s

      const results = Object.fromEntries(
        SCHEDULE_ENTRIES.map(([name, schedule]) => [
          name,
          runGeneratedStream(seed, context, schedule, totalDuration),
        ]),
      );

      const baseline = results['60hz'];
      expect(baseline.stream.scheduledPatternCount).toBe(7);

      for (const [_name, result] of Object.entries(results)) {
        // Distance and simulated time match within floating-point epsilon
        expect(Math.abs(result.distance - baseline.distance)).toBeLessThanOrEqual(
          FLOATING_POINT_TOLERANCE,
        );
        expect(Math.abs(result.elapsed - baseline.elapsed)).toBeLessThanOrEqual(
          FLOATING_POINT_TOLERANCE,
        );

        // PRNG internal state matches identically:
        expect(result.stream.generationState.prngState).toBe(
          baseline.stream.generationState.prngState,
        );

        // Pattern scheduling count and next cursor match within tolerance:
        expect(result.stream.scheduledPatternCount).toBe(baseline.stream.scheduledPatternCount);
        expect(
          Math.abs(
            result.stream.nextPatternStartDistance - baseline.stream.nextPatternStartDistance,
          ),
        ).toBeLessThanOrEqual(FLOATING_POINT_TOLERANCE);

        // Spawns count and individual hazard geometry match:
        expect(result.stream.spawns.length).toBe(baseline.stream.spawns.length);
        for (let i = 0; i < baseline.stream.spawns.length; i++) {
          const expectedSpawn = baseline.stream.spawns[i];
          const actualSpawn = result.stream.spawns[i];
          expect(actualSpawn.patternId).toBe(expectedSpawn.patternId);
          expect(Math.abs(actualSpawn.runDistance - expectedSpawn.runDistance)).toBeLessThanOrEqual(
            FLOATING_POINT_TOLERANCE,
          );
          expect(Math.abs(actualSpawn.hitbox.left - expectedSpawn.hitbox.left)).toBeLessThanOrEqual(
            FLOATING_POINT_TOLERANCE,
          );
          expect(
            Math.abs(actualSpawn.hitbox.right - expectedSpawn.hitbox.right),
          ).toBeLessThanOrEqual(FLOATING_POINT_TOLERANCE);
          expect(actualSpawn.hitbox.top).toBe(expectedSpawn.hitbox.top);
          expect(actualSpawn.hitbox.bottom).toBe(expectedSpawn.hitbox.bottom);
        }
      }
    });

    it('produces identical PRNG state, pattern sequence, and exact spawn/cursor placement across all 6 schedules from the first boundary on', () => {
      // The opening breather must advance the cursor to the exact LOW boundary at 1600 without
      // consuming RNG. The current tier-0 Zapper is intentionally the single simple live hazard
      // eligible there, so this isolates policy-boundary recovery and seeded scheduling from the
      // broader catalog's challenge gating.
      const context = createTestStreamContext([PROTOTYPE_ZAPPER_PATTERN]);

      const seed = 'm4-cross-partition-generation-seed';
      const totalDuration = 4.4; // the look-ahead still ends inside the first LOW beat

      const results = Object.fromEntries(
        SCHEDULE_ENTRIES.map(([name, schedule]) => [
          name,
          runGeneratedStream(seed, context, schedule, totalDuration),
        ]),
      );

      const baseline = results['60hz'];
      expect(baseline.stream.scheduledPatternCount).toBe(1);
      expect(baseline.stream.spawns.length).toBe(1);

      for (const [_name, result] of Object.entries(results)) {
        // Scheduled pattern count is identical in this scenario:
        expect(result.stream.scheduledPatternCount).toBe(baseline.stream.scheduledPatternCount);

        // PRNG internal state matches identically across all schedules:
        expect(result.stream.generationState.prngState).toBe(
          baseline.stream.generationState.prngState,
        );

        // Scheduled pattern types and exact spawn geometry match across all schedules:
        expect(result.stream.spawns.length).toBe(baseline.stream.spawns.length);
        for (let i = 0; i < baseline.stream.spawns.length; i++) {
          const actualSpawn = result.stream.spawns[i];
          const expectedSpawn = baseline.stream.spawns[i];
          expect(actualSpawn.patternId).toBe(expectedSpawn.patternId);
          expect(Math.abs(actualSpawn.runDistance - expectedSpawn.runDistance)).toBeLessThanOrEqual(
            FLOATING_POINT_TOLERANCE,
          );
          expect(Math.abs(actualSpawn.hitbox.left - expectedSpawn.hitbox.left)).toBeLessThanOrEqual(
            FLOATING_POINT_TOLERANCE,
          );
          expect(
            Math.abs(actualSpawn.hitbox.right - expectedSpawn.hitbox.right),
          ).toBeLessThanOrEqual(FLOATING_POINT_TOLERANCE);
          expect(actualSpawn.hitbox.top).toBe(expectedSpawn.hitbox.top);
          expect(actualSpawn.hitbox.bottom).toBe(expectedSpawn.hitbox.bottom);
        }

        // nextPatternStartDistance matches identically within floating-point tolerance:
        expect(
          Math.abs(
            result.stream.nextPatternStartDistance - baseline.stream.nextPatternStartDistance,
          ),
        ).toBeLessThanOrEqual(FLOATING_POINT_TOLERANCE);
      }

      // Concrete placement proves the no-content breather handed off at exactly 1600.
      const authoredEntry = stretchEncounterCatalog(
        [PROTOTYPE_ZAPPER_PATTERN],
        getEncounterStretch(TEST_RUN_MOTION.baseScrollSpeed),
      )[0]?.entries[0];
      if (!authoredEntry) {
        throw new Error('Expected the tier-0 Zapper fixture to contain one entry.');
      }
      for (const result of Object.values(results)) {
        expect(result.stream.spawns[0]?.patternId).toBe(PROTOTYPE_ZAPPER_PATTERN.id);
        expect(result.stream.spawns[0]?.runDistance).toBeCloseTo(
          1_600 + authoredEntry.hitbox.left,
          9,
        );
        // A second full 640-distance pattern cannot fit in the remaining LOW beat, so the cursor
        // deterministically advances to the following breather boundary.
        expect(result.stream.nextPatternStartDistance).toBeCloseTo(2_500, 9);
      }
    });
  });

  describe('authority 3: integrated difficulty and pacing snapshots across schedules', () => {
    it('maintains identical difficulty tier and pacing phase snapshots in the live stream across all 6 schedules', () => {
      const context = createTestStreamContext(PROTOTYPE_M4_HAZARD_PATTERN_FIXTURES);
      const totalDuration = 9; // crosses the new tier-1 boundary at 3000 logical distance units

      const results = Object.fromEntries(
        SCHEDULE_ENTRIES.map(([name, schedule]) => [
          name,
          runGeneratedStream('policy-snapshot-seed', context, schedule, totalDuration).stream,
        ]),
      );

      const baseline = results['60hz'];
      expect(baseline.policy.difficulty.tierIndex).toBe(1); // successfully crossed into tier 1

      for (const { policy, runDistance } of Object.values(results)) {
        expect(runDistance).toBeCloseTo(baseline.runDistance, 9);
        expect(policy.difficulty.tierIndex).toBe(baseline.policy.difficulty.tierIndex);
        expect(policy.pacing.intensity).toBe(baseline.policy.pacing.intensity);
        expect(policy.pacing.phaseEndDistance).toBe(baseline.policy.pacing.phaseEndDistance);
      }
    });
  });

  describe('authority 4: scripted flight around a timed hazard encounter', () => {
    it('safely passes through a timed hazard spatial volume during warning phase with exact input splitting across all schedules', () => {
      // The beam of PROTOTYPE_LASER_PATTERN crosses the whole screen from y = 183 to 207.
      // Off and warning: 1.70s. Lethal window: [2.50s, 3.20s].
      // Player starts at y = 195, inside the beam, speed = 350 px/s.
      // Player scripts thrust from t = 0.10s to 0.35s, with frames split at exact transition times.
      // Because the hazard is in WARNING phase, no collision occurs across any schedule.
      const scheduleResult = scheduleNextPattern({
        catalog: [PROTOTYPE_LASER_PATTERN],
        patternStartDistance: 0,
        state: createRunGenerationState('timed-encounter-input-seed'),
      });

      if (scheduleResult.status !== 'accepted') {
        throw new Error('Expected PROTOTYPE_LASER_PATTERN to be accepted.');
      }

      const totalDuration = 0.8;
      const inputScript: ReadonlyArray<ScriptedInputTransition> = [
        { thrustHeld: true, time: 0.1 },
        { thrustHeld: false, time: 0.35 },
      ];

      const results = Object.fromEntries(
        SCHEDULE_ENTRIES.map(([name, schedule]) => [
          name,
          flyPastTelegraphs(schedule, totalDuration, scheduleResult.spawns, inputScript),
        ]),
      );

      const baseline = results['60hz'];
      expect(baseline.finalState.phase).toBe('running');
      expect(baseline.deathRecordedAtTime).toBeNull();

      for (const [_name, result] of Object.entries(results)) {
        expect(result.finalState.phase).toBe('running');
        expect(result.deathRecordedAtTime).toBeNull();
        expect(result.deathRecordedAtDistance).toBeNull();

        // Exact trajectory assertions (distance, positionY, velocityY):
        expect(
          Math.abs(result.finalState.motion.distance - baseline.finalState.motion.distance),
        ).toBeLessThanOrEqual(FLOATING_POINT_TOLERANCE);
        expect(
          Math.abs(result.finalState.flight.positionY - baseline.finalState.flight.positionY),
        ).toBeLessThanOrEqual(FLOATING_POINT_TOLERANCE);
        expect(
          Math.abs(result.finalState.flight.velocityY - baseline.finalState.flight.velocityY),
        ).toBeLessThanOrEqual(FLOATING_POINT_TOLERANCE);
      }
    });

    it('detects collision consistently across all schedules when player climbs into a burning laser with exact input splitting', () => {
      // The lethal window is [2.50s, 3.20s], and the beam ends at y = 207.
      // Player rests on the floor and scripts thrust from 2.15s to 2.70s, so she reaches the beam
      // from below at about 2.66s, while it is lethal.
      const scheduleResult = scheduleNextPattern({
        catalog: [PROTOTYPE_LASER_PATTERN],
        patternStartDistance: 0,
        state: createRunGenerationState('active-laser-collision-seed'),
      });

      if (scheduleResult.status !== 'accepted') {
        throw new Error('Expected PROTOTYPE_LASER_PATTERN to be accepted.');
      }

      const totalDuration = 2.95;
      const inputScript: ReadonlyArray<ScriptedInputTransition> = [
        { thrustHeld: true, time: 2.15 },
        { thrustHeld: false, time: 2.7 },
      ];

      const results = Object.fromEntries(
        SCHEDULE_ENTRIES.map(([name, schedule]) => [
          name,
          flyPastTelegraphs(schedule, totalDuration, scheduleResult.spawns, inputScript),
        ]),
      );

      // All schedules detect collision during the active window:
      for (const [_name, result] of Object.entries(results)) {
        expect(result.finalState.phase).toBe('dead');
        expect(result.deathRecordedAtTime).not.toBeNull();
        if (result.deathRecordedAtTime !== null) {
          expect(result.deathRecordedAtTime).toBeGreaterThanOrEqual(2.5);
          expect(result.deathRecordedAtTime).toBeLessThanOrEqual(2.8);
        }
      }

      // Collision timing may land on different frame boundaries, but all schedules
      // must resolve the same lethal encounter within at most one 30 Hz frame.
      const deathTimes = Object.values(results).flatMap((result) =>
        result.deathRecordedAtTime === null ? [] : [result.deathRecordedAtTime],
      );

      expect(deathTimes).toHaveLength(SCHEDULE_ENTRIES.length);
      expect(Math.max(...deathTimes) - Math.min(...deathTimes)).toBeLessThanOrEqual(1 / 30);
    });
  });
});
