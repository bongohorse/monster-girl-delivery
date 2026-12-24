import { describe, expect, it } from 'vitest';
import { COIN_FRAMES } from '../../src/entities/GameArt';
import { GeneratedCollectiblePresentation } from '../../src/entities/GeneratedCollectiblePresentation';
import {
  getLogicalCollectibleSpawnIdentity,
  type LogicalCollectibleSpawnInstance,
  PROTOTYPE_GEM_VALUE,
} from '../../src/generation/GeneratedCollectibles';
import { createDisplayScene } from '../support/DisplayObjectFake';

const createSpawn = (
  pathId: string,
  runDistance: number,
  value = 1,
): Readonly<LogicalCollectibleSpawnInstance> =>
  Object.freeze({
    intent: 'safe-guide',
    pathId,
    pathPointIndex: 0,
    patternId: `pattern-${pathId}`,
    patternStartDistance: runDistance - 40,
    runDistance,
    value,
    y: 195,
  });

const visible = (objects: ReturnType<typeof createDisplayScene>['objects']) =>
  objects.filter((entry) => entry.visible && !entry.destroyed);

describe('GeneratedCollectiblePresentation', () => {
  it('places every coin at its authoritative position and shows precious ones as gems', () => {
    const { objects, scene } = createDisplayScene();
    const presentation = new GeneratedCollectiblePresentation(scene);
    const safe = createSpawn('safe', 500);
    const gem = createSpawn('gem', 650, PROTOTYPE_GEM_VALUE);

    presentation.sync([safe, gem], [], { distance: 100 }, 200, { offsetY: 10, scaleY: 0.5 });

    const [safeCoin, gemSprite] = visible(objects);
    expect(safeCoin).toMatchObject({ x: 600, y: 107.5 });
    expect(gemSprite).toMatchObject({ x: 750, y: 107.5 });
    expect(safeCoin?.texture).toMatch(/^coin-/);
    expect(gemSprite?.texture).toBe('gem');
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
    presentation.sync(spawns, consumed, { distance: 270 }, 200);

    expect(objects).toHaveLength(1);
    expect(objects[0]?.x).toBe(430);
    expect(objects[0]?.texture).not.toBe(texture);
  });

  it('spins a coin all the way over its edge, one step at a time', () => {
    const { objects, scene } = createDisplayScene();
    const presentation = new GeneratedCollectiblePresentation(scene);
    const spawns = [createSpawn('safe', 5_000)];
    const frames: string[] = [];
    for (let distance = 100; distance < 1_000; distance += 6) {
      presentation.sync(spawns, [], { distance }, 200);
      const texture = objects[0]?.texture ?? '';
      if (texture !== frames[frames.length - 1]) frames.push(texture);
    }
    expect(new Set(frames)).toEqual(new Set(COIN_FRAMES));
    frames.slice(1).forEach((frame, index) => {
      const previous = (COIN_FRAMES as ReadonlyArray<string>).indexOf(frames[index] ?? '');
      expect(frame).toBe(COIN_FRAMES[(previous + 1) % COIN_FRAMES.length]);
    });
  });

  it('lets nearby coins lean towards a riding courier without moving distant ones', () => {
    const { objects, scene } = createDisplayScene();
    const presentation = new GeneratedCollectiblePresentation(scene);
    const spawns = [createSpawn('near', 160), createSpawn('distant', 700)];

    presentation.sync(spawns, [], { distance: 100 }, 200, 0, { riding: true, screenY: 250 });

    expect(objects[0]?.x).toBeLessThan(260);
    expect(objects[0]?.y).toBeGreaterThan(195);
    expect(objects[1]).toMatchObject({ x: 800, y: 195 });
  });

  it('lets a collected coin fly into her bag and clears it before a retry', () => {
    const { objects, scene } = createDisplayScene();
    const presentation = new GeneratedCollectiblePresentation(scene);
    const spawn = createSpawn('safe', 130);
    const taken = [getLogicalCollectibleSpawnIdentity(spawn)];
    const courier = { riding: false, screenY: 240 };
    presentation.sync([spawn], [], { distance: 100 }, 200, 0, courier);
    presentation.sync([spawn], taken, { distance: 104 }, 200, 0, courier);
    const [start] = visible(objects).map(({ x, y }) => ({ x, y }));
    presentation.sync([spawn], taken, { distance: 134 }, 200, 0, courier);
    const [late] = visible(objects).map(({ x, y }) => ({ x, y }));
    expect(Math.abs((late?.x ?? 0) - 200)).toBeLessThan(Math.abs((start?.x ?? 0) - 200));
    expect(late?.y).toBeGreaterThan(start?.y ?? Number.POSITIVE_INFINITY);

    presentation.sync([spawn], taken, { distance: 0 }, 200, 0, courier);
    expect(visible(objects)).toHaveLength(0);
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
