import type { FlightTuningValues } from '../config/FlightTuningConfig';
import type { RunMotionValues } from '../config/RunMotionConfig';
import {
  createDifficultyReactionTimeConstraint,
  type DifficultySnapshot,
  scaleFlightTuningForDifficulty,
  scaleRunMotionForDifficulty,
} from '../difficulty/DifficultySystem';
import { BEHIND_COURIER_DISTANCE } from '../game/PrototypeFlightLayout';
import { isTelegraphedHazardBehavior } from '../hazards/HazardArchetype';
import { PROTOTYPE_PLAYER_COLLISION_EXTENTS } from '../systems/HazardCollision';
import { createEncounterReadabilityBudgetState } from './EncounterReadabilityBudget';
import type { EncounterStreamObservation } from './EncounterStreamObservation';
import { createEncounterExitStateEnvelope, placeBeams } from './EncounterTransitionValidator';
import { getEncounterStretch, stretchEncounterCatalog } from './EncounterVariants';
import { PROTOTYPE_PATTERN_REACHABILITY_CONTEXT } from './FlightReachability';
import {
  createHazardReactionWindow,
  evaluateHazardApproachTiming,
  type HazardApproachTiming,
  type HazardReactionWindow,
} from './HazardApproachTiming';
import type { HazardPattern } from './HazardPattern';
import {
  createLiveEncounterPolicyState,
  deriveLiveEncounterExitEnvelope,
  evaluateLiveEncounterReadability,
  getEncounterRestSeconds,
  type LiveEncounterPolicyConfig,
  type LiveEncounterPolicyState,
  rebaseLiveEncounterExitEnvelope,
  recordAcceptedLiveEncounter,
  selectAdmissibleEncounters,
  selectLiveEncounterCandidates,
  stepLiveEncounterPolicyState,
} from './LiveEncounterPolicy';
import { selectMoltenSpikeHeightCatalog } from './M6MoltenSpikeTrial';
import { type LogicalHazardSpawnInstance, scheduleNextPattern } from './PatternSpawnScheduler';
import { PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS } from './PatternValidator';
import { createRunGenerationState, type RunGenerationState } from './RunGenerationState';
import type { SeedInput } from './SeededPrng';

/** Initial prototype live seed exposed by development-only Director diagnostics/restart tooling. */
export const PROTOTYPE_LIVE_RUN_SEED: SeedInput = 'm3-live-run';

export interface GeneratedHazardSpawnInstance extends LogicalHazardSpawnInstance {
  /** Immutable timing snapshot from when this logical hazard was accepted into the live stream. */
  readonly approachTiming: Readonly<HazardApproachTiming>;
}

export interface GeneratedHazardStreamState {
  readonly generationState: Readonly<RunGenerationState>;
  readonly nextPatternStartDistance: number;
  readonly policy: Readonly<LiveEncounterPolicyState>;
  readonly runDistance: number;
  readonly scheduledPatternCount: number;
  /** Applied speed and the reaction time it has to leave. */
  readonly schedulingWindow: Readonly<HazardReactionWindow>;
  readonly spawns: ReadonlyArray<Readonly<GeneratedHazardSpawnInstance>>;
}

export interface GeneratedHazardStreamContext {
  /** Development observers receive existing decision evidence; absent in production. */
  readonly observeEncounter?: (observation: Readonly<EncounterStreamObservation>) => void;
  readonly catalog: ReadonlyArray<Readonly<HazardPattern>>;
  /** Inclusive run-distance intervals kept free for the approach of a delivery or another guest. */
  readonly protectedIntervals: ReadonlyArray<
    Readonly<{ start: number; end: number; repeatDistance?: number }>
  >;
  /** Director tuning before difficulty scaling. */
  readonly baseFlightTuning: Readonly<FlightTuningValues>;
  readonly policy: Readonly<LiveEncounterPolicyConfig>;
}

const MAX_PATTERNS_PER_ADVANCE = 64;

interface ProtectedPatternWindow {
  /** First distance after a protected interval when nothing fits before it; otherwise null. */
  readonly afterProtection: number | null;
  /** Room left before the next protected interval; patterns must end strictly before it. */
  readonly maximumRunLength: number;
}

