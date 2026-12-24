import { DISTRICT_LAYER_SCALES, SCENERY_ATLAS_SCALE } from '../../src/entities/GameArt';
import { CORRIDOR_HEIGHT } from '../../src/game/Stage';
import {
  loadRaster,
  outlineRaster,
  overRaster,
  type Point3,
  type Raster,
  resizeRaster,
  tintRaster,
  trimRaster,
} from './raster';

/**
 * Painted artwork: full-size images below `assets/source/painted`, scaled into the runtime atlases.
 */
const SOURCE = 'assets/source/painted';
const INK: Point3 = [18, 10, 26];

export interface PaintedEntry {
  readonly name: string;
  /** Origin inside the image, 0 to 1 on both axes; the center when absent. */
  readonly pivot?: Readonly<{ x: number; y: number }>;
  readonly raster: Raster;
}

export const loadPainted = (file: string): Promise<Raster> => loadRaster(`${SOURCE}/${file}.webp`);

/** Trims the empty margin and scales the visible image to `height` logical units. */
const loadSprite = async (file: string, height: number, pixelsPerUnit: number): Promise<Raster> => {
  const source = trimRaster(await loadPainted(file), 1);
  return resizeRaster(source, (height * pixelsPerUnit) / source.height);
};

/** Middle of what touches the ground, so an outstretched arm does not push a figure aside. */
const findStand = ({ data, height, width }: Raster): number => {
  let left = width;
  let right = 0;
  for (let y = Math.floor(height * 0.93); y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if ((data[(y * width + x) * 4 + 3] ?? 0) < 128) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
    }
  }
  return (left + right) / 2;
};

/** Poses share one canvas; feet and height of the first pose place all of them. */
const loadPoses = async (
  name: string,
  poses: ReadonlyArray<string>,
  height: number,
  pixelsPerUnit: number,
): Promise<ReadonlyArray<PaintedEntry>> => {
  const images = await Promise.all(poses.map((pose) => loadPainted(`residents/${name}-${pose}`)));
  const base = trimRaster(images[0] as Raster);
  const scale = (height * pixelsPerUnit) / base.height;
  const anchor = { x: base.x + findStand(base), y: base.y + base.height };
  return Promise.all(
    images.map(async (image, index) => {
      const trimmed = trimRaster(image, 6);
      return {
        name: `resident-${name}-${poses[index]}`,
        pivot: {
          x: (anchor.x - trimmed.x) / trimmed.width,
          y: (anchor.y - trimmed.y) / trimmed.height,
        },
        raster: await outlineFigure(await resizeRaster(trimmed, scale)),
      };
    }),
  );
};

const outlineFigure = async (raster: Raster): Promise<Raster> => outlineRaster(raster, 0.8, INK);

/**
 * Half a revolution: both faces carry the same stamp, so the second half would repeat the first.
 * `COIN_FRAMES` in the game plays these in order. The coin lingers on its face and whips over the
 * edge, so a formation keeps its shape while every coin turns all the way round.
 */
const COIN_ANGLES = [0, 8, 17, 28, 44, 66, 90, 114, 136, 152, 163, 172] as const;
/** Thickness of the coin compared with its height. */
const COIN_THICKNESS = 0.16;
const RIM_GOLD = [232, 142, 30] as const;

/** Plain gold in the shape of the face, brightest at half height where a round rim faces the light. */
const createCoinRim = (face: Raster): Raster => {
  const data = Buffer.from(face.data);
  for (let y = 0; y < face.height; y += 1) {
    const light = 0.62 + 0.38 * Math.sin((Math.PI * (y + 0.5)) / face.height);
    for (let x = 0; x < face.width; x += 1) {
      const at = (y * face.width + x) * 4;
      RIM_GOLD.forEach((value, channel) => {
        data[at + channel] = Math.round(value * light);
      });
    }
  }
  return { ...face, data };
};

