import type { RunMotionValues } from '../config/RunMotionConfig';
import {
  getLogicalCollectibleSpawnIdentity,
  type LogicalCollectibleSpawnInstance,
} from '../generation/GeneratedCollectibles';
import {
  isPlayerCollidingWithHazardDuringStep,
  type LogicalHazard,
  type LogicalHazardCollisionInterval,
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
  readonly earnedReward: number;
  readonly pendingCollectibleIds: ReadonlyArray<string>;
}

export const EMPTY_PROTOTYPE_COLLECTIBLE_RUN_STATE: Readonly<PrototypeCollectibleRunState> =
  Object.freeze({
    collectedCount: 0,
    collectedValue: 0,
    consumedCollectibleIds: Object.freeze([]),
    earnedReward: 0,
    pendingCollectibleIds: Object.freeze([]),
  });

const getHazardInterval = (
  hazard: Readonly<LogicalHazard>,
  elapsedSeconds: number,
): Readonly<LogicalHazardCollisionInterval> =>
  hazard.collisionInterval ?? { startSeconds: 0, endSeconds: elapsedSeconds };

const createCollectibleHitbox = (
  collectible: Readonly<LogicalCollectibleSpawnInstance>,
  halfSize: number,
): Readonly<LogicalHazard> =>
  Object.freeze({
    hitbox: Object.freeze({
      left: collectible.runDistance - halfSize,
      right: collectible.runDistance + halfSize,
      top: collectible.y - halfSize,
      bottom: collectible.y + halfSize,
    }),
  });

const findFirstCollectibleAtOrAfterRunDistance = (
  collectibles: ReadonlyArray<Readonly<LogicalCollectibleSpawnInstance>>,
  runDistance: number,
): number => {
  let low = 0;
  let high = collectibles.length;

  while (low < high) {
    const middle = low + Math.floor((high - low) / 2);
    const collectible = collectibles[middle];
    if (collectible !== undefined && collectible.runDistance < runDistance) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }

  return low;
};

const findFirstCollectibleAfterRunDistance = (
  collectibles: ReadonlyArray<Readonly<LogicalCollectibleSpawnInstance>>,
  runDistance: number,
): number => {
  let low = 0;
  let high = collectibles.length;

  while (low < high) {
    const middle = low + Math.floor((high - low) / 2);
    const collectible = collectibles[middle];
    if (collectible !== undefined && collectible.runDistance <= runDistance) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }

  return low;
};

