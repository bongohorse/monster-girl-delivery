import { BEHIND_COURIER_DISTANCE } from '../game/PrototypeFlightLayout';
import type { CollectiblePath, CollectiblePathIntent } from './HazardPattern';
import type { LogicalHazardSpawnInstance } from './PatternSpawnScheduler';

export const PROTOTYPE_COLLECTIBLE_VALUE = 1;
/** One gem sits in the middle of every daring coin line and pays for the detour. */
export const PROTOTYPE_GEM_VALUE = 10;

export interface LogicalCollectibleSpawnInstance {
  readonly intent: CollectiblePathIntent;
  readonly pathId: string;
  readonly pathPointIndex: number;
  readonly patternId: string;
  readonly patternStartDistance: number;
  readonly runDistance: number;
  readonly value: number;
  readonly y: number;
}

export const getLogicalCollectibleSpawnIdentity = (
  spawn: Readonly<LogicalCollectibleSpawnInstance>,
): string =>
  `${spawn.patternId}:${spawn.patternStartDistance}:${spawn.pathId}:${spawn.pathPointIndex}`;

export const getNextGeneratedCollectiblePruneDistance = (
  state: ReadonlyArray<Readonly<LogicalCollectibleSpawnInstance>>,
): number | null => {
  const first = state[0];
  return first === undefined ? null : first.runDistance + BEHIND_COURIER_DISTANCE;
};

const resolveCollectibleValue = (path: Readonly<CollectiblePath>, pointIndex: number): number =>
  path.intent === 'risk-reward' && pointIndex === Math.floor(path.points.length / 2)
    ? PROTOTYPE_GEM_VALUE
    : PROTOTYPE_COLLECTIBLE_VALUE;

/**
 * Lists the coins of the encounters in the stream until the courier has left them behind. They come
 * from the realized encounter of each hazard, so nothing is drawn here, and a coin that is listed
 * stays where it is.
 */
export const reconcileGeneratedCollectibles = (
  state: ReadonlyArray<Readonly<LogicalCollectibleSpawnInstance>>,
  hazardSpawns: ReadonlyArray<Readonly<LogicalHazardSpawnInstance>>,
  runDistance: number,
): ReadonlyArray<Readonly<LogicalCollectibleSpawnInstance>> => {
  const minimumRunDistance = runDistance - BEHIND_COURIER_DISTANCE;
  const coins = state.filter((coin) => coin.runDistance >= minimumRunDistance);
  const listedStarts = new Set(coins.map(({ patternStartDistance }) => patternStartDistance));

  for (const { pattern, patternStartDistance } of hazardSpawns) {
    if (!pattern || patternStartDistance === undefined || listedStarts.has(patternStartDistance)) {
      continue;
    }
    listedStarts.add(patternStartDistance);
    for (const path of pattern.collectiblePaths ?? []) {
      path.points.forEach((point, pathPointIndex) => {
        const coinDistance = patternStartDistance + point.runDistance;
        // An encounter outlives its first coins; those must not come back while it is listed.
        if (coinDistance < minimumRunDistance) return;
        coins.push(
          Object.freeze({
            intent: path.intent,
            pathId: path.id,
            pathPointIndex,
            patternId: pattern.id,
            patternStartDistance,
            runDistance: coinDistance,
            value: resolveCollectibleValue(path, pathPointIndex),
            y: point.y,
          }),
        );
      });
    }
  }

  return Object.freeze(
    coins.sort(
      (first, second) =>
        first.runDistance - second.runDistance ||
        getLogicalCollectibleSpawnIdentity(first).localeCompare(
          getLogicalCollectibleSpawnIdentity(second),
        ),
    ),
  );
};
