import type { FlightTuningValues } from '../config/FlightTuningConfig';

/** Positive Y and positive velocity point downward; negative velocity points upward. */
export interface VerticalFlightState {
  positionY: number;
  velocityY: number;
}

/**
 * Inclusive limits for positionY. Callers derive these values from the safe world area and the
 * player's extents, so this simulation does not depend on a sprite size, resolution, or orientation.
 * Values must be finite and ceilingY must not exceed floorY; an equal pair is a valid pinned range.
 */
export interface VerticalFlightBounds {
  ceilingY: number;
  floorY: number;
}

/** One exact polynomial segment of the position path produced by a flight step. */
export interface VerticalFlightTrajectorySegment {
  readonly accelerationY: number;
  readonly endSeconds: number;
  readonly positionY: number;
  readonly startSeconds: number;
  readonly velocityY: number;
}

/** Bounded trajectory representation shared by flight advancement and continuous collision. */
export interface VerticalFlightTrajectory {
  readonly finalState: Readonly<VerticalFlightState>;
  readonly segments: ReadonlyArray<Readonly<VerticalFlightTrajectorySegment>>;
}

const clamp = (value: number, minimum: number, maximum: number): number =>
  Math.min(maximum, Math.max(minimum, value));

/**
 * Contains an existing state inside new bounds without advancing simulation time.
 * Velocity is preserved unless it points farther out of a boundary the state had to meet.
 */
export const constrainVerticalFlightState = (
  state: Readonly<VerticalFlightState>,
  bounds: Readonly<VerticalFlightBounds>,
): VerticalFlightState => {
  if (
    !Number.isFinite(bounds.ceilingY) ||
    !Number.isFinite(bounds.floorY) ||
    bounds.ceilingY > bounds.floorY
  ) {
    throw new RangeError(
      'Flight bounds must be finite with ceilingY less than or equal to floorY.',
    );
  }
  const positionY = clamp(state.positionY, bounds.ceilingY, bounds.floorY);
  const velocityPointsAboveCeiling = positionY === bounds.ceilingY && state.velocityY < 0;
  const velocityPointsBelowFloor = positionY === bounds.floorY && state.velocityY > 0;

  return {
    positionY,
    velocityY: velocityPointsAboveCeiling || velocityPointsBelowFloor ? 0 : state.velocityY,
  };
};

/** Acceleration and velocity limits that hold for one step with unchanged input. */
interface FlightRegime {
  readonly acceleration: number;
  readonly maximumVelocity: number;
  readonly minimumVelocity: number;
}

const getVelocityAfter = (
  velocityY: number,
  { acceleration, maximumVelocity, minimumVelocity }: Readonly<FlightRegime>,
  seconds: number,
): number => clamp(velocityY + acceleration * seconds, minimumVelocity, maximumVelocity);

/** How long she keeps accelerating before the velocity limit; all of `seconds` if it is not met. */
const getAcceleratingSeconds = (
  velocityY: number,
  regime: Readonly<FlightRegime>,
  seconds: number,
): number => {
  const finalVelocity = getVelocityAfter(velocityY, regime, seconds);
  return velocityY + regime.acceleration * seconds === finalVelocity
    ? seconds
    : clamp((finalVelocity - velocityY) / regime.acceleration, 0, seconds);
};

const getPositionAfter = (
  { positionY, velocityY }: Readonly<VerticalFlightState>,
  regime: Readonly<FlightRegime>,
  seconds: number,
): number => {
  const accelerating = getAcceleratingSeconds(velocityY, regime, seconds);
  const displacement =
    velocityY * accelerating +
    0.5 * regime.acceleration * accelerating * accelerating +
    getVelocityAfter(velocityY, regime, seconds) * (seconds - accelerating);
  return positionY + displacement;
};

interface VerticalBoundaryContact {
  readonly positionY: number;
  readonly seconds: number;
}

/** Forward-error budget for the bounded multiply/add operations in one analytical segment. */
const INTEGRATION_ROUNDING_OPERATIONS = 8;

const normalizeRootWithinDuration = (root: number, durationSeconds: number): number | null => {
  if (root <= 0) {
    return null;
  }

  // A root calculated from rounded state can exceed an exact segment endpoint by one arithmetic
  // rounding step. Keep this allowance at machine precision rather than gameplay time scale.
  const roundingAllowance = Number.EPSILON * Math.max(1, Math.abs(durationSeconds));
  return root <= durationSeconds + roundingAllowance ? Math.min(root, durationSeconds) : null;
};

