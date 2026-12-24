import { describe, expect, it } from 'vitest';
import { resolveAftermathGlide, resolveTumble } from '../../src/entities/CourierTumble';

describe('courier tumble', () => {
  it.each([0, 120, 334])(
    'is thrown up first and rests on the street from %i units',
    (clearance) => {
      expect(resolveTumble(0, clearance)).toMatchObject({ offsetY: 0 });
      expect(resolveTumble(0.08, clearance).offsetY).toBeLessThan(0);
      const rest = resolveTumble(3, clearance);
      expect(rest.offsetY).toBeGreaterThanOrEqual(clearance);
      expect(rest.offsetY).toBeLessThan(clearance + 6);
      expect(resolveTumble(4, clearance)).toEqual(rest);
    },
  );

  it('lets the world glide to a halt', () => {
    expect(resolveAftermathGlide(0, 400)).toBe(0);
    const early = resolveAftermathGlide(0.2, 400);
    const late = resolveAftermathGlide(3, 400);
    expect(early).toBeGreaterThan(0);
    expect(late).toBeGreaterThan(early);
    expect(resolveAftermathGlide(4, 400) - late).toBeLessThan(0.1);
  });
});
