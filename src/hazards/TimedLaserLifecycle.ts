import { assertPositiveFinite } from '../config/NumberChecks';
import { type LethalInterval, stepTimedPhases } from './TimedPhases';

export type TimedLaserPhase = 'off' | 'telegraph' | 'charge' | 'on' | 'recovery';

export interface TimedLaserLifecycleConfigDefinition {
  readonly chargeSeconds: number;
  readonly offSeconds: number;
  readonly onSeconds: number;
  readonly recoverySeconds: number;
  readonly telegraphSeconds: number;
}

export interface TimedLaserLifecycleConfig extends TimedLaserLifecycleConfigDefinition {
  /**
   * Compatibility projection for the existing encounter readability authority. OFF + TELEGRAPH are
   * represented as warning, CHARGE as lock, and ON as active. Laser simulation still owns the real
   * five-phase lifecycle including RECOVERY.
   */
  readonly durations: Readonly<{
    activeSeconds: number;
    lockSeconds: number;
    warningSeconds: number;
  }>;
}

export interface TimedLaserLifecycleState {
  /** A Laser fires once; afterwards it stays OFF. */
  readonly complete: boolean;
  readonly elapsedPhaseSeconds: number;
  readonly phase: TimedLaserPhase;
}

export interface TimedLaserLifecycleStep {
  readonly lethalInterval: Readonly<LethalInterval> | null;
  readonly state: Readonly<TimedLaserLifecycleState>;
}

const NEXT_PHASE = {
  off: 'telegraph',
  telegraph: 'charge',
  charge: 'on',
  on: 'recovery',
  recovery: null,
} as const;

export const createTimedLaserLifecycleConfig = ({
  chargeSeconds,
  offSeconds,
  onSeconds,
  recoverySeconds,
  telegraphSeconds,
}: Readonly<TimedLaserLifecycleConfigDefinition>): Readonly<TimedLaserLifecycleConfig> => {
  assertPositiveFinite(offSeconds, 'Timed Laser offSeconds');
  assertPositiveFinite(telegraphSeconds, 'Timed Laser telegraphSeconds');
  assertPositiveFinite(chargeSeconds, 'Timed Laser chargeSeconds');
  assertPositiveFinite(onSeconds, 'Timed Laser onSeconds');
  assertPositiveFinite(recoverySeconds, 'Timed Laser recoverySeconds');
  return Object.freeze({
    chargeSeconds,
    durations: Object.freeze({
      activeSeconds: onSeconds,
      lockSeconds: chargeSeconds,
      warningSeconds: offSeconds + telegraphSeconds,
    }),
    offSeconds,
    onSeconds,
    recoverySeconds,
    telegraphSeconds,
  });
};

export const PROTOTYPE_TIMED_LASER_CONFIG = createTimedLaserLifecycleConfig({
  chargeSeconds: 0.8,
  offSeconds: 0.5,
  onSeconds: 0.7,
  recoverySeconds: 0.4,
  telegraphSeconds: 1.2,
});

export const createTimedLaserLifecycleState = (): Readonly<TimedLaserLifecycleState> => ({
  complete: false,
  elapsedPhaseSeconds: 0,
  phase: 'off',
});

export const stepTimedLaserLifecycle = (
  state: Readonly<TimedLaserLifecycleState>,
  elapsedSeconds: number,
  config: Readonly<TimedLaserLifecycleConfigDefinition>,
): Readonly<TimedLaserLifecycleStep> => {
  if (elapsedSeconds === 0 || state.complete) {
    return { lethalInterval: null, state };
  }
  const { elapsedPhaseSeconds, lethalInterval, phase } = stepTimedPhases<TimedLaserPhase>(
    state,
    elapsedSeconds,
    (current) => config[`${current}Seconds` as const],
    NEXT_PHASE,
  );
  return {
    lethalInterval,
    state: { complete: phase === null, elapsedPhaseSeconds, phase: phase ?? 'off' },
  };
};
