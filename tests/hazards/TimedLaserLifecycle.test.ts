import { describe, expect, it } from 'vitest';
import {
  createTimedLaserLifecycleState,
  PROTOTYPE_TIMED_LASER_CONFIG,
  stepTimedLaserLifecycle,
  type TimedLaserLifecycleState,
} from '../../src/hazards/TimedLaserLifecycle';

const advance = (state: Readonly<TimedLaserLifecycleState>, elapsedSeconds: number) =>
  stepTimedLaserLifecycle(state, elapsedSeconds, PROTOTYPE_TIMED_LASER_CONFIG);

const stepToCharge = () =>
  advance(
    createTimedLaserLifecycleState(),
    PROTOTYPE_TIMED_LASER_CONFIG.offSeconds + PROTOTYPE_TIMED_LASER_CONFIG.telegraphSeconds,
  ).state;

describe('TimedLaserLifecycle', () => {
  it('uses the Director-approved prototype timings', () => {
    expect(PROTOTYPE_TIMED_LASER_CONFIG).toMatchObject({
      offSeconds: 0.5,
      telegraphSeconds: 1.2,
      chargeSeconds: 0.8,
      onSeconds: 0.7,
      recoverySeconds: 0.4,
    });
    expect(PROTOTYPE_TIMED_LASER_CONFIG.durations).toEqual({
      warningSeconds: 1.7,
      lockSeconds: 0.8,
      activeSeconds: 0.7,
    });
  });

  it('crosses OFF, TELEGRAPH and CHARGE without becoming lethal early', () => {
    let state = createTimedLaserLifecycleState();
    state = advance(state, 0.5).state;
    expect(state).toMatchObject({ phase: 'telegraph', elapsedPhaseSeconds: 0 });
    state = advance(state, 1.2).state;
    expect(state).toMatchObject({ phase: 'charge', elapsedPhaseSeconds: 0 });
    const step = advance(state, 0.6);
    expect(step.state).toMatchObject({ phase: 'charge' });
    expect(step.state.elapsedPhaseSeconds).toBeCloseTo(0.6, 12);
    expect(step.lethalInterval).toBeNull();
  });

  it('emits only the exact ON slice when a coarse step crosses CHARGE to ON', () => {
    const charge = advance(stepToCharge(), 0.6).state;
    const step = advance(charge, 0.5);

    expect(step.lethalInterval?.startSeconds).toBeCloseTo(0.2, 12);
    expect(step.lethalInterval?.endSeconds).toBeCloseTo(0.5, 12);
    expect(step.lethalInterval?.endsPhase).toBe(false);
    expect(step.state.phase).toBe('on');
    expect(step.state.elapsedPhaseSeconds).toBeCloseTo(0.3, 12);
  });

  it('clips lethality at ON to RECOVERY inside a coarse step', () => {
    const on = advance(createTimedLaserLifecycleState(), 2.7).state;
    expect(on.phase).toBe('on');
    expect(on.elapsedPhaseSeconds).toBeCloseTo(0.2, 12);

    const step = advance(on, 0.8);
    expect(step.lethalInterval?.startSeconds).toBe(0);
    expect(step.lethalInterval?.endSeconds).toBeCloseTo(0.5, 12);
    expect(step.lethalInterval?.endsPhase).toBe(true);
    expect(step.state.phase).toBe('recovery');
    expect(step.state.elapsedPhaseSeconds).toBeCloseTo(0.3, 12);
    expect(step.state.complete).toBe(false);
  });

  it('never emits an ON collision interval beyond the current step when boundary epsilon applies', () => {
    const on = advance(createTimedLaserLifecycleState(), 2.5).state;
    const delta = PROTOTYPE_TIMED_LASER_CONFIG.onSeconds - 5e-13;
    const step = advance(on, delta);

    expect(step.lethalInterval?.startSeconds).toBe(0);
    expect(step.lethalInterval?.endSeconds).toBe(delta);
    expect(step.lethalInterval?.endSeconds).toBeLessThanOrEqual(delta);
    expect(step.lethalInterval?.endsPhase).toBe(true);
    expect(step.state).toMatchObject({
      phase: 'recovery',
      elapsedPhaseSeconds: 0,
      complete: false,
    });
  });

  it('freezes on zero delta and completes one-shot only after recovery', () => {
    const state = advance(createTimedLaserLifecycleState(), 3.25).state;
    expect(state.phase).toBe('recovery');
    const frozen = advance(state, 0);
    expect(frozen.state).toBe(state);
    expect(frozen.lethalInterval).toBeNull();

    const complete = advance(state, 0.35).state;
    expect(complete).toEqual({ complete: true, elapsedPhaseSeconds: 0, phase: 'off' });
  });

  it('is frame-partition stable across fixed rates and deterministic jitter', () => {
    const totalSeconds = 3.4;
    const baseline = advance(createTimedLaserLifecycleState(), totalSeconds);
    const partitions = [
      ...[30, 60, 90, 120, 144].map((hz) => ({ label: `${hz}hz`, steps: [1 / hz] })),
      { label: 'jitter', steps: [0.007, 0.011, 0.005, 0.023] },
    ];

    for (const partition of partitions) {
      let state = createTimedLaserLifecycleState();
      let elapsed = 0;
      let lethalSeconds = 0;
      let stepIndex = 0;
      while (elapsed < totalSeconds) {
        const requested = partition.steps[stepIndex % partition.steps.length] ?? 0;
        const delta = Math.min(requested, totalSeconds - elapsed);
        const step = advance(state, delta);
        state = step.state;
        if (step.lethalInterval) {
          lethalSeconds += step.lethalInterval.endSeconds - step.lethalInterval.startSeconds;
        }
        elapsed += delta;
        stepIndex += 1;
      }

      expect(state.phase, partition.label).toBe(baseline.state.phase);
      expect(state.elapsedPhaseSeconds, partition.label).toBeCloseTo(
        baseline.state.elapsedPhaseSeconds,
        9,
      );
      expect(state.complete, partition.label).toBe(baseline.state.complete);
      expect(lethalSeconds, partition.label).toBeCloseTo(PROTOTYPE_TIMED_LASER_CONFIG.onSeconds, 9);
    }
  });
});
