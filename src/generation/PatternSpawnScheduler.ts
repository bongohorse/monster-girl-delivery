import type { HazardBehavior } from '../hazards/HazardArchetype';
import type { LogicalHazard, LogicalHitbox } from '../systems/HazardCollision';
import {
  type EncounterTransitionContext,
  type EncounterTransitionValidationResult,
  validateEncounterTransition,
} from './EncounterTransitionValidator';
import type { PatternReachabilityContext } from './FlightReachability';
import type { HazardApproachTiming } from './HazardApproachTiming';
import type { HazardPattern, HazardPatternEntryType } from './HazardPattern';
import { generateNextPattern } from './PatternGenerator';
import {
  type PatternValidationConstraints,
  type PatternValidationIssue,
  PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS,
  validatePattern,
} from './PatternValidator';
import type { RunGenerationState } from './RunGenerationState';

/** PROTOTYPE retry bound. */
export const PROTOTYPE_MAX_PATTERN_CANDIDATE_ATTEMPTS = 8;

export interface PatternSpawnScheduleRequest {
  readonly catalog: ReadonlyArray<Readonly<HazardPattern>>;
  readonly constraints?: Readonly<PatternValidationConstraints>;
  /** Absolute logical run distance where the accepted pattern's local span begins. */
  readonly patternStartDistance: number;
  readonly reachability?: Readonly<PatternReachabilityContext>;
  readonly state: Readonly<RunGenerationState>;
  /** Where the courier comes from; without it only the encounter itself is checked. */
  readonly transition?: Readonly<EncounterTransitionContext>;
}

export interface LogicalHazardSpawnIdentityFields {
  readonly entryId: string;
  /** Authored entry position retained as a deterministic tie-breaker and diagnostic. */
  readonly patternEntryIndex: number;
  readonly patternId: string;
  /** Absolute leading-edge position in logical run-distance space. */
  readonly runDistance: number;
}

export interface LogicalHazardSpawnInstance
  extends LogicalHazard,
    LogicalHazardSpawnIdentityFields {
  /** Timing snapshot from the admission into a live stream; hand-placed hazards have none. */
  readonly approachTiming?: Readonly<HazardApproachTiming>;
  readonly behavior: Readonly<HazardBehavior>;
  readonly hitbox: Readonly<LogicalHitbox>;
  /** The realized encounter this hazard came from; its coins are placed from the same geometry. */
  readonly pattern?: Readonly<HazardPattern>;
  readonly patternStartDistance?: number;
  readonly type: HazardPatternEntryType;
}

const LOGICAL_HAZARD_SPAWN_IDENTITY_CACHE = new WeakMap<
  Readonly<LogicalHazardSpawnIdentityFields>,
  string
>();

const LOGICAL_HAZARD_IDENTITY_KEYS = [
  'patternId',
  'patternEntryIndex',
  'entryId',
  'runDistance',
] as const;

const canCacheLogicalHazardSpawnIdentity = (
  spawn: Readonly<LogicalHazardSpawnIdentityFields>,
): boolean => {
  if (!Object.isFrozen(spawn)) {
    return false;
  }

  return LOGICAL_HAZARD_IDENTITY_KEYS.every((key) => {
    const descriptor = Object.getOwnPropertyDescriptor(spawn, key);
    return (
      descriptor !== undefined &&
      'value' in descriptor &&
      descriptor.writable === false &&
      descriptor.configurable === false
    );
  });
};

/**
 * Stable serializable identity shared by logical runtime state and Phaser presentation.
 *
 * Authoritative spawns and collision adapters publish frozen own data properties, so their
 * composite string is cached by object identity after the first request. Mutable carriers and frozen
 * accessor-based fixtures deliberately bypass caching so changing logical values cannot expose a
 * stale identity.
 */
export const getLogicalHazardSpawnIdentity = (
  spawn: Readonly<LogicalHazardSpawnIdentityFields>,
): string => {
  const cached = LOGICAL_HAZARD_SPAWN_IDENTITY_CACHE.get(spawn);
  if (cached !== undefined) {
    return cached;
  }

  const identity = `${spawn.patternId}:${spawn.patternEntryIndex}:${spawn.entryId}:${spawn.runDistance}`;
  if (canCacheLogicalHazardSpawnIdentity(spawn)) {
    LOGICAL_HAZARD_SPAWN_IDENTITY_CACHE.set(spawn, identity);
  }
  return identity;
};

export interface RejectedPatternCandidate {
  readonly issues: ReadonlyArray<Readonly<PatternValidationIssue>>;
  readonly patternId: string;
  readonly transitionValidation: Readonly<EncounterTransitionValidationResult> | null;
}