/**
 * Resolves how much room is left before the next protected delivery interval. Only a pattern that
 * fits completely is offered, so a short encounter may still use the space a long one could not.
 */
const resolveProtectedPatternWindow = (
  intervals: GeneratedHazardStreamContext['protectedIntervals'],
  nextPatternStartDistance: number,
  catalog: ReadonlyArray<Readonly<HazardPattern>>,
): Readonly<ProtectedPatternWindow> => {
  if (intervals.length === 0) {
    return { afterProtection: null, maximumRunLength: Number.POSITIVE_INFINITY };
  }
  const shortestPattern = catalog.reduce(
    (length, pattern) => Math.min(length, pattern.runLength),
    Number.POSITIVE_INFINITY,
  );
  let nearestStart = Number.POSITIVE_INFINITY;
  let nearestEnd = Number.POSITIVE_INFINITY;
  for (const interval of intervals) {
    if (
      !Number.isFinite(interval.start) ||
      !Number.isFinite(interval.end) ||
      interval.start < 0 ||
      interval.end < interval.start ||
      (interval.repeatDistance !== undefined &&
        (!Number.isFinite(interval.repeatDistance) ||
          interval.repeatDistance <= interval.end - interval.start))
    ) {
      throw new RangeError('Protected run interval must have finite ordered non-negative bounds.');
    }
    const repeatIndex =
      interval.repeatDistance === undefined
        ? 0
        : Math.max(
            0,
            Math.ceil((nextPatternStartDistance - interval.end) / interval.repeatDistance),
          );
    const start = interval.start + repeatIndex * (interval.repeatDistance ?? 0);
    const end = interval.end + repeatIndex * (interval.repeatDistance ?? 0);
    if (nextPatternStartDistance <= end && start < nearestStart) {
      nearestStart = start;
      nearestEnd = end;
    }
  }
  const maximumRunLength = nearestStart - nextPatternStartDistance;
  return shortestPattern < maximumRunLength
    ? { afterProtection: null, maximumRunLength }
    : { afterProtection: nearestEnd + 1, maximumRunLength };
};

const filterPatternsBeforeProtection = (
  catalog: ReadonlyArray<Readonly<HazardPattern>>,
  protectedWindow: Readonly<ProtectedPatternWindow>,
): ReadonlyArray<Readonly<HazardPattern>> =>
  protectedWindow.maximumRunLength === Number.POSITIVE_INFINITY
    ? catalog
    : catalog.filter((pattern) => pattern.runLength < protectedWindow.maximumRunLength);

/** The exit of an encounter lies behind its last hazard, so nothing is ahead once this is false. */
const hasPendingPolicyContent = (
  policy: Readonly<LiveEncounterPolicyState>,
  runDistance: number,
): boolean =>
  policy.readability.reservations.length > 0 || runDistance < policy.exitEnvelope.runDistance;

const flightTuningChanged = (
  state: Readonly<LiveEncounterPolicyState>,
  context: Readonly<GeneratedHazardStreamContext>,
): boolean => {
  // Compare against the one scaling authority. Re-deriving its multipliers here once drifted from the
  // softened M5 coupling, which reported a permanent change and starved every run past tier zero.
  const expected = scaleFlightTuningForDifficulty(context.baseFlightTuning, state.difficulty);
  return (
    state.flightTuning.gravity !== expected.gravity ||
    state.flightTuning.thrust !== expected.thrust ||
    state.flightTuning.maxFallVelocity !== expected.maxFallVelocity ||
    state.flightTuning.maxRiseVelocity !== expected.maxRiseVelocity
  );
};

const assertValidRunDistance = (runDistance: number): void => {
  if (!Number.isFinite(runDistance) || runDistance < 0) {
    throw new RangeError('Hazard stream runDistance must be a non-negative finite number.');
  }
};

/**
 * Content is admitted at least this far ahead, whatever the reaction time asks for. It lies beyond
 * the right edge of the widest stage, so nothing ever appears in view. It is a constant on purpose:
 * the viewport of a device must not change which run a seed produces.
 */
export const PROTOTYPE_MINIMUM_ADMISSION_DISTANCE = 910;

