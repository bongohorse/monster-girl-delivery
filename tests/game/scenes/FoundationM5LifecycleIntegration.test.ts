import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getPrototypePlayerX,
  PROTOTYPE_LOGICAL_FLIGHT_BOUNDS,
} from '../../../src/game/PrototypeFlightLayout';
import {
  getLogicalCollectibleSpawnIdentity,
  type LogicalCollectibleSpawnInstance,
} from '../../../src/generation/GeneratedCollectibles';
import type { GeneratedHazardSpawnInstance } from '../../../src/generation/GeneratedHazardStream';
import { evaluateHazardApproachTiming } from '../../../src/generation/HazardApproachTiming';
import { PROTOTYPE_MISSILE_PATTERN } from '../../../src/generation/PrototypeHazardPatternFixtures';
import { resolvePrototypeMissileTravelHitbox } from '../../../src/hazards/PrototypeMissileHazard';
import {
  createTelegraphedHazardSimulationState,
  getPrototypeMissileLaunchRelativeLeft,
  getTelegraphedHazardLifecycle,
  stepTelegraphedHazardSimulation,
} from '../../../src/hazards/TelegraphedHazardSimulation';
import {
  DRAGON_FIRE_EXTENTS,
  PROTOTYPE_DRAGON_FLIGHT_TUNING,
} from '../../../src/systems/DragonBreath';
import {
  DRAGON_LANTERN_HALF_SIZE,
  EMPTY_DRAGON_MOUNT_RUN_STATE,
  getDragonLantern,
} from '../../../src/systems/DragonMount';
import {
  type LogicalHitbox,
  PROTOTYPE_PLAYER_COLLISION_EXTENTS,
} from '../../../src/systems/HazardCollision';
import { EMPTY_PROTOTYPE_COLLECTIBLE_RUN_STATE } from '../../../src/systems/PrototypeCollectibles';
import { PROTOTYPE_FAIL_STATE_DURATION_SECONDS } from '../../../src/systems/PrototypeDeathRetryFlow';
import { EMPTY_PROTOTYPE_GRAZE_RUN_STATE } from '../../../src/systems/PrototypeGraze';
import { stepVerticalFlight } from '../../../src/systems/VerticalFlightSimulation';
import { createRunState } from '../../support/AirborneRunState';
import { createFoundation, type FoundationHarness } from '../../support/FoundationHarness';
import { type FrameSchedule, STANDARD_FRAME_SCHEDULES } from '../../support/FramePartitionHarness';
import { PROTOTYPE_LINE_PATTERN } from '../../support/HazardPatternSamples';

const PLAYER_Y = 195;
const COLLECTIBLE: Readonly<LogicalCollectibleSpawnInstance> = Object.freeze({
  pathId: 'integration-guide',
  pathPointIndex: 0,
  patternId: 'm5-lifecycle-integration',
  patternStartDistance: 0,
  runDistance: 500,
  value: 1,
  y: PLAYER_Y,
});
const GRAZE_HITBOX: Readonly<LogicalHitbox> = { left: 800, right: 820, top: 160, bottom: 168 };
const LETHAL_HITBOX: Readonly<LogicalHitbox> = { left: 1_100, right: 1_130, top: 180, bottom: 210 };
const NEXT_RUN_SEED = 0x1234_5678;
const MAX_RUN_SECONDS = 5;
const MAX_PARTITION_DELTA_SECONDS = 1 / 30;
const EPSILON = 1e-9;
const SCHEDULE_ENTRIES = Object.entries(STANDARD_FRAME_SCHEDULES);

const createStaticSpawn = (
  { place, stream }: FoundationHarness,
  entryId: string,
  hitbox: Readonly<LogicalHitbox>,
): Readonly<GeneratedHazardSpawnInstance> => ({
  ...place(PROTOTYPE_LINE_PATTERN, hitbox.left),
  approachTiming: evaluateHazardApproachTiming(
    hitbox.left - PROTOTYPE_PLAYER_COLLISION_EXTENTS.right,
    0,
    stream().schedulingWindow,
  ),
  entryId,
  hitbox,
});

