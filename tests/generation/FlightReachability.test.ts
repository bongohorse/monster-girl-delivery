import { describe, expect, it } from 'vitest';
import {
  getReachableCenterRange,
  isAnyCorridorReachable,
  type PatternReachabilityContext,
  type VerticalCorridor,
} from '../../src/generation/FlightReachability';
import type { VerticalFlightBounds } from '../../src/systems/VerticalFlightSimulation';
import { TEST_FLIGHT_TUNING } from '../support/SimulationTuning';

const BOUNDS = Object.freeze({ ceilingY: 24, floorY: 366 });
const PLAYER_EXTENTS = Object.freeze({ left: 18, right: 18, top: 24, bottom: 24 });
const HIGH_CORRIDOR = Object.freeze([{ top: 48, bottom: 180 }]);

const createContext = (
  flightState: Readonly<{ positionY: number; velocityY: number }>,
  availableReactionTimeSeconds: number,
): Readonly<PatternReachabilityContext> => ({
  availableReactionTimeSeconds,
  flightState,
  flightTuning: TEST_FLIGHT_TUNING,
  playerExtents: PLAYER_EXTENTS,
});

const reaches = (
  corridors: ReadonlyArray<Readonly<VerticalCorridor>>,
  context: Readonly<PatternReachabilityContext>,
  bounds: Readonly<VerticalFlightBounds> = BOUNDS,
): boolean =>
  isAnyCorridorReachable(
    corridors,
    getReachableCenterRange(bounds, context),
    context.playerExtents,
  );

describe('flight reachability', () => {
  it('reaches an upward corridor when continuous thrust intersects its safe center range', () => {
    const context = createContext({ positionY: 250, velocityY: 0 }, 0.5);

    expect(getReachableCenterRange(BOUNDS, context)).toEqual({ top: 125, bottom: 366 });
    expect(reaches(HIGH_CORRIDOR, context)).toBe(true);
  });

  it('rejects that upward corridor from fast downward motion when time is insufficient', () => {
    const context = createContext({ positionY: 250, velocityY: 650 }, 0.2);

    expect(getReachableCenterRange(BOUNDS, context)).toEqual({ top: 360, bottom: 366 });
    expect(reaches(HIGH_CORRIDOR, context)).toBe(false);
  });

  it('uses current velocity materially for the same position, time, and upward target', () => {
    expect(reaches(HIGH_CORRIDOR, createContext({ positionY: 200, velocityY: -550 }, 0.1))).toBe(
      true,
    );
    expect(reaches(HIGH_CORRIDOR, createContext({ positionY: 200, velocityY: 650 }, 0.1))).toBe(
      false,
    );
  });

  it('reaches a downward corridor by releasing thrust', () => {
    const context = createContext({ positionY: 100, velocityY: 0 }, 0.5);

    expect(reaches([{ top: 200, bottom: 342 }], context)).toBe(true);
    expect(getReachableCenterRange(BOUNDS, context).bottom).toBeCloseTo(296.875, 10);
  });

  it('treats exact edge contact as reachable and a separated target as unreachable', () => {
    const stationary: Readonly<PatternReachabilityContext> = {
      availableReactionTimeSeconds: 1,
      flightState: { positionY: 100, velocityY: 0 },
      flightTuning: { gravity: 0, thrust: 0, maxFallVelocity: 0, maxRiseVelocity: 0 },
      playerExtents: { left: 0, right: 0, top: 10, bottom: 10 },
    };
    const bounds = { ceilingY: 0, floorY: 200 };

    expect(reaches([{ top: 90, bottom: 110 }], stationary, bounds)).toBe(true);
    expect(reaches([{ top: 89, bottom: 109 }], stationary, bounds)).toBe(false);
    expect(reaches([{ top: 91, bottom: 110 }], stationary, bounds)).toBe(false);
  });

  it('honors representative maximum rise and fall velocities analytically', () => {
    const bounds = { ceilingY: 0, floorY: 400 };

    expect(
      getReachableCenterRange(bounds, createContext({ positionY: 200, velocityY: -550 }, 0.1)),
    ).toEqual({ top: 145, bottom: 153 });
    expect(
      getReachableCenterRange(
        bounds,
        createContext({ positionY: 200, velocityY: TEST_FLIGHT_TUNING.maxFallVelocity }, 0.1),
      ),
    ).toEqual({ top: 265, bottom: 270 });
  });

  it('rejects invalid timing, state, tuning, extents, and bounds', () => {
    const context = createContext({ positionY: 200, velocityY: 0 }, 0.5);

    for (const invalid of [
      { availableReactionTimeSeconds: 0 },
      { flightState: { positionY: Number.NaN, velocityY: 0 } },
      { flightTuning: { ...context.flightTuning, gravity: -1 } },
      { playerExtents: { ...context.playerExtents, top: Number.POSITIVE_INFINITY } },
    ]) {
      expect(() => getReachableCenterRange(BOUNDS, { ...context, ...invalid })).toThrow(RangeError);
    }
    expect(() => getReachableCenterRange({ ceilingY: 300, floorY: 200 }, context)).toThrow(
      RangeError,
    );
  });
});
