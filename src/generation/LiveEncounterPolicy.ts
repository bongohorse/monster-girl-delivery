import type { FlightTuningValues } from '../config/FlightTuningConfig';
import {
  calculateDifficulty,
  createDifficultyPatternValidationConstraints,
  type DifficultyConfig,
  type DifficultySnapshot,
  filterPatternsForDifficulty,
  PROTOTYPE_DIFFICULTY_CONFIG,
  scaleFlightTuningForDifficulty,
} from '../difficulty/DifficultySystem';
import { isTelegraphedHazardBehavior } from '../hazards/HazardArchetype';
import { filterPatternsForPacing } from '../pacing/PacingPatternSelection';
import {
  calculatePacing,
  type PacingConfig,
  type PacingIntensity,
  type PacingSnapshot,
  PROTOTYPE_PACING_CONFIG,
} from '../pacing/PacingSystem';
import { PROTOTYPE_PLAYER_COLLISION_EXTENTS } from '../systems/HazardCollision';
import {
  createEncounterReadabilityCandidate,
  EMPTY_ENCOUNTER_READABILITY_BUDGET_STATE,
  type EncounterReadabilityBudgetConfig,
  type EncounterReadabilityBudgetDecision,
  type EncounterReadabilityBudgetState,
  type EncounterReadabilityLimits,
  type EncounterReadabilityReservation,
  type EncounterReadabilityWindow,
  intersectReadabilityLimits,
  PROTOTYPE_ENCOUNTER_READABILITY_BUDGET_CONFIG,
  reserveEncounterReadabilityBudget,
  stepEncounterReadabilityBudget,
} from './EncounterReadabilityBudget';
import {
  type EncounterExitStateEnvelope,
  leavesCorridorUnderBeams,
  lightsEveryGuide,
  type PlacedHazard,
  placeBeams,
  placeWalls,
} from './EncounterTransitionValidator';
import { selectEncounterVariants } from './EncounterVariants';
import {
  EMPTY_ENCOUNTER_VARIETY_HISTORY,
  type EncounterVarietyHistoryState,
  type EncounterVarietyPolicy,
  type EncounterVarietySelection,
  PROTOTYPE_ENCOUNTER_VARIETY_POLICY,
  recordAcceptedEncounterForVariety,
  selectPatternsForVariety,
} from './EncounterVarietyPolicy';
import { PROTOTYPE_PATTERN_REACHABILITY_CONTEXT } from './FlightReachability';
import type { HazardPattern } from './HazardPattern';
import type { PatternValidationConstraints } from './PatternValidator';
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
  /** Beams of admitted encounters that have not gone out yet; they outlast the encounter itself. */
  readonly beams: ReadonlyArray<PlacedHazard>;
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
}

/** The high phase asks for all the hard limits allow. */
const READABILITY_LIMITS: Readonly<Record<PacingIntensity, Readonly<EncounterReadabilityLimits>>> =
  Object.freeze({
    breather: Object.freeze({
      maximumActivePressureCost: 0,
      maximumActiveReadabilityCost: 0,
      maximumConcurrentWarnings: 0,
      maximumConcurrentLethalWindows: 0,
    }),
    low: Object.freeze({
      maximumActivePressureCost: 2,
      maximumActiveReadabilityCost: 3,
      maximumConcurrentWarnings: 1,
      maximumConcurrentLethalWindows: 1,
    }),
    medium: Object.freeze({
      maximumActivePressureCost: 4,
      maximumActiveReadabilityCost: 5,
      maximumConcurrentWarnings: 2,
      maximumConcurrentLethalWindows: 2,
    }),
    high: PROTOTYPE_ENCOUNTER_READABILITY_BUDGET_CONFIG.hardLimits,
  });

const getNextPolicyBoundaryDistance = (
  difficulty: Readonly<DifficultySnapshot>,
  pacing: Readonly<PacingSnapshot>,
): number =>
  difficulty.nextTierStartDistance === null
    ? pacing.phaseEndDistance
    : Math.min(pacing.phaseEndDistance, difficulty.nextTierStartDistance);

