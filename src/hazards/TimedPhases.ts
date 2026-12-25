/** Lethal part of one simulation step, measured from its start; the end is not included. */
export interface LethalInterval {
  readonly endSeconds: number;
  /** True when the lethal phase ends here, not only the step. */
  readonly endsPhase: boolean;
  readonly startSeconds: number;
}

export interface TimedPhaseStep<Phase extends string> {
  readonly elapsedPhaseSeconds: number;
  /**
   * The ON part of this step. TimeService caps a step far below the safe phases between two ON
   * phases, so there is at most one.
   */
  readonly lethalInterval: Readonly<LethalInterval> | null;
  /** `null` once the last phase is over. */
  readonly phase: Phase | null;
}

const BOUNDARY_EPSILON_SECONDS = 1e-12;

export const assertPositiveSeconds = (seconds: number, name: string): void => {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    throw new RangeError(`${name} must be a positive finite number.`);
  }
};

/**
 * Advances a hazard through its timed phases, only from normalized gameplay delta. Overflow carries
 * across every crossed boundary, and collision gets the exact ON slice, independent of the frame
 * rate. Presentation merely reads the result.
 */
export const stepTimedPhases = <Phase extends string>(
  state: Readonly<{ elapsedPhaseSeconds: number; phase: Phase }>,
  elapsedSeconds: number,
  getPhaseSeconds: (phase: Phase) => number,
  nextPhase: Readonly<Record<Phase, Phase | null>>,
): Readonly<TimedPhaseStep<Phase>> => {
  let { elapsedPhaseSeconds } = state;
  let phase: Phase | null = state.phase;
  let lethalInterval: LethalInterval | null = null;
  let cursorSeconds = 0;
  let remainingSeconds = elapsedSeconds;

  while (phase !== null && remainingSeconds > 0) {
    const availableSeconds = getPhaseSeconds(phase) - elapsedPhaseSeconds;
    const endsPhase = remainingSeconds + BOUNDARY_EPSILON_SECONDS >= availableSeconds;
    const consumedSeconds = endsPhase
      ? Math.min(availableSeconds, remainingSeconds)
      : remainingSeconds;
    if (phase === 'on' && consumedSeconds > 0) {
      lethalInterval = {
        startSeconds: cursorSeconds,
        endSeconds: cursorSeconds + consumedSeconds,
        endsPhase,
      };
    }

    cursorSeconds += consumedSeconds;
    remainingSeconds -= consumedSeconds;
    if (remainingSeconds <= BOUNDARY_EPSILON_SECONDS) {
      remainingSeconds = 0;
    }
    elapsedPhaseSeconds = endsPhase ? 0 : elapsedPhaseSeconds + consumedSeconds;
    if (endsPhase) {
      phase = nextPhase[phase];
    }
  }
  return { elapsedPhaseSeconds, lethalInterval, phase };
};
