import type { GameObjects, Scene } from 'phaser';
import { publicAssetUrl } from '../core/PublicAsset';

/** Shipped artwork below `public/assets/art`, rendered by `scripts/art/build.ts`. */
export const ART_ATLAS_KEY = 'mgd-art';
/** Atlas pixels per logical unit: sharp on a 1,200 pixel high phone panel. The build uses it too. */
export const ART_ATLAS_SCALE = 2.5;
/** Scale that shows an atlas sprite at its designed size in logical units. */
export const ART_UNIT = 1 / ART_ATLAS_SCALE;

/** Buildings and street furniture, apart from the sprites that every scene needs. */
export const SCENERY_ATLAS_KEY = 'mgd-scenery';
export const SCENERY_ATLAS_SCALE = 2.25;
export const SCENERY_UNIT = 1 / SCENERY_ATLAS_SCALE;

export const ART_LOGO_KEY = 'mgd-logo';
export const ART_HERO_KEY = 'mgd-hero';
export const ART_GATE_KEY = 'mgd-gate';
export const ART_GATE_SCALE = 2.25;
export const ART_GATE_UNIT = 1 / ART_GATE_SCALE;

export type District = 'oldtown' | 'metro' | 'depot' | 'rooftops';
/** Districts of a run in their order. The others return once they are painted like the old town. */
export const DISTRICTS: ReadonlyArray<District> = ['oldtown'];
export type DistrictLayer = 'ceiling' | 'far' | 'floor' | 'mid' | 'near';
export const DISTRICT_LAYERS = ['far', 'mid', 'near', 'floor', 'ceiling'] as const;

/** Texture pixels per logical unit: distant layers are soft anyway and may be smaller. */
export const DISTRICT_LAYER_SCALES: Readonly<Record<DistrictLayer, number>> = {
  ceiling: 2.25,
  far: 1.25,
  floor: 2.25,
  mid: 1.5,
  near: 2,
};

export const districtLayerKey = (district: District, layer: DistrictLayer): string =>
  `mgd-${district}-${layer}`;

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

export const RESIDENTS = ['slime', 'gorgon'] as const;
export type ResidentMood = 'happy' | 'sad' | 'walk' | 'wave';

/** Cycles through the residents, so any non-negative index names one. */
export const residentFrame = (index: number, mood: ResidentMood): string =>
  `resident-${RESIDENTS[Math.abs(Math.trunc(index)) % RESIDENTS.length] ?? RESIDENTS[0]}-${mood}`;

/** Everyone is painted looking left, towards the arriving courier; only the sad pose looks after her. */
export const flipsResident = (mood: ResidentMood, looksRight: boolean): boolean =>
  looksRight !== (mood === 'sad');

/** Two mines share one hitbox and one danger; the face only varies the picture. */
export const MINES = ['spike-mine', 'spike-mine-jaw'] as const;

const art = (file: string): string => publicAssetUrl(`art/${file}`);

/** Loaded before the loading screen appears, because it shows them. */
export const loadTitleArt = (scene: Scene): void => {
  scene.load.image(ART_HERO_KEY, art('hero.webp'));
  scene.load.image(ART_LOGO_KEY, art('logo.webp'));
};

export const loadGameArt = (scene: Scene): void => {
  scene.load.atlas(ART_ATLAS_KEY, art('sprites.webp'), art('sprites.json'));
  scene.load.atlas(SCENERY_ATLAS_KEY, art('scenery.webp'), art('scenery.json'));
  scene.load.image(ART_GATE_KEY, art('gate.webp'));
  for (const district of DISTRICTS) {
    for (const layer of DISTRICT_LAYERS) {
      scene.load.image(districtLayerKey(district, layer), art(`${district}-${layer}.webp`));
    }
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
    this.images.length = 0;
  }
}
