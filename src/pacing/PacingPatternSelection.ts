import type { HazardPattern } from '../generation/HazardPattern';
import type { PacingSnapshot } from './PacingSystem';

/**
 * The patterns that suit the phase and end before it does, in catalog order. An empty result means
 * no match; callers leave recovery space or supply suitable content, never relax the limits.
 */
export const filterPatternsForPacing = (
  catalog: ReadonlyArray<Readonly<HazardPattern>>,
  pacing: Readonly<PacingSnapshot>,
  patternStartDistance: number,
): ReadonlyArray<Readonly<HazardPattern>> =>
  catalog.filter(
    ({ entries, profile, runLength }) =>
      profile.pacingIntensities.includes(pacing.intensity) &&
      entries.length <= pacing.maximumPatternEntries &&
      (entries.length / runLength) * 1_000 <= pacing.maximumHazardsPer1000Distance &&
      runLength <= pacing.phaseEndDistance - patternStartDistance,
  );