/** The face narrows, the rim comes into view, and the other face opens up on the far side. */
const createCoinTurns = async (height: number, pixelsPerUnit: number) => {
  const face = await loadSprite('pickups/coin', height, pixelsPerUnit);
  const size = face.height + 4;
  const place = (raster: Raster, left: number): Raster => {
    const data = Buffer.alloc(size * size * 4);
    for (let y = 0; y < raster.height; y += 1) {
      for (let x = 0; x < raster.width; x += 1) {
        const column = x + Math.round(left);
        if (column < 0 || column >= size) continue;
        raster.data.copy(
          data,
          ((y + 2) * size + column) * 4,
          (y * raster.width + x) * 4,
          (y * raster.width + x + 1) * 4,
        );
      }
    }
    return { data, height: size, width: size };
  };
  return Promise.all(
    COIN_ANGLES.map(async (degrees, index) => {
      const angle = (degrees * Math.PI) / 180;
      const share = Math.max(0.04, Math.abs(Math.cos(angle)));
      const thickness = Math.sin(angle) * size * COIN_THICKNESS;
      const side = degrees > 90 ? -1 : 1;
      const turned = await resizeRaster(face, 1, share);
      const left = (size - turned.width) / 2;
      const rim = createCoinRim(turned);
      let coin = place(rim, left + (side * thickness) / 2);
      for (let step = 1; step <= Math.ceil(thickness); step += 1) {
        const shift = Math.max(-thickness / 2, thickness / 2 - step);
        coin = overRaster(coin, place(rim, left + side * shift));
      }
      // The face catches the light while it opens and loses it while it turns away.
      const light = 1 - Math.sin(angle) * (degrees > 90 ? 0.02 : 0.2);
      const lit = tintRaster(turned, [light, light, light]);
      return {
        name: `coin-${index}`,
        raster: outlineRaster(
          share > 0.05 ? overRaster(coin, place(lit, left - (side * thickness) / 2)) : coin,
          0.8,
          INK,
        ),
      };
    }),
  );
};

/** One sign in two colors: red follows the courier, amber has locked on. */
const createWarnings = async (height: number, pixelsPerUnit: number) => {
  const red = await loadSprite('hazards/missile-warning', height, pixelsPerUnit);
  const data = Buffer.from(red.data);
  for (let i = 0; i < data.length; i += 4) {
    const [r = 0, g = 0, b = 0] = data.subarray(i, i + 3);
    // Only red turns yellow; the white rocket and the dark contour stay.
    data[i + 1] = Math.round(g + Math.max(0, r - Math.max(g, b)) * 0.66);
  }
  return [
    { name: 'missile-warning', raster: red },
    { name: 'missile-lock', raster: { ...red, data } },
  ];
};

/** From shadow to highlight: what polished gold does with the light of the painting. */
type GoldStop = readonly [light: number, color: Point3];
const DARK_GOLD: GoldStop = [0, [38, 14, 4]];
const WHITE_GOLD: GoldStop = [1.01, [255, 253, 240]];
const GOLD: ReadonlyArray<GoldStop> = [
  DARK_GOLD,
  [0.22, [120, 54, 8]],
  [0.42, [214, 128, 14]],
  [0.56, [255, 186, 30]],
  [0.72, [255, 220, 84]],
  [0.88, [255, 243, 176]],
  WHITE_GOLD,
];

/** The piggy bank was painted pink. Only its pink skin turns to gold; coin, eyes and horns stay. */
const createGoldenPig = async (height: number, pixelsPerUnit: number): Promise<Raster> => {
  const pink = await loadSprite('pickups/piggy-bank', height, pixelsPerUnit);
  const data = Buffer.from(pink.data);
  for (let i = 0; i < data.length; i += 4) {
    const [r = 0, g = 0, b = 0] = data.subarray(i, i + 3);
    const skin = r >= b * 0.75 ? Math.max(0, Math.min(1, (b - g) / 34)) : 0;
    if (skin === 0) continue;
    const lightness = (0.3 * r + 0.59 * g + 0.11 * b) / 255;
    const light = Math.max(0, Math.min(1, (lightness - 0.54) * 1.5 + 0.56));
    const above = GOLD.findIndex(([stop]) => stop > light);
    const [to, bright] = GOLD[above] ?? WHITE_GOLD;
    const [from, dark] = GOLD[above - 1] ?? DARK_GOLD;
    for (let c = 0; c < 3; c += 1) {
      const gold =
        (dark[c] ?? 0) + (((bright[c] ?? 0) - (dark[c] ?? 0)) * (light - from)) / (to - from);
      data[i + c] = Math.round((data[i + c] ?? 0) * (1 - skin) + gold * skin);
    }
  }
  return { ...pink, data };
};

