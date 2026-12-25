import { PROTOTYPE_FLIGHT_TUNING_DEFAULTS } from '../../src/config/FlightTuningConfig';
import { PROTOTYPE_RUN_MOTION_DEFAULTS } from '../../src/config/RunMotionConfig';
import { PROTOTYPE_PATTERN_REACHABILITY_CONTEXT } from '../../src/generation/FlightReachability';
import {
  advanceGeneratedHazardStream,
  createGeneratedHazardStream,
  type GeneratedHazardSpawnInstance,
  type GeneratedHazardStreamContext,
  planGeneratedHazardMotion,
} from '../../src/generation/GeneratedHazardStream';
import { PROTOTYPE_LIVE_ENCOUNTER_POLICY_CONFIG } from '../../src/generation/LiveEncounterPolicy';
import { LIVE_PROTECTED_INTERVALS } from '../../src/generation/LiveProtectedIntervals';
import type { SeedInput } from '../../src/generation/SeededPrng';
import { isLaserHazardBehavior } from '../../src/hazards/HazardArchetype';
import { isPrototypeZapperHazard } from '../../src/hazards/PrototypeZapperHazard';
import {
  createTelegraphedHazardSimulationState,
  stepTelegraphedHazardSimulation,
} from '../../src/hazards/TelegraphedHazardSimulation';
import {
  createTimedZapperSimulationState,
  getTimedZapperLifecycle,
  stepTimedZapperSimulation,
} from '../../src/hazards/TimedZapperSimulation';
import { createFixedRateSchedule, type FrameSchedule } from './FramePartitionHarness';
import { LIVE_HAZARD_CONTENT } from './LiveHazardContent';

/** Everything a normal run feeds into the stream. */
export const LIVE_STREAM_CONTEXT: Readonly<GeneratedHazardStreamContext> = Object.freeze({
  ...LIVE_HAZARD_CONTENT,
  baseFlightTuning: PROTOTYPE_FLIGHT_TUNING_DEFAULTS,
  policy: PROTOTYPE_LIVE_ENCOUNTER_POLICY_CONFIG,
  protectedIntervals: LIVE_PROTECTED_INTERVALS,
  reachability: PROTOTYPE_PATTERN_REACHABILITY_CONTEXT,
});

export interface LiveCourseEncounter {
  readonly admittedAt: number;
  readonly patternId: string;
  readonly spawns: Array<Readonly<GeneratedHazardSpawnInstance>>;
  readonly startDistance: number;
}

/** Where the courier is while a beam is on. */
export interface LiveCourseBeam {
  from: number;
  readonly spawn: Readonly<GeneratedHazardSpawnInstance>;
  to: number;
}

export interface LiveCourse {
  readonly beams: ReadonlyArray<Readonly<LiveCourseBeam>>;
  /** Where the courier is whenever a blinking Zapper lights up. */
  readonly blinks: ReadonlyArray<Readonly<{ at: number; patternId: string }>>;
  readonly encounters: ReadonlyArray<Readonly<LiveCourseEncounter>>;
}

const isBlinking = (spawn: Readonly<GeneratedHazardSpawnInstance>): boolean =>
  isPrototypeZapperHazard(spawn) && spawn.behavior.timing !== undefined;

/**
 * Drives the stream and the clocks of lasers and blinking Zappers frame by frame, in the order of the
 * Foundation scene, up to `distance`. Nobody flies, so no dragon changes the course.
 */
export const flyLiveCourse = (
  seed: SeedInput,
  distance: number,
  schedule: FrameSchedule = createFixedRateSchedule('20hz', 20),
): Readonly<LiveCourse> => {
  const encounters = new Map<number, LiveCourseEncounter>();
  const beams = new Map<Readonly<GeneratedHazardSpawnInstance>, LiveCourseBeam>();
  // Like the scene, keep a beam alive after the stream has dropped its encounter.
  let lasers: Array<Readonly<GeneratedHazardSpawnInstance>> = [];
  const blinks: Array<{ at: number; patternId: string }> = [];
  const note = (spawns: ReadonlyArray<Readonly<GeneratedHazardSpawnInstance>>): void => {
    for (const spawn of spawns) {
      const startDistance = spawn.patternStartDistance ?? Number.NaN;
      const encounter = encounters.get(startDistance) ?? {
        admittedAt: spawn.approachTiming.observedAtRunDistance,
        patternId: spawn.patternId,
        spawns: [],
        startDistance,
      };
      if (encounter.spawns.includes(spawn)) continue;
      encounter.spawns.push(spawn);
      encounters.set(startDistance, encounter);
      if (isLaserHazardBehavior(spawn.behavior)) lasers.push(spawn);
    }
  };

  const motion = PROTOTYPE_RUN_MOTION_DEFAULTS;
  let stream = createGeneratedHazardStream(seed, LIVE_STREAM_CONTEXT, motion);
  let telegraphed = createTelegraphedHazardSimulationState();
  let timed = createTimedZapperSimulationState();
  note(stream.spawns);
  for (let frame = 0, elapsed = 0; stream.runDistance < distance; frame += 1) {
    const delta = schedule.getNextDelta(elapsed, frame);
    elapsed += delta;
    const plan = planGeneratedHazardMotion(stream, LIVE_STREAM_CONTEXT, motion, delta);
    for (const { durationSeconds, scrollSpeed, startRunDistance } of plan.segments) {
      telegraphed = stepTelegraphedHazardSimulation(telegraphed, lasers, durationSeconds, {
        positionY: 195,
        runDistance: startRunDistance,
      });
      const blinking = stream.spawns.filter(isBlinking);
      const before = timed;
      timed = stepTimedZapperSimulation(before, blinking, durationSeconds, startRunDistance);
      for (const spawn of blinking) {
        const now = getTimedZapperLifecycle(timed, spawn);
        if (now?.phase !== 'on' || getTimedZapperLifecycle(before, spawn)?.phase === 'on') continue;
        const at = startRunDistance + (durationSeconds - now.elapsedPhaseSeconds) * scrollSpeed;
        blinks.push({ at, patternId: spawn.patternId });
      }
      for (const [index, { laserLethalIntervals }] of telegraphed.instances.entries()) {
        const spawn = lasers[index];
        for (const { endSeconds, startSeconds } of laserLethalIntervals) {
          if (!spawn) continue;
          const from = startRunDistance + startSeconds * scrollSpeed;
          const beam = beams.get(spawn) ?? { from, spawn, to: from };
          beam.to = startRunDistance + endSeconds * scrollSpeed;
          beams.set(spawn, beam);
        }
      }
      lasers = lasers.filter(
        (_, index) => telegraphed.instances[index]?.lifecycle.phase !== 'expired',
      );
    }
    stream = advanceGeneratedHazardStream(
      plan.stream,
      plan.endRunDistance,
      LIVE_STREAM_CONTEXT,
      motion,
    );
    note(stream.spawns);
  }
  return { beams: [...beams.values()], blinks, encounters: [...encounters.values()] };
};
