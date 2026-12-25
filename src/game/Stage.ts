/**
 * The stage is the visible slice of the world in logical units. Every device shows the same flight
 * corridor at the same relative size, composed for a modern phone in landscape. Narrower windows
 * (16:9, tablets) keep that width and gain scenery above and below; they never gain flight room.
 */
export const STAGE_HEIGHT = 480;
export const STAGE_MINIMUM_WIDTH = 1_000;

/** Authored height of the flight corridor, from the lowest ceiling edge to the street. */
export const CORRIDOR_HEIGHT = 390;
/** Scenery always visible above the corridor. The rest of the stage height is street. */
export const STAGE_HEADROOM = 26;
/**
 * The picture never shakes further than this. Everything that fills the screen reaches further
 * beyond its edges, so a shake never uncovers the empty canvas.
 */
export const LARGEST_SHAKE = 15;
/** Share of the extra height that a narrow window adds above the corridor. */
const EXTRA_HEIGHT_ABOVE = 0.5;

export interface StageSize {
  /** CSS pixels per logical unit. */
  readonly cssScale: number;
  readonly height: number;
  readonly width: number;
}

export const resolveStageSize = (cssWidth: number, cssHeight: number): Readonly<StageSize> => {
  const width = Number.isFinite(cssWidth) && cssWidth > 0 ? cssWidth : 1;
  const height = Number.isFinite(cssHeight) && cssHeight > 0 ? cssHeight : 1;
  const cssScale = Math.min(height / STAGE_HEIGHT, width / STAGE_MINIMUM_WIDTH);
  return Object.freeze({ cssScale, height: height / cssScale, width: width / cssScale });
};

/** Screen position of the corridor's top edge, which is logical height 0. */
export const getCorridorTop = (stageHeight: number): number =>
  STAGE_HEADROOM + Math.max(0, stageHeight - STAGE_HEIGHT) * EXTRA_HEIGHT_ABOVE;

/** Screen position of the street surface, where the corridor ends. */
export const getStreetTop = (stageHeight: number): number =>
  getCorridorTop(stageHeight) + CORRIDOR_HEIGHT;
