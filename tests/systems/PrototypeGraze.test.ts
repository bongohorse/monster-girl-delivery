import { describe, expect, it } from 'vitest';
import type { LogicalHazard } from '../../src/systems/HazardCollision';
import { createPrototypeBroadphaseWorkCounters } from '../../src/systems/PrototypeBroadphaseWork';
import {
  EMPTY_PROTOTYPE_GRAZE_RUN_STATE,
  evaluatePrototypeGrazeStep,
  type PrototypeGrazeRunState,
} from '../../src/systems/PrototypeGraze';
import {
  createPrototypeRunState,
  type PrototypeRunState,
  stepPrototypeRun,
} from '../../src/systems/PrototypeRunSimulation';
import { createVerticalFlightTrajectory } from '../../src/systems/VerticalFlightSimulation';

const BOUNDS = Object.freeze({ ceilingY: -100, floorY: 100 });
const FLIGHT = Object.freeze({
  gravity: 0,
  thrust: 0,
  maxFallVelocity: 1000,
  maxRiseVelocity: 1000,
});
const MOTION = Object.freeze({ baseScrollSpeed: 100 });

const hazard = (
  id: string,
  top: number,
  bottom: number,
  left = 50,
  right = 60,
  horizontalVelocity?: number,
): Readonly<LogicalHazard> =>
  Object.freeze({
    entryId: 'entry',
    patternEntryIndex: 0,
    patternId: id,
    runDistance: 0,
    hitbox: Object.freeze({ left, right, top, bottom }),
    ...(horizontalVelocity === undefined ? {} : { horizontalVelocity }),
  }) as Readonly<LogicalHazard>;

/** The id under which the run remembers `hazard(id, …)`. */
const occurrenceIdOf = (id: string): string => `${id}:0:entry:0`;

const context = (hazards: ReadonlyArray<Readonly<LogicalHazard>>) => ({
  flightBounds: BOUNDS,
  flightTuning: FLIGHT,
  hazards,
  runMotionTuning: MOTION,
  thrustHeld: false,
});

const START: PrototypeRunState = {
  phase: 'running',
  motion: { distance: 0 },
  flight: { positionY: 0, velocityY: 0 },
};

const MOVING_START: PrototypeRunState = {
  phase: 'running',
  motion: { distance: 1000 },
  flight: { positionY: 64.4, velocityY: 100 },
};

const partitionDuration = (duration: number, hz: number): ReadonlyArray<number> => {
  const step = 1 / hz;
  const fullSteps = Math.floor(duration / step + 1e-9);
  const steps = Array.from({ length: fullSteps }, () => step);
  const remainder = duration - fullSteps * step;
  if (remainder > 1e-12) {
    steps.push(remainder);
  }
  return steps;
};

const runPartitioned = (
  steps: ReadonlyArray<number>,
  hazards: ReadonlyArray<Readonly<LogicalHazard>>,
  initialState: Readonly<PrototypeRunState> = START,
): Readonly<PrototypeRunState> => {
  let state: Readonly<PrototypeRunState> = initialState;
  for (const step of steps) {
    state = stepPrototypeRun(state, step, context(hazards)).state;
  }
  return state;
};

const TERMINAL_SCHEDULES: ReadonlyArray<readonly [string, ReadonlyArray<number>]> = [
  ['coarse 50 ms', [0.05]],
  ...[30, 60, 90, 120, 144].map((hz) => [`${hz} Hz`, partitionDuration(0.05, hz)] as const),
  ['deterministic jitter', [0.013, 0.007, 0.014, 0.016]],
];

const LATER_VERTICAL_LETHAL_SCHEDULES: ReadonlyArray<readonly [string, ReadonlyArray<number>]> = [
  ['coarse 100 ms', [0.1]],
  ...[30, 60, 90, 120, 144].map((hz) => [`${hz} Hz`, partitionDuration(0.1, hz)] as const),
  ['deterministic jitter', [0.013, 0.007, 0.014, 0.016, 0.011, 0.018, 0.021]],
];