/** A courier who neither rises nor falls, over a course that is laid out by hand. */
const createCourse = () => {
  const harness = createFoundation({ director: true });
  const { services, stream, tap, write } = harness;
  services.flightTuning.update({ gravity: 0, thrust: 0, maxFallVelocity: 0, maxRiseVelocity: 0 });
  // The run keeps the tuning it was generated with, so it has to begin again.
  tap('Restart same seed');
  const fly = (state: object): void => {
    write('runState', { ...createRunState(0, PLAYER_Y), ...state });
  };
  const layOut = (distance: number, spawns: ReadonlyArray<GeneratedHazardSpawnInstance>): void => {
    write('hazardStream', { ...stream(), runDistance: distance, spawns, status: 'exhausted' });
  };
  return { ...harness, fly, layOut };
};

const passUntil = (
  { foundation }: FoundationHarness,
  schedule: FrameSchedule,
  isDone: () => boolean,
  maximumSeconds: number,
): void => {
  for (let elapsed = 0, index = 0; !isDone(); index += 1) {
    if (elapsed > maximumSeconds) throw new Error(`${schedule.name} took too long.`);
    const delta = schedule.getNextDelta(elapsed, index);
    foundation.update(0, delta * 1_000);
    elapsed += delta;
  }
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Foundation integrated M5 arcade lifecycle', () => {
  it.each(SCHEDULE_ENTRIES)(
    'preserves collection, Graze, death, immutable results, and fresh retry at %s',
    (_name, schedule) => {
      vi.stubGlobal('crypto', {
        getRandomValues: (values: Uint32Array) => values.fill(NEXT_RUN_SEED),
      });
      const course = createCourse();
      const { collectibles, fly, foundation, layOut, retry, run, services, stream, telegraphs } =
        course;
      layOut(0, [
        createStaticSpawn(course, 'graze-only', GRAZE_HITBOX),
        createStaticSpawn(course, 'terminal-core', LETHAL_HITBOX),
      ]);
      course.write('collectibleSpawns', [COLLECTIBLE]);
      fly({});
      const { scrollSpeed } = stream().schedulingWindow;

      passUntil(course, schedule, () => run().phase === 'dead', MAX_RUN_SECONDS);

      const dead = {
        collectibles: collectibles(),
        retry: retry(),
        run: run(),
        stream: stream(),
        telegraphs: telegraphs(),
      };
      const { finalResult } = dead.run;
      if (!finalResult) throw new Error('The run ended without an authoritative final result.');
      const finalResultValue = { ...finalResult };
      const expectUnchanged = () => {
        expect(run()).toBe(dead.run);
        expect(stream()).toBe(dead.stream);
        expect(collectibles()).toBe(dead.collectibles);
        expect(telegraphs()).toBe(dead.telegraphs);
      };

      expect(dead.run.collectibles.collectedCount).toBe(1);
      expect(dead.run.graze.count).toBe(1);
      expect(finalResult).toMatchObject({ earnedReward: 1, grazeCount: 1 });
      expect(Object.isFrozen(finalResult)).toBe(true);
      // Every partition ends within one frame of the first possible contact.
      const contact = LETHAL_HITBOX.left - PROTOTYPE_PLAYER_COLLISION_EXTENTS.right;
      expect(finalResult.finalDistance).toBeGreaterThan(contact);
      expect(finalResult.finalDistance).toBeLessThanOrEqual(
        contact + scrollSpeed * MAX_PARTITION_DELTA_SECONDS + EPSILON,
      );
      expect(dead.retry).toMatchObject({
        elapsedSeconds: 0,
        phase: 'fail-state',
        result: finalResult,
      });
      expect(services.input.isThrustHeld()).toBe(false);

      foundation.update(0, 0);
      expect(retry()).toBe(dead.retry);
      expectUnchanged();

      services.lifecycle.pause('hidden');
      foundation.update(0, 1_000);
      expect(retry()).toBe(dead.retry);
      expectUnchanged();
      services.lifecycle.resume('hidden');
      foundation.update(0, 1_000);
      expect(retry()).toBe(dead.retry);

      services.input.pressPointer(7, 'touch');
      foundation.update(0, schedule.getNextDelta(0, 0) * 1_000);
      services.input.releasePointer(7);
      expectUnchanged();

      passUntil(
        course,
        schedule,
        () => retry().phase === 'retry-ready',
        PROTOTYPE_FAIL_STATE_DURATION_SECONDS + MAX_PARTITION_DELTA_SECONDS,
      );
      expect(retry()).toMatchObject({
        elapsedSeconds: PROTOTYPE_FAIL_STATE_DURATION_SECONDS,
        result: finalResult,
      });
      expectUnchanged();
      expect(finalResult).toEqual(finalResultValue);
      expect(services.input.consumePrimaryActionPress()).toBe(false);

      services.input.setSpaceHeld(true);
      foundation.update(0, 0);

      expect(run()).toMatchObject({ phase: 'running', motion: { distance: 0 } });
      expect(run().finalResult).toBeUndefined();
      expect(run().graze).toBe(EMPTY_PROTOTYPE_GRAZE_RUN_STATE);
      expect(run().collectibles).toBe(EMPTY_PROTOTYPE_COLLECTIBLE_RUN_STATE);
      expect(retry()).toEqual({ elapsedSeconds: 0, phase: 'running', result: null });
      expect(stream().generationState.seed).toBe(NEXT_RUN_SEED);
      expect(collectibles().map(getLogicalCollectibleSpawnIdentity)).not.toContain(
        getLogicalCollectibleSpawnIdentity(COLLECTIBLE),
      );
      expect(services.input.isThrustHeld()).toBe(false);
      expect(services.input.consumePrimaryActionPress()).toBe(false);
      expect(finalResult).toEqual(finalResultValue);
    },
  );
});

