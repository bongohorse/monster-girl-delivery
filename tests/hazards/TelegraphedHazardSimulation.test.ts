import { describe, expect, it } from 'vitest';
import { TimeService } from '../../src/core/TimeService';
import {
  createHazardReactionWindow,
  evaluateHazardApproachTiming,
} from '../../src/generation/HazardApproachTiming';
import { scheduleNextPattern } from '../../src/generation/PatternSpawnScheduler';
import { PROTOTYPE_MISSILE_PATTERN } from '../../src/generation/PrototypeHazardPatternFixtures';
import { createRunGenerationState } from '../../src/generation/RunGenerationState';
import {
  createTelegraphedHazardSimulationState,
  getCollisionHazardsForTelegraphedSimulation,
  getTelegraphedHazardLifecycle,
  stepTelegraphedHazardSimulation,
  type TelegraphedHazardSimulationState,
} from '../../src/hazards/TelegraphedHazardSimulation';
import {
  getLethalHazardsForTelegraphedSimulation,
  isTouchingHazardNow,
} from '../support/HazardContacts';

/** The courier stands still at distance 0, so the missile starts at 348 and ends far behind her. */
const LAYOUT = Object.freeze({ playerRunDistance: 0, playerScreenX: 100, viewportRight: 400 });
const LAUNCH_HITBOX = { left: 348, right: 412, top: 171, bottom: 219 };

const createMissileSpawn = () => {
  const schedule = scheduleNextPattern({
    catalog: [PROTOTYPE_MISSILE_PATTERN],
    patternStartDistance: 1_000,
    state: createRunGenerationState('telegraphed-missile'),
  });

  if (schedule.status !== 'accepted' || !schedule.spawns[0]) {
    throw new Error('Expected the missile fixture to produce one accepted spawn.');
  }

  return schedule.spawns[0];
};

const step = (
  state: Readonly<TelegraphedHazardSimulationState>,
  spawns: Parameters<typeof stepTelegraphedHazardSimulation>[1],
  elapsedSeconds: number,
) =>
  stepTelegraphedHazardSimulation(state, spawns, elapsedSeconds, {
    positionY: 195,
    runDistance: 0,
  });

const getLethalHazards = (
  state: Readonly<TelegraphedHazardSimulationState>,
  spawn: ReturnType<typeof createMissileSpawn>,
) => getLethalHazardsForTelegraphedSimulation(state, [spawn], LAYOUT);

const getCollisionHazards = (
  state: Readonly<TelegraphedHazardSimulationState>,
  spawn: ReturnType<typeof createMissileSpawn>,
) => getCollisionHazardsForTelegraphedSimulation(state, [spawn], { ...LAYOUT, scrollSpeed: 0 });

const getLifecycle = (
  state: Readonly<TelegraphedHazardSimulationState>,
  spawn: ReturnType<typeof createMissileSpawn>,
) => {
  const lifecycle = getTelegraphedHazardLifecycle(state, spawn);
  if (!lifecycle) {
    throw new Error('Expected a tracked missile lifecycle.');
  }
  return lifecycle;
};

