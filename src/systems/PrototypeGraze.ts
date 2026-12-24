import type { RunMotionValues } from '../config/RunMotionConfig';
import {
  getLogicalHazardSpawnIdentity,
  type LogicalHazardSpawnIdentityFields,
} from '../generation/PatternSpawnScheduler';
import {
  getPrototypeZapperGrazePadding,
  isPrototypeZapperHazard,
} from '../hazards/PrototypeZapperHazard';
import {
  evaluatePlayerPrototypeZapperCoreAndGrazeDuringStep,
  isPlayerCollidingWithHazardDuringStep,
  type LogicalHazard,
  type LogicalHazardCollisionInterval,
  PROTOTYPE_PLAYER_COLLISION_EXTENTS,
  type PrototypePlayerCollisionExtents,
  type PrototypeZapperCollisionWorkCounters,
} from './HazardCollision';
import type { PrototypeBroadphaseWorkCounters } from './PrototypeBroadphaseWork';
import type { RunMotionState } from './RunMotionSimulation';
import type { VerticalFlightTrajectory } from './VerticalFlightSimulation';

/**
 * PROTOTYPE M5 near-miss footprint for legacy hazards. Zappers instead expand their authoritative
 * beam/node geometry by independently authorable Graze padding around the normal player core.
 */
export const PROTOTYPE_PLAYER_GRAZE_EXTENTS: Readonly<PrototypePlayerCollisionExtents> =
  Object.freeze({
    left: 26,
    right: 26,
    top: 32,
    bottom: 32,
  });

export interface PrototypeGrazeRunState {
  /** Deduplication history for occurrences still in the collision stream, not the whole run. */
  readonly consumedOccurrenceIds: ReadonlyArray<string>;
  readonly count: number;
  readonly pendingOccurrenceIds: ReadonlyArray<string>;
}

export interface PrototypeGrazeStepResult {
  readonly grazeDelta: number;
  readonly lethalCollision: boolean;
  /**
   * Complete lethal-core set for positive simulation steps. Zero-delta pause/resize checks retain
   * their existing short-circuit path and report null because pickup authority does not advance.
   */
  readonly resolvedLethalHazards: ReadonlyArray<Readonly<LogicalHazard>> | null;
  readonly state: Readonly<PrototypeGrazeRunState>;
}

export const EMPTY_PROTOTYPE_GRAZE_RUN_STATE: Readonly<PrototypeGrazeRunState> = Object.freeze({
  consumedOccurrenceIds: Object.freeze([]),
  count: 0,
  pendingOccurrenceIds: Object.freeze([]),
});
const EMPTY_RESOLVED_LETHAL_HAZARDS: ReadonlyArray<Readonly<LogicalHazard>> = Object.freeze([]);

type IdentifiedLogicalHazard = LogicalHazard & {
  readonly grazeOccurrenceId?: unknown;
  readonly entryId?: unknown;
  readonly patternEntryIndex?: unknown;
  readonly patternId?: unknown;
  readonly runDistance?: unknown;
};

/**
 * Reuses the generated spawn identity tuple when present. Focused headless tests may supply the
 * explicit grazeOccurrenceId seam without needing generation-domain fixtures.
 */
const getGrazeOccurrenceId = (hazard: Readonly<LogicalHazard>): string | null => {
  const identified = hazard as Readonly<IdentifiedLogicalHazard>;
  if (typeof identified.grazeOccurrenceId === 'string' && identified.grazeOccurrenceId.length > 0) {
    return identified.grazeOccurrenceId;
  }

  if (
    typeof identified.patternId === 'string' &&
    Number.isInteger(identified.patternEntryIndex) &&
    typeof identified.entryId === 'string' &&
    typeof identified.runDistance === 'number' &&
    Number.isFinite(identified.runDistance)
  ) {
    return getLogicalHazardSpawnIdentity(identified as Readonly<LogicalHazardSpawnIdentityFields>);
  }

  return null;
};