export const createLiveEncounterPolicyState = (
  runDistance: number,
  baseFlightTuning: Readonly<FlightTuningValues>,
  config: Readonly<LiveEncounterPolicyConfig>,
): Readonly<LiveEncounterPolicyState> => {
  const difficulty = calculateDifficulty(runDistance, config.difficulty);
  return Object.freeze({
    beams: Object.freeze([]),
    flightTuning: scaleFlightTuningForDifficulty(baseFlightTuning, difficulty),
    difficulty,
    exitEnvelope: Object.freeze({
      runDistance,
      states: Object.freeze([PROTOTYPE_PATTERN_REACHABILITY_CONTEXT.flightState]),
    }),
    pacing: calculatePacing(runDistance, config.pacing),
    readability: EMPTY_ENCOUNTER_READABILITY_BUDGET_STATE,
    variety: EMPTY_ENCOUNTER_VARIETY_HISTORY,
  });
};

/** Advances only progression-derived snapshots and the existing normalized simulation-time budget. */
export const stepLiveEncounterPolicyState = (
  state: Readonly<LiveEncounterPolicyState>,
  runDistance: number,
  elapsedSeconds: number,
  config: Readonly<LiveEncounterPolicyConfig>,
): Readonly<LiveEncounterPolicyState> => {
  const { nextTierStartDistance } = state.difficulty;
  const difficulty =
    nextTierStartDistance !== null && runDistance >= nextTierStartDistance
      ? calculateDifficulty(runDistance, config.difficulty)
      : state.difficulty;
  const pacing =
    runDistance >= state.pacing.phaseEndDistance
      ? calculatePacing(runDistance, config.pacing)
      : state.pacing;
  const beams = state.beams.some(({ hitbox }) => hitbox.right <= runDistance)
    ? Object.freeze(state.beams.filter(({ hitbox }) => hitbox.right > runDistance))
    : state.beams;
  const readability = stepEncounterReadabilityBudget(state.readability, elapsedSeconds);

  if (
    difficulty === state.difficulty &&
    pacing === state.pacing &&
    beams === state.beams &&
    readability === state.readability
  ) {
    return state;
  }

  return Object.freeze({ ...state, beams, difficulty, pacing, readability });
};

/** Fewer fresh encounters than this, and a wave borrows from the ingredients it leaves out. */
const MINIMUM_WAVE_CHOICE = 2;

/**
 * Applies metadata policy before generator choice; authored catalog order remains unchanged. One
 * variant stands in for each family and fresh encounters that fit the ingredients of the wave go
 * first, at its climax those that combine both; everything else stays available behind them.
 */