const getAdmissionLead = (schedulingWindow: Readonly<HazardReactionWindow>): number =>
  Math.max(PROTOTYPE_MINIMUM_ADMISSION_DISTANCE, schedulingWindow.minimumReactionDistance) +
  PROTOTYPE_PLAYER_COLLISION_EXTENTS.right;

const getPatternSchedulingBoundary = (
  runDistance: number,
  schedulingWindow: Readonly<HazardReactionWindow>,
): number => {
  const boundary = runDistance + getAdmissionLead(schedulingWindow);

  if (!Number.isFinite(boundary)) {
    throw new RangeError('Hazard stream scheduling boundary must remain finite.');
  }

  return boundary;
};

/** Where the courier is when the encounter at `nextPatternStartDistance` has to be decided. */
const getAdmissionDistance = (
  nextPatternStartDistance: number,
  schedulingWindow: Readonly<HazardReactionWindow>,
): number => nextPatternStartDistance - getAdmissionLead(schedulingWindow);

const createSchedulingWindow = (
  scrollSpeed: number,
  difficulty: Readonly<DifficultySnapshot>,
): Readonly<HazardReactionWindow> =>
  createHazardReactionWindow(
    { baseScrollSpeed: scrollSpeed },
    createDifficultyReactionTimeConstraint(difficulty),
  );

const freezeState = (state: GeneratedHazardStreamState): Readonly<GeneratedHazardStreamState> =>
  Object.freeze({
    ...state,
    // Authoritative stream states already publish a frozen spawn array. Preserve that reference
    // across metadata-only state changes instead of copying the full retained stream every step.
    spawns: Object.isFrozen(state.spawns) ? state.spawns : Object.freeze([...state.spawns]),
  });

const retainGeneratedHazardSpawns = (
  spawns: ReadonlyArray<Readonly<GeneratedHazardSpawnInstance>>,
  minimumRetainedRight: number,
): ReadonlyArray<Readonly<GeneratedHazardSpawnInstance>> => {
  let retained: Array<Readonly<GeneratedHazardSpawnInstance>> | undefined;

  for (let index = 0; index < spawns.length; index += 1) {
    const spawn = spawns[index];
    if (spawn === undefined) {
      continue;
    }
    if (spawn.hitbox.right >= minimumRetainedRight) {
      retained?.push(spawn);
      continue;
    }

    // Allocate only when the first expired spawn is actually removed. Every earlier spawn was
    // retained, so a single prefix copy is sufficient and later retained entries append in order.
    retained ??= spawns.slice(0, index);
  }

  return retained ?? spawns;
};

