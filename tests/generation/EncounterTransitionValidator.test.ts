import { describe, expect, it } from 'vitest';
import { PROTOTYPE_FLIGHT_TUNING_DEFAULTS } from '../../src/config/FlightTuningConfig';
import {
  createEncounterExitStateEnvelope,
  type EncounterTransitionContext,
  validateEncounterTransition,
} from '../../src/generation/EncounterTransitionValidator';
import { createHazardPattern } from '../../src/generation/HazardPattern';
import {
  getSafeVerticalCorridors,
  PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS,
  validatePattern,
} from '../../src/generation/PatternValidator';
import { PROTOTYPE_PLAYER_COLLISION_EXTENTS } from '../../src/systems/HazardCollision';
import {
  PROTOTYPE_TIMED_PULSE_PATTERN,
  PROTOTYPE_VERTICAL_PATROL_PATTERN,
} from '../support/HazardPatternSamples';
import { TEST_ENCOUNTER_PROFILE } from '../support/TestEncounterProfile';

const HIGH_ENTRY_PATTERN = createHazardPattern({
  id: 'high-entry',
  runLength: 300,
  profile: TEST_ENCOUNTER_PROFILE,
  entries: [
    {
      id: 'lower-wall',
      type: 'placeholder-barrier',
      hitbox: { left: 100, right: 148, top: 180, bottom: 342 },
    },
  ],
});

const LOW_ENTRY_PATTERN = createHazardPattern({
  id: 'low-entry',
  runLength: 300,
  profile: TEST_ENCOUNTER_PROFILE,
  entries: [
    {
      id: 'upper-wall',
      type: 'placeholder-barrier',
      hitbox: { left: 100, right: 148, top: 48, bottom: 210 },
    },
  ],
});

const createContext = (
  state: Readonly<{ positionY: number; velocityY: number }>,
  runDistance = 1_000,
): Readonly<EncounterTransitionContext> => ({
  exitEnvelope: { runDistance, states: [state] },
  flightTuning: PROTOTYPE_FLIGHT_TUNING_DEFAULTS,
  playerExtents: PROTOTYPE_PLAYER_COLLISION_EXTENTS,
  scrollSpeed: 350,
});

