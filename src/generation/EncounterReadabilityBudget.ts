import type { HazardPattern } from './HazardPattern';

export interface EncounterReadabilityLimits {
  readonly maximumActivePressureCost: number;
  readonly maximumActiveReadabilityCost: number;
  readonly maximumConcurrentLethalWindows: number;
  readonly maximumConcurrentWarnings: number;
}

export interface EncounterReadabilityBudgetConfig {
  readonly hardLimits: Readonly<EncounterReadabilityLimits>;
  readonly maximumTrackedEncounters: number;
}

/** Relative simulation-time interval using [start, end) edge semantics. */
export interface EncounterReadabilityWindow {
  readonly endSeconds: number;
  readonly startSeconds: number;
}

export interface EncounterReadabilityTiming {
  /** Entire interval during which the encounter contributes its profile costs. */
  readonly activeWindow: Readonly<EncounterReadabilityWindow>;
  readonly lethalWindows: ReadonlyArray<Readonly<EncounterReadabilityWindow>>;
  readonly warningWindows: ReadonlyArray<Readonly<EncounterReadabilityWindow>>;
}

export interface EncounterReadabilityReservation extends EncounterReadabilityTiming {
  /** Stable identity for this scheduled occurrence, distinct from reusable pattern identity. */
  readonly encounterId: string;
  readonly patternId: string;
  readonly pressureCost: number;
  readonly readabilityCost: number;
}

export interface EncounterReadabilityBudgetState {
  readonly reservations: ReadonlyArray<Readonly<EncounterReadabilityReservation>>;
}

export interface EncounterReadabilityBudgetRequest {
  readonly candidate: Readonly<EncounterReadabilityReservation>;
  /** Optional pressure request; hard limits remain an upper bound. Zero supports breathers. */
  readonly requestedLimits?: Readonly<EncounterReadabilityLimits>;
}

export type EncounterReadabilityBudgetIssueCode =
  | 'active-pressure-budget-exceeded'
  | 'active-readability-budget-exceeded'
  | 'warning-concurrency-exceeded'
  | 'lethal-concurrency-exceeded'
  | 'tracked-encounter-capacity-exceeded';

export interface EncounterReadabilityBudgetIssue {
  readonly actual: number;
  readonly atSeconds: number;
  readonly code: EncounterReadabilityBudgetIssueCode;
  readonly limit: number;
}

export interface EncounterReadabilityMetricUsage {
  readonly actual: number;
  readonly atSeconds: number;
  readonly limit: number;
}

export interface EncounterReadabilityUsage {
  readonly activePressureCost: Readonly<EncounterReadabilityMetricUsage>;
  readonly activeReadabilityCost: Readonly<EncounterReadabilityMetricUsage>;
  readonly concurrentLethalWindows: Readonly<EncounterReadabilityMetricUsage>;
  readonly concurrentWarnings: Readonly<EncounterReadabilityMetricUsage>;
}

export interface EncounterReadabilityBudgetDecision {
  readonly effectiveLimits: Readonly<EncounterReadabilityLimits>;
  readonly issues: ReadonlyArray<Readonly<EncounterReadabilityBudgetIssue>>;
  /** Accepted decisions contain the new reservation; deferred decisions retain the input state. */
  readonly state: Readonly<EncounterReadabilityBudgetState>;
  readonly status: 'reserved' | 'deferred';
  readonly usage: Readonly<EncounterReadabilityUsage>;
}

export const PROTOTYPE_ENCOUNTER_READABILITY_BUDGET_CONFIG: Readonly<EncounterReadabilityBudgetConfig> =
  Object.freeze({
    hardLimits: Object.freeze({
      maximumActivePressureCost: 6,
      maximumActiveReadabilityCost: 6,
      maximumConcurrentWarnings: 2,
      maximumConcurrentLethalWindows: 2,
    }),
    maximumTrackedEncounters: 32,
  });

export const EMPTY_ENCOUNTER_READABILITY_BUDGET_STATE: Readonly<EncounterReadabilityBudgetState> =
  Object.freeze({ reservations: Object.freeze([]) });

