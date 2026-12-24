import { describe, expect, it } from 'vitest';
import { GATE_OPENING_LIMIT, resolveGateOpenings } from '../../src/entities/GateOpenings';
import type { HazardSpan } from '../../src/entities/HazardPlaces';

const LEFT = 400;
const RIGHT = 480;
const HEIGHT = 480;
const mineAt = (x: number, y = 200): HazardSpan => ({ from: { x, y }, radius: 40, to: { x, y } });

/** How far a point of the pillar lies outside every opening, as its shader works it out. */
const readDistance = (spans: ReadonlyArray<HazardSpan>, x: number, y: number): number => {
  const { lines, radii } = resolveGateOpenings(spans, LEFT, RIGHT, HEIGHT);
  return Math.min(
    ...radii.map((radius, index) => {
      const [ax = 0, ay = 0, bx = 0, by = 0] = lines.slice(index * 4, index * 4 + 4);
      const square = (bx - ax) ** 2 + (by - ay) ** 2;
      const along = ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / Math.max(square, 1e-4);
      const share = Math.max(0, Math.min(1, along));
      return Math.hypot(x - ax - (bx - ax) * share, y - ay - (by - ay) * share) - radius;
    }),
  );
};

describe('GateOpenings', () => {
  it('keeps the pillar closed while nothing is behind it', () => {
    for (const spans of [[], [mineAt(LEFT - 100), mineAt(RIGHT + 100)]]) {
      expect(readDistance(spans, 440, 200)).toBeGreaterThan(1_000);
    }
  });

  it('opens it over the whole shape of a danger and nowhere else', () => {
    const beam: HazardSpan = { from: { x: 34, y: 300 }, radius: 30, to: { x: 1_000, y: 300 } };
    const spans = [mineAt(450, 100), beam];
    expect(readDistance(spans, 450, 139)).toBeLessThan(0);
    expect(readDistance(spans, 401, 300)).toBeLessThan(0);
    expect(readDistance(spans, 440, 200)).toBeGreaterThan(50);
  });

  it('opens completely rather than hide one danger too many', () => {
    const swarm = Array.from({ length: GATE_OPENING_LIMIT + 1 }, (_, index) =>
      mineAt(440, 20 + index * 10),
    );
    for (const x of [LEFT, 440, RIGHT]) {
      for (const y of [0, 240, HEIGHT]) expect(readDistance(swarm, x, y)).toBeLessThan(0);
    }
  });
});