const findFirstPositiveRoot = (
  positionY: number,
  velocityY: number,
  accelerationY: number,
  boundaryY: number,
  durationSeconds: number,
): number | null => {
  const constant = positionY - boundaryY;

  if (accelerationY === 0) {
    if (velocityY === 0) {
      return null;
    }

    const root = -constant / velocityY;
    return normalizeRootWithinDuration(root, durationSeconds);
  }

  const quadratic = 0.5 * accelerationY;
  const discriminant = velocityY * velocityY - 4 * quadratic * constant;
  if (discriminant < 0) {
    return null;
  }

  const squareRoot = Math.sqrt(discriminant);
  const q = -0.5 * (velocityY + (velocityY >= 0 ? squareRoot : -squareRoot));
  const firstRoot = q === 0 ? -velocityY / (2 * quadratic) : q / quadratic;
  const secondRoot = q === 0 ? null : constant / q;
  const validFirstRoot = normalizeRootWithinDuration(firstRoot, durationSeconds);
  const validSecondRoot =
    secondRoot === null ? null : normalizeRootWithinDuration(secondRoot, durationSeconds);

  if (validSecondRoot === null) {
    return validFirstRoot;
  }
  return validFirstRoot === null ? validSecondRoot : Math.min(validFirstRoot, validSecondRoot);
};

const findFirstContactInSegment = (
  positionY: number,
  velocityY: number,
  accelerationY: number,
  durationSeconds: number,
  bounds: Readonly<VerticalFlightBounds>,
): VerticalBoundaryContact | null => {
  const ceilingSeconds = findFirstPositiveRoot(
    positionY,
    velocityY,
    accelerationY,
    bounds.ceilingY,
    durationSeconds,
  );
  const floorSeconds = findFirstPositiveRoot(
    positionY,
    velocityY,
    accelerationY,
    bounds.floorY,
    durationSeconds,
  );

  if (ceilingSeconds === null) {
    return floorSeconds === null ? null : { positionY: bounds.floorY, seconds: floorSeconds };
  }
  if (floorSeconds === null || ceilingSeconds <= floorSeconds) {
    return { positionY: bounds.ceilingY, seconds: ceilingSeconds };
  }
  return { positionY: bounds.floorY, seconds: floorSeconds };
};

/** Finds the first bound reached along the same acceleration/cap path used for free flight. */
const findFirstBoundaryContact = (
  start: Readonly<VerticalFlightState>,
  regime: Readonly<FlightRegime>,
  seconds: number,
  bounds: Readonly<VerticalFlightBounds>,
): VerticalBoundaryContact | null => {
  const accelerating = getAcceleratingSeconds(start.velocityY, regime, seconds);
  const contact = findFirstContactInSegment(
    start.positionY,
    start.velocityY,
    regime.acceleration,
    accelerating,
    bounds,
  );
  if (contact !== null || accelerating >= seconds) {
    return contact;
  }

  const cappedContact = findFirstContactInSegment(
    getPositionAfter(start, regime, accelerating),
    getVelocityAfter(start.velocityY, regime, seconds),
    0,
    seconds - accelerating,
    bounds,
  );
  return (
    cappedContact && {
      positionY: cappedContact.positionY,
      seconds: accelerating + cappedContact.seconds,
    }
  );
};

const constrainIntegratedFlightState = (
  state: Readonly<VerticalFlightState>,
  bounds: Readonly<VerticalFlightBounds>,
): VerticalFlightState => {
  const ceilingRoundingAllowance =
    INTEGRATION_ROUNDING_OPERATIONS *
    Number.EPSILON *
    Math.max(1, Math.abs(state.positionY), Math.abs(bounds.ceilingY));
  const floorRoundingAllowance =
    INTEGRATION_ROUNDING_OPERATIONS *
    Number.EPSILON *
    Math.max(1, Math.abs(state.positionY), Math.abs(bounds.floorY));
  const outwardAtCeilingWithinResolution =
    state.velocityY < 0 &&
    state.positionY >= bounds.ceilingY &&
    state.positionY - bounds.ceilingY <= ceilingRoundingAllowance;
  const outwardAtFloorWithinResolution =
    state.velocityY > 0 &&
    state.positionY <= bounds.floorY &&
    bounds.floorY - state.positionY <= floorRoundingAllowance;

  if (outwardAtCeilingWithinResolution) {
    return { positionY: bounds.ceilingY, velocityY: 0 };
  }
  if (outwardAtFloorWithinResolution) {
    return { positionY: bounds.floorY, velocityY: 0 };
  }
  return constrainVerticalFlightState(state, bounds);
};

