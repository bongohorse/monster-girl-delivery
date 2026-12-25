import type { LogicalHazardSpawnInstance } from '../generation/PatternSpawnScheduler';
import type { LogicalHazard, LogicalHitbox } from '../systems/HazardCollision';
import {
  isBehavioralLogicalHazard,
  isLaserHazardBehavior,
  type LaserHazardBehavior,
} from './HazardArchetype';
import type { PrototypeMissileHorizontalLayout } from './PrototypeMissileHazard';
import {
  PROTOTYPE_TIMED_LASER_CONFIG,
  type TimedLaserLifecycleConfig,
} from './TimedLaserLifecycle';

export const PROTOTYPE_LASER_LETHAL_THICKNESS = 24;

export const createPrototypeLaserBehavior = (
  lifecycle: Readonly<TimedLaserLifecycleConfig> = PROTOTYPE_TIMED_LASER_CONFIG,
): Readonly<LaserHazardBehavior> =>
  Object.freeze({
    archetype: 'timed',
    kind: 'laser',
    lethalThickness: PROTOTYPE_LASER_LETHAL_THICKNESS,
    lifecycle,
  });

export const isPrototypeLaserHazard = (
  hazard: Readonly<LogicalHazard>,
): hazard is Readonly<LogicalHazardSpawnInstance> & {
  readonly behavior: Readonly<LaserHazardBehavior>;
} => isBehavioralLogicalHazard(hazard) && isLaserHazardBehavior(hazard.behavior);

/**
 * Resolves the current lethal-core geometry. A Laser is anchored to the viewport for the whole
 * warning/fire sequence by expressing the current screen bounds back in world-run distance.
 */
export const resolvePrototypeLaserHitbox = (
  authoredHitbox: Readonly<LogicalHitbox>,
  { lethalThickness }: Readonly<LaserHazardBehavior>,
  layout: Readonly<PrototypeMissileHorizontalLayout>,
): Readonly<LogicalHitbox> => {
  const centerY = (authoredHitbox.top + authoredHitbox.bottom) / 2;
  const left = layout.playerRunDistance - layout.playerScreenX;
  return {
    left,
    right: left + (layout.viewportRight - layout.viewportLeft),
    top: centerY - lethalThickness / 2,
    bottom: centerY + lethalThickness / 2,
  };
};
