import { describe, expect, it } from 'vitest';
import { PROTOTYPE_WAVE_TUNING } from '../../src/config/DeliveryTuning';
import { PROTOTYPE_FLIGHT_TUNING_DEFAULTS } from '../../src/config/FlightTuningConfig';
import type { LogicalCollectibleSpawnInstance } from '../../src/generation/GeneratedCollectibles';
import { calculatePacing } from '../../src/pacing/PacingSystem';
import {
  DRAGON_LANTERN_HALF_SIZE,
  EMPTY_DRAGON_MOUNT_RUN_STATE,
  getDragonLantern,
  PROTOTYPE_DRAGON_MOUNT_TUNING,
  splitMotionAtLantern,
} from '../../src/systems/DragonMount';
import {
  type LogicalHazard,
  PROTOTYPE_PLAYER_COLLISION_EXTENTS,
} from '../../src/systems/HazardCollision';
import {
  type PrototypeRunState,
  type PrototypeRunStepContext,
  stepPrototypeRun,
} from '../../src/systems/PrototypeRunSimulation';
import { createAirborneRunState } from '../support/AirborneRunState';
import { type FrameSchedule, STANDARD_FRAME_SCHEDULES } from '../support/FramePartitionHarness';

const BOUNDS = Object.freeze({ ceilingY: 28, floorY: 362 });
const SPEED = 300;
const LANTERN = getDragonLantern(0, BOUNDS);
const SCHEDULES = Object.values(STANDARD_FRAME_SCHEDULES);
const COARSEST_STEP = 1 / 30;

const context = (
  overrides: Partial<PrototypeRunStepContext> = {},
): Readonly<PrototypeRunStepContext> => ({
  flightBounds: BOUNDS,
  flightTuning: { gravity: 0, thrust: 0, maxFallVelocity: 0, maxRiseVelocity: 0 },
  hazards: [],
  mountsEnabled: true,
  runMotionTuning: { baseScrollSpeed: SPEED },
  thrustHeld: false,
  ...overrides,
});

const startAt = (
  distance: number,
  overrides: Partial<PrototypeRunState> = {},
): PrototypeRunState => ({
  ...createAirborneRunState(BOUNDS),
  motion: { distance, simulationSeconds: 0 },
  ...overrides,
});

const run = (
  start: Readonly<PrototypeRunState>,
  seconds: number,
  schedule: FrameSchedule,
  step: Readonly<PrototypeRunStepContext>,
): Readonly<PrototypeRunState> => {
  let state = start;
  let elapsed = 0;
  for (let index = 0; elapsed < seconds && state.phase === 'running'; index += 1) {
    const delta = Math.min(schedule.getNextDelta(elapsed, index), seconds - elapsed);
    state = stepPrototypeRun(state, delta, step).state;
    elapsed += delta;
  }
  return state;
};

const RIDING = Object.freeze({ ...EMPTY_DRAGON_MOUNT_RUN_STATE, riding: true });
/** A wall the courier cannot leave, starting 60 units after the start of the run. */
const LONG_WALL: Readonly<LogicalHazard> = Object.freeze({
  hitbox: { left: 60, right: 5_000, top: 0, bottom: 390 },
});

describe('dragon lanterns', () => {
  it('hang inside the calm stretch of a few waves only', () => {
    const { firstLanternWave, lanternWaveInterval } = PROTOTYPE_DRAGON_MOUNT_TUNING;
    expect(Math.floor(LANTERN.runDistance / PROTOTYPE_WAVE_TUNING.distance)).toBe(firstLanternWave);
    // The dragon stays an event: 4 km of the run between two of them.
    expect(lanternWaveInterval * PROTOTYPE_WAVE_TUNING.distance).toBeGreaterThan(40_000);
    let lantern = LANTERN;
    for (let index = 0; index < 20; index += 1) {
      const calm = calculatePacing(lantern.runDistance);
      expect(calm.intensity).toBe('breather');
      expect(lantern.runDistance - DRAGON_LANTERN_HALF_SIZE).toBeGreaterThan(
        calm.phaseStartDistance,
      );
      expect(lantern.runDistance + DRAGON_LANTERN_HALF_SIZE).toBeLessThan(calm.phaseEndDistance);

      const next = getDragonLantern(lantern.runDistance + 1, BOUNDS);
      expect(next.index).toBe(index + 1);
      expect(next.runDistance - lantern.runDistance).toBe(
        PROTOTYPE_WAVE_TUNING.distance * lanternWaveInterval,
      );
      lantern = next;
    }
  });

  it('keeps a passed lantern current for as long as the caller can still see it', () => {
    expect(getDragonLantern(LANTERN.runDistance + 200, BOUNDS, 260).index).toBe(0);
    expect(getDragonLantern(LANTERN.runDistance + 300, BOUNDS, 260).index).toBe(1);
  });

  it.each(SCHEDULES)('calls the dragon on contact at $name', (schedule) => {
    const state = run(startAt(LANTERN.runDistance - 150), 1, schedule, context());
    expect(state.mount).toMatchObject({ riding: true, takenLanternIndex: 0 });
  });

  it.each([
    { distance: -150, positionY: 300, side: 'the front' },
    { distance: -46, positionY: 270, side: 'below' },
  ])('turns the flight around at the touch from $side, not with the next frame', (from) => {
    const seconds = 0.55;
    const rides = SCHEDULES.map((schedule) => {
      let state = startAt(LANTERN.runDistance + from.distance, {
        flight: { positionY: from.positionY, velocityY: 0 },
      });
      const flightTuning = PROTOTYPE_FLIGHT_TUNING_DEFAULTS;
      const step = context({ flightTuning, thrustHeld: true });
      for (let index = 0, elapsed = 0; elapsed < seconds; index += 1) {
        const durationSeconds = Math.min(schedule.getNextDelta(elapsed, index), seconds - elapsed);
        const startRunDistance = state.motion.distance;
        const frame = {
          durationSeconds,
          endRunDistance: startRunDistance + SPEED * durationSeconds,
          flightTuning,
          scrollSpeed: SPEED,
          startRunDistance,
        };
        for (const segment of splitMotionAtLantern([frame], () => state, true, BOUNDS)) {
          ({ state } = stepPrototypeRun(state, segment.durationSeconds, step));
          expect(state.motion.distance).toBeCloseTo(segment.endRunDistance, 6);
        }
        elapsed += durationSeconds;
      }
      return state;
    });
    const [first] = rides;
    expect(first?.mount?.riding).toBe(true);
    expect(first?.flight.positionY).toBeLessThan(BOUNDS.floorY);
    for (const { flight, mount } of rides) {
      expect(flight.positionY).toBeCloseTo(first?.flight.positionY ?? 0, 1);
      expect(mount?.breathEndsAtSeconds).toBeCloseTo(first?.mount?.breathEndsAtSeconds ?? 0, 4);
    }
  });

  it('ignores a lantern that is flown past', () => {
    const low = startAt(LANTERN.runDistance - 150, {
      flight: { positionY: BOUNDS.floorY, velocityY: 0 },
    });
    const state = run(low, 1, SCHEDULES[1] as FrameSchedule, context());
    expect(state.mount?.riding ?? false).toBe(false);
  });

  it('stays out of runs without mounts', () => {
    const state = run(
      startAt(LANTERN.runDistance - 150),
      1,
      SCHEDULES[1] as FrameSchedule,
      context({ mountsEnabled: false }),
    );
    expect(state.mount).toBeUndefined();
  });
});