const fillSpawnWindow = (
  state: Readonly<GeneratedHazardStreamState>,
  context: Readonly<GeneratedHazardStreamContext>,
  runDistance: number,
  schedulingWindow: Readonly<HazardReactionWindow>,
): Readonly<GeneratedHazardStreamState> => {
  const policyConfig = context.policy;
  const { flightTuning } = state.policy;
  const retainedSpawns = retainGeneratedHazardSpawns(
    state.spawns,
    runDistance - BEHIND_COURIER_DISTANCE,
  );
  // A faster run gets the same encounters with more room between their hazards.
  const catalog = stretchEncounterCatalog(
    context.catalog,
    getEncounterStretch(schedulingWindow.scrollSpeed),
  );
  let nextSpawns: Array<Readonly<GeneratedHazardSpawnInstance>> | undefined;
  const windowEnd = getPatternSchedulingBoundary(runDistance, schedulingWindow);
  let generationState = state.generationState;
  let nextPatternStartDistance = state.nextPatternStartDistance;
  let policyState = state.policy;
  let scheduledPatternCount = state.scheduledPatternCount;
  let policyIterations = 0;
  // Encounters without a known way out from here. Another one takes their place at once, because
  // looking again further on would leave a hole of several seconds in the run.
  const withoutExit = new Set<string>();

  while (getAdmissionDistance(nextPatternStartDistance, schedulingWindow) <= runDistance) {
    const protectedWindow = resolveProtectedPatternWindow(
      context.protectedIntervals,
      nextPatternStartDistance,
      catalog,
    );
    if (protectedWindow.afterProtection !== null) {
      nextPatternStartDistance = protectedWindow.afterProtection;
      continue;
    }
    if (policyIterations >= MAX_PATTERNS_PER_ADVANCE) {
      throw new RangeError('Hazard stream advance exceeded its bounded policy scheduling limit.');
    }
    policyIterations += 1;

    const fittingCatalog = selectMoltenSpikeHeightCatalog(
      filterPatternsBeforeProtection(catalog, protectedWindow).filter(
        ({ id }) => !withoutExit.has(id),
      ),
      PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS,
      generationState.prngState,
    );
    const selection = selectLiveEncounterCandidates(
      fittingCatalog,
      nextPatternStartDistance,
      policyState,
      policyConfig,
      generationState,
    );
    const evaluateCatalog = (catalog: ReadonlyArray<Readonly<HazardPattern>>) =>
      evaluateLiveEncounterReadability(
        catalog,
        policyState,
        selection.pacing,
        scheduledPatternCount,
        nextPatternStartDistance,
        runDistance,
        schedulingWindow.scrollSpeed,
        policyConfig,
      );
    const primaryEvaluations = evaluateCatalog(selection.primaryCatalog);
    const deferredEvaluations = evaluateCatalog(selection.deferredCatalog);
    const allEvaluations = [...primaryEvaluations, ...deferredEvaluations];
    const intrinsicallyEligible = allEvaluations.filter(
      (evaluation) => evaluation.intrinsicallyEligible,
    );

    if (intrinsicallyEligible.length === 0 && withoutExit.size > 0) {
      nextPatternStartDistance = windowEnd + Math.max(1, schedulingWindow.minimumReactionDistance);
      break;
    }
    if (intrinsicallyEligible.length === 0) {
      context.observeEncounter?.({
        kind: 'no-content',
        runDistance,
        patternStartDistance: nextPatternStartDistance,
        selection,
      });
      nextPatternStartDistance = selection.nextPolicyBoundaryDistance;
      continue;
    }

    const pendingWalls = (nextSpawns ?? retainedSpawns).filter(
      ({ behavior }) => !isTelegraphedHazardBehavior(behavior),
    );
    const selectAdmissible = (evaluations: typeof primaryEvaluations) =>
      selectAdmissibleEncounters(
        evaluations,
        policyState,
        pendingWalls,
        nextPatternStartDistance,
        runDistance,
        schedulingWindow.scrollSpeed,
        selection.constraints,
      );
    const availablePrimary = selectAdmissible(primaryEvaluations);
    const availableDeferred = selectAdmissible(deferredEvaluations);

    // Existing active reservations can clear only through normalized simulation time.
    if (availablePrimary.length === 0 && availableDeferred.length === 0) {
      context.observeEncounter?.({
        kind: 'readability-deferred',
        runDistance,
        patternStartDistance: nextPatternStartDistance,
        selection,
        readability: intrinsicallyEligible[0]?.decision,
      });
      nextPatternStartDistance = windowEnd + Math.max(1, schedulingWindow.minimumReactionDistance);
      break;
    }

    const reachability = Object.freeze({
      ...PROTOTYPE_PATTERN_REACHABILITY_CONTEXT,
      availableReactionTimeSeconds: selection.difficulty.minimumReactionTimeSeconds,
      flightTuning,
    });
    const transition = Object.freeze({
      exitEnvelope: policyState.exitEnvelope,
      flightTuning,
      playerExtents: PROTOTYPE_PLAYER_COLLISION_EXTENTS,
      scrollSpeed: schedulingWindow.scrollSpeed,
    });
    let acceptedSchedule: ReturnType<typeof scheduleNextPattern> | null = null;
    let fallbackUsed = selection.variety.fallbackUsed;

    for (const evaluations of [availablePrimary, availableDeferred]) {
      if (evaluations.length === 0) {
        continue;
      }
      const schedule = scheduleNextPattern({
        catalog: evaluations.map((evaluation) => evaluation.pattern),
        constraints: selection.constraints,
        patternStartDistance: nextPatternStartDistance,
        reachability,
        state: generationState,
        transition,
      });
      generationState = schedule.state;
      if (schedule.status === 'accepted') {
        fallbackUsed ||= evaluations === availableDeferred;
        acceptedSchedule = schedule;
        break;
      }
      context.observeEncounter?.({
        kind: 'scheduler-rejected',
        runDistance,
        patternStartDistance: nextPatternStartDistance,
        selection,
        schedule,
      });
    }

    if (acceptedSchedule === null) {
      nextPatternStartDistance = windowEnd + Math.max(1, schedulingWindow.minimumReactionDistance);
      break;
    }

    const acceptedEvaluation = allEvaluations.find(
      (evaluation) => evaluation.pattern.id === acceptedSchedule.patternId,
    );
    if (acceptedEvaluation === undefined || acceptedEvaluation.decision.status !== 'reserved') {
      throw new TypeError('Accepted live encounter must have a reserved readability decision.');
    }

    const beams = [
      ...policyState.beams,
      ...placeBeams(acceptedEvaluation.pattern, runDistance, schedulingWindow.scrollSpeed),
    ];
    const nextStartDistance =
      acceptedSchedule.nextPatternStartDistance +
      getEncounterRestSeconds(policyConfig, policyState.difficulty) * schedulingWindow.scrollSpeed;
    const clearedEnvelope = deriveLiveEncounterExitEnvelope(
      policyState.exitEnvelope,
      acceptedEvaluation.pattern,
      nextPatternStartDistance,
      schedulingWindow.scrollSpeed,
      flightTuning,
      beams,
    );
    // The pilot is free during the rest, so the next encounter may count on a fresh approach.
    const exitEnvelope =
      clearedEnvelope &&
      rebaseLiveEncounterExitEnvelope(
        { beams, exitEnvelope: clearedEnvelope, flightTuning },
        nextStartDistance,
        schedulingWindow.scrollSpeed,
      );
    if (exitEnvelope === null) {
      context.observeEncounter?.({
        kind: 'trajectory-rejected',
        runDistance,
        patternStartDistance: nextPatternStartDistance,
        selection,
        schedule: acceptedSchedule,
      });
      withoutExit.add(acceptedSchedule.patternId);
      continue;
    }

    const acceptedSpawns = acceptedSchedule.spawns.map((spawn) =>
      Object.freeze({
        ...spawn,
        approachTiming: evaluateHazardApproachTiming(
          Math.max(0, spawn.runDistance - PROTOTYPE_PLAYER_COLLISION_EXTENTS.right),
          runDistance,
          schedulingWindow,
        ),
      }),
    );
    if (acceptedSpawns.some((spawn) => !spawn.approachTiming.meetsMinimumReactionTime)) {
      context.observeEncounter?.({
        kind: 'reaction-rejected',
        runDistance,
        patternStartDistance: nextPatternStartDistance,
        selection,
        schedule: acceptedSchedule,
      });
      nextPatternStartDistance = windowEnd + Math.max(1, schedulingWindow.minimumReactionDistance);
      break;
    }
    withoutExit.clear();
    nextSpawns ??= [...retainedSpawns];
    nextSpawns.push(...acceptedSpawns);
    context.observeEncounter?.({
      kind: 'accepted',
      runDistance,
      patternStartDistance: nextPatternStartDistance,
      selection,
      schedule: acceptedSchedule,
      readability: acceptedEvaluation.decision,
      fallbackUsed,
    });
    policyState = recordAcceptedLiveEncounter(
      policyState,
      acceptedEvaluation.pattern,
      acceptedEvaluation.decision,
      exitEnvelope,
      beams,
      policyConfig,
    );
    nextPatternStartDistance = nextStartDistance;
    scheduledPatternCount += 1;
  }

  return freezeState({
    generationState,
    nextPatternStartDistance,
    policy: policyState,
    runDistance,
    scheduledPatternCount,
    schedulingWindow,
    spawns: nextSpawns ?? retainedSpawns,
  });
};

