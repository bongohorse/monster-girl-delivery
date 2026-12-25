import type { FlightTuningValues } from '../config/FlightTuningConfig';
import {
  getHazardSweptHitbox,
  type HazardBehavior,
  isLaserHazardBehavior,
  isPlayerSeekingHazard,
  type LaserHazardBehavior,
} from '../hazards/HazardArchetype';
import {
  PROTOTYPE_PLAYER_COLLISION_EXTENTS,
  type PrototypePlayerCollisionExtents,
} from '../systems/HazardCollision';
import type { VerticalFlightState } from '../systems/VerticalFlightSimulation';
import {
  getReachableCenterRange,
  isAnyCorridorReachable,
  type VerticalCorridor,
} from './FlightReachability';
import type { HazardPattern, HazardPatternEntry } from './HazardPattern';
import { getSafeVerticalCorridors, type PatternValidationConstraints } from './PatternValidator';

const MAX_PROTOTYPE_EXIT_STATES = 64;

/** Correlated representative states at the point where the previous encounter releases the player. */
export interface EncounterExitStateEnvelope {
  readonly runDistance: number;
  readonly states: ReadonlyArray<Readonly<VerticalFlightState>>;
}

export interface EncounterTransitionContext {
  readonly exitEnvelope: Readonly<EncounterExitStateEnvelope>;
  readonly flightTuning: Readonly<FlightTuningValues>;
  readonly playerExtents: Readonly<PrototypePlayerCollisionExtents>;
  /** Positive logical run-distance units per simulation second. */
  readonly scrollSpeed: number;
}

interface EncounterEntryRequirement {
  readonly absoluteRunDistance: number;
  readonly safeCorridors: ReadonlyArray<Readonly<VerticalCorridor>>;
}

export type EncounterTransitionFailureReason =
  'non-positive-transition-window' | 'next-entry-unreachable-from-exit-envelope';

export interface EncounterTransitionValidationResult {
  /** Null when the encounter has no wall the courier has to line up for. */
  readonly availableTransitionTimeSeconds: number | null;
  readonly failureReason: EncounterTransitionFailureReason | null;
  readonly valid: boolean;
}

