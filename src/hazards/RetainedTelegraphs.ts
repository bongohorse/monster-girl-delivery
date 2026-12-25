import {
  getLogicalHazardSpawnIdentity,
  type LogicalHazardSpawnInstance,
} from '../generation/PatternSpawnScheduler';
import { isTelegraphedHazardBehavior } from './HazardArchetype';
import {
  getTelegraphedHazardLifecycle,
  type TelegraphedHazardSimulationState,
} from './TelegraphedHazardSimulation';

type Spawns = ReadonlyArray<Readonly<LogicalHazardSpawnInstance>>;

/** Whether a hazard has begun to warn and is not over yet. */
export const isTelegraphLive = (
  telegraphs: Readonly<TelegraphedHazardSimulationState>,
  spawn: Readonly<LogicalHazardSpawnInstance>,
): boolean => {
  const lifecycle = getTelegraphedHazardLifecycle(telegraphs, spawn);
  return lifecycle !== null && lifecycle.phase !== 'expired';
};

/**
 * A warning or a beam can outlive its place in the generated stream. Returns those the stream has
 * dropped, now or earlier, and that are not over yet.
 */
export const retainTelegraphs = (
  retained: Spawns,
  previousStream: Spawns,
  stream: Spawns,
  telegraphs: Readonly<TelegraphedHazardSimulationState>,
): Spawns => {
  const isLive = (spawn: Readonly<LogicalHazardSpawnInstance>): boolean =>
    isTelegraphLive(telegraphs, spawn);
  // The stream keeps its array while nothing joins or leaves it, which is almost every frame.
  if (stream === previousStream) {
    return retained.every(isLive) ? retained : retained.filter(isLive);
  }
  const current = new Set(stream.map(getLogicalHazardSpawnIdentity));
  const dropped = previousStream.filter(
    (spawn) =>
      isTelegraphedHazardBehavior(spawn.behavior) &&
      !current.has(getLogicalHazardSpawnIdentity(spawn)),
  );
  return [...retained, ...dropped].filter(isLive);
};