/** The first pose sets size and place of all others. */
const RESIDENT_POSES = ['wave', 'happy', 'sad', 'walk'] as const;

/** Painted sprites of the main atlas. Heights are logical units at the size the game shows them. */
export const createPaintedSprites = async (
  pixelsPerUnit: number,
): Promise<ReadonlyArray<PaintedEntry>> => {
  const sprite = async (
    name: string,
    file: string,
    height: number,
    pivot?: PaintedEntry['pivot'],
  ): Promise<PaintedEntry> => ({
    name,
    ...(pivot ? { pivot } : {}),
    raster: await loadSprite(file, height, pixelsPerUnit),
  });
  const groups = await Promise.all([
    Promise.all([
      sprite('spike-mine', 'hazards/mine-eye', 78),
      sprite('spike-mine-jaw', 'hazards/mine-jaw', 78),
      sprite('zapper-node', 'hazards/zapper-node', 61),
      sprite('laser-emitter', 'hazards/laser-emitter', 50),
      sprite('gem', 'pickups/gem', 33),
      sprite('parcel', 'pickups/parcel', 42),
      sprite('parcel-alive', 'pickups/parcel-alive', 44),
      createGoldenPig(48, pixelsPerUnit).then((raster) => ({ name: 'piggy-bank', raster })),
      sprite('piggy-wing', 'pickups/piggy-wing', 30),
      sprite('doorstep', 'pickups/doorstep', 56),
      sprite('dragon-lantern', 'dragon/lantern', 88),
      sprite('dragon-head', 'dragon/head', 74),
      // The body turns around its own middle; the fin stands on top of it.
      sprite('dragon-body', 'dragon/body', 40, { x: 0.5, y: 0.6 }),
      sprite('dragon-tail', 'dragon/tail', 28, { x: 0.7, y: 0.5 }),
    ]),
    createWarnings(56, pixelsPerUnit),
    createCoinTurns(28, pixelsPerUnit),
    loadPoses('slime', RESIDENT_POSES, 80, pixelsPerUnit),
    loadPoses('gorgon', RESIDENT_POSES, 82, pixelsPerUnit),
  ]);
  return groups.flat();
};

const HOUSES = [
  ['house-a', 338],
  ['house-b', 352],
  ['house-c', 306],
  ['house-d', 150],
] as const;

/** Night gathers at the foot of a wall; it also hides where houses and pavement slide apart. */
const shadeFoot = (raster: Raster, height: number): Raster => {
  const next = Buffer.from(raster.data);
  for (let y = Math.max(0, raster.height - height); y < raster.height; y += 1) {
    const share = 1 - (raster.height - y) / height;
    const light = 1 - 0.55 * share * share;
    for (let i = y * raster.width * 4; i < (y + 1) * raster.width * 4; i += 4) {
      for (let c = 0; c < 3; c += 1) next[i + c] = Math.round((next[i + c] ?? 0) * light);
    }
  }
  return { ...raster, data: next };
};

const FURNITURE = [
  ['lantern', 186],
  ['tree', 196],
  ['stall', 128],
  ['crates', 96],
] as const;
const MOON_HEIGHT = 108;

/** Buildings and street furniture of the old town stand on their lower edge; the moon hangs free. */
export const createScenerySprites = async (): Promise<ReadonlyArray<PaintedEntry>> => {
  const standing = [...HOUSES, ...FURNITURE].map(async ([name, height]) => ({
    name,
    pivot: { x: 0.5, y: 1 },
    raster: shadeFoot(
      await loadSprite(`oldtown/${name}`, height, SCENERY_ATLAS_SCALE),
      Math.min(70, height * 0.3) * SCENERY_ATLAS_SCALE,
    ),
  }));
  const moon = loadSprite('oldtown/moon', MOON_HEIGHT, SCENERY_ATLAS_SCALE);
  return [...(await Promise.all(standing)), { name: 'moon', raster: await moon }];
};

const SKY_WIDTH = 1_400;
const SKY_HEIGHT = 430;
const HAZE: Point3 = [52, 44, 104];

