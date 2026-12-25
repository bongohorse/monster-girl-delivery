import type { RunMotionValues } from '../config/RunMotionConfig';
import {
  isBehavioralLogicalHazard,
  resolveVerticalPatrolOffsetAtRunDistance,
  type VerticalPatrolHazardBehavior,
} from '../hazards/HazardArchetype';
import {
  createPrototypeZapperGeometry,
  doesHitboxOverlapPrototypeZapper,
  isPrototypeZapperHazard,
  PROTOTYPE_ZAPPER_GRAZE_PADDING,
  type PrototypeZapperHazard,
  resolvePrototypeZapperAngleDegrees,
  writePrototypeZapperGeometry,
} from '../hazards/PrototypeZapperHazard';
import type { PrototypeBroadphaseWorkCounters } from './PrototypeBroadphaseWork';
import type { RunMotionState } from './RunMotionSimulation';
import type {
  VerticalFlightState,
  VerticalFlightTrajectory,
  VerticalFlightTrajectorySegment,
} from './VerticalFlightSimulation';

export interface LogicalHitbox {
  bottom: number;
  left: number;
  right: number;
  top: number;
}

export interface LogicalHazard {
  /** Lethal portion of the current simulation step; omitted means the whole step. */
  collisionInterval?: Readonly<LogicalHazardCollisionInterval>;
  /** True only when this interval ends the occurrence's final Active phase, not just the frame. */
  collisionEndsAtIntervalEnd?: boolean;
  /** Optional world-space horizontal velocity for hazards that move independently of run scroll. */
  horizontalVelocity?: number;
  hitbox: Readonly<LogicalHitbox>;
}

export interface LogicalHazardCollisionInterval {
  readonly endSeconds: number;
  readonly startSeconds: number;
}

export interface PrototypePlayerCollisionExtents {
  bottom: number;
  left: number;
  right: number;
  top: number;
}

/**
 * Optional additive diagnostics for work actually performed by the authoritative Zapper collision
 * path. Gameplay never reads these values; Director/performance tooling may supply one collector.
 */
export interface PrototypeZapperCollisionWorkCounters {
  broadphaseRejectedCallCount: number;
  candidateSampleCount: number;
  collisionCallCount: number;
  evaluatedSampleCount: number;
  geometryResolutionCount: number;
  primaryNarrowphaseCheckCount: number;
  secondaryNarrowphaseCheckCount: number;
}

export const createPrototypeZapperCollisionWorkCounters =
  (): PrototypeZapperCollisionWorkCounters => ({
    broadphaseRejectedCallCount: 0,
    candidateSampleCount: 0,
    collisionCallCount: 0,
    evaluatedSampleCount: 0,
    geometryResolutionCount: 0,
    primaryNarrowphaseCheckCount: 0,
    secondaryNarrowphaseCheckCount: 0,
  });

export const resetPrototypeZapperCollisionWorkCounters = (
  counters: PrototypeZapperCollisionWorkCounters,
): void => {
  counters.broadphaseRejectedCallCount = 0;
  counters.candidateSampleCount = 0;
  counters.collisionCallCount = 0;
  counters.evaluatedSampleCount = 0;
  counters.geometryResolutionCount = 0;
  counters.primaryNarrowphaseCheckCount = 0;
  counters.secondaryNarrowphaseCheckCount = 0;
};

/**
 * Temporary M2 collision footprint around the player's logical position. Callers may supply tuned
 * extents later without coupling the rule to a sprite or Phaser body.
 */
export const PROTOTYPE_PLAYER_COLLISION_EXTENTS: Readonly<PrototypePlayerCollisionExtents> =
  Object.freeze({
    left: 18,
    right: 18,
    top: 24,
    bottom: 24,
  });

export const assertValidPlayerCollisionExtents = (
  extents: Readonly<PrototypePlayerCollisionExtents>,
): void => {
  if (
    !Number.isFinite(extents.left) ||
    extents.left < 0 ||
    !Number.isFinite(extents.right) ||
    extents.right < 0 ||
    !Number.isFinite(extents.top) ||
    extents.top < 0 ||
    !Number.isFinite(extents.bottom) ||
    extents.bottom < 0
  ) {
    throw new RangeError('Player collision extents must be finite and non-negative.');
  }
};

