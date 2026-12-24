import type { ViewportSnapshot } from '../core/ViewportService';
import type { VerticalFlightBounds } from '../systems/VerticalFlightSimulation';
import { CORRIDOR_HEIGHT, getCorridorTop } from './Stage';

export interface PrototypePlayerLogicalVerticalExtents {
  bottom: number;
  top: number;
}

/**
 * Temporary M1 gameplay footprint around the player's position anchor.
 * Decorative placeholder details may extend beyond this body-sized footprint.
 */
export const PROTOTYPE_PLAYER_LOGICAL_VERTICAL_EXTENTS: Readonly<PrototypePlayerLogicalVerticalExtents> =
  Object.freeze({
    top: 28,
    bottom: 28,
  });

/** Flight bounds of every run. The stage shows them completely on every supported screen. */
export const PROTOTYPE_LOGICAL_FLIGHT_BOUNDS: Readonly<VerticalFlightBounds> = Object.freeze({
  ceilingY: PROTOTYPE_PLAYER_LOGICAL_VERTICAL_EXTENTS.top,
  floorY: CORRIDOR_HEIGHT - PROTOTYPE_PLAYER_LOGICAL_VERTICAL_EXTENTS.bottom,
});

/**
 * Seven tenths of the stage show what is coming (#464): 1.2 seconds at the highest speed. The rest
 * gives the courier, her dragon and what she leaves behind a place on the screen.
 */
const PLAYER_X_FRACTION = 0.3;

/**
 * Run units behind the courier after which nothing can be seen any more, on the widest phone with a
 * camera notch. Whatever leaves the run earlier would vanish in plain sight.
 */
export const BEHIND_COURIER_DISTANCE = 420;

const sanitizeExtent = (value: number): number => (Number.isFinite(value) ? Math.max(0, value) : 0);

export interface PrototypeVerticalProjection {
  readonly offsetY: number;
  readonly scaleY: number;
}

export type PrototypeVerticalOffsetOrProjection = number | Readonly<PrototypeVerticalProjection>;

export const resolveVerticalProjection = (
  projectionOrOffset: PrototypeVerticalOffsetOrProjection = 0,
): PrototypeVerticalProjection => {
  if (typeof projectionOrOffset === 'number') {
    if (!Number.isFinite(projectionOrOffset)) {
      throw new RangeError('Vertical offset must be a finite number.');
    }
    return { offsetY: projectionOrOffset, scaleY: 1 };
  }
  if (
    !Number.isFinite(projectionOrOffset.offsetY) ||
    !Number.isFinite(projectionOrOffset.scaleY) ||
    projectionOrOffset.scaleY <= 0
  ) {
    throw new RangeError('Vertical projection must have finite values and positive scaleY.');
  }
  return projectionOrOffset;
};

/** Places the corridor on the stage. Player, hazards and street share this projection. */
export const getPrototypeVerticalProjection = (
  viewport: Pick<ViewportSnapshot, 'height'>,
): PrototypeVerticalProjection => ({ offsetY: getCorridorTop(viewport.height), scaleY: 1 });

/**
 * Projects a logical vertical coordinate to presentation screen space.
 */
export const projectLogicalYToScreen = (
  logicalY: number,
  projectionOrOffset: PrototypeVerticalOffsetOrProjection = 0,
): number => {
  if (!Number.isFinite(logicalY)) {
    throw new RangeError('logicalY must be a finite number.');
  }
  const projection = resolveVerticalProjection(projectionOrOffset);
  return projection.offsetY + logicalY * projection.scaleY;
};

/** Keeps the prototype anchor inside the horizontal safe area in either orientation. */
export const getPrototypePlayerX = (
  viewport: Pick<ViewportSnapshot, 'width' | 'safeArea'>,
): number => {
  const width = sanitizeExtent(viewport.width);
  const safeLeft = Math.min(width, sanitizeExtent(viewport.safeArea.left));
  const safeRight = Math.min(width - safeLeft, sanitizeExtent(viewport.safeArea.right));
  const safeWidth = Math.max(0, width - safeLeft - safeRight);

  return safeLeft + safeWidth * PLAYER_X_FRACTION;
};