/** At rest on a boundary that the acceleration presses her against. */
const isPinned = (
  { positionY, velocityY }: Readonly<VerticalFlightState>,
  { acceleration }: Readonly<FlightRegime>,
  bounds: Readonly<VerticalFlightBounds>,
): boolean =>
  velocityY === 0 &&
  ((positionY === bounds.ceilingY && acceleration <= 0) ||
    (positionY === bounds.floorY && acceleration >= 0));

const addFreeFlightSegments = (
  segments: VerticalFlightTrajectorySegment[],
  start: Readonly<VerticalFlightState>,
  regime: Readonly<FlightRegime>,
  startSeconds: number,
  endSeconds: number,
): void => {
  const seconds = endSeconds - startSeconds;
  const accelerating = getAcceleratingSeconds(start.velocityY, regime, seconds);
  if (accelerating > 0) {
    segments.push({
      accelerationY: regime.acceleration,
      endSeconds: startSeconds + accelerating,
      positionY: start.positionY,
      startSeconds,
      velocityY: start.velocityY,
    });
  }
  if (accelerating < seconds) {
    segments.push({
      accelerationY: 0,
      endSeconds,
      positionY: getPositionAfter(start, regime, accelerating),
      startSeconds: startSeconds + accelerating,
      velocityY: getVelocityAfter(start.velocityY, regime, seconds),
    });
  }
};

/**
 * Flies one step with unchanged input and, on request, adds the path to `segments`. Constant
 * acceleration, velocity-limit crossings, and boundary contacts are integrated analytically,
 * limiting timestep-subdivision differences to floating-point rounding rather than Euler drift. A
 * contact stops her at the exact contact time; from there she stays or leaves from rest. Only the
 * opposite boundary can stop her once more, and there the same acceleration keeps her, so a step has
 * at most two contacts and five segments.
 */
const fly = (
  state: Readonly<VerticalFlightState>,
  elapsedSeconds: number,
  thrustHeld: boolean,
  tuning: Readonly<FlightTuningValues>,
  bounds: Readonly<VerticalFlightBounds>,
  segments?: VerticalFlightTrajectorySegment[],
): VerticalFlightState => {
  if (elapsedSeconds === 0) {
    return { ...state };
  }

  const regime: FlightRegime = {
    acceleration: tuning.gravity - (thrustHeld ? tuning.thrust : 0),
    maximumVelocity: tuning.maxFallVelocity,
    minimumVelocity: -tuning.maxRiseVelocity,
  };
  let start = constrainVerticalFlightState(state, bounds);
  start.velocityY = clamp(start.velocityY, regime.minimumVelocity, regime.maximumVelocity);
  let startSeconds = 0;

  while (!isPinned(start, regime, bounds)) {
    const remainingSeconds = elapsedSeconds - startSeconds;
    const contact = findFirstBoundaryContact(start, regime, remainingSeconds, bounds);
    const endSeconds = contact === null ? elapsedSeconds : startSeconds + contact.seconds;
    if (segments) {
      addFreeFlightSegments(segments, start, regime, startSeconds, endSeconds);
    }
    if (contact === null) {
      return constrainIntegratedFlightState(
        {
          positionY: getPositionAfter(start, regime, remainingSeconds),
          velocityY: getVelocityAfter(start.velocityY, regime, remainingSeconds),
        },
        bounds,
      );
    }
    start = { positionY: contact.positionY, velocityY: 0 };
    startSeconds = endSeconds;
  }

  if (segments && startSeconds < elapsedSeconds) {
    segments.push({
      accelerationY: 0,
      endSeconds: elapsedSeconds,
      positionY: start.positionY,
      startSeconds,
      velocityY: 0,
    });
  }
  return start;
};

/**
 * Advances vertical flight using an elapsed-seconds value already normalized by TimeService. The
 * state is contained in the current bounds first, so changed bounds take effect without retaining
 * outward velocity. A step without time changes nothing.
 */
export const stepVerticalFlight = (
  state: Readonly<VerticalFlightState>,
  elapsedSeconds: number,
  thrustHeld: boolean,
  tuning: Readonly<FlightTuningValues>,
  bounds: Readonly<VerticalFlightBounds>,
): VerticalFlightState => fly(state, elapsedSeconds, thrustHeld, tuning, bounds);

/** Like `stepVerticalFlight`, together with the exact path that leads to the final state. */
export const createVerticalFlightTrajectory = (
  state: Readonly<VerticalFlightState>,
  elapsedSeconds: number,
  thrustHeld: boolean,
  tuning: Readonly<FlightTuningValues>,
  bounds: Readonly<VerticalFlightBounds>,
): Readonly<VerticalFlightTrajectory> => {
  const segments: VerticalFlightTrajectorySegment[] = [];
  return { finalState: fly(state, elapsedSeconds, thrustHeld, tuning, bounds, segments), segments };
};
