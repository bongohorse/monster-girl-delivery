import { describe, expect, it } from 'vitest';
import type { LethalInterval } from '../../src/hazards/TimedPhases';
import {
  createTimedZapperLifecycleState,
  PROTOTYPE_TIMED_ZAPPER_CONFIG,
  stepTimedZapperLifecycle,
  type TimedZapperLifecycleState,
} from '../../src/hazards/TimedZapperLifecycle';
import { STANDARD_FRAME_SCHEDULES } from '../support/FramePartitionHarness';

const advance = (state: Readonly<TimedZapperLifecycleState>, elapsedSeconds: number) =>
  stepTimedZapperLifecycle(state, elapsedSeconds, PROTOTYPE_TIMED_ZAPPER_CONFIG);

const expectInterval = (
  interval: Readonly<LethalInterval> | null,
  startSeconds: number,
  endSeconds: number,
  endsPhase: boolean,
): void => {
  expect(interval?.startSeconds).toBeCloseTo(startSeconds, 12);
  expect(interval?.endSeconds).toBeCloseTo(endSeconds, 12);
  expect(interval?.endsPhase).toBe(endsPhase);
};

describe('Timed Zapper lifecycle', () => {
  it('uses the approved OFF -> CHARGE -> ON -> OFF cyclic timings', () => {
    let state = createTimedZapperLifecycleState();

    state = advance(state, 0.8).state;
    expect(state).toEqual({ phase: 'charge', elapsedPhaseSeconds: 0 });

    state = advance(state, 1.2).state;
    expect(state).toEqual({ phase: 'on', elapsedPhaseSeconds: 0 });

    state = advance(state, 1.2).state;
    expect(state).toEqual({ phase: 'off', elapsedPhaseSeconds: 0 });
  });

  it('exposes only the ON portion when one coarse step crosses CHARGE -> ON', () => {
    const charge = advance(createTimedZapperLifecycleState(), 1.8).state;
    const result = advance(charge, 0.4);

    expectInterval(result.lethalInterval, 0.2, 0.4, false);
    expect(result.state.phase).toBe('on');
    expect(result.state.elapsedPhaseSeconds).toBeCloseTo(0.2, 12);
  });

  it('cuts lethality exactly at ON -> OFF instead of extending it to the frame end', () => {
    const on = advance(createTimedZapperLifecycleState(), 3).state;
    const result = advance(on, 0.4);

    expectInterval(result.lethalInterval, 0, 0.2, true);
    expect(result.state.phase).toBe('off');
    expect(result.state.elapsedPhaseSeconds).toBeCloseTo(0.2, 12);
  });

  it('does not advance or become newly lethal on zero simulation delta', () => {
    const on = advance(createTimedZapperLifecycleState(), 2.2).state;
    const result = advance(on, 0);

    expect(result.state).toBe(on);
    expect(result.lethalInterval).toBeNull();
  });

  it('does not discard a positive delta merely because it is below the boundary tolerance', () => {
    const tinyDelta = 5e-13;
    const result = advance(createTimedZapperLifecycleState(), tinyDelta);

    expect(result.state.phase).toBe('off');
    expect(result.state.elapsedPhaseSeconds).toBe(tinyDelta);
    expect(result.lethalInterval).toBeNull();
  });

  it('never emits an ON collision interval beyond the current step when boundary epsilon applies', () => {
    const on = advance(createTimedZapperLifecycleState(), 2).state;
    const delta = PROTOTYPE_TIMED_ZAPPER_CONFIG.onSeconds - 5e-13;
    const result = advance(on, delta);

    expect(result.lethalInterval?.startSeconds).toBe(0);
    expect(result.lethalInterval?.endSeconds).toBe(delta);
    expect(result.lethalInterval?.endSeconds).toBeLessThanOrEqual(delta);
    expect(result.lethalInterval?.endsPhase).toBe(true);
    expect(result.state).toEqual({ phase: 'off', elapsedPhaseSeconds: 0 });
  });

  it('reaches equivalent phase state across standard frame partitions including jitter', () => {
    for (const schedule of Object.values(STANDARD_FRAME_SCHEDULES)) {
      let state = createTimedZapperLifecycleState();
      let elapsed = 0;
      let stepIndex = 0;

      while (elapsed < 3.6) {
        const delta = Math.min(schedule.getNextDelta(elapsed, stepIndex), 3.6 - elapsed);
        state = advance(state, delta).state;
        elapsed += delta;
        stepIndex += 1;
      }

      expect(state.phase, schedule.name).toBe('off');
      expect(state.elapsedPhaseSeconds, schedule.name).toBeCloseTo(0.4, 9);
    }
  });
});
