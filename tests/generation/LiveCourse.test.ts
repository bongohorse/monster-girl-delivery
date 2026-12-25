import { describe, expect, it } from 'vitest';
import {
  createFixedRateSchedule,
  STANDARD_FRAME_SCHEDULES,
} from '../support/FramePartitionHarness';
import { flyLiveCourse } from '../support/LiveCourseHarness';

describe('course of a live run', () => {
  // Admitted wherever the frame happened to end, these seeds took another turn after a few encounters.
  it.each([39_595, 55_433, 71_271])('is the same at every frame rate for seed %s', (seed) => {
    const fly = (schedule = createFixedRateSchedule('20hz', 20)) => {
      const { beams, encounters } = flyLiveCourse(seed, 12_000, schedule);
      return {
        beams: beams.map(({ from, spawn, to }) => ({
          from: from.toFixed(3),
          id: `${spawn.patternId}/${spawn.entryId}`,
          to: to.toFixed(3),
        })),
        encounters: encounters.map(({ admittedAt, patternId, startDistance }) => ({
          admittedAt: admittedAt.toFixed(3),
          patternId,
          startDistance: startDistance.toFixed(3),
        })),
      };
    };
    const course = fly();

    expect(course.encounters.length).toBeGreaterThan(8);
    for (const name of ['60hz', 'jittered']) {
      expect(fly(STANDARD_FRAME_SCHEDULES[name])).toEqual(course);
    }
  });
});
