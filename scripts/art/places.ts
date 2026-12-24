import sharp, { type OverlayOptions } from 'sharp';
import { DISTRICT_LOOKS } from '../../src/entities/DistrictLooks';
import { DISTRICT_LAYER_SCALES, DISTRICTS, type District } from '../../src/entities/GameArt';
import { loadSprite, type PaintedEntry } from './painted';
import { type Raster, renderSvg, resizeRaster } from './raster';
import { createSceneryTextures } from './scenery';

/** Small pictures of the places, put together from their own paintings. */

/** Size on the screen in logical units, and the piece of the world they show. */
const PICTURE = { height: 56, width: 90 } as const;
const VIEW = { height: 420, width: 675 } as const;
const PIXELS = DISTRICT_LAYER_SCALES.far;
/** Upper edge of the ground, below the top of the picture. */
const GROUND = 338;
const LAKE_GROUND = 300;
const CORNER = 9;

interface Highlight {
  readonly file: string;
  readonly height: number;
  /** Middle of its foot. */
  readonly x: number;
  readonly y?: number;
}

/** What makes a place recognizable at a glance. */
const HIGHLIGHTS: Readonly<Record<District, ReadonlyArray<Highlight>>> = {
  bridge: [{ file: 'dragon-lamp', height: 230, x: 500, y: 362 }],
  castle: [{ file: 'throne', height: 290, x: 350 }],
  cave: [{ file: 'mushroom-house', height: 320, x: 360 }],
  forest: [{ file: 'treehouse', height: 336, x: 330 }],
  lake: [{ file: 'monster', height: 150, x: 400, y: 330 }],
  oldtown: [
    { file: 'house-b', height: 330, x: 180 },
    { file: 'house-a', height: 326, x: 420 },
  ],
  rooftops: [{ file: 'tank', height: 330, x: 330 }],
  winter: [
    { file: 'hut', height: 324, x: 250 },
    { file: 'snowman', height: 150, x: 470, y: 372 },
  ],
};
const MOONS: Readonly<Partial<Record<District, readonly [x: number, y: number]>>> = {
  lake: [150, 110],
  oldtown: [572, 128],
};

const encode = ({ data, height, width }: Raster) =>
  sharp(data, { raw: { channels: 4, height, width } })
    .png()
    .toBuffer();

const createPicture = async (district: District, pixelsPerUnit: number): Promise<Raster> => {
  const water = DISTRICT_LOOKS[district].ground === 'water';
  const ground = water ? LAKE_GROUND : GROUND;
  const textures = await createSceneryTextures(district);
  const width = Math.round(VIEW.width * PIXELS);
  const height = Math.round(VIEW.height * PIXELS);
  const layers: OverlayOptions[] = [];
  /** Places a picture by its lower left corner and cuts off what leaves the view. */
  const put = async (raster: Raster, x: number, bottom: number): Promise<void> => {
    const left = Math.round(x * PIXELS);
    const top = Math.round(bottom * PIXELS) - raster.height;
    const cut = {
      height: Math.min(raster.height + Math.min(0, top), height - Math.max(0, top)),
      left: Math.max(0, -left),
      top: Math.max(0, -top),
      width: Math.min(raster.width + Math.min(0, left), width - Math.max(0, left)),
    };
    const input = await sharp(await encode(raster))
      .extract(cut)
      .png()
      .toBuffer();
    layers.push({ input, left: Math.max(0, left), top: Math.max(0, top) });
  };
  /** Repeats a strip across the whole view. */
  const cover = async (raster: Raster, bottom: number): Promise<void> => {
    for (let x = 0; x < VIEW.width; x += raster.width / PIXELS) await put(raster, x, bottom);
  };
  const { ceiling, far, mid, near, pavement, rail } = textures;
  if (!far) throw new Error(`${district} has no sky`);
  await cover(far, Math.max(ground, far.height / PIXELS));
  const moon = MOONS[district];
  if (moon) {
    const raster = await loadSprite('oldtown/moon', 130, PIXELS);
    await put(raster, moon[0] - 65, moon[1] + 65);
  }
  for (const [strip, layer] of [
    [mid, 'mid'],
    [near, 'near'],
    [rail, 'rail'],
  ] as const) {
    if (!strip) continue;
    await cover(await resizeRaster(strip, PIXELS / DISTRICT_LAYER_SCALES[layer]), ground + 2);
  }
  if (ceiling) {
    const strip = await resizeRaster(ceiling, (PIXELS / DISTRICT_LAYER_SCALES.ceiling) * 1.35);
    await cover(strip, strip.height / PIXELS);
  }
  if (pavement) {
    const depth = VIEW.height - ground;
    const scale = (depth * PIXELS) / pavement.height;
    const squeeze = (DISTRICT_LOOKS[district].pavementWidth * PIXELS) / (pavement.width * scale);
    await cover(await resizeRaster(pavement, scale, squeeze), VIEW.height);
  }
  for (const { file, height: size, x, y = ground + 4 } of HIGHLIGHTS[district]) {
    const raster = await loadSprite(`${district}/${file}`, size, PIXELS);
    await put(raster, x - raster.width / PIXELS / 2, y);
  }
  const base = sharp({
    create: { background: '#0a1450', channels: 4, height, width },
  });
  let picture = await base.composite(layers).png().toBuffer();
  if (water) {
    // The lake turns the picture above it upside down and darkens it.
    const depth = Math.round((VIEW.height - ground) * PIXELS);
    const edge = Math.round(ground * PIXELS);
    const mirrored = await sharp(picture)
      .extract({ height: depth, left: 0, top: edge - depth, width })
      .flip()
      .modulate({ brightness: 0.72 })
      .png()
      .toBuffer();
    picture = await sharp(picture)
      .composite([{ input: mirrored, left: 0, top: edge }])
      .png()
      .toBuffer();
  }
  const size = {
    height: Math.round(PICTURE.height * pixelsPerUnit),
    width: Math.round(PICTURE.width * pixelsPerUnit),
  };
  const mask = await renderSvg(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${PICTURE.width}" height="${PICTURE.height}"><rect width="${PICTURE.width}" height="${PICTURE.height}" rx="${CORNER}" fill="#fff"/></svg>`,
    pixelsPerUnit,
  );
  const { data, info } = await sharp(picture)
    .resize(size.width, size.height, { fit: 'cover' })
    .composite([{ blend: 'dest-in', input: await encode(mask) }])
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, height: info.height, width: info.width };
};

/** One picture per place, by the name of its district. */
export const createPlacePictures = (pixelsPerUnit: number): Promise<ReadonlyArray<PaintedEntry>> =>
  Promise.all(
    DISTRICTS.map(async (district) => ({
      name: `place-${district}`,
      raster: await createPicture(district, pixelsPerUnit),
    })),
  );
