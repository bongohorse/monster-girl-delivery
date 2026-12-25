import { describe, expect, it } from 'vitest';
import {
  calculateDeliveryBonus,
  calculateDeliveryReward,
  calculatePrototypeRunScore,
  createPrototypeRunResultSnapshot,
} from '../../src/systems/PrototypeRunResult';
import {
  createPrototypeRunState,
  endPrototypeRun,
  type PrototypeRunState,
  stepPrototypeRun,
} from '../../src/systems/PrototypeRunSimulation';
import { TEST_BARRIER } from '../support/HazardContacts';
import { TEST_FLIGHT_TUNING, TEST_RUN_MOTION } from '../support/SimulationTuning';

const FLIGHT_BOUNDS = Object.freeze({ ceilingY: 28, floorY: 362 });
const BASE_CONTEXT = Object.freeze({
  flightBounds: FLIGHT_BOUNDS,
  flightTuning: TEST_FLIGHT_TUNING,
  hazards: [TEST_BARRIER],
  runMotionTuning: TEST_RUN_MOTION,
  thrustHeld: false,
});
const COLLISION_STATE: PrototypeRunState = {
  phase: 'running',
  motion: { distance: 1_180 },
  flight: { positionY: 195, velocityY: 0 },
};

describe('prototype run results', () => {
  it('captures one immutable snapshot at the authoritative run-end transition', () => {
    const result = stepPrototypeRun(COLLISION_STATE, 0.05, BASE_CONTEXT);

    expect(result.enteredDead).toBe(true);
    expect(result.state.phase).toBe('dead');
    expect(result.state.finalResult).toEqual({
      finalDistance: 1_197.5,
      score: 1_197,
      collectedCount: 0,
      collectedValue: 0,
      deliveryCount: 0,
      deliveryReward: 0,
      earnedReward: 0,
      grazeCount: 0,
    });
    expect(Object.isFrozen(result.state.finalResult)).toBe(true);

    const finalized = result.state.finalResult;
    const repeated = stepPrototypeRun(result.state, 10, BASE_CONTEXT);

    expect(repeated.enteredDead).toBe(false);
    expect(repeated.state).toBe(result.state);
    expect(repeated.state.finalResult).toBe(finalized);
  });

  it('ends any run where it stands and counts what it has gathered', () => {
    const state: PrototypeRunState = {
      ...COLLISION_STATE,
      collectibles: { collectedCount: 3, collectedValue: 42, consumedCollectibleIds: [] },
      graze: { consumedOccurrenceIds: [], count: 4, pendingOccurrenceIds: [] },
    };

    const dead = endPrototypeRun(state);

    expect(dead).toEqual({ ...state, phase: 'dead', finalResult: dead.finalResult });
    expect(dead.finalResult).toEqual({
      finalDistance: 1_180,
      score: 1_180,
      collectedCount: 3,
      collectedValue: 42,
      deliveryCount: 0,
      deliveryReward: 0,
      earnedReward: 42,
      grazeCount: 4,
    });
    expect(calculatePrototypeRunScore(1_197.5)).toBe(1_197);
  });

  it('produces equivalent snapshots for equivalent deterministic logical runs', () => {
    const first = stepPrototypeRun(COLLISION_STATE, 0.05, BASE_CONTEXT);
    const repeated = stepPrototypeRun(COLLISION_STATE, 0.05, BASE_CONTEXT);

    expect(first.state.finalResult).toEqual(repeated.state.finalResult);
    expect(first.state.finalResult).not.toBe(repeated.state.finalResult);
  });

  it('pays escalating capped coin bonuses only for completed deliveries', () => {
    expect([0, 1, 2, 3, 4, 5].map(calculateDeliveryBonus)).toEqual([100, 150, 225, 338, 400, 400]);
    expect([0, 1, 2, 3, 5, 10].map(calculateDeliveryReward)).toEqual([
      0, 100, 250, 475, 1_213, 3_213,
    ]);
    expect(
      createPrototypeRunResultSnapshot(1_000, {
        collectedCount: 42,
        collectedValue: 42,
        earnedReward: 42,
        grazeCount: 0,
        deliveryCount: 3,
      }),
    ).toMatchObject({
      collectedValue: 42,
      deliveryCount: 3,
      deliveryReward: 475,
      earnedReward: 517,
      score: 1_000,
    });
    expect(() => calculateDeliveryReward(-1)).toThrow(RangeError);
  });

  it('does not create a result before run end and a restart has no previous-run result', () => {
    const fresh = createPrototypeRunState(FLIGHT_BOUNDS);
    const running = stepPrototypeRun(fresh, 0.05, { ...BASE_CONTEXT, hazards: [] });
    const dead = stepPrototypeRun(COLLISION_STATE, 0.05, BASE_CONTEXT);
    const restarted = createPrototypeRunState(FLIGHT_BOUNDS);

    expect(running.enteredDead).toBe(false);
    expect(running.state.finalResult).toBeUndefined();
    expect(dead.state.finalResult).toBeDefined();
    expect(restarted.motion.distance).toBe(0);
    expect(restarted.finalResult).toBeUndefined();
  });

  it('rejects invalid result inputs instead of silently normalizing non-authoritative values', () => {
    expect(() => createPrototypeRunResultSnapshot(-1)).toThrow(RangeError);
    expect(() =>
      createPrototypeRunResultSnapshot(100, {
        collectedCount: 1.5,
        collectedValue: 0,
        earnedReward: 0,
        grazeCount: 0,
      }),
    ).toThrow(RangeError);
    expect(() =>
      createPrototypeRunResultSnapshot(100, {
        collectedCount: 0,
        collectedValue: 0,
        earnedReward: Number.NaN,
        grazeCount: 0,
      }),
    ).toThrow(RangeError);
  });
});