describe('Foundation frames with several motion segments', () => {
  it.each(SCHEDULE_ENTRIES)(
    'begins a ride where she touches the lantern at %s',
    (_name, schedule) => {
      const { fly, foundation, layOut, run, stream } = createCourse();
      const lantern = getDragonLantern(0, PROTOTYPE_LOGICAL_FLIGHT_BOUNDS);
      const distance = lantern.runDistance - 100;
      layOut(distance, []);
      fly({ motion: { distance, simulationSeconds: 60 } });
      const seconds = 0.4;
      for (let elapsed = 0, index = 0; elapsed < seconds - EPSILON; index += 1) {
        const delta = Math.min(schedule.getNextDelta(elapsed, index), seconds - elapsed);
        foundation.update(0, delta * 1_000);
        elapsed += delta;
      }
      const { flight, motion, mount } = run();
      const speed = stream().schedulingWindow.scrollSpeed;
      const touch = lantern.runDistance - DRAGON_LANTERN_HALF_SIZE;
      const rideSeconds =
        (motion.distance + PROTOTYPE_PLAYER_COLLISION_EXTENTS.right - touch) / speed;
      expect(mount?.riding).toBe(true);
      expect(flight.positionY).toBeCloseTo(
        stepVerticalFlight(
          { positionY: PLAYER_Y, velocityY: 0 },
          rideSeconds,
          true,
          PROTOTYPE_DRAGON_FLIGHT_TUNING,
          PROTOTYPE_LOGICAL_FLIGHT_BOUNDS,
        ).positionY,
        2,
      );
    },
  );

  it('shows every hazard that burns', () => {
    const course = createCourse();
    const { fly, foundation, layOut, services, showcase, stream } = course;
    const distance = 100;
    const reach = distance + DRAGON_FIRE_EXTENTS.right;
    const mine = (id: string, left: number, top: number) =>
      createStaticSpawn(course, id, { left, right: left + 48, top, bottom: top + 40 });
    // Passing the first one, far below the flames, ends a motion segment within the frame.
    const passed = distance + PROTOTYPE_PLAYER_COLLISION_EXTENTS.right + 5;
    layOut(distance, [
      mine('passed', passed, 330),
      mine('near', reach + 2, 100),
      mine('far', reach + 8, 100),
    ]);
    fly({
      flight: { positionY: 100, velocityY: 0 },
      motion: { distance, simulationSeconds: 10 },
      mount: { ...EMPTY_DRAGON_MOUNT_RUN_STATE, riding: true },
    });
    services.input.setSpaceHeld(true);

    foundation.update(0, 1_000 / 30);

    expect(stream().spawns.map(({ entryId }) => entryId)).toEqual(['passed']);
    expect(showcase.update.mock.lastCall?.[0].burnPoints).toHaveLength(2);
  });
});

