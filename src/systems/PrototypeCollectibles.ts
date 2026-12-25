import type { RunMotionValues } from '../config/RunMotionConfig';
import {
  getLogicalCollectibleSpawnIdentity,
  type LogicalCollectibleSpawnInstance,
} from '../generation/GeneratedCollectibles';
import {
  evaluateFlightSegmentPosition,
  hasLethalCollisionBy,
  type LogicalHazard,
  type LogicalHitbox,
  PROTOTYPE_PLAYER_COLLISION_EXTENTS,
  type PrototypeZapperCollisionWorkCounters,
} from './HazardCollision';
import type { PrototypeBroadphaseWorkCounters } from './PrototypeBroadphaseWork';
import type { RunMotionState } from './RunMotionSimulation';
import type {
  VerticalFlightTrajectory,
  VerticalFlightTrajectorySegment,
} from './VerticalFlightSimulation';

/** Pickup footprint of a bare coin, without anything that draws it in. */
export const PROTOTYPE_COLLECTIBLE_HALF_SIZE = 14;

/**
 * PROTOTYPE coin magnet (#279). Every courier draws coins in from a little further away than she can
 * touch them; the dragon does the same from much further. The reach only widens the pickup, so it
 * stays independent of the frame rate and never moves a coin or the courier.
 */
export const PROTOTYPE_COIN_MAGNET_REACH = 32;

export interface PrototypeCollectibleRunState {
  readonly collectedCount: number;
  readonly collectedValue: number;
  readonly consumedCollectibleIds: ReadonlyArray<string>;
}

export const EMPTY_PROTOTYPE_COLLECTIBLE_RUN_STATE: Readonly<PrototypeCollectibleRunState> =
  Object.freeze({
    collectedCount: 0,
    collectedValue: 0,
    consumedCollectibleIds: Object.freeze([]),
  });

const createCollectibleHitbox = (
  collectible: Readonly<LogicalCollectibleSpawnInstance>,
  halfSize: number,
): Readonly<LogicalHitbox> => ({
  left: collectible.runDistance - halfSize,
  right: collectible.runDistance + halfSize,
  top: collectible.y - halfSize,
  bottom: collectible.y + halfSize,
});

/** Position in the ordered stream of the first coin the test accepts. */
const findFirstCollectible = (
  collectibles: ReadonlyArray<Readonly<LogicalCollectibleSpawnInstance>>,
  accepts: (runDistance: number) => boolean,
): number => {
  let low = 0;
  let high = collectibles.length;

  while (low < high) {
    const middle = low + Math.floor((high - low) / 2);
    if (accepts(collectibles[middle].runDistance)) {
      high = middle;
    } else {
      low = middle + 1;
    }
  }

  return low;
};

const addBoundaryRoots = (
  candidates: number[],
  segment: Readonly<VerticalFlightTrajectorySegment>,
  boundaryY: number,
  startSeconds: number,
  endSeconds: number,
): void => {
  const localStart = startSeconds - segment.startSeconds;
  const localEnd = endSeconds - segment.startSeconds;
  const a = 0.5 * segment.accelerationY;
  const b = segment.velocityY;
  const c = segment.positionY - boundaryY;
  const epsilon = 1e-12;
  const addLocalRoot = (localSeconds: number): void => {
    if (localSeconds < localStart - epsilon || localSeconds > localEnd + epsilon) {
      return;
    }
    candidates.push(segment.startSeconds + Math.min(localEnd, Math.max(localStart, localSeconds)));
  };

  if (Math.abs(a) <= epsilon) {
    if (Math.abs(b) > epsilon) {
      addLocalRoot(-c / b);
    }
    return;
  }

  const discriminant = b * b - 4 * a * c;
  if (discriminant < -epsilon) {
    return;
  }

  const squareRoot = Math.sqrt(Math.max(0, discriminant));
  addLocalRoot((-b - squareRoot) / (2 * a));
  addLocalRoot((-b + squareRoot) / (2 * a));
};

const getFirstVerticalOverlapSeconds = (
  trajectory: Readonly<VerticalFlightTrajectory>,
  startSeconds: number,
  endSeconds: number,
  minimumCenterY: number,
  maximumCenterY: number,
): number | null => {
  for (const segment of trajectory.segments) {
    const segmentStart = Math.max(startSeconds, segment.startSeconds);
    const segmentEnd = Math.min(endSeconds, segment.endSeconds);
    if (segmentEnd < segmentStart) {
      continue;
    }

    const startPosition = evaluateFlightSegmentPosition(segment, segmentStart);
    if (startPosition > minimumCenterY && startPosition < maximumCenterY) {
      return segmentStart;
    }

    const candidates = [segmentStart, segmentEnd];
    addBoundaryRoots(candidates, segment, minimumCenterY, segmentStart, segmentEnd);
    addBoundaryRoots(candidates, segment, maximumCenterY, segmentStart, segmentEnd);
    candidates.sort((first, second) => first - second);

    const uniqueCandidates: number[] = [];
    for (const candidate of candidates) {
      const previous = uniqueCandidates[uniqueCandidates.length - 1];
      if (previous === undefined || Math.abs(candidate - previous) > 1e-10) {
        uniqueCandidates.push(candidate);
      }
    }

    for (let index = 1; index < uniqueCandidates.length; index += 1) {
      const intervalStart = uniqueCandidates[index - 1];
      const midpoint = intervalStart + (uniqueCandidates[index] - intervalStart) / 2;
      const midpointPosition = evaluateFlightSegmentPosition(segment, midpoint);
      if (midpointPosition > minimumCenterY && midpointPosition < maximumCenterY) {
        return intervalStart;
      }
    }
  }

  return null;
};