describe('encounter transition validation', () => {
  it('rejects an immediate low-exit to high-entry transition although both patterns are valid alone', () => {
    expect(validatePattern(LOW_ENTRY_PATTERN).valid).toBe(true);
    expect(validatePattern(HIGH_ENTRY_PATTERN).valid).toBe(true);

    const result = validateEncounterTransition(
      HIGH_ENTRY_PATTERN,
      1_000,
      PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS,
      createContext({ positionY: 300, velocityY: 650 }),
    );

    expect(result).toEqual({
      availableTransitionTimeSeconds: 100 / 350,
      failureReason: 'next-entry-unreachable-from-exit-envelope',
      valid: false,
    });
  });

  it('accepts low-to-high and high-to-low transitions when logical distance provides enough time', () => {
    const lowToHigh = validateEncounterTransition(
      HIGH_ENTRY_PATTERN,
      1_600,
      PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS,
      createContext({ positionY: 300, velocityY: 650 }),
    );
    const highToLow = validateEncounterTransition(
      LOW_ENTRY_PATTERN,
      1_600,
      PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS,
      createContext({ positionY: 90, velocityY: -550 }),
    );

    expect(lowToHigh).toEqual({
      availableTransitionTimeSeconds: 2,
      failureReason: null,
      valid: true,
    });
    expect(highToLow).toEqual({
      availableTransitionTimeSeconds: 2,
      failureReason: null,
      valid: true,
    });
  });

  it('uses correlated exit velocity materially and accepts any represented reachable exit state', () => {
    const rising = validateEncounterTransition(
      HIGH_ENTRY_PATTERN,
      935,
      PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS,
      createContext({ positionY: 200, velocityY: -550 }, 1_000),
    );
    const falling = validateEncounterTransition(
      HIGH_ENTRY_PATTERN,
      935,
      PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS,
      createContext({ positionY: 200, velocityY: 650 }, 1_000),
    );
    const envelope = validateEncounterTransition(
      HIGH_ENTRY_PATTERN,
      935,
      PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS,
      {
        ...createContext({ positionY: 200, velocityY: 650 }, 1_000),
        exitEnvelope: {
          runDistance: 1_000,
          states: [
            { positionY: 200, velocityY: 650 },
            { positionY: 200, velocityY: -550 },
          ],
        },
      },
    );

    expect(rising.valid).toBe(true);
    expect(falling).toMatchObject({
      valid: false,
      failureReason: 'next-entry-unreachable-from-exit-envelope',
    });
    expect(envelope.valid).toBe(true);
  });

  it('treats exact safe-corridor edge contact as a reachable transition boundary', () => {
    const exactBoundaryPattern = createHazardPattern({
      id: 'exact-boundary-entry',
      runLength: 200,
      profile: TEST_ENCOUNTER_PROFILE,
      entries: [
        {
          id: 'boundary-lower-wall',
          type: 'placeholder-barrier',
          hitbox: { left: 100, right: 148, top: 110, bottom: 200 },
        },
      ],
    });
    const constraints = {
      playableTop: 48,
      playableBottom: 200,
      minimumVerticalCorridor: 60,
      minimumReactionSpacing: 0,
    };
    const result = validateEncounterTransition(exactBoundaryPattern, 1_000, constraints, {
      exitEnvelope: { runDistance: 1_000, states: [{ positionY: 100, velocityY: 0 }] },
      flightTuning: { gravity: 0, thrust: 0, maxFallVelocity: 0, maxRiseVelocity: 0 },
      playerExtents: { left: 0, right: 0, top: 10, bottom: 10 },
      scrollSpeed: 100,
    });

    expect(result).toMatchObject({ availableTransitionTimeSeconds: 1, valid: true });
  });

  it('uses conservative swept moving geometry and authored timed geometry at entry', () => {
    const moving = validateEncounterTransition(
      PROTOTYPE_VERTICAL_PATROL_PATTERN,
      1_500,
      PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS,
      createContext({ positionY: 280, velocityY: 0 }),
    );
    const timed = validateEncounterTransition(
      PROTOTYPE_TIMED_PULSE_PATTERN,
      1_500,
      PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS,
      createContext({ positionY: 195, velocityY: 0 }),
    );

    // The entry of each pattern lies 280 and 120 behind its start.
    expect(moving).toMatchObject({ availableTransitionTimeSeconds: 780 / 350, valid: true });
    expect(timed).toMatchObject({ availableTransitionTimeSeconds: 620 / 350, valid: true });
    expect(
      getSafeVerticalCorridors(
        PROTOTYPE_VERTICAL_PATROL_PATTERN.entries,
        PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS,
      ),
    ).toContainEqual({ top: 243, bottom: 342 });
    expect(
      getSafeVerticalCorridors(
        PROTOTYPE_TIMED_PULSE_PATTERN.entries,
        PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS,
      ),
    ).toEqual([
      { top: 48, bottom: 155 },
      { top: 219, bottom: 342 },
    ]);
  });

  it('is deterministic, immutable, serializable, and independent of physical viewport dimensions', () => {
    const context = createContext({ positionY: 300, velocityY: 650 });
    const evaluateForViewport = (_width: number, _height: number) =>
      validateEncounterTransition(
        HIGH_ENTRY_PATTERN,
        1_000,
        PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS,
        context,
      );
    const first = evaluateForViewport(640, 360);
    const replay = evaluateForViewport(2_560, 1_080);

    expect(replay).toEqual(first);
    expect(JSON.parse(JSON.stringify(first))).toEqual(first);
    expect(Object.isFrozen(first)).toBe(true);
  });

  it('reports a non-positive logical transition window', () => {
    const result = validateEncounterTransition(
      HIGH_ENTRY_PATTERN,
      900,
      PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS,
      createContext({ positionY: 200, velocityY: 0 }),
    );

    expect(result).toEqual({
      availableTransitionTimeSeconds: 0,
      failureReason: 'non-positive-transition-window',
      valid: false,
    });
  });

  it('validates exit envelopes, logical timing, bounds, and extent inputs', () => {
    expect(() => createEncounterExitStateEnvelope({ runDistance: 0, states: [] })).toThrow(
      RangeError,
    );
    expect(() =>
      createEncounterExitStateEnvelope({
        runDistance: 0,
        states: [{ positionY: Number.NaN, velocityY: 0 }],
      }),
    ).toThrow(RangeError);
    expect(() =>
      validateEncounterTransition(
        HIGH_ENTRY_PATTERN,
        1_000,
        PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS,
        { ...createContext({ positionY: 200, velocityY: 0 }), scrollSpeed: 0 },
      ),
    ).toThrow(RangeError);
    expect(() =>
      validateEncounterTransition(
        HIGH_ENTRY_PATTERN,
        1_000,
        PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS,
        createContext({ positionY: 20, velocityY: 0 }),
      ),
    ).toThrow(RangeError);
    expect(() =>
      validateEncounterTransition(
        HIGH_ENTRY_PATTERN,
        Number.POSITIVE_INFINITY,
        PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS,
        createContext({ positionY: 200, velocityY: 0 }),
      ),
    ).toThrow(RangeError);
  });
});
