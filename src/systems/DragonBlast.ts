import type { LogicalCollectibleSpawnInstance } from '../generation/GeneratedCollectibles';
import {
  type GeneratedHazardStreamState,
  removeStreamHazards,
} from '../generation/GeneratedHazardStream';
import type { LogicalHazardSpawnInstance } from '../generation/PatternSpawnScheduler';
import { isTelegraphedHazardBehavior } from '../hazards/HazardArchetype';
import {
  DRAGON_LANTERN_REACH,
  type DragonMountRunState,
  getDragonLanternDistance,
} from './DragonMount';

/**
 * Reach of the blast past the lantern: everything any screen can show ahead of the courier. New
 * encounters are admitted at least this far out, so what follows arrives with its full warning.
 */
export const PROTOTYPE_DRAGON_BLAST_REACH = 910;

/** The step in which the courier takes the lantern, which is when the dragon arrives. */
export const hasDragonArrived = (
  previous: Readonly<DragonMountRunState> | undefined,
  next: Readonly<DragonMountRunState> | undefined,
): next is Readonly<DragonMountRunState> => !previous?.riding && next?.riding === true;

/**
 * PROTOTYPE. The arriving dragon destroys every hazard on the screen. The reach is measured from the
 * lantern, not from the courier, so the same hazards fall at every frame rate. Lasers and missiles
 * show themselves from the moment they are admitted and always count as on the screen.
 */
export const isDestroyedByDragonBlast = (
  mount: Readonly<DragonMountRunState>,
  spawn: Readonly<LogicalHazardSpawnInstance>,
): boolean =>
  isTelegraphedHazardBehavior(spawn.behavior) ||
  spawn.hitbox.left <=
    getDragonLanternDistance(mount.takenLanternIndex) + PROTOTYPE_DRAGON_BLAST_REACH;

/** The run goes on right behind the blast instead of sparing the place of what was destroyed. */
export const blastHazardStream = (
  stream: Readonly<GeneratedHazardStreamState>,
  mount: Readonly<DragonMountRunState>,
): Readonly<GeneratedHazardStreamState> =>
  removeStreamHazards(
    stream,
    (spawn) => isDestroyedByDragonBlast(mount, spawn),
    getDragonLanternDistance(mount.takenLanternIndex) + DRAGON_LANTERN_REACH,
  );

/** Coins of the destroyed encounters stay as a reward, up to the place where the next one starts. */
export const keepCoinsBeforeNextEncounter = (
  coins: ReadonlyArray<Readonly<LogicalCollectibleSpawnInstance>>,
  stream: Readonly<GeneratedHazardStreamState>,
): ReadonlyArray<Readonly<LogicalCollectibleSpawnInstance>> =>
  Object.freeze(coins.filter(({ runDistance }) => runDistance < stream.nextPatternStartDistance));
