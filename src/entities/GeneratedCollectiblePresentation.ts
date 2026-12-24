import type { GameObjects, Scene } from 'phaser';
import {
  type PrototypeVerticalOffsetOrProjection,
  resolveVerticalProjection,
} from '../game/PrototypeFlightLayout';
import {
  getLogicalCollectibleSpawnIdentity,
  type LogicalCollectibleSpawnInstance,
} from '../generation/GeneratedCollectibles';
import type { RunMotionState } from '../systems/RunMotionSimulation';
import { ART_ATLAS_KEY, ART_UNIT, COIN_FRAMES } from './GameArt';

/** Bonus coins on the daring line are gems, so their worth reads before the risk is taken. */
const GEM_FRAME = 'gem';
const COIN_SCALE = ART_UNIT * 0.92;
const GEM_SCALE = ART_UNIT * 0.95;
/** Coins turn with travelled distance, so they hold still whenever the run does. */
const SPIN_DISTANCE_PER_FRAME = 30;
/** Neighbours turn slightly later, which sends a glint through every formation. */
const SPIN_WAVE_DISTANCE = 96;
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
      if (spawn.intent === 'risk-reward') {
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
    offsetY: number,
    scaleY: number,
  ): void {
    const consumed = new Set(consumedCollectibleIds);
    this.presented = spawns.filter(
      (spawn) => !consumed.has(getLogicalCollectibleSpawnIdentity(spawn)),
    );
    this.presented.forEach((spawn, index) => {
      const risky = spawn.intent === 'risk-reward';
      const image = this.pool[index] ?? this.createSprite();
      image
        .setFrame(risky ? GEM_FRAME : COIN_FRAMES[0])
        .setScale((risky ? GEM_SCALE : COIN_SCALE) * scaleY)
        .setRotation(0)
        .setVisible(true);
      image.y = offsetY + spawn.y * scaleY;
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
