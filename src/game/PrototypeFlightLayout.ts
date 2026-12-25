import type { ViewportSnapshot } from '../core/ViewportService';
import type { VerticalFlightBounds } from '../systems/VerticalFlightSimulation';
import { CORRIDOR_HEIGHT, getCorridorTop } from './Stage';

export interface PrototypePlayerLogicalVerticalExtents {
  bottom: number;
  top: number;
}

/** Gameplay footprint around the player's position anchor; her drawing may extend beyond it. */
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

/** Screen position of logical height 0. Player, hazards and street share it; nothing is scaled. */
export const getPrototypeVerticalProjection = (
  viewport: Pick<ViewportSnapshot, 'height'>,
): number => getCorridorTop(viewport.height);

/** Projects a logical vertical coordinate to presentation screen space. */
export const projectLogicalYToScreen = (logicalY: number, offsetY: number): number => {
  const screenY = offsetY + logicalY;
  if (!Number.isFinite(screenY)) {
    throw new RangeError('Vertical position and offset must be finite.');
  }
  return screenY;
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
