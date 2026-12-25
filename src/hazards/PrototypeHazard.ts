import {
  type PrototypeVerticalOffsetOrProjection,
  projectLogicalYToScreen,
} from '../game/PrototypeFlightLayout';
import type { LogicalHitbox } from '../systems/HazardCollision';
import type { RunMotionState } from '../systems/RunMotionSimulation';

/**
 * Projects a world-space hazard hitbox into presentation space. Horizontal motion comes only from
 * run progress; playerScreenX and vertical projection are presentation anchors and do not participate in collision.
 */
export const projectHazardHitboxToScreen = (
  hazard: Readonly<{ hitbox: Readonly<LogicalHitbox> }>,
  runState: Readonly<RunMotionState>,
  playerScreenX: number,
  verticalProjection: PrototypeVerticalOffsetOrProjection = 0,
): LogicalHitbox => {
  if (!Number.isFinite(runState.distance) || !Number.isFinite(playerScreenX)) {
    throw new RangeError('Run distance and player screen position must be finite.');
  }

  const horizontalOffset = playerScreenX - runState.distance;

  return {
    left: hazard.hitbox.left + horizontalOffset,
    right: hazard.hitbox.right + horizontalOffset,
    top: projectLogicalYToScreen(hazard.hitbox.top, verticalProjection),
    bottom: projectLogicalYToScreen(hazard.hitbox.bottom, verticalProjection),
  };
};
