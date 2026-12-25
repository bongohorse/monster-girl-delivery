import type { RunMotionValues } from '../config/RunMotionConfig';
import {
  getLogicalHazardSpawnIdentity,
  type LogicalHazardSpawnIdentityFields,
} from '../generation/PatternSpawnScheduler';
import { isPrototypeZapperHazard } from '../hazards/PrototypeZapperHazard';
import {
  evaluateZapperContactsDuringStep,
  getHazardInterval,
  getHorizontalContactWindow,
  hasLethalCollisionBy,
  isPlayerCollidingWithHazardDuringStep,
  type LogicalHazard,
  PROTOTYPE_PLAYER_COLLISION_EXTENTS,
  type PrototypePlayerCollisionExtents,
  type PrototypeZapperCollisionWorkCounters,
} from './HazardCollision';
import type { PrototypeBroadphaseWorkCounters } from './PrototypeBroadphaseWork';
import type { RunMotionState } from './RunMotionSimulation';
import type { VerticalFlightTrajectory } from './VerticalFlightSimulation';

/**
 * PROTOTYPE M5 near-miss footprint. Zappers instead expand their beam/node geometry by the same
 * eight units around the normal player core.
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
  /** Every hazard whose lethal core touched the courier in this step. */
  readonly lethalHazards: ReadonlyArray<Readonly<LogicalHazard>>;
  readonly state: Readonly<PrototypeGrazeRunState>;
}

export const EMPTY_PROTOTYPE_GRAZE_RUN_STATE: Readonly<PrototypeGrazeRunState> = Object.freeze({
  consumedOccurrenceIds: Object.freeze([]),
  count: 0,
  pendingOccurrenceIds: Object.freeze([]),
});

const getGrazeOccurrenceId = (hazard: Readonly<LogicalHazard>): string | null =>
  'patternId' in hazard
    ? getLogicalHazardSpawnIdentity(
        hazard as Readonly<LogicalHazard & LogicalHazardSpawnIdentityFields>,
      )
    : null;

/** Conservative: only what passes the near-miss footprint while it is lethal needs exact work. */
const canHazardReachPlayerHorizontally = (
  initialDistance: number,
  scrollSpeed: number,
  hazard: Readonly<LogicalHazard>,
  elapsedSeconds: number,
): boolean => {
  const contactWindow = getHorizontalContactWindow(
    initialDistance,
    scrollSpeed,
    hazard,
    PROTOTYPE_PLAYER_GRAZE_EXTENTS,
  );
  if (!contactWindow) {
    return false;
  }
  const { endSeconds, startSeconds } = getHazardInterval(hazard, elapsedSeconds);
  return (
    Math.min(contactWindow.endSeconds, endSeconds) >
    Math.max(contactWindow.startSeconds, startSeconds)
  );
};

/**
 * Returns the earliest point in this step after which a previously observed outer-zone contact is
 * fully qualified as a near miss. The complete outer horizontal opportunity must have passed, or an
 * explicitly final lifecycle interval must have ended. This is a conservative ordering boundary, not
 * a physical TOI, and deliberately cannot use the earlier end of the smaller lethal-core window as
 * proof that a vertically later Graze happened before another hazard's lethal contact.
 */
const getGrazeResolutionSeconds = (
  initialDistance: number,
  scrollSpeed: number,
  hazard: Readonly<LogicalHazard>,
  elapsedSeconds: number,
): number | null => {
  const contactWindow = getHorizontalContactWindow(
    initialDistance,
    scrollSpeed,
    hazard,
    PROTOTYPE_PLAYER_GRAZE_EXTENTS,
  );
  let resolutionSeconds = contactWindow?.endSeconds ?? Number.POSITIVE_INFINITY;

  if (hazard.collisionEndsAtIntervalEnd && hazard.collisionInterval) {
    resolutionSeconds = Math.min(resolutionSeconds, hazard.collisionInterval.endSeconds);
  }

  return resolutionSeconds <= elapsedSeconds ? Math.max(0, resolutionSeconds) : null;
};

/**
 * Evaluates lethal core collision and optional Graze from the same continuous trajectory/lifecycle
 * interval. Entering the outer zone only marks an occurrence pending. It is awarded after that outer
 * opportunity has safely resolved without a core hit, preventing a fine partition from counting a
 * pre-lethal outer-zone touch that a coarse terminal step would suppress. In a terminal step,
 * resolved different-hazard candidates are retained only when the existing continuous collision
 * authority confirms that no lethal overlap has happened by that candidate's resolution boundary.
 * Zappers resolve core and outer-padding contact from one shared sample/geometry pass when Graze is
 * still eligible. Horizontally unreachable hazards skip exact collision work; a pending occurrence
 * still resolves after its hazard has passed. The boundary is deterministic qualification state, not
 * unsupported physical TOI ordering.
 */