/** Forgets everything that was planned, so the next encounter is free to start at `reopensAt`. */
const reopenStream = (
  state: Readonly<GeneratedHazardStreamState>,
  spawns: GeneratedHazardStreamState['spawns'],
  reopensAt: number,
): Readonly<GeneratedHazardStreamState> =>
  freezeState({
    ...state,
    nextPatternStartDistance: reopensAt,
    policy: Object.freeze({
      ...state.policy,
      exitEnvelope: createEncounterExitStateEnvelope({
        runDistance: reopensAt,
        states: state.policy.exitEnvelope.states,
      }),
      beams: Object.freeze([]),
      readability: createEncounterReadabilityBudgetState(),
    }),
    spawns,
  });

/** Empties the stream at `runDistance`; Director tools also use it to move a run ahead. */
export const clearHazardStream = (
  state: Readonly<GeneratedHazardStreamState>,
  runDistance: number,
): Readonly<GeneratedHazardStreamState> =>
  reopenStream(
    { ...state, runDistance },
    Object.freeze([]),
    runDistance +
      state.schedulingWindow.minimumReactionDistance +
      PROTOTYPE_PLAYER_COLLISION_EXTENTS.right,
  );

/**
 * Takes hazards out of a running stream. If that leaves nothing ahead, the place of the destroyed
 * encounter is free again: the next one may start `minimumReactionDistance` behind `clearDistance`
 * instead of waiting for the end of something that is no longer there. Without a `clearDistance` the
 * place stays taken.
 */
