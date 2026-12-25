import { describe, expect, it } from 'vitest';
import { createHazardPattern, type HazardPatternEntry } from '../../src/generation/HazardPattern';
import {
  PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS,
  validatePattern,
} from '../../src/generation/PatternValidator';
import {
  PROTOTYPE_CORRIDOR_PATTERN,
  PROTOTYPE_HAZARD_PATTERN_FIXTURES,
} from '../../src/generation/PrototypeHazardPatternFixtures';
import {
  createPrototypeZapperBehavior,
  PROTOTYPE_ZAPPER_LENGTHS,
} from '../../src/hazards/PrototypeZapperHazard';
import { TEST_FLIGHT_TUNING, TEST_REACHABILITY_CONTEXT } from '../support/SimulationTuning';
import { TEST_ENCOUNTER_PROFILE } from '../support/TestEncounterProfile';

const createEntry = (
  id: string,
  left: number,
  right: number,
  top: number,
  bottom: number,
): Readonly<HazardPatternEntry> => ({
  behavior: { archetype: 'geometric', kind: 'static' },
  id,
  type: 'placeholder-barrier',
  hitbox: { left, right, top, bottom },
});

describe('validatePattern', () => {
  it('accepts the representative prototype fixtures under default constraints', () => {
    for (const pattern of PROTOTYPE_HAZARD_PATTERN_FIXTURES) {
      expect(validatePattern(pattern)).toEqual({ valid: true, issues: [] });
    }
  });

  it('rejects a vertical corridor below the prototype minimum with a structured reason', () => {
    const pattern = createHazardPattern({
      id: 'too-narrow',
      runLength: 300,
      profile: TEST_ENCOUNTER_PROFILE,
      entries: [createEntry('top', 100, 148, 48, 180), createEntry('bottom', 100, 148, 270, 342)],
    });

    expect(validatePattern(pattern)).toEqual({
      valid: false,
      issues: [
        {
          actual: 90,
          code: 'vertical-corridor-too-narrow',
          entryIds: ['top', 'bottom'],
          required: 96,
          runStart: 100,
          runEnd: 148,
        },
      ],
    });
  });

  it('rejects overlapping barriers that completely block the logical vertical route', () => {
    const pattern = createHazardPattern({
      id: 'blocked-route',
      runLength: 300,
      profile: TEST_ENCOUNTER_PROFILE,
      entries: [createEntry('top', 100, 148, 48, 220), createEntry('bottom', 100, 148, 200, 342)],
    });

    expect(validatePattern(pattern)).toEqual({
      valid: false,
      issues: [
        {
          actual: 0,
          code: 'vertical-route-blocked',
          entryIds: ['top', 'bottom'],
          required: 96,
          runStart: 100,
          runEnd: 148,
        },
      ],
    });
  });

  it('validates a moving hazard against its full swept vertical extent', () => {
    const pattern = createHazardPattern({
      id: 'moving-too-narrow',
      runLength: 300,
      profile: TEST_ENCOUNTER_PROFILE,
      entries: [
        {
          behavior: {
            amplitudeY: 100,
            archetype: 'geometric',
            cycleDistance: 400,
            kind: 'vertical-patrol',
            phaseOffset: 0,
          },
          id: 'moving-wall',
          type: 'placeholder-barrier',
          hitbox: { left: 100, right: 148, top: 150, bottom: 200 },
        },
      ],
    });

    expect(validatePattern(pattern)).toEqual({
      valid: false,
      issues: [
        {
          actual: 42,
          code: 'vertical-corridor-too-narrow',
          entryIds: ['moving-wall'],
          required: 96,
          runStart: 100,
          runEnd: 148,
        },
      ],
    });
  });

  it('rejects insufficient logical reaction spacing between encounter groups', () => {
    const pattern = createHazardPattern({
      id: 'too-close',
      runLength: 400,
      profile: TEST_ENCOUNTER_PROFILE,
      entries: [createEntry('first', 60, 108, 160, 208), createEntry('second', 200, 248, 160, 208)],
    });

    expect(validatePattern(pattern)).toEqual({
      valid: false,
      issues: [
        {
          actual: 92,
          code: 'insufficient-reaction-spacing',
          entryIds: ['first', 'second'],
          required: 96,
          runStart: 108,
          runEnd: 200,
        },
      ],
    });
  });

  it('measures a turning zapper by everything it sweeps, however narrow it was authored', () => {
    const { long } = PROTOTYPE_ZAPPER_LENGTHS;
    // Upright it is 32 wide; while it turns it reaches from 84 to 316 and up to a height of 174.
    const spinner: HazardPatternEntry = {
      behavior: createPrototypeZapperBehavior(90, long, {
        direction: 'clockwise',
        speedDegreesPerSecond: 60,
      }),
      id: 'spinner',
      type: 'placeholder-barrier',
      hitbox: { left: 184, right: 216, top: 174, bottom: 406 },
    };
    const validateBefore = (barrierLeft: number) =>
      validatePattern(
        createHazardPattern({
          id: 'spinner-and-barrier',
          runLength: 500,
          profile: TEST_ENCOUNTER_PROFILE,
          entries: [spinner, createEntry('barrier', barrierLeft, barrierLeft + 48, 48, 150)],
        }),
      ).issues.map(({ code, runEnd, runStart }) => ({ code, runEnd, runStart }));

    expect(validateBefore(412)).toEqual([]);
    expect(validateBefore(360)).toEqual([
      { code: 'insufficient-reaction-spacing', runStart: 316, runEnd: 360 },
    ]);
    expect(validateBefore(313)).toEqual([
      { code: 'vertical-corridor-too-narrow', runStart: 313, runEnd: 316 },
    ]);
  });

  it('accepts exact minimum corridor and reaction-spacing boundaries', () => {
    const pattern = createHazardPattern({
      id: 'exact-minimums',
      runLength: 400,
      profile: TEST_ENCOUNTER_PROFILE,
      entries: [
        createEntry('top', 100, 148, 48, 171),
        createEntry('bottom', 100, 148, 267, 342),
        createEntry('next', 244, 292, 160, 208),
      ],
    });

    expect(validatePattern(pattern)).toEqual({ valid: true, issues: [] });
  });

  it('uses initial vertical velocity to accept or reject an otherwise open upward corridor', () => {
    const upwardCorridor = createHazardPattern({
      id: 'upward-corridor',
      runLength: 300,
      profile: TEST_ENCOUNTER_PROFILE,
      entries: [createEntry('lower-wall', 100, 148, 180, 342)],
    });
    const baseReachability = {
      ...TEST_REACHABILITY_CONTEXT,
      availableReactionTimeSeconds: 0.1,
    };
    const reachable = validatePattern(upwardCorridor, PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS, {
      ...baseReachability,
      flightState: { positionY: 200, velocityY: -550 },
    });
    const unreachable = validatePattern(upwardCorridor, PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS, {
      ...baseReachability,
      flightState: {
        positionY: 200,
        velocityY: TEST_FLIGHT_TUNING.maxFallVelocity,
      },
    });

    expect(reachable).toEqual({ valid: true, issues: [] });
    expect(unreachable.valid).toBe(false);
    expect(unreachable.issues).toHaveLength(1);
    expect(unreachable.issues[0]).toMatchObject({
      code: 'vertical-corridor-unreachable',
      entryIds: ['lower-wall'],
      reachability: {
        availableReactionTimeSeconds: 0.1,
        failureReason: 'safe-corridor-above-reachable-envelope',
        reachable: false,
        reachableCenterRange: { top: 265, bottom: 270 },
        targetCenterRanges: [{ top: 72, bottom: 156 }],
      },
      runStart: 100,
      runEnd: 148,
    });
  });

  it('accepts a reachable downward corridor under the same physics-aware rule', () => {
    const downwardCorridor = createHazardPattern({
      id: 'downward-corridor',
      runLength: 300,
      profile: TEST_ENCOUNTER_PROFILE,
      entries: [createEntry('upper-wall', 100, 148, 48, 200)],
    });

    expect(
      validatePattern(downwardCorridor, PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS, {
        ...TEST_REACHABILITY_CONTEXT,
        availableReactionTimeSeconds: 0.1,
        flightState: { positionY: 200, velocityY: 650 },
      }),
    ).toEqual({ valid: true, issues: [] });
  });

  it('does not let a reachable undersized gap rescue an unreachable eligible corridor', () => {
    const pattern = createHazardPattern({
      id: 'narrow-alternative',
      runLength: 300,
      profile: TEST_ENCOUNTER_PROFILE,
      entries: [createEntry('middle-wall', 100, 148, 180, 300)],
    });
    const result = validatePattern(pattern, PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS, {
      ...TEST_REACHABILITY_CONTEXT,
      availableReactionTimeSeconds: 0.1,
      flightState: { positionY: 300, velocityY: 650 },
      playerExtents: { left: 0, right: 0, top: 0, bottom: 0 },
    });

    expect(result.valid).toBe(false);
    expect(result.issues[0]).toMatchObject({
      code: 'vertical-corridor-unreachable',
      reachability: {
        failureReason: 'safe-corridor-above-reachable-envelope',
        targetCenterRanges: [{ top: 48, bottom: 180 }],
      },
    });
  });

  it('uses explicit configurable prototype values without changing the pattern', () => {
    const originalPattern = JSON.stringify(PROTOTYPE_CORRIDOR_PATTERN);
    const exactMinimum = validatePattern(PROTOTYPE_CORRIDOR_PATTERN, {
      ...PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS,
      minimumVerticalCorridor: 126,
    });
    const stricterMinimum = validatePattern(PROTOTYPE_CORRIDOR_PATTERN, {
      ...PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS,
      minimumVerticalCorridor: 127,
    });

    expect(exactMinimum).toEqual({ valid: true, issues: [] });
    expect(stricterMinimum.valid).toBe(false);
    expect(stricterMinimum.issues[0]?.code).toBe('vertical-corridor-too-narrow');
    expect(JSON.stringify(PROTOTYPE_CORRIDOR_PATTERN)).toBe(originalPattern);
  });

  it('returns deterministic deeply immutable validation results', () => {
    const first = validatePattern(PROTOTYPE_CORRIDOR_PATTERN);
    const repeated = validatePattern(PROTOTYPE_CORRIDOR_PATTERN);

    expect(repeated).toEqual(first);
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(first.issues)).toBe(true);
  });

  it('rejects invalid constraint values explicitly', () => {
    const invalidConstraints = [
      { ...PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS, playableBottom: 48 },
      { ...PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS, playableTop: Number.NaN },
      { ...PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS, minimumVerticalCorridor: 0 },
      { ...PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS, minimumVerticalCorridor: 295 },
      { ...PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS, minimumReactionSpacing: -1 },
      {
        ...PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS,
        minimumReactionSpacing: Number.POSITIVE_INFINITY,
      },
    ];

    for (const constraints of invalidConstraints) {
      expect(() => validatePattern(PROTOTYPE_CORRIDOR_PATTERN, constraints)).toThrow(RangeError);
    }
  });
});
