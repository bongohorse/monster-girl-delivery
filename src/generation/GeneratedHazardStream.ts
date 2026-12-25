import type { FlightTuningValues } from '../config/FlightTuningConfig';
import type { RunMotionValues } from '../config/RunMotionConfig';
import {
  calculateDifficulty,
  createDifficultyReactionTimeConstraint,
  scaleFlightTuningForDifficulty,
} from '../difficulty/DifficultySystem';
import { BEHIND_COURIER_DISTANCE } from '../game/PrototypeFlightLayout';
import { isTelegraphedHazardBehavior } from '../hazards/HazardArchetype';
import { PROTOTYPE_PLAYER_COLLISION_EXTENTS } from '../systems/HazardCollision';
import { createEncounterReadabilityBudgetState } from './EncounterReadabilityBudget';
import type { EncounterStreamObservation } from './EncounterStreamObservation';
import { createEncounterExitStateEnvelope, placeBeams } from './EncounterTransitionValidator';
import { getEncounterStretch, stretchEncounterCatalog } from './EncounterVariants';
import {
  type PatternReachabilityContext,
  PROTOTYPE_PATTERN_REACHABILITY_CONTEXT,
} from './FlightReachability';
import {
  createHazardReactionWindow,
  evaluateHazardApproachTiming,
  type HazardApproachTiming,
  type HazardReactionTimeConstraint,
  type HazardReactionWindow,
  PROTOTYPE_HAZARD_REACTION_TIME_CONSTRAINT,
} from './HazardApproachTiming';
import type { HazardPattern } from './HazardPattern';
import {
  createLiveEncounterPolicyState,
  createLiveEncounterTransitionContext,
  deriveLiveEncounterExitEnvelope,
  evaluateLiveEncounterReadability,
  getEncounterRestSeconds,
  type LiveEncounterPolicyConfig,
  type LiveEncounterPolicyState,
  rebaseLiveEncounterExitEnvelope,
  recordAcceptedLiveEncounter,
  scaleLiveEncounterRunMotion,
  selectAdmissibleEncounters,
  selectLiveEncounterCandidates,
  stepLiveEncounterPolicyState,
} from './LiveEncounterPolicy';
import { selectMoltenSpikeHeightCatalog } from './M6MoltenSpikeTrial';
import {
  type LogicalHazardSpawnInstance,
  PROTOTYPE_MAX_PATTERN_CANDIDATE_ATTEMPTS,
  scheduleNextPattern,
} from './PatternSpawnScheduler';
import {
  type PatternValidationConstraints,
  PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS,
} from './PatternValidator';
import { selectPrototypeLaserLaneCatalog } from './PrototypeLaserLaneCatalog';
import { createRunGenerationState, type RunGenerationState } from './RunGenerationState';
import type { SeedInput } from './SeededPrng';

export interface GeneratedHazardStreamConfig {
  readonly maxCandidateAttempts: number;
  readonly reactionTime: Readonly<HazardReactionTimeConstraint>;
  readonly retainBehindDistance: number;
}

/** Prototype values; the scheduling horizon is derived from time and authoritative run speed. */
export const PROTOTYPE_GENERATED_HAZARD_STREAM_CONFIG: Readonly<GeneratedHazardStreamConfig> =
  Object.freeze({
    maxCandidateAttempts: PROTOTYPE_MAX_PATTERN_CANDIDATE_ATTEMPTS,
    reactionTime: PROTOTYPE_HAZARD_REACTION_TIME_CONSTRAINT,
    retainBehindDistance: BEHIND_COURIER_DISTANCE,
  });

/** Initial prototype live seed exposed by development-only Director diagnostics/restart tooling. */
export const PROTOTYPE_LIVE_RUN_SEED: SeedInput = 'm3-live-run';

export type GeneratedHazardStreamStatus = 'active' | 'exhausted';

export interface GeneratedHazardSpawnInstance extends LogicalHazardSpawnInstance {
  /** Immutable timing snapshot from when this logical hazard was accepted into the live stream. */
  readonly approachTiming: Readonly<HazardApproachTiming>;
}