describe('telegraphed hazard simulation', () => {
  it('advances warning through lock and active before expiring at exact boundaries', () => {
    const spawn = createMissileSpawn();
    let state = step(createTelegraphedHazardSimulationState(), [spawn], 0);
    expect(getLifecycle(state, spawn).phase).toBe('warning');
    expect(getLethalHazards(state, spawn)).toEqual([]);

    state = step(state, [spawn], 2.2);
    expect(getLifecycle(state, spawn).phase).toBe('lock');
    expect(getLethalHazards(state, spawn)).toEqual([]);

    state = step(state, [spawn], 0.8);
    expect(getLifecycle(state, spawn).phase).toBe('active');
    expect(getLethalHazards(state, spawn)).toEqual([{ ...spawn, hitbox: LAUNCH_HITBOX }]);

    state = step(state, [spawn], 3.2);
    expect(getLifecycle(state, spawn).phase).toBe('expired');
    expect(getLethalHazards(state, spawn)).toEqual([]);
  });

  it('starts the warning where the missile was admitted, not where the frame ends', () => {
    const spawn = {
      ...createMissileSpawn(),
      approachTiming: evaluateHazardApproachTiming(1_000, 0, createHazardReactionWindow(350, 1)),
    };
    const state = stepTelegraphedHazardSimulation(
      createTelegraphedHazardSimulationState(),
      [spawn],
      0,
      { positionY: 195, runDistance: 14 },
    );

    expect(getLifecycle(state, spawn).elapsedPhaseSeconds).toBeCloseTo(0.04, 12);
  });

  it('holds on zero delta and cannot skip warning directly into lethal after a large frame', () => {
    const spawn = createMissileSpawn();
    const warning = step(createTelegraphedHazardSimulationState(), [spawn], 0);

    expect(step(warning, [spawn], 0)).toBe(warning);

    const afterLargeDelta = step(warning, [spawn], 60);
    expect(getLifecycle(afterLargeDelta, spawn).phase).toBe('lock');
    expect(getLethalHazards(afterLargeDelta, spawn)).toEqual([]);
  });

  it('consumes TimeService-normalized delta and remains frozen across pause and resume', () => {
    const spawn = createMissileSpawn();
    const time = new TimeService({ maxDeltaSeconds: 1 });
    let state = step(createTelegraphedHazardSimulationState(), [spawn], 0);

    state = step(state, [spawn], time.update(500));
    expect(getLifecycle(state, spawn)).toMatchObject({
      phase: 'warning',
      elapsedPhaseSeconds: 0.5,
    });

    time.pause();
    const paused = step(state, [spawn], time.update(60_000));
    expect(paused).toBe(state);

    time.resume();
    const firstResumeFrame = step(paused, [spawn], time.update(60_000));
    expect(firstResumeFrame).toBe(paused);
  });

  it('feeds the shared collision authority only during the configured lethal phase', () => {
    const spawn = createMissileSpawn();
    const playerMotion = { distance: LAUNCH_HITBOX.left + 32, simulationSeconds: 0 };
    const playerFlight = { positionY: 195, velocityY: 0 };
    let state = step(createTelegraphedHazardSimulationState(), [spawn], 0);

    expect(getLethalHazards(state, spawn)).toEqual([]);

    state = step(state, [spawn], 2.2);
    state = step(state, [spawn], 0.8);
    const activeHazards = getLethalHazards(state, spawn);
    expect(activeHazards).toEqual([{ ...spawn, hitbox: LAUNCH_HITBOX }]);
    const activeHazard = activeHazards[0];
    expect(activeHazard).toBeDefined();
    if (!activeHazard) {
      throw new Error('Expected the missile to be lethal during active.');
    }
    expect(isTouchingHazardNow(playerMotion, playerFlight, activeHazard)).toBe(true);

    state = step(state, [spawn], 3.2);
    expect(getLethalHazards(state, spawn)).toEqual([]);
  });

  it('exposes only the active suffix and prefix of lifecycle boundary steps to collision', () => {
    const spawn = createMissileSpawn();
    let state = step(createTelegraphedHazardSimulationState(), [spawn], 0);
    state = step(state, [spawn], 2.2);
    state = step(state, [spawn], 0.77);

    state = step(state, [spawn], 0.04);
    const activationHazard = getCollisionHazards(state, spawn)[0];
    expect(activationHazard?.collisionInterval?.startSeconds).toBeCloseTo(0.03, 12);
    expect(activationHazard?.collisionInterval?.endSeconds).toBeCloseTo(0.04, 12);

    state = step(state, [spawn], 3.17);
    state = step(state, [spawn], 0.04);
    const expiringHazard = getCollisionHazards(state, spawn)[0];
    expect(getLifecycle(state, spawn).phase).toBe('expired');
    expect(expiringHazard?.collisionInterval?.startSeconds).toBe(0);
    expect(expiringHazard?.collisionInterval?.endSeconds).toBeCloseTo(0.02, 12);

    state = step(state, [spawn], 0);
    expect(getCollisionHazards(state, spawn)).toEqual([]);
  });

  it('replays the same scheduled behavior and lifecycle trace from the same seed and deltas', () => {
    const replay = () => {
      const spawn = createMissileSpawn();
      let state = createTelegraphedHazardSimulationState();
      const trace = [];

      for (const delta of [0, 0.6, 0.8, 0.8, 0.3, 0.5, 1.6, 1.6]) {
        state = step(state, [spawn], delta);
        trace.push({
          lifecycle: getLifecycle(state, spawn),
          lethal: getLethalHazards(state, spawn).length > 0,
          spawn,
        });
      }

      return trace;
    };

    expect(replay()).toEqual(replay());
    expect(JSON.parse(JSON.stringify(replay()))).toEqual(replay());
  });

  it('removes lifecycle state when a spawn leaves the logical stream', () => {
    const spawn = createMissileSpawn();
    const tracked = step(createTelegraphedHazardSimulationState(), [spawn], 0);
    const removed = step(tracked, [], 0);

    expect(tracked.instances).toHaveLength(1);
    expect(removed).toEqual(createTelegraphedHazardSimulationState());
  });
});