const evaluateSegmentPosition = (
  segment: Readonly<VerticalFlightTrajectorySegment>,
  elapsedSeconds: number,
): number => {
  const localSeconds = elapsedSeconds - segment.startSeconds;
  return (
    segment.positionY +
    segment.velocityY * localSeconds +
    0.5 * segment.accelerationY * localSeconds * localSeconds
  );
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

    const startPosition = evaluateSegmentPosition(segment, segmentStart);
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

    for (let index = 0; index < uniqueCandidates.length - 1; index += 1) {
      const intervalStart = uniqueCandidates[index];
      const intervalEnd = uniqueCandidates[index + 1];
      if (
        intervalStart === undefined ||
        intervalEnd === undefined ||
        intervalEnd <= intervalStart
      ) {
        continue;
      }
      const midpoint = intervalStart + (intervalEnd - intervalStart) / 2;
      const midpointPosition = evaluateSegmentPosition(segment, midpoint);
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
  let horizontalStart = earliestSeconds;
  let horizontalEnd = elapsedSeconds;

  if (scrollSpeed === 0) {
    if (initialDistance <= minimumDistance || initialDistance >= maximumDistance) {
      return null;
    }
  } else {
    const firstSeconds = (minimumDistance - initialDistance) / scrollSpeed;
    const secondSeconds = (maximumDistance - initialDistance) / scrollSpeed;
    horizontalStart = Math.max(earliestSeconds, Math.min(firstSeconds, secondSeconds));
    horizontalEnd = Math.min(elapsedSeconds, Math.max(firstSeconds, secondSeconds));
    if (horizontalEnd <= horizontalStart) {
      return null;
    }
  }

  return getFirstVerticalOverlapSeconds(
    trajectory,
    horizontalStart,
    horizontalEnd,
    hitbox.top - PROTOTYPE_PLAYER_COLLISION_EXTENTS.bottom,
    hitbox.bottom + PROTOTYPE_PLAYER_COLLISION_EXTENTS.top,
  );
};

/** Returns the first coin contact boundary inside this step for pickup/death ordering. */
const getFirstCollectibleContactSeconds = (
  initialDistance: number,
  scrollSpeed: number,
  trajectory: Readonly<VerticalFlightTrajectory>,
  pickup: Readonly<LogicalHazard>,
  elapsedSeconds: number,
): number | null =>
  getFirstPlayerContactSeconds(
    initialDistance,
    scrollSpeed,
    trajectory,
    pickup.hitbox,
    elapsedSeconds,
  );

const hasLethalCollisionBy = (
  initialRunState: Readonly<RunMotionState>,
  trajectory: Readonly<VerticalFlightTrajectory>,
  elapsedSeconds: number,
  runMotionTuning: Readonly<RunMotionValues>,
  hazard: Readonly<LogicalHazard>,
  boundarySeconds: number,
  workCounters?: PrototypeZapperCollisionWorkCounters,
  broadphaseWorkCounters?: PrototypeBroadphaseWorkCounters,
): boolean => {
  if (boundarySeconds <= 0) {
    return false;
  }

  const interval = getHazardInterval(hazard, elapsedSeconds);
  const boundedEndSeconds = Math.min(interval.endSeconds, boundarySeconds);
  if (boundedEndSeconds <= interval.startSeconds) {
    return false;
  }

  if (broadphaseWorkCounters) {
    broadphaseWorkCounters.hazardCollisionEvaluationCount += 1;
  }
  return isPlayerCollidingWithHazardDuringStep(
    initialRunState,
    trajectory,
    boundarySeconds,
    runMotionTuning,
    {
      ...hazard,
      collisionInterval: {
        startSeconds: interval.startSeconds,
        endSeconds: boundedEndSeconds,
      },
    },
    PROTOTYPE_PLAYER_COLLISION_EXTENTS,
    workCounters,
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
 *
 * The authoritative run orchestrator may supply the lethal-core hazards already resolved by Graze
 * for the same positive simulation step. Standalone callers can omit that evidence and retain the
 * previous lazy fallback.
 */
export const evaluatePrototypeCollectibleStep = (
  state: Readonly<PrototypeCollectibleRunState>,
  initialRunState: Readonly<RunMotionState>,
  trajectory: Readonly<VerticalFlightTrajectory>,
  elapsedSeconds: number,
  runMotionTuning: Readonly<RunMotionValues>,
  collectibles: ReadonlyArray<Readonly<LogicalCollectibleSpawnInstance>>,
  hazards: ReadonlyArray<Readonly<LogicalHazard>>,
  resolvedLethalHazards: ReadonlyArray<Readonly<LogicalHazard>> | null = null,
  workCounters?: PrototypeZapperCollisionWorkCounters,
  broadphaseWorkCounters?: PrototypeBroadphaseWorkCounters,
  /** Widened by the coin magnet and further by a mount. */
  pickupHalfSize = PROTOTYPE_COLLECTIBLE_HALF_SIZE,
): Readonly<PrototypeCollectibleRunState> => {
  if (elapsedSeconds === 0) {
    return state;
  }

  if (broadphaseWorkCounters) {
    broadphaseWorkCounters.collectibleRetainedCount += collectibles.length;
  }

  const finalDistance = initialRunState.distance + runMotionTuning.baseScrollSpeed * elapsedSeconds;
  const minimumPlayerDistance = Math.min(initialRunState.distance, finalDistance);
  const maximumPlayerDistance = Math.max(initialRunState.distance, finalDistance);
  const minimumCandidateRunDistance =
    minimumPlayerDistance - PROTOTYPE_PLAYER_COLLISION_EXTENTS.left - pickupHalfSize;
  const maximumCandidateRunDistance =
    maximumPlayerDistance + PROTOTYPE_PLAYER_COLLISION_EXTENTS.right + pickupHalfSize;
  const firstCandidateIndex = findFirstCollectibleAtOrAfterRunDistance(
    collectibles,
    minimumCandidateRunDistance,
  );
  const candidateEndIndex = findFirstCollectibleAfterRunDistance(
    collectibles,
    maximumCandidateRunDistance,
  );
  if (broadphaseWorkCounters) {
    broadphaseWorkCounters.collectibleCandidateCount += candidateEndIndex - firstCandidateIndex;
  }

  if (firstCandidateIndex === candidateEndIndex) {
    return state;
  }

  const consumed = new Set(state.consumedCollectibleIds);
  let hazardsToCheck: ReadonlyArray<Readonly<LogicalHazard>> | undefined =
    resolvedLethalHazards ?? undefined;
  const awarded: Array<Readonly<LogicalCollectibleSpawnInstance>> = [];

  for (let index = firstCandidateIndex; index < candidateEndIndex; index += 1) {
    const collectible = collectibles[index];
    if (collectible === undefined) {
      continue;
    }

    const identity = getLogicalCollectibleSpawnIdentity(collectible);
    if (consumed.has(identity)) {
      continue;
    }

    const pickupHazard = createCollectibleHitbox(collectible, pickupHalfSize);
    if (broadphaseWorkCounters) {
      broadphaseWorkCounters.collectibleCollisionEvaluationCount += 1;
    }
    if (
      !isPlayerCollidingWithHazardDuringStep(
        initialRunState,
        trajectory,
        elapsedSeconds,
        runMotionTuning,
        pickupHazard,
      )
    ) {
      continue;
    }

    if (broadphaseWorkCounters) {
      broadphaseWorkCounters.collectibleContactResolutionCount += 1;
    }
    const contactSeconds = getFirstCollectibleContactSeconds(
      initialRunState.distance,
      runMotionTuning.baseScrollSpeed,
      trajectory,
      pickupHazard,
      elapsedSeconds,
    );
    if (contactSeconds === null) {
      continue;
    }
    // Graze can provide the already-resolved lethal set. Standalone callers instead
    // check the retained hazards directly against the pickup prefix; a full-step
    // prefilter would repeat collision authority and can only add work.
    hazardsToCheck ??= hazards;
    if (
      hazardsToCheck.some((hazard) =>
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
      )
    ) {
      continue;
    }

    consumed.add(identity);
    awarded.push(collectible);
  }

  if (awarded.length === 0) {
    return state;
  }

  const retainedIds = new Set(collectibles.map(getLogicalCollectibleSpawnIdentity));
  for (const identity of consumed) {
    if (!retainedIds.has(identity)) {
      consumed.delete(identity);
    }
  }

  awarded.sort((first, second) =>
    getLogicalCollectibleSpawnIdentity(first).localeCompare(
      getLogicalCollectibleSpawnIdentity(second),
    ),
  );
  const collectedValueDelta = awarded.reduce((total, collectible) => total + collectible.value, 0);

  return Object.freeze({
    collectedCount: state.collectedCount + awarded.length,
    collectedValue: state.collectedValue + collectedValueDelta,
    consumedCollectibleIds: Object.freeze([...consumed].sort()),
    earnedReward: state.earnedReward + collectedValueDelta,
    pendingCollectibleIds: Object.freeze([]),
  });
};
