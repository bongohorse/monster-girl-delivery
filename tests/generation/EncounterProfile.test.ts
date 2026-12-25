import { describe, expect, it } from 'vitest';
import {
  createEncounterProfile,
  type EncounterProfile,
  MAX_PROTOTYPE_ENCOUNTER_COST,
} from '../../src/generation/EncounterProfile';

const VALID_PROFILE: Readonly<EncounterProfile> = Object.freeze({
  minimumTierIndex: 1,
  pacingIntensities: Object.freeze(['low', 'medium', 'high'] as const),
  pressureCost: 3,
  readabilityCost: 2,
  varietyFamilyId: 'static-offset-pair',
});

describe('encounter profile', () => {
  it('constructs deterministic, serializable policy metadata with explicit eligibility bounds', () => {
    const first = createEncounterProfile(VALID_PROFILE);
    const repeated = createEncounterProfile(VALID_PROFILE);

    expect(first).toEqual({
      minimumTierIndex: 1,
      pacingIntensities: ['low', 'medium', 'high'],
      pressureCost: 3,
      readabilityCost: 2,
      varietyFamilyId: 'static-offset-pair',
    });
    expect(repeated).toEqual(first);
    expect(JSON.stringify(repeated)).toBe(JSON.stringify(first));
    expect(JSON.parse(JSON.stringify(first))).toEqual(first);
  });

  it('deeply snapshots mutable source data and preserves stable variety-family identity', () => {
    const source = {
      minimumTierIndex: 0,
      pacingIntensities: ['breather', 'low'] as Array<'breather' | 'low'>,
      pressureCost: 0,
      readabilityCost: MAX_PROTOTYPE_ENCOUNTER_COST,
      varietyFamilyId: 'stable-family',
    };
    const first = createEncounterProfile(source);
    const repeated = createEncounterProfile(structuredClone(source));
    source.pacingIntensities.length = 0;

    expect(first).toEqual(repeated);
    expect(first.varietyFamilyId).toBe('stable-family');
    expect(first.pacingIntensities).toEqual(['breather', 'low']);
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(first.pacingIntensities)).toBe(true);
  });

  it('contains no viewport, Phaser, presentation, or mutable policy state', () => {
    const profile = createEncounterProfile(VALID_PROFILE);
    expect(JSON.stringify(profile)).not.toMatch(
      /viewport|screen|phaser|presentation|history|random/i,
    );
  });

  it.each([
    { name: 'negative tier', profile: { ...VALID_PROFILE, minimumTierIndex: -1 } },
    { name: 'fractional tier', profile: { ...VALID_PROFILE, minimumTierIndex: 0.5 } },
    { name: 'non-finite tier', profile: { ...VALID_PROFILE, minimumTierIndex: Number.NaN } },
    { name: 'negative pressure', profile: { ...VALID_PROFILE, pressureCost: -1 } },
    { name: 'non-finite pressure', profile: { ...VALID_PROFILE, pressureCost: Number.NaN } },
    { name: 'fractional readability', profile: { ...VALID_PROFILE, readabilityCost: 0.5 } },
    {
      name: 'non-finite readability',
      profile: { ...VALID_PROFILE, readabilityCost: Number.POSITIVE_INFINITY },
    },
    {
      name: 'cost above prototype range',
      profile: { ...VALID_PROFILE, pressureCost: MAX_PROTOTYPE_ENCOUNTER_COST + 1 },
    },
  ])('rejects invalid numeric metadata: $name', ({ profile }) => {
    expect(() => createEncounterProfile(profile as EncounterProfile)).toThrow(RangeError);
  });

  it('rejects empty, unknown, or duplicate eligibility metadata', () => {
    expect(() => createEncounterProfile({ ...VALID_PROFILE, varietyFamilyId: ' family ' })).toThrow(
      TypeError,
    );
    expect(() => createEncounterProfile({ ...VALID_PROFILE, pacingIntensities: [] })).toThrow(
      RangeError,
    );
    expect(() =>
      createEncounterProfile({ ...VALID_PROFILE, pacingIntensities: ['low', 'low'] }),
    ).toThrow(TypeError);
    expect(() =>
      createEncounterProfile({ ...VALID_PROFILE, pacingIntensities: ['unknown' as 'low'] }),
    ).toThrow(TypeError);
  });
});