describe('riding the dragon', () => {
  it.each(SCHEDULES)('survives exactly one hit plus the guard time at $name', (schedule) => {
    const { guardSeconds } = PROTOTYPE_DRAGON_MOUNT_TUNING;
    const contactSeconds = (60 - PROTOTYPE_PLAYER_COLLISION_EXTENTS.right) / SPEED;
    const wall = context({ hazards: [LONG_WALL] });

    const hit = run(startAt(0, { mount: RIDING }), contactSeconds + 0.1, schedule, wall);
    expect(hit).toMatchObject({ phase: 'running', mount: { riding: false } });

    const guarded = run(
      startAt(0, { mount: RIDING }),
      contactSeconds + guardSeconds - 0.01,
      schedule,
      wall,
    );
    expect(guarded.phase).toBe('running');

    // The guard ends with the step it falls into, so frame rates differ by at most two steps.
    const over = run(
      startAt(0, { mount: RIDING }),
      contactSeconds + guardSeconds + COARSEST_STEP * 2,
      schedule,
      wall,
    );
    expect(over.phase).toBe('dead');
  });

  it('keeps the parcel and the collected coins when the dragon takes the hit', () => {
    const delivery = { phase: 'carrying', completedCount: 2, routeId: 'delivery-3' } as const;
    const state = run(
      startAt(0, { delivery, mount: RIDING }),
      0.3,
      SCHEDULES[1] as FrameSchedule,
      context({ hazards: [LONG_WALL] }),
    );
    expect(state).toMatchObject({ phase: 'running', delivery, mount: { riding: false } });
  });

  it.each(SCHEDULES)('never counts the hazard that hit her as a near miss at $name', (schedule) => {
    const spike = {
      grazeOccurrenceId: 'spike',
      hitbox: { left: 60, right: 100, top: 175, bottom: 215 },
    };
    const passed = run(startAt(0, { mount: RIDING }), 0.7, schedule, context({ hazards: [spike] }));
    expect(passed).toMatchObject({ phase: 'running', mount: { riding: false } });
    expect(passed.graze?.count ?? 0).toBe(0);
  });

  it('takes along a parcel that it only brushes', () => {
    const deliveryRoute = {
      customerIndex: 0,
      id: 'delivery-1',
      pickup: { runDistance: 150, y: 90 },
      recipient: { runDistance: 3_000, y: 300 },
    };
    const step = context({ deliveryRoute });
    // Too far below the parcel to touch it herself.
    const flight = { positionY: 145, velocityY: 0 };
    for (const schedule of SCHEDULES) {
      const held = { ...step, thrustHeld: true };
      const start = startAt(120, { flight, mount: RIDING });
      expect(run(start, 0.2, schedule, held).delivery?.phase).toBe('carrying');
      expect(run(startAt(120, { flight }), 0.4, schedule, step).delivery?.phase).toBe('missed');
    }
  });

  it('pulls in coins that would otherwise be missed', () => {
    const coin: Readonly<LogicalCollectibleSpawnInstance> = {
      intent: 'safe-guide',
      pathId: 'route',
      pathPointIndex: 0,
      patternId: 'test',
      patternStartDistance: 0,
      runDistance: 150,
      value: 1,
      y: 195 - PROTOTYPE_PLAYER_COLLISION_EXTENTS.top - 40,
    };
    const step = context({ collectibles: [coin] });
    const schedule = SCHEDULES[1] as FrameSchedule;
    expect(run(startAt(0), 1, schedule, step).collectibles?.collectedCount ?? 0).toBe(0);
    expect(run(startAt(0, { mount: RIDING }), 1, schedule, step).collectibles).toMatchObject({
      collectedCount: 1,
      collectedValue: 1,
    });
  });
});
