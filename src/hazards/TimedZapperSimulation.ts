import { getSecondsSinceAdmission } from '../generation/HazardApproachTiming';
import {
  getLogicalHazardSpawnIdentity,
  type LogicalHazardSpawnInstance,
} from '../generation/PatternSpawnScheduler';
import type { HazardGameplayState } from './HazardReactionState';
import { isPrototypeZapperHazard } from './PrototypeZapperHazard';
import {
  createTimedZapperLifecycleState,
  stepTimedZapperLifecycle,
  type TimedZapperLethalInterval,
  type TimedZapperLifecycleState,
} from './TimedZapperLifecycle';

export interface TimedZapperLifecycleInstance {
  /** Exact lethal slices produced by the most recent authoritative simulation step. */
  readonly lethalIntervals: ReadonlyArray<Readonly<TimedZapperLethalInterval>>;
  readonly lifecycle: Readonly<TimedZapperLifecycleState>;
  readonly spawnIdentity: string;
}

export interface TimedZapperSimulationState {
  /** Optional for compatibility with focused/manual fixtures; authoritative states always publish it. */
  readonly instanceByIdentity?: Readonly<Record<string, Readonly<TimedZapperLifecycleInstance>>>;
  readonly instances: ReadonlyArray<Readonly<TimedZapperLifecycleInstance>>;
  /** Most recent normalized simulation delta; zero means collision must not be re-evaluated. */
  readonly stepElapsedSeconds: number;
}

export type TimedZapperGameplayStateResolver = (
  spawn: Readonly<LogicalHazardSpawnInstance>,
) => HazardGameplayState;

const EMPTY_TIMED_ZAPPER_INSTANCE_INDEX: Readonly<
  Record<string, Readonly<TimedZapperLifecycleInstance>>
> = Object.freeze(Object.create(null) as Record<string, Readonly<TimedZapperLifecycleInstance>>);
const EMPTY_TIMED_ZAPPER_SIMULATION_STATE: Readonly<TimedZapperSimulationState> = Object.freeze({
  instanceByIdentity: EMPTY_TIMED_ZAPPER_INSTANCE_INDEX,
  instances: Object.freeze([]),
  stepElapsedSeconds: 0,
});

const NO_COLLISION_INTERVAL = Object.freeze({ startSeconds: 0, endSeconds: 0 });

export const createTimedZapperSimulationState = (): Readonly<TimedZapperSimulationState> =>
  EMPTY_TIMED_ZAPPER_SIMULATION_STATE;

const getTimedZapperConfig = (spawn: Readonly<LogicalHazardSpawnInstance>) =>
  isPrototypeZapperHazard(spawn) ? (spawn.behavior.timing ?? null) : null;

const createTimedZapperInstanceIndex = (
  instances: ReadonlyArray<Readonly<TimedZapperLifecycleInstance>>,
): Readonly<Record<string, Readonly<TimedZapperLifecycleInstance>>> => {
  if (instances.length === 0) {
    return EMPTY_TIMED_ZAPPER_INSTANCE_INDEX;
  }

  const index = Object.create(null) as Record<string, Readonly<TimedZapperLifecycleInstance>>;
  for (const instance of instances) {
    index[instance.spawnIdentity] = instance;
  }
  return Object.freeze(index);
};

const getTimedZapperInstanceByIdentity = (
  state: Readonly<TimedZapperSimulationState>,
  identity: string,
): Readonly<TimedZapperLifecycleInstance> | undefined =>
  state.instanceByIdentity
    ? state.instanceByIdentity[identity]
    : state.instances.find((instance) => instance.spawnIdentity === identity);

/**
 * Synchronizes per-spawn Timed Zapper lifecycle state to the currently retained spawn set. Timing is
 * advanced only from the caller-supplied simulation delta. A newly spawned Timed Zapper starts in OFF
 * where it was admitted; `runDistance` is where the courier is at the start of this step. A zero delta
 * cannot create a lethal interval.
 */
