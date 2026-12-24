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
import type { CoinPlacement } from './PiggyBankPresentation';

/** The precious pickup of a daring line looks different, so its worth reads before the risk. */
const GEM_FRAME = 'gem';
const COIN_SCALE = ART_UNIT * 0.92;
const GEM_SCALE = ART_UNIT * 0.95;
/** Coins turn with travelled distance, so they hold still whenever the run does. */
const SPIN_DISTANCE_PER_FRAME = 18;
/** Neighbours turn slightly ahead, so a whole formation never shows its thin edges at once. */
const SPIN_WAVE_DISTANCE = 96;
/** Coins lean towards her from here on; the pickup itself stays with the run. */
const VISIBLE_PULL = { afoot: 92, riding: 210 } as const;
/** Run distance in which a collected coin flies the rest of the way into her bag. */
const CATCH_DISTANCE = 44;
const MAXIMUM_CATCHES = 24;
const CATCH_DEPTH = 1;
const COIN_DEPTH = -40;

export interface CoinCatcher {
  readonly riding: boolean;
  readonly screenY: number;
}

interface CaughtCoin {
  readonly fromX: number;
  readonly fromY: number;
  readonly image: GameObjects.Image;
  readonly startDistance: number;
}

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
  private readonly catches: CaughtCoin[] = [];
  private readonly idleCatches: GameObjects.Image[] = [];
  private destroyed = false;

  constructor(private readonly scene: Scene) {}

  sync(
    spawns: ReadonlyArray<Readonly<LogicalCollectibleSpawnInstance>>,
    consumedCollectibleIds: ReadonlyArray<string>,
    runState: Readonly<RunMotionState>,
    playerScreenX: number,
    verticalProjection: PrototypeVerticalOffsetOrProjection = 0,
    /** The courier who draws coins in; without her they simply disappear. */
    catcher: Readonly<CoinCatcher> | null = null,
    /** Lets a scene draw a coin on its way to the place where the run counts it. */
    place?: (spawn: Readonly<LogicalCollectibleSpawnInstance>) => Readonly<CoinPlacement>,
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
      if (catcher) this.catchCollected(consumedCollectibleIds, runState.distance);
      this.assignSprites(spawns, consumedCollectibleIds, offsetY, scaleY);
    }

    const { distance } = runState;
    const visiblePull = catcher?.riding ? VISIBLE_PULL.riding : VISIBLE_PULL.afoot;
    this.presented.forEach((spawn, index) => {
      const image = this.pool[index];
      if (!image) return;
      image.x = playerScreenX + spawn.runDistance - distance;
      image.y = offsetY + spawn.y * scaleY;
      if (place) {
        const placement = place(spawn);
        image.x += placement.offsetX;
        image.y += placement.offsetY * scaleY;
        image.setVisible(placement.visible);
      }
      if (catcher) {
        const pullX = playerScreenX - image.x;
        const pullY = catcher.screenY - image.y;
        const pull = Math.max(0, 1 - Math.hypot(pullX, pullY) / visiblePull) ** 2;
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
    this.moveCaughtCoins(distance, playerScreenX, catcher?.screenY ?? null);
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
    for (const image of [...this.idleCatches, ...this.catches.map(({ image }) => image)]) {
      image.destroy();
    }
    this.catches.length = 0;
    this.idleCatches.length = 0;
  }

  /** Coins that were on screen a moment ago and now belong to her start their short flight. */
  private catchCollected(consumedCollectibleIds: ReadonlyArray<string>, distance: number): void {
    const consumed = new Set(consumedCollectibleIds);
    this.presented.forEach((spawn, index) => {
      const source = this.pool[index];
      if (!source || !consumed.has(getLogicalCollectibleSpawnIdentity(spawn))) return;
      if (this.catches.length >= MAXIMUM_CATCHES) return;
      const image =
        this.idleCatches.pop() ??
        this.scene.add.image(0, 0, ART_ATLAS_KEY, COIN_FRAMES[0]).setDepth(CATCH_DEPTH);
      image
        .setFrame(spawn.value > PROTOTYPE_COLLECTIBLE_VALUE ? GEM_FRAME : COIN_FRAMES[0])
        .setPosition(source.x, source.y)
        .setVisible(true);
      this.catches.push({ fromX: source.x, fromY: source.y, image, startDistance: distance });
    });
  }

  private moveCaughtCoins(distance: number, courierX: number, courierY: number | null): void {
    for (let index = this.catches.length - 1; index >= 0; index -= 1) {
      const caught = this.catches[index];
      if (!caught) continue;
      const share = (distance - caught.startDistance) / CATCH_DISTANCE;
      // A retry starts at zero again and must not leave coins hanging in the air.
      if (courierY === null || share < 0 || share >= 1) {
        caught.image.setVisible(false);
        this.idleCatches.push(caught.image);
        this.catches.splice(index, 1);
        continue;
      }
      const eased = share * share;
      caught.image
        .setPosition(
          caught.fromX + (courierX - caught.fromX) * eased,
          caught.fromY + (courierY - caught.fromY) * eased,
        )
        .setScale(COIN_SCALE * (1 - share * 0.55));
    }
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
