import type { GameObjects, Scene } from 'phaser';
import { publicAssetUrl } from '../core/PublicAsset';
import { DISTRICT_LOOKS } from './DistrictLooks';

/** Shipped artwork below `public/assets/art`, rendered by `scripts/art/build.ts`. */
export const ART_ATLAS_KEY = 'mgd-art';
/** Atlas pixels per logical unit: sharp on a 1,200 pixel high phone panel. The build uses it too. */
export const ART_ATLAS_SCALE = 2.5;
/** Scale that shows an atlas sprite at its designed size in logical units. */
export const ART_UNIT = 1 / ART_ATLAS_SCALE;

/** Buildings and what stands on the street, one atlas per district. */
export const SCENERY_ATLAS_SCALE = 2.25;
export const SCENERY_UNIT = 1 / SCENERY_ATLAS_SCALE;

export const ART_LOGO_KEY = 'mgd-logo';
export const ART_HERO_KEY = 'mgd-hero';
export const ART_MISSILE_KEY = 'red-monster-missile';

/** Districts of a run in their order; every one is painted. */
export const DISTRICTS = [
  'oldtown',
  'forest',
  'lake',
  'bridge',
  'castle',
  'rooftops',
  'winter',
  'cave',
] as const;
export type District = (typeof DISTRICTS)[number];
export type DistrictLayer = 'ceiling' | 'far' | 'mid' | 'near' | 'rail';

/** Texture pixels per logical unit: distant layers are soft anyway and may be smaller. */
export const DISTRICT_LAYER_SCALES: Readonly<Record<DistrictLayer, number>> = {
  ceiling: 2.25,
  far: 1.25,
  mid: 1.5,
  near: 1.75,
  rail: 2,
};
/** The same for the wall below the pavement. */
export const STREET_WALL_SCALE = 2.25;

export const districtLayerKey = (district: District, layer: DistrictLayer): string =>
  `mgd-${district}-${layer}`;
export const districtAtlasKey = (district: District): string => `mgd-${district}`;
export const districtPavementKey = (district: District): string => `mgd-${district}-pavement`;
export const districtWallKey = (district: District): string => `mgd-${district}-wall`;

/** From the face to the edge of a giant coin; mirrored, they show the way back. */
export const SUPER_COIN_FRAMES = [
  'super-coin-0',
  'super-coin-1',
  'super-coin-2',
  'super-coin-3',
  'super-coin-4',
  'super-coin-5',
  'super-coin-6',
] as const;

/** Half a revolution, over the edge to the other face; both faces carry the same stamp. */
export const COIN_FRAMES = [
  'coin-0',
  'coin-1',
  'coin-2',
  'coin-3',
  'coin-4',
  'coin-5',
  'coin-6',
  'coin-7',
  'coin-8',
  'coin-9',
  'coin-10',
  'coin-11',
] as const;

export const RESIDENTS = ['slime', 'gorgon', 'harpy', 'cat', 'mushroom', 'ghost'] as const;
export type ResidentMood = 'happy' | 'sad' | 'walk' | 'wave';

/**
 * Cycles through the residents, so any non-negative index names one. Everyone is painted looking
 * left, towards the arriving courier.
 */
export const residentFrame = (index: number, mood: ResidentMood): string =>
  `resident-${RESIDENTS[Math.abs(Math.trunc(index)) % RESIDENTS.length] ?? RESIDENTS[0]}-${mood}`;

/** Two mines share one hitbox and one danger; the face only varies the picture. */
export const MINES = ['spike-mine', 'spike-mine-jaw'] as const;

const art = (file: string): string => publicAssetUrl(`art/${file}`);

/** Loaded before the loading screen appears, because it shows them. */
export const loadTitleArt = (scene: Scene): void => {
  scene.load.image(ART_HERO_KEY, art('hero.webp'));
  scene.load.image(ART_LOGO_KEY, art('logo.webp'));
};

/** The loader skips a picture that is already there, but it would ask for its list of frames again. */
const loadAtlas = (scene: Scene, key: string, picture: string, frames: string): void => {
  if (!scene.textures.exists(key)) scene.load.atlas(key, picture, frames);
};

export const loadGameArt = (scene: Scene): void => {
  scene.load.image(ART_MISSILE_KEY, art('missile.webp'));
  loadAtlas(scene, ART_ATLAS_KEY, art('sprites.webp'), art('sprites.json'));
  for (const district of DISTRICTS) {
    const file = (name: string): string => art(`${district}/${name}`);
    const { ground, layers } = DISTRICT_LOOKS[district];
    loadAtlas(scene, districtAtlasKey(district), file('scenery.webp'), file('scenery.json'));
    for (const layer of layers) {
      scene.load.image(districtLayerKey(district, layer), file(`${layer}.webp`));
    }
    if (ground === 'water') continue;
    scene.load.image({
      key: districtPavementKey(district),
      normalMap: file('pavement-n.webp'),
      url: file('pavement.webp'),
    });
    scene.load.image(districtWallKey(district), file('wall.webp'));
  }
};

/** Atlas sprite at its designed size. */
export const addArt = (scene: Scene, frame: string, depth: number): GameObjects.Image =>
  scene.add.image(0, 0, ART_ATLAS_KEY, frame).setScale(ART_UNIT).setDepth(depth);

/** Reusable sprites for a changing number of objects: `next()` hands them out, `finish()` hides the rest. */
export class ArtPool {
  private readonly images: GameObjects.Image[] = [];
  private used = 0;

  constructor(
    private readonly scene: Scene,
    private readonly depth: number,
    private readonly atlas: string = ART_ATLAS_KEY,
  ) {}

  begin(): void {
    this.used = 0;
  }

  next(frame: string): GameObjects.Image {
    let image = this.images[this.used];
    if (!image) {
      image = this.scene.add.image(0, 0, this.atlas, frame).setDepth(this.depth);
      this.images.push(image);
    }
    this.used += 1;
    if (image.frame?.name !== frame) image.setFrame(frame);
    return image.setVisible(true);
  }

  finish(): void {
    for (let index = this.used; index < this.images.length; index += 1) {
      this.images[index]?.setVisible(false);
    }
  }

  destroy(): void {
    for (const image of this.images) image.destroy();
  }
}
