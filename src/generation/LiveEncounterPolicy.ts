import type { FlightTuningValues } from '../config/FlightTuningConfig';
import type { RunMotionValues } from '../config/RunMotionConfig';
import {
  calculateDifficulty,
  createDifficultyPatternValidationConstraints,
  type DifficultyConfig,
  type DifficultySnapshot,
  filterPatternsForDifficulty,
  PROTOTYPE_DIFFICULTY_CONFIG,
  scaleRunMotionForDifficulty,
} from '../difficulty/DifficultySystem';
import {
  getHazardSweptHitbox,
  isPlayerSeekingHazard,
  isTelegraphedHazardBehavior,
} from '../hazards/HazardArchetype';
import {
  createPacingPatternRequest,
  filterPatternsForPacing,
} from '../pacing/PacingPatternSelection';
import {
  calculatePacing,
  type PacingConfig,
  type PacingIntensity,
  type PacingSnapshot,
  PROTOTYPE_PACING_CONFIG,
} from '../pacing/PacingSystem';
import type { PrototypePlayerCollisionExtents } from '../systems/HazardCollision';
import { stepVerticalFlight, type VerticalFlightBounds } from '../systems/VerticalFlightSimulation';
import {
  createEncounterReadabilityBudgetState,
  createEncounterReadabilityCandidate,
  type EncounterReadabilityBudgetConfig,
  type EncounterReadabilityBudgetDecision,
  type EncounterReadabilityBudgetState,
  type EncounterReadabilityLimits,
  type EncounterReadabilityReservation,
  type EncounterReadabilityWindow,
  PROTOTYPE_ENCOUNTER_READABILITY_BUDGET_CONFIG,
  reserveEncounterReadabilityBudget,
  stepEncounterReadabilityBudget,
} from './EncounterReadabilityBudget';
import {
  createEncounterExitStateEnvelope,
  type EncounterExitStateEnvelope,
  type EncounterTransitionContext,
} from './EncounterTransitionValidator';
import { selectEncounterVariants } from './EncounterVariants';
import {
  createEncounterVarietyHistoryState,
  type EncounterVarietyHistoryState,
  type EncounterVarietyPolicy,
  type EncounterVarietySelection,
  PROTOTYPE_ENCOUNTER_VARIETY_POLICY,
  recordAcceptedEncounterForVariety,
  selectPatternsForVariety,
} from './EncounterVarietyPolicy';
import type { PatternReachabilityContext } from './FlightReachability';
import type { HazardPattern } from './HazardPattern';
import {
  type PatternValidationConstraints,
  PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS,
} from './PatternValidator';
import type { RunGenerationState } from './RunGenerationState';
import {
  combinesWaveIngredients,
  fitsWaveIngredients,
  getWaveIngredients,
} from './WaveIngredients';

export interface LiveEncounterPolicyConfig {
  readonly difficulty: Readonly<DifficultyConfig>;
  readonly pacing: Readonly<PacingConfig>;
  readonly readability: Readonly<EncounterReadabilityBudgetConfig>;
  /** Free flight after every encounter. Time, not distance, so a faster run keeps its air. */
  readonly restSeconds: number;
  /** Beyond this speed the rest shrinks: a long run gets denser as well as faster. */
  readonly fullRestSpeedMultiplier: number;
  readonly variety: Readonly<EncounterVarietyPolicy>;
}

export const PROTOTYPE_LIVE_ENCOUNTER_POLICY_CONFIG: Readonly<LiveEncounterPolicyConfig> =
  Object.freeze({
    difficulty: PROTOTYPE_DIFFICULTY_CONFIG,
    pacing: PROTOTYPE_PACING_CONFIG,
    readability: PROTOTYPE_ENCOUNTER_READABILITY_BUDGET_CONFIG,
    restSeconds: 0.35,
    fullRestSpeedMultiplier: 2,
    variety: PROTOTYPE_ENCOUNTER_VARIETY_POLICY,
  });

/** Free seconds after an encounter at the speed of `difficulty`; under half of it at triple speed. */
export const getEncounterRestSeconds = (
  config: Readonly<LiveEncounterPolicyConfig>,
  difficulty: Readonly<DifficultySnapshot>,
): number =>
  config.restSeconds *
  Math.min(1, config.fullRestSpeedMultiplier / difficulty.scrollSpeedMultiplier) ** 2;

