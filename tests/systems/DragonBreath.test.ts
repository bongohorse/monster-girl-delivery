import { describe, expect, it } from 'vitest';
import { PROTOTYPE_FLIGHT_TUNING_DEFAULTS } from '../../src/config/FlightTuningConfig';
import { laser, spike, zapper } from '../../src/generation/EncounterParts';
import type { HazardPatternEntryDefinition } from '../../src/generation/HazardPattern';
import type { LogicalHazardSpawnInstance } from '../../src/generation/PatternSpawnScheduler';
import {
  createTimedZapperSimulationState,
  getCollisionHazardsForTimedZapperSimulation,
  getTimedZapperLifecycle,
  stepTimedZapperSimulation,
} from '../../src/hazards/TimedZapperSimulation';
import {
  DRAGON_FIRE_EXTENTS,
  isDragonBreathingFire,
  PROTOTYPE_DRAGON_BREATH_SECONDS,
  PROTOTYPE_DRAGON_RECHARGE_SECONDS,
  resolveFlightControl,
} from '../../src/systems/DragonBreath';
import { EMPTY_DRAGON_MOUNT_RUN_STATE } from '../../src/systems/DragonMount';
import type { LogicalHazard } from '../../src/systems/HazardCollision';
import { type PrototypeRunState, stepPrototypeRun } from '../../src/systems/PrototypeRunSimulation';
import { createAirborneRunState } from '../support/AirborneRunState';
import { type FrameSchedule, STANDARD_FRAME_SCHEDULES } from '../support/FramePartitionHarness';

const BOUNDS = Object.freeze({ ceilingY: 28, floorY: 362 });
const SPEED = 300;
const RIDING = Object.freeze({ ...EMPTY_DRAGON_MOUNT_RUN_STATE, riding: true });
const SCHEDULES = Object.values(STANDARD_FRAME_SCHEDULES);
const AT_60HZ = STANDARD_FRAME_SCHEDULES['60hz'] as FrameSchedule;

const place = (
  entry: Readonly<HazardPatternEntryDefinition>,
  left: number,
): Readonly<LogicalHazard> =>
  ({
    ...entry,
    hitbox: { ...entry.hitbox, left, right: left + entry.hitbox.right - entry.hitbox.left },
    runDistance: left,
  }) as unknown as LogicalHazard;

const ride = (
  seconds: number,
  isHeld: (elapsed: number) => boolean,
  {
    hazards = [] as ReadonlyArray<Readonly<LogicalHazard>>,
    mount = RIDING as PrototypeRunState['mount'],
    positionY = 100,
    schedule = AT_60HZ,
  } = {},
) => {
  let state: PrototypeRunState = {
    ...createAirborneRunState(BOUNDS),
    flight: { positionY, velocityY: 0 },
    motion: { distance: 0, simulationSeconds: 0 },
    mount,
  };
  let left = hazards;
  let fireSeconds = 0;
  const burnt: Readonly<LogicalHazard>[] = [];
  let elapsed = 0;
  for (let index = 0; elapsed < seconds - 1e-9; index += 1) {
    // Frames end exactly where the finger may change.
    const untilTenth = 0.1 - (elapsed % 0.1);
    const delta = Math.min(
      schedule.getNextDelta(elapsed, index),
      untilTenth > 1e-9 ? untilTenth : 0.1,
      seconds - elapsed,
    );
    const step = stepPrototypeRun(state, delta, {
      flightBounds: BOUNDS,
      flightTuning: PROTOTYPE_FLIGHT_TUNING_DEFAULTS,
      hazards: left,
      mountsEnabled: true,
      runMotionTuning: { baseScrollSpeed: SPEED },
      thrustHeld: isHeld(elapsed + 1e-9),
    });
    if (isDragonBreathingFire(step.state.mount, elapsed)) fireSeconds += delta;
    ({ state } = step);
    burnt.push(...step.burntHazards);
    left = left.filter((hazard) => !step.burntHazards.includes(hazard));
    elapsed += delta;
  }
  return { burnt, fireSeconds, state };
};

const released = () => false;
const held = () => true;