/** A quiet second row of the same houses fills the gaps of the street. */
export const createBackRow = async (height: number, pixelsPerUnit: number): Promise<Raster> => {
  const row = [
    ['house-b', 0.86],
    ['house-a', 0.94],
    ['house-c', 0.98],
    ['house-a', 0.8],
    ['house-b', 0.92],
    ['house-c', 0.84],
  ] as const;
  const sizes = Object.fromEntries(HOUSES);
  const images = await Promise.all(
    row.map(([name, scale]) =>
      loadSprite(`oldtown/${name}`, (sizes[name] ?? 300) * scale, pixelsPerUnit),
    ),
  );
  const step = images.map(({ width }) => Math.round(width * 0.9));
  const width = step.reduce((sum, value) => sum + value, 0);
  const rows = Math.round(height * pixelsPerUnit);
  let strip: Raster = { data: Buffer.alloc(width * rows * 4), height: rows, width };
  let left = 0;
  images.forEach((image, index) => {
    const layer = Buffer.alloc(width * rows * 4);
    for (let y = 0; y < image.height; y += 1) {
      for (let x = 0; x < image.width; x += 1) {
        const from = (y * image.width + x) * 4;
        const alpha = image.data[from + 3] ?? 0;
        if (alpha === 0) continue;
        const to = ((rows - image.height + y) * width + ((left + x) % width)) * 4;
        // Night air: shapes and lit windows survive, contrast and color mostly do not.
        for (let c = 0; c < 3; c += 1) {
          layer[to + c] = Math.round((image.data[from + c] ?? 0) * 0.34 + (HAZE[c] ?? 0) * 0.66);
        }
        layer[to + 3] = alpha;
      }
    }
    strip = overRaster(strip, { data: layer, height: rows, width });
    left += step[index] ?? 0;
  });
  return strip;
};

/** Mirrors the overlap of both ends into each other, so the strip repeats without a seam. */
const closeSeam = ({ data, height, width }: Raster, overlap: number): Raster => {
  const nextWidth = width - overlap;
  const next = Buffer.alloc(nextWidth * height * 4);
  for (let y = 0; y < height; y += 1) {
    data.copy(next, y * nextWidth * 4, y * width * 4, (y * width + nextWidth) * 4);
    for (let x = 0; x < overlap; x += 1) {
      const share = x / overlap;
      const inner = (y * width + x) * 4;
      const outer = (y * width + nextWidth + x) * 4;
      const a = (data[inner + 3] ?? 0) * share;
      const b = (data[outer + 3] ?? 0) * (1 - share);
      const at = (y * nextWidth + x) * 4;
      for (let c = 0; c < 3; c += 1) {
        next[at + c] =
          a + b > 0
            ? Math.round(((data[inner + c] ?? 0) * a + (data[outer + c] ?? 0) * b) / (a + b))
            : 0;
      }
      next[at + 3] = Math.round(a + b);
    }
  }
  return { data: next, height, width: nextWidth };
};

const joinRasters = (left: Raster, right: Raster): Raster => {
  const width = left.width + right.width;
  const data = Buffer.alloc(width * left.height * 4);
  for (const [raster, offset] of [
    [left, 0],
    [right, left.width],
  ] as const) {
    for (let y = 0; y < left.height; y += 1) {
      raster.data.copy(
        data,
        (y * width + offset) * 4,
        y * raster.width * 4,
        (y + 1) * raster.width * 4,
      );
    }
  }
  return { data, height: left.height, width };
};

const mirrorRaster = ({ data, height, width }: Raster): Raster => {
  const next = Buffer.alloc(data.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      data.copy(
        next,
        (y * width + width - 1 - x) * 4,
        (y * width + x) * 4,
        (y * width + x + 1) * 4,
      );
    }
  }
  return { data: next, height, width };
};

const cropRows = (raster: Raster, height: number, top = 0): Raster => ({
  ...raster,
  data: raster.data.subarray(raster.width * top * 4, raster.width * (top + height) * 4),
  height,
});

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

const STREET_HEIGHT = 72;
/** Larger stones than the layer is tall; the lowest row of the wall stays out of the picture. */
const STREET_PAINTED_HEIGHT = 92;