export const evaluatePrototypeGrazeStep = (
  state: Readonly<PrototypeGrazeRunState>,
  initialRunState: Readonly<RunMotionState>,
  trajectory: Readonly<VerticalFlightTrajectory>,
  elapsedSeconds: number,
  runMotionTuning: Readonly<RunMotionValues>,
  hazards: ReadonlyArray<Readonly<LogicalHazard>>,
  workCounters?: PrototypeZapperCollisionWorkCounters,
  broadphaseWorkCounters?: PrototypeBroadphaseWorkCounters,
): Readonly<PrototypeGrazeStepResult> => {
  const { distance } = initialRunState;
  const scrollSpeed = runMotionTuning.baseScrollSpeed;
  const occurrenceIds = hazards.map(getGrazeOccurrenceId);
  // Persistent hazards remain until stream eviction; telegraphed occurrences have one contiguous
  // Active phase and never reactivate. Absence therefore retires their history.
  const isRetained = (occurrenceId: string): boolean => occurrenceIds.includes(occurrenceId);
  const consumed = state.consumedOccurrenceIds.filter(isRetained);
  const pending = new Set(state.pendingOccurrenceIds.filter(isRetained));
  const lethalHazards: Array<Readonly<LogicalHazard>> = [];
  if (broadphaseWorkCounters) {
    broadphaseWorkCounters.hazardRetainedCount += hazards.length;
  }

  hazards.forEach((hazard, index) => {
    if (!canHazardReachPlayerHorizontally(distance, scrollSpeed, hazard, elapsedSeconds)) {
      return;
    }
    if (broadphaseWorkCounters) {
      broadphaseWorkCounters.hazardCandidateCount += 1;
      broadphaseWorkCounters.hazardCollisionEvaluationCount += 1;
    }
    const occurrenceId = occurrenceIds[index];
    const canGraze = occurrenceId !== null && !consumed.includes(occurrenceId);
    const touches = (extents: Readonly<PrototypePlayerCollisionExtents>): boolean =>
      isPlayerCollidingWithHazardDuringStep(
        initialRunState,
        trajectory,
        elapsedSeconds,
        runMotionTuning,
        hazard,
        extents,
        workCounters,
      );

    let grazeHit = false;
    let coreHit: boolean;
    if (isPrototypeZapperHazard(hazard)) {
      ({ coreHit, grazeHit } = evaluateZapperContactsDuringStep(
        initialRunState,
        trajectory,
        elapsedSeconds,
        runMotionTuning,
        hazard,
        PROTOTYPE_PLAYER_COLLISION_EXTENTS,
        canGraze,
        workCounters,
      ));
    } else {
      coreHit = touches(PROTOTYPE_PLAYER_COLLISION_EXTENTS);
      if (!coreHit && canGraze) {
        if (broadphaseWorkCounters) {
          broadphaseWorkCounters.hazardCollisionEvaluationCount += 1;
        }
        grazeHit = touches(PROTOTYPE_PLAYER_GRAZE_EXTENTS);
      }
    }

    if (coreHit) {
      lethalHazards.push(hazard);
    } else if (canGraze && grazeHit) {
      pending.add(occurrenceId);
    }
  });

  // A courier who survives the hit under a dragon flies out through the same outer zone. That is no
  // near miss.
  for (const hazard of lethalHazards) {
    const occurrenceId = getGrazeOccurrenceId(hazard);
    if (occurrenceId === null) continue;
    pending.delete(occurrenceId);
    if (!consumed.includes(occurrenceId)) consumed.push(occurrenceId);
  }

  const awarded: string[] = [];
  hazards.forEach((hazard, index) => {
    const occurrenceId = occurrenceIds[index];
    if (occurrenceId === null || !pending.has(occurrenceId)) return;
    const resolutionSeconds = getGrazeResolutionSeconds(
      distance,
      scrollSpeed,
      hazard,
      elapsedSeconds,
    );
    if (
      resolutionSeconds === null ||
      lethalHazards.some((lethalHazard) =>
        hasLethalCollisionBy(
          initialRunState,
          trajectory,
          elapsedSeconds,
          runMotionTuning,
          lethalHazard,
          resolutionSeconds,
          workCounters,
          broadphaseWorkCounters,
        ),
      )
    ) {
      return;
    }
    pending.delete(occurrenceId);
    awarded.push(occurrenceId);
  });
  if (lethalHazards.length > 0) {
    pending.clear();
  }

  if (
    awarded.length === 0 &&
    consumed.length === state.consumedOccurrenceIds.length &&
    state.consumedOccurrenceIds.every((occurrenceId) => consumed.includes(occurrenceId)) &&
    pending.size === state.pendingOccurrenceIds.length &&
    state.pendingOccurrenceIds.every((occurrenceId) => pending.has(occurrenceId))
  ) {
    return { lethalHazards, state };
  }
  return {
    lethalHazards,
    state: Object.freeze({
      consumedOccurrenceIds: Object.freeze([...consumed, ...awarded.sort()]),
      count: state.count + awarded.length,
      pendingOccurrenceIds: Object.freeze([...pending].sort()),
    }),
  };
};