describe('dragon flight', () => {
  it('climbs on its own and dives while the screen is held', () => {
    expect(ride(1.6, released, { positionY: BOUNDS.floorY }).state.flight.positionY).toBe(
      BOUNDS.ceilingY,
    );
    expect(ride(0.8, held, { positionY: BOUNDS.ceilingY }).state.flight.positionY).toBe(
      BOUNDS.floorY,
    );
  });

  it('leaves her own flight alone', () => {
    const flightTuning = PROTOTYPE_FLIGHT_TUNING_DEFAULTS;
    expect(resolveFlightControl(undefined, true, flightTuning)).toEqual({
      flightTuning,
      thrustHeld: true,
    });
    expect(resolveFlightControl(EMPTY_DRAGON_MOUNT_RUN_STATE, false, flightTuning)).toEqual({
      flightTuning,
      thrustHeld: false,
    });
  });
});

describe('dragon fire', () => {
  it('lasts one breath per press, however long the finger stays down', () => {
    const breath = PROTOTYPE_DRAGON_BREATH_SECONDS;
    expect(ride(3, released).fireSeconds).toBe(0);
    expect(ride(3, held).fireSeconds).toBeCloseTo(breath, 1);
    expect(ride(4, (elapsed) => elapsed < 1 || elapsed >= 2).fireSeconds).toBeCloseTo(
      breath * 2,
      1,
    );
    expect(ride(3, held, { mount: EMPTY_DRAGON_MOUNT_RUN_STATE }).fireSeconds).toBe(0);
  });

  it.each(SCHEDULES)(
    'needs a moment to draw breath, even under fast tapping at $name',
    (schedule) => {
      const breath = PROTOTYPE_DRAGON_BREATH_SECONDS;
      const ready = breath + PROTOTYPE_DRAGON_RECHARGE_SECONDS;
      // Lets go for a tenth of a second, right after the first breath.
      const again = (elapsed: number) => elapsed < 0.8 || elapsed >= 0.9;
      expect(ride(ready - 0.1, again, { schedule }).fireSeconds).toBeCloseTo(breath, 1);
      // The finger that is already down lights the fire as soon as the dragon is ready.
      expect(ride(ready + breath + 0.2, again, { schedule }).fireSeconds).toBeCloseTo(
        breath * 2,
        1,
      );
    },
  );

  it.each(SCHEDULES)(
    'burns a mine in its way before the dragon reaches it at $name',
    (schedule) => {
      const mine = place(spike('mine', 0, 200), DRAGON_FIRE_EXTENTS.right + 60);
      const { burnt, state } = ride(1.5, held, { hazards: [mine], schedule });
      expect(burnt).toEqual([mine]);
      expect(state.mount?.riding).toBe(true);
    },
  );

  it('spares what is out of its reach', () => {
    const beside = place(spike('mine', 0, 60), 160);
    const beyond = place(spike('mine', 0, 340), DRAGON_FIRE_EXTENTS.right + SPEED);
    expect(ride(0.6, held, { hazards: [beside, beyond], positionY: 200 }).burnt).toEqual([]);
    expect(ride(0.5, released, { hazards: [place(spike('mine', 0, 120), 160)] }).burnt).toEqual([]);
  });

  it.each([
    ['off', 0.1],
    ['charge', 1.2],
    ['on', 2.4],
  ])('burns a blinking zapper that is %s', (phase, age) => {
    const bar = {
      ...place(zapper('bar', 0, 200, 0, 120, { timed: true }), 250),
      entryId: 'bar',
      patternEntryIndex: 0,
      patternId: 'test',
    } as unknown as LogicalHazardSpawnInstance;
    const aged = stepTimedZapperSimulation(createTimedZapperSimulationState(), [bar], age, 0);
    const timed = stepTimedZapperSimulation(aged, [bar], 1 / 60, 0);
    expect(getTimedZapperLifecycle(timed, bar)?.phase).toBe(phase);

    const { burntHazards } = stepPrototypeRun(
      {
        ...createAirborneRunState(BOUNDS),
        flight: { positionY: 180, velocityY: 0 },
        motion: { distance: 100, simulationSeconds: 5 },
        mount: RIDING,
      },
      1 / 60,
      {
        flightBounds: BOUNDS,
        flightTuning: PROTOTYPE_FLIGHT_TUNING_DEFAULTS,
        hazards: getCollisionHazardsForTimedZapperSimulation(timed, [bar]),
        mountsEnabled: true,
        runMotionTuning: { baseScrollSpeed: SPEED },
        thrustHeld: true,
      },
    );
    expect(burntHazards).toHaveLength(1);
  });

  it('burns zappers but never a beam of light', () => {
    const bar = place(zapper('bar', 0, 200, 0, 120), 250);
    const beam = place(laser('beam', 200), 250);
    expect(ride(0.4, held, { hazards: [bar, beam] }).burnt).toEqual([bar]);
  });
});
