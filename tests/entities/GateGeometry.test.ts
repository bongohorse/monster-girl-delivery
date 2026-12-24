import { describe, expect, it } from 'vitest';
import {
  createGateHalf,
  GATE_HALF_WIDTH,
  GATE_REACH,
  type GateShape,
} from '../../src/entities/GateGeometry';

const SIDES = ['back', 'front'] as const;

const readTriangles = ({ normals, vertices }: Readonly<GateShape>) =>
  Array.from({ length: vertices.length / 9 }, (_, index) => {
    const [ax = 0, ay = 0, az = 0, bx = 0, by = 0, bz = 0, cx = 0, cy = 0, cz = 0] = vertices.slice(
      index * 9,
      index * 9 + 9,
    );
    const [ux, uy, uz, vx, vy, vz] = [bx - ax, by - ay, bz - az, cx - ax, cy - ay, cz - az];
    const [nx = 0, ny = 0, nz = 0] = normals.slice(index * 9, index * 9 + 3);
    const facing = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx] as const;
    return { along: facing[0] * nx + facing[1] * ny + facing[2] * nz, nx, ny, nz };
  });

describe('createGateHalf', () => {
  it.each(SIDES)('keeps the %s half inside the picture drawn for it', (side) => {
    const [far, near] = GATE_REACH[side];
    for (const { vertices } of Object.values(createGateHalf(side))) {
      expect(vertices.length).toBeGreaterThan(0);
      for (let index = 0; index < vertices.length; index += 3) {
        expect(Math.abs(vertices[index] ?? 0)).toBeLessThanOrEqual(GATE_HALF_WIDTH);
        expect(vertices[index + 2]).toBeGreaterThanOrEqual(far);
        expect(vertices[index + 2]).toBeLessThanOrEqual(near);
      }
    }
  });

  it.each(SIDES)('leaves the way through the %s half open for the whole flight', (side) => {
    for (const { vertices } of Object.values(createGateHalf(side))) {
      for (let index = 0; index < vertices.length; index += 3) {
        const y = vertices[index + 1] ?? 0;
        const z = vertices[index + 2] ?? 0;
        if (y > 0 && y < 300) expect(Math.abs(z)).toBeGreaterThan(25);
      }
    }
  });

  it('winds every triangle the way its normal points, so no stone shows a hole', () => {
    for (const side of SIDES) {
      for (const shape of Object.values(createGateHalf(side))) {
        for (const { along, nx, ny, nz } of readTriangles(shape)) {
          expect(along).toBeGreaterThan(0);
          expect(Math.hypot(nx, ny, nz)).toBeCloseTo(1, 6);
        }
      }
    }
  });
});
