import { describe, expect, it } from 'vitest';
import {
  createBitmapCollectiblePaths,
  createUniformPolylineCollectiblePath,
} from '../../src/generation/CollectibleFormationGenerator';

const distancesBetweenPoints = (
  points: ReadonlyArray<Readonly<{ runDistance: number; y: number }>>,
): number[] =>
  points.slice(1).map((point, index) => {
    const previous = points[index];
    if (!previous) {
      throw new Error('Missing previous collectible point.');
    }
    return Math.hypot(point.runDistance - previous.runDistance, point.y - previous.y);
  });

describe('CollectibleFormationGenerator', () => {
  it('resamples an authored climb with nearly equal visual coin-to-coin distance', () => {
    const path = createUniformPolylineCollectiblePath({
      id: 'uniform-climb',
      intent: 'safe-guide',
      spacing: 32,
      controlPoints: [
        { runDistance: 0, y: 200 },
        { runDistance: 100, y: 100 },
        { runDistance: 220, y: 100 },
      ],
    });

    const distances = distancesBetweenPoints(path.points);
    const average = distances.reduce((sum, distance) => sum + distance, 0) / distances.length;
    expect(path.points.length).toBeGreaterThan(6);
    // Samples are equal by travelled polyline distance. A segment that straddles a sharp authored
    // corner has a slightly shorter straight-line chord, so allow a small sub-pixel-scale variance.
    expect(Math.max(...distances) - Math.min(...distances)).toBeLessThan(2.5);
    expect(average).toBeGreaterThan(28);
    expect(average).toBeLessThan(36);
  });

  it('turns deterministic ASCII art into dense reward rows suitable for text and shapes', () => {
    const first = createBitmapCollectiblePaths({
      id: 'heart',
      intent: 'safe-guide',
      bitmap: ['##.##', '#####', '.###.'],
      cellSpacingX: 16,
      cellSpacingY: 14,
      originRunDistance: 100,
      originY: 160,
    });
    const second = createBitmapCollectiblePaths({
      id: 'heart',
      intent: 'safe-guide',
      bitmap: ['##.##', '#####', '.###.'],
      cellSpacingX: 16,
      cellSpacingY: 14,
      originRunDistance: 100,
      originY: 160,
    });

    expect(first).toEqual(second);
    expect(first).toHaveLength(3);
    expect(first[0]?.points.map((point) => point.runDistance)).toEqual([100, 116, 148, 164]);
    expect(first.map((path) => path.points[0]?.y)).toEqual([160, 174, 188]);
  });
});
