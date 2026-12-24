import { describe, expect, it } from 'vitest';
import { resolveResidentReaction } from '../../src/entities/ResidentReaction';

const flying = (height: number) => ({ crashSeconds: null, height });

describe('resolveResidentReaction', () => {
  it('ducks below a low courier and stands upright again behind her', () => {
    const squashes = [200, 60, 0, -60, -200].map(
      (ahead) => resolveResidentReaction(ahead, flying(115), 0).squash,
    );
    expect(squashes[0]).toBe(1);
    expect(squashes[2]).toBeLessThan(0.7);
    expect(squashes[1]).toBeGreaterThan(squashes[2] ?? 1);
    expect(squashes[4]).toBe(1);
    expect(resolveResidentReaction(0, flying(300), 0)).toMatchObject({ mood: 'cheers', squash: 1 });
  });

  it('leaps over a courier who runs along the pavement', () => {
    const jumps = [120, 80, 0, -80, -120].map(
      (ahead) => resolveResidentReaction(ahead, flying(28), 0).jump,
    );
    expect(jumps[2]).toBeGreaterThan(80);
    expect(jumps[1]).toBeLessThan(40);
    expect(jumps[1]).toBeCloseTo(jumps[3] ?? Number.NaN);
    expect(resolveResidentReaction(0, flying(28), 0).squash).toBe(1);
  });

  it('comes down smoothly when the courier takes off beside her', () => {
    const heads = Array.from({ length: 61 }, (_, step) => {
      const { jump, squash } = resolveResidentReaction(0, flying(20 + step * 3), 0);
      return jump + squash * 80;
    });
    for (const [index, head] of heads.slice(1).entries()) {
      expect(Math.abs(head - (heads[index] ?? 0))).toBeLessThan(10);
    }
  });

  it('is startled by a crash, then hurries over and keeps a small distance', () => {
    const crashed = (seconds: number, ahead = 500) =>
      resolveResidentReaction(ahead, { crashSeconds: seconds, height: 40 }, 0);
    expect(crashed(0.2)).toMatchObject({ hurrying: false, offsetX: -0 });
    expect(crashed(0.2).jump).toBeGreaterThan(20);
    expect(crashed(1.5)).toMatchObject({ hurrying: true, jump: 0 });
    expect(500 + crashed(20).offsetX).toBeCloseTo(104);
    expect(crashed(20).hurrying).toBe(false);
    // Someone who already stands close, or behind her, does not run through her.
    expect(crashed(20, 60).offsetX).toBe(-0);
    expect(-300 + crashed(20, -300).offsetX).toBeCloseTo(-104);
  });
});