/** Difficulty or pacing requests are intersected with the hard limits, so they cannot relax them. */
export const intersectReadabilityLimits = (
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

/** Joins the costs of a pattern with the time it occupies. */
export const createEncounterReadabilityCandidate = (
  pattern: Readonly<HazardPattern>,
  encounterId: string,
  timing: Readonly<EncounterReadabilityTiming>,
): Readonly<EncounterReadabilityReservation> =>
  Object.freeze({
    ...timing,
    encounterId,
    patternId: pattern.id,
    pressureCost: pattern.profile.pressureCost,
    readabilityCost: pattern.profile.readabilityCost,
  });

interface WeightedWindow {
  readonly value: number;
  readonly window: Readonly<EncounterReadabilityWindow>;
}

const calculatePeakUsage = (
  weightedWindows: ReadonlyArray<Readonly<WeightedWindow>>,
  limit: number,
): Readonly<EncounterReadabilityMetricUsage> => {
  const startTimes = [...new Set(weightedWindows.map(({ window }) => window.startSeconds))].sort(
    (first, second) => first - second,
  );
  let actual = 0;
  let atSeconds = 0;

  for (const startSeconds of startTimes) {
    const usage = weightedWindows.reduce(
      (sum, item) =>
        item.window.startSeconds <= startSeconds && startSeconds < item.window.endSeconds
          ? sum + item.value
          : sum,
      0,
    );
    if (usage > actual) {
      actual = usage;
      atSeconds = startSeconds;
    }
  }

  return Object.freeze({ actual, atSeconds, limit });
};

const calculateUsage = (
  reservations: ReadonlyArray<Readonly<EncounterReadabilityReservation>>,
  limits: Readonly<EncounterReadabilityLimits>,
): Readonly<EncounterReadabilityUsage> => {
  const countWindows = (kind: 'lethalWindows' | 'warningWindows') =>
    reservations.flatMap((reservation) =>
      reservation[kind].map((window) => ({ value: 1, window })),
    );

  return Object.freeze({
    activePressureCost: calculatePeakUsage(
      reservations.map(({ activeWindow, pressureCost }) => ({
        value: pressureCost,
        window: activeWindow,
      })),
      limits.maximumActivePressureCost,
    ),
    activeReadabilityCost: calculatePeakUsage(
      reservations.map(({ activeWindow, readabilityCost }) => ({
        value: readabilityCost,
        window: activeWindow,
      })),
      limits.maximumActiveReadabilityCost,
    ),
    concurrentWarnings: calculatePeakUsage(
      countWindows('warningWindows'),
      limits.maximumConcurrentWarnings,
    ),
    concurrentLethalWindows: calculatePeakUsage(
      countWindows('lethalWindows'),
      limits.maximumConcurrentLethalWindows,
    ),
  });
};

const createIssue = (
  code: EncounterReadabilityBudgetIssueCode,
  usage: Readonly<EncounterReadabilityMetricUsage>,
): Readonly<EncounterReadabilityBudgetIssue> => Object.freeze({ code, ...usage });

/** Reserves one candidate only when its complete pending/active schedule stays within every limit. */
export const reserveEncounterReadabilityBudget = (
  state: Readonly<EncounterReadabilityBudgetState>,
  request: Readonly<EncounterReadabilityBudgetRequest>,
  config: Readonly<EncounterReadabilityBudgetConfig> = PROTOTYPE_ENCOUNTER_READABILITY_BUDGET_CONFIG,
): Readonly<EncounterReadabilityBudgetDecision> => {
  const { candidate, requestedLimits = config.hardLimits } = request;
  if (state.reservations.some(({ encounterId }) => encounterId === candidate.encounterId)) {
    throw new TypeError(
      `Readability reservation encounterId already exists: ${candidate.encounterId}`,
    );
  }

  const effectiveLimits = intersectReadabilityLimits(requestedLimits, config.hardLimits);
  const reservations = Object.freeze([...state.reservations, candidate]);
  const usage = calculateUsage(reservations, effectiveLimits);
  const issues: Array<Readonly<EncounterReadabilityBudgetIssue>> = [];

  if (usage.activePressureCost.actual > usage.activePressureCost.limit) {
    issues.push(createIssue('active-pressure-budget-exceeded', usage.activePressureCost));
  }
  if (usage.activeReadabilityCost.actual > usage.activeReadabilityCost.limit) {
    issues.push(createIssue('active-readability-budget-exceeded', usage.activeReadabilityCost));
  }
  if (usage.concurrentWarnings.actual > usage.concurrentWarnings.limit) {
    issues.push(createIssue('warning-concurrency-exceeded', usage.concurrentWarnings));
  }
  if (usage.concurrentLethalWindows.actual > usage.concurrentLethalWindows.limit) {
    issues.push(createIssue('lethal-concurrency-exceeded', usage.concurrentLethalWindows));
  }
  if (reservations.length > config.maximumTrackedEncounters) {
    issues.push(
      Object.freeze({
        actual: reservations.length,
        atSeconds: candidate.activeWindow.startSeconds,
        code: 'tracked-encounter-capacity-exceeded',
        limit: config.maximumTrackedEncounters,
      }),
    );
  }

  const deferred = issues.length > 0;
  return Object.freeze({
    effectiveLimits,
    issues: Object.freeze(issues),
    state: deferred ? state : Object.freeze({ reservations }),
    status: deferred ? 'deferred' : 'reserved',
    usage,
  });
};

const shiftWindow = (
  window: Readonly<EncounterReadabilityWindow>,
  elapsedSeconds: number,
): Readonly<EncounterReadabilityWindow> | null => {
  if (window.endSeconds <= elapsedSeconds) {
    return null;
  }

  return Object.freeze({
    startSeconds: Math.max(0, window.startSeconds - elapsedSeconds),
    endSeconds: window.endSeconds - elapsedSeconds,
  });
};

const shiftWindows = (
  windows: ReadonlyArray<Readonly<EncounterReadabilityWindow>>,
  elapsedSeconds: number,
): ReadonlyArray<Readonly<EncounterReadabilityWindow>> =>
  Object.freeze(windows.flatMap((window) => shiftWindow(window, elapsedSeconds) ?? []));

/** Ages the reservations by normalized simulation time; zero keeps the state itself. */
export const stepEncounterReadabilityBudget = (
  state: Readonly<EncounterReadabilityBudgetState>,
  elapsedSeconds: number,
): Readonly<EncounterReadabilityBudgetState> => {
  if (elapsedSeconds === 0 || state.reservations.length === 0) return state;

  const reservations = state.reservations.flatMap((reservation) => {
    const activeWindow = shiftWindow(reservation.activeWindow, elapsedSeconds);
    return activeWindow === null
      ? []
      : Object.freeze({
          ...reservation,
          activeWindow,
          lethalWindows: shiftWindows(reservation.lethalWindows, elapsedSeconds),
          warningWindows: shiftWindows(reservation.warningWindows, elapsedSeconds),
        });
  });
  return reservations.length === 0
    ? EMPTY_ENCOUNTER_READABILITY_BUDGET_STATE
    : Object.freeze({ reservations: Object.freeze(reservations) });
};
