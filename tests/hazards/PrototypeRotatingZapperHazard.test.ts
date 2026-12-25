import { describe, expect, it } from 'vitest';
import {
  createPrototypeZapperBehavior,
  PROTOTYPE_ZAPPER_LENGTHS,
  PROTOTYPE_ZAPPER_ROTATION_SPEEDS,
  resolvePrototypeZapperAngleDegrees,
} from '../../src/hazards/PrototypeZapperHazard';
import {
  createPrototypeZapperCollisionWorkCounters,
  evaluateZapperContactsDuringStep,
  isPlayerCollidingWithHazardDuringStep,
  PROTOTYPE_PLAYER_COLLISION_EXTENTS,
  resetPrototypeZapperCollisionWorkCounters,
} from '../../src/systems/HazardCollision';
import { type RunMotionState, stepRunMotion } from '../../src/systems/RunMotionSimulation';
import { STANDARD_FRAME_SCHEDULES } from '../support/FramePartitionHarness';
import {
  createStraightTrajectory,
  createZapperHazard,
  isTouchingHazardNow,
} from '../support/HazardContacts';

const NO_SCROLL = Object.freeze({ baseScrollSpeed: 0 });
const EMPTY_WORK_COUNTERS = createPrototypeZapperCollisionWorkCounters();

const createRotatingZapper = () =>
  createZapperHazard({
    centerX: 600,
    centerY: 195,
    length: PROTOTYPE_ZAPPER_LENGTHS.long,
    rotation: {
      direction: 'clockwise',
      speedDegreesPerSecond: PROTOTYPE_ZAPPER_ROTATION_SPEEDS.fast,
    },
  });

const createShortZapper = (centerX: number, centerY: number) =>
  createZapperHazard({ centerX, centerY, length: PROTOTYPE_ZAPPER_LENGTHS.short });