export const removeStreamHazards = (
  state: Readonly<GeneratedHazardStreamState>,
  isRemoved: (spawn: Readonly<LogicalHazardSpawnInstance>) => boolean,
  clearDistance: number | null,
): Readonly<GeneratedHazardStreamState> => {
  const spawns = Object.freeze(state.spawns.filter((spawn) => !isRemoved(spawn)));
  if (clearDistance === null) return freezeState({ ...state, spawns });
  const reopensAt = getPatternSchedulingBoundary(clearDistance, state.schedulingWindow);
  if (
    reopensAt >= state.nextPatternStartDistance ||
    spawns.some(({ hitbox }) => hitbox.right > clearDistance)
  ) {
    return freezeState({ ...state, spawns });
  }
  return reopenStream(state, spawns, reopensAt);
};

/** Creates and pre-fills the first deterministic logical spawn window for a run. */
export const createGeneratedHazardStream = (
  seed: SeedInput,
  context: Readonly<GeneratedHazardStreamContext>,
  runMotion: Readonly<RunMotionValues>,
): Readonly<GeneratedHazardStreamState> => {
  const policy = createLiveEncounterPolicyState(0, context.baseFlightTuning, context.policy);
  const schedulingWindow = createSchedulingWindow(
    scaleRunMotionForDifficulty(runMotion, policy.difficulty).baseScrollSpeed,
    policy.difficulty,
  );

  return fillSpawnWindow(
    freezeState({
      generationState: createRunGenerationState(seed),
      nextPatternStartDistance: getPatternSchedulingBoundary(0, schedulingWindow),
      policy,
      runDistance: 0,
      scheduledPatternCount: 0,
      schedulingWindow,
      spawns: [],
    }),
    context,
    0,
    schedulingWindow,
  );
};

/**
 * Advances from authoritative run distance and speed without retroactively moving accepted hazards.
 * A new speed or flight tuning waits until the admitted encounters have cleared. The change then
 * pushes only the unscheduled cursor far enough to preserve the new minimum; existing positions and
 * timing snapshots stay immutable.
 * elapsedSeconds describes completed simulation time. planGeneratedHazardMotion ages the stream and
 * admits what comes due; a call without elapsed time only resolves parameters or, with scheduling,
 * fills the space that a dragon blast has just made free.
 */
