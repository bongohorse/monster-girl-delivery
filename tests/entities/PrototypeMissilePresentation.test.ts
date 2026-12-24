import { describe, expect, it } from 'vitest';
import { PrototypeHazardPresentation } from '../../src/entities/PrototypeHazardPresentation';
import { createHazardPattern } from '../../src/generation/HazardPattern';
import { scheduleNextPattern } from '../../src/generation/PatternSpawnScheduler';
import { PROTOTYPE_MISSILE_PATTERN } from '../../src/generation/PrototypeHazardPatternFixtures';
import { createRunGenerationState } from '../../src/generation/RunGenerationState';
import { isTargetLockStrikeHazardBehavior } from '../../src/hazards/HazardArchetype';
import { isPrototypeMissileBehavior } from '../../src/hazards/PrototypeMissileHazard';
import {
  createTelegraphedHazardSimulationState,
  getPrototypeMissileLaunchRelativeLeft,
  getTelegraphedHazardLifecycle,
  stepTelegraphedHazardSimulation,
} from '../../src/hazards/TelegraphedHazardSimulation';
import { createDisplayScene } from '../support/DisplayObjectFake';

const createMissileSpawn = (launchSide: 'left' | 'right' = 'right') => {
  const pattern = createHazardPattern({
    ...PROTOTYPE_MISSILE_PATTERN,
    entries: PROTOTYPE_MISSILE_PATTERN.entries.map((entry) => {
      if (
        !isTargetLockStrikeHazardBehavior(entry.behavior) ||
        !isPrototypeMissileBehavior(entry.behavior)
      )
        throw new Error('Expected Missile fixture.');
      return {
        ...entry,
        behavior: { ...entry.behavior, missile: { ...entry.behavior.missile, launchSide } },
      };
    }),
  });
  const schedule = scheduleNextPattern({
    catalog: [pattern],
    patternStartDistance: 0,
    state: createRunGenerationState('missile-presentation'),
  });
  if (schedule.status !== 'accepted' || !schedule.spawns[0]) {
    throw new Error('Expected M5 Missile spawn.');
  }
  return schedule.spawns[0];
};

const createMissile = (launchSide?: 'left' | 'right') => {
  const camera = { height: 390, width: 400, zoom: 1 };
  const display = createDisplayScene(camera);
  const spawn = createMissileSpawn(launchSide);
  const rocket = () => display.shown('red-monster-missile')[0];
  return {
    ...display,
    camera,
    presentation: new PrototypeHazardPresentation(display.scene, spawn),
    rocket,
    spawn,
  };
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
  it.each(['left', 'right'] as const)(
    'waits with its warning at the edge it launches from: %s',
    (launchSide) => {
      const { presentation, rocket, shown, spawn } = createMissile(launchSide);
      presentation.render(
        { distance: 0 },
        100,
        getTelegraphedHazardLifecycle(observe(spawn), spawn),
      );
      expect(rocket()).toBeUndefined();
      const x = shown('missile-warning')[0]?.x ?? Number.NaN;
      expect(launchSide === 'left' ? x < 60 : x > 340).toBe(true);
    },
  );

  it('follows the courier with its warning, locks, then crosses that lane as a rocket', () => {
    const { presentation, rocket, shown, spawn } = createMissile();
    let state = observe(spawn);
    presentation.render({ distance: 0 }, 100, getTelegraphedHazardLifecycle(state, spawn));
    expect(shown('missile-warning')[0]?.y).toBeCloseTo(100);

    state = lock(state, spawn);
    presentation.render({ distance: 490 }, 100, getTelegraphedHazardLifecycle(state, spawn));
    expect(shown('missile-warning')).toHaveLength(0);
    expect(shown('missile-lock')[0]?.y).toBeCloseTo(170);

    state = stepTelegraphedHazardSimulation(state, [spawn], 0.8, {
      positionY: 72,
      runDistance: 630,
    });
    presentation.render({ distance: 630 }, 100, getTelegraphedHazardLifecycle(state, spawn));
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
    presentation.render({ distance: 805 }, 100, getTelegraphedHazardLifecycle(state, spawn));
    expect(rocket()?.x).toBeCloseTo(130);
  });

  it('moves a locked warning with the screen edge without changing the committed target', () => {
    const { camera, presentation, shown, spawn } = createMissile();
    const state = lock(observe(spawn), spawn);
    const locked = getTelegraphedHazardLifecycle(state, spawn);
    presentation.render({ distance: 490 }, 100, locked);
    const before = { ...shown('missile-lock')[0] };

    camera.width = 640;
    presentation.render({ distance: 490 }, 100, locked);
    expect((shown('missile-lock')[0]?.x ?? 0) - (before.x ?? 0)).toBeCloseTo(240);
    expect(shown('missile-lock')[0]?.y).toBe(before.y);
    expect(locked?.lockedTarget?.positionY).toBeCloseTo(170, 9);
  });

  it('keeps a flying rocket on its trajectory when a resize moves the player anchor', () => {
    const { camera, presentation, rocket, spawn } = createMissile();
    let state = stepTelegraphedHazardSimulation(
      lock(observe(spawn), spawn),
      [spawn],
      0.8,
      { positionY: 72, runDistance: 630 },
      undefined,
      { playerRunDistance: 630, playerScreenX: 100, viewportLeft: 0, viewportRight: 400 },
    );
    state = stepTelegraphedHazardSimulation(state, [spawn], 0.5, {
      positionY: 60,
      runDistance: 805,
    });
    const active = getTelegraphedHazardLifecycle(state, spawn);
    const launchRelativeLeft = getPrototypeMissileLaunchRelativeLeft(state, spawn);
    expect(launchRelativeLeft).toBe(348);

    presentation.render({ distance: 805 }, 100, active, 0, launchRelativeLeft);
    const before = rocket()?.x ?? 0;
    camera.width = 640;
    presentation.render({ distance: 805 }, 160, active, 0, launchRelativeLeft);
    expect((rocket()?.x ?? 0) - before).toBeCloseTo(60);
  });

  it('releases every sprite', () => {
    const { objects, presentation } = createMissile();
    presentation.destroy();
    expect(objects.every(({ destroyed }) => destroyed)).toBe(true);
  });
});
