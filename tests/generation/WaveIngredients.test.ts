import { describe, expect, it } from 'vitest';
import { PROTOTYPE_WAVE_TUNING } from '../../src/config/DeliveryTuning';
import { PROTOTYPE_M6_TRIAL_HAZARD_PATTERN_CATALOG } from '../../src/generation/M6MoltenSpikeTrial';
import {
  combinesWaveIngredients,
  fitsWaveIngredients,
  getWaveIngredients,
} from '../../src/generation/WaveIngredients';
import type { PacingIntensity } from '../../src/pacing/PacingSystem';

const waves = (seed: number, count: number) =>
  Array.from({ length: count }, (_, wave) =>
    getWaveIngredients(seed, (wave + 0.5) * PROTOTYPE_WAVE_TUNING.distance).join('+'),
  );

describe('WaveIngredients', () => {
  it('gives ten waves in a row ten different themes', () => {
    for (let seed = 1; seed <= 50; seed += 1) {
      const themes = waves(seed, 20);
      expect(new Set(themes.slice(0, 10)).size).toBe(10);
      expect(new Set(themes.slice(10)).size).toBe(10);
    }
  });

  it('never gives two waves in a row the same theme, also when all ten start over', () => {
    for (let seed = 1; seed <= 200; seed += 1) {
      const themes = waves(seed, 40);
      expect(themes.filter((theme, wave) => theme === themes[wave - 1])).toEqual([]);
    }
  });

  it('opens every run without lasers and missiles, but not always with the same theme', () => {
    const openings = Array.from({ length: 50 }, (_, seed) => waves(seed + 1, 1)[0] ?? '');
    for (const opening of openings) expect(opening).not.toMatch(/laser|missile/);
    expect(new Set(openings).size).toBe(3);
  });

  it('gives every theme enough encounters of its own and one that combines it at the peak', () => {
    for (const theme of new Set(waves(1, 10))) {
      const pair = theme.split('+') as unknown as ReturnType<typeof getWaveIngredients>;
      const families = (matches: typeof fitsWaveIngredients, intensity: PacingIntensity) =>
        new Set(
          PROTOTYPE_M6_TRIAL_HAZARD_PATTERN_CATALOG.filter(
            (pattern) =>
              matches(pattern, pair) && pattern.profile.pacingIntensities.includes(intensity),
          ).map(({ profile }) => profile.varietyFamilyId),
        ).size;
      expect(families(fitsWaveIngredients, 'medium'), theme).toBeGreaterThanOrEqual(8);
      expect(families(combinesWaveIngredients, 'high'), theme).toBeGreaterThanOrEqual(1);
    }
  });
});
