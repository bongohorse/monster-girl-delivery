import { describe, expect, it } from 'vitest';
import { PROTOTYPE_FLIGHT_TUNING_DEFAULTS } from '../../src/config/FlightTuningConfig';
import type { HazardPattern } from '../../src/generation/HazardPattern';
import { scheduleNextPattern } from '../../src/generation/PatternSpawnScheduler';
import { PROTOTYPE_MISSILE_PATTERN } from '../../src/generation/PrototypeHazardPatternFixtures';
import { createRunGenerationState } from '../../src/generation/RunGenerationState';
import {
  createTelegraphedHazardSimulationState,
  getCollisionHazardsForTelegraphedSimulation,
  getTelegraphedHazardLifecycle,
  getTimedLaserLifecycle,
  stepTelegraphedHazardSimulation,
} from '../../src/hazards/TelegraphedHazardSimulation';
import { type PrototypeRunState, stepPrototypeRun } from '../../src/systems/PrototypeRunSimulation';
import { PROTOTYPE_LASER_PATTERN } from '../support/HazardPatternSamples';

const createSpawn = (pattern: Readonly<HazardPattern>) => {
  const schedule = scheduleNextPattern({
    catalog: [pattern],
    patternStartDistance: 1_000,
    state: createRunGenerationState('timed-graze-expiry'),
  });

  if (schedule.status !== 'accepted' || !schedule.spawns[0]) {
    throw new Error('Expected the fixture to produce one accepted spawn.');
  }

  return schedule.spawns[0];
};

const contextAt = (playerRunDistance: number, scrollSpeed: number) => ({
  playerRunDistance,
  playerScreenX: 100,
  scrollSpeed,
  viewportRight: 400,
});

const evaluateExpiryStep = (elapsedSeconds: number) => {
  const spawn = createSpawn(PROTOTYPE_LASER_PATTERN);
  const playerTarget = Object.freeze({ positionY: 195, runDistance: 0 });
  let lifecycle = createTelegraphedHazardSimulationState();

  lifecycle = stepTelegraphedHazardSimulation(lifecycle, [spawn], 0, playerTarget);
  lifecycle = stepTelegraphedHazardSimulation(lifecycle, [spawn], 2.5, playerTarget);
  lifecycle = stepTelegraphedHazardSimulation(lifecycle, [spawn], elapsedSeconds, playerTarget);

  expect(getTimedLaserLifecycle(lifecycle, spawn)?.phase).toBe('recovery');

  const distance = 1_000;
  const collisionHazards = getCollisionHazardsForTelegraphedSimulation(
    lifecycle,
    [spawn],
    contextAt(distance, 0),
  );
  expect(collisionHazards).toHaveLength(1);
  expect(collisionHazards[0]?.collisionInterval?.startSeconds).toBe(0);
  expect(collisionHazards[0]?.collisionInterval?.endSeconds).toBeCloseTo(0.7, 12);

  const positionY = spawn.hitbox.bottom + 28;
  const result = stepPrototypeRun(
    {
      phase: 'running',
      motion: { distance },
      flight: { positionY, velocityY: 0 },
    },
    elapsedSeconds,
    {
      flightBounds: { ceilingY: -10_000, floorY: 10_000 },
      flightTuning: {
        gravity: 0,
        thrust: 0,
        maxFallVelocity: 1_000,
        maxRiseVelocity: 1_000,
      },
      hazards: collisionHazards,
      runMotionTuning: { baseScrollSpeed: 0 },
      thrustHeld: false,
    },
  );

  expect(result.enteredDead).toBe(false);
  return result.state.graze?.count ?? 0;
};

