import { describe, expect, it } from 'vitest';
import { resolveResidentReaction } from '../../src/entities/ResidentReaction';

const flying = (height: number) => ({ crashSeconds: null, height });

describe('resolveResidentReaction', () => {
  it('ducks below a low courier and stands upright again behind her', () => {
    const squashes = [200, 60, 0, -60, -200].map(
      (ahead) => resolveResidentReaction(ahead, flying(60), 0).squash,
    );
    expect(squashes[0]).toBe(1);
    expect(squashes[2]).toBeLessThan(0.7);
    expect(squashes[1]).toBeGreaterThan(squashes[2] ?? 1);
    expect(squashes[4]).toBe(1);
    expect(resolveResidentReaction(0, flying(300), 0)).toMatchObject({ mood: 'cheers', squash: 1 });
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
