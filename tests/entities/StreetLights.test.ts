import { describe, expect, it } from 'vitest';
import { StreetLights } from '../../src/entities/StreetLights';

const light = { color: 0xffffff, height: 50, intensity: 2, radius: 200, rise: 0, x: 0 };

describe('street lights', () => {
  it('keeps the brightest ones when more shine than the street can show', () => {
    const lights = new StreetLights();
    lights.begin();
    lights.add({ ...light, x: 1 });
    lights.add({ ...light, intensity: 5, x: 2 });
    lights.add({ ...light, height: 190, intensity: 5, x: 3 });
    expect(lights.strongest(2).map(({ x }) => x)).toEqual([2, 1]);
  });

  it('gives no place to a light that is too high to reach the ground', () => {
    const lights = new StreetLights();
    lights.add({ ...light, height: 200 });
    expect(lights.strongest(4)).toHaveLength(0);
  });
});
