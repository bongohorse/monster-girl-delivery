import { describe, expect, it } from 'vitest';
import { formatCount, formatMeters } from '../../src/ui/GameText';

describe('player-facing numbers', () => {
  it('shows run units as whole meters with English digit groups', () => {
    expect(formatMeters(0)).toBe('0 m');
    expect(formatMeters(9.99)).toBe('0 m');
    expect(formatMeters(12_349)).toBe('1,234 m');
    expect(formatMeters(12_345_678)).toBe('1,234,567 m');
    expect(formatMeters(-5)).toBe('0 m');
    expect(formatCount(1_000)).toBe('1,000');
  });
});