/** The wall meets its own mirror image on both sides, which repeats without a seam. */
const createStreet = async (): Promise<Raster> => {
  const pixels = DISTRICT_LAYER_SCALES.floor;
  const source = trimRaster(await loadPainted('oldtown/street'));
  const wall = await resizeRaster(source, (STREET_PAINTED_HEIGHT * pixels) / source.height);
  const street = joinRasters(wall, mirrorRaster(coverDrain(wall)));
  return cropRows(street, Math.round(STREET_HEIGHT * pixels));
};

const SKYLINE_HEIGHT = 215;
/** Lifted so far that its towers look over the roofs; houses hide what is below. */
const SKYLINE_LIFT = 165;

/** Pulls the gray towers into the violet of the sky. */
const SKYLINE_LIGHT: Point3 = [0.74, 0.68, 0.92];

const createSkyline = async (): Promise<Raster> => {
  const pixels = DISTRICT_LAYER_SCALES.mid;
  const source = trimRaster(await loadPainted('oldtown/skyline'));
  const city = await resizeRaster(source, (SKYLINE_HEIGHT * pixels) / source.height);
  const strip = tintRaster(closeSeam(city, Math.round(city.width * 0.06)), SKYLINE_LIGHT);
  const row = strip.width * 4;
  const ground = strip.data.subarray((strip.height - 3) * row, (strip.height - 2) * row);
  const below = Array.from({ length: Math.round(SKYLINE_LIFT * pixels) }, () => ground);
  return {
    data: Buffer.concat([strip.data, ...below]),
    height: strip.height + below.length,
    width: strip.width,
  };
};

/** Rows of empty night above the clouds that the layer skips: roofs would hide the clouds. */
const SKY_TOP = 0.17;

const createSky = async (): Promise<Raster> => {
  const pixels = DISTRICT_LAYER_SCALES.far;
  const source = await loadPainted('oldtown/sky');
  const sky = await resizeRaster(source, (SKY_WIDTH * pixels) / source.width);
  const strip = cropRows(sky, Math.round(SKY_HEIGHT * pixels), Math.round(sky.height * SKY_TOP));
  return closeSeam(strip, Math.round(sky.width * 0.12));
};

/** Drop of the garland; both rope ends sit at the same height, so it repeats without a seam. */
const GARLAND_HEIGHT = 53;
/** Reach of the light around a lantern, and the room it needs below the garland. */
const LANTERN_GLOW = { alpha: 0.62, color: [255, 158, 66], reach: 13 } as const;
/** The middle of the paper, where the flame stands, is nearly white. */
const LANTERN_FLAME = [255, 240, 186] as const;

/** Soft copy of a mask; three passes of a box come close to a round blur. The strip repeats. */
const blurStrip = (mask: Float32Array, width: number, height: number, radius: number) => {
  const size = radius * 2 + 1;
  let from = mask;
  for (let pass = 0; pass < 3; pass += 1) {
    const rows = new Float32Array(mask.length);
    const next = new Float32Array(mask.length);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        let sum = 0;
        for (let d = -radius; d <= radius; d += 1) {
          sum += from[y * width + ((x + d + width) % width)] ?? 0;
        }
        rows[y * width + x] = sum / size;
      }
    }
    for (let x = 0; x < width; x += 1) {
      for (let y = 0; y < height; y += 1) {
        let sum = 0;
        for (let d = Math.max(-radius, -y); d <= Math.min(radius, height - 1 - y); d += 1) {
          sum += rows[(y + d) * width + x] ?? 0;
        }
        next[y * width + x] = sum / size;
      }
    }
    from = next;
  }
  return from;
};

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

const createGarland = async (): Promise<Raster> => {
  const garland = trimRaster(await loadPainted('oldtown/garland'));
  const pixelsPerUnit = DISTRICT_LAYER_SCALES.ceiling;
  const scale = (GARLAND_HEIGHT * pixelsPerUnit) / garland.height;
  return lightLanterns(await resizeRaster(garland, scale), pixelsPerUnit);
};

/** Tiled strips of the old town, keyed by their layer. */
export const createPaintedOldTown = async () => ({
  ceiling: await createGarland(),
  far: await createSky(),
  floor: await createStreet(),
  mid: await createSkyline(),
  near: await createBackRow(CORRIDOR_HEIGHT, DISTRICT_LAYER_SCALES.near),
});