export interface LiveEncounterPolicyState {
  readonly difficulty: Readonly<DifficultySnapshot>;
  readonly flightTuning: Readonly<FlightTuningValues>;
  readonly exitEnvelope: Readonly<EncounterExitStateEnvelope>;
  readonly pacing: Readonly<PacingSnapshot>;
  readonly readability: Readonly<EncounterReadabilityBudgetState>;
  readonly variety: Readonly<EncounterVarietyHistoryState>;
}

export interface LiveEncounterCandidateSelection {
  readonly variety: Readonly<EncounterVarietySelection>;
  readonly constraints: Readonly<PatternValidationConstraints>;
  readonly deferredCatalog: ReadonlyArray<Readonly<HazardPattern>>;
  readonly difficulty: Readonly<DifficultySnapshot>;
  /** Used when no authored content satisfies the current hard policy request. */
  readonly nextPolicyBoundaryDistance: number;
  readonly pacing: Readonly<PacingSnapshot>;
  readonly primaryCatalog: ReadonlyArray<Readonly<HazardPattern>>;
}

export interface LiveEncounterReadabilityEvaluation {
  readonly decision: Readonly<EncounterReadabilityBudgetDecision>;
  /** False when this candidate exceeds the phase request even with no other active encounter. */
  readonly intrinsicallyEligible: boolean;
  readonly pattern: Readonly<HazardPattern>;
  readonly reservation: Readonly<EncounterReadabilityReservation>;
}

const createReadabilityLimits = (
  intensity: PacingIntensity,
): Readonly<EncounterReadabilityLimits> => {
  switch (intensity) {
    case 'breather':
      return Object.freeze({
        maximumActivePressureCost: 0,
        maximumActiveReadabilityCost: 0,
        maximumConcurrentWarnings: 0,
        maximumConcurrentLethalWindows: 0,
      });
    case 'low':
      return Object.freeze({
        maximumActivePressureCost: 2,
        maximumActiveReadabilityCost: 3,
        maximumConcurrentWarnings: 1,
        maximumConcurrentLethalWindows: 1,
      });
    case 'medium':
      return Object.freeze({
        maximumActivePressureCost: 4,
        maximumActiveReadabilityCost: 5,
        maximumConcurrentWarnings: 2,
        maximumConcurrentLethalWindows: 2,
      });
    case 'high':
    case 'peak':
      return PROTOTYPE_ENCOUNTER_READABILITY_BUDGET_CONFIG.hardLimits;
  }
};

const getNextPolicyBoundaryDistance = (
  difficulty: Readonly<DifficultySnapshot>,
  pacing: Readonly<PacingSnapshot>,
): number =>
  difficulty.nextTierStartDistance === null
    ? pacing.phaseEndDistance
    : Math.min(pacing.phaseEndDistance, difficulty.nextTierStartDistance);

export const createLiveEncounterPolicyState = (
  runDistance: number,
  reachability: Readonly<Omit<PatternReachabilityContext, 'availableReactionTimeSeconds'>>,
  config: Readonly<LiveEncounterPolicyConfig> = PROTOTYPE_LIVE_ENCOUNTER_POLICY_CONFIG,
): Readonly<LiveEncounterPolicyState> =>
  Object.freeze({
    flightTuning: Object.freeze({ ...reachability.flightTuning }),
    difficulty: calculateDifficulty(runDistance, config.difficulty),
    exitEnvelope: createEncounterExitStateEnvelope({
      runDistance,
      states: [reachability.flightState],
    }),
    pacing: calculatePacing(runDistance, config.pacing),
    readability: createEncounterReadabilityBudgetState([], config.readability),
    variety: createEncounterVarietyHistoryState([], config.variety),
  });

/** Advances only progression-derived snapshots and the existing normalized simulation-time budget. */
export const stepLiveEncounterPolicyState = (
  state: Readonly<LiveEncounterPolicyState>,
  runDistance: number,
  elapsedSeconds: number,
  config: Readonly<LiveEncounterPolicyConfig> = PROTOTYPE_LIVE_ENCOUNTER_POLICY_CONFIG,
): Readonly<LiveEncounterPolicyState> => {
  const difficulty = calculateDifficulty(runDistance, config.difficulty);
  const pacing = calculatePacing(runDistance, config.pacing);
  const readability = stepEncounterReadabilityBudget(
    state.readability,
    elapsedSeconds,
    config.readability,
  );

  if (
    difficulty.tierIndex === state.difficulty.tierIndex &&
    difficulty.runDistance === state.difficulty.runDistance &&
    pacing.runDistance === state.pacing.runDistance &&
    readability === state.readability
  ) {
    return state;
  }

  return Object.freeze({ ...state, difficulty, pacing, readability });
};

