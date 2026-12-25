import { assertPositiveFinite } from '../config/NumberChecks';
import type { LethalInterval } from './TimedPhases';

export type TelegraphedHazardPhase = 'warning' | 'lock' | 'active' | 'expired';

export interface TelegraphedHazardPhaseDurations {
  readonly activeSeconds: number;
  readonly lockSeconds: number;
  readonly warningSeconds: number;
}

/** Logical target-relative warning bounds; presentation decides how to draw them. */
export interface TelegraphedHazardWarningGeometry {
  readonly bottomOffset: number;
  readonly leftOffset: number;
  readonly rightOffset: number;
  readonly topOffset: number;
}

export interface TelegraphedHazardLifecycleConfig {
  readonly durations: Readonly<TelegraphedHazardPhaseDurations>;
  readonly warningGeometry: Readonly<TelegraphedHazardWarningGeometry>;
}

/** Minimal logical player/target information sampled during warning and frozen at lock. */
export interface TelegraphedHazardTarget {
  readonly positionY: number;
  readonly runDistance: number;
}

/** Resolves the logical target at an exact delta offset from the start of the current step. */
export type TelegraphedHazardTargetResolver = (
  deltaTimeSeconds: number,
) => Readonly<TelegraphedHazardTarget>;

export interface TelegraphedHazardLifecycleState {
  readonly elapsedPhaseSeconds: number;
  /** Latest observation while warning; remains unchanged after lock. */
  readonly latestObservedTarget: Readonly<TelegraphedHazardTarget>;
  /** Explicit frozen target from the warning → lock boundary. */
  readonly lockedTarget: Readonly<TelegraphedHazardTarget> | null;
  readonly phase: TelegraphedHazardPhase;
}

export interface TelegraphedHazardLifecycleStep {
  /** Lethal part of the step. */
  readonly activeInterval: Readonly<LethalInterval> | null;
  readonly state: Readonly<TelegraphedHazardLifecycleState>;
}

const PHASE_AFTER: Readonly<
  Record<Exclude<TelegraphedHazardPhase, 'expired'>, Exclude<TelegraphedHazardPhase, 'warning'>>
> = Object.freeze({
  warning: 'lock',
  lock: 'active',
  active: 'expired',
});

const assertValidWarningGeometry = (geometry: Readonly<TelegraphedHazardWarningGeometry>): void => {
  if (
    !Number.isFinite(geometry.leftOffset) ||
    !Number.isFinite(geometry.rightOffset) ||
    !Number.isFinite(geometry.topOffset) ||
    !Number.isFinite(geometry.bottomOffset)
  ) {
    throw new RangeError('Telegraphed hazard warning offsets must be finite.');
  }

  if (geometry.rightOffset <= geometry.leftOffset || geometry.bottomOffset <= geometry.topOffset) {
    throw new RangeError(
      'Telegraphed hazard warning geometry must have positive width and height.',
    );
  }
};

/** Validates and snapshots authorable logical lifecycle tuning. */
export const createTelegraphedHazardLifecycleConfig = (
  definition: Readonly<TelegraphedHazardLifecycleConfig>,
): Readonly<TelegraphedHazardLifecycleConfig> => {
  assertPositiveFinite(definition.durations.warningSeconds, 'Hazard warningSeconds');
  assertPositiveFinite(definition.durations.lockSeconds, 'Hazard lockSeconds');
  assertPositiveFinite(definition.durations.activeSeconds, 'Hazard activeSeconds');
  assertValidWarningGeometry(definition.warningGeometry);

  return Object.freeze({
    durations: Object.freeze({ ...definition.durations }),
    warningGeometry: Object.freeze({ ...definition.warningGeometry }),
  });
};

const snapshotTarget = (
  target: Readonly<TelegraphedHazardTarget>,
): Readonly<TelegraphedHazardTarget> => Object.freeze({ ...target });

/** Creates the required safe warning phase. There is no constructor path directly to lethal state. */
export const createTelegraphedHazardLifecycle = (
  initialTarget: Readonly<TelegraphedHazardTarget>,
): Readonly<TelegraphedHazardLifecycleState> =>
  Object.freeze({
    elapsedPhaseSeconds: 0,
    latestObservedTarget: snapshotTarget(initialTarget),
    lockedTarget: null,
    phase: 'warning',
  });

/**
 * Advances from delta already normalized by TimeService. No Phaser Clock, callback, or wall clock
 * owns gameplay timing. Overflow carries into the next phase for frame-rate-independent timing,
 * while the one-transition limit keeps warning, lock, and active observable for at least one update
 * instead of a large frame skipping multiple phases.
 */
export const stepTelegraphedHazardLifecycle = (
  state: Readonly<TelegraphedHazardLifecycleState>,
  elapsedSeconds: number,
  { durations }: Readonly<TelegraphedHazardLifecycleConfig>,
  resolveTargetAtDelta: TelegraphedHazardTargetResolver,
): Readonly<TelegraphedHazardLifecycleStep> => {
  const { phase } = state;
  if (elapsedSeconds === 0 || phase === 'expired') {
    return { activeInterval: null, state };
  }

  const duration = durations[`${phase}Seconds` as const];
  const elapsedPhaseSeconds = state.elapsedPhaseSeconds + elapsedSeconds;

  if (elapsedPhaseSeconds < duration) {
    return {
      activeInterval:
        phase === 'active'
          ? { startSeconds: 0, endSeconds: elapsedSeconds, endsPhase: false }
          : null,
      state: Object.freeze({
        ...state,
        elapsedPhaseSeconds,
        latestObservedTarget:
          phase === 'warning'
            ? snapshotTarget(resolveTargetAtDelta(elapsedSeconds))
            : state.latestObservedTarget,
      }),
    };
  }

  const timeToBoundary = Math.max(
    0,
    Math.min(elapsedSeconds, duration - state.elapsedPhaseSeconds),
  );
  const lockedTarget =
    phase === 'warning' ? snapshotTarget(resolveTargetAtDelta(timeToBoundary)) : state.lockedTarget;
  const nextPhase = PHASE_AFTER[phase];
  let activeInterval: Readonly<LethalInterval> | null = null;
  if (phase === 'lock' && elapsedSeconds > timeToBoundary) {
    activeInterval = { startSeconds: timeToBoundary, endSeconds: elapsedSeconds, endsPhase: false };
  } else if (phase === 'active' && timeToBoundary > 0) {
    activeInterval = { startSeconds: 0, endSeconds: timeToBoundary, endsPhase: true };
  }

  return {
    activeInterval,
    state: Object.freeze({
      elapsedPhaseSeconds: nextPhase === 'expired' ? 0 : elapsedPhaseSeconds - duration,
      latestObservedTarget: lockedTarget ?? state.latestObservedTarget,
      lockedTarget,
      phase: nextPhase,
    }),
  };
};
