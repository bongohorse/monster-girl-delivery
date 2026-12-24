import type { Scene } from 'phaser';
import { ART_UNIT, ArtPool, SCENERY_ATLAS_KEY, SCENERY_UNIT } from './GameArt';
import type { BuildingRow } from './StreetPlan';

const LIGHT_TINT = 0xffb45e;
/** Radius of the shared glow sprite in logical units. */
const GLOW_RADIUS = 64;

/** Draws the houses of a planned row that are on screen. */
export class BuildingRowPresentation {
  private readonly houses: ArtPool;
  private readonly lights: ArtPool;

  constructor(
    scene: Scene,
    private readonly row: Readonly<BuildingRow>,
    depth: number,
  ) {
    this.houses = new ArtPool(scene, depth, SCENERY_ATLAS_KEY);
    this.lights = new ArtPool(scene, depth);
  }

  /** `shift` is how far the row has moved to the left; `groundY` is where the houses stand. */
  render(shift: number, left: number, right: number, groundY: number): void {
    const { buildings, length } = this.row;
    this.houses.begin();
    this.lights.begin();
    const start = ((shift % length) + length) % length;
    for (let lap = 0; lap * length - start < right; lap += 1) {
      for (const { flipX, frame, halfWidth, lights, tint, x } of buildings) {
        const screenX = x + lap * length - start;
        if (screenX + halfWidth < left || screenX - halfWidth > right) continue;
        this.houses
          .next(frame)
          .setPosition(screenX, groundY)
          .setScale(SCENERY_UNIT)
          .setFlipX(flipX)
          .setTint(tint);
        for (const light of lights) {
          this.lights
            .next('glow')
            .setBlendMode('ADD')
            .setPosition(screenX + (flipX ? -light.x : light.x), groundY - light.y)
            .setScale((ART_UNIT * light.radius) / GLOW_RADIUS)
            .setTint(LIGHT_TINT)
            .setAlpha(light.strength);
        }
      }
    }
    this.houses.finish();
    this.lights.finish();
  }

  destroy(): void {
    this.houses.destroy();
    this.lights.destroy();
  }
}