/** Fewer fresh encounters than this, and a wave borrows from the ingredients it leaves out. */
const MINIMUM_WAVE_CHOICE = 2;

/**
 * Applies metadata policy before generator choice; authored catalog order remains unchanged. With
 * `generation`, one variant stands in for each family and fresh encounters that fit the ingredients
 * of the wave go first, at its climax those that combine both; everything else stays available
 * behind them.
 */
export const selectLiveEncounterCandidates = (
  catalog: ReadonlyArray<Readonly<HazardPattern>>,
  patternStartDistance: number,
  state: Readonly<LiveEncounterPolicyState>,
  config: Readonly<LiveEncounterPolicyConfig> = PROTOTYPE_LIVE_ENCOUNTER_POLICY_CONFIG,
  baseConstraints: Readonly<PatternValidationConstraints> = PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS,
  generation?: Readonly<RunGenerationState>,
): Readonly<LiveEncounterCandidateSelection> => {
  const difficulty = calculateDifficulty(patternStartDistance, config.difficulty);
  const pacing = calculatePacing(patternStartDistance, config.pacing);
  const difficultyEligible = filterPatternsForDifficulty(catalog, difficulty);
  const pacingEligible = filterPatternsForPacing(
    difficultyEligible,
    createPacingPatternRequest(pacing),
  );
  const variety = selectPatternsForVariety(
    generation ? selectEncounterVariants(pacingEligible, generation.prngState) : pacingEligible,
    state.variety,
    config.variety,
  );
  const ingredients = generation && getWaveIngredients(generation.seed, patternStartDistance);
  const fitting =
    ingredients && !variety.fallbackUsed
      ? variety.candidateCatalog.filter((pattern) => fitsWaveIngredients(pattern, ingredients))
      : [];
  const combined =
    ingredients && (pacing.intensity === 'high' || pacing.intensity === 'peak')
      ? fitting.filter((pattern) => combinesWaveIngredients(pattern, ingredients))
      : [];
  const wanted = combined.length > 0 ? combined : fitting;
  const themed = combined.length > 0 || fitting.length >= MINIMUM_WAVE_CHOICE;

  return Object.freeze({
    constraints: createDifficultyPatternValidationConstraints(difficulty, baseConstraints),
    variety,
    deferredCatalog: themed
      ? Object.freeze([
          ...variety.candidateCatalog.filter((pattern) => !wanted.includes(pattern)),
          ...variety.deferredCatalog,
        ])
      : variety.deferredCatalog,
    difficulty,
    nextPolicyBoundaryDistance: getNextPolicyBoundaryDistance(difficulty, pacing),
    pacing,
    primaryCatalog: themed ? Object.freeze(wanted) : variety.candidateCatalog,
  });
};

const createWindow = (startSeconds: number, endSeconds: number): EncounterReadabilityWindow =>
  Object.freeze({ startSeconds, endSeconds });

/** Barriers that pass the courier together are read as one obstacle, however many parts it has. */
const mergeOverlappingWindows = (
  windows: ReadonlyArray<Readonly<EncounterReadabilityWindow>>,
): EncounterReadabilityWindow[] => {
  const merged: EncounterReadabilityWindow[] = [];
  for (const window of [...windows].sort((a, b) => a.startSeconds - b.startSeconds)) {
    const previous = merged[merged.length - 1];
    if (previous && window.startSeconds < previous.endSeconds) {
      merged[merged.length - 1] = createWindow(
        previous.startSeconds,
        Math.max(previous.endSeconds, window.endSeconds),
      );
    } else {
      merged.push(window);
    }
  }
  return merged;
};

