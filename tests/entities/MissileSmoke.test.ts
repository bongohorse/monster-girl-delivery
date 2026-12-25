import { describe, expect, it } from 'vitest';
import { MissileSmoke, type SmokeSource } from '../../src/entities/MissileSmoke';
import { createDisplayScene } from '../support/DisplayObjectFake';

const PLAYER_X = 300;

/** A rocket on its way to the left for one second, drawn at the given frame rate. */
const fly = (framesPerSecond: number) => {
  const { objects, scene } = createDisplayScene();
  const smoke = new MissileSmoke(scene);
  let end: Readonly<SmokeSource> | null = null;
  for (let frame = 0; frame <= framesPerSecond; frame += 1) {
    const seconds = frame / framesPerSecond;
    end = smoke.trail(end, { runDistance: 1_200 - seconds * 520, y: 200 }, seconds);
    smoke.render({ distance: 0, simulationSeconds: seconds }, PLAYER_X);
  }
  const shown = () => objects.filter(({ visible, destroyed }) => visible && !destroyed);
  return { shown, smoke };
};

describe('MissileSmoke', () => {
  it.each([30, 60, 144])('leaves a trail without holes at %i frames per second', (rate) => {
    const { shown } = fly(rate);
    const places = shown()
      .map(({ x }) => x)
      .sort((first, second) => first - second);
    expect(places.length).toBeGreaterThan(30);
    places.slice(1).forEach((x, index) => {
      expect(x - (places[index] ?? 0)).toBeLessThan(45);
    });
  });

  it('rises, stays behind in the street and dissolves', () => {
    const { shown, smoke } = fly(60);
    const [puff] = shown();
    if (!puff) throw new Error('Expected smoke.');
    const before = { ...puff };
    smoke.render({ distance: 100, simulationSeconds: 1.4 }, PLAYER_X);
    expect(puff.y).toBeLessThan(before.y);
    expect(puff.alpha).toBeLessThan(before.alpha);
    expect(puff.x).toBeLessThan(before.x - 80);
    smoke.render({ distance: 100, simulationSeconds: 4 }, PLAYER_X);
    expect(shown()).toHaveLength(0);
  });

  it('is gone for good as soon as a retry starts the clock again', () => {
    const { shown, smoke } = fly(60);
    for (const simulationSeconds of [0, 0.3, 0.8, 1.2, 2]) {
      smoke.render({ distance: 0, simulationSeconds }, PLAYER_X);
      expect(shown()).toHaveLength(0);
    }
  });
});
