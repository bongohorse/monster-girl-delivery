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
import { getHazardSweptHitbox, isTelegraphedHazardBehavior } from '../hazards/HazardArchetype';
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
import {
  stepVerticalFlight,
  type VerticalFlightBounds,
  type VerticalFlightState,
} from '../systems/VerticalFlightSimulation';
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
  leavesCorridorUnderBeams,
  lightsEveryGuide,
  type PlacedHazard,
  placeBeams,
  placeWalls,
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
  /** Beams of admitted encounters that have not gone out yet; they outlast the encounter itself. */
  readonly beams: ReadonlyArray<PlacedHazard>;
  readonly difficulty: Readonly<DifficultySnapshot>;
  readonly flightTuning: Readonly<FlightTuningValues>;
  readonly exitEnvelope: Readonly<EncounterExitStateEnvelope>;
  readonly pacing: Readonly<PacingSnapshot>;
  readonly readability: Readonly<EncounterReadabilityBudgetState>;
  readonly variety: Readonly<EncounterVarietyHistoryState>;
}

type LiveEncounterReachability = Omit<PatternReachabilityContext, 'availableReactionTimeSeconds'>;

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
  reachability: Readonly<LiveEncounterReachability>,
  config: Readonly<LiveEncounterPolicyConfig> = PROTOTYPE_LIVE_ENCOUNTER_POLICY_CONFIG,
): Readonly<LiveEncounterPolicyState> =>
  Object.freeze({
    beams: Object.freeze([]),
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
  const beams = state.beams.some(({ hitbox }) => hitbox.right <= runDistance)
    ? Object.freeze(state.beams.filter(({ hitbox }) => hitbox.right > runDistance))
    : state.beams;
  const readability = stepEncounterReadabilityBudget(
    state.readability,
    elapsedSeconds,
    config.readability,
  );

  if (
    difficulty.tierIndex === state.difficulty.tierIndex &&
    difficulty.runDistance === state.difficulty.runDistance &&
    pacing.runDistance === state.pacing.runDistance &&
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
            createEncounterReadabilityBudgetState([], config.readability),
            { candidate: reservation, requestedLimits: candidateLimits },
            config.readability,
          ).status === 'reserved',
        pattern,
        reservation,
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
  playerExtents: Readonly<PrototypePlayerCollisionExtents>,
  constraints: Readonly<PatternValidationConstraints>,
): ReadonlyArray<Readonly<LiveEncounterReadabilityEvaluation>> => {
  const lit = new Set<Readonly<LiveEncounterReadabilityEvaluation>>();
  const admissible = evaluations.filter((evaluation) => {
    const { decision, intrinsicallyEligible, pattern } = evaluation;
    if (!intrinsicallyEligible || decision.status !== 'reserved') return false;
    const beams = [...state.beams, ...placeBeams(pattern, runDistance, scrollSpeed, playerExtents)];
    if (beams.length === 0) return true;
    if (lightsEveryGuide(beams, pattern, patternStartDistance, playerExtents)) lit.add(evaluation);
    return leavesCorridorUnderBeams(
      beams,
      [...pendingWalls, ...placeWalls(pattern, patternStartDistance)],
      constraints,
      playerExtents,
    );
  });
  const unlit = admissible.filter((evaluation) => !lit.has(evaluation));
  return unlit.length > 0 ? unlit : admissible;
};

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

/** A hazard as the pilot meets it: a closed height for a stretch of time. */
interface FlightWall {
  readonly bottom: number;
  readonly endSeconds: number;
  readonly startSeconds: number;
  readonly top: number;
}

const createFlightWalls = (
  hazards: ReadonlyArray<PlacedHazard>,
  fromDistance: number,
  scrollSpeed: number,
  playerExtents: Readonly<PrototypePlayerCollisionExtents>,
): ReadonlyArray<FlightWall> =>
  hazards.map((hazard) => {
    const { bottom, left, right, top } = getHazardSweptHitbox(hazard);
    return {
      bottom,
      endSeconds: (right + playerExtents.left - fromDistance) / scrollSpeed,
      startSeconds: (left - playerExtents.right - fromDistance) / scrollSpeed,
      top,
    };
  });

interface FlightRules {
  readonly bounds: Readonly<VerticalFlightBounds>;
  readonly flightTuning: Readonly<FlightTuningValues>;
  readonly playerExtents: Readonly<PrototypePlayerCollisionExtents>;
}

const createFlightRules = (
  { playableBottom, playableTop }: Readonly<PatternValidationConstraints>,
  { flightTuning, playerExtents }: Readonly<Omit<FlightRules, 'bounds'>>,
): Readonly<FlightRules> => ({
  bounds: {
    ceilingY: playableTop + playerExtents.top,
    floorY: playableBottom - playerExtents.bottom,
  },
  flightTuning,
  playerExtents,
});

/** Checks one stretch of held or released thrust against every wall, turning points included. */
const clearsWalls = (
  initial: Readonly<VerticalFlightState>,
  startSeconds: number,
  endSeconds: number,
  thrust: boolean,
  walls: ReadonlyArray<FlightWall>,
  { bounds, flightTuning, playerExtents }: Readonly<FlightRules>,
): boolean => {
  const acceleration = flightTuning.gravity - (thrust ? flightTuning.thrust : 0);
  const initialVelocity = Math.min(
    flightTuning.maxFallVelocity,
    Math.max(-flightTuning.maxRiseVelocity, initial.velocityY),
  );
  const turningTime = startSeconds - initialVelocity / acceleration;
  return walls.every((wall) => {
    const from = Math.max(startSeconds, wall.startSeconds);
    const to = Math.min(endSeconds, wall.endSeconds);
    if (to <= from) return true;
    const times = [from, to];
    if (turningTime > from && turningTime < to) times.push(turningTime);
    const positions = times.map(
      (time) =>
        stepVerticalFlight(initial, time - startSeconds, thrust, flightTuning, bounds).positionY,
    );
    return (
      Math.max(...positions) + playerExtents.bottom <= wall.top ||
      Math.min(...positions) - playerExtents.top >= wall.bottom
    );
  });
};

/** Where the courier can end up with thrust held or released all the way. */
const flyWithoutSwitch = (
  start: Readonly<VerticalFlightState>,
  startSeconds: number,
  endSeconds: number,
  walls: ReadonlyArray<FlightWall>,
  rules: Readonly<FlightRules>,
): ReadonlyArray<Readonly<VerticalFlightState>> =>
  [true, false]
    .filter((thrust) => clearsWalls(start, startSeconds, endSeconds, thrust, walls, rules))
    .map((thrust) =>
      stepVerticalFlight(
        start,
        endSeconds - startSeconds,
        thrust,
        rules.flightTuning,
        rules.bounds,
      ),
    );

/** Where she can end up with a single press or release, tried at evenly spread moments. */
const flyWithOneSwitch = (
  start: Readonly<VerticalFlightState>,
  seconds: number,
  walls: ReadonlyArray<FlightWall>,
  rules: Readonly<FlightRules>,
): ReadonlyArray<Readonly<VerticalFlightState>> => {
  const { bounds, flightTuning } = rules;
  const ends: Array<Readonly<VerticalFlightState>> = [];
  for (let index = 0; index <= 32; index += 1) {
    const switchSeconds = (seconds * index) / 32;
    for (const thrust of [true, false]) {
      if (!clearsWalls(start, 0, switchSeconds, thrust, walls, rules)) continue;
      const turned = stepVerticalFlight(start, switchSeconds, thrust, flightTuning, bounds);
      if (clearsWalls(turned, switchSeconds, seconds, !thrust, walls, rules)) {
        ends.push(
          stepVerticalFlight(turned, seconds - switchSeconds, !thrust, flightTuning, bounds),
        );
      }
    }
  }
  return ends;
};

/**
 * Flies the coin line of an encounter with short taps. Tunnels and zigzags have no way through with
 * a single switch, but the authored line shows one; it still has to survive every swept hazard.
 */
const flyAlongGuide = (
  start: Readonly<VerticalFlightState>,
  pattern: Readonly<HazardPattern>,
  offsetDistance: number,
  targetDistance: number,
  scrollSpeed: number,
  walls: ReadonlyArray<FlightWall>,
  rules: Readonly<FlightRules>,
  leadSeconds: number,
): Readonly<VerticalFlightState> | null => {
  const guide = pattern.collectiblePaths?.find(({ intent }) => intent === 'safe-guide')?.points;
  if (!guide?.length) return null;
  const flightSeconds = (targetDistance - offsetDistance) / scrollSpeed;
  let flight = start;
  let next = 0;
  for (let seconds = 0; seconds < flightSeconds; seconds += GUIDED_STEP_SECONDS) {
    const step = Math.min(GUIDED_STEP_SECONDS, flightSeconds - seconds);
    const ahead = offsetDistance + (seconds + leadSeconds) * scrollSpeed;
    while (next < guide.length - 1 && (guide[next]?.runDistance ?? 0) < ahead) next += 1;
    const target = guide[next]?.y ?? flight.positionY;
    const thrust = flight.positionY + flight.velocityY * GUIDED_DRIFT_SECONDS > target;
    if (!clearsWalls(flight, seconds, seconds + step, thrust, walls, rules)) {
      return null;
    }
    flight = stepVerticalFlight(flight, step, thrust, rules.flightTuning, rules.bounds);
  }
  return flight;
};

/**
 * Bounded one-switch trajectories, checked against every swept hazard slab and every beam that is on
 * during the encounter. Correlated samples must survive the accepted geometry; failure to find a
 * sample is fail-closed.
 */
export const deriveLiveEncounterExitEnvelope = (
  envelope: Readonly<EncounterExitStateEnvelope>,
  pattern: Readonly<HazardPattern>,
  patternStartDistance: number,
  scrollSpeed: number,
  reachability: Readonly<LiveEncounterReachability>,
  constraints: Readonly<PatternValidationConstraints>,
  beams: ReadonlyArray<PlacedHazard> = [],
): Readonly<EncounterExitStateEnvelope> | null => {
  const { playerExtents } = reachability;
  const rules = createFlightRules(constraints, reachability);
  const lastRight = Math.max(...pattern.entries.map((entry) => getHazardSweptHitbox(entry).right));
  const clearanceDistance = patternStartDistance + lastRight + playerExtents.left;
  const targetRunDistance = Math.max(patternStartDistance + pattern.runLength, clearanceDistance);
  const elapsedSeconds = (clearanceDistance - envelope.runDistance) / scrollSpeed;
  if (elapsedSeconds <= 0) return null;
  const targetSeconds = (targetRunDistance - envelope.runDistance) / scrollSpeed;
  const walls = createFlightWalls(
    [...placeWalls(pattern, patternStartDistance), ...beams],
    envelope.runDistance,
    scrollSpeed,
    playerExtents,
  );
  const states = envelope.states
    .flatMap((state) => flyWithOneSwitch(state, elapsedSeconds, walls, rules))
    .flatMap((exit) => flyWithoutSwitch(exit, elapsedSeconds, targetSeconds, walls, rules));
  if (states.length === 0) {
    for (const state of envelope.states) {
      for (const leadSeconds of GUIDED_LEAD_SECONDS) {
        const exit = flyAlongGuide(
          state,
          pattern,
          envelope.runDistance - patternStartDistance,
          targetRunDistance - patternStartDistance,
          scrollSpeed,
          walls,
          rules,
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
  reachability: Readonly<LiveEncounterReachability>,
  scrollSpeed: number,
): Readonly<EncounterTransitionContext> =>
  Object.freeze({
    exitEnvelope: state.exitEnvelope,
    flightTuning: reachability.flightTuning,
    playerExtents: reachability.playerExtents,
    scrollSpeed,
  });

/**
 * Rebase the historical exit through free recovery using the parameters that actually applied.
 * Nothing but a beam can stand in the way there; `null` when it leaves no way on.
 */
export const rebaseLiveEncounterExitEnvelope = (
  {
    beams,
    exitEnvelope,
    flightTuning,
  }: Readonly<Pick<LiveEncounterPolicyState, 'beams' | 'exitEnvelope' | 'flightTuning'>>,
  runDistance: number,
  scrollSpeed: number,
  { playerExtents }: Readonly<LiveEncounterReachability>,
  constraints: Readonly<PatternValidationConstraints>,
): Readonly<EncounterExitStateEnvelope> | null => {
  if (runDistance <= exitEnvelope.runDistance || scrollSpeed === 0) return exitEnvelope;
  const seconds = (runDistance - exitEnvelope.runDistance) / scrollSpeed;
  const rules = createFlightRules(constraints, { flightTuning, playerExtents });
  const walls = createFlightWalls(beams, exitEnvelope.runDistance, scrollSpeed, playerExtents);
  let states = exitEnvelope.states.flatMap((state) =>
    flyWithoutSwitch(state, 0, seconds, walls, rules),
  );
  if (states.length === 0) {
    states = exitEnvelope.states.flatMap((state) => flyWithOneSwitch(state, seconds, walls, rules));
  }
  if (states.length === 0) return null;
  return createEncounterExitStateEnvelope({
    runDistance,
    states: selectRepresentativeExitStates(states),
  });
};

/** Commits only the accepted candidate to variety, readability, and the next transition envelope. */
export const recordAcceptedLiveEncounter = (
  state: Readonly<LiveEncounterPolicyState>,
  pattern: Readonly<HazardPattern>,
  readability: Readonly<EncounterReadabilityBudgetDecision>,
  exitEnvelope: Readonly<EncounterExitStateEnvelope>,
  beams: ReadonlyArray<PlacedHazard>,
  config: Readonly<LiveEncounterPolicyConfig> = PROTOTYPE_LIVE_ENCOUNTER_POLICY_CONFIG,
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

export const scaleLiveEncounterRunMotion = (
  baseRunMotion: Readonly<RunMotionValues>,
  runDistance: number,
  config: Readonly<LiveEncounterPolicyConfig> = PROTOTYPE_LIVE_ENCOUNTER_POLICY_CONFIG,
): Readonly<RunMotionValues> =>
  scaleRunMotionForDifficulty(baseRunMotion, calculateDifficulty(runDistance, config.difficulty));
