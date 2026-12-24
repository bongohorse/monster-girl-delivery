import { DISTRICT_LOOKS } from '../../src/entities/DistrictLooks';
import {
  DISTRICT_LAYER_SCALES,
  type District,
  type DistrictLayer,
  SCENERY_ATLAS_SCALE,
  STREET_WALL_SCALE,
} from '../../src/entities/GameArt';
import { createOldTownGarland, createOldTownSkyline, createOldTownWall } from './oldtown';
import { loadPainted, loadSprite, type PaintedEntry } from './painted';
import {
  fitRaster,
  overRaster,
  type Point3,
  type Raster,
  reliefRaster,
  resizeRaster,
  tintRaster,
  trimRaster,
} from './raster';
import {
  closeSeam,
  cropRows,
  evenLight,
  joinRasters,
  mirrorRaster,
  raiseStrip,
  shadeFoot,
} from './strips';

/** Everything the districts show behind and below the play plane, from their paintings. */

const MOON_HEIGHT = 108;
/** Night gathers at the foot of whatever stands on the street. */
const FOOT_SHADE = { most: 70, share: 0.3 } as const;

/** Haze that a painting left around its subject would show as a pale box. */
const clearHaze = (raster: Raster): Raster => {
  const data = Buffer.from(raster.data);
  for (let i = 3; i < data.length; i += 4) if ((data[i] ?? 0) < 26) data[i] = 0;
  return { ...raster, data };
};

/** Buildings and objects of a district stand on their lower edge; the moon hangs free. */
export const createScenerySprites = async (
  district: District,
): Promise<ReadonlyArray<PaintedEntry>> => {
  const { buildings, furniture, ground, moon } = DISTRICT_LOOKS[district];
  const heights = new Map(
    [...buildings.kinds, ...furniture.kinds].map(({ frame, height }) => [frame, height] as const),
  );
  const standing = [...heights].map(async ([name, height]) => {
    const sprite = clearHaze(await loadSprite(`${district}/${name}`, height, SCENERY_ATLAS_SCALE));
    const shade = Math.min(FOOT_SHADE.most, height * FOOT_SHADE.share) * SCENERY_ATLAS_SCALE;
    return {
      name,
      pivot: { x: 0.5, y: 1 },
      raster: ground === 'water' ? sprite : shadeFoot(sprite, shade),
    };
  });
  const sprites: PaintedEntry[] = await Promise.all(standing);
  if (moon) {
    const raster = await loadSprite('oldtown/moon', MOON_HEIGHT, SCENERY_ATLAS_SCALE);
    sprites.push({ name: 'moon', raster });
  }
  return sprites;
};

interface StripSource {
  readonly file: string;
  /** Height of what is painted, in logical units. */
  readonly height: number;
  /** Takes light out of a painting that would compete with hazards and coins. */
  readonly light?: Point3;
  /** Rows of plain ground added below, for shapes that should look over something. */
  readonly lift?: number;
  /** Share of the width in which both ends fade into each other, so the strip repeats. */
  readonly seam: number;
}

const SKY_WIDTH = 1_400;
const SKY_HEIGHT = 430;
const SKY_SEAM = 0.12;
/** Share of the sky painting above the part that is shown. */
const SKY_TOPS: Readonly<Record<District, number>> = {
  bridge: 0.3,
  castle: 0.12,
  cave: 0.02,
  forest: 0.2,
  lake: 0.3,
  oldtown: 0.17,
  rooftops: 0.3,
  winter: 0.24,
};

const STRIPS: Readonly<
  Record<Exclude<District, 'oldtown'>, Readonly<Partial<Record<DistrictLayer, StripSource>>>>
> = {
  bridge: {
    mid: { file: 'mountains', height: 226, lift: 24, seam: 0.05 },
    near: { file: 'hills', height: 150, seam: 0.05 },
    rail: { file: 'railing', height: 46, seam: 0.004 },
  },
  castle: {
    ceiling: { file: 'lanterns', height: 60, seam: 0.012 },
    mid: { file: 'windows', height: 318, light: [0.62, 0.62, 0.72], seam: 0.006 },
  },
  cave: {
    ceiling: { file: 'lanterns', height: 60, seam: 0.004 },
    mid: { file: 'mushrooms', height: 236, seam: 0.03 },
  },
  forest: {
    ceiling: { file: 'leaves', height: 58, seam: 0.05 },
    mid: { file: 'trees', height: 312, seam: 0.05 },
  },
  lake: { mid: { file: 'shore', height: 104, seam: 0.05 } },
  rooftops: {
    ceiling: { file: 'bunting', height: 56, seam: 0.004 },
    mid: { file: 'skyline', height: 216, seam: 0.05 },
  },
  winter: {
    ceiling: { file: 'garland', height: 54, seam: 0.012 },
    mid: { file: 'mountains', height: 206, seam: 0.05 },
  },
};

const createSky = async (district: District): Promise<Raster> => {
  const pixels = DISTRICT_LAYER_SCALES.far;
  const source = await loadPainted(`${district}/sky`);
  const sky = await resizeRaster(source, (SKY_WIDTH * pixels) / source.width);
  const strip = cropRows(
    sky,
    Math.round(SKY_HEIGHT * pixels),
    Math.round(sky.height * SKY_TOPS[district]),
  );
  // One lit corner on a wall would come back with every repeat.
  const even = district === 'castle' ? evenLight(strip) : strip;
  return closeSeam(even, Math.round(sky.width * SKY_SEAM));
};