/** Converts one candidate into the relative-time windows consumed by the shared budget authority. */
export const createLiveEncounterReadabilityReservation = (
  pattern: Readonly<HazardPattern>,
  encounterId: string,
  patternStartDistance: number,
  runDistance: number,
  scrollSpeed: number,
  playerExtents: Readonly<PrototypePlayerCollisionExtents>,
): Readonly<EncounterReadabilityReservation> => {
  if (!Number.isFinite(scrollSpeed) || scrollSpeed <= 0) {
    throw new RangeError('Live encounter readability scrollSpeed must be positive and finite.');
  }

  const warningWindows: EncounterReadabilityWindow[] = [];
  const strikeWindows: EncounterReadabilityWindow[] = [];
  const barrierWindows: EncounterReadabilityWindow[] = [];

  for (const entry of pattern.entries) {
    if (isTelegraphedHazardBehavior(entry.behavior)) {
      const { activeSeconds, lockSeconds, warningSeconds } = entry.behavior.lifecycle.durations;
      const lethalStart = warningSeconds + lockSeconds;
      warningWindows.push(createWindow(0, lethalStart));
      strikeWindows.push(createWindow(lethalStart, lethalStart + activeSeconds));
      continue;
    }

    const collisionStart = Math.max(
      0,
      (patternStartDistance + entry.hitbox.left - playerExtents.right - runDistance) / scrollSpeed,
    );
    const collisionEnd =
      (patternStartDistance + entry.hitbox.right + playerExtents.left - runDistance) / scrollSpeed;
    if (collisionEnd > collisionStart) {
      barrierWindows.push(createWindow(collisionStart, collisionEnd));
    }
  }

  const lethalWindows = [...strikeWindows, ...mergeOverlappingWindows(barrierWindows)];
  const allWindows = [...warningWindows, ...lethalWindows];
  if (allWindows.length === 0) {
    throw new RangeError('Live encounter must contribute at least one readability window.');
  }

  return createEncounterReadabilityCandidate(pattern, encounterId, {
    activeWindow: createWindow(
      Math.min(...allWindows.map((window) => window.startSeconds)),
      Math.max(...allWindows.map((window) => window.endSeconds)),
    ),
    lethalWindows,
    warningWindows,
  });
};

export const evaluateLiveEncounterReadability = (
  catalog: ReadonlyArray<Readonly<HazardPattern>>,
  state: Readonly<LiveEncounterPolicyState>,
  pacing: Readonly<PacingSnapshot>,
  encounterSequence: number,
  patternStartDistance: number,
  runDistance: number,
  scrollSpeed: number,
  playerExtents: Readonly<PrototypePlayerCollisionExtents>,
  config: Readonly<LiveEncounterPolicyConfig> = PROTOTYPE_LIVE_ENCOUNTER_POLICY_CONFIG,
): ReadonlyArray<Readonly<LiveEncounterReadabilityEvaluation>> =>
  Object.freeze(
    catalog.map((pattern) => {
      const reservation = createLiveEncounterReadabilityReservation(
        pattern,
        `${encounterSequence}:${pattern.id}:${patternStartDistance}`,
        patternStartDistance,
        runDistance,
        scrollSpeed,
        playerExtents,
      );
      // Pending content retains its applied speed, so these simulation-time windows
      // map to deterministic pacing distances. Include lead-in and phase crossings.
      const occupiedLimits = createReservationPacingLimits(
        reservation,
        runDistance,
        scrollSpeed,
        config,
      );
      const candidateLimits = createReadabilityLimits(pacing.intensity);
      const requestedLimits = intersectReadabilityLimits(candidateLimits, occupiedLimits);
      return Object.freeze({
        decision: reserveEncounterReadabilityBudget(
          state.readability,
          { candidate: reservation, requestedLimits },
          config.readability,
        ),
        intrinsicallyEligible:
          reserveEncounterReadabilityBudget(
            createEncounterReadabilityBudgetState([], config.readability),
            {
              candidate: reservation,
              requestedLimits: createReadabilityLimits(pacing.intensity),
            },
            config.readability,
          ).status === 'reserved',
        pattern,
        reservation,
      });
    }),
  );

const intersectReadabilityLimits = (
  first: Readonly<EncounterReadabilityLimits>,
  second: Readonly<EncounterReadabilityLimits>,
): Readonly<EncounterReadabilityLimits> =>
  Object.freeze({
    maximumActivePressureCost: Math.min(
      first.maximumActivePressureCost,
      second.maximumActivePressureCost,
    ),
    maximumActiveReadabilityCost: Math.min(
      first.maximumActiveReadabilityCost,
      second.maximumActiveReadabilityCost,
    ),
    maximumConcurrentWarnings: Math.min(
      first.maximumConcurrentWarnings,
      second.maximumConcurrentWarnings,
    ),
    maximumConcurrentLethalWindows: Math.min(
      first.maximumConcurrentLethalWindows,
      second.maximumConcurrentLethalWindows,
    ),
  });

