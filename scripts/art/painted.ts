import { RESIDENTS } from '../../src/entities/GameArt';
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
export const loadSprite = async (
  file: string,
  height: number,
  pixelsPerUnit: number,
): Promise<Raster> => {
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
const createCoinRim = (face: Raster, notches: number): Raster => {
  const data = Buffer.from(face.data);
  for (let y = 0; y < face.height; y += 1) {
    // Seen from the edge, the notches move closer together towards the top and the bottom.
    const around = Math.asin(((y + 0.5) / face.height) * 2 - 1) / Math.PI;
    const notch = notches > 0 && Math.cos(around * notches * Math.PI * 2) > 0.35 ? 0.74 : 1;
    const light = (0.62 + 0.38 * Math.sin((Math.PI * (y + 0.5)) / face.height)) * notch;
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
const createCoinTurns = async (
  name: string,
  height: number,
  pixelsPerUnit: number,
  angles: ReadonlyArray<number> = COIN_ANGLES,
  { notches, outline } = { notches: 0, outline: 0.8 },
) => {
  const face = await loadSprite('pickups/coin', height, pixelsPerUnit);
  const margin = Math.ceil(outline) + 1;
  const size = face.height + margin * 2;
  const place = (raster: Raster, left: number): Raster => {
    const data = Buffer.alloc(size * size * 4);
    for (let y = 0; y < raster.height; y += 1) {
      for (let x = 0; x < raster.width; x += 1) {
        const column = x + Math.round(left);
        if (column < 0 || column >= size) continue;
        raster.data.copy(
          data,
          ((y + margin) * size + column) * 4,
          (y * raster.width + x) * 4,
          (y * raster.width + x + 1) * 4,
        );
      }
    }
    return { data, height: size, width: size };
  };
  return Promise.all(
    angles.map(async (degrees, index) => {
      const angle = (degrees * Math.PI) / 180;
      const share = Math.max(0.04, Math.abs(Math.cos(angle)));
      const thickness = Math.sin(angle) * size * COIN_THICKNESS;
      const side = degrees > 90 ? -1 : 1;
      const turned = await resizeRaster(face, 1, share);
      const left = (size - turned.width) / 2;
      const rim = createCoinRim(turned, notches);
      let coin = place(rim, left + (side * thickness) / 2);
      for (let step = 1; step <= Math.ceil(thickness); step += 1) {
        const shift = Math.max(-thickness / 2, thickness / 2 - step);
        coin = overRaster(coin, place(rim, left + side * shift));
      }
      // The face catches the light while it opens and loses it while it turns away.
      const light = 1 - Math.sin(angle) * (degrees > 90 ? 0.02 : 0.2);
      const lit = tintRaster(turned, [light, light, light]);
      return {
        name: `${name}-${index}`,
        raster: outlineRaster(
          share > 0.05 ? overRaster(coin, place(lit, left - (side * thickness) / 2)) : coin,
          outline,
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
/** Ears, crest and hat stand above the head, so the faces end up equally large. */
const RESIDENT_HEIGHTS: Readonly<Record<(typeof RESIDENTS)[number], number>> = {
  cat: 88,
  ghost: 84,
  gorgon: 84,
  harpy: 88,
  mushroom: 86,
  slime: 84,
};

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
      sprite('super-piggy-wing', 'pickups/piggy-wing', 67),
      sprite('doorstep', 'pickups/doorstep', 56),
      sprite('dragon-lantern', 'dragon/lantern', 88),
      sprite('dragon-head', 'dragon/head', 74),
      // The body turns around its own middle; the fin stands on top of it.
      sprite('dragon-body', 'dragon/body', 40, { x: 0.5, y: 0.6 }),
      sprite('dragon-tail', 'dragon/tail', 28, { x: 0.7, y: 0.5 }),
    ]),
    createWarnings(56, pixelsPerUnit),
    createCoinTurns('coin', 28, pixelsPerUnit),
    // Up to the edge; the game mirrors these for the other half of the turn.
    createCoinTurns('super-coin', 84, pixelsPerUnit, COIN_ANGLES.slice(0, 7), {
      notches: 26,
      outline: 3,
    }),
    ...RESIDENTS.map((name) =>
      loadPoses(name, RESIDENT_POSES, RESIDENT_HEIGHTS[name], pixelsPerUnit),
    ),
  ]);
  return groups.flat();
};