interface PatternSpawnScheduleBase {
  readonly rejections: ReadonlyArray<Readonly<RejectedPatternCandidate>>;
  /** State after every attempted candidate has consumed exactly one PRNG step. */
  readonly state: Readonly<RunGenerationState>;
}

export interface AcceptedPatternSpawnSchedule extends PatternSpawnScheduleBase {
  readonly transitionValidation: Readonly<EncounterTransitionValidationResult> | null;
  readonly nextPatternStartDistance: number;
  readonly patternId: string;
  readonly spawns: ReadonlyArray<Readonly<LogicalHazardSpawnInstance>>;
  readonly status: 'accepted';
}

export interface ExhaustedPatternSpawnSchedule extends PatternSpawnScheduleBase {
  readonly status: 'exhausted';
}

export type PatternSpawnSchedule =
  Readonly<AcceptedPatternSpawnSchedule> | Readonly<ExhaustedPatternSpawnSchedule>;

const mapPatternToAbsoluteSpawns = (
  pattern: Readonly<HazardPattern>,
  patternStartDistance: number,
): ReadonlyArray<Readonly<LogicalHazardSpawnInstance>> =>
  Object.freeze(
    pattern.entries
      .map((entry, patternEntryIndex) => {
        const left = patternStartDistance + entry.hitbox.left;
        const right = patternStartDistance + entry.hitbox.right;

        if (!Number.isFinite(left) || !Number.isFinite(right)) {
          throw new RangeError('Mapped hazard run distances must remain finite.');
        }

        const spawn = Object.freeze({
          behavior: entry.behavior,
          entryId: entry.id,
          hitbox: Object.freeze({
            left,
            right,
            top: entry.hitbox.top,
            bottom: entry.hitbox.bottom,
          }),
          pattern,
          patternEntryIndex,
          patternId: pattern.id,
          patternStartDistance,
          runDistance: left,
          type: entry.type,
        });
        // Generation is the cold ownership boundary; prewarm the identity so runtime consumers only
        // pay the WeakMap lookup for long-lived authoritative spawns.
        getLogicalHazardSpawnIdentity(spawn);
        return spawn;
      })
      .sort(
        (first, second) =>
          first.runDistance - second.runDistance ||
          first.hitbox.right - second.hitbox.right ||
          first.patternEntryIndex - second.patternEntryIndex,
      ),
  );

/**
 * Selects candidates until one passes fairness validation or the retry policy is exhausted.
 * Rejections and acceptance each consume one generator step; only accepted entries become spawns.
 */
export const scheduleNextPattern = (
  request: Readonly<PatternSpawnScheduleRequest>,
): Readonly<PatternSpawnSchedule> => {
  const constraints = request.constraints ?? PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS;
  if (!Number.isFinite(request.patternStartDistance) || request.patternStartDistance < 0) {
    throw new RangeError('patternStartDistance must be a non-negative finite number.');
  }

  let state = request.state;
  const rejections: Array<Readonly<RejectedPatternCandidate>> = [];

  for (let attempt = 0; attempt < PROTOTYPE_MAX_PATTERN_CANDIDATE_ATTEMPTS; attempt += 1) {
    const candidate = generateNextPattern(state, request.catalog);
    state = candidate.state;
    const validation = validatePattern(candidate.pattern, constraints, request.reachability);

    if (!validation.valid) {
      rejections.push(
        Object.freeze({
          issues: validation.issues,
          patternId: candidate.pattern.id,
          transitionValidation: null,
        }),
      );
      continue;
    }

    let transitionValidation: Readonly<EncounterTransitionValidationResult> | null = null;
    if (request.transition !== undefined) {
      transitionValidation = validateEncounterTransition(
        candidate.pattern,
        request.patternStartDistance,
        constraints,
        request.transition,
      );

      if (!transitionValidation.valid) {
        rejections.push(
          Object.freeze({
            issues: Object.freeze([]),
            patternId: candidate.pattern.id,
            transitionValidation,
          }),
        );
        continue;
      }
    }

    const nextPatternStartDistance = request.patternStartDistance + candidate.pattern.runLength;

    if (!Number.isFinite(nextPatternStartDistance)) {
      throw new RangeError('Next pattern start distance must remain finite.');
    }

    return Object.freeze({
      status: 'accepted',
      transitionValidation,
      patternId: candidate.pattern.id,
      nextPatternStartDistance,
      rejections: Object.freeze(rejections),
      spawns: mapPatternToAbsoluteSpawns(candidate.pattern, request.patternStartDistance),
      state,
    });
  }

  return Object.freeze({
    status: 'exhausted',
    rejections: Object.freeze(rejections),
    state,
  });
};
