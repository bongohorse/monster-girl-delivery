import { describe, expect, it } from 'vitest';
import { createPreloaderLayout } from '../../src/game/PreloaderLayout';

describe('Preloader layout', () => {
  it.each([
    [1_000, 480],
    [1_040, 480],
    [1_000, 750],
  ])('keeps courier, logo and progress on a %i by %i stage', (width, height) => {
    const { frame, hero, logo } = createPreloaderLayout(width, height, 0.5);
    expect(logo.x + logo.width / 2).toBeLessThan(width);
    expect(frame.x + frame.width / 2).toBeLessThan(width);
    expect(frame.y + frame.height).toBeLessThan(height);
    expect(hero.height).toBeLessThan(height);
    expect(hero.y).toBe(height / 2);
    expect(hero.x).toBeGreaterThan(0);
    expect(hero.x).toBeLessThan(logo.x - logo.width / 2);
  });

  it('fills the bar with the progress and never leaves its frame', () => {
    const widthAt = (progress: number) => createPreloaderLayout(1_000, 480, progress).fill.width;
    const { fill, frame } = createPreloaderLayout(1_000, 480, 1);
    expect(fill.x).toBeGreaterThan(frame.x - frame.width / 2);
    expect(fill.x + fill.width).toBeLessThan(frame.x + frame.width / 2);
    expect(widthAt(0.5)).toBeCloseTo(fill.width / 2);
    expect(widthAt(7)).toBe(fill.width);
    expect(widthAt(-1)).toBe(widthAt(0));
    expect(widthAt(Number.NaN)).toBe(widthAt(0));
    expect(widthAt(0)).toBeGreaterThan(0);
  });
});
