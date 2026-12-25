import { describe, expect, it } from 'vitest';
import { RunMotionConfig } from '../../src/config/RunMotionConfig';
import { TimeService } from '../../src/core/TimeService';
import { stepRunMotion } from '../../src/systems/RunMotionSimulation';
import { TEST_RUN_MOTION } from '../support/SimulationTuning';

const RUN_START = Object.freeze({ distance: 0, simulationSeconds: 0 });
const SUBDIVISION_TOLERANCE = 1e-9;

describe('stepRunMotion', () => {
  it('advances distance deterministically at the configured pixels-per-second rate', () => {
    const initial = { distance: 125, simulationSeconds: 2 };
    const first = stepRunMotion(initial, 0.5, TEST_RUN_MOTION);
    const repeated = stepRunMotion(initial, 0.5, TEST_RUN_MOTION);

    expect(first).toEqual({ distance: 300, simulationSeconds: 2.5 });
    expect(repeated).toEqual(first);
    expect(initial).toEqual({ distance: 125, simulationSeconds: 2 });
  });

  it('does not advance on a zero-delta frame', () => {
    expect(stepRunMotion(RUN_START, 0, TEST_RUN_MOTION)).toEqual(RUN_START);
  });

  it('does not advance when TimeService supplies a paused delta', () => {
    const time = new TimeService();
    time.pause();

    const pausedDeltaSeconds = time.update(16);

    expect(pausedDeltaSeconds).toBe(0);
    expect(stepRunMotion(RUN_START, pausedDeltaSeconds, TEST_RUN_MOTION)).toEqual(RUN_START);
  });

  it('stays consistent across practical timestep subdivisions', () => {
    const initial = { distance: 80, simulationSeconds: 0 };
    const singleStep = stepRunMotion(initial, 1.25, TEST_RUN_MOTION);
    let subdivided = initial;

    for (let frame = 0; frame < 75; frame += 1) {
      subdivided = stepRunMotion(subdivided, 1 / 60, TEST_RUN_MOTION);
    }

    expect(Math.abs(subdivided.distance - singleStep.distance)).toBeLessThanOrEqual(
      SUBDIVISION_TOLERANCE,
    );
  });

  it('uses live configuration changes on subsequent steps without resetting distance', () => {
    const tuning = new RunMotionConfig();
    tuning.update(TEST_RUN_MOTION);
    const first = stepRunMotion(RUN_START, 0.1, tuning.getSnapshot());

    tuning.update({ baseScrollSpeed: 500 });
    const second = stepRunMotion(first, 0.1, tuning.getSnapshot());

    expect(first).toEqual({ distance: 35, simulationSeconds: 0.1 });
    expect(second).toEqual({ distance: 85, simulationSeconds: 0.2 });
  });

  it('rejects elapsed values outside the TimeService boundary contract', () => {
    const invalidElapsedValues = [
      -0.1,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ];

    for (const elapsedSeconds of invalidElapsedValues) {
      expect(() => stepRunMotion(RUN_START, elapsedSeconds, TEST_RUN_MOTION)).toThrow(RangeError);
    }
  });
});
