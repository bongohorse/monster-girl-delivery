import { SCENERY_ATLAS_SCALE } from '../../src/entities/GameArt';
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
 * It replaces drawings of the same name, so districts and figures can move over one by one.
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
const loadSprite = async (
  file: string,
  height: number,
  pixelsPerUnit: number,
  outline = 0,
): Promise<Raster> => {
  const source = trimRaster(await loadPainted(file), Math.ceil(outline) + 1);
  const scale = (height * pixelsPerUnit) / source.height;
  // Contours are added at the shipped size, so every sprite gets the same line on screen.
  const small = await resizeRaster(source, scale);
  return outline > 0 ? outlineRaster(small, outline, INK) : small;
};

/** Poses share one canvas; feet and center of the first pose place all of them. */
const loadPoses = async (
  name: string,
  poses: ReadonlyArray<string>,
  height: number,
  pixelsPerUnit: number,
): Promise<ReadonlyArray<PaintedEntry>> => {
  const images = await Promise.all(poses.map((pose) => loadPainted(`residents/${name}-${pose}`)));
  const base = trimRaster(images[0] as Raster);
  const scale = (height * pixelsPerUnit) / base.height;
  const anchor = { x: base.x + base.width / 2, y: base.y + base.height };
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

/** It never turns to a thin edge: a whole formation of coins must always read as coins. */
const COIN_TURNS = [1, 0.92, 0.76, 0.58, 0.76, 0.92] as const;

/** One turn of the coin: the painted face narrows in front of its own darker edge. */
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
    COIN_TURNS.map(async (share, index) => {
      const side = index > 3 ? -1 : 1;
      const turned = await resizeRaster(face, 1, share);
      const thickness = Math.sqrt(1 - share * share) * size * 0.13;
      const left = (size - turned.width) / 2;
      const edge = tintRaster(turned, [0.62, 0.45, 0.32]);
      let coin = place(edge, left + (side * thickness) / 2);
      for (let step = 1; step <= Math.ceil(thickness); step += 1) {
        coin = overRaster(coin, place(edge, left + side * (thickness / 2 - step)));
      }
      return {
        name: `coin-${index}`,
        raster: overRaster(coin, place(turned, left - (side * thickness) / 2)),
      };
    }),
  );
};

/** Painted sprites of the main atlas. Heights are logical units at the size the game shows them. */
export const createPaintedSprites = async (
  pixelsPerUnit: number,
): Promise<ReadonlyArray<PaintedEntry>> => {
  const sprite = async (name: string, file: string, height: number, outline = 0) => ({
    name,
    raster: await loadSprite(file, height, pixelsPerUnit, outline),
  });
  const groups = await Promise.all([
    Promise.all([
      sprite('spike-mine', 'hazards/mine-eye', 78),
      sprite('spike-mine-jaw', 'hazards/mine-jaw', 78),
      sprite('zapper-node', 'hazards/zapper-node', 61),
      sprite('gem', 'pickups/gem', 33),
      sprite('parcel', 'pickups/parcel', 42),
      sprite('parcel-alive', 'pickups/parcel-alive', 44),
    ]),
    createCoinTurns(28, pixelsPerUnit),
    loadPoses('slime', ['wave'], 80, pixelsPerUnit),
    loadPoses('gorgon', ['wave'], 82, pixelsPerUnit),
  ]);
  return groups.flat();
};

const HOUSES = [
  ['house-a', 338],
  ['house-b', 352],
  ['house-c', 306],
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

/** Buildings and street furniture of the old town; they stand on their lower edge. */
export const createScenerySprites = async (): Promise<ReadonlyArray<PaintedEntry>> =>
  Promise.all(
    HOUSES.map(async ([name, height]) => ({
      name,
      pivot: { x: 0.5, y: 1 },
      raster: shadeFoot(
        await loadSprite(`oldtown/${name}`, height, SCENERY_ATLAS_SCALE),
        70 * SCENERY_ATLAS_SCALE,
      ),
    })),
  );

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