export const advanceGeneratedHazardStream = (
  state: Readonly<GeneratedHazardStreamState>,
  runDistance: number,
  context: Readonly<GeneratedHazardStreamContext>,
  runMotion: Readonly<RunMotionValues>,
  elapsedSeconds = 0,
  scheduleEncounters = true,
): Readonly<GeneratedHazardStreamState> => {
  assertValidRunDistance(runDistance);

  if (runDistance < state.runDistance) {
    throw new RangeError('Hazard stream runDistance cannot move backward; create a restart state.');
  }
  if (!Number.isFinite(elapsedSeconds) || elapsedSeconds < 0) {
    throw new RangeError('Hazard stream elapsedSeconds must be non-negative and finite.');
  }
  let policy = stepLiveEncounterPolicyState(
    state.policy,
    runDistance,
    elapsedSeconds,
    context.policy,
  );
  const { difficulty } = policy;
  const appliedSpeed = state.schedulingWindow.scrollSpeed;
  const requestedSpeed = scaleRunMotionForDifficulty(runMotion, difficulty).baseScrollSpeed;
  const parametersChanged = requestedSpeed !== appliedSpeed || flightTuningChanged(policy, context);
  const parametersDeferred = parametersChanged && hasPendingPolicyContent(policy, runDistance);
  const parametersApplied = parametersChanged && !parametersDeferred;
  if (parametersApplied) {
    policy = Object.freeze({
      ...policy,
      exitEnvelope:
        rebaseLiveEncounterExitEnvelope(policy, runDistance, appliedSpeed) ?? policy.exitEnvelope,
      flightTuning: scaleFlightTuningForDifficulty(context.baseFlightTuning, difficulty),
    });
  }
  const schedulingWindow = createSchedulingWindow(
    parametersDeferred ? appliedSpeed : requestedSpeed,
    difficulty,
  );

  const schedulingNeeded =
    scheduleEncounters &&
    getAdmissionDistance(state.nextPatternStartDistance, schedulingWindow) <= runDistance;
  if (
    !schedulingNeeded &&
    runDistance === state.runDistance &&
    schedulingWindow.minimumReactionTimeSeconds ===
      state.schedulingWindow.minimumReactionTimeSeconds &&
    schedulingWindow.scrollSpeed === appliedSpeed &&
    policy === state.policy
  ) {
    return state;
  }

  // A change may have waited for a late beam while the run passed the place where the next encounter
  // was due, even if it was taken back meanwhile. That encounter starts afresh ahead of the courier,
  // never in view or behind her.
  const isOverdue =
    !parametersDeferred &&
    getAdmissionDistance(state.nextPatternStartDistance, state.schedulingWindow) <
      state.runDistance;
  const nextPatternStartDistance =
    parametersApplied || isOverdue
      ? Math.max(
          state.nextPatternStartDistance,
          getPatternSchedulingBoundary(runDistance, schedulingWindow),
        )
      : state.nextPatternStartDistance;
  const adjustedState = freezeState({
    ...state,
    nextPatternStartDistance,
    policy,
    runDistance,
    schedulingWindow,
  });

  if (parametersDeferred) {
    context.observeEncounter?.({
      kind: 'parameters-deferred',
      runDistance,
      patternStartDistance: nextPatternStartDistance,
    });
  }
  // Leave recovery space while accepted content drains under its original motion/tuning.
  return parametersDeferred || !scheduleEncounters
    ? adjustedState
    : fillSpawnWindow(adjustedState, context, runDistance, schedulingWindow);
};

export interface GeneratedHazardMotionSegment {
  readonly durationSeconds: number;
  readonly endRunDistance: number;
  /** Effective flight authority for this exact constant-parameter slice. */
  readonly flightTuning: Readonly<FlightTuningValues>;
  readonly scrollSpeed: number;
  readonly startRunDistance: number;
}

export interface GeneratedHazardMotionPlan {
  readonly segments: ReadonlyArray<Readonly<GeneratedHazardMotionSegment>>;
  /** Stream aged through the planned motion, with every encounter that came due on the way. */
  readonly stream: Readonly<GeneratedHazardStreamState>;
}

const MOTION_EVENT_EPSILON = 1e-9;
const MAX_MOTION_SEGMENTS = 64;

const getReadabilityClearSeconds = ({ policy }: Readonly<GeneratedHazardStreamState>): number => {
  const { reservations } = policy.readability;
  return reservations.length === 0
    ? Number.POSITIVE_INFINITY
    : Math.max(...reservations.map(({ activeWindow }) => activeWindow.endSeconds));
};

