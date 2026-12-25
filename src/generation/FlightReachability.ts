import {
  assertValidFlightTuningValues,
  type FlightTuningValues,
  PROTOTYPE_FLIGHT_TUNING_DEFAULTS,
} from '../config/FlightTuningConfig';
import {
  assertValidPlayerCollisionExtents,
  PROTOTYPE_PLAYER_COLLISION_EXTENTS,
  type PrototypePlayerCollisionExtents,
} from '../systems/HazardCollision';
import {
  stepVerticalFlight,
  type VerticalFlightBounds,
  type VerticalFlightState,
} from '../systems/VerticalFlightSimulation';
import { PROTOTYPE_HAZARD_REACTION_TIME_CONSTRAINT } from './HazardApproachTiming';

export interface VerticalCorridor {
  readonly bottom: number;
  readonly top: number;
}

export interface PatternReachabilityContext {
  readonly availableReactionTimeSeconds: number;
  readonly flightState: Readonly<VerticalFlightState>;
  readonly flightTuning: Readonly<FlightTuningValues>;
  readonly playerExtents: Readonly<PrototypePlayerCollisionExtents>;
}

/** PROTOTYPE centered/resting validation context; callers may supply current logical state. */
export const PROTOTYPE_PATTERN_REACHABILITY_CONTEXT: Readonly<PatternReachabilityContext> =
  Object.freeze({
    availableReactionTimeSeconds:
      PROTOTYPE_HAZARD_REACTION_TIME_CONSTRAINT.minimumReactionTimeSeconds,
    flightState: Object.freeze({ positionY: 195, velocityY: 0 }),
    flightTuning: PROTOTYPE_FLIGHT_TUNING_DEFAULTS,
    playerExtents: PROTOTYPE_PLAYER_COLLISION_EXTENTS,
  });

/**
 * Every height the courier's centre can have once the reaction time is over, from thrust held all
 * the way down to thrust released.
 */
export const getReachableCenterRange = (
  bounds: Readonly<VerticalFlightBounds>,
  context: Readonly<PatternReachabilityContext>,
): Readonly<VerticalCorridor> => {
  const { availableReactionTimeSeconds, flightState, flightTuning } = context;
  if (!Number.isFinite(availableReactionTimeSeconds) || availableReactionTimeSeconds <= 0) {
    throw new RangeError('Reachability reaction time must be a positive finite number.');
  }
  if (!Number.isFinite(flightState.positionY) || !Number.isFinite(flightState.velocityY)) {
    throw new RangeError('Reachability flight state must be finite.');
  }
  assertValidFlightTuningValues(flightTuning);
  assertValidPlayerCollisionExtents(context.playerExtents);

  const reach = (thrust: boolean): number =>
    stepVerticalFlight(flightState, availableReactionTimeSeconds, thrust, flightTuning, bounds)
      .positionY;
  const held = reach(true);
  const released = reach(false);
  return { top: Math.min(held, released), bottom: Math.max(held, released) };
};

/** Touching the edge of a corridor is enough, because a hit needs a real overlap. */
export const isAnyCorridorReachable = (
  corridors: ReadonlyArray<Readonly<VerticalCorridor>>,
  reachable: Readonly<VerticalCorridor>,
  playerExtents: Readonly<PrototypePlayerCollisionExtents>,
): boolean =>
  corridors.some((corridor) => {
    const top = corridor.top + playerExtents.top;
    const bottom = corridor.bottom - playerExtents.bottom;
    return top <= bottom && Math.max(top, reachable.top) <= Math.min(bottom, reachable.bottom);
  });