describe('prototype Graze skill layer', () => {
  it('returns the same state object while nothing about near misses changes', () => {
    const trajectory = createVerticalFlightTrajectory(START.flight, 0.016, false, FLIGHT, BOUNDS);
    const scored = Object.freeze({ ...EMPTY_PROTOTYPE_GRAZE_RUN_STATE, count: 2 });

    for (const state of [EMPTY_PROTOTYPE_GRAZE_RUN_STATE, scored]) {
      const result = evaluatePrototypeGrazeStep(state, START.motion, trajectory, 0.016, MOTION, []);
      expect(result.lethalHazards).toEqual([]);
      expect(result.state).toBe(state);
    }
  });

  it('does no exact contact work for hazards that cannot reach the player while lethal', () => {
    const counters = createPrototypeBroadphaseWorkCounters();
    const reachable = Object.freeze({
      ...hazard('reachable', 25, 30, 50, 60, 50),
      collisionInterval: Object.freeze({ startSeconds: 0.5, endSeconds: 0.6 }),
    });
    const hazards = [
      reachable,
      Object.freeze({
        ...reachable,
        collisionInterval: Object.freeze({ startSeconds: 0.1, endSeconds: 0.2 }),
        patternId: 'lethal-too-early',
      }),
      hazard('far-ahead', 25, 30, 1_000, 1_020),
    ];

    const result = stepPrototypeRun(START, 1, {
      ...context(hazards),
      broadphaseWorkCounters: counters,
    });

    expect(counters.hazardRetainedCount).toBe(3);
    expect(counters.hazardCandidateCount).toBe(1);
    // Core and near miss of the one that can reach her.
    expect(counters.hazardCollisionEvaluationCount).toBe(2);
    expect(result.state.graze?.pendingOccurrenceIds).toEqual([occurrenceIdOf('reachable')]);
  });

  it('keeps consumed Graze history for retained hazards rejected only from contact work', () => {
    const retainedFar = hazard('retained-far', 25, 30, 1_000, 1_020);
    const state: PrototypeRunState = {
      ...START,
      graze: Object.freeze({
        consumedOccurrenceIds: Object.freeze([occurrenceIdOf('retained-far')]),
        count: 1,
        pendingOccurrenceIds: Object.freeze([]),
      }),
    };

    const result = stepPrototypeRun(state, 0.1, context([retainedFar])).state;

    expect(result.graze?.count).toBe(1);
    expect(result.graze?.consumedOccurrenceIds).toEqual([occurrenceIdOf('retained-far')]);
  });

  it('resolves pending Graze after the hazard leaves the contact broadphase', () => {
    const passedHazard = hazard('pending-passed', 25, 30, -100, -80);
    const state: PrototypeRunState = {
      ...START,
      graze: Object.freeze({
        consumedOccurrenceIds: Object.freeze([]),
        count: 0,
        pendingOccurrenceIds: Object.freeze([occurrenceIdOf('pending-passed')]),
      }),
    };

    const result = stepPrototypeRun(state, 0.1, context([passedHazard])).state;

    expect(result.graze?.count).toBe(1);
    expect(result.graze?.pendingOccurrenceIds).toEqual([]);
    expect(result.graze?.consumedOccurrenceIds).toEqual([occurrenceIdOf('pending-passed')]);
  });

  it('bounds occurrence history to the retained hazard window without losing run totals', () => {
    let state = START;
    for (let index = 0; index < 100; index += 1) {
      const distance = state.motion.distance;
      const current = hazard(`pass-${index}`, 25, 30, distance + 40, distance + 60);
      state = stepPrototypeRun(state, 1, context([current])).state;
      expect(state.graze?.count).toBe(index + 1);
      expect(state.graze?.consumedOccurrenceIds).toHaveLength(1);
    }

    state = stepPrototypeRun(state, 0.1, context([])).state;
    expect(state.graze?.consumedOccurrenceIds).toHaveLength(0);
    expect(state.graze?.pendingOccurrenceIds).toHaveLength(0);
    expect(state.graze?.count).toBe(100);
    const dead = stepPrototypeRun(
      state,
      1,
      context([hazard('death', 20, 30, state.motion.distance + 40, state.motion.distance + 60)]),
    ).state;
    expect(dead.finalResult?.grazeCount).toBe(100);
  });

  it('distinguishes clear miss, Graze-only crossing, and lethal core overlap', () => {
    expect(
      stepPrototypeRun(START, 1, context([hazard('miss', 40, 45)])).state.graze,
    ).toBeUndefined();

    const grazed = stepPrototypeRun(START, 1, context([hazard('graze', 25, 30)]));
    expect(grazed.enteredDead).toBe(false);
    expect(grazed.state.graze?.count).toBe(1);

    const lethal = stepPrototypeRun(START, 1, context([hazard('lethal', 20, 30)]));
    expect(lethal.enteredDead).toBe(true);
    expect(lethal.state.graze?.count ?? 0).toBe(0);
    expect(lethal.state.finalResult?.grazeCount).toBe(0);
  });

  it('keeps positive-area core and Graze boundaries explicit', () => {
    const outerEdge = stepPrototypeRun(START, 1, context([hazard('outer-edge', 32, 40)]));
    expect(outerEdge.enteredDead).toBe(false);
    expect(outerEdge.state.graze).toBeUndefined();

    const outerInside = stepPrototypeRun(START, 1, context([hazard('outer-inside', 31.999, 40)]));
    expect(outerInside.enteredDead).toBe(false);
    expect(outerInside.state.graze?.count).toBe(1);

    const coreEdge = stepPrototypeRun(START, 1, context([hazard('core-edge', 24, 30)]));
    expect(coreEdge.enteredDead).toBe(false);
    expect(coreEdge.state.graze?.count).toBe(1);

    const coreInside = stepPrototypeRun(START, 1, context([hazard('core-inside', 23.999, 30)]));
    expect(coreInside.enteredDead).toBe(true);
    expect(coreInside.state.graze?.count ?? 0).toBe(0);
  });

  it('does not duplicate one occurrence and allows a second occurrence independently', () => {
    const firstHazard = hazard('first', 25, 30, 40, 60);
    const first = stepPrototypeRun(START, 0.5, context([firstHazard])).state;
    const repeated = stepPrototypeRun(first, 0.5, context([firstHazard])).state;
    expect(repeated.graze?.count).toBe(1);

    const second = stepPrototypeRun(
      repeated,
      0.5,
      context([hazard('second', 25, 30, 100, 120)]),
    ).state;
    expect(second.graze?.count).toBe(2);
  });

  it('suppresses a later different-hazard Graze in a terminal enclosing step', () => {
    const result = stepPrototypeRun(
      START,
      1,
      context([hazard('lethal', 20, 30, 20, 30), hazard('later-graze', -30, -25, 70, 80)]),
    );

    expect(result.enteredDead).toBe(true);
    expect(result.state.graze?.count ?? 0).toBe(0);
    expect(result.state.finalResult?.grazeCount).toBe(0);
  });

  it('never counts the first hazard that hit her once god mode carries her through it', () => {
    const wall = hazard('wall', -10, 10);
    const hit = stepPrototypeRun(START, 0.6, context([wall]));
    expect(hit.enteredDead).toBe(true);

    // The Director's god mode puts exactly this state back into the run.
    const { finalResult: _finalResult, ...survived } = hit.state;
    const throughOuterZone = stepPrototypeRun(
      { ...survived, flight: { positionY: 40, velocityY: 0 }, phase: 'running' },
      0.6,
      context([wall]),
    ).state;
    expect(throughOuterZone.phase).toBe('running');
    expect(throughOuterZone.graze?.count ?? 0).toBe(0);
  });

  it('remembers a survived hit even in the step in which an older hazard leaves the run', () => {
    const wall = hazard('wall', -10, 10);
    const step = (state: Readonly<PrototypeGrazeRunState>, positionY: number, distance: number) =>
      evaluatePrototypeGrazeStep(
        state,
        { distance },
        createVerticalFlightTrajectory({ positionY, velocityY: 0 }, 0.6, false, FLIGHT, BOUNDS),
        0.6,
        MOTION,
        [wall],
      );

    const hit = step(
      { consumedOccurrenceIds: [occurrenceIdOf('gone')], count: 0, pendingOccurrenceIds: [] },
      0,
      0,
    );
    expect(hit.lethalHazards).toEqual([wall]);
    expect(hit.state.consumedOccurrenceIds).toEqual([occurrenceIdOf('wall')]);
    expect(step(hit.state, 40, 60).state.count).toBe(0);
  });

  it('retains an earlier completed different-hazard Graze before a later lethal opportunity', () => {
    const result = stepPrototypeRun(
      START,
      1.5,
      context([hazard('early-graze', -30, -25, 20, 30), hazard('lethal', 20, 30, 100, 110)]),
    );

    expect(result.enteredDead).toBe(true);
    expect(result.state.graze?.count).toBe(1);
    expect(result.state.finalResult?.grazeCount).toBe(1);
  });

  it.each(TERMINAL_SCHEDULES)(
    'suppresses a vertically later Graze after an earlier lethal contact under %s',
    (_label, steps) => {
      const laterGraze = hazard('later-vertical-graze', 100, 110, 975, 985);
      const earlierLethal = hazard('earlier-lethal', 60, 70, 1021.2, 1031.2);

      for (const hazards of [
        [laterGraze, earlierLethal],
        [earlierLethal, laterGraze],
      ] as const) {
        const state = runPartitioned(steps, hazards, MOVING_START);
        expect(state.phase).toBe('dead');
        expect(state.graze?.pendingOccurrenceIds ?? []).toHaveLength(0);
        expect(state.finalResult?.grazeCount).toBe(0);
      }
    },
  );

  it.each(TERMINAL_SCHEDULES)(
    'retains a genuinely earlier completed Graze before a later lethal contact under %s',
    (_label, steps) => {
      const earlierGraze = hazard('earlier-vertical-graze', 96, 106, 966, 976);
      const laterLethal = hazard('later-lethal', 60, 70, 1021.2, 1031.2);
      const state = runPartitioned(steps, [earlierGraze, laterLethal], MOVING_START);

      expect(state.phase).toBe('dead');
      expect(state.finalResult?.grazeCount).toBe(1);
    },
  );

  it.each(LATER_VERTICAL_LETHAL_SCHEDULES)(
    'retains a Graze when lethal horizontal opportunity starts first but vertical contact is later under %s',
    (_label, steps) => {
      const earlierGraze = hazard('earlier-graze-late-lethal', 96, 106, 966, 976);
      const laterVerticalLethal = hazard('later-vertical-lethal', 95, 105, 1019, 1029);

      for (const hazards of [
        [earlierGraze, laterVerticalLethal],
        [laterVerticalLethal, earlierGraze],
      ] as const) {
        const state = runPartitioned(steps, hazards, MOVING_START);
        expect(state.phase).toBe('dead');
        expect(state.finalResult?.grazeCount).toBe(1);
      }
    },
  );

  it('freezes Graze after death and resets it with a fresh run', () => {
    const grazed = stepPrototypeRun(START, 1, context([hazard('graze', 25, 30)])).state;
    const dead = stepPrototypeRun(grazed, 1, context([hazard('death', 20, 30, 100, 110)])).state;
    const repeated = stepPrototypeRun(dead, 10, context([hazard('late', 25, 30, 0, 1000)])).state;

    expect(repeated).toBe(dead);
    expect(repeated.finalResult?.grazeCount).toBe(1);
    expect(createPrototypeRunState(BOUNDS).graze).toBeUndefined();
  });

  it.each([30, 60, 90, 120, 144])('keeps one Graze across %i Hz partitions', (hz) => {
    const step = 1 / hz;
    const state = runPartitioned(
      Array.from({ length: hz }, () => step),
      [hazard('partitioned', 25, 30)],
    );
    expect(state.graze?.count).toBe(1);
  });

  it.each([30, 60, 90, 120, 144])(
    'keeps later Graze suppressed when an earlier lethal contact ends the run at %i Hz',
    (hz) => {
      const step = 1 / hz;
      const state = runPartitioned(
        Array.from({ length: hz }, () => step),
        [hazard('lethal', 20, 30, 20, 30), hazard('later-graze', -30, -25, 70, 80)],
      );
      expect(state.phase).toBe('dead');
      expect(state.finalResult?.grazeCount).toBe(0);
    },
  );

  it.each([30, 60, 90, 120, 144])(
    'retains an earlier completed Graze before a later lethal contact at %i Hz',
    (hz) => {
      const step = 1 / hz;
      const state = runPartitioned(
        Array.from({ length: Math.ceil(1.5 * hz) }, () => step),
        [hazard('early-graze', -30, -25, 20, 30), hazard('lethal', 20, 30, 100, 110)],
      );
      expect(state.phase).toBe('dead');
      expect(state.finalResult?.grazeCount).toBe(1);
    },
  );

  it('keeps one Graze under deterministic jitter partitions', () => {
    const state = runPartitioned(
      [0.07, 0.11, 0.03, 0.19, 0.08, 0.17, 0.05, 0.13, 0.09, 0.08],
      [hazard('jitter', 25, 30)],
    );
    expect(state.graze?.count).toBe(1);
  });

  it('keeps terminal ordering stable under deterministic jitter partitions', () => {
    const steps = [0.07, 0.11, 0.03, 0.19, 0.08, 0.17, 0.05, 0.13, 0.09, 0.08];
    const laterGraze = runPartitioned(steps, [
      hazard('lethal', 20, 30, 20, 30),
      hazard('later-graze', -30, -25, 70, 80),
    ]);
    expect(laterGraze.phase).toBe('dead');
    expect(laterGraze.finalResult?.grazeCount).toBe(0);

    const earlyGraze = runPartitioned(
      [...steps, 0.2, 0.2, 0.1],
      [hazard('early-graze', -30, -25, 20, 30), hazard('lethal', 20, 30, 100, 110)],
    );
    expect(earlyGraze.phase).toBe('dead');
    expect(earlyGraze.finalResult?.grazeCount).toBe(1);
  });

  it('qualifies and awards Graze on independently moving hazards using relative velocity', () => {
    // Hazard moves right-to-left at 500 px/s while run scrolls at 100 px/s (combined relative speed = 600 px/s).
    // It starts at left=100, right=110. Graze extents are [-26, 26], so outer horizontal window is
    // [74, 136]. At 600 px/s, the window completely clears in 136 / 600 = 0.2267 s.
    const fastHazard = hazard('fast-missile', 25, 30, 100, 110, -500);
    const stepResult = stepPrototypeRun(START, 0.3, context([fastHazard]));

    expect(stepResult.enteredDead).toBe(false);
    expect(stepResult.state.graze?.count).toBe(1);
    expect(stepResult.state.graze?.pendingOccurrenceIds).toHaveLength(0);

    // If the player dies on a later obstacle, this completed Graze must not be discarded.
    const deadResult = stepPrototypeRun(
      stepResult.state,
      0.5,
      context([
        hazard(
          'lethal',
          10,
          15,
          stepResult.state.motion.distance + 10,
          stepResult.state.motion.distance + 20,
        ),
      ]),
    );
    expect(deadResult.enteredDead).toBe(true);
    expect(deadResult.state.finalResult?.grazeCount).toBe(1);
  });
});