export const stepTimedZapperSimulation = (
  state: Readonly<TimedZapperSimulationState>,
  spawns: ReadonlyArray<Readonly<LogicalHazardSpawnInstance>>,
  elapsedSeconds: number,
  runDistance: number,
): Readonly<TimedZapperSimulationState> => {
  if (!Number.isFinite(elapsedSeconds) || elapsedSeconds < 0) {
    throw new RangeError('Timed Zapper simulation elapsedSeconds must be non-negative and finite.');
  }

  const existingByIdentity =
    state.instanceByIdentity ?? createTimedZapperInstanceIndex(state.instances);
  const seenIdentities = new Set<string>();
  const instances: TimedZapperLifecycleInstance[] = [];

  for (const spawn of spawns) {
    const config = getTimedZapperConfig(spawn);
    if (!config) {
      continue;
    }

    const spawnIdentity = getLogicalHazardSpawnIdentity(spawn);
    if (seenIdentities.has(spawnIdentity)) {
      throw new TypeError(`Timed Zapper spawn identity must be unique: ${spawnIdentity}`);
    }
    seenIdentities.add(spawnIdentity);

    const existing = existingByIdentity[spawnIdentity];
    const lifecycleStep = stepTimedZapperLifecycle(
      existing?.lifecycle ??
        stepTimedZapperLifecycle(
          createTimedZapperLifecycleState(),
          getSecondsSinceAdmission(spawn.approachTiming, runDistance),
          config,
        ).state,
      elapsedSeconds,
      config,
    );
    instances.push(
      Object.freeze({
        lethalIntervals: lifecycleStep.lethalIntervals,
        lifecycle: lifecycleStep.state,
        spawnIdentity,
      }),
    );
  }

  if (instances.length === 0) {
    return EMPTY_TIMED_ZAPPER_SIMULATION_STATE;
  }

  const frozenInstances = Object.freeze(instances);
  return Object.freeze({
    instanceByIdentity: createTimedZapperInstanceIndex(frozenInstances),
    instances: frozenInstances,
    stepElapsedSeconds: elapsedSeconds,
  });
};

/**
 * Adapts Timed Zapper phase authority into the existing logical collision path. OFF, CHARGE,
 * externally disabled, and destroyed states remain present with an explicit empty collision interval
 * so Graze occurrence identity/history is retained without becoming lethal. ON slices are emitted as
 * exact collision intervals over the same authored Zapper geometry; multiple slices are allowed for
 * unexpectedly large deltas without introducing a global microstep. A zero-delta update omits timed
 * collision candidates entirely, matching pause/resize semantics while Graze preserves its state.
 */
export const getCollisionHazardsForTimedZapperSimulation = (
  state: Readonly<TimedZapperSimulationState>,
  spawns: ReadonlyArray<Readonly<LogicalHazardSpawnInstance>>,
  resolveGameplayState: TimedZapperGameplayStateResolver = () => 'active',
): ReadonlyArray<Readonly<LogicalHazardSpawnInstance>> => {
  const hazards: Array<Readonly<LogicalHazardSpawnInstance>> = [];

  for (const spawn of spawns) {
    const config = getTimedZapperConfig(spawn);
    if (!config) {
      hazards.push(spawn);
      continue;
    }

    if (state.stepElapsedSeconds === 0) {
      continue;
    }

    const identity = getLogicalHazardSpawnIdentity(spawn);
    const instance = getTimedZapperInstanceByIdentity(state, identity);
    const gameplayState = resolveGameplayState(spawn);
    if (!instance || gameplayState !== 'active' || instance.lethalIntervals.length === 0) {
      hazards.push(
        Object.freeze({
          ...spawn,
          collisionEndsAtIntervalEnd: false,
          collisionInterval: NO_COLLISION_INTERVAL,
        }),
      );
      continue;
    }

    for (const interval of instance.lethalIntervals) {
      hazards.push(
        Object.freeze({
          ...spawn,
          collisionEndsAtIntervalEnd: interval.endsPhase,
          collisionInterval: Object.freeze({
            startSeconds: interval.startSeconds,
            endSeconds: interval.endSeconds,
          }),
        }),
      );
    }
  }

  return Object.freeze(hazards);
};

/** Authoritative presentation/debug seam. Reading this state cannot advance gameplay time. */
export const getTimedZapperLifecycle = (
  state: Readonly<TimedZapperSimulationState>,
  spawn: Readonly<LogicalHazardSpawnInstance>,
): Readonly<TimedZapperLifecycleState> | null => {
  if (!getTimedZapperConfig(spawn)) {
    return null;
  }
  const identity = getLogicalHazardSpawnIdentity(spawn);
  return getTimedZapperInstanceByIdentity(state, identity)?.lifecycle ?? null;
};
