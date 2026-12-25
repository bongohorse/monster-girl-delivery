import { LARGEST_SHAKE } from '../game/Stage';

/**
 * The street seen from slightly above. The line her feet touch keeps the scale of the run; behind it
 * everything is drawn a little smaller and passes slower, in front of it larger and faster. All
 * lengths are logical units, `rise` counts upwards on the screen from the feet line.
 */

/** Edges of the pavement, and the wall below its front edge. */
export const PAVEMENT_BACK = 31;
export const PAVEMENT_FRONT = -25;
export const STREET_BOTTOM = -66;

/** The eye above the street and in front of the feet line. Lower and closer looks steeper. */
const EYE = { distance: 330, height: 172 } as const;

const middle = (PAVEMENT_BACK + STREET_BOTTOM) / 2;
const reach = Math.hypot(EYE.distance, EYE.height);
const pitch = Math.atan2(EYE.height, EYE.distance) + Math.asin(-middle / reach);
/** Distance of the picture plane: chosen so that the feet line is drawn at its own size. */
const focus = Math.sqrt(reach ** 2 - middle ** 2);
const horizon = focus * Math.tan(pitch) + middle;
/** Everything on the street shrinks towards this height above the feet line. */
export const STREET_HORIZON = horizon;

/** Shown beyond every edge of the street, for a shaken picture. */
export const STREET_MARGIN = LARGEST_SHAKE + 1;
/** Camera for a picture of the street from its back edge to `STREET_BOTTOM`, margins included. */
export const STREET_CAMERA = Object.freeze({
  fieldOfView:
    (2 * Math.atan(((PAVEMENT_BACK - STREET_BOTTOM) / 2 + STREET_MARGIN) / focus) * 180) / Math.PI,
  pitch: -pitch,
  y: EYE.height,
  z: EYE.distance,
});

/** Size, and speed, of what stands on the street at `rise`. */
export const getStreetScale = (rise: number): number => 1 - rise / horizon;

/** Place of `rise` on the ground: 0 at the feet line, negative behind it. */
export const getStreetDepth = (rise: number): number =>
  EYE.distance - EYE.height / Math.tan(pitch - Math.atan((rise - middle) / focus));

/** The lake reaches much further back than the pavement: its shore stands this high on the screen. */
export const WATER_HORIZON = 70;
/** A little above the shore, so distant boats still move. */
const WATER_VANISHING = 94;

/** Size, and speed, of what swims on the lake at `rise`. */
export const getWaterScale = (rise: number): number => 1 - rise / WATER_VANISHING;
