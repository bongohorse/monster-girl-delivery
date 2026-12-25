import { PROTOTYPE_PLAYER_COLLISION_EXTENTS } from '../systems/HazardCollision';
import { createUniformPolylineCollectiblePath } from './CollectibleFormationGenerator';
import { spike } from './EncounterParts';
import { ENDLESS_ENCOUNTER_SEGMENTS } from './EndlessEncounterCatalog';
import { createHazardPattern, type HazardPattern } from './HazardPattern';
import { M5_AUTHORED_PRESSURE_ENCOUNTER_SEGMENTS } from './M5AuthoredPressureEncounterSegments';
import { PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS } from './PatternValidator';
import { stepSeededPrng } from './SeededPrng';

/** One static encounter to judge the trial asset in the actual Endless run. */
export const M6_MOLTEN_SPIKE_TRIAL = createHazardPattern({
  id: 'm6-trial-molten-spike-upper',
  runLength: 640,
  profile: {
    minimumTierIndex: 0,
    pacingIntensities: ['low', 'medium', 'high'],
    pressureCost: 1,
    readabilityCost: 2,
    varietyFamilyId: 'm6-trial-molten-spike',
  },
  entries: [spike('molten-spike-upper', 280, 110)],
  collectiblePaths: [
    createUniformPolylineCollectiblePath({
      id: 'spike-lower-safe-guide',
      intent: 'safe-guide',
      spacing: 48,
      controlPoints: [
        { runDistance: 64, y: 235 },
        { runDistance: 576, y: 235 },
      ],
    }),
  ],
});

/** Everything a run can choose from. */
export const PROTOTYPE_M6_TRIAL_HAZARD_PATTERN_CATALOG = Object.freeze([
  ...ENDLESS_ENCOUNTER_SEGMENTS,
  ...M5_AUTHORED_PRESSURE_ENCOUNTER_SEGMENTS,
  M6_MOLTEN_SPIKE_TRIAL,
]);

/**
 * Moves the single mine to a height drawn from the existing seeded state; the run's own draws stay
 * as they are. The guide route stays fixed, so heights that would leave no room for it are left out.
 */
export const placeMoltenSpike = (
  pattern: Readonly<HazardPattern>,
  prngState: number,
): Readonly<HazardPattern> => {
  const entry = pattern.entries[0];
  const guideY = pattern.collectiblePaths?.[0]?.points[0]?.y;
  if (!entry || guideY === undefined) {
    throw new Error('The single mine must have one entry and one guide route.');
  }
  // The first output also selects the catalog index. Use the next output for height so
  // selecting the last catalog slot does not restrict spikes to high random fractions.
  const fraction = stepSeededPrng(stepSeededPrng(prngState).state).value / 0x1_0000_0000;
  const { playableBottom, playableTop } = PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS;
  const halfHeight = (entry.hitbox.bottom - entry.hitbox.top) / 2;
  // Match the visible spike margin (1.5 times its logical box).
  const minimum = playableTop + halfHeight * 1.5;
  const maximum = playableBottom - halfHeight * 1.5;
  const clearance =
    halfHeight +
    Math.max(PROTOTYPE_PLAYER_COLLISION_EXTENTS.top, PROTOTYPE_PLAYER_COLLISION_EXTENTS.bottom) +
    8;
  const lowerStart = Math.max(minimum, guideY + clearance);
  const upperSpan = Math.max(0, Math.min(maximum, guideY - clearance) - minimum);
  const lowerSpan = Math.max(0, maximum - lowerStart);
  const offset = fraction * (upperSpan + lowerSpan);
  const centerY = offset < upperSpan ? minimum + offset : lowerStart + offset - upperSpan;
  return createHazardPattern({
    ...pattern,
    entries: [
      {
        ...entry,
        hitbox: { ...entry.hitbox, top: centerY - halfHeight, bottom: centerY + halfHeight },
      },
    ],
  });
};
