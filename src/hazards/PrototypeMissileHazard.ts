import type { LogicalHitbox } from '../systems/HazardCollision';
import {
  type BehavioralLogicalHazard,
  isTargetLockStrikeHazardBehavior,
  resolveTargetLockStrikeHitbox,
  type TargetLockMissileMotion,
} from './HazardArchetype';
import type { TelegraphedHazardTarget } from './TelegraphedHazardLifecycle';

/** Where the courier and the right edge of the screen are; the left edge of the screen is at 0. */
export interface PrototypeMissileHorizontalLayout {
  readonly playerRunDistance: number;
  readonly playerScreenX: number;
  readonly viewportRight: number;
}

/** Presentation-only blink cadence. Gameplay timing remains owned by the lifecycle. */
export const PROTOTYPE_MISSILE_WARNING_BLINK_SECONDS = 0.16;
/** The warning sign: its size and how far its middle stands from the right edge of the screen. */
export const PROTOTYPE_MISSILE_SIGN = Object.freeze({ edgeInset: 38, height: 44, width: 36 });

/**
 * Moves the warning marker toward the observed player position at a bounded vertical speed.
 * `trackingOrigin` is the marker position at the beginning of the current simulation step, so
 * thrust/reversal changes the player's motion but cannot directly stop or teleport the marker while
 * it is still behind. The same resolver is used at exact lifecycle boundaries.
 */
export const resolvePrototypeMissileTrackingTarget = (
  { trackingSpeed }: Readonly<TargetLockMissileMotion>,
  trackingOrigin: Readonly<TelegraphedHazardTarget>,
  observedTarget: Readonly<TelegraphedHazardTarget>,
  elapsedSeconds: number,
): Readonly<TelegraphedHazardTarget> => {
  const deltaY = observedTarget.positionY - trackingOrigin.positionY;
  const maximumTravelY = trackingSpeed * elapsedSeconds;
  return Math.abs(deltaY) <= maximumTravelY
    ? observedTarget
    : {
        positionY: trackingOrigin.positionY + Math.sign(deltaY) * maximumTravelY,
        runDistance: observedTarget.runDistance,
      };
};

/**
 * Resolves the immutable logical launch offset from the player at the Active boundary. Warning/Lock
 * may follow a resized viewport, but once the Missile launches this relative X must not be recomputed
 * from a later viewport. Keeping the offset player-relative preserves gameplay geometry when resize
 * moves the player's screen anchor and the rest of the world presentation together.
 */
export const resolvePrototypeMissileLaunchRelativeLeft = (
  { offscreenPadding }: Readonly<TargetLockMissileMotion>,
  { playerScreenX, viewportRight }: Readonly<PrototypeMissileHorizontalLayout>,
): number => viewportRight - playerScreenX + offscreenPadding;

/**
 * Resolves the Missile's current authoritative world hitbox from a player-relative horizontal
 * trajectory. The launch offset is frozen at the Active boundary, so a later viewport resize cannot
 * change the Missile's logical distance from the player. Presentation still follows the normal world
 * projection and therefore adapts with the player's resized screen anchor.
 *
 * `trajectoryElapsedSeconds` is normally the non-negative elapsed Active time. Continuous collision
 * may pass a negative value only to extrapolate the same linear trajectory back to the beginning of
 * a simulation step whose lethal Active interval starts later inside that step.
 */
export const resolvePrototypeMissileTravelHitbox = (
  hazard: Readonly<BehavioralLogicalHazard>,
  target: Readonly<TelegraphedHazardTarget>,
  trajectoryElapsedSeconds: number,
  layout: Readonly<PrototypeMissileHorizontalLayout>,
  launchRelativeLeft?: number | null,
): Readonly<LogicalHitbox> => {
  const { behavior, hitbox } = hazard;
  if (!isTargetLockStrikeHazardBehavior(behavior)) {
    return hitbox;
  }

  const { missile } = behavior;
  const { bottom, top } = resolveTargetLockStrikeHitbox(hazard, target.positionY);
  const currentRelativeLeft =
    (launchRelativeLeft ?? resolvePrototypeMissileLaunchRelativeLeft(missile, layout)) -
    missile.travelSpeed * trajectoryElapsedSeconds;
  const left = layout.playerRunDistance + currentRelativeLeft;

  return Object.freeze({
    left,
    right: left + (hitbox.right - hitbox.left),
    top,
    bottom,
  });
};
