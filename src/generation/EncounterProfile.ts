import { PACING_INTENSITIES, type PacingIntensity } from '../pacing/PacingSystem';

/**
 * Policy-facing pattern metadata only. Geometry, fairness, behavior state, and presentation remain
 * owned by their existing systems. Cost values use PROTOTYPE whole units from zero through ten.
 */
export interface EncounterProfile {
  /** The first difficulty tier that may use this encounter. */
  readonly minimumTierIndex: number;
  readonly pacingIntensities: ReadonlyArray<PacingIntensity>;
  readonly pressureCost: number;
  readonly readabilityCost: number;
  readonly varietyFamilyId: string;
}

export const MAX_PROTOTYPE_ENCOUNTER_COST = 10;

const assertNonEmptyStableId = (id: string, name: string): void => {
  if (id.length === 0 || id !== id.trim()) {
    throw new TypeError(`${name} must be non-empty and have no surrounding whitespace.`);
  }
};

const assertValidPrototypeCost = (cost: number, name: string): void => {
  if (!Number.isSafeInteger(cost) || cost < 0 || cost > MAX_PROTOTYPE_ENCOUNTER_COST) {
    throw new RangeError(
      `${name} must be a safe integer from zero through ${MAX_PROTOTYPE_ENCOUNTER_COST}.`,
    );
  }
};

/** Validates and deeply snapshots deterministic, Phaser-independent encounter policy metadata. */
export const createEncounterProfile = (
  definition: Readonly<EncounterProfile>,
): Readonly<EncounterProfile> => {
  assertNonEmptyStableId(definition.varietyFamilyId, 'Encounter varietyFamilyId');
  if (!Number.isSafeInteger(definition.minimumTierIndex) || definition.minimumTierIndex < 0) {
    throw new RangeError('Encounter minimumTierIndex must be a non-negative safe integer.');
  }

  if (definition.pacingIntensities.length === 0) {
    throw new RangeError('Encounter pacingIntensities must contain at least one intensity.');
  }
  if (new Set(definition.pacingIntensities).size !== definition.pacingIntensities.length) {
    throw new TypeError('Encounter pacingIntensities must not contain duplicates.');
  }
  for (const intensity of definition.pacingIntensities) {
    if (!PACING_INTENSITIES.includes(intensity)) {
      throw new TypeError(`Unsupported encounter pacing intensity: ${intensity}`);
    }
  }

  assertValidPrototypeCost(definition.pressureCost, 'Encounter pressureCost');
  assertValidPrototypeCost(definition.readabilityCost, 'Encounter readabilityCost');

  return Object.freeze({
    minimumTierIndex: definition.minimumTierIndex,
    pacingIntensities: Object.freeze([...definition.pacingIntensities]),
    pressureCost: definition.pressureCost,
    readabilityCost: definition.readabilityCost,
    varietyFamilyId: definition.varietyFamilyId,
  });
};
