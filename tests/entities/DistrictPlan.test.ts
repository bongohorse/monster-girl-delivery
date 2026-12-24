import { describe, expect, it } from 'vitest';
import { resolveDistrictStretch } from '../../src/entities/DistrictPlan';
import { DISTRICTS } from '../../src/entities/GameArt';

describe('district plan', () => {
  it('lets every district begin where the last one ends and visits all of them', () => {
    let distance = 0;
    const visited: string[] = [];
    for (let index = 0; index <= DISTRICTS.length; index += 1) {
      const stretch = resolveDistrictStretch(distance, 0);
      visited.push(stretch.district);
      expect(stretch).toMatchObject({ index, start: distance });
      expect(stretch.end).toBeGreaterThan(distance);
      expect(resolveDistrictStretch(stretch.end - 1, 0).district).toBe(stretch.district);
      expect(resolveDistrictStretch(stretch.end, 0).district).toBe(stretch.next);
      expect(stretch.next).not.toBe(stretch.district);
      distance = stretch.end;
    }
    expect(new Set(visited).size).toBe(DISTRICTS.length);
  });

  it('starts later runs in another district', () => {
    const starts = DISTRICTS.map((_, run) => resolveDistrictStretch(0, run).district);
    expect(new Set(starts).size).toBe(DISTRICTS.length);
  });
});