export interface GeneratedHazardStreamState {
  readonly generationState: Readonly<RunGenerationState>;
  readonly nextPatternStartDistance: number;
  /** Present only when the integrated M4 encounter policy is enabled by the stream context. */
  readonly policy: Readonly<LiveEncounterPolicyState> | null;
  readonly runDistance: number;
  readonly scheduledPatternCount: number;
  /** Latest time-derived scheduling horizon, suitable for later Director diagnostics. */
  readonly schedulingWindow: Readonly<HazardReactionWindow>;
  readonly spawns: ReadonlyArray<Readonly<GeneratedHazardSpawnInstance>>;
  readonly status: GeneratedHazardStreamStatus;
}

export interface GeneratedHazardStreamContext {
  /** Development observers receive existing decision evidence; absent in production. */
  readonly observeEncounter?: (observation: Readonly<EncounterStreamObservation>) => void;
  readonly catalog: ReadonlyArray<Readonly<HazardPattern>>;
  /** Inclusive run-distance interval reserved for a delivery approach. No pattern may reach it. */
  readonly protectedInterval?: Readonly<{ start: number; end: number; repeatDistance?: number }>;
  /** Separate recurring reservations allow ordinary encounters between pickup and handoff. */
  readonly protectedIntervals?: ReadonlyArray<
    Readonly<{ start: number; end: number; repeatDistance?: number }>
  >;
  readonly config?: Readonly<GeneratedHazardStreamConfig>;
  readonly constraints?: Readonly<PatternValidationConstraints>;
  /**
   * Director/base tuning before difficulty scaling. Policy mode derives effective flight authority
   * from this value; reachability may temporarily carry retained active tuning during motion planning.
   */
  readonly baseFlightTuning?: Readonly<FlightTuningValues>;
  /** Presence enables the integrated difficulty, pacing, variety, transition, and budget policy. */
  readonly policy?: Readonly<LiveEncounterPolicyConfig>;
  /** Representative logical flight state/tuning; reaction time comes from the scheduling window. */
  readonly reachability?: Readonly<
    Omit<PatternReachabilityContext, 'availableReactionTimeSeconds'>
  >;
}

export type HazardSpeedChangeStatus = 'applied' | 'deferred';