const getNextMotionDistanceEvent = (
  state: Readonly<GeneratedHazardStreamState>,
  scheduleEncounters: boolean,
): number => {
  const currentDistance = state.runDistance;
  let nextDistance = Number.POSITIVE_INFINITY;

  if (scheduleEncounters) {
    const admissionDistance = getAdmissionDistance(
      state.nextPatternStartDistance,
      state.schedulingWindow,
    );
    if (admissionDistance > currentDistance) nextDistance = admissionDistance;
  }

  const { difficulty, exitEnvelope } = state.policy;
  for (const distance of [difficulty.nextTierStartDistance, exitEnvelope.runDistance]) {
    if (distance !== null && distance > currentDistance + MOTION_EVENT_EPSILON) {
      nextDistance = Math.min(nextDistance, distance);
    }
  }

  for (const spawn of state.spawns) {
    const targetDistance = spawn.approachTiming.targetRunDistance;
    if (targetDistance < currentDistance) {
      continue;
    }
    nextDistance = Math.min(nextDistance, targetDistance + MOTION_EVENT_EPSILON);
  }

  return nextDistance;
};

/**
 * Plans authoritative horizontal motion across difficulty/safety transition boundaries instead of
 * sampling a new speed only at the next rendered frame. Encounters are admitted at the exact
 * distance where they come due, not where the frame happens to end: what fits next depends on that
 * distance, and the same seed has to give the same course at every frame rate.
 */
export const planGeneratedHazardMotion = (
  state: Readonly<GeneratedHazardStreamState>,
  context: Readonly<GeneratedHazardStreamContext>,
  runMotion: Readonly<RunMotionValues>,
  elapsedSeconds: number,
  scheduleEncounters = true,
): Readonly<GeneratedHazardMotionPlan> => {
  if (!Number.isFinite(elapsedSeconds) || elapsedSeconds < 0) {
    throw new RangeError('Generated hazard motion elapsedSeconds must be non-negative and finite.');
  }

  // Aging the stream to a segment boundary is internal. Only real admissions may reach the observer.
  const planningContext = context.observeEncounter
    ? { ...context, observeEncounter: undefined }
    : context;
  const admitDueEncounters = (
    current: Readonly<GeneratedHazardStreamState>,
  ): Readonly<GeneratedHazardStreamState> =>
    scheduleEncounters &&
    getAdmissionDistance(current.nextPatternStartDistance, current.schedulingWindow) <=
      current.runDistance
      ? advanceGeneratedHazardStream(current, current.runDistance, context, runMotion, 0, true)
      : current;

  let preview = admitDueEncounters(
    advanceGeneratedHazardStream(state, state.runDistance, planningContext, runMotion, 0, false),
  );
  let remainingSeconds = elapsedSeconds;
  const segments: GeneratedHazardMotionSegment[] = [];

  while (remainingSeconds > 0) {
    if (segments.length >= MAX_MOTION_SEGMENTS) {
      throw new RangeError('Generated hazard motion exceeded its bounded transition count.');
    }

    const { scrollSpeed } = preview.schedulingWindow;
    const { flightTuning } = preview.policy;
    const startRunDistance = preview.runDistance;
    const distanceEvent = getNextMotionDistanceEvent(preview, scheduleEncounters);
    const distanceEventSeconds = (distanceEvent - startRunDistance) / scrollSpeed;
    let segmentSeconds = Math.min(
      remainingSeconds,
      distanceEventSeconds,
      getReadabilityClearSeconds(preview),
    );

    if (segmentSeconds <= 0) {
      segmentSeconds = remainingSeconds;
    }

    const endRunDistance =
      distanceEventSeconds <= segmentSeconds + Number.EPSILON
        ? distanceEvent
        : startRunDistance + scrollSpeed * segmentSeconds;
    preview = admitDueEncounters(
      advanceGeneratedHazardStream(
        preview,
        endRunDistance,
        planningContext,
        runMotion,
        segmentSeconds,
        false,
      ),
    );
    segments.push(
      Object.freeze({
        durationSeconds: segmentSeconds,
        endRunDistance,
        flightTuning,
        scrollSpeed,
        startRunDistance,
      }),
    );

    remainingSeconds = Math.max(0, remainingSeconds - segmentSeconds);
  }

  return Object.freeze({ segments: Object.freeze(segments), stream: preview });
};
