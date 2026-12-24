import { describe, expect, it } from 'vitest';
import { resolveDistrictStretch } from '../../src/entities/DistrictPlan';

const DISTRICTS = ['oldtown', 'metro', 'depot', 'rooftops'] as const;

describe('district plan', () => {
  it('switches exactly at the announced gate and never repeats a district in a row', () => {
    let distance = 0;
    const visited: string[] = [];
    for (let index = 0; index < 9; index += 1) {
      const { district, end, next } = resolveDistrictStretch(distance, 0, DISTRICTS);
      visited.push(district);
      expect(end).toBeGreaterThan(distance);
      expect(resolveDistrictStretch(end - 1, 0, DISTRICTS).district).toBe(district);
      expect(resolveDistrictStretch(end, 0, DISTRICTS).district).toBe(next);
      expect(next).not.toBe(district);
      distance = end;
    }
    expect(new Set(visited).size).toBe(DISTRICTS.length);
  });

  it('starts later runs in another district', () => {
    const starts = [0, 1, 2, 3].map((run) => resolveDistrictStretch(0, run, DISTRICTS).district);
    expect(new Set(starts).size).toBe(DISTRICTS.length);
  });
});
