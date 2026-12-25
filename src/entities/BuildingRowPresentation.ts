import type { Scene } from 'phaser';
import { LARGEST_SHAKE } from '../game/Stage';
import { ART_UNIT, ArtPool, type District, districtAtlasKey, SCENERY_UNIT } from './GameArt';
import type { StreetLights } from './StreetLights';
import type { BuildingRow } from './StreetPlan';

/** Radius of the shared glow and half the width of the shared shadow, in logical units. */
const GLOW_RADIUS = 64;
const SHADOW_HALF_WIDTH = 40;
const REFLECTION = { alpha: 0.42, squash: 0.92, tint: 0x7f9fd8 } as const;

/** Where the ground is on the screen, and what part of the run it shows. */
export interface GroundView {
  /** Run distance in the middle of the screen, on the feet line. */
  readonly distance: number;
  readonly feetY: number;
  readonly width: number;
}

export interface RowPlacement {
  /** How much of a thing shows at a place on the screen; districts fade into each other. */
  readonly alphaAt: (screenX: number) => number;
  /** Part of the run that the row may cover, and where its plan begins. */
  readonly from: number;
  readonly origin: number;
  readonly scaleAt: (rise: number) => number;
  readonly to: number;
}

export interface RowDepths {
  /** Below the things themselves: their shadows, or their mirror images on water. */
  readonly ground: number;
  readonly lights: number;
  readonly things: number;
}

/** Draws the part of a planned row that is on screen, each thing at the speed of its own place. */
export class BuildingRowPresentation {
  private readonly lights: ArtPool;
  private readonly mirrored: ArtPool;
  private readonly shadows: ArtPool;
  private readonly things: ArtPool;

  constructor(
    scene: Scene,
    district: District,
    private readonly ground: 'mirror' | 'plain' | 'shadow',
    depths: Readonly<RowDepths>,
  ) {
    const atlas = districtAtlasKey(district);
    this.mirrored = new ArtPool(scene, depths.ground, atlas);
    this.shadows = new ArtPool(scene, depths.ground);
    this.things = new ArtPool(scene, depths.things, atlas);
    this.lights = new ArtPool(scene, depths.lights);
  }

  render(
    { buildings, length }: Readonly<BuildingRow>,
    view: Readonly<GroundView>,
    place: Readonly<RowPlacement>,
    streetLights: StreetLights,
  ): void {
    const pools = [this.mirrored, this.shadows, this.things, this.lights];
    for (const pool of pools) pool.begin();
    const middle = view.width / 2;
    for (const { flipX, kind, size, tint, x } of buildings) {
      const scale = place.scaleAt(kind.rise);
      const half = (kind.width * size) / 2;
      const reach = (middle + LARGEST_SHAKE + half) / scale;
      const lap = Math.max(0, Math.ceil((view.distance - reach - place.origin - x) / length));
      const at = place.origin + x + lap * length;
      if (at > view.distance + reach) continue;
      if (at - half / scale < place.from || at + half / scale > place.to) continue;
      const screenX = middle + (at - view.distance) * scale;
      const alpha = place.alphaAt(screenX);
      if (alpha <= 0) continue;
      const groundY = view.feetY - kind.rise;
      this.things
        .next(kind.frame)
        .setPosition(screenX, groundY)
        .setScale(SCENERY_UNIT * size)
        .setFlipX(flipX)
        .setAlpha(alpha)
        .setTint(tint);
      if (this.ground === 'mirror') {
        this.mirrored
          .next(kind.frame)
          .setPosition(screenX, groundY)
          .setScale(SCENERY_UNIT * size, -SCENERY_UNIT * size * REFLECTION.squash)
          .setFlipX(flipX)
          .setAlpha(alpha * REFLECTION.alpha)
          .setTint(REFLECTION.tint);
      } else if (this.ground === 'shadow') {
        this.shadows
          .next('shadow')
          .setPosition(screenX, groundY)
          .setScale(((half * 0.92) / SHADOW_HALF_WIDTH) * ART_UNIT, ART_UNIT * 0.62)
          .setAlpha(alpha * 0.8);
      }
      for (const light of kind.lights) {
        const lightX = screenX + (flipX ? -light.x : light.x) * size;
        if (light.street) streetLights.add({ ...light.street, rise: kind.rise, x: lightX });
        this.lights
          .next('glow')
          .setBlendMode('ADD')
          .setPosition(lightX, groundY - light.y * size)
          .setScale((ART_UNIT * light.radius) / GLOW_RADIUS)
          .setTint(light.color)
          .setAlpha(alpha * light.strength);
      }
    }
    for (const pool of pools) pool.finish();
  }

  hide(): void {
    for (const pool of [this.mirrored, this.shadows, this.things, this.lights]) {
      pool.begin();
      pool.finish();
    }
  }

  destroy(): void {
    for (const pool of [this.mirrored, this.shadows, this.things, this.lights]) pool.destroy();
  }
}