const createStrip = async (
  district: District,
  layer: DistrictLayer,
  { file, height, lift = 0, light, seam }: Readonly<StripSource>,
): Promise<Raster> => {
  const pixels = DISTRICT_LAYER_SCALES[layer];
  const source = trimRaster(clearHaze(await loadPainted(`${district}/${file}`)));
  const sized = await resizeRaster(source, (height * pixels) / source.height);
  const closed = closeSeam(sized, Math.max(1, Math.round(sized.width * seam)));
  const strip = light ? tintRaster(closed, light) : closed;
  return lift === 0 ? strip : raiseStrip(strip, Math.round(lift * pixels));
};

const WALL_HEIGHT = 72;
/** Height of the whole painted wall; what is more than the layer stays below the screen. */
const WALL_PAINTED_HEIGHTS: Readonly<Record<Exclude<District, 'lake' | 'oldtown'>, number>> = {
  bridge: 88,
  castle: 84,
  cave: 82,
  forest: 72,
  rooftops: 108,
  winter: 86,
};
/** Both ends of a painted wall are often rounded off. */
const WALL_CUT = 0.012;
/** What shows through the arches of the bridge. */
const BELOW_BRIDGE: Readonly<{ bottom: Point3; top: Point3 }> = {
  bottom: [24, 28, 66],
  top: [58, 60, 124],
};

const fillBehind = (raster: Raster, { bottom, top }: typeof BELOW_BRIDGE): Raster => {
  const data = Buffer.alloc(raster.data.length);
  for (let y = 0; y < raster.height; y += 1) {
    const share = y / raster.height;
    for (let x = 0; x < raster.width; x += 1) {
      const at = (y * raster.width + x) * 4;
      for (let c = 0; c < 3; c += 1) {
        data[at + c] = Math.round((top[c] ?? 0) * (1 - share) + (bottom[c] ?? 0) * share);
      }
      data[at + 3] = 255;
    }
  }
  return overRaster({ ...raster, data }, raster);
};

const cutSides = (raster: Raster, share: number): Raster => {
  const cut = Math.round(raster.width * share);
  const width = raster.width - cut * 2;
  const data = Buffer.alloc(width * raster.height * 4);
  for (let y = 0; y < raster.height; y += 1) {
    const from = (y * raster.width + cut) * 4;
    raster.data.copy(data, y * width * 4, from, from + width * 4);
  }
  return { data, height: raster.height, width };
};

/** A wall meets its own mirror image on both sides, which repeats without a seam. */
const createWall = async (district: Exclude<District, 'lake' | 'oldtown'>): Promise<Raster> => {
  const source = cutSides(trimRaster(await loadPainted(`${district}/wall`)), WALL_CUT);
  const scale = (WALL_PAINTED_HEIGHTS[district] * STREET_WALL_SCALE) / source.height;
  const wall = await resizeRaster(source, scale);
  const strip = cropRows(
    joinRasters(wall, mirrorRaster(wall)),
    Math.min(wall.height, Math.round(WALL_HEIGHT * STREET_WALL_SCALE)),
  );
  return fillBehind(
    strip,
    district === 'bridge' ? BELOW_BRIDGE : { bottom: [16, 12, 24], top: [16, 12, 24] },
  );
};

/** Shade below the houses: share of the depth it covers, and the light that is left at the wall. */
const HOUSE_SHADE = { depth: 0.34, least: 0.42 } as const;
/** Bright places keep soft shadows. */
const LEAST_LIGHT: Readonly<Partial<Record<District, number>>> = {
  bridge: 0.62,
  rooftops: 0.7,
  winter: 0.68,
};

/** The pavement from above, in a size the GPU can repeat and shrink on its own. */
const createPavement = async (district: District) => {
  const painted = await loadPainted(`${district}/pavement`);
  // The old town was painted to repeat; the others meet their own mirror image.
  const stone = await fitRaster(
    district === 'oldtown' ? painted : joinRasters(painted, mirrorRaster(painted)),
    district === 'oldtown' ? 1_024 : 2_048,
    district === 'oldtown' ? 512 : 256,
  );
  const relief = await reliefRaster(stone, 9);
  const data = Buffer.from(stone.data);
  const shaded = Math.round(stone.height * HOUSE_SHADE.depth);
  const least = LEAST_LIGHT[district] ?? HOUSE_SHADE.least;
  for (let y = 0; y < shaded; y += 1) {
    const light = 1 - (1 - least) * (1 - y / shaded) ** 2;
    for (let i = y * stone.width * 4; i < (y + 1) * stone.width * 4; i += 1) {
      if (i % 4 < 3) data[i] = Math.round((data[i] ?? 0) * light);
    }
  }
  return { relief, surface: { ...stone, data } };
};

/** Every texture of a district except its atlas, by the name of its file. */
export const createSceneryTextures = async (
  district: District,
): Promise<Readonly<Record<string, Raster>>> => {
  const textures: Record<string, Raster> = { far: await createSky(district) };
  if (district === 'oldtown') {
    textures.ceiling = await createOldTownGarland();
    textures.mid = await createOldTownSkyline();
  } else {
    for (const layer of DISTRICT_LOOKS[district].layers) {
      const source = STRIPS[district][layer];
      if (source) textures[layer] = await createStrip(district, layer, source);
    }
  }
  if (district === 'lake') return textures;
  const { relief, surface } = await createPavement(district);
  textures.pavement = surface;
  textures['pavement-n'] = relief;
  textures.wall =
    district === 'oldtown' ? await createOldTownWall(WALL_HEIGHT) : await createWall(district);
  return textures;
};