describe('Foundation with a Missile in the air', () => {
  /** A Missile that has just locked on a courier at 72 below the top, 490 units into the run. */
  const createChase = () => {
    const harness = createFoundation();
    const missile = harness.place(PROTOTYPE_MISSILE_PATTERN);
    const start = { positionY: 100, runDistance: 0 };
    let state = createTelegraphedHazardSimulationState();
    state = stepTelegraphedHazardSimulation(state, [missile], 0, start);
    state = stepTelegraphedHazardSimulation(state, [missile], 2.2, start, (delta) => ({
      positionY: 100 + (70 / 2.2) * delta,
      runDistance: (490 / 2.2) * delta,
    }));
    expect(getTelegraphedHazardLifecycle(state, missile)?.phase).toBe('lock');
    harness.write('telegraphedHazardState', state);
    harness.write('runState', createRunState(630, 60));
    const lifecycle = () => getTelegraphedHazardLifecycle(harness.telegraphs(), missile);
    return { ...harness, lifecycle, missile };
  };

  it('keeps an Active Missile on its logical trajectory when the live viewport is resized', () => {
    const chase = createChase();
    const { foundation, lifecycle, missile, run, scene, stream, telegraphs, viewportService } =
      chase;
    chase.write('hazardStream', {
      ...stream(),
      runDistance: run().motion.distance,
      spawns: [missile],
    });
    for (let frame = 0; lifecycle()?.phase !== 'active'; frame += 1) {
      if (frame > 20) throw new Error('Expected the Missile to launch.');
      foundation.update(0, 50);
    }
    const read = () => {
      const { distance } = run().motion;
      const { width } = viewportService.getSnapshot();
      const playerScreenX = getPrototypePlayerX(viewportService.getSnapshot());
      const flight = lifecycle();
      if (!flight?.lockedTarget) throw new Error('Expected an Active Missile.');
      const launchRelativeLeft = getPrototypeMissileLaunchRelativeLeft(telegraphs(), missile);
      expect(launchRelativeLeft).toBe(328);
      const hitbox = resolvePrototypeMissileTravelHitbox(
        missile,
        flight.lockedTarget,
        flight.elapsedPhaseSeconds,
        { playerRunDistance: distance, playerScreenX, viewportRight: width },
        launchRelativeLeft,
      );
      return { hitbox, playerScreenX, relativeLeft: hitbox.left - distance };
    };
    const before = read();
    const flying = telegraphs();

    scene.scale.emit('resize', { width: 640, height: 800 });

    expect(telegraphs()).toBe(flying);
    const after = read();
    expect(after).toEqual({ ...before, playerScreenX: 300 });

    // Later frames continue along the frozen player-relative trajectory.
    foundation.update(0, 50);
    const stepped = read();
    expect(stepped.relativeLeft).toBeCloseTo(after.relativeLeft - 700 * 0.05, 9);
    expect(stepped.hitbox.top).toBe(after.hitbox.top);
    expect(stepped.hitbox.bottom).toBe(after.hitbox.bottom);
  });

  it('keeps a generated Missile after stream pruning until its authoritative lifecycle expires', () => {
    const { foundation, hazardDrawing, lifecycle, missile, read, run, stream, write } =
      createChase();
    write('hazardStream', { ...stream(), runDistance: run().motion.distance, spawns: [missile] });
    write('directorGodModeEnabled', true);
    const drawn = () => hazardDrawing.sync.mock.lastCall?.[0];
    const retained = () => read('retainedTelegraphs');

    while (stream().spawns.includes(missile as never)) foundation.update(0, 50);
    expect(retained()).toEqual([missile]);
    const phases = new Set<string>();
    for (let current = lifecycle(); current; current = lifecycle()) {
      phases.add(current.phase);
      expect(drawn()).toContain(missile);
      const before = { retained: retained(), spawns: stream().spawns };
      foundation.update(0, 50);
      // A frame without a change in the course builds no new list.
      if (lifecycle() && stream().spawns === before.spawns) {
        expect(retained()).toBe(before.retained);
      }
    }

    expect([...phases]).toEqual(['lock', 'active']);
    expect(drawn()).not.toContain(missile);
    expect(retained()).toEqual([]);
  });
});
