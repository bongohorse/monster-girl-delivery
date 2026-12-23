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
import { COIN_FRAMES } from './PixelSprites';

const SAFE_COIN_SCALE = 0.55;
const RISK_COIN_SCALE = 0.68;
const SAFE_COIN_TINT = 0xffffff;
const RISK_COIN_TINT = 0xffb9a8;
/** Coins turn with travelled distance, so they hold still whenever the run does. */
const SPIN_DISTANCE_PER_FRAME = 30;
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
  private spinFrame = 0;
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

    const spinFrame = Math.floor(runState.distance / SPIN_DISTANCE_PER_FRAME) % COIN_FRAMES.length;
    const spun = spinFrame !== this.spinFrame;
    this.spinFrame = spinFrame;
    const texture = this.getSpinTexture();
    this.presented.forEach((spawn, index) => {
      const image = this.pool[index];
      if (!image) return;
      image.x = playerScreenX + spawn.runDistance - runState.distance;
      if (spun) image.setTexture(texture);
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

  private getSpinTexture(): string {
    return COIN_FRAMES[this.spinFrame] ?? COIN_FRAMES[0] ?? '';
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
        .setTexture(this.getSpinTexture())
        .setScale((risky ? RISK_COIN_SCALE : SAFE_COIN_SCALE) * scaleY)
        .setTint(risky ? RISK_COIN_TINT : SAFE_COIN_TINT)
        .setVisible(true);
      image.y = offsetY + spawn.y * scaleY;
    });
    for (let index = this.presented.length; index < this.pool.length; index += 1) {
      this.pool[index]?.setVisible(false);
    }
  }

  private createSprite(): GameObjects.Image {
    const image = this.scene.add.image(0, 0, this.getSpinTexture()).setDepth(COIN_DEPTH);
    this.pool.push(image);
    return image;
  }
}
