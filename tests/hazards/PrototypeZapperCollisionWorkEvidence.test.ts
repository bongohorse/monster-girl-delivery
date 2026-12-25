import { describe, expect, it } from 'vitest';
import {
  PROTOTYPE_ZAPPER_LENGTHS,
  PROTOTYPE_ZAPPER_ROTATION_SPEEDS,
} from '../../src/hazards/PrototypeZapperHazard';
import {
  createPrototypeZapperCollisionWorkCounters,
  evaluateZapperContactsDuringStep,
  PROTOTYPE_PLAYER_COLLISION_EXTENTS,
  type PrototypeZapperCollisionWorkCounters,
} from '../../src/systems/HazardCollision';
import {
  EMPTY_PROTOTYPE_GRAZE_RUN_STATE,
  evaluatePrototypeGrazeStep,
} from '../../src/systems/PrototypeGraze';
import { type FrameSchedule, STANDARD_FRAME_SCHEDULES } from '../support/FramePartitionHarness';
import { createStraightTrajectory, createZapperHazard } from '../support/HazardContacts';

const createZapper = (
  rotating: boolean,
  centerX = 0,
  speedDegreesPerSecond: number = PROTOTYPE_ZAPPER_ROTATION_SPEEDS.fast,
) =>
  createZapperHazard({
    centerX,
    centerY: 0,
    length: PROTOTYPE_ZAPPER_LENGTHS.long,
    ...(rotating ? { rotation: { direction: 'clockwise', speedDegreesPerSecond } as const } : {}),
  });

const measure = (options: {
  counters?: PrototypeZapperCollisionWorkCounters;
  distance?: number;
  elapsedSeconds: number;
  hazard: ReturnType<typeof createZapper>;
  includeGraze?: boolean;
  positionY: number;
  scrollSpeed?: number;
  simulationSeconds?: number;
  velocityY?: number;
}) => {
  const counters = options.counters ?? createPrototypeZapperCollisionWorkCounters();
  const contacts = evaluateZapperContactsDuringStep(
    { distance: options.distance ?? 0, simulationSeconds: options.simulationSeconds ?? 0 },
    createStraightTrajectory(options.positionY, options.elapsedSeconds, options.velocityY),
    options.elapsedSeconds,
    { baseScrollSpeed: options.scrollSpeed ?? 0 },
    options.hazard,
    PROTOTYPE_PLAYER_COLLISION_EXTENTS,
    options.includeGraze ?? false,
    counters,
  );
  return { contacts, counters };
};

const collectOneSecondPartitionedWork = (
  schedule: Readonly<FrameSchedule>,
  rotating: boolean,
): PrototypeZapperCollisionWorkCounters => {
  const hazard = createZapper(rotating, 0, PROTOTYPE_ZAPPER_ROTATION_SPEEDS.slow);
  const counters = createPrototypeZapperCollisionWorkCounters();
  let simulationSeconds = 0;
  let stepIndex = 0;

  while (simulationSeconds < 1 - 1e-12) {
    const elapsedSeconds = Math.min(
      schedule.getNextDelta(simulationSeconds, stepIndex),
      1 - simulationSeconds,
    );
    stepIndex += 1;
    const { contacts } = measure({
      counters,
      elapsedSeconds,
      hazard,
      positionY: rotating ? 60 : 39,
      simulationSeconds,
    });
    expect(contacts.coreHit).toBe(false);
    simulationSeconds += elapsedSeconds;
  }

  return counters;
};