describe('M5 rotating Zapper', () => {
  it('resolves clockwise/counterclockwise angles from data-driven 30/60/90 degree presets', () => {
    for (const speed of Object.values(PROTOTYPE_ZAPPER_ROTATION_SPEEDS)) {
      const clockwise = createPrototypeZapperBehavior(15, PROTOTYPE_ZAPPER_LENGTHS.short, {
        direction: 'clockwise',
        speedDegreesPerSecond: speed,
      });
      const counterclockwise = createPrototypeZapperBehavior(15, PROTOTYPE_ZAPPER_LENGTHS.short, {
        direction: 'counterclockwise',
        speedDegreesPerSecond: speed,
      });

      expect(resolvePrototypeZapperAngleDegrees(clockwise, 1)).toBe(15 + speed);
      expect(resolvePrototypeZapperAngleDegrees(counterclockwise, 1)).toBe(
        (((15 - speed) % 360) + 360) % 360,
      );
    }
  });

  it('detects a mid-step angular sweep hit that neither endpoint pose contains', () => {
    const hazard = createRotatingZapper();
    const initialRunState = { distance: 660, simulationSeconds: 0 };
    const player = { positionY: 255 };

    expect(isTouchingHazardNow(initialRunState, player, hazard)).toBe(false);
    expect(isTouchingHazardNow({ distance: 660, simulationSeconds: 1 }, player, hazard)).toBe(
      false,
    );

    expect(
      isPlayerCollidingWithHazardDuringStep(
        initialRunState,
        createStraightTrajectory(255, 1),
        1,
        NO_SCROLL,
        hazard,
      ),
    ).toBe(true);
  });

  it('counts one vertically unreachable Zapper as rejected, without sample or geometry work', () => {
    const counters = createPrototypeZapperCollisionWorkCounters();

    expect(
      isPlayerCollidingWithHazardDuringStep(
        { distance: 0, simulationSeconds: 0 },
        createStraightTrajectory(500, 0.1),
        0.1,
        NO_SCROLL,
        createShortZapper(0, 0),
        undefined,
        counters,
      ),
    ).toBe(false);
    expect(counters).toEqual({
      ...EMPTY_WORK_COUNTERS,
      broadphaseRejectedCallCount: 1,
      collisionCallCount: 1,
    });
  });

  it('counts one horizontally far rotating Zapper as rejected and can reset the counters', () => {
    const counters = createPrototypeZapperCollisionWorkCounters();

    expect(
      isPlayerCollidingWithHazardDuringStep(
        { distance: 0, simulationSeconds: 0 },
        createStraightTrajectory(195, 1),
        1,
        NO_SCROLL,
        createRotatingZapper(),
        undefined,
        counters,
      ),
    ).toBe(false);
    expect(counters).toEqual({
      ...EMPTY_WORK_COUNTERS,
      broadphaseRejectedCallCount: 1,
      collisionCallCount: 1,
    });

    resetPrototypeZapperCollisionWorkCounters(counters);
    expect(counters).toEqual(EMPTY_WORK_COUNTERS);
  });

  it('keeps an internal quadratic flight extremum inside the vertical broadphase', () => {
    const trajectory = Object.freeze({
      finalState: Object.freeze({ positionY: 100, velocityY: 320 }),
      segments: Object.freeze([
        Object.freeze({
          accelerationY: 640,
          endSeconds: 1,
          positionY: 100,
          startSeconds: 0,
          velocityY: -320,
        }),
      ]),
    });

    expect(
      isPlayerCollidingWithHazardDuringStep(
        { distance: 0, simulationSeconds: 0 },
        trajectory,
        1,
        NO_SCROLL,
        createShortZapper(0, 0),
      ),
    ).toBe(true);
  });

  it('reports actual static core + Graze work from one shared pass', () => {
    const counters = createPrototypeZapperCollisionWorkCounters();

    expect(
      evaluateZapperContactsDuringStep(
        { distance: 0, simulationSeconds: 0 },
        createStraightTrajectory(47, 0.1),
        0.1,
        NO_SCROLL,
        createShortZapper(0, 0),
        PROTOTYPE_PLAYER_COLLISION_EXTENTS,
        true,
        counters,
      ),
    ).toEqual({ coreHit: false, grazeHit: false });

    expect(counters).toEqual({
      ...EMPTY_WORK_COUNTERS,
      collisionCallCount: 1,
      geometryResolutionCount: 1,
      primaryNarrowphaseCheckCount: 1,
      secondaryNarrowphaseCheckCount: 1,
    });
  });

  it('finds a near miss beside the nodes that the lethal core does not reach', () => {
    const evaluate = (includeGraze: boolean) =>
      evaluateZapperContactsDuringStep(
        { distance: 80, simulationSeconds: 0 },
        createStraightTrajectory(195, 0.1),
        0.1,
        NO_SCROLL,
        createShortZapper(0, 195),
        PROTOTYPE_PLAYER_COLLISION_EXTENTS,
        includeGraze,
      );

    expect(evaluate(false)).toEqual({ coreHit: false, grazeHit: false });
    expect(evaluate(true)).toEqual({ coreHit: false, grazeHit: true });
  });

  it('does not let generic horizontalVelocity metadata change current Zapper motion semantics', () => {
    expect(
      isPlayerCollidingWithHazardDuringStep(
        { distance: 0, simulationSeconds: 0 },
        createStraightTrajectory(195, 1),
        1,
        { baseScrollSpeed: 100 },
        { ...createShortZapper(100, 195), horizontalVelocity: 100 },
      ),
    ).toBe(true);
  });

  it('lets a later rotating core hit override an earlier Graze-only sample', () => {
    const hazard = createZapperHazard({
      centerX: 0,
      centerY: 0,
      length: PROTOTYPE_ZAPPER_LENGTHS.long,
      rotation: {
        direction: 'clockwise',
        speedDegreesPerSecond: PROTOTYPE_ZAPPER_ROTATION_SPEEDS.slow,
      },
    });
    const evaluate = (elapsedSeconds: number) =>
      evaluateZapperContactsDuringStep(
        { distance: 40, simulationSeconds: 0 },
        createStraightTrajectory(35, elapsedSeconds),
        elapsedSeconds,
        NO_SCROLL,
        hazard,
        PROTOTYPE_PLAYER_COLLISION_EXTENTS,
        true,
      );

    expect(evaluate(1e-9)).toEqual({ coreHit: false, grazeHit: true });
    expect(evaluate(1)).toEqual({ coreHit: true, grazeHit: false });
  });

  it('follows the flight across several segments of one step', () => {
    const hang = { accelerationY: 0, positionY: 255, velocityY: 0 };

    expect(
      isPlayerCollidingWithHazardDuringStep(
        { distance: 660, simulationSeconds: 0 },
        {
          finalState: { positionY: 255, velocityY: 0 },
          segments: [
            { ...hang, endSeconds: 0.1, positionY: 235, startSeconds: 0, velocityY: 200 },
            { ...hang, endSeconds: 1, startSeconds: 0.1 },
          ],
        },
        1,
        NO_SCROLL,
        createRotatingZapper(),
      ),
    ).toBe(true);
  });

  it('reports the same angular sweep collision across standard frame partitions', () => {
    const hazard = createRotatingZapper();
    const results: Record<string, boolean> = {};

    for (const [name, schedule] of Object.entries(STANDARD_FRAME_SCHEDULES)) {
      let elapsed = 0;
      let stepIndex = 0;
      let runState: RunMotionState = { distance: 660, simulationSeconds: 0 };
      let collided = false;

      while (elapsed < 1 && !collided) {
        const delta = Math.min(schedule.getNextDelta(elapsed, stepIndex), 1 - elapsed);
        stepIndex += 1;
        collided = isPlayerCollidingWithHazardDuringStep(
          runState,
          createStraightTrajectory(255, delta),
          delta,
          NO_SCROLL,
          hazard,
        );
        runState = stepRunMotion(runState, delta, NO_SCROLL);
        elapsed += delta;
      }

      results[name] = collided;
    }

    expect(new Set(Object.values(results))).toEqual(new Set([true]));
  });
});
