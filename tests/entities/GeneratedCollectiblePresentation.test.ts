import { describe, expect, it } from 'vitest';
import { GeneratedCollectiblePresentation } from '../../src/entities/GeneratedCollectiblePresentation';
import {
  getLogicalCollectibleSpawnIdentity,
  type LogicalCollectibleSpawnInstance,
} from '../../src/generation/GeneratedCollectibles';
import { createDisplayScene } from '../support/DisplayObjectFake';

const createSpawn = (
  pathId: string,
  runDistance: number,
  intent: 'safe-guide' | 'risk-reward' = 'safe-guide',
): Readonly<LogicalCollectibleSpawnInstance> =>
  Object.freeze({
    intent,
    pathId,
    pathPointIndex: 0,
    patternId: `pattern-${pathId}`,
    patternStartDistance: runDistance - 40,
    runDistance,
    value: 1,
    y: 195,
  });

const visible = (objects: ReturnType<typeof createDisplayScene>['objects']) =>
  objects.filter((entry) => entry.visible && !entry.destroyed);

describe('GeneratedCollectiblePresentation', () => {
  it('places every coin at its authoritative position and sets risky coins apart', () => {
    const { objects, scene } = createDisplayScene();
    const presentation = new GeneratedCollectiblePresentation(scene);
    const safe = createSpawn('safe', 500);
    const risk = createSpawn('risk', 650, 'risk-reward');

    presentation.sync([safe, risk], [], { distance: 100 }, 200, { offsetY: 10, scaleY: 0.5 });

    const [safeCoin, riskCoin] = visible(objects);
    expect(safeCoin).toMatchObject({ x: 600, y: 107.5 });
    expect(riskCoin).toMatchObject({ x: 750, y: 107.5 });
    expect(riskCoin?.scaleX).toBeGreaterThan(safeCoin?.scaleX ?? 0);
    expect(riskCoin?.tint).not.toBe(safeCoin?.tint);
    expect(presentation.getPresentedCollectibleCount()).toBe(2);
  });

  it('scrolls existing sprites and turns them only with travelled distance', () => {
    const { objects, scene } = createDisplayScene();
    const presentation = new GeneratedCollectiblePresentation(scene);
    const spawns = Object.freeze([createSpawn('safe', 500)]);
    const consumed = Object.freeze([]) as ReadonlyArray<string>;

    presentation.sync(spawns, consumed, { distance: 120 }, 200);
    const texture = objects[0]?.texture;
    presentation.sync(spawns, consumed, { distance: 120 }, 200);
    expect(objects[0]?.texture).toBe(texture);
    presentation.sync(spawns, consumed, { distance: 150 }, 200);

    expect(objects).toHaveLength(1);
    expect(objects[0]?.x).toBe(550);
    expect(objects[0]?.texture).not.toBe(texture);
  });

  it('removes a consumed coin and reuses its sprite for the next one', () => {
    const { objects, scene } = createDisplayScene();
    const presentation = new GeneratedCollectiblePresentation(scene);
    const spawn = createSpawn('safe', 500);
    const spawns = Object.freeze([spawn]);

    presentation.sync(spawns, [], { distance: 100 }, 200);
    presentation.sync(spawns, [getLogicalCollectibleSpawnIdentity(spawn)], { distance: 120 }, 200);
    expect(visible(objects)).toHaveLength(0);
    expect(presentation.getPresentedCollectibleCount()).toBe(0);

    presentation.sync([createSpawn('later', 900)], [], { distance: 300 }, 200);
    expect(objects).toHaveLength(1);
    expect(visible(objects)[0]?.x).toBe(800);
  });

  it('releases its sprites and ignores later synchronization', () => {
    const { objects, scene } = createDisplayScene();
    const presentation = new GeneratedCollectiblePresentation(scene);
    const spawn = createSpawn('safe', 500);

    presentation.sync([spawn], [], { distance: 100 }, 200);
    presentation.destroy();
    presentation.destroy();
    presentation.sync([spawn], [], { distance: 120 }, 200);

    expect(objects).toHaveLength(1);
    expect(objects[0]?.destroyed).toBe(true);
    expect(presentation.getPresentedCollectibleCount()).toBe(0);
  });
});