/** Use the strictest occupied phase; half-open windows allow an exact phase-end handoff. */
const createReservationPacingLimits = (
  reservation: Readonly<EncounterReadabilityReservation>,
  runDistance: number,
  scrollSpeed: number,
  config: Readonly<LiveEncounterPolicyConfig>,
): Readonly<EncounterReadabilityLimits> => {
  const startDistance = runDistance + reservation.activeWindow.startSeconds * scrollSpeed;
  const endDistance = runDistance + reservation.activeWindow.endSeconds * scrollSpeed;
  let phase = calculatePacing(startDistance, config.pacing);
  let limits = createReadabilityLimits(phase.intensity);
  if (endDistance - startDistance >= phase.cycleLength) {
    return config.pacing.phases.reduce(
      (result, definition) =>
        intersectReadabilityLimits(result, createReadabilityLimits(definition.intensity)),
      limits,
    );
  }
  while (phase.phaseEndDistance < endDistance) {
    phase = calculatePacing(phase.phaseEndDistance, config.pacing);
    limits = intersectReadabilityLimits(limits, createReadabilityLimits(phase.intensity));
  }
  return limits;
};

const selectRepresentativeExitStates = (
  states: ReadonlyArray<Readonly<{ positionY: number; velocityY: number }>>,
): ReadonlyArray<Readonly<{ positionY: number; velocityY: number }>> => {
  const unique = states.filter(
    (state, index) =>
      states.findIndex(
        (candidate) =>
          candidate.positionY === state.positionY && candidate.velocityY === state.velocityY,
      ) === index,
  );
  const byPosition = [...unique].sort(
    (first, second) => first.positionY - second.positionY || first.velocityY - second.velocityY,
  );
  const byVelocity = [...unique].sort(
    (first, second) => first.velocityY - second.velocityY || first.positionY - second.positionY,
  );
  const selected = [
    byPosition[0],
    byPosition[byPosition.length - 1],
    byVelocity[0],
    byVelocity[byVelocity.length - 1],
  ].filter(
    (state): state is Readonly<{ positionY: number; velocityY: number }> => state !== undefined,
  );

  return Object.freeze(
    selected.filter(
      (state, index) =>
        selected.findIndex(
          (candidate) =>
            candidate.positionY === state.positionY && candidate.velocityY === state.velocityY,
        ) === index,
    ),
  );
};

const GUIDED_STEP_SECONDS = 1 / 60;
/** Drift a pilot expects from the current speed while holding a line. */
const GUIDED_DRIFT_SECONDS = 0.13;
/** How early a pilot starts to follow the line; an early start wins where a gate comes soon. */
const GUIDED_LEAD_SECONDS = [0.13, 0.26, 0.39] as const;

/**
 * Flies the coin line of an encounter with short taps. Tunnels and zigzags have no way through with
 * a single switch, but the authored line shows one; it still has to survive every swept hazard.
 */
const flyAlongGuide = (
  start: Readonly<{ positionY: number; velocityY: number }>,
  pattern: Readonly<HazardPattern>,
  offsetDistance: number,
  targetDistance: number,
  scrollSpeed: number,
  {
    flightTuning,
    playerExtents,
  }: Readonly<Omit<PatternReachabilityContext, 'availableReactionTimeSeconds'>>,
  bounds: Readonly<VerticalFlightBounds>,
  leadSeconds: number,
): Readonly<{ positionY: number; velocityY: number }> | null => {
  const guide = pattern.collectiblePaths?.find(({ intent }) => intent === 'safe-guide')?.points;
  if (!guide?.length) return null;
  const hazards = pattern.entries
    .filter((entry) => !isPlayerSeekingHazard(entry))
    .map(getHazardSweptHitbox);
  let flight = start;
  let next = 0;
  for (let distance = offsetDistance; distance < targetDistance; ) {
    const step = Math.min(GUIDED_STEP_SECONDS, (targetDistance - distance) / scrollSpeed);
    const ahead = distance + leadSeconds * scrollSpeed;
    while (next < guide.length - 1 && (guide[next]?.runDistance ?? 0) < ahead) next += 1;
    const target = guide[next]?.y ?? flight.positionY;
    const thrust = flight.positionY + flight.velocityY * GUIDED_DRIFT_SECONDS > target;
    const after = stepVerticalFlight(flight, step, thrust, flightTuning, bounds);
    const reached = distance + step * scrollSpeed;
    const top = Math.min(flight.positionY, after.positionY) - playerExtents.top;
    const bottom = Math.max(flight.positionY, after.positionY) + playerExtents.bottom;
    const collides = hazards.some(
      (hitbox) =>
        hitbox.left < reached + playerExtents.right &&
        hitbox.right > distance - playerExtents.left &&
        hitbox.top < bottom &&
        hitbox.bottom > top,
    );
    if (collides) return null;
    flight = after;
    if (reached <= distance) break;
    distance = reached;
  }
  return flight;
};

