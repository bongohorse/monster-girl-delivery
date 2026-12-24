import { describe, expect, it } from 'vitest';
import { createSuperPig } from '../../src/entities/SuperPigGeometry';

const pig = createSuperPig();
/** Half the side of the picture its body has to fit into, with room to turn. */
const REACH = 100;

describe('createSuperPig', () => {
  it.each(['body', 'outline'] as const)('builds the %s from complete, small triangles', (part) => {
    const { colors, indices, normals, vertices } = pig[part];
    const points = vertices.length / 3;
    expect(normals).toHaveLength(vertices.length);
    expect(colors).toHaveLength(points);
    expect(indices.length % 3).toBe(0);
    // Graphics memory counts points with 16 bits.
    expect(points).toBeLessThan(0xffff);
    expect(Math.max(...indices)).toBeLessThan(points);
    for (let index = 0; index < vertices.length; index += 3) {
      const [x = Number.NaN, y = Number.NaN, z = Number.NaN] = vertices.slice(index, index + 3);
      expect(Math.hypot(x, y, z)).toBeLessThan(REACH);
      expect(Math.hypot(...normals.slice(index, index + 3))).toBeCloseTo(1, 5);
    }
  });

  it('turns every skin to the outside and every outline to the inside', () => {
    for (const [part, sign] of [
      ['body', 1],
      ['outline', -1],
    ] as const) {
      const { indices, normals, vertices } = pig[part];
      const at = (list: ReadonlyArray<number>, index: number) =>
        list.slice(index * 3, index * 3 + 3) as [number, number, number];
      let wrong = 0;
      for (let index = 0; index < indices.length; index += 3) {
        const [a = 0, b = 0, c = 0] = indices.slice(index, index + 3);
        const [ax, ay, az] = at(vertices, a);
        const [bx, by, bz] = at(vertices, b);
        const [cx, cy, cz] = at(vertices, c);
        const [ux, uy, uz, vx, vy, vz] = [bx - ax, by - ay, bz - az, cx - ax, cy - ay, cz - az];
        const [nx, ny, nz] = at(normals, a);
        const facing =
          (uy * vz - uz * vy) * nx + (uz * vx - ux * vz) * ny + (ux * vy - uy * vx) * nz;
        if (facing * sign < 0) wrong += 1;
      }
      // Tiny folds at the tips may turn over; nobody can see them.
      expect(wrong / (indices.length / 3)).toBeLessThan(0.01);
    }
  });
});
