import { describe, expect, it } from 'vitest';
import { ViewportService } from '../../src/core/ViewportService';
import { formatCount, formatMeters } from '../../src/ui/GameText';
import { getUiScale } from '../../src/ui/GameTextStyle';

describe('player-facing numbers', () => {
  it('shows run units as whole meters with German digit groups', () => {
    expect(formatMeters(0)).toBe('0 m');
    expect(formatMeters(9.99)).toBe('0 m');
    expect(formatMeters(12_349)).toBe('1.234 m');
    expect(formatMeters(12_345_678)).toBe('1.234.567 m');
    expect(formatMeters(-5)).toBe('0 m');
    expect(formatCount(1_000)).toBe('1.000');
  });

  it('keeps phone sizes and enlarges the interface on tall screens up to a limit', () => {
    const scaleAt = (height: number) => getUiScale(new ViewportService(844, height).getSnapshot());
    expect(scaleAt(320)).toBe(1);
    expect(scaleAt(390)).toBe(1);
    expect(scaleAt(585)).toBeCloseTo(1.5);
    expect(scaleAt(1_600)).toBe(1.7);
  });

  it('shrinks the interface only where the window is too narrow for the result card', () => {
    const scaleAt = (width: number, height: number) =>
      getUiScale(new ViewportService(width, height).getSnapshot());
    for (const [width, height] of [
      [390, 844],
      [360, 640],
      [820, 1_180],
    ] as const) {
      expect(scaleAt(width, height) * 380).toBeLessThan(width);
    }
    expect(scaleAt(568, 320)).toBe(1);
  });
});