describe('M5 Zapper collision work evidence', () => {
  it('pins the 1/720-second lattice cost for one 100 ms pass', () => {
    const standing = measure({ elapsedSeconds: 0.1, hazard: createZapper(false), positionY: 39 });
    const rotating = measure({ elapsedSeconds: 0.1, hazard: createZapper(true), positionY: 39 });

    expect(standing.contacts.coreHit).toBe(false);
    expect(standing.counters).toMatchObject({
      candidateSampleCount: 0,
      evaluatedSampleCount: 0,
      geometryResolutionCount: 1,
      primaryNarrowphaseCheckCount: 1,
    });
    expect(rotating.contacts.coreHit).toBe(false);
    expect(rotating.counters).toMatchObject({
      candidateSampleCount: 73,
      evaluatedSampleCount: 73,
      geometryResolutionCount: 73,
      primaryNarrowphaseCheckCount: 73,
    });
  });

  it('uses one exact swept-box check for level flight past a standing Zapper', () => {
    const { contacts, counters } = measure({
      distance: -120,
      elapsedSeconds: 1,
      hazard: createZapper(false),
      positionY: 0,
      scrollSpeed: 350,
    });

    expect(contacts.coreHit).toBe(true);
    expect(counters).toMatchObject({
      broadphaseRejectedCallCount: 0,
      candidateSampleCount: 0,
      collisionCallCount: 1,
      evaluatedSampleCount: 0,
      geometryResolutionCount: 1,
      primaryNarrowphaseCheckCount: 1,
    });
  });

  it('samples climbing and falling flight past a standing Zapper but poses it once', () => {
    const { counters } = measure({
      distance: -70,
      elapsedSeconds: 0.1,
      hazard: createZapper(false),
      positionY: 39,
      scrollSpeed: 350,
      velocityY: 20,
    });

    expect(counters.collisionCallCount).toBe(1);
    expect(counters.candidateSampleCount).toBeGreaterThan(1);
    expect(counters.evaluatedSampleCount).toBeGreaterThan(1);
    expect(counters.geometryResolutionCount).toBe(1);
  });

  it('stops the expensive sample work at the first core hit', () => {
    const { contacts, counters } = measure({
      elapsedSeconds: 0.1,
      hazard: createZapper(true),
      positionY: 0,
    });

    expect(contacts.coreHit).toBe(true);
    expect(counters).toMatchObject({
      broadphaseRejectedCallCount: 0,
      candidateSampleCount: 73,
      collisionCallCount: 1,
      evaluatedSampleCount: 1,
      geometryResolutionCount: 1,
      primaryNarrowphaseCheckCount: 1,
      secondaryNarrowphaseCheckCount: 0,
    });
  });

  it('rejects a rotating Zapper when the active angle arc cannot reach the player', () => {
    const { contacts, counters } = measure({
      elapsedSeconds: 0.01,
      hazard: createZapper(true),
      positionY: 100,
    });

    expect(contacts.coreHit).toBe(false);
    expect(counters).toMatchObject({
      broadphaseRejectedCallCount: 1,
      candidateSampleCount: 0,
      collisionCallCount: 1,
      evaluatedSampleCount: 0,
      geometryResolutionCount: 0,
      primaryNarrowphaseCheckCount: 0,
    });
  });

  it('rejects the same arc when the run looks for a near miss as well', () => {
    const counters = createPrototypeZapperCollisionWorkCounters();

    evaluatePrototypeGrazeStep(
      EMPTY_PROTOTYPE_GRAZE_RUN_STATE,
      { distance: 0, simulationSeconds: 0 },
      createStraightTrajectory(100, 0.01),
      0.01,
      { baseScrollSpeed: 0 },
      [createZapper(true)],
      counters,
    );

    expect(counters).toMatchObject({
      broadphaseRejectedCallCount: 1,
      collisionCallCount: 1,
      evaluatedSampleCount: 0,
    });
  });

  it('samples a rotating Zapper when the active angle arc can reach the player', () => {
    const { contacts, counters } = measure({
      elapsedSeconds: 1,
      hazard: createZapper(true),
      positionY: 100,
    });

    expect(contacts.coreHit).toBe(true);
    expect(counters.broadphaseRejectedCallCount).toBe(0);
    expect(counters.candidateSampleCount).toBeGreaterThan(1);
    expect(counters.evaluatedSampleCount).toBeGreaterThan(0);
    expect(counters.geometryResolutionCount).toBe(counters.evaluatedSampleCount);
  });

  it('pins the dual time + 0.5px distance lattice cost at normal scroll speed', () => {
    const { contacts, counters } = measure({
      elapsedSeconds: 0.1,
      hazard: createZapper(true, 17.5),
      positionY: 47,
      scrollSpeed: 350,
    });

    expect(contacts.coreHit).toBe(false);
    expect(counters).toMatchObject({
      broadphaseRejectedCallCount: 0,
      candidateSampleCount: 142,
      collisionCallCount: 1,
      evaluatedSampleCount: 142,
      geometryResolutionCount: 142,
      primaryNarrowphaseCheckCount: 142,
    });
  });

  it('checks core and near miss without a second geometry pass', () => {
    const { contacts, counters } = measure({
      elapsedSeconds: 0.1,
      hazard: createZapper(true),
      includeGraze: true,
      positionY: 47,
    });

    expect(contacts).toEqual({ coreHit: false, grazeHit: false });
    expect(counters).toMatchObject({
      candidateSampleCount: 73,
      evaluatedSampleCount: 73,
      geometryResolutionCount: 73,
      primaryNarrowphaseCheckCount: 73,
      secondaryNarrowphaseCheckCount: 73,
    });
  });

  it('records the one-second rotating workload across the #143 frame schedules', () => {
    const expectedCandidateSamples = {
      '30hz': 491,
      '60hz': 516,
      '90hz': 559,
      '120hz': 590,
      '144hz': 623,
      jittered: 519,
    } as const;

    for (const [name, schedule] of Object.entries(STANDARD_FRAME_SCHEDULES)) {
      const counters = collectOneSecondPartitionedWork(schedule, true);
      expect(counters.candidateSampleCount).toBe(
        expectedCandidateSamples[name as keyof typeof expectedCandidateSamples],
      );
      expect(counters.evaluatedSampleCount).toBe(counters.candidateSampleCount);
      expect(counters.geometryResolutionCount).toBe(counters.evaluatedSampleCount);
      expect(counters.primaryNarrowphaseCheckCount).toBe(counters.evaluatedSampleCount);
      expect(counters.secondaryNarrowphaseCheckCount).toBe(0);
    }
  });

  it('needs one check per frame for a standing Zapper', () => {
    const counters = collectOneSecondPartitionedWork(STANDARD_FRAME_SCHEDULES['60hz'], false);

    expect(counters.candidateSampleCount).toBe(0);
    expect(counters.evaluatedSampleCount).toBe(0);
    expect(counters.geometryResolutionCount).toBe(60);
    expect(counters.primaryNarrowphaseCheckCount).toBe(60);
  });
});
