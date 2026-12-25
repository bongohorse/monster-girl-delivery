import { describe, expect, it } from 'vitest';
import { PROTOTYPE_ZAPPER_LENGTHS } from '../../src/hazards/PrototypeZapperHazard';
import { EMPTY_DRAGON_MOUNT_RUN_STATE } from '../../src/systems/DragonMount';
import { createPrototypeZapperCollisionWorkCounters } from '../../src/systems/HazardCollision';
import { EMPTY_PIGGY_BANK_RUN_STATE } from '../../src/systems/PiggyBank';
import { EMPTY_PROTOTYPE_COLLECTIBLE_RUN_STATE } from '../../src/systems/PrototypeCollectibles';
import { EMPTY_PROTOTYPE_GRAZE_RUN_STATE } from '../../src/systems/PrototypeGraze';
import {
  createPrototypeRunState,
  type PrototypeRunState,
  stepPrototypeRun,
} from '../../src/systems/PrototypeRunSimulation';
import { createRunState, motionAt } from '../support/AirborneRunState';
import { createZapperHazard, TEST_BARRIER } from '../support/HazardContacts';
import { TEST_FLIGHT_TUNING, TEST_RUN_MOTION } from '../support/SimulationTuning';

const FLIGHT_BOUNDS = Object.freeze({ ceilingY: 28, floorY: 362 });
const STEP_CONTEXT = Object.freeze({
  flightBounds: FLIGHT_BOUNDS,
  flightTuning: TEST_FLIGHT_TUNING,
  hazards: [TEST_BARRIER],
  runMotionTuning: TEST_RUN_MOTION,
  thrustHeld: false,
});

describe('prototype run simulation', () => {
  it('transitions a running state to dead after an authoritative collision step', () => {
    const state: PrototypeRunState = createRunState(1_180, 195);

    const result = stepPrototypeRun(state, 0.05, STEP_CONTEXT);

    expect(result.enteredDead).toBe(true);
    expect(result.state.phase).toBe('dead');
    expect(result.state.motion.distance).toBe(1_197.5);
  });

  it('does not repeat the death transition or advance an already-dead run', () => {
    const deadState: PrototypeRunState = { ...createRunState(1_200, 195, 40), phase: 'dead' };

    const result = stepPrototypeRun(deadState, 10, STEP_CONTEXT);

    expect(result.enteredDead).toBe(false);
    expect(result.state).toBe(deadState);
    expect(result.state).toEqual({ ...createRunState(1_200, 195, 40), phase: 'dead' });
  });

  it('checks the generated logical hazard collection without a second collision path', () => {
    const state: PrototypeRunState = createRunState(1_180, 195);

    const clearHazard = {
      hitbox: { left: 2_000, right: 2_048, top: 147, bottom: 243 },
    };
    const result = stepPrototypeRun(state, 0.05, {
      ...STEP_CONTEXT,
      hazards: [clearHazard, TEST_BARRIER],
    });

    expect(result.enteredDead).toBe(true);
    expect(result.state.phase).toBe('dead');
  });

  it('collides against the moving hazard position resolved from the stepped run distance', () => {
    const movingHazard = {
      behavior: {
        amplitudeY: 48,
        archetype: 'geometric' as const,
        cycleDistance: 400,
        kind: 'vertical-patrol' as const,
        phaseOffset: 0,
      },
      hitbox: { left: 1_000, right: 1_048, top: 147, bottom: 195 },
      runDistance: 1_000,
    };
    const upperPlayerState: PrototypeRunState = createRunState(982.5, 123);
    const centerPlayerState: PrototypeRunState = {
      ...upperPlayerState,
      flight: { positionY: 195, velocityY: 0 },
    };
    const context = { ...STEP_CONTEXT, hazards: [movingHazard] };

    expect(stepPrototypeRun(upperPlayerState, 0.05, context).enteredDead).toBe(true);
    expect(stepPrototypeRun(centerPlayerState, 0.05, context).enteredDead).toBe(false);
  });

  it('detects the same vertical-patrol crossing with one coarse step and fine partitions', () => {
    const movingHazard = {
      behavior: {
        amplitudeY: 50,
        archetype: 'geometric' as const,
        cycleDistance: 140,
        kind: 'vertical-patrol' as const,
        phaseOffset: 0.25,
      },
      hitbox: { left: -100, right: 1_000, top: 49, bottom: 51 },
      runDistance: 0,
    };
    const initialState: PrototypeRunState = createRunState(0, 0);
    const context = {
      flightBounds: { ceilingY: -1_000, floorY: 1_000 },
      flightTuning: { gravity: 0, thrust: 0, maxFallVelocity: 1_000, maxRiseVelocity: 1_000 },
      hazards: [movingHazard],
      runMotionTuning: TEST_RUN_MOTION,
      thrustHeld: false,
    };

    const finalEndpointState: PrototypeRunState = {
      ...initialState,
      motion: motionAt(140),
    };
    // Neither end of the coarse step touches the hazard.
    expect(stepPrototypeRun(initialState, 1e-9, context).enteredDead).toBe(false);
    expect(stepPrototypeRun(finalEndpointState, 1e-9, context).enteredDead).toBe(false);

    const coarse = stepPrototypeRun(initialState, 0.4, context);
    let fine: Readonly<PrototypeRunState> = initialState;
    for (let stepIndex = 0; stepIndex < 40 && fine.phase === 'running'; stepIndex += 1) {
      fine = stepPrototypeRun(fine, 0.01, context).state;
    }

    expect(coarse.enteredDead).toBe(true);
    expect(fine.phase).toBe('dead');
  });

  it('threads one Zapper work collector through the authoritative run collision path', () => {
    const zapper = createZapperHazard({
      centerX: 10,
      centerY: 0,
      length: PROTOTYPE_ZAPPER_LENGTHS.short,
    });
    const counters = createPrototypeZapperCollisionWorkCounters();
    const state: PrototypeRunState = createRunState(0, 47);

    const result = stepPrototypeRun(state, 0.05, {
      flightBounds: { ceilingY: -1_000, floorY: 1_000 },
      flightTuning: { gravity: 0, thrust: 0, maxFallVelocity: 1_000, maxRiseVelocity: 1_000 },
      hazards: [zapper],
      runMotionTuning: { baseScrollSpeed: 0 },
      thrustHeld: false,
      zapperCollisionWorkCounters: counters,
    });

    expect(result.enteredDead).toBe(false);
    expect(counters).toEqual({
      broadphaseRejectedCallCount: 0,
      candidateSampleCount: 0,
      collisionCallCount: 1,
      evaluatedSampleCount: 0,
      geometryResolutionCount: 1,
      primaryNarrowphaseCheckCount: 1,
      secondaryNarrowphaseCheckCount: 1,
    });
  });

  it('recreates the same clean state on every restart', () => {
    const first = createPrototypeRunState(FLIGHT_BOUNDS);
    const repeated = createPrototypeRunState(FLIGHT_BOUNDS);

    expect(first).toEqual({
      phase: 'running',
      motion: { distance: 0, simulationSeconds: 0 },
      flight: { positionY: FLIGHT_BOUNDS.floorY, velocityY: 0 },
      collectibles: EMPTY_PROTOTYPE_COLLECTIBLE_RUN_STATE,
      delivery: { completedCount: 0, phase: 'available', routeId: null },
      graze: EMPTY_PROTOTYPE_GRAZE_RUN_STATE,
      mount: EMPTY_DRAGON_MOUNT_RUN_STATE,
      piggyBank: EMPTY_PIGGY_BANK_RUN_STATE,
    });
    expect(repeated).toEqual(first);
  });
});
