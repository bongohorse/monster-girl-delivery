import { describe, expect, it } from 'vitest';
import {
  DROP_DELAY_SECONDS,
  resolveAftermathGlide,
  resolveDrop,
  resolveTumble,
} from '../../src/entities/CourierTumble';

describe('courier tumble', () => {
  it.each([0, 120, 334])(
    'is thrown up first and rests on the street from %i units',
    (clearance) => {
      expect(resolveTumble(0, clearance)).toMatchObject({ offsetY: 0 });
      expect(resolveTumble(0.08, clearance).offsetY).toBeLessThan(0);
      const rest = resolveTumble(3, clearance);
      expect(rest.offsetY).toBeGreaterThanOrEqual(clearance);
      expect(rest.offsetY).toBeLessThan(clearance + 6);
      const later = resolveTumble(4, clearance);
      expect(later).toEqual({ ...rest, restSeconds: later.restSeconds });
      expect(later.restSeconds).toBeCloseTo(rest.restSeconds + 1);
      expect(rest.impacts).toBeGreaterThan(1);
    },
  );

  it('drops the parcel on her head only after she lies still, then lets it roll to the street', () => {
    const before = resolveDrop(DROP_DELAY_SECONDS - 0.01, 400, 17);
    const knock = resolveDrop(DROP_DELAY_SECONDS, 400, 17);
    const settled = resolveDrop(DROP_DELAY_SECONDS + 5, 400, 17);
    expect(resolveDrop(0, 400, 17).y).toBeLessThan(-400);
    expect(before.hasHit).toBe(false);
    expect(knock.hasHit).toBe(true);
    expect(Math.abs(knock.y - before.y)).toBeLessThan(20);
    expect(settled.y).toBeCloseTo(17);
    expect(settled.x).toBeLessThan(knock.x);
  });

  it('lets the world glide to a halt', () => {
    expect(resolveAftermathGlide(0, 400)).toBe(0);
    const early = resolveAftermathGlide(0.2, 400);
    const late = resolveAftermathGlide(3, 400);
    expect(early).toBeGreaterThan(0);
    expect(late).toBeGreaterThan(early);
    expect(resolveAftermathGlide(4, 400) - late).toBeLessThan(0.2);
  });
});
