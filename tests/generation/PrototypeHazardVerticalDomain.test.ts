import { describe, expect, it } from 'vitest';
import { PROTOTYPE_LOGICAL_FLIGHT_BOUNDS } from '../../src/game/PrototypeFlightLayout';
import { createHazardPattern } from '../../src/generation/HazardPattern';
import { M5_SEGMENT_ZAPPER_HORIZONTAL_UPPER } from '../../src/generation/M5AuthoredSingleEncounterSegments';
import { PROTOTYPE_M6_TRIAL_HAZARD_PATTERN_CATALOG } from '../../src/generation/M6MoltenSpikeTrial';
import { PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS } from '../../src/generation/PatternValidator';
import {
  PROTOTYPE_MISSILE_PATTERN,
  PROTOTYPE_TARGET_LOCK_STRIKE_PATTERN,
} from '../../src/generation/PrototypeHazardPatternFixtures';
import { createPrototypeHazardVerticalDomain } from '../../src/generation/PrototypeHazardVerticalDomain';
import { PROTOTYPE_PLAYER_COLLISION_EXTENTS } from '../../src/systems/HazardCollision';

const getPattern = (
  catalog: ReturnType<typeof createPrototypeHazardVerticalDomain>['catalog'],
  patternId: string,
) => {
  const pattern = catalog.find((candidate) => candidate.id === patternId);
  if (!pattern) {
    throw new Error(`Missing test pattern: ${patternId}`);
  }
  return pattern;
};

const getEntry = (
  catalog: ReturnType<typeof createPrototypeHazardVerticalDomain>['catalog'],
  patternId: string,
  entryId: string,
) => {
  const entry = getPattern(catalog, patternId).entries.find(
    (candidate) => candidate.id === entryId,
  );
  if (!entry) {
    throw new Error(`Missing test entry: ${patternId}/${entryId}`);
  }
  return entry;
};

