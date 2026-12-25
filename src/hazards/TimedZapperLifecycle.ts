import { assertPositiveFinite } from '../config/NumberChecks';
import { type LethalInterval, stepTimedPhases } from './TimedPhases';

export type TimedZapperPhase = 'off' | 'charge' | 'on';

export interface TimedZapperLifecycleConfig {
  readonly chargeSeconds: number;
  readonly offSeconds: number;
  readonly onSeconds: number;
}

export interface TimedZapperLifecycleState {
  readonly elapsedPhaseSeconds: number;
  readonly phase: TimedZapperPhase;
}

export interface TimedZapperLifecycleStep {
  readonly lethalInterval: Readonly<LethalInterval> | null;
  readonly state: Readonly<TimedZapperLifecycleState>;
}

const NEXT_PHASE = { off: 'charge', charge: 'on', on: 'off' } as const;

export const createTimedZapperLifecycleConfig = (
  definition: Readonly<TimedZapperLifecycleConfig>,
): Readonly<TimedZapperLifecycleConfig> => {
  assertPositiveFinite(definition.offSeconds, 'Timed Zapper offSeconds');
  assertPositiveFinite(definition.chargeSeconds, 'Timed Zapper chargeSeconds');
  assertPositiveFinite(definition.onSeconds, 'Timed Zapper onSeconds');
  return Object.freeze({ ...definition });
};

export const PROTOTYPE_TIMED_ZAPPER_CONFIG = createTimedZapperLifecycleConfig({
  chargeSeconds: 1.2,
  offSeconds: 0.8,
  onSeconds: 1.2,
});

export const createTimedZapperLifecycleState = (): Readonly<TimedZapperLifecycleState> => ({
  elapsedPhaseSeconds: 0,
  phase: 'off',
});

/** A timed Zapper blinks OFF -> CHARGE -> ON for as long as it is on the course. */
export const stepTimedZapperLifecycle = (
  state: Readonly<TimedZapperLifecycleState>,
  elapsedSeconds: number,
  config: Readonly<TimedZapperLifecycleConfig>,
): Readonly<TimedZapperLifecycleStep> => {
  if (elapsedSeconds === 0) {
    return { lethalInterval: null, state };
  }
  const { elapsedPhaseSeconds, lethalInterval, phase } = stepTimedPhases<TimedZapperPhase>(
    state,
    elapsedSeconds,
    (current) => config[`${current}Seconds` as const],
    NEXT_PHASE,
  );
  return { lethalInterval, state: { elapsedPhaseSeconds, phase: phase ?? 'off' } };
};
