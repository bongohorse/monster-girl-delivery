import { describe, expect, it } from 'vitest';
import { projectHazardHitboxToScreen } from '../../src/hazards/PrototypeHazard';
import { TEST_BARRIER } from '../support/HazardContacts';

describe('hazard projection', () => {
  it('derives deterministic screen movement from run distance and vertical offset', () => {
    const initial = projectHazardHitboxToScreen(TEST_BARRIER, { distance: 400 }, 200);
    const repeated = projectHazardHitboxToScreen(TEST_BARRIER, { distance: 400 }, 200);
    const advanced = projectHazardHitboxToScreen(TEST_BARRIER, { distance: 500 }, 200);
    const offset = projectHazardHitboxToScreen(TEST_BARRIER, { distance: 400 }, 200, 165);

    expect(initial).toEqual({ left: 1_000, right: 1_048, top: 147, bottom: 243 });
    expect(repeated).toEqual(initial);
    expect(advanced.left).toBe(initial.left - 100);
    expect(advanced.right).toBe(initial.right - 100);
    expect(offset).toEqual({ left: 1_000, right: 1_048, top: 147 + 165, bottom: 243 + 165 });
  });

  it('rejects non-finite presentation inputs', () => {
    expect(() => projectHazardHitboxToScreen(TEST_BARRIER, { distance: Number.NaN }, 200)).toThrow(
      RangeError,
    );
    expect(() =>
      projectHazardHitboxToScreen(TEST_BARRIER, { distance: 400 }, Number.POSITIVE_INFINITY),
    ).toThrow(RangeError);
    expect(() =>
      projectHazardHitboxToScreen(TEST_BARRIER, { distance: 400 }, 200, Number.NaN),
    ).toThrow(RangeError);
  });
});