describe('timed hazard Graze lifecycle boundary', () => {
  // A missile lies alongside her after 0.5 seconds in the air and is gone after 0.7.
  it.each([
    { label: 'pending', flightSeconds: 0.5, countBeforeExpiry: 0 },
    { label: 'consumed', flightSeconds: 0.7, countBeforeExpiry: 1 },
  ])(
    'preserves $label Graze across a zero-delta lifecycle update',
    ({ flightSeconds, countBeforeExpiry }) => {
      const spawn = createSpawn(PROTOTYPE_MISSILE_PATTERN);
      const distance = 1_000;
      const target = { positionY: 195, runDistance: distance };
      let lifecycle = createTelegraphedHazardSimulationState();
      lifecycle = stepTelegraphedHazardSimulation(lifecycle, [spawn], 2.2, target);
      lifecycle = stepTelegraphedHazardSimulation(lifecycle, [spawn], 0.8, target);
      const getHazards = () =>
        getCollisionHazardsForTelegraphedSimulation(lifecycle, [spawn], contextAt(distance, 0));
      let state: PrototypeRunState = {
        phase: 'running',
        motion: { distance },
        flight: { positionY: spawn.hitbox.top - 29, velocityY: 0 },
      };
      const advance = (elapsedSeconds: number) => {
        lifecycle = stepTelegraphedHazardSimulation(lifecycle, [spawn], elapsedSeconds, target);
        state = stepPrototypeRun(state, elapsedSeconds, {
          flightBounds: { ceilingY: 28, floorY: 362 },
          flightTuning: { gravity: 0, thrust: 0, maxFallVelocity: 700, maxRiseVelocity: 550 },
          hazards: getHazards(),
          runMotionTuning: { baseScrollSpeed: 0 },
          thrustHeld: false,
        }).state;
      };

      advance(flightSeconds);
      expect(state.graze?.count).toBe(countBeforeExpiry);
      expect(state.graze?.pendingOccurrenceIds).toHaveLength(1 - countBeforeExpiry);
      const beforePause = state.graze;
      advance(0);
      expect(getHazards()).toHaveLength(0);
      expect(state.graze).toBe(beforePause);
      advance(0.02);
      expect(state.graze?.count).toBe(countBeforeExpiry);
      advance(3.2 - flightSeconds);
      expect(getTelegraphedHazardLifecycle(lifecycle, spawn)?.phase).toBe('expired');
      expect(state.phase).toBe('running');
      expect(state.graze?.count).toBe(1);
      advance(0.01);
      expect(state.graze?.consumedOccurrenceIds).toHaveLength(0);
      expect(state.graze?.pendingOccurrenceIds).toHaveLength(0);
      expect(state.graze?.count).toBe(1);
    },
  );

  it.each([
    ...[30, 60, 90, 120, 144].map((hz) => ({ label: `${hz} Hz`, steps: [1 / hz] })),
    { label: 'jitter', steps: [0.007, 0.011, 0.005, 0.023] },
  ])('never rewards a beam that subsequently kills the player at $label', ({ steps }) => {
    const spawn = createSpawn(PROTOTYPE_LASER_PATTERN);
    const distance = 1_000;
    const target = { positionY: 195, runDistance: distance };
    let lifecycle = createTelegraphedHazardSimulationState();
    lifecycle = stepTelegraphedHazardSimulation(lifecycle, [spawn], 2.5, target);
    let state: PrototypeRunState = {
      phase: 'running',
      motion: { distance },
      flight: { positionY: spawn.hitbox.top - 29, velocityY: 300 },
    };

    for (let index = 0; index < 10 && state.phase === 'running'; index += 1) {
      const elapsedSeconds = steps[index % steps.length];
      lifecycle = stepTelegraphedHazardSimulation(lifecycle, [spawn], elapsedSeconds, target);
      state = stepPrototypeRun(state, elapsedSeconds, {
        flightBounds: { ceilingY: 28, floorY: 362 },
        flightTuning: PROTOTYPE_FLIGHT_TUNING_DEFAULTS,
        hazards: getCollisionHazardsForTelegraphedSimulation(
          lifecycle,
          [spawn],
          contextAt(state.motion.distance, 300),
        ),
        runMotionTuning: { baseScrollSpeed: 300 },
        thrustHeld: false,
      }).state;
    }

    expect(getTelegraphedHazardLifecycle(lifecycle, spawn)?.phase).toBe('active');
    expect(state.phase).toBe('dead');
    expect(state.finalResult?.grazeCount).toBe(0);
  });

  it('resolves the same Graze when Active expiry lands on or inside the enclosing step boundary', () => {
    expect(evaluateExpiryStep(0.7)).toBe(1);
    expect(evaluateExpiryStep(0.71)).toBe(1);
  });
});