/** Creates the player's world-space logical hitbox from deterministic run and flight state. */
export const createPrototypePlayerHitbox = (
  runState: Readonly<RunMotionState>,
  flightState: Readonly<VerticalFlightState>,
  extents: Readonly<PrototypePlayerCollisionExtents> = PROTOTYPE_PLAYER_COLLISION_EXTENTS,
): LogicalHitbox => ({
  left: runState.distance - extents.left,
  right: runState.distance + extents.right,
  top: flightState.positionY - extents.top,
  bottom: flightState.positionY + extents.bottom,
});

/**
 * Pure positive-area AABB overlap. Hitboxes that only share an edge do not overlap, keeping the
 * collision boundary explicit and stable across renderers.
 */
export const doLogicalHitboxesOverlap = (
  first: Readonly<LogicalHitbox>,
  second: Readonly<LogicalHitbox>,
): boolean =>
  first.left < second.right &&
  first.right > second.left &&
  first.top < second.bottom &&
  first.bottom > second.top;

/** Height on one flight segment, `elapsedSeconds` into the step. */
export const evaluateFlightSegmentPosition = (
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

/** Height of the courier `elapsedSeconds` into the step that produced `trajectory`. */
export const evaluateFlightTrajectoryPosition = (
  { finalState, segments }: Readonly<VerticalFlightTrajectory>,
  elapsedSeconds: number,
): number => {
  let current = segments[0];
  for (const segment of segments) {
    current = segment;
    if (elapsedSeconds <= segment.endSeconds) {
      break;
    }
  }
  return current ? evaluateFlightSegmentPosition(current, elapsedSeconds) : finalState.positionY;
};

/** The lethal part of the step. It is empty when both ends are the same. */
export const getHazardInterval = (
  hazard: Readonly<LogicalHazard>,
  elapsedSeconds: number,
): Readonly<LogicalHazardCollisionInterval> =>
  hazard.collisionInterval ?? { startSeconds: 0, endSeconds: elapsedSeconds };

/**
 * When the player, with the given extents, passes the hazard horizontally. A hazard that keeps pace
 * with the run is passed all the time or never.
 */
export const getHorizontalContactWindow = (
  initialDistance: number,
  scrollSpeed: number,
  hazard: Readonly<LogicalHazard>,
  extents: Readonly<PrototypePlayerCollisionExtents>,
): Readonly<LogicalHazardCollisionInterval> | null => {
  const relativeScrollSpeed = scrollSpeed - (hazard.horizontalVelocity ?? 0);
  const minimumDistance = hazard.hitbox.left - extents.right;
  const maximumDistance = hazard.hitbox.right + extents.left;
  if (relativeScrollSpeed === 0) {
    return initialDistance > minimumDistance && initialDistance < maximumDistance
      ? { startSeconds: Number.NEGATIVE_INFINITY, endSeconds: Number.POSITIVE_INFINITY }
      : null;
  }
  const firstSeconds = (minimumDistance - initialDistance) / relativeScrollSpeed;
  const secondSeconds = (maximumDistance - initialDistance) / relativeScrollSpeed;
  return {
    startSeconds: Math.min(firstSeconds, secondSeconds),
    endSeconds: Math.max(firstSeconds, secondSeconds),
  };
};

interface HeightRange {
  readonly maximum: number;
  readonly minimum: number;
}

/** Lowest and highest flight height within `interval`. */
const getFlightHeightRange = (
  trajectory: Readonly<VerticalFlightTrajectory>,
  interval: Readonly<LogicalHazardCollisionInterval>,
): Readonly<HeightRange> => {
  let minimum = Number.POSITIVE_INFINITY;
  let maximum = Number.NEGATIVE_INFINITY;
  const include = (positionY: number): void => {
    minimum = Math.min(minimum, positionY);
    maximum = Math.max(maximum, positionY);
  };

  for (const segment of trajectory.segments) {
    const startSeconds = Math.max(interval.startSeconds, segment.startSeconds);
    const endSeconds = Math.min(interval.endSeconds, segment.endSeconds);
    if (endSeconds < startSeconds) {
      continue;
    }
    include(evaluateFlightSegmentPosition(segment, startSeconds));
    include(evaluateFlightSegmentPosition(segment, endSeconds));
    const vertexSeconds = segment.startSeconds - segment.velocityY / segment.accelerationY;
    if (vertexSeconds > startSeconds && vertexSeconds < endSeconds) {
      include(evaluateFlightSegmentPosition(segment, vertexSeconds));
    }
  }
  return { maximum, minimum };
};

const addCandidate = (
  candidates: number[],
  candidate: number,
  startSeconds: number,
  endSeconds: number,
): void => {
  if (candidate >= startSeconds && candidate <= endSeconds) {
    candidates.push(candidate);
  }
};

type PatrollingHazard = LogicalHazard & {
  readonly behavior: Readonly<VerticalPatrolHazardBehavior>;
  readonly runDistance: number;
};

const isPatrollingHazard = (
  hazard: Readonly<LogicalHazard>,
): hazard is Readonly<PatrollingHazard> =>
  isBehavioralLogicalHazard(hazard) && hazard.behavior.kind === 'vertical-patrol';

/**
 * Adds the constant-sized set that contains the extrema of a quadratic sampled at one family of
 * vertical-patrol turns. First/last turns cover monotone extrema; the two integers nearest the
 * quadratic vertex cover an interior extremum, regardless of how many patrol cycles elapsed.
 */
const addPatrolTurnCandidates = (
  candidates: number[],
  segment: Readonly<VerticalFlightTrajectorySegment>,
  startSeconds: number,
  endSeconds: number,
  rawCycleAtZero: number,
  cyclesPerSecond: number,
  turnOffset: 0 | 0.5,
): void => {
  const firstIndex = Math.ceil(rawCycleAtZero + cyclesPerSecond * startSeconds - turnOffset);
  const lastIndex = Math.floor(rawCycleAtZero + cyclesPerSecond * endSeconds - turnOffset);
  if (firstIndex > lastIndex) {
    return;
  }

  const addIndex = (index: number): void => {
    const boundedIndex = Math.min(lastIndex, Math.max(firstIndex, index));
    addCandidate(
      candidates,
      (boundedIndex + turnOffset - rawCycleAtZero) / cyclesPerSecond,
      startSeconds,
      endSeconds,
    );
  };

  addIndex(firstIndex);
  addIndex(lastIndex);
  if (segment.accelerationY !== 0) {
    const vertexSeconds = segment.startSeconds - segment.velocityY / segment.accelerationY;
    const vertexIndex = rawCycleAtZero + cyclesPerSecond * vertexSeconds - turnOffset;
    addIndex(Math.floor(vertexIndex));
    addIndex(Math.ceil(vertexIndex));
  }
};

/** Like `getFlightHeightRange`, but measured from a hazard that drifts up and down. */
const getHeightRangeAbovePatrol = (
  trajectory: Readonly<VerticalFlightTrajectory>,
  initialDistance: number,
  scrollSpeed: number,
  hazard: Readonly<PatrollingHazard>,
  interval: Readonly<LogicalHazardCollisionInterval>,
): Readonly<HeightRange> => {
  let minimum = Number.POSITIVE_INFINITY;
  let maximum = Number.NEGATIVE_INFINITY;
  const { amplitudeY, cycleDistance, phaseOffset } = hazard.behavior;
  const cyclesPerSecond = scrollSpeed / cycleDistance;
  const rawCycleAtZero = (initialDistance - hazard.runDistance) / cycleDistance + phaseOffset;
  const patrolSpeed = (4 * amplitudeY * scrollSpeed) / cycleDistance;

  for (const segment of trajectory.segments) {
    const startSeconds = Math.max(interval.startSeconds, segment.startSeconds);
    const endSeconds = Math.min(interval.endSeconds, segment.endSeconds);
    if (endSeconds < startSeconds) {
      continue;
    }

    const candidates = [startSeconds, endSeconds];
    if (segment.accelerationY !== 0) {
      for (const hazardVelocity of [patrolSpeed, -patrolSpeed]) {
        const criticalSeconds =
          segment.startSeconds + (hazardVelocity - segment.velocityY) / segment.accelerationY;
        const cycleProgress = (((rawCycleAtZero + cyclesPerSecond * criticalSeconds) % 1) + 1) % 1;
        const actualHazardVelocity = cycleProgress < 0.5 ? patrolSpeed : -patrolSpeed;
        if (actualHazardVelocity === hazardVelocity) {
          addCandidate(candidates, criticalSeconds, startSeconds, endSeconds);
        }
      }
    }
    for (const turnOffset of [0, 0.5] as const) {
      addPatrolTurnCandidates(
        candidates,
        segment,
        startSeconds,
        endSeconds,
        rawCycleAtZero,
        cyclesPerSecond,
        turnOffset,
      );
    }

    for (const candidate of candidates) {
      const relativePositionY =
        evaluateFlightSegmentPosition(segment, candidate) -
        resolveVerticalPatrolOffsetAtRunDistance(hazard, initialDistance + scrollSpeed * candidate);
      minimum = Math.min(minimum, relativePositionY);
      maximum = Math.max(maximum, relativePositionY);
    }
  }

  return { maximum, minimum };
};

const intervalContainsPeriodicPhase = (
  minimum: number,
  maximum: number,
  phase: number,
  period: number,
): boolean => {
  const firstIndex = Math.ceil((minimum - phase) / period);
  return phase + firstIndex * period <= maximum;
};

/** Box around everything a Zapper covers within `interval`: its hitbox, or the arc it turns. */
const getZapperReach = (
  { behavior, hitbox }: Readonly<PrototypeZapperHazard>,
  initialSimulationSeconds: number,
  interval: Readonly<LogicalHazardCollisionInterval>,
  padding: number,
): Readonly<LogicalHitbox> => {
  const { rotation } = behavior;
  if (!rotation) {
    return {
      left: hitbox.left - padding,
      right: hitbox.right + padding,
      top: hitbox.top - padding,
      bottom: hitbox.bottom + padding,
    };
  }

  const direction = rotation.direction === 'clockwise' ? 1 : -1;
  const startDegrees = resolvePrototypeZapperAngleDegrees(
    behavior,
    initialSimulationSeconds + interval.startSeconds,
  );
  const sweepDegrees =
    direction * rotation.speedDegreesPerSecond * (interval.endSeconds - interval.startSeconds);
  const firstRadians = (startDegrees * Math.PI) / 180;
  const secondRadians = ((startDegrees + sweepDegrees) * Math.PI) / 180;
  const minimumRadians = Math.min(firstRadians, secondRadians);
  const maximumRadians = Math.max(firstRadians, secondRadians);
  const maximumCosine = intervalContainsPeriodicPhase(minimumRadians, maximumRadians, 0, Math.PI)
    ? 1
    : Math.max(Math.abs(Math.cos(minimumRadians)), Math.abs(Math.cos(maximumRadians)));
  const maximumSine = intervalContainsPeriodicPhase(
    minimumRadians,
    maximumRadians,
    Math.PI / 2,
    Math.PI,
  )
    ? 1
    : Math.max(Math.abs(Math.sin(minimumRadians)), Math.abs(Math.sin(maximumRadians)));

  const centerX = (hitbox.left + hitbox.right) / 2;
  const centerY = (hitbox.top + hitbox.bottom) / 2;
  const halfLength = behavior.length / 2;
  const radius = behavior.endpointDiameter / 2 + padding;
  return {
    left: centerX - halfLength * maximumCosine - radius,
    right: centerX + halfLength * maximumCosine + radius,
    top: centerY - halfLength * maximumSine - radius,
    bottom: centerY + halfLength * maximumSine + radius,
  };
};

const ZAPPER_MAX_COLLISION_SAMPLE_DISTANCE = 0.5;
const ZAPPER_MAX_COLLISION_SAMPLE_SECONDS = 1 / 720;

/**
 * Times at which a Zapper contact is checked: the ends of the interval, the turning points of the
 * flight, and two lattices anchored to absolute run distance and simulation time. The anchors keep
 * the result independent of how the frame rate cuts the run into steps.
 */
const getZapperSampleSeconds = (
  { segments }: Readonly<VerticalFlightTrajectory>,
  { distance, simulationSeconds = 0 }: Readonly<RunMotionState>,
  scrollSpeed: number,
  { endSeconds, startSeconds }: Readonly<LogicalHazardCollisionInterval>,
): ReadonlyArray<number> => {
  const samples = [startSeconds, endSeconds];
  const add = (seconds: number): void => {
    if (seconds > startSeconds && seconds < endSeconds) {
      samples.push(seconds);
    }
  };
  for (const segment of segments) {
    add(segment.endSeconds);
    add(segment.startSeconds - segment.velocityY / segment.accelerationY);
  }
  const lastDistanceIndex = Math.floor(
    (distance + scrollSpeed * endSeconds) / ZAPPER_MAX_COLLISION_SAMPLE_DISTANCE,
  );
  for (
    let index = Math.ceil(
      (distance + scrollSpeed * startSeconds) / ZAPPER_MAX_COLLISION_SAMPLE_DISTANCE,
    );
    index <= lastDistanceIndex;
    index += 1
  ) {
    add((index * ZAPPER_MAX_COLLISION_SAMPLE_DISTANCE - distance) / scrollSpeed);
  }
  const lastTimeIndex = Math.floor(
    (simulationSeconds + endSeconds) / ZAPPER_MAX_COLLISION_SAMPLE_SECONDS,
  );
  for (
    let index = Math.ceil((simulationSeconds + startSeconds) / ZAPPER_MAX_COLLISION_SAMPLE_SECONDS);
    index <= lastTimeIndex;
    index += 1
  ) {
    add(index * ZAPPER_MAX_COLLISION_SAMPLE_SECONDS - simulationSeconds);
  }
  return samples;
};

export interface PrototypeZapperContacts {
  /** The player touches the lethal beam or a node. */
  readonly coreHit: boolean;
  /** She only touches the shell around them. Always false after a core hit in the same step. */
  readonly grazeHit: boolean;
}

/**
 * Continuous-step authority for static and rotating Zappers. Boxes around the player's path and
 * around everything the Zapper covers rule out most steps. What remains is checked pose by pose, for
 * the lethal core and, on request, the near-miss shell in the same pass.
 */
export const evaluateZapperContactsDuringStep = (
  initialRunState: Readonly<RunMotionState>,
  trajectory: Readonly<VerticalFlightTrajectory>,
  elapsedSeconds: number,
  { baseScrollSpeed }: Readonly<RunMotionValues>,
  hazard: Readonly<PrototypeZapperHazard>,
  playerExtents: Readonly<PrototypePlayerCollisionExtents>,
  includeGraze: boolean,
  workCounters?: PrototypeZapperCollisionWorkCounters,
): Readonly<PrototypeZapperContacts> => {
  const contacts = { coreHit: false, grazeHit: false };
  if (workCounters) {
    workCounters.collisionCallCount += 1;
  }
  const interval = getHazardInterval(hazard, elapsedSeconds);
  if (interval.endSeconds <= interval.startSeconds) {
    return contacts;
  }

  const { distance, simulationSeconds = 0 } = initialRunState;
  const heights = getFlightHeightRange(trajectory, interval);
  const sweptPlayer: LogicalHitbox = {
    left: distance + baseScrollSpeed * interval.startSeconds - playerExtents.left,
    right: distance + baseScrollSpeed * interval.endSeconds + playerExtents.right,
    top: heights.minimum - playerExtents.top,
    bottom: heights.maximum + playerExtents.bottom,
  };
  const reach = getZapperReach(
    hazard,
    simulationSeconds,
    interval,
    includeGraze ? PROTOTYPE_ZAPPER_GRAZE_PADDING : 0,
  );
  if (!doLogicalHitboxesOverlap(sweptPlayer, reach)) {
    if (workCounters) {
      workCounters.broadphaseRejectedCallCount += 1;
    }
    return contacts;
  }

  const geometry = createPrototypeZapperGeometry();
  const poseZapper = (seconds: number): void => {
    writePrototypeZapperGeometry(geometry, hazard, simulationSeconds + seconds);
    if (workCounters) {
      workCounters.geometryResolutionCount += 1;
    }
  };
  /** Checks one box against the current pose; a core hit ends the search. */
  const touchesCore = (player: Readonly<LogicalHitbox>): boolean => {
    if (workCounters) {
      workCounters.primaryNarrowphaseCheckCount += 1;
    }
    if (doesHitboxOverlapPrototypeZapper(player, geometry)) {
      contacts.coreHit = true;
      contacts.grazeHit = false;
      return true;
    }
    if (includeGraze && !contacts.grazeHit) {
      if (workCounters) {
        workCounters.secondaryNarrowphaseCheckCount += 1;
      }
      contacts.grazeHit = doesHitboxOverlapPrototypeZapper(
        player,
        geometry,
        PROTOTYPE_ZAPPER_GRAZE_PADDING,
      );
    }
    return false;
  };

  const rotating = hazard.behavior.rotation !== undefined;
  if (!rotating) {
    poseZapper(0);
    if (heights.minimum === heights.maximum) {
      // Level flight past a standing Zapper sweeps exactly this one box.
      touchesCore(sweptPlayer);
      return contacts;
    }
  }

  const samples = getZapperSampleSeconds(trajectory, initialRunState, baseScrollSpeed, interval);
  if (workCounters) {
    workCounters.candidateSampleCount += samples.length;
  }
  const player: LogicalHitbox = { bottom: 0, left: 0, right: 0, top: 0 };
  for (const seconds of samples) {
    if (workCounters) {
      workCounters.evaluatedSampleCount += 1;
    }
    const playerDistance = distance + baseScrollSpeed * seconds;
    const positionY = evaluateFlightTrajectoryPosition(trajectory, seconds);
    player.left = playerDistance - playerExtents.left;
    player.right = playerDistance + playerExtents.right;
    player.top = positionY - playerExtents.top;
    player.bottom = positionY + playerExtents.bottom;
    if (rotating) {
      poseZapper(seconds);
    }
    if (touchesCore(player)) {
      break;
    }
  }
  return contacts;
};

/**
 * Tests continuous positive-area overlap during one authoritative run step. Horizontal relative
 * motion is linear and may include an independently moving hazard. Flight is the exact bounded
 * polynomial trajectory produced by VerticalFlightSimulation; vertical patrol is an exact triangle
 * wave. Zappers use their compound capsule/circle geometry and authoritative simulation-time pose
 * instead of their conservative scheduling AABB.
 */
export const isPlayerCollidingWithHazardDuringStep = (
  initialRunState: Readonly<RunMotionState>,
  trajectory: Readonly<VerticalFlightTrajectory>,
  elapsedSeconds: number,
  runMotionTuning: Readonly<RunMotionValues>,
  hazard: Readonly<LogicalHazard>,
  playerExtents: Readonly<PrototypePlayerCollisionExtents> = PROTOTYPE_PLAYER_COLLISION_EXTENTS,
  workCounters?: PrototypeZapperCollisionWorkCounters,
): boolean => {
  if (isPrototypeZapperHazard(hazard)) {
    return evaluateZapperContactsDuringStep(
      initialRunState,
      trajectory,
      elapsedSeconds,
      runMotionTuning,
      hazard,
      playerExtents,
      false,
      workCounters,
    ).coreHit;
  }

  const { distance } = initialRunState;
  const scrollSpeed = runMotionTuning.baseScrollSpeed;
  const contactWindow = getHorizontalContactWindow(distance, scrollSpeed, hazard, playerExtents);
  if (!contactWindow) {
    return false;
  }
  const lethal = getHazardInterval(hazard, elapsedSeconds);
  const interval = {
    startSeconds: Math.max(lethal.startSeconds, contactWindow.startSeconds),
    endSeconds: Math.min(lethal.endSeconds, contactWindow.endSeconds),
  };
  if (interval.endSeconds <= interval.startSeconds) {
    return false;
  }

  const heights = isPatrollingHazard(hazard)
    ? getHeightRangeAbovePatrol(trajectory, distance, scrollSpeed, hazard, interval)
    : getFlightHeightRange(trajectory, interval);
  return (
    heights.minimum < hazard.hitbox.bottom + playerExtents.top &&
    heights.maximum > hazard.hitbox.top - playerExtents.bottom
  );
};

/**
 * Whether the courier has already touched the lethal core by `boundarySeconds` into the step. This
 * answers only that; it does not calculate an exact physical time of impact.
 */
export const hasLethalCollisionBy = (
  initialRunState: Readonly<RunMotionState>,
  trajectory: Readonly<VerticalFlightTrajectory>,
  elapsedSeconds: number,
  runMotionTuning: Readonly<RunMotionValues>,
  hazard: Readonly<LogicalHazard>,
  boundarySeconds: number,
  workCounters?: PrototypeZapperCollisionWorkCounters,
  broadphaseWorkCounters?: PrototypeBroadphaseWorkCounters,
): boolean => {
  const { endSeconds, startSeconds } = getHazardInterval(hazard, elapsedSeconds);
  const boundedEndSeconds = Math.min(endSeconds, boundarySeconds);
  if (boundedEndSeconds <= startSeconds) {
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
    { ...hazard, collisionInterval: { startSeconds, endSeconds: boundedEndSeconds } },
    PROTOTYPE_PLAYER_COLLISION_EXTENTS,
    workCounters,
  );
};