/** Structured transition-time decision for gameplay and later Director diagnostics. */
export interface HazardSpeedChangeResolution {
  readonly appliedScrollSpeed: number;
  readonly limitingTargetRunDistance: number | null;
  readonly maximumSafeScrollSpeed: number | null;
  readonly requestedScrollSpeed: number;
  readonly status: HazardSpeedChangeStatus;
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
  context: Readonly<GeneratedHazardStreamContext>,
  nextPatternStartDistance: number,
  catalog = context.catalog,
): Readonly<ProtectedPatternWindow> => {
  const intervals =
    context.protectedIntervals ??
    (context.protectedInterval === undefined ? [] : [context.protectedInterval]);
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

const hasPendingPolicyContent = (
  state: Readonly<GeneratedHazardStreamState>,
  runDistance: number,
): boolean =>
  state.policy !== null &&
  (state.policy.readability.reservations.length > 0 ||
    runDistance < state.policy.exitEnvelope.runDistance);

const getBaseFlightTuning = (
  context: Readonly<GeneratedHazardStreamContext>,
): Readonly<FlightTuningValues> =>
  context.baseFlightTuning ??
  (context.reachability ?? PROTOTYPE_PATTERN_REACHABILITY_CONTEXT).flightTuning;

const flightTuningChanged = (
  state: Readonly<LiveEncounterPolicyState>,
  context: Readonly<GeneratedHazardStreamContext>,
): boolean => {
  // Compare against the one scaling authority. Re-deriving its multipliers here once drifted from the
  // softened M5 coupling, which reported a permanent change and starved every run past tier zero.
  const expected = scaleFlightTuningForDifficulty(getBaseFlightTuning(context), state.difficulty);
  return (
    state.flightTuning.gravity !== expected.gravity ||
    state.flightTuning.thrust !== expected.thrust ||
    state.flightTuning.maxFallVelocity !== expected.maxFallVelocity ||
    state.flightTuning.maxRiseVelocity !== expected.maxRiseVelocity
  );
};

const assertValidConfig = (config: Readonly<GeneratedHazardStreamConfig>): void => {
  if (!Number.isFinite(config.retainBehindDistance) || config.retainBehindDistance < 0) {
    throw new RangeError('Hazard stream retention distance must be non-negative and finite.');
  }

  if (!Number.isSafeInteger(config.maxCandidateAttempts) || config.maxCandidateAttempts <= 0) {
    throw new RangeError('Hazard stream maxCandidateAttempts must be a positive safe integer.');
  }
};

const assertValidRunDistance = (runDistance: number): void => {
  if (!Number.isFinite(runDistance) || runDistance < 0) {
    throw new RangeError('Hazard stream runDistance must be a non-negative finite number.');
  }
};

const getReactionTimeConstraint = (
  context: Readonly<GeneratedHazardStreamContext>,
  runDistance: number,
): Readonly<HazardReactionTimeConstraint> => {
  if (context.policy === undefined) {
    return (context.config ?? PROTOTYPE_GENERATED_HAZARD_STREAM_CONFIG).reactionTime;
  }

  return createDifficultyReactionTimeConstraint(
    calculateDifficulty(runDistance, context.policy.difficulty),
  );
};

const getRequestedRunMotion = (
  context: Readonly<GeneratedHazardStreamContext>,
  runDistance: number,
  runMotion: Readonly<RunMotionValues>,
): Readonly<RunMotionValues> =>
  context.policy === undefined
    ? runMotion
    : scaleLiveEncounterRunMotion(runMotion, runDistance, context.policy);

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

/**
 * Resolves a requested speed against immutable future hazard targets at the transition instant.
 * Legacy decreases apply immediately; increases must preserve every future reaction window.
 * Policy mode additionally holds either direction until accepted policy content has cleared.
 */
export const resolveHazardSafeSpeedChange = (
  state: Readonly<GeneratedHazardStreamState>,
  runDistance: number,
  context: Readonly<GeneratedHazardStreamContext>,
  requestedRunMotion: Readonly<RunMotionValues>,
): Readonly<HazardSpeedChangeResolution> => {
  assertValidRunDistance(runDistance);

  if (runDistance < state.runDistance) {
    throw new RangeError('Hazard speed resolution cannot observe runDistance moving backward.');
  }

  const config = context.config ?? PROTOTYPE_GENERATED_HAZARD_STREAM_CONFIG;
  assertValidConfig(config);
  const policyRequestedRunMotion = getRequestedRunMotion(context, runDistance, requestedRunMotion);
  const requestedWindow = createHazardReactionWindow(
    policyRequestedRunMotion,
    getReactionTimeConstraint(context, runDistance),
  );
  const futureSpawns = state.spawns.filter(
    (spawn) => spawn.approachTiming.targetRunDistance >= runDistance,
  );
  const limitingTargetRunDistance = futureSpawns.reduce<number | null>((nearest, spawn) => {
    const { targetRunDistance } = spawn.approachTiming;

    if (nearest !== null && targetRunDistance >= nearest) {
      return nearest;
    }

    return targetRunDistance;
  }, null);
  const maximumSafeScrollSpeed =
    limitingTargetRunDistance === null
      ? null
      : (limitingTargetRunDistance - runDistance) / requestedWindow.minimumReactionTimeSeconds;

  if (maximumSafeScrollSpeed !== null && !Number.isFinite(maximumSafeScrollSpeed)) {
    throw new RangeError('Maximum safe hazard scroll speed must remain finite.');
  }

  const increaseRequested = requestedWindow.scrollSpeed > state.schedulingWindow.scrollSpeed;
  const increaseIsSafe =
    !increaseRequested ||
    futureSpawns.every(
      (spawn) =>
        evaluateHazardApproachTiming(
          spawn.approachTiming.targetRunDistance,
          runDistance,
          requestedWindow,
        ).meetsMinimumReactionTime,
    );
  const status: HazardSpeedChangeStatus =
    (increaseRequested && !increaseIsSafe) ||
    (requestedWindow.scrollSpeed !== state.schedulingWindow.scrollSpeed &&
      hasPendingPolicyContent(state, runDistance))
      ? 'deferred'
      : 'applied';

  return Object.freeze({
    appliedScrollSpeed:
      status === 'applied' ? requestedWindow.scrollSpeed : state.schedulingWindow.scrollSpeed,
    limitingTargetRunDistance,
    maximumSafeScrollSpeed,
    requestedScrollSpeed: requestedWindow.scrollSpeed,
    status,
  });
};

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

const fillLegacySpawnWindow = (
  state: Readonly<GeneratedHazardStreamState>,
  context: Readonly<GeneratedHazardStreamContext>,
  runDistance: number,
  schedulingWindow: Readonly<HazardReactionWindow>,
): Readonly<GeneratedHazardStreamState> => {
  const config = context.config ?? PROTOTYPE_GENERATED_HAZARD_STREAM_CONFIG;
  const constraints = context.constraints ?? PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS;
  const reachabilitySource = context.reachability ?? PROTOTYPE_PATTERN_REACHABILITY_CONTEXT;
  const reachability = Object.freeze({
    availableReactionTimeSeconds: schedulingWindow.minimumReactionTimeSeconds,
    flightState: reachabilitySource.flightState,
    flightTuning: reachabilitySource.flightTuning,
    playerExtents: reachabilitySource.playerExtents,
  });
  const retainedSpawns = retainGeneratedHazardSpawns(
    state.spawns,
    runDistance - config.retainBehindDistance,
  );
  let nextSpawns: Array<Readonly<GeneratedHazardSpawnInstance>> | undefined;
  let generationState = state.generationState;
  let nextPatternStartDistance = state.nextPatternStartDistance;
  let scheduledPatternCount = state.scheduledPatternCount;
  let status = state.status;
  let patternsScheduledThisAdvance = 0;

  while (
    status === 'active' &&
    getAdmissionDistance(nextPatternStartDistance, schedulingWindow) <= runDistance
  ) {
    const protectedWindow = resolveProtectedPatternWindow(context, nextPatternStartDistance);
    if (protectedWindow.afterProtection !== null) {
      nextPatternStartDistance = protectedWindow.afterProtection;
      continue;
    }
    if (patternsScheduledThisAdvance >= MAX_PATTERNS_PER_ADVANCE) {
      throw new RangeError('Hazard stream advance exceeded its bounded pattern scheduling limit.');
    }

    const laneCatalog = selectPrototypeLaserLaneCatalog(
      filterPatternsBeforeProtection(context.catalog, protectedWindow),
      constraints,
      generationState.prngState,
    );
    const schedule = scheduleNextPattern({
      catalog: laneCatalog,
      constraints,
      maxCandidateAttempts: config.maxCandidateAttempts,
      patternStartDistance: nextPatternStartDistance,
      reachability,
      state: generationState,
    });
    generationState = schedule.state;
    patternsScheduledThisAdvance += 1;

    if (schedule.status === 'exhausted') {
      status = 'exhausted';
      break;
    }

    nextSpawns ??= [...retainedSpawns];
    nextSpawns.push(
      ...schedule.spawns.map((spawn) =>
        Object.freeze({
          ...spawn,
          approachTiming: evaluateHazardApproachTiming(
            Math.max(0, spawn.runDistance - PROTOTYPE_PLAYER_COLLISION_EXTENTS.right),
            runDistance,
            schedulingWindow,
          ),
        }),
      ),
    );
    nextPatternStartDistance = schedule.nextPatternStartDistance;
    scheduledPatternCount += 1;
  }

  return freezeState({
    generationState,
    nextPatternStartDistance,
    policy: state.policy,
    runDistance,
    scheduledPatternCount,
    schedulingWindow,
    spawns: nextSpawns ?? retainedSpawns,
    status,
  });
};

const fillPolicySpawnWindow = (
  state: Readonly<GeneratedHazardStreamState>,
  context: Readonly<GeneratedHazardStreamContext>,
  runDistance: number,
  schedulingWindow: Readonly<HazardReactionWindow>,
): Readonly<GeneratedHazardStreamState> => {
  const policyConfig = context.policy;
  const initialPolicyState = state.policy;
  if (policyConfig === undefined || initialPolicyState === null) {
    throw new TypeError('Live encounter policy config and state must be enabled together.');
  }

  const config = context.config ?? PROTOTYPE_GENERATED_HAZARD_STREAM_CONFIG;
  const baseConstraints = context.constraints ?? PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS;
  const reachabilitySource = context.reachability ?? PROTOTYPE_PATTERN_REACHABILITY_CONTEXT;
  const retainedSpawns = retainGeneratedHazardSpawns(
    state.spawns,
    runDistance - config.retainBehindDistance,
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
  let policyState = initialPolicyState;
  const activeReachabilitySource = Object.freeze({
    ...reachabilitySource,
    flightTuning: initialPolicyState.flightTuning,
  });
  let scheduledPatternCount = state.scheduledPatternCount;
  const status = state.status;
  let policyIterations = 0;
  // Encounters without a known way out from here. Another one takes their place at once, because
  // looking again further on would leave a hole of several seconds in the run.
  const withoutExit = new Set<string>();

  while (
    status === 'active' &&
    schedulingWindow.scrollSpeed > 0 &&
    getAdmissionDistance(nextPatternStartDistance, schedulingWindow) <= runDistance
  ) {
    const protectedWindow = resolveProtectedPatternWindow(
      context,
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

    const laneCatalog = selectPrototypeLaserLaneCatalog(
      selectMoltenSpikeHeightCatalog(
        filterPatternsBeforeProtection(catalog, protectedWindow).filter(
          ({ id }) => !withoutExit.has(id),
        ),
        baseConstraints,
        generationState.prngState,
      ),
      baseConstraints,
      generationState.prngState,
    );
    const selection = selectLiveEncounterCandidates(
      laneCatalog,
      nextPatternStartDistance,
      policyState,
      policyConfig,
      baseConstraints,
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
        reachabilitySource.playerExtents,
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
        reachabilitySource.playerExtents,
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
      availableReactionTimeSeconds: selection.difficulty.minimumReactionTimeSeconds,
      flightState: activeReachabilitySource.flightState,
      flightTuning: activeReachabilitySource.flightTuning,
      playerExtents: activeReachabilitySource.playerExtents,
    });
    const transition = createLiveEncounterTransitionContext(
      policyState,
      activeReachabilitySource,
      schedulingWindow.scrollSpeed,
    );
    let acceptedSchedule: ReturnType<typeof scheduleNextPattern> | null = null;
    let fallbackUsed = selection.variety.fallbackUsed;

    for (const evaluations of [availablePrimary, availableDeferred]) {
      if (evaluations.length === 0) {
        continue;
      }
      const schedule = scheduleNextPattern({
        catalog: evaluations.map((evaluation) => evaluation.pattern),
        constraints: selection.constraints,
        maxCandidateAttempts: config.maxCandidateAttempts,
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
      ...placeBeams(
        acceptedEvaluation.pattern,
        runDistance,
        schedulingWindow.scrollSpeed,
        reachabilitySource.playerExtents,
      ),
    ];
    const nextStartDistance =
      acceptedSchedule.nextPatternStartDistance +
      getEncounterRestSeconds(policyConfig, policyState.difficulty) * schedulingWindow.scrollSpeed;
    const clearedEnvelope = deriveLiveEncounterExitEnvelope(
      policyState.exitEnvelope,
      acceptedEvaluation.pattern,
      nextPatternStartDistance,
      schedulingWindow.scrollSpeed,
      activeReachabilitySource,
      selection.constraints,
      beams,
    );
    // The pilot is free during the rest, so the next encounter may count on a fresh approach.
    const exitEnvelope =
      clearedEnvelope &&
      rebaseLiveEncounterExitEnvelope(
        { beams, exitEnvelope: clearedEnvelope, flightTuning: policyState.flightTuning },
        nextStartDistance,
        schedulingWindow.scrollSpeed,
        activeReachabilitySource,
        baseConstraints,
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
    status,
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
    policy:
      state.policy === null
        ? null
        : Object.freeze({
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
    state.policy === null ||
    reopensAt >= state.nextPatternStartDistance ||
    spawns.some(({ hitbox }) => hitbox.right > clearDistance)
  ) {
    return freezeState({ ...state, spawns });
  }
  return reopenStream(state, spawns, reopensAt);
};

const fillSpawnWindow = (
  state: Readonly<GeneratedHazardStreamState>,
  context: Readonly<GeneratedHazardStreamContext>,
  runDistance: number,
  schedulingWindow: Readonly<HazardReactionWindow>,
): Readonly<GeneratedHazardStreamState> =>
  state.policy === null
    ? fillLegacySpawnWindow(state, context, runDistance, schedulingWindow)
    : fillPolicySpawnWindow(state, context, runDistance, schedulingWindow);
/** Creates and pre-fills the first deterministic logical spawn window for a run. */
export const createGeneratedHazardStream = (
  seed: SeedInput,
  context: Readonly<GeneratedHazardStreamContext>,
  runMotion: Readonly<RunMotionValues>,
): Readonly<GeneratedHazardStreamState> => {
  const config = context.config ?? PROTOTYPE_GENERATED_HAZARD_STREAM_CONFIG;
  assertValidConfig(config);
  const reachabilitySource = context.reachability ?? PROTOTYPE_PATTERN_REACHABILITY_CONTEXT;
  const schedulingWindow = createHazardReactionWindow(
    getRequestedRunMotion(context, 0, runMotion),
    getReactionTimeConstraint(context, 0),
  );
  const policy =
    context.policy === undefined
      ? null
      : createLiveEncounterPolicyState(
          0,
          Object.freeze({
            ...reachabilitySource,
            flightTuning: scaleFlightTuningForDifficulty(
              getBaseFlightTuning(context),
              calculateDifficulty(0, context.policy.difficulty),
            ),
          }),
          context.policy,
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
      status: 'active',
    }),
    context,
    0,
    schedulingWindow,
  );
};

/**
 * Advances from authoritative run distance and speed without retroactively moving accepted hazards.
 * Unsafe speed increases retain the current applied speed. An accepted change or a larger horizon
 * pushes only the unscheduled cursor far enough to preserve the new minimum; existing positions and
 * timing snapshots stay immutable, while a smaller horizon keeps extra lead.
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

  const config = context.config ?? PROTOTYPE_GENERATED_HAZARD_STREAM_CONFIG;
  assertValidConfig(config);
  if ((state.policy === null) !== (context.policy === undefined)) {
    throw new TypeError('Hazard stream policy mode cannot change during a run.');
  }
  if (!Number.isFinite(elapsedSeconds) || elapsedSeconds < 0) {
    throw new RangeError('Hazard stream elapsedSeconds must be non-negative and finite.');
  }
  let policy =
    state.policy === null || context.policy === undefined
      ? null
      : stepLiveEncounterPolicyState(state.policy, runDistance, elapsedSeconds, context.policy);
  const steppedState = policy === state.policy ? state : freezeState({ ...state, policy });
  const speedChange = resolveHazardSafeSpeedChange(steppedState, runDistance, context, runMotion);
  const tuningChanged = policy !== null && flightTuningChanged(policy, context);
  const pendingPolicyContent = hasPendingPolicyContent(steppedState, runDistance);
  const parametersDeferred =
    policy !== null &&
    (speedChange.status === 'deferred' || (pendingPolicyContent && tuningChanged));
  const parametersApplied =
    !parametersDeferred &&
    (tuningChanged || speedChange.appliedScrollSpeed !== state.schedulingWindow.scrollSpeed);
  if (policy !== null && parametersApplied) {
    policy = Object.freeze({
      ...policy,
      exitEnvelope:
        rebaseLiveEncounterExitEnvelope(
          policy,
          runDistance,
          state.schedulingWindow.scrollSpeed,
          context.reachability ?? PROTOTYPE_PATTERN_REACHABILITY_CONTEXT,
          context.constraints ?? PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS,
        ) ?? policy.exitEnvelope,
      flightTuning: scaleFlightTuningForDifficulty(getBaseFlightTuning(context), policy.difficulty),
    });
  }
  const schedulingWindow = createHazardReactionWindow(
    { baseScrollSpeed: speedChange.appliedScrollSpeed },
    getReactionTimeConstraint(context, runDistance),
  );

  const schedulingNeeded =
    scheduleEncounters &&
    state.status === 'active' &&
    getAdmissionDistance(state.nextPatternStartDistance, schedulingWindow) <= runDistance;
  if (
    !schedulingNeeded &&
    runDistance === state.runDistance &&
    schedulingWindow.minimumReactionDistance === state.schedulingWindow.minimumReactionDistance &&
    schedulingWindow.minimumReactionTimeSeconds ===
      state.schedulingWindow.minimumReactionTimeSeconds &&
    schedulingWindow.scrollSpeed === state.schedulingWindow.scrollSpeed &&
    policy === state.policy
  ) {
    return state;
  }

  // A change may have waited for a late beam while the run passed the place where the next encounter
  // was due, even if it was taken back meanwhile. That encounter starts afresh ahead of the courier,
  // never in view or behind her.
  const isOverdue =
    policy !== null &&
    !parametersDeferred &&
    getAdmissionDistance(state.nextPatternStartDistance, state.schedulingWindow) <
      state.runDistance;
  const startsAfresh =
    parametersApplied ||
    isOverdue ||
    schedulingWindow.minimumReactionDistance > state.schedulingWindow.minimumReactionDistance;
  const adjustedNextPatternStartDistance = startsAfresh
    ? Math.max(
        state.nextPatternStartDistance,
        getPatternSchedulingBoundary(runDistance, schedulingWindow),
      )
    : state.nextPatternStartDistance;

  if (!Number.isFinite(adjustedNextPatternStartDistance)) {
    throw new RangeError('Adjusted next pattern start distance must remain finite.');
  }

  const adjustedState =
    adjustedNextPatternStartDistance === state.nextPatternStartDistance && policy === state.policy
      ? state
      : freezeState({
          ...state,
          nextPatternStartDistance: adjustedNextPatternStartDistance,
          policy,
          schedulingWindow,
        });

  // Leave recovery space while accepted content drains under its original motion/tuning.
  if (parametersDeferred || !scheduleEncounters) {
    if (parametersDeferred)
      context.observeEncounter?.({
        kind: 'parameters-deferred',
        runDistance,
        patternStartDistance: adjustedState.nextPatternStartDistance,
      });
    return freezeState({ ...adjustedState, policy, runDistance, schedulingWindow });
  }

  return fillSpawnWindow(adjustedState, context, runDistance, schedulingWindow);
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
  readonly averageScrollSpeed: number;
  readonly elapsedSeconds: number;
  readonly endRunDistance: number;
  readonly segments: ReadonlyArray<Readonly<GeneratedHazardMotionSegment>>;
  readonly startRunDistance: number;
  /** Stream aged through the planned motion, with every encounter that came due on the way. */
  readonly stream: Readonly<GeneratedHazardStreamState>;
}

const MOTION_EVENT_EPSILON = 1e-9;
const MAX_MOTION_SEGMENTS = 64;

const createMotionPlanningContext = (
  state: Readonly<GeneratedHazardStreamState>,
  context: Readonly<GeneratedHazardStreamContext>,
): Readonly<GeneratedHazardStreamContext> => {
  // Aging the stream to a segment boundary is internal. Do not leak it into Director diagnostics;
  // only real admissions may publish encounter observations.
  const planningContext = { ...context };
  delete planningContext.observeEncounter;

  if (state.policy === null || context.policy === undefined) {
    return Object.freeze(planningContext);
  }

  const reachability = context.reachability ?? PROTOTYPE_PATTERN_REACHABILITY_CONTEXT;
  return Object.freeze({
    ...planningContext,
    // Preserve the unscaled Director/base value while reachability carries retained active tuning.
    baseFlightTuning: getBaseFlightTuning(context),
    reachability: Object.freeze({
      ...reachability,
      flightTuning: state.policy.flightTuning,
    }),
  });
};

const getReadabilityClearSeconds = (state: Readonly<GeneratedHazardStreamState>): number | null => {
  const reservations = state.policy?.readability.reservations ?? [];
  if (reservations.length === 0) {
    return null;
  }

  let latestEndSeconds = Number.NEGATIVE_INFINITY;
  for (const reservation of reservations) {
    latestEndSeconds = Math.max(latestEndSeconds, reservation.activeWindow.endSeconds);
  }
  return latestEndSeconds;
};

const getNextMotionDistanceEvent = (
  state: Readonly<GeneratedHazardStreamState>,
  context: Readonly<GeneratedHazardStreamContext>,
  scheduleEncounters: boolean,
): number | null => {
  const currentDistance = state.runDistance;
  let nextDistance: number | null = null;

  if (scheduleEncounters && state.status === 'active') {
    const admissionDistance = getAdmissionDistance(
      state.nextPatternStartDistance,
      state.schedulingWindow,
    );
    if (admissionDistance > currentDistance) nextDistance = admissionDistance;
  }

  if (context.policy !== undefined) {
    const nextTierStartDistance = calculateDifficulty(
      currentDistance,
      context.policy.difficulty,
    ).nextTierStartDistance;
    if (
      nextTierStartDistance !== null &&
      nextTierStartDistance > currentDistance + MOTION_EVENT_EPSILON &&
      (nextDistance === null || nextTierStartDistance < nextDistance)
    ) {
      nextDistance = nextTierStartDistance;
    }
  }

  const exitDistance = state.policy?.exitEnvelope.runDistance;
  if (
    exitDistance !== undefined &&
    exitDistance > currentDistance + MOTION_EVENT_EPSILON &&
    (nextDistance === null || exitDistance < nextDistance)
  ) {
    nextDistance = exitDistance;
  }

  for (const spawn of state.spawns) {
    const targetDistance = spawn.approachTiming.targetRunDistance;
    if (targetDistance < currentDistance) {
      continue;
    }
    const candidateDistance = Math.max(
      targetDistance + MOTION_EVENT_EPSILON,
      currentDistance + MOTION_EVENT_EPSILON,
    );
    if (nextDistance === null || candidateDistance < nextDistance) {
      nextDistance = candidateDistance;
    }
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

  const admitDueEncounters = (
    current: Readonly<GeneratedHazardStreamState>,
  ): Readonly<GeneratedHazardStreamState> =>
    scheduleEncounters &&
    current.status === 'active' &&
    getAdmissionDistance(current.nextPatternStartDistance, current.schedulingWindow) <=
      current.runDistance
      ? advanceGeneratedHazardStream(current, current.runDistance, context, runMotion, 0, true)
      : current;

  const startRunDistance = state.runDistance;
  let preview = admitDueEncounters(
    advanceGeneratedHazardStream(
      state,
      startRunDistance,
      createMotionPlanningContext(state, context),
      runMotion,
      0,
      false,
    ),
  );
  let remainingSeconds = elapsedSeconds;
  const segments: GeneratedHazardMotionSegment[] = [];

  while (remainingSeconds > 0) {
    if (segments.length >= MAX_MOTION_SEGMENTS) {
      throw new RangeError('Generated hazard motion exceeded its bounded transition count.');
    }

    const scrollSpeed = preview.schedulingWindow.scrollSpeed;
    const flightTuning =
      preview.policy?.flightTuning ??
      (context.reachability ?? PROTOTYPE_PATTERN_REACHABILITY_CONTEXT).flightTuning;
    if (!Number.isFinite(scrollSpeed) || scrollSpeed <= 0) {
      throw new RangeError('Generated hazard motion scroll speed must remain positive and finite.');
    }

    const distanceEvent = getNextMotionDistanceEvent(preview, context, scheduleEncounters);
    const distanceEventSeconds =
      distanceEvent === null
        ? Number.POSITIVE_INFINITY
        : (distanceEvent - preview.runDistance) / scrollSpeed;
    const readabilityClearSeconds = getReadabilityClearSeconds(preview) ?? Number.POSITIVE_INFINITY;
    let segmentSeconds = Math.min(remainingSeconds, distanceEventSeconds, readabilityClearSeconds);

    if (!Number.isFinite(segmentSeconds) || segmentSeconds <= 0) {
      segmentSeconds = remainingSeconds;
    }

    const hitsDistanceEvent =
      distanceEvent !== null && distanceEventSeconds <= segmentSeconds + Number.EPSILON;
    const startDistance = preview.runDistance;
    const endRunDistance = hitsDistanceEvent
      ? distanceEvent
      : startDistance + scrollSpeed * segmentSeconds;
    const planningContext = createMotionPlanningContext(preview, context);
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
        startRunDistance: startDistance,
      }),
    );

    remainingSeconds = Math.max(0, remainingSeconds - segmentSeconds);
  }

  const endRunDistance = preview.runDistance;
  const averageScrollSpeed =
    elapsedSeconds === 0
      ? preview.schedulingWindow.scrollSpeed
      : (endRunDistance - startRunDistance) / elapsedSeconds;

  return Object.freeze({
    averageScrollSpeed,
    elapsedSeconds,
    endRunDistance,
    segments: Object.freeze(segments),
    startRunDistance,
    stream: preview,
  });
};

/** Resolves the exact piecewise run distance at a sub-frame time inside a motion plan. */
export const resolveGeneratedHazardMotionRunDistance = (
  plan: Readonly<GeneratedHazardMotionPlan>,
  elapsedSeconds: number,
): number => {
  if (
    !Number.isFinite(elapsedSeconds) ||
    elapsedSeconds < 0 ||
    elapsedSeconds > plan.elapsedSeconds
  ) {
    throw new RangeError('Motion-plan elapsedSeconds must stay inside the planned frame.');
  }
  if (elapsedSeconds === 0 || plan.segments.length === 0) {
    return plan.startRunDistance;
  }

  let consumedSeconds = 0;
  for (const segment of plan.segments) {
    const segmentEndSeconds = consumedSeconds + segment.durationSeconds;
    if (elapsedSeconds <= segmentEndSeconds) {
      if (elapsedSeconds === segmentEndSeconds) {
        return segment.endRunDistance;
      }
      return segment.startRunDistance + segment.scrollSpeed * (elapsedSeconds - consumedSeconds);
    }
    consumedSeconds = segmentEndSeconds;
  }

  return plan.endRunDistance;
};
