import type { FlightTuningValues } from '../config/FlightTuningConfig';
import type { RunMotionValues } from '../config/RunMotionConfig';
import { isBehavioralLogicalHazard, isLaserHazardBehavior } from '../hazards/HazardArchetype';
import { isPrototypeZapperHazard } from '../hazards/PrototypeZapperHazard';
import type { DragonMountRunState } from './DragonMount';
import {
  isPlayerCollidingWithHazardDuringStep,
  type LogicalHazard,
  type PrototypePlayerCollisionExtents,
} from './HazardCollision';
import type { RunMotionState } from './RunMotionSimulation';
import type { VerticalFlightTrajectory } from './VerticalFlightSimulation';

/**
 * PROTOTYPE flight of the dragon. It climbs on its own and dives while the screen is held: ceiling
 * to street in 0.7 seconds as in the Director's reference recording, back up in 0.9 because the
 * recorded climb felt too slow in play. `gravity` pulls it down in a dive, `thrust` lifts it when
 * released.
 */
export const PROTOTYPE_DRAGON_FLIGHT_TUNING: Readonly<FlightTuningValues> = Object.freeze({
  gravity: 2_100,
  thrust: 3_400,
  maxFallVelocity: 620,
  maxRiseVelocity: 420,
});

/** One press is one breath of fire, as long as a dive takes. The next one needs a new press. */
export const PROTOTYPE_DRAGON_BREATH_SECONDS = 0.7;
/** Then the dragon has to draw breath, so the fire opens a gap instead of clearing every wave. */
export const PROTOTYPE_DRAGON_RECHARGE_SECONDS = 1.1;

/** What the fire reaches from the courier's position: ahead of the dragon's mouth, at its height. */
export const DRAGON_FIRE_EXTENTS: Readonly<PrototypePlayerCollisionExtents> = Object.freeze({
  bottom: 48,
  left: 0,
  right: 215,
  top: 6,
});

export interface FlightControl {
  readonly flightTuning: Readonly<FlightTuningValues>;
  readonly thrustHeld: boolean;
}

/** On the dragon the same finger does the opposite: hold to dive, let go to climb. */
export const resolveFlightControl = (
  mount: Readonly<DragonMountRunState> | undefined,
  held: boolean,
  flightTuning: Readonly<FlightTuningValues>,
): Readonly<FlightControl> =>
  mount?.riding
    ? { flightTuning: PROTOTYPE_DRAGON_FLIGHT_TUNING, thrustHeld: !held }
    : { flightTuning, thrustHeld: held };

/**
 * Lights the fire with a press. Holding on through the recharge lights it as soon as the dragon has
 * its breath back, but one hold never burns twice.
 */
export const stepDragonBreath = (
  mount: Readonly<DragonMountRunState>,
  held: boolean,
  simulationSeconds: number,
): Readonly<DragonMountRunState> => {
  if (!mount.riding || !held) {
    return mount.breathEndsAtSeconds === null
      ? mount
      : Object.freeze({ ...mount, breathEndsAtSeconds: null });
  }
  if (mount.breathEndsAtSeconds !== null || simulationSeconds < mount.breathReadyAtSeconds) {
    return mount;
  }
  const breathEndsAtSeconds = simulationSeconds + PROTOTYPE_DRAGON_BREATH_SECONDS;
  return Object.freeze({
    ...mount,
    breathEndsAtSeconds,
    breathReadyAtSeconds: breathEndsAtSeconds + PROTOTYPE_DRAGON_RECHARGE_SECONDS,
  });
};

export const isDragonBreathingFire = (
  mount: Readonly<DragonMountRunState> | undefined,
  simulationSeconds: number,
): boolean =>
  mount?.riding === true &&
  mount.breathEndsAtSeconds !== null &&
  simulationSeconds < mount.breathEndsAtSeconds;

const NOTHING_BURNT: ReadonlyArray<never> = Object.freeze([]);

/** Hazards the fire touches in this step. A beam of light does not burn; everything else does. */
export const findBurntHazards = <Hazard extends Readonly<LogicalHazard>>(
  mount: Readonly<DragonMountRunState>,
  motion: Readonly<RunMotionState>,
  flight: Readonly<VerticalFlightTrajectory>,
  elapsedSeconds: number,
  tuning: Readonly<RunMotionValues>,
  hazards: ReadonlyArray<Hazard>,
): ReadonlyArray<Hazard> => {
  const now = motion.simulationSeconds ?? 0;
  if (!isDragonBreathingFire(mount, now)) return NOTHING_BURNT;
  const seconds = Math.min(elapsedSeconds, (mount.breathEndsAtSeconds ?? now) - now);
  const furthest = motion.distance + tuning.baseScrollSpeed * seconds + DRAGON_FIRE_EXTENTS.right;
  return hazards.filter((hazard) => {
    if (hazard.hitbox.left > furthest) return false;
    if (isBehavioralLogicalHazard(hazard) && isLaserHazardBehavior(hazard.behavior)) return false;
    // A blinking zapper burns like any other. Its interval only says when it can hurt.
    const interval = isPrototypeZapperHazard(hazard) ? undefined : hazard.collisionInterval;
    if (interval && interval.startSeconds >= seconds) return false;
    return isPlayerCollidingWithHazardDuringStep(
      motion,
      flight,
      seconds,
      tuning,
      {
        ...hazard,
        collisionInterval: interval && {
          endSeconds: Math.min(interval.endSeconds, seconds),
          startSeconds: interval.startSeconds,
        },
      },
      DRAGON_FIRE_EXTENTS,
    );
  });
};