/**
 * Bounded one-switch trajectories, checked against every swept hazard slab. Correlated
 * samples must survive the accepted geometry; failure to find a sample is fail-closed.
 */
export const deriveLiveEncounterExitEnvelope = (
  envelope: Readonly<EncounterExitStateEnvelope>,
  pattern: Readonly<HazardPattern>,
  patternStartDistance: number,
  scrollSpeed: number,
  reachability: Readonly<Omit<PatternReachabilityContext, 'availableReactionTimeSeconds'>>,
  constraints: Readonly<PatternValidationConstraints>,
): Readonly<EncounterExitStateEnvelope> | null => {
  const bounds: Readonly<VerticalFlightBounds> = {
    ceilingY: constraints.playableTop + reachability.playerExtents.top,
    floorY: constraints.playableBottom - reachability.playerExtents.bottom,
  };
  const lastRight = Math.max(...pattern.entries.map((entry) => getHazardSweptHitbox(entry).right));
  const clearanceDistance = patternStartDistance + lastRight + reachability.playerExtents.left;
  const targetRunDistance = Math.max(patternStartDistance + pattern.runLength, clearanceDistance);
  const elapsedSeconds = (clearanceDistance - envelope.runDistance) / scrollSpeed;
  if (elapsedSeconds <= 0) return null;
  const fixedEntries = pattern.entries.filter((entry) => !isPlayerSeekingHazard(entry));
  const states = envelope.states.flatMap((state) => {
    const samples = [];
    for (let index = 0; index <= 32; index += 1) {
      for (const thrustFirst of [true, false]) {
        const firstSeconds = (elapsedSeconds * index) / 32;
        const intermediate = stepVerticalFlight(
          state,
          firstSeconds,
          thrustFirst,
          reachability.flightTuning,
          bounds,
        );
        const exit = stepVerticalFlight(
          intermediate,
          elapsedSeconds - firstSeconds,
          !thrustFirst,
          reachability.flightTuning,
          bounds,
        );
        const survives = fixedEntries.every((entry) => {
          const hitbox = getHazardSweptHitbox(entry);
          const collisionStart =
            (patternStartDistance +
              hitbox.left -
              reachability.playerExtents.right -
              envelope.runDistance) /
            scrollSpeed;
          const collisionEnd =
            (patternStartDistance +
              hitbox.right +
              reachability.playerExtents.left -
              envelope.runDistance) /
            scrollSpeed;
          return [
            { initial: state, start: 0, end: firstSeconds, thrust: thrustFirst },
            {
              initial: intermediate,
              start: firstSeconds,
              end: elapsedSeconds,
              thrust: !thrustFirst,
            },
          ].every((segment) => {
            const from = Math.max(segment.start, collisionStart);
            const to = Math.min(segment.end, collisionEnd);
            if (to <= from) return true;
            const acceleration =
              reachability.flightTuning.gravity -
              (segment.thrust ? reachability.flightTuning.thrust : 0);
            const initialVelocity = Math.min(
              reachability.flightTuning.maxFallVelocity,
              Math.max(-reachability.flightTuning.maxRiseVelocity, segment.initial.velocityY),
            );
            const turningTime = segment.start - initialVelocity / acceleration;
            const times = [from, to];
            if (turningTime > from && turningTime < to) times.push(turningTime);
            const positions = times.map(
              (time) =>
                stepVerticalFlight(
                  segment.initial,
                  time - segment.start,
                  segment.thrust,
                  reachability.flightTuning,
                  bounds,
                ).positionY,
            );
            return (
              Math.max(...positions) + reachability.playerExtents.bottom <= hitbox.top ||
              Math.min(...positions) - reachability.playerExtents.top >= hitbox.bottom
            );
          });
        });
        if (survives) {
          const recoverySeconds = (targetRunDistance - clearanceDistance) / scrollSpeed;
          samples.push(
            stepVerticalFlight(exit, recoverySeconds, true, reachability.flightTuning, bounds),
          );
          samples.push(
            stepVerticalFlight(exit, recoverySeconds, false, reachability.flightTuning, bounds),
          );
        }
      }
    }
    return samples;
  });
  if (states.length === 0) {
    for (const state of envelope.states) {
      for (const leadSeconds of GUIDED_LEAD_SECONDS) {
        const exit = flyAlongGuide(
          state,
          pattern,
          envelope.runDistance - patternStartDistance,
          targetRunDistance - patternStartDistance,
          scrollSpeed,
          reachability,
          bounds,
          leadSeconds,
        );
        if (exit) states.push(exit);
      }
    }
  }
  if (states.length === 0) return null;

  return createEncounterExitStateEnvelope({
    runDistance: targetRunDistance,
    states: selectRepresentativeExitStates(states),
  });
};