/** Shared continuous contact boundary for collectibles and parcel pickup/handoff. */
export const getFirstPlayerContactSeconds = (
  initialDistance: number,
  scrollSpeed: number,
  trajectory: Readonly<VerticalFlightTrajectory>,
  hitbox: Readonly<LogicalHitbox>,
  elapsedSeconds: number,
  earliestSeconds = 0,
): number | null => {
  const minimumDistance = hitbox.left - PROTOTYPE_PLAYER_COLLISION_EXTENTS.right;
  const maximumDistance = hitbox.right + PROTOTYPE_PLAYER_COLLISION_EXTENTS.left;
  const firstSeconds = (minimumDistance - initialDistance) / scrollSpeed;
  const lastSeconds = (maximumDistance - initialDistance) / scrollSpeed;
  const horizontalStart = Math.max(earliestSeconds, firstSeconds);
  const horizontalEnd = Math.min(elapsedSeconds, lastSeconds);
  if (horizontalEnd <= horizontalStart) {
    return null;
  }

  return getFirstVerticalOverlapSeconds(
    trajectory,
    horizontalStart,
    horizontalEnd,
    hitbox.top - PROTOTYPE_PLAYER_COLLISION_EXTENTS.bottom,
    hitbox.bottom + PROTOTYPE_PLAYER_COLLISION_EXTENTS.top,
  );
};

/**
 * Resolves M5 pickups from the same continuous player trajectory used by lethal collision/Graze.
 * A valid first overlap is awarded in the same simulation step, so presentation can remove the coin
 * immediately. If that step is also terminal, collision authority is queried only up to the exact
 * pickup contact boundary so a coin after an earlier lethal hit is never awarded.
 *
 * The generated collectible stream is ordered by nondecreasing runDistance. A binary-search
 * broadphase narrows exact pickup work to the conservative swept horizontal interaction window;
 * boundary-touching entries are deliberately retained as false positives so broadphase cannot hide
 * a positive-area contact from the existing continuous collision authority.
 */
export const evaluatePrototypeCollectibleStep = (
  state: Readonly<PrototypeCollectibleRunState>,
  initialRunState: Readonly<RunMotionState>,
  trajectory: Readonly<VerticalFlightTrajectory>,
  elapsedSeconds: number,
  runMotionTuning: Readonly<RunMotionValues>,
  collectibles: ReadonlyArray<Readonly<LogicalCollectibleSpawnInstance>>,
  /** What ends the run in this step, as resolved together with Graze. */
  lethalHazards: ReadonlyArray<Readonly<LogicalHazard>>,
  workCounters?: PrototypeZapperCollisionWorkCounters,
  broadphaseWorkCounters?: PrototypeBroadphaseWorkCounters,
  /** Widened by the coin magnet and further by a mount. */
  pickupHalfSize = PROTOTYPE_COLLECTIBLE_HALF_SIZE,
): Readonly<PrototypeCollectibleRunState> => {
  const { distance } = initialRunState;
  const scrollSpeed = runMotionTuning.baseScrollSpeed;
  const minimumRunDistance = distance - PROTOTYPE_PLAYER_COLLISION_EXTENTS.left - pickupHalfSize;
  const maximumRunDistance =
    distance +
    scrollSpeed * elapsedSeconds +
    PROTOTYPE_PLAYER_COLLISION_EXTENTS.right +
    pickupHalfSize;
  const candidates = collectibles.slice(
    findFirstCollectible(collectibles, (runDistance) => runDistance >= minimumRunDistance),
    findFirstCollectible(collectibles, (runDistance) => runDistance > maximumRunDistance),
  );
  if (broadphaseWorkCounters) {
    broadphaseWorkCounters.collectibleRetainedCount += collectibles.length;
    broadphaseWorkCounters.collectibleCandidateCount += candidates.length;
  }

  const awarded = candidates.filter((collectible) => {
    if (state.consumedCollectibleIds.includes(getLogicalCollectibleSpawnIdentity(collectible))) {
      return false;
    }
    if (broadphaseWorkCounters) {
      broadphaseWorkCounters.collectibleCollisionEvaluationCount += 1;
    }
    const contactSeconds = getFirstPlayerContactSeconds(
      distance,
      scrollSpeed,
      trajectory,
      createCollectibleHitbox(collectible, pickupHalfSize),
      elapsedSeconds,
    );
    if (contactSeconds === null) {
      return false;
    }
    if (broadphaseWorkCounters) {
      broadphaseWorkCounters.collectibleContactResolutionCount += 1;
    }
    return !lethalHazards.some((hazard) =>
      hasLethalCollisionBy(
        initialRunState,
        trajectory,
        elapsedSeconds,
        runMotionTuning,
        hazard,
        contactSeconds,
        workCounters,
        broadphaseWorkCounters,
      ),
    );
  });
  if (awarded.length === 0) {
    return state;
  }

  const retainedIds = new Set(collectibles.map(getLogicalCollectibleSpawnIdentity));
  return Object.freeze({
    collectedCount: state.collectedCount + awarded.length,
    collectedValue: awarded.reduce((total, { value }) => total + value, state.collectedValue),
    consumedCollectibleIds: Object.freeze(
      [
        ...state.consumedCollectibleIds.filter((identity) => retainedIds.has(identity)),
        ...awarded.map(getLogicalCollectibleSpawnIdentity),
      ].sort(),
    ),
  });
};
