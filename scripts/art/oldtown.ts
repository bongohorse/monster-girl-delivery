import { DISTRICT_LAYER_SCALES, STREET_WALL_SCALE } from '../../src/entities/GameArt';
import { loadPainted } from './painted';
import {
  overRaster,
  type Point3,
  type Raster,
  resizeRaster,
  tintRaster,
  trimRaster,
} from './raster';
import { blurStrip, closeSeam, cropRows, joinRasters, mirrorRaster } from './strips';

/** Strips of the old town that need more than cutting to size. */

/** Column of the wall that covers the drain, as shares of the painted street. */
const DRAIN = { from: 0.555, source: 0.15, to: 0.68 } as const;

/** The same wall without its one eye-catcher, so the drain does not return on every screen. */
const coverDrain = (street: Raster): Raster => {
  const data = Buffer.from(street.data);
  const from = Math.round(street.width * DRAIN.from);
  const to = Math.round(street.width * DRAIN.to);
  const shift = from - Math.round(street.width * DRAIN.source);
  const feather = Math.round(street.width * 0.012);
  // The paving slabs on top stay as they are.
  for (let y = Math.round(street.height * 0.33); y < street.height; y += 1) {
    for (let x = from; x < to; x += 1) {
      const share = Math.min(1, (x - from) / feather, (to - x) / feather);
      const at = (y * street.width + x) * 4;
      for (let c = 0; c < 4; c += 1) {
        data[at + c] = Math.round(
          (street.data[at + c] ?? 0) * (1 - share) + (street.data[at - shift * 4 + c] ?? 0) * share,
        );
      }
    }
  }
  return { ...street, data };
};

/** Larger stones than the layer is tall; the lowest row of the wall stays out of the picture. */
const STREET_PAINTED_HEIGHT = 92;

/** The wall meets its own mirror image on both sides, which repeats without a seam. */
export const createOldTownWall = async (height: number): Promise<Raster> => {
  const pixels = STREET_WALL_SCALE;
  const source = trimRaster(await loadPainted('oldtown/street'));
  const wall = await resizeRaster(source, (STREET_PAINTED_HEIGHT * pixels) / source.height);
  const street = joinRasters(wall, mirrorRaster(coverDrain(wall)));
  return cropRows(street, Math.round(height * pixels));
};

const SKYLINE_HEIGHT = 215;

/** Pulls the gray towers into the violet of the sky. */
const SKYLINE_LIGHT: Point3 = [0.74, 0.68, 0.92];

export const createOldTownSkyline = async (): Promise<Raster> => {
  const pixels = DISTRICT_LAYER_SCALES.mid;
  const source = trimRaster(await loadPainted('oldtown/skyline'));
  const city = await resizeRaster(source, (SKYLINE_HEIGHT * pixels) / source.height);
  return tintRaster(closeSeam(city, Math.round(city.width * 0.06)), SKYLINE_LIGHT);
};

/** Drop of the garland; both rope ends sit at the same height, so it repeats without a seam. */
const GARLAND_HEIGHT = 53;
/** Reach of the light around a lantern, and the room it needs below the garland. */
const LANTERN_GLOW = { alpha: 0.62, color: [255, 158, 66], reach: 13 } as const;
/** The middle of the paper, where the flame stands, is nearly white. */
const LANTERN_FLAME = [255, 240, 186] as const;

/** The painting shows the lanterns unlit: their paper starts to shine and light falls around them. */
const lightLanterns = (garland: Raster, pixelsPerUnit: number): Raster => {
  const { width } = garland;
  const height = garland.height + Math.round(LANTERN_GLOW.reach * pixelsPerUnit);
  const strip = Buffer.alloc(width * height * 4);
  garland.data.copy(strip);
  const paper = new Float32Array(width * height);
  for (let i = 0; i < paper.length; i += 1) {
    const [r = 0, , b = 0, alpha = 0] = strip.subarray(i * 4, i * 4 + 4);
    if (alpha > 200 && r > 110 && r > b * 1.35) paper[i] = 1;
  }
  const flame = blurStrip(paper, width, height, Math.round(1.6 * pixelsPerUnit));
  const light = blurStrip(paper, width, height, Math.round(3.6 * pixelsPerUnit));
  const glow = Buffer.alloc(strip.length);
  for (let i = 0; i < paper.length; i += 1) {
    const heat = paper[i] === 1 ? Math.min(1, 0.16 + (flame[i] ?? 0) ** 2 * 0.72) : 0;
    for (let c = 0; c < 3; c += 1) {
      const color = strip[i * 4 + c] ?? 0;
      strip[i * 4 + c] = Math.round(color + ((LANTERN_FLAME[c] ?? 0) - color) * heat);
      glow[i * 4 + c] = LANTERN_GLOW.color[c] ?? 0;
    }
    glow[i * 4 + 3] = Math.round(Math.min(1, (light[i] ?? 0) * 2) * LANTERN_GLOW.alpha * 255);
  }
  return overRaster({ data: glow, height, width }, { data: strip, height, width });
};

export const createOldTownGarland = async (): Promise<Raster> => {
  const garland = trimRaster(await loadPainted('oldtown/garland'));
  const pixelsPerUnit = DISTRICT_LAYER_SCALES.ceiling;
  const scale = (GARLAND_HEIGHT * pixelsPerUnit) / garland.height;
  return lightLanterns(await resizeRaster(garland, scale), pixelsPerUnit);
};