const assertNonNegativeFinite = (value: number, name: string): void => {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative finite number.`);
  }
};

/** Validates and snapshots a bounded, deterministic set of correlated exit states. */
export const createEncounterExitStateEnvelope = (
  envelope: Readonly<EncounterExitStateEnvelope>,
): Readonly<EncounterExitStateEnvelope> => {
  assertNonNegativeFinite(envelope.runDistance, 'Encounter exit runDistance');

  if (envelope.states.length === 0 || envelope.states.length > MAX_PROTOTYPE_EXIT_STATES) {
    throw new RangeError(
      `Encounter exit envelope must contain between 1 and ${MAX_PROTOTYPE_EXIT_STATES} states.`,
    );
  }

  const states = envelope.states.map((state) => {
    if (!Number.isFinite(state.positionY) || !Number.isFinite(state.velocityY)) {
      throw new RangeError('Encounter exit flight states must be finite.');
    }

    return Object.freeze({ positionY: state.positionY, velocityY: state.velocityY });
  });

  return Object.freeze({ runDistance: envelope.runDistance, states: Object.freeze(states) });
};

const getEntryRequirement = (
  pattern: Readonly<HazardPattern>,
  patternStartDistance: number,
  constraints: Readonly<PatternValidationConstraints>,
): Readonly<EncounterEntryRequirement> | null => {
  const relevant = pattern.entries
    .filter((entry) => !isPlayerSeekingHazard(entry))
    .map((entry) => ({ entry, swept: getHazardSweptHitbox(entry) }))
    .filter(
      ({ swept }) =>
        swept.bottom > constraints.playableTop && swept.top < constraints.playableBottom,
    );
  if (relevant.length === 0) return null;

  const localRunDistance = Math.min(...relevant.map(({ swept }) => swept.left));
  const absoluteRunDistance = patternStartDistance + localRunDistance;
  if (!Number.isFinite(absoluteRunDistance)) {
    throw new RangeError('Encounter entry run distance must remain finite.');
  }

  const atEntry = relevant
    .filter(({ swept }) => swept.left <= localRunDistance && swept.right > localRunDistance)
    .map(({ entry }) => entry);
  return {
    absoluteRunDistance,
    safeCorridors: getSafeVerticalCorridors(atEntry, constraints).filter(
      (corridor) => corridor.bottom - corridor.top >= constraints.minimumVerticalCorridor,
    ),
  };
};

const createResult = (
  availableTransitionTimeSeconds: number | null,
  failureReason: EncounterTransitionFailureReason | null,
): Readonly<EncounterTransitionValidationResult> =>
  Object.freeze({
    availableTransitionTimeSeconds,
    failureReason,
    valid: failureReason === null,
  });

/**
 * Checks the next encounter's first safe-corridor requirement against representative states from
 * the preceding encounter. This is deliberately a conservative prototype, not exhaustive
 * pathfinding; callers retain correlated position/velocity samples instead of combining unrelated
 * extrema. Pattern-local validity remains the responsibility of `validatePattern`.
 */
export const validateEncounterTransition = (
  pattern: Readonly<HazardPattern>,
  patternStartDistance: number,
  constraints: Readonly<PatternValidationConstraints>,
  context: Readonly<EncounterTransitionContext>,
): Readonly<EncounterTransitionValidationResult> => {
  assertNonNegativeFinite(patternStartDistance, 'Pattern start distance');
  if (!Number.isFinite(context.scrollSpeed) || context.scrollSpeed <= 0) {
    throw new RangeError('Encounter transition scrollSpeed must be a positive finite number.');
  }

  const { exitEnvelope, flightTuning, playerExtents } = context;
  const ceilingY = constraints.playableTop + playerExtents.top;
  const floorY = constraints.playableBottom - playerExtents.bottom;

  if (floorY < ceilingY) {
    throw new RangeError('Player collision extents must fit within the playable vertical band.');
  }

  for (const state of exitEnvelope.states) {
    if (state.positionY < ceilingY || state.positionY > floorY) {
      throw new RangeError('Encounter exit state position must remain within playable bounds.');
    }
  }

  const entryRequirement = getEntryRequirement(pattern, patternStartDistance, constraints);

  if (entryRequirement === null) return createResult(null, null);

  const transitionDistance = entryRequirement.absoluteRunDistance - exitEnvelope.runDistance;
  if (transitionDistance <= 0) return createResult(0, 'non-positive-transition-window');

  const availableReactionTimeSeconds = transitionDistance / context.scrollSpeed;
  const reachable = exitEnvelope.states.some((flightState) =>
    isAnyCorridorReachable(
      entryRequirement.safeCorridors,
      getReachableCenterRange(
        { ceilingY, floorY },
        { availableReactionTimeSeconds, flightState, flightTuning, playerExtents },
      ),
      playerExtents,
    ),
  );
  return createResult(
    availableReactionTimeSeconds,
    reachable ? null : 'next-entry-unreachable-from-exit-envelope',
  );
};

/** Geometry in absolute run distance: a pending hazard, or a beam as `placeBeams` puts it there. */
export type PlacedHazard = Readonly<Pick<HazardPatternEntry, 'behavior' | 'hitbox'>>;

const isScreenBeam = (behavior: Readonly<HazardBehavior>): behavior is LaserHazardBehavior =>
  isLaserHazardBehavior(behavior) &&
  behavior.orientation === 'horizontal' &&
  behavior.span === 'screen';

/**
 * A screen laser fires on its own clock and closes its height everywhere at once, so the wall it was
 * authored as is not where it meets the courier. In run distance its beam is a wall from the place
 * where she is when it lights up to the place where it goes out. Late in a run that lies inside one
 * of the next encounters.
 */
export const placeBeams = (
  pattern: Readonly<HazardPattern>,
  admissionDistance: number,
  scrollSpeed: number,
): ReadonlyArray<PlacedHazard> =>
  pattern.entries.flatMap(({ behavior, hitbox }) => {
    if (!isScreenBeam(behavior)) return [];
    const { activeSeconds, lockSeconds, warningSeconds } = behavior.lifecycle.durations;
    const lightsUp = admissionDistance + (warningSeconds + lockSeconds) * scrollSpeed;
    const goesOut = lightsUp + activeSeconds * scrollSpeed;
    return [
      Object.freeze({
        behavior,
        hitbox: Object.freeze({
          ...hitbox,
          left: lightsUp + PROTOTYPE_PLAYER_COLLISION_EXTENTS.right,
          right: goesOut - PROTOTYPE_PLAYER_COLLISION_EXTENTS.left,
        }),
      }),
    ];
  });

/** Moves the walls of an encounter to their absolute place; `placeBeams` places its beams. */
export const placeWalls = (
  pattern: Readonly<HazardPattern>,
  patternStartDistance: number,
): ReadonlyArray<PlacedHazard> =>
  pattern.entries.flatMap((entry) => {
    if (isPlayerSeekingHazard(entry) || isScreenBeam(entry.behavior)) return [];
    const { behavior, hitbox } = entry;
    return [
      {
        behavior,
        hitbox: {
          ...hitbox,
          left: patternStartDistance + hitbox.left,
          right: patternStartDistance + hitbox.right,
        },
      },
    ];
  });

/**
 * Whether everything the courier passes while a beam is on leaves the corridor a single encounter has
 * to leave as well. Hazards of several encounters count together here.
 */
export const leavesCorridorUnderBeams = (
  beams: ReadonlyArray<PlacedHazard>,
  walls: ReadonlyArray<PlacedHazard>,
  constraints: Readonly<PatternValidationConstraints>,
): boolean => {
  const place = (hazard: PlacedHazard) => {
    const { left, right } = getHazardSweptHitbox(hazard);
    return {
      from: left - PROTOTYPE_PLAYER_COLLISION_EXTENTS.right,
      hazard,
      to: right + PROTOTYPE_PLAYER_COLLISION_EXTENTS.left,
    };
  };
  const lit = beams.map(place);
  const passed = [...lit, ...walls.map(place)];
  // The way is tightest where another hazard begins.
  return passed.every(({ from }) => {
    const isPassed = (other: ReturnType<typeof place>): boolean =>
      other.from <= from && from < other.to;
    return (
      !lit.some(isPassed) ||
      getSafeVerticalCorridors(
        passed.filter(isPassed).map(({ hazard }) => hazard),
        constraints,
      ).some(({ bottom, top }) => bottom - top >= constraints.minimumVerticalCorridor)
    );
  });
};

/** Whether beams cross every safe coin line of an encounter just when the courier follows it. */
export const lightsEveryGuide = (
  beams: ReadonlyArray<PlacedHazard>,
  pattern: Readonly<HazardPattern>,
  patternStartDistance: number,
): boolean => {
  const { bottom, left, right, top } = PROTOTYPE_PLAYER_COLLISION_EXTENTS;
  const guides = (pattern.collectiblePaths ?? []).filter(({ intent }) => intent === 'safe-guide');
  return (
    guides.length > 0 &&
    guides.every(({ points }) =>
      points.some(({ runDistance, y }) =>
        beams.some(
          ({ hitbox }) =>
            hitbox.left - right < patternStartDistance + runDistance &&
            hitbox.right + left > patternStartDistance + runDistance &&
            hitbox.top < y + bottom &&
            hitbox.bottom > y - top,
        ),
      ),
    )
  );
};
