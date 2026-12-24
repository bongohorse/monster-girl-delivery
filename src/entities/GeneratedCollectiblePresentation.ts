import type { GameObjects, Scene } from 'phaser';
import {
  type PrototypeVerticalOffsetOrProjection,
  resolveVerticalProjection,
} from '../game/PrototypeFlightLayout';
import {
  getLogicalCollectibleSpawnIdentity,
  type LogicalCollectibleSpawnInstance,
  PROTOTYPE_COLLECTIBLE_VALUE,
} from '../generation/GeneratedCollectibles';
import type { RunMotionState } from '../systems/RunMotionSimulation';
import { ART_ATLAS_KEY, ART_UNIT, COIN_FRAMES } from './GameArt';

/** The precious pickup of a daring line looks different, so its worth reads before the risk. */
const GEM_FRAME = 'gem';
const COIN_SCALE = ART_UNIT * 0.92;
const GEM_SCALE = ART_UNIT * 0.95;
/** Coins turn with travelled distance, so they hold still whenever the run does. */
const SPIN_DISTANCE_PER_FRAME = 18;
/** Neighbours turn slightly ahead, so a whole formation never shows its thin edges at once. */
const SPIN_WAVE_DISTANCE = 96;
/** Coins lean towards a riding courier from here on; the pickup itself stays with the run. */
const MAGNET_VISIBLE_REACH = 210;
const COIN_DEPTH = -40;

/**
 * Pooled coin sprites from one shared texture set. The accepted coins are matched to sprites only
 * when they change; ordinary scrolling moves existing sprites without allocating.
 */
export class GeneratedCollectiblePresentation {
  private readonly pool: GameObjects.Image[] = [];
  private presented: ReadonlyArray<Readonly<LogicalCollectibleSpawnInstance>> = [];
  private renderedSpawns: ReadonlyArray<Readonly<LogicalCollectibleSpawnInstance>> | null = null;
  private renderedConsumedIds: ReadonlyArray<string> | null = null;
  private renderedOffsetY = Number.NaN;
  private renderedScaleY = Number.NaN;
  private destroyed = false;

  constructor(private readonly scene: Scene) {}

  sync(
    spawns: ReadonlyArray<Readonly<LogicalCollectibleSpawnInstance>>,
    consumedCollectibleIds: ReadonlyArray<string>,
    runState: Readonly<RunMotionState>,
    playerScreenX: number,
    verticalProjection: PrototypeVerticalOffsetOrProjection = 0,
    /** Screen height of a courier who currently pulls coins in. */
    magnetScreenY: number | null = null,
  ): void {
    if (this.destroyed) return;

    const { offsetY, scaleY } = resolveVerticalProjection(verticalProjection);
    if (
      spawns !== this.renderedSpawns ||
      consumedCollectibleIds !== this.renderedConsumedIds ||
      offsetY !== this.renderedOffsetY ||
      scaleY !== this.renderedScaleY
    ) {
      this.renderedSpawns = spawns;
      this.renderedConsumedIds = consumedCollectibleIds;
      this.renderedOffsetY = offsetY;
      this.renderedScaleY = scaleY;
      this.assignSprites(spawns, consumedCollectibleIds, offsetY, scaleY);
    }

    const { distance } = runState;
    this.presented.forEach((spawn, index) => {
      const image = this.pool[index];
      if (!image) return;
      image.x = playerScreenX + spawn.runDistance - distance;
      image.y = offsetY + spawn.y * scaleY;
      if (magnetScreenY !== null) {
        const pullX = playerScreenX - image.x;
        const pullY = magnetScreenY - image.y;
        const pull = Math.max(0, 1 - Math.hypot(pullX, pullY) / MAGNET_VISIBLE_REACH) ** 2;
        image.x += pullX * pull;
        image.y += pullY * pull;
      }
      if (spawn.value > PROTOTYPE_COLLECTIBLE_VALUE) {
        image.setRotation(Math.sin((distance + spawn.runDistance) / 90) * 0.14);
        return;
      }
      const turn = distance / SPIN_DISTANCE_PER_FRAME + spawn.runDistance / SPIN_WAVE_DISTANCE;
      const frame = COIN_FRAMES[Math.floor(turn) % COIN_FRAMES.length] ?? COIN_FRAMES[0];
      if (image.frame?.name !== frame) image.setFrame(frame);
    });
  }

  getPresentedCollectibleCount(): number {
    return this.presented.length;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.presented = [];
    for (const image of this.pool) image.destroy();
    this.pool.length = 0;
  }

  private assignSprites(
    spawns: ReadonlyArray<Readonly<LogicalCollectibleSpawnInstance>>,
    consumedCollectibleIds: ReadonlyArray<string>,
    _offsetY: number,
    scaleY: number,
  ): void {
    const consumed = new Set(consumedCollectibleIds);
    this.presented = spawns.filter(
      (spawn) => !consumed.has(getLogicalCollectibleSpawnIdentity(spawn)),
    );
    this.presented.forEach((spawn, index) => {
      const precious = spawn.value > PROTOTYPE_COLLECTIBLE_VALUE;
      const image = this.pool[index] ?? this.createSprite();
      image
        .setFrame(precious ? GEM_FRAME : COIN_FRAMES[0])
        .setScale((precious ? GEM_SCALE : COIN_SCALE) * scaleY)
        .setRotation(0)
        .setVisible(true);
    });
    for (let index = this.presented.length; index < this.pool.length; index += 1) {
      this.pool[index]?.setVisible(false);
    }
  }

  private createSprite(): GameObjects.Image {
    const image = this.scene.add.image(0, 0, ART_ATLAS_KEY, COIN_FRAMES[0]).setDepth(COIN_DEPTH);
    this.pool.push(image);
    return image;
  }
}
