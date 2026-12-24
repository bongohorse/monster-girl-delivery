import { PROTOTYPE_WAVE_TUNING } from '../config/DeliveryTuning';
import type { RunMotionValues } from '../config/RunMotionConfig';
import { type LogicalHitbox, PROTOTYPE_PLAYER_COLLISION_EXTENTS } from './HazardCollision';
import { getFirstPlayerContactSeconds } from './PrototypeCollectibles';
import type { RunMotionState } from './RunMotionSimulation';
import type { VerticalFlightBounds, VerticalFlightTrajectory } from './VerticalFlightSimulation';

/**
 * PROTOTYPE monster mount. Touching a lantern calls the lantern dragon: it swallows the next lethal
 * hit and pulls coins in from further away. Flight, body size and scoring stay the same, so riding
 * never asks the player to learn a second set of controls.
 */
export const PROTOTYPE_DRAGON_MOUNT_TUNING = Object.freeze({
  /** Every n-th wave ends with a lantern, starting with the first one. */
  lanternWaveInterval: 3,
  /** Behind the point where a customer may wait, still inside the calm stretch. */
  lanternBehindCustomer: 124,
  /** Time to leave the hazard that has just been absorbed. */
  guardSeconds: 1.6,
  /** Pickup reach of coins while riding, instead of `PROTOTYPE_COIN_MAGNET_REACH`. */
  coinReach: 76,
});

export const DRAGON_LANTERN_HALF_SIZE = 30;

export interface DragonLantern {
  readonly index: number;
  readonly runDistance: number;
  readonly y: number;
}

export interface DragonMountRunState {
  readonly riding: boolean;
  /** Lethal hits are ignored until this simulation time. */
  readonly guardedUntilSeconds: number;
  /** Last lantern that was picked up; each one works once. */
  readonly takenLanternIndex: number;
}

export const EMPTY_DRAGON_MOUNT_RUN_STATE: Readonly<DragonMountRunState> = Object.freeze({
  riding: false,
  guardedUntilSeconds: 0,
  takenLanternIndex: -1,
});

const FIRST_LANTERN_DISTANCE =
  PROTOTYPE_WAVE_TUNING.calmDistance + PROTOTYPE_DRAGON_MOUNT_TUNING.lanternBehindCustomer;
const LANTERN_REPEAT_DISTANCE =
  PROTOTYPE_WAVE_TUNING.distance * PROTOTYPE_DRAGON_MOUNT_TUNING.lanternWaveInterval;

export const getDragonLanternDistance = (index: number): number =>
  FIRST_LANTERN_DISTANCE + index * LANTERN_REPEAT_DISTANCE;

/** The lantern at `runDistance` or the next one after it, keeping passed ones for `retainBehind`. */
export const getDragonLantern = (
  runDistance: number,
  bounds: Readonly<VerticalFlightBounds>,
  retainBehind = 0,
): Readonly<DragonLantern> => {
  const index = Math.max(
    0,
    Math.ceil((runDistance - retainBehind - FIRST_LANTERN_DISTANCE) / LANTERN_REPEAT_DISTANCE),
  );
  return {
    index,
    runDistance: getDragonLanternDistance(index),
    y: (bounds.ceilingY + bounds.floorY) / 2,
  };
};

const getLanternHitbox = (lantern: Readonly<DragonLantern>): Readonly<LogicalHitbox> => ({
  left: lantern.runDistance - DRAGON_LANTERN_HALF_SIZE,
  right: lantern.runDistance + DRAGON_LANTERN_HALF_SIZE,
  top: lantern.y - DRAGON_LANTERN_HALF_SIZE,
  bottom: lantern.y + DRAGON_LANTERN_HALF_SIZE,
});

/** The courier touches a lantern at most this far before or behind it. */
export const DRAGON_LANTERN_REACH =
  DRAGON_LANTERN_HALF_SIZE +
  Math.max(PROTOTYPE_PLAYER_COLLISION_EXTENTS.left, PROTOTYPE_PLAYER_COLLISION_EXTENTS.right);

/** A riding or freshly thrown-off courier survives every hit of this step. */
export const isShieldedByDragon = (
  state: Readonly<DragonMountRunState> | undefined,
  simulationSeconds: number,
): boolean =>
  state !== undefined && (state.riding || simulationSeconds < state.guardedUntilSeconds);

export const stepDragonMount = (
  state: Readonly<DragonMountRunState>,
  absorbedLethalHit: boolean,
  motion: Readonly<RunMotionState>,
  flight: Readonly<VerticalFlightTrajectory>,
  bounds: Readonly<VerticalFlightBounds>,
  elapsedSeconds: number,
  tuning: Readonly<RunMotionValues>,
): Readonly<DragonMountRunState> => {
  if (elapsedSeconds === 0) return state;
  if (state.riding) {
    return absorbedLethalHit
      ? Object.freeze({
          ...state,
          riding: false,
          guardedUntilSeconds:
            (motion.simulationSeconds ?? 0) +
            elapsedSeconds +
            PROTOTYPE_DRAGON_MOUNT_TUNING.guardSeconds,
        })
      : state;
  }

  const lantern = getDragonLantern(motion.distance, bounds, DRAGON_LANTERN_REACH);
  const travelled = tuning.baseScrollSpeed * elapsedSeconds;
  if (
    lantern.index <= state.takenLanternIndex ||
    lantern.runDistance - DRAGON_LANTERN_REACH > motion.distance + travelled
  ) {
    return state;
  }
  const contact = getFirstPlayerContactSeconds(
    motion.distance,
    tuning.baseScrollSpeed,
    flight,
    getLanternHitbox(lantern),
    elapsedSeconds,
  );
  return contact === null
    ? state
    : Object.freeze({ ...state, riding: true, takenLanternIndex: lantern.index });
};
