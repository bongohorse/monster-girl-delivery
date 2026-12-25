import { createEncounterProfile } from '../../src/generation/EncounterProfile';

/** Explicit neutral metadata for tests whose subject is not encounter policy. */
export const TEST_ENCOUNTER_PROFILE = createEncounterProfile({
  minimumTierIndex: 0,
  pacingIntensities: ['breather', 'low', 'medium', 'high'],
  pressureCost: 1,
  readabilityCost: 1,
  varietyFamilyId: 'test-static',
});