export const selectLiveEncounterCandidates = (
  catalog: ReadonlyArray<Readonly<HazardPattern>>,
  patternStartDistance: number,
  state: Readonly<LiveEncounterPolicyState>,
  config: Readonly<LiveEncounterPolicyConfig>,
  generation: Readonly<RunGenerationState>,
): Readonly<LiveEncounterCandidateSelection> => {
  const difficulty = calculateDifficulty(patternStartDistance, config.difficulty);
  const pacing = calculatePacing(patternStartDistance, config.pacing);
  const difficultyEligible = filterPatternsForDifficulty(catalog, difficulty);
  const pacingEligible = filterPatternsForPacing(difficultyEligible, pacing, patternStartDistance);
  const variety = selectPatternsForVariety(
    selectEncounterVariants(pacingEligible, generation.prngState),
    state.variety,
    config.variety,
  );
  const ingredients = getWaveIngredients(generation.seed, patternStartDistance);
  const fitting = variety.fallbackUsed
    ? []
    : variety.candidateCatalog.filter((pattern) => fitsWaveIngredients(pattern, ingredients));
  const combined =
    pacing.intensity === 'high'
      ? fitting.filter((pattern) => combinesWaveIngredients(pattern, ingredients))
      : [];
  const wanted = combined.length > 0 ? combined : fitting;
  const themed = combined.length > 0 || fitting.length >= MINIMUM_WAVE_CHOICE;

  return Object.freeze({
    constraints: createDifficultyPatternValidationConstraints(difficulty),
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
      (patternStartDistance +
        entry.hitbox.left -
        PROTOTYPE_PLAYER_COLLISION_EXTENTS.right -
        runDistance) /
        scrollSpeed,
    );
    const collisionEnd =
      (patternStartDistance +
        entry.hitbox.right +
        PROTOTYPE_PLAYER_COLLISION_EXTENTS.left -
        runDistance) /
      scrollSpeed;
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
  config: Readonly<LiveEncounterPolicyConfig>,
): ReadonlyArray<Readonly<LiveEncounterReadabilityEvaluation>> =>
  Object.freeze(
    catalog.map((pattern) => {
      const reservation = createLiveEncounterReadabilityReservation(
        pattern,
        `${encounterSequence}:${pattern.id}:${patternStartDistance}`,
        patternStartDistance,
        runDistance,
        scrollSpeed,
      );
      // Pending content retains its applied speed, so these simulation-time windows
      // map to deterministic pacing distances. Include lead-in and phase crossings.
      const occupiedLimits = createReservationPacingLimits(
        reservation,
        runDistance,
        scrollSpeed,
        config,
      );
      const candidateLimits = READABILITY_LIMITS[pacing.intensity];
      const requestedLimits = intersectReadabilityLimits(candidateLimits, occupiedLimits);
      const decision = reserveEncounterReadabilityBudget(
        state.readability,
        { candidate: reservation, requestedLimits },
        config.readability,
      );
      return Object.freeze({
        decision,
        // What fits beside pending content under stricter limits also fits alone.
        intrinsicallyEligible:
          decision.status === 'reserved' ||
          reserveEncounterReadabilityBudget(
            EMPTY_ENCOUNTER_READABILITY_BUDGET_STATE,
            { candidate: reservation, requestedLimits: candidateLimits },
            config.readability,
          ).status === 'reserved',
        pattern,
      });
    }),
  );

/**
 * The candidates that may be admitted now. A beam closes its height across the whole screen, also
 * over encounters that know nothing of it, so all of them together have to leave the corridor one
 * encounter has to leave alone. Those whose coin line would lead through a beam only step in when
 * nothing else is left.
 */
export const selectAdmissibleEncounters = (
  evaluations: ReadonlyArray<Readonly<LiveEncounterReadabilityEvaluation>>,
  state: Readonly<LiveEncounterPolicyState>,
  pendingWalls: ReadonlyArray<PlacedHazard>,
  patternStartDistance: number,
  runDistance: number,
  scrollSpeed: number,
  constraints: Readonly<PatternValidationConstraints>,
): ReadonlyArray<Readonly<LiveEncounterReadabilityEvaluation>> => {
  const lit = new Set<Readonly<LiveEncounterReadabilityEvaluation>>();
  const admissible = evaluations.filter((evaluation) => {
    const { decision, intrinsicallyEligible, pattern } = evaluation;
    if (!intrinsicallyEligible || decision.status !== 'reserved') return false;
    const beams = [...state.beams, ...placeBeams(pattern, runDistance, scrollSpeed)];
    if (beams.length === 0) return true;
    if (lightsEveryGuide(beams, pattern, patternStartDistance)) lit.add(evaluation);
    return leavesCorridorUnderBeams(
      beams,
      [...pendingWalls, ...placeWalls(pattern, patternStartDistance)],
      constraints,
    );
  });
  const unlit = admissible.filter((evaluation) => !lit.has(evaluation));
  return unlit.length > 0 ? unlit : admissible;
};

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
  let limits = READABILITY_LIMITS[phase.intensity];
  while (phase.phaseEndDistance < endDistance) {
    phase = calculatePacing(phase.phaseEndDistance, config.pacing);
    limits = intersectReadabilityLimits(limits, READABILITY_LIMITS[phase.intensity]);
  }
  return limits;
};

/** Commits only the accepted candidate to variety, readability, and the next transition envelope. */
export const recordAcceptedLiveEncounter = (
  state: Readonly<LiveEncounterPolicyState>,
  pattern: Readonly<HazardPattern>,
  readability: Readonly<EncounterReadabilityBudgetDecision>,
  exitEnvelope: Readonly<EncounterExitStateEnvelope>,
  beams: ReadonlyArray<PlacedHazard>,
  config: Readonly<LiveEncounterPolicyConfig>,
): Readonly<LiveEncounterPolicyState> => {
  if (readability.status !== 'reserved') {
    throw new TypeError('Only a readability-reserved encounter may enter the live stream.');
  }

  return Object.freeze({
    ...state,
    beams: Object.freeze([...beams]),
    exitEnvelope,
    readability: readability.state,
    variety: recordAcceptedEncounterForVariety(state.variety, pattern, config.variety),
  });
};
