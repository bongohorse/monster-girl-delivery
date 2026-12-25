import { PROTOTYPE_WAVE_TUNING } from '../config/DeliveryTuning';
import type { RunMotionValues } from '../config/RunMotionConfig';
import type { GeneratedHazardMotionSegment } from '../generation/GeneratedHazardStream';
import {
  type LogicalHazard,
  type LogicalHitbox,
  PROTOTYPE_PLAYER_COLLISION_EXTENTS,
} from './HazardCollision';
import { getFirstPlayerContactSeconds } from './PrototypeCollectibles';
import type { PrototypeRunState } from './PrototypeRunSimulation';
import type { RunMotionState } from './RunMotionSimulation';
import {
  createVerticalFlightTrajectory,
  type VerticalFlightBounds,
  type VerticalFlightTrajectory,
} from './VerticalFlightSimulation';

/**
 * PROTOTYPE monster mount. Touching a lantern calls the lantern dragon. It climbs on its own, dives
 * and breathes fire while the screen is held (`DragonBreath`), swallows the next lethal hit and
 * pulls coins in from further away. Body size and scoring stay the same.
 */
export const PROTOTYPE_DRAGON_MOUNT_TUNING = Object.freeze({
  /** A lantern is a rare event: at the end of the fourth wave, then of every eighth after it. */
  firstLanternWave: 3,
  lanternWaveInterval: 8,
  /** Behind the point where a customer may wait, still inside the calm stretch. */
  lanternBehindCustomer: 124,
  /** Time to leave the hazard that has just been absorbed. */
  guardSeconds: 1.6,
  /** Pickup reach of coins while riding, instead of `PROTOTYPE_COIN_MAGNET_REACH`. */
  coinReach: 76,
  /** The dragon only has to brush a parcel to take it along: it is big and always on the move. */
  parcelHalfSize: 48,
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
  /** Run distance the latest blast started from: a lantern, or the hit that cost the dragon. */
  readonly blastDistance: number;
  /** End of the current breath of fire; `null` once the finger has been lifted. */
  readonly breathEndsAtSeconds: number | null;
  /** The dragon has drawn breath again and the next press lights a new fire. */
  readonly breathReadyAtSeconds: number;
}

export const EMPTY_DRAGON_MOUNT_RUN_STATE: Readonly<DragonMountRunState> = Object.freeze({
  riding: false,
  guardedUntilSeconds: 0,
  takenLanternIndex: -1,
  blastDistance: 0,
  breathEndsAtSeconds: null,
  breathReadyAtSeconds: 0,
});

const FIRST_LANTERN_DISTANCE =
  PROTOTYPE_WAVE_TUNING.distance * PROTOTYPE_DRAGON_MOUNT_TUNING.firstLanternWave +
  PROTOTYPE_WAVE_TUNING.calmDistance +
  PROTOTYPE_DRAGON_MOUNT_TUNING.lanternBehindCustomer;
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

/** The lantern that a step can touch, unless it has been taken before. */
const getLanternInReach = (
  { takenLanternIndex }: Readonly<DragonMountRunState>,
  { distance }: Readonly<RunMotionState>,
  bounds: Readonly<VerticalFlightBounds>,
  elapsedSeconds: number,
  scrollSpeed: number,
): Readonly<DragonLantern> | null => {
  const lantern = getDragonLantern(distance, bounds, DRAGON_LANTERN_REACH);
  return lantern.index <= takenLanternIndex ||
    lantern.runDistance - DRAGON_LANTERN_REACH > distance + scrollSpeed * elapsedSeconds
    ? null
    : lantern;
};

/** A riding or freshly thrown-off courier survives every hit of this step. */
export const isShieldedByDragon = (
  state: Readonly<DragonMountRunState> | undefined,
  simulationSeconds: number,
): boolean =>
  state !== undefined && (state.riding || simulationSeconds < state.guardedUntilSeconds);

export const stepDragonMount = (
  state: Readonly<DragonMountRunState>,
  /** The hazards that would have ended the run in this step. */
  lethalHazards: ReadonlyArray<Readonly<LogicalHazard>>,
  motion: Readonly<RunMotionState>,
  flight: Readonly<VerticalFlightTrajectory>,
  bounds: Readonly<VerticalFlightBounds>,
  elapsedSeconds: number,
  tuning: Readonly<RunMotionValues>,
): Readonly<DragonMountRunState> => {
  if (elapsedSeconds === 0) return state;
  if (state.riding) {
    return lethalHazards.length > 0
      ? Object.freeze({
          ...state,
          riding: false,
          breathEndsAtSeconds: null,
          // Measured from what stands in the run, so it is the same place at every frame rate.
          blastDistance: Math.max(
            motion.distance,
            Math.min(...lethalHazards.map(({ hitbox }) => hitbox.left)),
          ),
          guardedUntilSeconds:
            (motion.simulationSeconds ?? 0) +
            elapsedSeconds +
            PROTOTYPE_DRAGON_MOUNT_TUNING.guardSeconds,
        })
      : state;
  }

  const lantern = getLanternInReach(state, motion, bounds, elapsedSeconds, tuning.baseScrollSpeed);
  if (!lantern) return state;
  const contact = getFirstPlayerContactSeconds(
    motion.distance,
    tuning.baseScrollSpeed,
    flight,
    getLanternHitbox(lantern),
    elapsedSeconds,
  );
  return contact === null
    ? state
    : Object.freeze({
        ...state,
        riding: true,
        blastDistance: lantern.runDistance,
        breathEndsAtSeconds: null,
        takenLanternIndex: lantern.index,
      });
};

/** A step has to go a little past the first touch to contain the contact. */
const TOUCH_SECONDS = 1e-6;

/**
 * Ends a motion segment where the courier touches a lantern. The finger does the opposite from there
 * on, so the ride has to begin at the touch and not with the next frame. `readRun` is asked again for
 * every segment, because the segments before it have moved her.
 */
export function* splitMotionAtLantern(
  segments: ReadonlyArray<Readonly<GeneratedHazardMotionSegment>>,
  readRun: () => Readonly<Pick<PrototypeRunState, 'flight' | 'motion' | 'mount'>>,
  thrustHeld: boolean,
  bounds: Readonly<VerticalFlightBounds>,
): Generator<Readonly<GeneratedHazardMotionSegment>> {
  for (const segment of segments) {
    const { durationSeconds, flightTuning, scrollSpeed } = segment;
    const { flight, motion, mount = EMPTY_DRAGON_MOUNT_RUN_STATE } = readRun();
    const lantern = mount.riding
      ? null
      : getLanternInReach(mount, motion, bounds, durationSeconds, scrollSpeed);
    const contact =
      lantern &&
      getFirstPlayerContactSeconds(
        motion.distance,
        scrollSpeed,
        createVerticalFlightTrajectory(flight, durationSeconds, thrustHeld, flightTuning, bounds),
        getLanternHitbox(lantern),
        durationSeconds,
      );
    const touch = contact === null ? durationSeconds : contact + TOUCH_SECONDS;
    if (touch >= durationSeconds) {
      yield segment;
      continue;
    }
    const touchDistance = segment.startRunDistance + scrollSpeed * touch;
    yield { ...segment, durationSeconds: touch, endRunDistance: touchDistance };
    yield {
      ...segment,
      durationSeconds: durationSeconds - touch,
      startRunDistance: touchDistance,
    };
  }
}
