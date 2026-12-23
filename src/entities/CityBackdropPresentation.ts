import type { GameObjects, Scene } from 'phaser';
import type { ViewportSnapshot } from '../core/ViewportService';
import { getStreetTopY } from '../game/CityBackdropLayout';
import {
  BACKDROP_LAYER_SIZES,
  BACKDROP_MOON_KEY,
  BACKDROP_PIXEL_SIZE,
  BACKDROP_SKY_KEY,
  BACKDROP_STARS_KEY,
  type BackdropLayerKey,
} from './CityBackdropTextures';

interface Layer {
  readonly image: GameObjects.TileSprite;
  readonly key: BackdropLayerKey;
  /** Share of the run speed; the street is the only layer that moves with the world. */
  readonly parallax: number;
}

const LAYERS: ReadonlyArray<Readonly<{ key: BackdropLayerKey; parallax: number }>> = [
  { key: 'mgd-city-far', parallax: 0.06 },
  { key: 'mgd-city-middle', parallax: 0.16 },
  { key: 'mgd-city-near', parallax: 0.38 },
  { key: 'mgd-street', parallax: 1 },
];
const STAR_PARALLAX = 0.015;
const BASE_DEPTH = -100;

/** Each speed tier shifts the evening light, so a long run visibly leaves the first district. */
const TIER_LIGHT: ReadonlyArray<number> = [
  0xffffff, 0xf0dcff, 0xcfe0ff, 0xb8f0f0, 0xffd6d6, 0xffc4b0,
];

/** Decorative parallax city. It reads run distance and never owns or feeds gameplay. */
export class CityBackdropPresentation {
  private readonly layers: ReadonlyArray<Readonly<Layer>>;
  private readonly moon: GameObjects.Image;
  private readonly sky: GameObjects.Image;
  private readonly stars: GameObjects.TileSprite;
  private layoutViewport: Readonly<ViewportSnapshot> | null = null;
  private tierIndex = 0;

  constructor(scene: Scene) {
    this.sky = scene.add.image(0, 0, BACKDROP_SKY_KEY).setOrigin(0, 0).setDepth(BASE_DEPTH);
    this.stars = scene.add
      .tileSprite(0, 0, 1, 1, BACKDROP_STARS_KEY)
      .setOrigin(0, 0)
      .setTileScale(BACKDROP_PIXEL_SIZE)
      .setDepth(BASE_DEPTH + 1);
    this.moon = scene.add
      .image(0, 0, BACKDROP_MOON_KEY)
      .setScale(BACKDROP_PIXEL_SIZE)
      .setDepth(BASE_DEPTH + 2);
    this.layers = LAYERS.map(({ key, parallax }, index) => ({
      image: scene.add
        .tileSprite(0, 0, 1, BACKDROP_LAYER_SIZES[key].height * BACKDROP_PIXEL_SIZE, key)
        .setOrigin(0, 0)
        .setTileScale(BACKDROP_PIXEL_SIZE)
        .setDepth(BASE_DEPTH + 3 + index),
      key,
      parallax,
    }));
  }

  render(distance: number, viewport: Readonly<ViewportSnapshot>): void {
    if (this.layoutViewport !== viewport) this.layout(viewport);
    this.stars.tilePositionX = (distance * STAR_PARALLAX) / BACKDROP_PIXEL_SIZE;
    for (const { image, key, parallax } of this.layers) {
      // Wrapping to one texture width keeps far runs inside precise GPU coordinates.
      image.tilePositionX =
        ((distance * parallax) / BACKDROP_PIXEL_SIZE) % BACKDROP_LAYER_SIZES[key].width;
    }
  }

  setTier(tierIndex: number): void {
    if (this.tierIndex === tierIndex) return;
    this.tierIndex = tierIndex;
    const light = TIER_LIGHT[Math.min(tierIndex, TIER_LIGHT.length - 1)] ?? 0xffffff;
    this.sky.setTint(light);
    for (const { image, key } of this.layers) {
      if (key !== 'mgd-street') image.setTint(light);
    }
  }

  destroy(): void {
    this.sky.destroy();
    this.stars.destroy();
    this.moon.destroy();
    for (const { image } of this.layers) image.destroy();
  }

  private layout(viewport: Readonly<ViewportSnapshot>): void {
    this.layoutViewport = viewport;
    const streetTop = getStreetTopY(viewport);
    this.sky.setDisplaySize(viewport.width, viewport.height);
    this.stars.setSize(viewport.width, Math.max(1, streetTop * 0.75));
    this.moon.setPosition(viewport.width * 0.72, Math.max(64, streetTop * 0.24));
    for (const { image, key } of this.layers) {
      const height = BACKDROP_LAYER_SIZES[key].height * BACKDROP_PIXEL_SIZE;
      image.setPosition(0, key === 'mgd-street' ? streetTop : streetTop - height);
      image.setSize(
        viewport.width,
        key === 'mgd-street' ? Math.max(height, viewport.height - streetTop) : height,
      );
    }
  }
}
