import { describe, expect, it } from 'vitest';
import { calculateDifficulty } from '../../src/difficulty/DifficultySystem';
import { PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS } from '../../src/generation/PatternValidator';
import {
  getHazardSweptHitbox,
  isLaserHazardBehavior,
  isTelegraphedHazardBehavior,
} from '../../src/hazards/HazardArchetype';
import { PROTOTYPE_PLAYER_COLLISION_EXTENTS } from '../../src/systems/HazardCollision';
import {
  createFixedRateSchedule,
  STANDARD_FRAME_SCHEDULES,
} from '../support/FramePartitionHarness';
import { flyLiveCourse, type LiveCourse } from '../support/LiveCourseHarness';

/** From here on a beam fires while the courier is already inside one of the next encounters. */
const LATE_RUN_DISTANCE = 58_200;

interface TightSpot {
  readonly distance: number;
  readonly hazards: ReadonlyArray<string>;
  readonly required: number;
  readonly room: number;
}

/** Walks along every beam that is on and collects the places where too little height stays free. */
const findTightSpots = ({ beams, encounters }: Readonly<LiveCourse>): ReadonlyArray<TightSpot> => {
  const { left, right } = PROTOTYPE_PLAYER_COLLISION_EXTENTS;
  const { playableBottom, playableTop } = PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS;
  const allWalls = [
    ...beams.map(({ from, spawn, to }) => ({ from, spawn, to })),
    ...encounters
      .flatMap(({ spawns }) => spawns)
      .filter(({ behavior }) => !isTelegraphedHazardBehavior(behavior))
      .map((spawn) => {
        const swept = getHazardSweptHitbox(spawn);
        return { from: swept.left - right, spawn, to: swept.right + left };
      }),
  ];
  return beams.flatMap((beam) => {
    const spots: Array<TightSpot> = [];
    const walls = allWalls.filter(({ from, to }) => from < beam.to && beam.from < to);
    const required = calculateDifficulty(beam.from).minimumVerticalCorridor;
    for (let distance = beam.from + 0.5; distance < beam.to; distance += 4) {
      const here = walls.filter(({ from, to }) => from < distance && distance < to);
      const boxes = here
        .map(({ spawn }) => getHazardSweptHitbox(spawn))
        .sort((first, second) => first.top - second.top);
      let room = 0;
      let free = playableTop;
      for (const { bottom, top } of boxes) {
        room = Math.max(room, top - free);
        free = Math.max(free, bottom);
      }
      room = Math.max(room, playableBottom - free);
      if (room < required) {
        const hazards = here.map(({ spawn }) => `${spawn.patternId}/${spawn.entryId}`);
        spots.push({ distance: Math.round(distance), hazards, required, room });
      }
    }
    return spots.slice(0, 1);
  });
};

describe('course of a live run', () => {
  // Admitted wherever the frame happened to end, these seeds took another turn after a few encounters.
  it.each([39_595, 55_433, 71_271])('is the same at every frame rate for seed %s', (seed) => {
    const fly = (schedule = createFixedRateSchedule('20hz', 20)) => {
      const { beams, blinks, encounters } = flyLiveCourse(seed, 12_000, schedule);
      return {
        beams: beams.map(({ from, spawn, to }) => ({
          from: from.toFixed(3),
          id: `${spawn.patternId}/${spawn.entryId}`,
          to: to.toFixed(3),
        })),
        blinks: blinks.map(({ at, patternId }) => ({ at: at.toFixed(3), patternId })),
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

  // Each of these late beams used to close the way through the encounter it fired into.
  it.each([
    [1076, 97_000],
    [7023, 92_000],
    [46, 97_500],
    [4, 119_000],
    [24, 151_000],
    [54, 151_000],
  ])('leaves a way through under every beam for seed %s', (seed, distance) => {
    expect(findTightSpots(flyLiveCourse(seed, distance))).toEqual([]);
  });

  it('keeps firing beams into late encounters, and always with a way through', {
    timeout: 30_000,
  }, () => {
    let lateEncounters = 0;
    let lateLaserEncounters = 0;
    let beamsInsideOthers = 0;
    for (const seed of [101, 102, 103, 104, 105, 106]) {
      const course = flyLiveCourse(seed, 160_000);
      const late = course.encounters.filter(
        ({ startDistance }) => startDistance > LATE_RUN_DISTANCE,
      );
      const withLaser = late.filter(({ spawns }) =>
        spawns.some(({ behavior }) => isLaserHazardBehavior(behavior)),
      );
      lateEncounters += late.length;
      lateLaserEncounters += withLaser.length;
      beamsInsideOthers += course.beams.filter(({ from, spawn, to }) =>
        course.encounters.some(
          ({ patternId, spawns }) =>
            patternId !== spawn.patternId &&
            spawns.some(
              ({ behavior, hitbox }) =>
                !isTelegraphedHazardBehavior(behavior) && hitbox.left < to && hitbox.right > from,
            ),
        ),
      ).length;

      expect(findTightSpots(course)).toEqual([]);
    }
    expect(lateLaserEncounters / lateEncounters).toBeGreaterThan(0.05);
    expect(beamsInsideOthers).toBeGreaterThan(10);
  });
});
