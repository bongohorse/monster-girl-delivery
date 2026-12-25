import { describe, expect, it } from 'vitest';
import { GeneratedHazardPresentation } from '../../src/entities/GeneratedHazardPresentation';
import { driftingMine, laser, missile, spike, zapper } from '../../src/generation/EncounterParts';
import type { HazardPatternEntryDefinition } from '../../src/generation/HazardPattern';
import type { LogicalHazardSpawnInstance } from '../../src/generation/PatternSpawnScheduler';
import {
  createTelegraphedHazardSimulationState,
  stepTelegraphedHazardSimulation,
} from '../../src/hazards/TelegraphedHazardSimulation';
import { createTimedZapperSimulationState } from '../../src/hazards/TimedZapperSimulation';
import { createDisplayScene } from '../support/DisplayObjectFake';

const NO_TIMED_ZAPPERS = createTimedZapperSimulationState();
const PLAYER = Object.freeze({ positionY: 195, runDistance: 0 });

const spawnAt = (
  entry: HazardPatternEntryDefinition,
  left: number,
): Readonly<LogicalHazardSpawnInstance> => ({
  behavior: entry.behavior ?? { archetype: 'geometric', kind: 'static' },
  entryId: entry.id,
  hitbox: { ...entry.hitbox, left, right: left + entry.hitbox.right - entry.hitbox.left },
  patternEntryIndex: 0,
  patternId: `pattern-${entry.id}`,
  runDistance: left,
  type: entry.type,
});

const createHazards = () => {
  const display = createDisplayScene();
  const presentation = new GeneratedHazardPresentation(display.scene);
  const sync = (
    spawns: ReadonlyArray<Readonly<LogicalHazardSpawnInstance>>,
    distance: number,
    warnedSeconds = 0,
  ): void =>
    presentation.sync(
      spawns,
      { distance },
      200,
      stepTelegraphedHazardSimulation(
        createTelegraphedHazardSimulationState(),
        spawns,
        warnedSeconds,
        PLAYER,
      ),
      10,
      NO_TIMED_ZAPPERS,
    );
  return { ...display, presentation, sync };
};

describe('GeneratedHazardPresentation', () => {
  it('draws a spike mine over its logical spawn and releases it with the spawn', () => {
    const { objects, presentation, shown, sync } = createHazards();
    sync([spawnAt(spike('mine', 0, 110), 1_000)], 800);
    const mines = [...shown('spike-mine'), ...shown('spike-mine-jaw')];
    expect(mines).toHaveLength(1);
    expect(mines[0]).toMatchObject({ x: 424, y: 120 });
    expect(presentation.getPresentedHazardCount()).toBe(1);

    sync([], 900);
    expect(objects.every(({ destroyed }) => destroyed)).toBe(true);
    expect(presentation.getPresentedHazardCount()).toBe(0);
  });

  it('shows and counts every kind of hazard', () => {
    const { presentation, shown, sync } = createHazards();
    sync(
      [
        spawnAt(spike('mine', 0, 110), 300),
        spawnAt(zapper('zapper', 0, 200, 90, 140), 500),
        spawnAt(laser('laser', 300), 700),
        spawnAt(missile('missile'), 900),
      ],
      100,
      1,
    );
    expect(shown('zapper-node')).toHaveLength(2);
    expect(shown('laser-emitter')).toHaveLength(2);
    expect(shown('missile-warning')).toHaveLength(1);
    expect(presentation.getPrimitivePresentationCount()).toBe(1);
    expect(presentation.getLaserPresentationCount()).toBe(1);
    expect(presentation.getZapperPresentationCount()).toBe(1);
    expect(presentation.getPresentedHazardCount()).toBe(4);
  });

  it('keeps the sprites of a hazard while it stays and removes only those that leave', () => {
    const { objects, presentation, sync } = createHazards();
    const first = spawnAt(spike('first', 0, 110), 800);
    const second = spawnAt(spike('second', 0, 210), 1_000);
    sync([first, second], 100);
    const created = [...objects];
    sync([second], 200);

    expect(objects).toHaveLength(created.length);
    const left = objects.filter(({ destroyed }) => !destroyed);
    expect(left).toHaveLength(created.length / 2);
    expect(left.every(({ x, y }) => x === 1_024 && y === 220)).toBe(true);
    expect(presentation.getPresentedHazardCount()).toBe(1);
  });

  it('follows a drifting mine on its logical patrol', () => {
    const { objects, sync } = createHazards();
    const drifting = spawnAt(driftingMine('drifting', 0, 171, 48, 0, 400), 1_000);
    sync([drifting], 1_000);
    expect(objects[0]).toMatchObject({ x: 224, y: 133 });
    sync([drifting], 1_200);
    expect(objects[0]).toMatchObject({ x: 24, y: 229 });
  });

  it('releases everything once and ignores later synchronization', () => {
    const { objects, presentation, sync } = createHazards();
    sync([spawnAt(spike('first', 0, 110), 800)], 100);
    presentation.destroy();
    presentation.destroy();
    const created = objects.length;
    sync([spawnAt(spike('second', 0, 110), 1_000)], 200);

    expect(objects).toHaveLength(created);
    expect(objects.every(({ destroyed }) => destroyed)).toBe(true);
    expect(presentation.getPresentedHazardCount()).toBe(0);
  });
});
