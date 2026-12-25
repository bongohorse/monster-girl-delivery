import { describe, expect, it } from 'vitest';
import {
  type DragonMountFrame,
  DragonMountPresentation,
} from '../../src/entities/DragonMountPresentation';
import { createDisplayScene } from '../support/DisplayObjectFake';

const LANTERN = Object.freeze({ index: 0, runDistance: 4_900, y: 195 });

const createDragon = () => {
  const display = createDisplayScene();
  const dragon = new DragonMountPresentation(display.scene);
  const render = (seconds: number, overrides: Partial<DragonMountFrame> = {}): void => {
    for (let elapsed = 0; elapsed < seconds; elapsed += 1 / 60) {
      dragon.render({
        breathReady: false,
        courierX: 260,
        courierY: 200,
        elapsedSeconds: 1 / 60,
        lantern: null,
        projection: 0,
        riding: false,
        runDistance: 4_600,
        viewportWidth: 1_040,
        ...overrides,
      });
    }
  };
  return { ...display, dragon, render };
};

describe('dragon mount presentation', () => {
  it('shows the lantern where the run will touch it and nothing without one', () => {
    const { render, shown } = createDragon();
    render(0.1);
    expect(shown('dragon-lantern')).toHaveLength(0);
    render(0.1, { lantern: LANTERN });
    expect(shown('dragon-lantern')[0]?.x).toBe(560);
    expect(Math.abs((shown('dragon-lantern')[0]?.y ?? 0) - LANTERN.y)).toBeLessThanOrEqual(5);
    render(0.1, { lantern: LANTERN, runDistance: 2_000 });
    expect(shown('dragon-lantern')).toHaveLength(0);
  });

  it('carries the courier: head in front, tail behind, body below her', () => {
    const { render, shown } = createDragon();
    expect(shown('dragon-head')).toHaveLength(0);
    render(1, { riding: true });
    const head = shown('dragon-head')[0];
    const tail = shown('dragon-tail')[0];
    expect(head?.x).toBeGreaterThan(260);
    // Tail and all, it runs off the left edge of the screen.
    expect(tail?.x).toBeLessThan(0);
    for (const link of shown('dragon-body')) expect(link.y).toBeGreaterThan(200);
  });

  it('lets the tail follow the flight later than the head', () => {
    const { render, shown } = createDragon();
    render(1, { riding: true });
    const tailBefore = shown('dragon-tail')[0]?.y ?? 0;
    render(0.05, { riding: true, courierY: 120 });
    expect(shown('dragon-head')[0]?.y).toBeLessThan(150);
    expect(Math.abs((shown('dragon-tail')[0]?.y ?? 0) - tailBefore)).toBeLessThan(10);
    // It follows the path that was flown, however long the body is.
    for (const runDistance of [4_700, 5_400]) {
      render(1 / 60, { riding: true, courierY: 120, runDistance });
    }
    expect(shown('dragon-tail')[0]?.y).toBeLessThan(tailBefore - 60);
  });

  it('breathes its fire ahead of the head and never into the street', () => {
    const { dragon, render, shown } = createDragon();
    expect(dragon.getMouth()).toBeNull();
    render(1, { riding: true });
    const mouth = dragon.getMouth();
    expect(mouth?.x).toBeGreaterThan((shown('dragon-head')[0]?.x ?? 0) + 20);
    // A dive that ends on the street.
    for (let step = 1; step <= 20; step += 1) {
      const courierY = Math.min(362, 200 + step * 11);
      render(1 / 60, { riding: true, courierY, runDistance: 4_600 + step * 6 });
      const { rotation = 0, y = 0 } = dragon.getMouth() ?? {};
      expect(y + Math.tan(rotation) * 170).toBeLessThan(390);
    }
    render(0.1);
    expect(dragon.getMouth()).toBeNull();
  });

  it('tumbles apart equally fast at every frame rate and stands still in a pause', () => {
    const tumbled = (framesPerSecond: number) => {
      const { render, shown } = createDragon();
      render(1, { riding: true });
      const elapsedSeconds = 1 / framesPerSecond;
      const read = () => shown('dragon-body').map(({ rotation, x, y }) => ({ rotation, x, y }));
      for (let frame = 0; frame < framesPerSecond / 2; frame += 1) {
        render(1 / 60, { elapsedSeconds });
      }
      const links = read();
      render(0.5, { elapsedSeconds: 0 });
      expect(read()).toEqual(links);
      return links;
    };
    const links = tumbled(60);
    for (const framesPerSecond of [30, 120]) {
      tumbled(framesPerSecond).forEach(({ rotation }, index) => {
        expect(rotation).toBeCloseTo(links[index]?.rotation ?? Number.NaN, 6);
      });
    }
  });

  it('falls apart after the hit, disappears and can be called again', () => {
    const { dragon, objects, render, shown } = createDragon();
    render(1, { riding: true });
    render(0.2);
    expect(shown('dragon-head')).toHaveLength(1);
    render(1.5);
    expect(shown('dragon-head')).toHaveLength(0);
    render(0.5, { riding: true });
    expect(shown('dragon-head')[0]).toMatchObject({ alpha: 1 });
    dragon.reset();
    expect(shown('dragon-body')).toHaveLength(0);
    dragon.destroy();
    expect(objects.every(({ destroyed }) => destroyed)).toBe(true);
  });
});
