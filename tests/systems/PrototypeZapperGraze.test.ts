import { describe, expect, it } from 'vitest';
import {
  PROTOTYPE_ZAPPER_LENGTHS,
  PROTOTYPE_ZAPPER_ROTATION_SPEEDS,
} from '../../src/hazards/PrototypeZapperHazard';
import {
  EMPTY_PROTOTYPE_GRAZE_RUN_STATE,
  evaluatePrototypeGrazeStep,
} from '../../src/systems/PrototypeGraze';
import { type RunMotionState, stepRunMotion } from '../../src/systems/RunMotionSimulation';
import { motionAt } from '../support/AirborneRunState';
import { type FrameSchedule, STANDARD_FRAME_SCHEDULES } from '../support/FramePartitionHarness';
import { createStraightTrajectory, createZapperHazard } from '../support/HazardContacts';

const createGrazeZapper = () =>
  createZapperHazard({ centerX: 600, centerY: 195, length: PROTOTYPE_ZAPPER_LENGTHS.medium });

const createRotatingGrazeZapper = () =>
  createZapperHazard({
    centerX: 0,
    centerY: 0,
    length: PROTOTYPE_ZAPPER_LENGTHS.long,
    rotation: {
      direction: 'clockwise',
      speedDegreesPerSecond: PROTOTYPE_ZAPPER_ROTATION_SPEEDS.slow,
    },
  });

const runGrazePass = (schedule: FrameSchedule) => {
  const zapper = createGrazeZapper();
  let graze = EMPTY_PROTOTYPE_GRAZE_RUN_STATE;
  let elapsed = 0;
  let distance = 0;
  let stepIndex = 0;
  let lethal = false;

  while (elapsed < 2.4) {
    const delta = Math.min(schedule.getNextDelta(elapsed, stepIndex), 2.4 - elapsed);
    stepIndex += 1;
    const trajectory = createStraightTrajectory(240, delta);
    const result = evaluatePrototypeGrazeStep(
      graze,
      motionAt(distance),
      trajectory,
      delta,
      { baseScrollSpeed: 350 },
      [zapper],
    );
    graze = result.state;
    lethal ||= result.lethalHazards.length > 0;
    distance += 350 * delta;
    elapsed += delta;
  }

  return { count: graze.count, lethal };
};

const runRotatingGrazePass = (schedule: FrameSchedule) => {
  const zapper = createRotatingGrazeZapper();
  let graze = EMPTY_PROTOTYPE_GRAZE_RUN_STATE;
  let elapsed = 0;
  let stepIndex = 0;
  let motion: RunMotionState = { distance: 40, simulationSeconds: 0 };
  let lethal = false;

  while (elapsed < 0.5) {
    const delta = Math.min(schedule.getNextDelta(elapsed, stepIndex), 0.5 - elapsed);
    stepIndex += 1;
    const trajectory = createStraightTrajectory(48, delta);
    const finalStep = elapsed + delta >= 0.5 - Number.EPSILON;
    const result = evaluatePrototypeGrazeStep(
      graze,
      motion,
      trajectory,
      delta,
      { baseScrollSpeed: 0 },
      [
        {
          ...zapper,
          collisionEndsAtIntervalEnd: finalStep,
          collisionInterval: { startSeconds: 0, endSeconds: delta },
        },
      ],
    );
    graze = result.state;
    lethal ||= result.lethalHazards.length > 0;
    motion = stepRunMotion(motion, delta, { baseScrollSpeed: 0 });
    elapsed += delta;
  }

  return { count: graze.count, lethal };
};

describe('M5 Zapper Graze', () => {
  it('awards at most one Graze for endpoint + beam + endpoint contact across frame schedules', () => {
    const results = Object.fromEntries(
      Object.entries(STANDARD_FRAME_SCHEDULES).map(([name, schedule]) => [
        name,
        runGrazePass(schedule),
      ]),
    );

    for (const result of Object.values(results)) {
      expect(result.lethal).toBe(false);
      expect(result.count).toBe(1);
    }
  });

  it('awards one non-lethal Graze for a rotating beam sweep across frame schedules', () => {
    const results = Object.fromEntries(
      Object.entries(STANDARD_FRAME_SCHEDULES).map(([name, schedule]) => [
        name,
        runRotatingGrazePass(schedule),
      ]),
    );

    for (const result of Object.values(results)) {
      expect(result.lethal).toBe(false);
      expect(result.count).toBe(1);
    }
  });
});
