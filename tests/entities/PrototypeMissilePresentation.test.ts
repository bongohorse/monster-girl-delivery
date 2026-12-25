import { describe, expect, it } from 'vitest';
import { ART_MISSILE_KEY } from '../../src/entities/GameArt';
import { PrototypeMissilePresentation } from '../../src/entities/PrototypeMissilePresentation';
import { scheduleNextPattern } from '../../src/generation/PatternSpawnScheduler';
import { PROTOTYPE_MISSILE_PATTERN } from '../../src/generation/PrototypeHazardPatternFixtures';
import { createRunGenerationState } from '../../src/generation/RunGenerationState';
import {
  createTelegraphedHazardSimulationState,
  getPrototypeMissileLaunchRelativeLeft,
  getTelegraphedHazardLifecycle,
  stepTelegraphedHazardSimulation,
} from '../../src/hazards/TelegraphedHazardSimulation';
import { motionAt } from '../support/AirborneRunState';
import { createDisplayScene } from '../support/DisplayObjectFake';

const createMissileSpawn = () => {
  const schedule = scheduleNextPattern({
    catalog: [PROTOTYPE_MISSILE_PATTERN],
    patternStartDistance: 0,
    state: createRunGenerationState('missile-presentation'),
  });
  if (schedule.status !== 'accepted' || !schedule.spawns[0]) {
    throw new Error('Expected M5 Missile spawn.');
  }
  return schedule.spawns[0];
};

const createMissile = () => {
  const display = createDisplayScene();
  const spawn = createMissileSpawn();
  const presentation = new PrototypeMissilePresentation(display.scene, spawn);
  const rocket = () => display.shown(ART_MISSILE_KEY)[0];
  const render = (
    distance: number,
    state: ReturnType<typeof observe>,
    playerScreenX = 100,
    viewWidth = 400,
  ): void => presentation.render(motionAt(distance), playerScreenX, state, 0, viewWidth);
  return { ...display, presentation, render, rocket, spawn };
};

type MissileSpawn = ReturnType<typeof createMissileSpawn>;

const observe = (spawn: Readonly<MissileSpawn>) =>
  stepTelegraphedHazardSimulation(createTelegraphedHazardSimulationState(), [spawn], 0, {
    positionY: 100,
    runDistance: 0,
  });

/** Runs the warning down while the courier climbs from 100 to 170. */
const lock = (state: ReturnType<typeof observe>, spawn: Readonly<MissileSpawn>) =>
  stepTelegraphedHazardSimulation(
    state,
    [spawn],
    2.2,
    { positionY: 100, runDistance: 0 },
    (delta) => ({ positionY: 100 + (70 / 2.2) * delta, runDistance: (490 / 2.2) * delta }),
  );

describe('missile presentation', () => {
  it('waits with its warning at the edge it launches from', () => {
    const { render, rocket, shown, spawn } = createMissile();
    render(0, observe(spawn));
    expect(rocket()).toBeUndefined();
    expect(shown('missile-warning')[0]?.x).toBeGreaterThan(340);
  });

  it('follows the courier with its warning, locks, then crosses that lane as a rocket', () => {
    const { objects, render, rocket, shown, spawn } = createMissile();
    let state = observe(spawn);
    render(0, state);
    expect(shown('missile-warning')[0]?.y).toBeCloseTo(100);

    state = lock(state, spawn);
    render(490, state);
    expect(shown('missile-warning')).toHaveLength(0);
    expect(shown('missile-lock')[0]?.y).toBeCloseTo(170);

    state = stepTelegraphedHazardSimulation(state, [spawn], 0.8, {
      positionY: 72,
      runDistance: 630,
    });
    render(630, state);
    expect(shown('missile-lock')).toHaveLength(0);
    expect(rocket()?.x).toBeCloseTo(480);
    expect(Math.abs((rocket()?.y ?? 0) - 170)).toBeLessThan(2);
    // The drawing covers its hitbox of 64 by 48 units.
    expect(rocket()?.width).toBeGreaterThanOrEqual(64);
    expect(rocket()?.height).toBeGreaterThanOrEqual(48);

    state = stepTelegraphedHazardSimulation(state, [spawn], 0.5, {
      positionY: 60,
      runDistance: 805,
    });
    render(805, state);
    expect(rocket()?.x).toBeCloseTo(130);

    state = stepTelegraphedHazardSimulation(state, [spawn], 3, {
      positionY: 60,
      runDistance: 1_855,
    });
    render(1_855, state);
    expect(objects.filter(({ visible }) => visible)).toEqual([]);
  });

  it('moves a locked warning with the screen edge without changing the committed target', () => {
    const { render, shown, spawn } = createMissile();
    const state = lock(observe(spawn), spawn);
    render(490, state);
    const before = { ...shown('missile-lock')[0] };

    render(490, state, 100, 640);
    expect((shown('missile-lock')[0]?.x ?? 0) - (before.x ?? 0)).toBeCloseTo(240);
    expect(shown('missile-lock')[0]?.y).toBe(before.y);
    expect(getTelegraphedHazardLifecycle(state, spawn)?.lockedTarget?.positionY).toBeCloseTo(
      170,
      9,
    );
  });

  it('keeps a flying rocket on its trajectory when a resize moves the player anchor', () => {
    const { render, rocket, spawn } = createMissile();
    let state = stepTelegraphedHazardSimulation(
      lock(observe(spawn), spawn),
      [spawn],
      0.8,
      { positionY: 72, runDistance: 630 },
      undefined,
      { playerRunDistance: 630, playerScreenX: 100, viewportRight: 400 },
    );
    state = stepTelegraphedHazardSimulation(state, [spawn], 0.5, {
      positionY: 60,
      runDistance: 805,
    });
    expect(getPrototypeMissileLaunchRelativeLeft(state, spawn)).toBe(348);

    render(805, state);
    const before = rocket()?.x ?? 0;
    render(805, state, 160, 640);
    expect((rocket()?.x ?? 0) - before).toBeCloseTo(60);
  });

  it('releases every sprite', () => {
    const { objects, presentation } = createMissile();
    presentation.destroy();
    expect(objects.every(({ destroyed }) => destroyed)).toBe(true);
  });
});