export const createLiveEncounterTransitionContext = (
  state: Readonly<LiveEncounterPolicyState>,
  reachability: Readonly<Omit<PatternReachabilityContext, 'availableReactionTimeSeconds'>>,
  scrollSpeed: number,
): Readonly<EncounterTransitionContext> =>
  Object.freeze({
    exitEnvelope: state.exitEnvelope,
    flightTuning: reachability.flightTuning,
    playerExtents: reachability.playerExtents,
    scrollSpeed,
  });

/** Rebase the historical exit through free recovery using the parameters that actually applied. */
export const rebaseLiveEncounterExitEnvelope = (
  state: Readonly<LiveEncounterPolicyState>,
  runDistance: number,
  scrollSpeed: number,
  reachability: Readonly<Omit<PatternReachabilityContext, 'availableReactionTimeSeconds'>>,
  constraints: Readonly<PatternValidationConstraints>,
): Readonly<EncounterExitStateEnvelope> => {
  if (runDistance <= state.exitEnvelope.runDistance || scrollSpeed === 0) return state.exitEnvelope;
  const elapsedSeconds = (runDistance - state.exitEnvelope.runDistance) / scrollSpeed;
  const bounds = {
    ceilingY: constraints.playableTop + reachability.playerExtents.top,
    floorY: constraints.playableBottom - reachability.playerExtents.bottom,
  };
  return createEncounterExitStateEnvelope({
    runDistance,
    states: selectRepresentativeExitStates(
      state.exitEnvelope.states.flatMap((flight) => [
        stepVerticalFlight(flight, elapsedSeconds, true, state.flightTuning, bounds),
        stepVerticalFlight(flight, elapsedSeconds, false, state.flightTuning, bounds),
      ]),
    ),
  });
};

/** Commits only the accepted candidate to variety, readability, and the next transition envelope. */
export const recordAcceptedLiveEncounter = (
  state: Readonly<LiveEncounterPolicyState>,
  pattern: Readonly<HazardPattern>,
  readability: Readonly<EncounterReadabilityBudgetDecision>,
  patternStartDistance: number,
  scrollSpeed: number,
  reachability: Readonly<Omit<PatternReachabilityContext, 'availableReactionTimeSeconds'>>,
  constraints: Readonly<PatternValidationConstraints>,
  config: Readonly<LiveEncounterPolicyConfig> = PROTOTYPE_LIVE_ENCOUNTER_POLICY_CONFIG,
): Readonly<LiveEncounterPolicyState> => {
  if (readability.status !== 'reserved') {
    throw new TypeError('Only a readability-reserved encounter may enter the live stream.');
  }
  const exitEnvelope = deriveLiveEncounterExitEnvelope(
    state.exitEnvelope,
    pattern,
    patternStartDistance,
    scrollSpeed,
    reachability,
    constraints,
  );
  if (exitEnvelope === null) {
    throw new TypeError('Accepted encounter must have a representative exit state.');
  }

  return Object.freeze({
    ...state,
    exitEnvelope,
    readability: readability.state,
    variety: recordAcceptedEncounterForVariety(state.variety, pattern, config.variety),
  });
};

export const scaleLiveEncounterRunMotion = (
  baseRunMotion: Readonly<RunMotionValues>,
  runDistance: number,
  config: Readonly<LiveEncounterPolicyConfig> = PROTOTYPE_LIVE_ENCOUNTER_POLICY_CONFIG,
): Readonly<RunMotionValues> =>
  scaleRunMotionForDifficulty(baseRunMotion, calculateDifficulty(runDistance, config.difficulty));
