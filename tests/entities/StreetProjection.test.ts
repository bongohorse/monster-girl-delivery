import { describe, expect, it } from 'vitest';
import {
  getStreetDepth,
  getStreetScale,
  getWaterScale,
  PAVEMENT_BACK,
  PAVEMENT_FRONT,
  STREET_BOTTOM,
  STREET_CAMERA,
  STREET_MARGIN,
  WATER_HORIZON,
} from '../../src/entities/StreetProjection';

/** What a camera with these settings shows of a point on the ground, in units of the picture. */
const project = (depth: number) => {
  const { fieldOfView, pitch, y, z } = STREET_CAMERA;
  const height = PAVEMENT_BACK - STREET_BOTTOM + STREET_MARGIN * 2;
  const focus = height / 2 / Math.tan((fieldOfView * Math.PI) / 360);
  const ahead = (z - depth) * Math.cos(pitch) - y * Math.sin(pitch);
  const up = -y * Math.cos(pitch) - (z - depth) * Math.sin(pitch);
  return { rise: (PAVEMENT_BACK + STREET_BOTTOM) / 2 + (focus * up) / ahead, scale: focus / ahead };
};

describe('street projection', () => {
  it('draws the line below her feet at the size and speed of the run', () => {
    expect(getStreetScale(0)).toBe(1);
    expect(getStreetDepth(0)).toBeCloseTo(0);
    expect(getWaterScale(0)).toBe(1);
  });

  it.each([PAVEMENT_BACK, 18, 0, PAVEMENT_FRONT])(
    'gives sprites at %i the place and size that the 3D street has there',
    (rise) => {
      const seen = project(getStreetDepth(rise));
      expect(seen.rise).toBeCloseTo(rise, 4);
      expect(seen.scale).toBeCloseTo(getStreetScale(rise), 4);
    },
  );

  it('lets the far shore move, but far slower than the pavement', () => {
    expect(getWaterScale(WATER_HORIZON)).toBeGreaterThan(0.1);
    expect(getWaterScale(WATER_HORIZON)).toBeLessThan(getStreetScale(PAVEMENT_BACK) / 2);
  });
});
