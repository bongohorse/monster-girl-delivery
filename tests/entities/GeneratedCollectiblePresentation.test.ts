import { describe, expect, it } from 'vitest';
import { COIN_FRAMES } from '../../src/entities/GameArt';
import {
  GeneratedCollectiblePresentation,
  resolveCoinFrame,
} from '../../src/entities/GeneratedCollectiblePresentation';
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

    presentation.sync([safe, gem], [], { distance: 100 }, 200, 10, null);

    const [safeCoin, gemSprite] = visible(objects);
    expect(safeCoin).toMatchObject({ x: 600, y: 205 });
    expect(gemSprite).toMatchObject({ x: 750, y: 205 });
    expect(safeCoin?.texture).toMatch(/^coin-/);
    expect(gemSprite?.texture).toBe('gem');
    expect(presentation.getPresentedCollectibleCount()).toBe(2);
  });

  it('scrolls existing sprites and turns them only while the run goes on', () => {
    const { objects, scene } = createDisplayScene();
    const presentation = new GeneratedCollectiblePresentation(scene);
    const spawns = Object.freeze([createSpawn('safe', 500)]);
    const consumed = Object.freeze([]) as ReadonlyArray<string>;

    const frames = new Set<string | undefined>();
    for (let frame = 0; frame < 10; frame += 1) {
      presentation.sync(spawns, consumed, { distance: 120, simulationSeconds: 2 }, 200, 0, null);
      frames.add(objects[0]?.texture);
    }
    expect(frames.size).toBe(1);
    for (let frame = 0; frame < 90; frame += 1) {
      const simulationSeconds = 2 + frame / 60;
      presentation.sync(spawns, consumed, { distance: 270, simulationSeconds }, 200, 0, null);
      frames.add(objects[0]?.texture);
    }
    expect(frames).toEqual(new Set(COIN_FRAMES));
    expect(objects).toHaveLength(1);
    expect(objects[0]?.x).toBe(430);
  });

  it('turns a coin once all the way round, step by step, and lets it rest for half a second', () => {
    const names = COIN_FRAMES as ReadonlyArray<string>;
    const place = { runDistance: 5_000, y: 195 };
    const frames = Array.from({ length: 1_000 }, (_, index) =>
      resolveCoinFrame(index / 100, place),
    );
    let still = 0;
    const rests: number[] = [];
    frames.slice(1).forEach((frame, index) => {
      const previous = names.indexOf(frames[index] ?? '');
      if (frame === names[previous]) {
        still += 1;
        return;
      }
      expect(frame).toBe(names[(previous + 1) % names.length]);
      if (still > 40) rests.push(still / 100);
      still = 0;
    });
    expect(rests.length).toBeGreaterThan(3);
    // The first one had already begun.
    for (const rest of rests.slice(1)) {
      expect(rest).toBeGreaterThanOrEqual(0.45);
      expect(rest).toBeLessThan(0.75);
    }
  });

  it('never turns a whole row of coins at the same time', () => {
    const row = Array.from({ length: 10 }, (_, index) => ({ runDistance: index * 32, y: 195 }));
    for (let seconds = 0; seconds < 3; seconds += 0.05) {
      const showing = row.map((place) => resolveCoinFrame(seconds, place));
      expect(new Set(showing).size).toBeGreaterThan(2);
    }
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

    presentation.sync(spawns, [], { distance: 100 }, 200, 0, null);
    presentation.sync(
      spawns,
      [getLogicalCollectibleSpawnIdentity(spawn)],
      { distance: 120 },
      200,
      0,
      null,
    );
    expect(visible(objects)).toHaveLength(0);
    expect(presentation.getPresentedCollectibleCount()).toBe(0);

    presentation.sync([createSpawn('later', 900)], [], { distance: 300 }, 200, 0, null);
    expect(objects).toHaveLength(1);
    expect(visible(objects)[0]?.x).toBe(800);
  });

  it('releases its sprites and ignores later synchronization', () => {
    const { objects, scene } = createDisplayScene();
    const presentation = new GeneratedCollectiblePresentation(scene);
    const spawn = createSpawn('safe', 500);

    presentation.sync([spawn], [], { distance: 100 }, 200, 0, null);
    presentation.destroy();
    presentation.destroy();
    presentation.sync([spawn], [], { distance: 120 }, 200, 0, null);

    expect(objects).toHaveLength(1);
    expect(objects[0]?.destroyed).toBe(true);
    expect(presentation.getPresentedCollectibleCount()).toBe(0);
  });
});
