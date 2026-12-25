import type { ZapperRotationMotion } from '../../src/hazards/HazardArchetype';
import {
  createPrototypeZapperBehavior,
  createPrototypeZapperHitbox,
} from '../../src/hazards/PrototypeZapperHazard';
import {
  isPlayerCollidingWithHazardDuringStep,
  type LogicalHazard,
} from '../../src/systems/HazardCollision';
import type { RunMotionState } from '../../src/systems/RunMotionSimulation';
import { createVerticalFlightTrajectory } from '../../src/systems/VerticalFlightSimulation';

const WEIGHTLESS = Object.freeze({
  gravity: 0,
  thrust: 0,
  maxFallVelocity: 1_000,
  maxRiseVelocity: 1_000,
});
const WIDE_BOUNDS = Object.freeze({ ceilingY: -2_000, floorY: 2_000 });

/** One plain barrier in the middle of the corridor. */
export const TEST_BARRIER: Readonly<LogicalHazard> = Object.freeze({
  hitbox: Object.freeze({ left: 1_200, right: 1_248, top: 147, bottom: 243 }),
});

/** Flight without gravity and far from ceiling and street; level unless a velocity is given. */
export const createStraightTrajectory = (
  positionY: number,
  elapsedSeconds: number,
  velocityY = 0,
) =>
  createVerticalFlightTrajectory(
    { positionY, velocityY },
    elapsedSeconds,
    false,
    WEIGHTLESS,
    WIDE_BOUNDS,
  );

export const createZapperHazard = (options: {
  angleDegrees?: number;
  centerX: number;
  centerY: number;
  entryId?: string;
  length: number;
  rotation?: Readonly<ZapperRotationMotion>;
}) => {
  const { angleDegrees = 0, centerX, centerY, entryId = 'test-zapper', length, rotation } = options;
  const behavior = createPrototypeZapperBehavior(angleDegrees, length, rotation);
  const hitbox = createPrototypeZapperHitbox(centerX, centerY, behavior);
  return Object.freeze({
    behavior,
    entryId,
    hitbox,
    patternEntryIndex: 0,
    patternId: 'test-zapper-pattern',
    runDistance: hitbox.left,
    type: 'placeholder-barrier' as const,
  });
};

/** Whether a courier hanging still touches the lethal core at this very moment. */
export const isTouchingHazardNow = (
  runState: Readonly<RunMotionState>,
  { positionY }: { readonly positionY: number },
  hazard: Readonly<LogicalHazard>,
): boolean =>
  isPlayerCollidingWithHazardDuringStep(
    runState,
    createStraightTrajectory(positionY, 1e-9),
    1e-9,
    { baseScrollSpeed: 0 },
    { ...hazard, collisionInterval: undefined },
  );