const getHazardInterval = (
  hazard: Readonly<LogicalHazard>,
  elapsedSeconds: number,
): Readonly<LogicalHazardCollisionInterval> =>
  hazard.collisionInterval ?? { startSeconds: 0, endSeconds: elapsedSeconds };

const getGrazeOpportunityExtents = (
  hazard: Readonly<LogicalHazard>,
): Readonly<PrototypePlayerCollisionExtents> => {
  if (!isPrototypeZapperHazard(hazard)) {
    return PROTOTYPE_PLAYER_GRAZE_EXTENTS;
  }

  const padding = getPrototypeZapperGrazePadding(hazard);
  const maximumPadding = Math.max(padding.beam, padding.endpoints);
  return Object.freeze({
    left: PROTOTYPE_PLAYER_COLLISION_EXTENTS.left + maximumPadding,
    right: PROTOTYPE_PLAYER_COLLISION_EXTENTS.right + maximumPadding,
    top: PROTOTYPE_PLAYER_COLLISION_EXTENTS.top + maximumPadding,
    bottom: PROTOTYPE_PLAYER_COLLISION_EXTENTS.bottom + maximumPadding,
  });
};

const getHorizontalOpportunityBounds = (
  initialDistance: number,
  scrollSpeed: number,
  hazard: Readonly<LogicalHazard>,
  extents: Readonly<PrototypePlayerCollisionExtents>,
): Readonly<LogicalHazardCollisionInterval> | null => {
  const hazardVelocity = hazard.horizontalVelocity ?? 0;
  if (!Number.isFinite(hazardVelocity)) {
    throw new RangeError('Hazard horizontalVelocity must be finite when provided.');
  }
  const relativeScrollSpeed = scrollSpeed - hazardVelocity;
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

/**
 * Returns the earliest point in this step after which a previously observed outer-zone contact is
 * fully qualified as a near miss. The complete outer horizontal opportunity must have passed, or an
 * explicitly final lifecycle interval must have ended. This is a conservative ordering boundary, not
 * a physical TOI, and deliberately cannot use the earlier end of the smaller lethal-core window as
 * proof that a vertically later Graze happened before another hazard's lethal contact.
 */
const canHazardReachPlayerHorizontallyDuringStep = (
  initialDistance: number,
  scrollSpeed: number,
  hazard: Readonly<LogicalHazard>,
  elapsedSeconds: number,
): boolean => {
  if (elapsedSeconds === 0) {
    return true;
  }

  const interval = hazard.collisionInterval ?? { startSeconds: 0, endSeconds: elapsedSeconds };
  if (
    !Number.isFinite(interval.startSeconds) ||
    !Number.isFinite(interval.endSeconds) ||
    interval.startSeconds < 0 ||
    interval.endSeconds < interval.startSeconds ||
    interval.endSeconds > elapsedSeconds
  ) {
    // Keep malformed inputs on the historical exact path so collision owns the validation error.
    return true;
  }
  if (interval.endSeconds === interval.startSeconds) {
    return true;
  }

  const opportunity = getHorizontalOpportunityBounds(
    initialDistance,
    scrollSpeed,
    hazard,
    getGrazeOpportunityExtents(hazard),
  );
  if (!opportunity) {
    return false;
  }

  return (
    Math.min(opportunity.endSeconds, interval.endSeconds) >
    Math.max(opportunity.startSeconds, interval.startSeconds)
  );
};

/**
 * Conservatively narrows the current collision stream before identity/Graze/contact work.
 *
 * Returns the original array by identity when every retained hazard is still a candidate. A new
 * array is allocated only after the first definite horizontal reject. Zero-delta and malformed
 * interval inputs retain the historical exact path.
 */
export const filterPrototypeHazardCandidatesForStep = (
  initialRunState: Readonly<RunMotionState>,
  elapsedSeconds: number,
  runMotionTuning: Readonly<RunMotionValues>,
  hazards: ReadonlyArray<Readonly<LogicalHazard>>,
  broadphaseWorkCounters?: PrototypeBroadphaseWorkCounters,
): ReadonlyArray<Readonly<LogicalHazard>> => {
  if (elapsedSeconds > 0 && broadphaseWorkCounters) {
    broadphaseWorkCounters.hazardRetainedCount += hazards.length;
  }

  if (
    elapsedSeconds === 0 ||
    hazards.length === 0 ||
    !Number.isFinite(initialRunState.distance) ||
    !Number.isFinite(runMotionTuning.baseScrollSpeed)
  ) {
    if (elapsedSeconds > 0 && broadphaseWorkCounters) {
      broadphaseWorkCounters.hazardCandidateCount += hazards.length;
    }
    return hazards;
  }

  let filtered: Array<Readonly<LogicalHazard>> | undefined;

  for (let index = 0; index < hazards.length; index += 1) {
    const hazard = hazards[index];
    if (hazard === undefined) {
      continue;
    }

    const candidate = canHazardReachPlayerHorizontallyDuringStep(
      initialRunState.distance,
      runMotionTuning.baseScrollSpeed,
      hazard,
      elapsedSeconds,
    );

    if (filtered) {
      if (candidate) {
        filtered.push(hazard);
      }
      continue;
    }

    if (!candidate) {
      filtered = hazards.slice(0, index);
    }
  }

  const candidates = filtered ?? hazards;
  if (broadphaseWorkCounters) {
    broadphaseWorkCounters.hazardCandidateCount += candidates.length;
  }
  return candidates;
};

const getGrazeResolutionSeconds = (
  initialDistance: number,
  scrollSpeed: number,
  hazard: Readonly<LogicalHazard>,
  elapsedSeconds: number,
): number | null => {
  const bounds = getHorizontalOpportunityBounds(
    initialDistance,
    scrollSpeed,
    hazard,
    getGrazeOpportunityExtents(hazard),
  );
  let resolutionSeconds = bounds?.endSeconds ?? Number.POSITIVE_INFINITY;

  if (hazard.collisionEndsAtIntervalEnd && hazard.collisionInterval) {
    resolutionSeconds = Math.min(resolutionSeconds, hazard.collisionInterval.endSeconds);
  }

  return resolutionSeconds <= elapsedSeconds ? Math.max(0, resolutionSeconds) : null;
};

/**
 * Reuses the existing continuous collision authority on the prefix ending at a Graze resolution
 * boundary. This answers only whether a lethal overlap has already happened by that deterministic
 * boundary; it does not calculate or expose an exact physical time of impact.
 */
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

const isPlayerInLegacyGrazeZoneDuringStep = (
  initialRunState: Readonly<RunMotionState>,
  trajectory: Readonly<VerticalFlightTrajectory>,
  elapsedSeconds: number,
  runMotionTuning: Readonly<RunMotionValues>,
  hazard: Readonly<LogicalHazard>,
  workCounters?: PrototypeZapperCollisionWorkCounters,
  broadphaseWorkCounters?: PrototypeBroadphaseWorkCounters,
): boolean => {
  if (broadphaseWorkCounters) {
    broadphaseWorkCounters.hazardCollisionEvaluationCount += 1;
  }
  return isPlayerCollidingWithHazardDuringStep(
    initialRunState,
    trajectory,
    elapsedSeconds,
    runMotionTuning,
    hazard,
    PROTOTYPE_PLAYER_GRAZE_EXTENTS,
    workCounters,
  );
};

/**
 * Evaluates lethal core collision and optional Graze from the same continuous trajectory/lifecycle
 * interval. Entering the outer zone only marks an occurrence pending. It is awarded after that outer
 * opportunity has safely resolved without a core hit, preventing a fine partition from counting a
 * pre-lethal outer-zone touch that a coarse terminal step would suppress. In a terminal step,
 * resolved different-hazard candidates are retained only when the existing continuous collision
 * authority confirms that no lethal overlap has happened by that candidate's resolution boundary.
 * Zappers resolve core and outer-padding contact from one shared sample/geometry pass when Graze is
 * still eligible. The full retained hazard stream owns occurrence history, while an optional
 * conservative contact-candidate subset may skip exact collision work for horizontally unreachable
 * hazards. Pending occurrences still resolve against the retained stream after their opportunity
 * passes. The boundary is deterministic qualification state, not unsupported physical TOI ordering.
 */
export const evaluatePrototypeGrazeStep = (
  state: Readonly<PrototypeGrazeRunState>,
  initialRunState: Readonly<RunMotionState>,
  trajectory: Readonly<VerticalFlightTrajectory>,
  elapsedSeconds: number,
  runMotionTuning: Readonly<RunMotionValues>,
  hazards: ReadonlyArray<Readonly<LogicalHazard>>,
  workCounters?: PrototypeZapperCollisionWorkCounters,
  contactHazards: ReadonlyArray<Readonly<LogicalHazard>> = hazards,
  broadphaseWorkCounters?: PrototypeBroadphaseWorkCounters,
): PrototypeGrazeStepResult => {
  // The lifecycle adapter omits Active intervals on zero-delta pause/resize updates. Preserve
  // qualification history through that transient absence while retaining the core collision rule.
  if (elapsedSeconds === 0) {
    return {
      grazeDelta: 0,
      lethalCollision: hazards.some((hazard) =>
        isPlayerCollidingWithHazardDuringStep(
          initialRunState,
          trajectory,
          elapsedSeconds,
          runMotionTuning,
          hazard,
          PROTOTYPE_PLAYER_COLLISION_EXTENTS,
          workCounters,
        ),
      ),
      resolvedLethalHazards: null,
      state,
    };
  }

  if (
    hazards.length === 0 &&
    contactHazards.length === 0 &&
    state.consumedOccurrenceIds.length === 0 &&
    state.pendingOccurrenceIds.length === 0
  ) {
    return {
      grazeDelta: 0,
      lethalCollision: false,
      resolvedLethalHazards: EMPTY_RESOLVED_LETHAL_HAZARDS,
      state,
    };
  }

  // Persistent hazards remain until stream eviction; telegraphed occurrences have one contiguous
  // Active phase and never reactivate. On positive steps absence therefore retires their history.
  const retainedOccurrenceIds = new Set<string>();
  for (const hazard of hazards) {
    const occurrenceId = getGrazeOccurrenceId(hazard);
    if (occurrenceId) {
      retainedOccurrenceIds.add(occurrenceId);
    }
  }
  const consumed = new Set(
    state.consumedOccurrenceIds.filter((occurrenceId) => retainedOccurrenceIds.has(occurrenceId)),
  );
  const pending = new Set(
    state.pendingOccurrenceIds.filter((occurrenceId) => retainedOccurrenceIds.has(occurrenceId)),
  );
  const lethalOccurrenceIds = new Set<string>();
  const lethalHazards: Array<Readonly<LogicalHazard>> = [];
  const resolvedCandidates = new Map<string, number>();
  let lethalCollision = false;

  for (const hazard of contactHazards) {
    const occurrenceId = getGrazeOccurrenceId(hazard);
    const grazeOccurrenceId =
      occurrenceId !== null && !consumed.has(occurrenceId) ? occurrenceId : null;
    let coreHit: boolean;
    let preResolvedZapperGrazeHit: boolean | null = null;

    if (broadphaseWorkCounters) {
      broadphaseWorkCounters.hazardCollisionEvaluationCount += 1;
    }
    if (isPrototypeZapperHazard(hazard) && grazeOccurrenceId !== null) {
      const contacts = evaluatePlayerPrototypeZapperCoreAndGrazeDuringStep(
        initialRunState,
        trajectory,
        elapsedSeconds,
        runMotionTuning,
        hazard,
        getPrototypeZapperGrazePadding(hazard),
        PROTOTYPE_PLAYER_COLLISION_EXTENTS,
        workCounters,
      );
      coreHit = contacts.coreHit;
      preResolvedZapperGrazeHit = contacts.grazeHit;
    } else {
      coreHit = isPlayerCollidingWithHazardDuringStep(
        initialRunState,
        trajectory,
        elapsedSeconds,
        runMotionTuning,
        hazard,
        PROTOTYPE_PLAYER_COLLISION_EXTENTS,
        workCounters,
      );
    }

    if (coreHit) {
      lethalCollision = true;
      lethalHazards.push(hazard);
      if (occurrenceId) {
        lethalOccurrenceIds.add(occurrenceId);
        pending.delete(occurrenceId);
      }
      continue;
    }

    if (grazeOccurrenceId === null) {
      continue;
    }

    const grazeHit =
      preResolvedZapperGrazeHit ??
      isPlayerInLegacyGrazeZoneDuringStep(
        initialRunState,
        trajectory,
        elapsedSeconds,
        runMotionTuning,
        hazard,
        workCounters,
        broadphaseWorkCounters,
      );
    if (grazeHit) {
      pending.add(grazeOccurrenceId);
    }

    if (pending.has(grazeOccurrenceId)) {
      const resolutionSeconds = getGrazeResolutionSeconds(
        initialRunState.distance,
        runMotionTuning.baseScrollSpeed,
        hazard,
        elapsedSeconds,
      );
      if (resolutionSeconds !== null) {
        resolvedCandidates.set(grazeOccurrenceId, resolutionSeconds);
      }
    }
  }

  // A previously entered Graze can become fully qualified after its current-step contact window has
  // already moved out of broadphase range. Retain the full logical stream for that state transition
  // without sending those hazards back through collision/narrowphase work.
  for (const hazard of hazards) {
    const occurrenceId = getGrazeOccurrenceId(hazard);
    if (
      occurrenceId === null ||
      !pending.has(occurrenceId) ||
      resolvedCandidates.has(occurrenceId)
    ) {
      continue;
    }
    const resolutionSeconds = getGrazeResolutionSeconds(
      initialRunState.distance,
      runMotionTuning.baseScrollSpeed,
      hazard,
      elapsedSeconds,
    );
    if (resolutionSeconds !== null) {
      resolvedCandidates.set(occurrenceId, resolutionSeconds);
    }
  }

  const awardedOccurrenceIds: string[] = [];
  for (const [occurrenceId, resolutionSeconds] of resolvedCandidates) {
    if (
      !lethalOccurrenceIds.has(occurrenceId) &&
      (!lethalCollision ||
        !lethalHazards.some((hazard) =>
          hasLethalCollisionBy(
            initialRunState,
            trajectory,
            elapsedSeconds,
            runMotionTuning,
            hazard,
            resolutionSeconds,
            workCounters,
            broadphaseWorkCounters,
          ),
        ))
    ) {
      awardedOccurrenceIds.push(occurrenceId);
    }
  }
  awardedOccurrenceIds.sort();

  for (const occurrenceId of awardedOccurrenceIds) {
    pending.delete(occurrenceId);
  }
  if (lethalCollision) {
    pending.clear();
    // A courier who survives the hit under a dragon flies out through the same outer zone. That is
    // no near miss.
    for (const occurrenceId of lethalOccurrenceIds) consumed.add(occurrenceId);
  }

  if (
    awardedOccurrenceIds.length === 0 &&
    pending.size === state.pendingOccurrenceIds.length &&
    consumed.size === state.consumedOccurrenceIds.length
  ) {
    const samePending = state.pendingOccurrenceIds.every((occurrenceId) =>
      pending.has(occurrenceId),
    );
    if (samePending) {
      return {
        grazeDelta: 0,
        lethalCollision,
        resolvedLethalHazards: lethalHazards,
        state,
      };
    }
  }

  return {
    grazeDelta: awardedOccurrenceIds.length,
    lethalCollision,
    resolvedLethalHazards: lethalHazards,
    state: Object.freeze({
      consumedOccurrenceIds: Object.freeze([...consumed, ...awardedOccurrenceIds]),
      count: state.count + awardedOccurrenceIds.length,
      pendingOccurrenceIds: Object.freeze([...pending].sort()),
    }),
  };
};