describe('prototype hazard vertical domain', () => {
  it('preserves the authored live catalog and validation contract exactly', () => {
    const domain = createPrototypeHazardVerticalDomain(PROTOTYPE_LOGICAL_FLIGHT_BOUNDS);

    expect(domain.catalog).toBe(PROTOTYPE_M6_TRIAL_HAZARD_PATTERN_CATALOG);
    expect(domain.constraints).toBe(PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS);
    expect(domain.mapAuthoredCenterY(195)).toBe(195);
  });

  it('distributes geometric hazard centers across added upper flight room without resizing hazards', () => {
    const bounds = { ceilingY: -272, floorY: 362 };
    const domain = createPrototypeHazardVerticalDomain(bounds, [
      M5_SEGMENT_ZAPPER_HORIZONTAL_UPPER,
    ]);
    const authored = getEntry(
      [M5_SEGMENT_ZAPPER_HORIZONTAL_UPPER],
      'm5-segment-zapper-horizontal-upper',
      'upper-horizontal-zapper',
    );
    const adapted = getEntry(
      domain.catalog,
      'm5-segment-zapper-horizontal-upper',
      'upper-horizontal-zapper',
    );
    const authoredCenter = (authored.hitbox.top + authored.hitbox.bottom) / 2;
    const adaptedCenter = (adapted.hitbox.top + adapted.hitbox.bottom) / 2;

    expect(domain.constraints.playableTop).toBe(-252);
    expect(domain.constraints.playableBottom).toBe(342);
    expect(adaptedCenter).toBeCloseTo(domain.mapAuthoredCenterY(authoredCenter), 10);
    expect(adapted.hitbox.bottom - adapted.hitbox.top).toBe(
      authored.hitbox.bottom - authored.hitbox.top,
    );
    expect(adapted.hitbox.left).toBe(authored.hitbox.left);
    expect(adapted.hitbox.right).toBe(authored.hitbox.right);
    expect(adaptedCenter).toBeLessThan(authoredCenter);
  });

  it('keeps floor and ceiling lanes dangerous on every supported screen height', () => {
    for (const ceilingY of [28, 6, -60, -272, -382]) {
      const bounds = { ceilingY, floorY: 362 };
      const domain = createPrototypeHazardVerticalDomain(bounds);
      const reaches = (laneY: number): boolean =>
        domain.catalog.some((pattern) =>
          pattern.entries.some(
            ({ hitbox }) =>
              hitbox.bottom > laneY - PROTOTYPE_PLAYER_COLLISION_EXTENTS.top &&
              hitbox.top < laneY + PROTOTYPE_PLAYER_COLLISION_EXTENTS.bottom,
          ),
        );
      expect(reaches(bounds.floorY)).toBe(true);
      expect(reaches(bounds.ceilingY)).toBe(true);

      // Mapping stays continuous and monotonic, so authored corridors never fold over.
      let previous = Number.NEGATIVE_INFINITY;
      for (let authoredY = 20; authoredY <= 370; authoredY += 5) {
        const mapped = domain.mapAuthoredCenterY(authoredY);
        expect(mapped).toBeGreaterThan(previous);
        previous = mapped;
      }
    }
  });

  it('preserves authored reaction policy while adapting a non-baseline vertical domain', () => {
    const pattern = createHazardPattern({
      id: 'reaction-policy-domain-test',
      runLength: 400,
      profile: {
        behaviorTags: ['static-barrier'],
        difficultyTierRange: { minimumTierIndex: 0, maximumTierIndex: null },
        pacingIntensities: ['low'],
        pressureCost: 1,
        readabilityCost: 1,
        varietyFamilyId: 'reaction-policy-domain-test',
      },
      entries: [
        {
          id: 'policy-hazard',
          type: 'placeholder-barrier',
          hitbox: { left: 120, right: 168, top: 160, bottom: 208 },
          reactionPolicy: { disable: 'destroy', destroy: 'immune' },
        },
      ],
    });
    const domain = createPrototypeHazardVerticalDomain({ ceilingY: -272, floorY: 362 }, [pattern]);

    expect(domain.catalog[0]?.entries[0]?.reactionPolicy).toEqual({
      disable: 'destroy',
      destroy: 'immune',
    });
  });

  it('expands target-lock coverage with the flight-bound edges while preserving strike size', () => {
    const bounds = { ceilingY: -272, floorY: 362 };
    const domain = createPrototypeHazardVerticalDomain(bounds, [PROTOTYPE_MISSILE_PATTERN]);
    const adapted = getEntry(
      domain.catalog,
      'prototype-target-lock-strike',
      'target-lock-strike-1',
    );

    expect(PROTOTYPE_TARGET_LOCK_STRIKE_PATTERN.entries[0]?.behavior.kind).toBe(
      'target-lock-strike',
    );
    expect(adapted.behavior.kind).toBe('target-lock-strike');
    if (adapted.behavior.kind !== 'target-lock-strike') {
      throw new Error('Expected target-lock behavior.');
    }

    expect(adapted.behavior.minimumTargetY).toBe(bounds.ceilingY);
    expect(adapted.behavior.maximumTargetY).toBe(bounds.floorY);
    expect(adapted.behavior.strikeHeight).toBe(48);
  });

  it('keeps catalog identity/order and produces deterministic geometry for the same logical domain', () => {
    const bounds = { ceilingY: -172, floorY: 362 };
    const first = createPrototypeHazardVerticalDomain(bounds);
    const second = createPrototypeHazardVerticalDomain(bounds);

    expect(first.catalog.map((pattern) => pattern.id)).toEqual(
      PROTOTYPE_M6_TRIAL_HAZARD_PATTERN_CATALOG.map((pattern) => pattern.id),
    );
    expect(first.catalog).toEqual(second.catalog);
    expect(first.constraints).toEqual(second.constraints);
    expect(PROTOTYPE_TARGET_LOCK_STRIKE_PATTERN.entries[0]?.behavior.kind).toBe(
      'target-lock-strike',
    );
    if (PROTOTYPE_TARGET_LOCK_STRIKE_PATTERN.entries[0]?.behavior.kind === 'target-lock-strike') {
      expect(PROTOTYPE_TARGET_LOCK_STRIKE_PATTERN.entries[0].behavior.minimumTargetY).toBe(72);
      expect(PROTOTYPE_TARGET_LOCK_STRIKE_PATTERN.entries[0].behavior.maximumTargetY).toBe(222);
    }
  });
});
