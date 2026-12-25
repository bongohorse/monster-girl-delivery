import { getSecondsSinceAdmission } from '../generation/HazardApproachTiming';
import {
  getLogicalHazardSpawnIdentity,
  type LogicalHazardSpawnInstance,
} from '../generation/PatternSpawnScheduler';
import { isPrototypeZapperHazard } from './PrototypeZapperHazard';
import type { LethalInterval } from './TimedPhases';
import {
  createTimedZapperLifecycleState,
  stepTimedZapperLifecycle,
  type TimedZapperLifecycleState,
} from './TimedZapperLifecycle';

export interface TimedZapperLifecycleInstance {
  /** ON part of the most recent simulation step. */
  readonly lethalInterval: Readonly<LethalInterval> | null;
  readonly lifecycle: Readonly<TimedZapperLifecycleState>;
  readonly spawnIdentity: string;
}

export interface TimedZapperSimulationState {
  readonly instances: ReadonlyArray<Readonly<TimedZapperLifecycleInstance>>;
}

const NO_COLLISION_INTERVAL = Object.freeze({ startSeconds: 0, endSeconds: 0 });

export const createTimedZapperSimulationState = (): Readonly<TimedZapperSimulationState> => ({
  instances: [],
});

const getTimedZapperConfig = (spawn: Readonly<LogicalHazardSpawnInstance>) =>
  isPrototypeZapperHazard(spawn) ? (spawn.behavior.timing ?? null) : null;

const findInstance = (
  { instances }: Readonly<TimedZapperSimulationState>,
  spawnIdentity: string,
): Readonly<TimedZapperLifecycleInstance> | undefined =>
  instances.find((instance) => instance.spawnIdentity === spawnIdentity);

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

  const instances: TimedZapperLifecycleInstance[] = [];
  for (const spawn of spawns) {
    const config = getTimedZapperConfig(spawn);
    if (!config) {
      continue;
    }

    const spawnIdentity = getLogicalHazardSpawnIdentity(spawn);
    const lifecycle =
      findInstance(state, spawnIdentity)?.lifecycle ??
      stepTimedZapperLifecycle(
        createTimedZapperLifecycleState(),
        getSecondsSinceAdmission(spawn.approachTiming, runDistance),
        config,
      ).state;
    const step = stepTimedZapperLifecycle(lifecycle, elapsedSeconds, config);
    instances.push({ lethalInterval: step.lethalInterval, lifecycle: step.state, spawnIdentity });
  }
  return { instances };
};

/**
 * Adapts Timed Zapper phase authority into the existing logical collision path. OFF and CHARGE
 * states remain present with an explicit empty collision interval so Graze occurrence
 * identity/history is retained without becoming lethal. The ON slice is an exact collision interval
 * over the same authored Zapper geometry.
 */
export const getCollisionHazardsForTimedZapperSimulation = (
  state: Readonly<TimedZapperSimulationState>,
  spawns: ReadonlyArray<Readonly<LogicalHazardSpawnInstance>>,
): ReadonlyArray<Readonly<LogicalHazardSpawnInstance>> =>
  spawns.map((spawn) => {
    if (!getTimedZapperConfig(spawn)) {
      return spawn;
    }
    const interval = findInstance(state, getLogicalHazardSpawnIdentity(spawn))?.lethalInterval;
    return {
      ...spawn,
      collisionEndsAtIntervalEnd: interval?.endsPhase ?? false,
      collisionInterval: interval ?? NO_COLLISION_INTERVAL,
    };
  });

/** Authoritative presentation/debug seam. Reading this state cannot advance gameplay time. */
export const getTimedZapperLifecycle = (
  state: Readonly<TimedZapperSimulationState>,
  spawn: Readonly<LogicalHazardSpawnInstance>,
): Readonly<TimedZapperLifecycleState> | null =>
  getTimedZapperConfig(spawn)
    ? (findInstance(state, getLogicalHazardSpawnIdentity(spawn))?.lifecycle ?? null)
    : null;
