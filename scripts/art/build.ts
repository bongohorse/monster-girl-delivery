import { mkdir, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';
import sharp from 'sharp';
import { COURIER_TEXTURE_SCALE } from '../../src/entities/CourierRig';
import { ART_ATLAS_SCALE, DISTRICTS, SCENERY_ATLAS_SCALE } from '../../src/entities/GameArt';
import { createCourierParts, loadCourierPainting } from './courier';
import { createPaintedSprites, type PaintedEntry } from './painted';
import { createPlacePictures } from './places';
import { PROP_SPRITES } from './props';
import { encodeWebp, placeRasters, renderSvg, resizeRaster, trimRaster } from './raster';
import { createScenerySprites, createSceneryTextures } from './scenery';
import type { Sprite } from './svg';
import { LOGO_SPRITE, ROTATE_PHONE_SPRITE, UI_SPRITES } from './ui';

/**
 * Renders the drawn game art into the runtime files below `public/assets/art`. The results are
 * committed, so building or testing the game never needs this step. Run `bun run art:build` after
 * changing a drawing; `atlas`, `missile`, `title` or the name of a district renders only that part.
 */
const OUTPUT = 'public/assets/art';
const ATLAS_SIZE = 2_048;
const ATLAS_GAP = 3;
const ATLAS_QUALITY = 88;
const LAYER_QUALITY = 80;
const HERO_HEIGHT = 720;

const packShelves = (entries: ReadonlyArray<PaintedEntry>) => {
  let x = ATLAS_GAP;
  let y = ATLAS_GAP;
  let shelf = 0;
  return [...entries]
    .sort((a, b) => b.raster.height - a.raster.height || a.name.localeCompare(b.name))
    .map((entry) => {
      const { height, width } = entry.raster;
      if (x + width + ATLAS_GAP > ATLAS_SIZE) {
        x = ATLAS_GAP;
        y += shelf + ATLAS_GAP;
        shelf = 0;
      }
      if (y + height + ATLAS_GAP > ATLAS_SIZE) throw new Error(`Atlas is full at ${entry.name}`);
      const placed = { ...entry, x, y };
      x += width + ATLAS_GAP;
      shelf = Math.max(shelf, height);
      return placed;
    });
};

const writeAtlas = async (
  file: string,
  entries: ReadonlyArray<PaintedEntry>,
  pixelsPerUnit: number,
): Promise<void> => {
  const placed = packShelves(entries);
  const frames = Object.fromEntries(
    [...placed]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(({ name, pivot, raster, x, y }) => [
        name,
        {
          frame: { x, y, w: raster.width, h: raster.height },
          ...(pivot ? { pivot } : {}),
          rotated: false,
          sourceSize: { w: raster.width, h: raster.height },
          spriteSourceSize: { x: 0, y: 0, w: raster.width, h: raster.height },
          trimmed: false,
        },
      ]),
  );
  const used = Math.max(...placed.map(({ raster, y }) => y + raster.height)) + ATLAS_GAP;
  await encodeWebp(placeRasters(ATLAS_SIZE, used, placed), ATLAS_QUALITY, `${OUTPUT}/${file}.webp`);
  await writeFile(
    `${OUTPUT}/${file}.json`,
    `${JSON.stringify({ frames, meta: { image: `${basename(file)}.webp`, scale: String(pixelsPerUnit), size: { w: ATLAS_SIZE, h: used } } }, null, 2)}\n`,
  );
  process.stdout.write(`${file}: ${placed.length} frames, ${used}/${ATLAS_SIZE} rows used\n`);
};

const buildAtlas = async (): Promise<void> => {
  const [painted, places] = await Promise.all([
    createPaintedSprites(ART_ATLAS_SCALE),
    createPlacePictures(ART_ATLAS_SCALE),
  ]);
  const sprites: ReadonlyArray<Sprite> = [...PROP_SPRITES, ...UI_SPRITES];
  const drawn = await Promise.all(
    sprites.map(async ({ name, svg }) => ({
      name,
      raster: await renderSvg(svg, ART_ATLAS_SCALE),
    })),
  );
  const courier = (await createCourierParts(COURIER_TEXTURE_SCALE)).map(
    ({ name, pivot, raster }) => ({
      name: `courier-${name}`,
      pivot: { x: pivot[0] / raster.width, y: pivot[1] / raster.height },
      raster,
    }),
  );
  await writeAtlas('sprites', [...drawn, ...painted, ...places, ...courier], ART_ATLAS_SCALE);
};

const buildDistrict = async (district: (typeof DISTRICTS)[number]): Promise<void> => {
  const folder = `${OUTPUT}/${district}`;
  await mkdir(folder, { recursive: true });
  const [sprites, textures] = await Promise.all([
    createScenerySprites(district),
    createSceneryTextures(district),
  ]);
  await Promise.all([
    writeAtlas(`${district}/scenery`, sprites, SCENERY_ATLAS_SCALE),
    ...Object.entries(textures).map(([name, raster]) =>
      encodeWebp(raster, LAYER_QUALITY, `${folder}/${name}.webp`),
    ),
  ]);
};

const buildTitleArt = async (): Promise<void> => {
  const hero = trimRaster(await loadCourierPainting());
  await encodeWebp(await resizeRaster(hero, HERO_HEIGHT / hero.height), 86, `${OUTPUT}/hero.webp`);
  await encodeWebp(await renderSvg(LOGO_SPRITE.svg, ART_ATLAS_SCALE), 90, `${OUTPUT}/logo.webp`);
  await encodeWebp(await renderSvg(ROTATE_PHONE_SPRITE.svg, 2), 90, `${OUTPUT}/rotate-phone.webp`);
};

/** The rocket is one approved painting in a file of its own, so it is not compressed a second time. */
const buildMissile = async (): Promise<void> => {
  await sharp('assets/source/painted/hazards/missile.png')
    .trim({ background: '#0000', threshold: 0 })
    .resize(512, 330)
    .webp({ lossless: true })
    .toFile(`${OUTPUT}/missile.webp`);
};

await mkdir(OUTPUT, { recursive: true });
const steps: Readonly<Record<string, () => Promise<void>>> = {
  atlas: buildAtlas,
  missile: buildMissile,
  title: buildTitleArt,
  ...Object.fromEntries(DISTRICTS.map((name) => [name, () => buildDistrict(name)])),
};
const requested = process.argv.slice(2);
const unknown = requested.filter((name) => !steps[name]);
if (unknown.length > 0) throw new Error(`Unknown art step: ${unknown.join(', ')}`);
const selected = requested.length > 0 ? requested : Object.keys(steps);
await Promise.all(selected.map((name) => steps[name]?.()));
