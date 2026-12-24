import type { Scene } from 'phaser';
import type { ViewportSnapshot } from '../core/ViewportService';
import { getStreetTop } from '../game/Stage';
import { ART_UNIT, ArtPool, residentFrame } from './GameArt';

const DEPTH = -60;
/** One resident lives somewhere inside each block of this length. */
const BLOCK_LENGTH = 430;
const SCALE = 0.6;
const FEET = 49;
/** Behind the play plane: darker and cooler than waiting customers. */
const TINT = 0xb9aed6;
const CHEER_DISTANCE = 120;
const MARGIN = 60;

/** Small deterministic hash for decoration; gameplay seeds stay untouched. */
const hash = (value: number): number => {
  let mixed = Math.imul(value ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  mixed = Math.imul(mixed ^ (mixed >>> 13), 0xc2b2ae35) >>> 0;
  return ((mixed ^ (mixed >>> 16)) >>> 0) / 4_294_967_296;
};

/** Residents on the pavement. They stroll, wave and cheer, and nothing can touch them. */
export class StreetLifePresentation {
  private readonly people: ArtPool;
  private readonly shadows: ArtPool;

  constructor(scene: Scene) {
    this.shadows = new ArtPool(scene, DEPTH - 1);
    this.people = new ArtPool(scene, DEPTH);
  }

  render(
    distance: number,
    seconds: number,
    playerScreenX: number,
    viewport: Readonly<ViewportSnapshot>,
  ): void {
    this.people.begin();
    this.shadows.begin();
    const streetTop = getStreetTop(viewport.height);
    const left = distance - playerScreenX - MARGIN;
    const right = left + viewport.width + MARGIN * 2;
    for (
      let block = Math.floor((left - BLOCK_LENGTH) / BLOCK_LENGTH);
      block <= Math.floor(right / BLOCK_LENGTH);
      block += 1
    ) {
      const roll = hash(block * 3 + 1);
      if (roll < 0.28) continue;
      const strolls = roll > 0.55;
      const direction = hash(block * 3 + 2) > 0.5 ? 1 : -1;
      const phase = hash(block * 3 + 3) * 20;
      const offset = strolls ? Math.sin((seconds + phase) * 0.25) * 90 : 0;
      const forward = Math.cos((seconds + phase) * 0.25) >= 0 ? 1 : -1;
      const at = block * BLOCK_LENGTH + hash(block * 3 + 4) * (BLOCK_LENGTH - 120) + offset;
      if (at < left || at > right) continue;
      const near = Math.abs(at - distance) < CHEER_DISTANCE;
      const step = seconds * (strolls ? 9 : 3) + phase;
      const hop = near ? Math.abs(Math.sin(seconds * 9 + phase)) * 9 : 0;
      const x = playerScreenX + at - distance;
      const feetY = streetTop + 7 + hash(block * 3 + 5) * 6;
      this.shadows
        .next('shadow')
        .setPosition(x, feetY)
        .setScale(ART_UNIT * 0.62, ART_UNIT * 0.5)
        .setAlpha(0.7);
      this.people
        .next(
          residentFrame(
            Math.floor(hash(block * 3 + 6) * 6),
            near ? 'happy' : strolls ? 'walk' : 'wave',
          ),
        )
        .setPosition(x, feetY - FEET * SCALE - hop - (strolls ? Math.abs(Math.sin(step)) * 2.4 : 0))
        .setScale(ART_UNIT * SCALE)
        .setFlipX((strolls ? forward : direction) < 0)
        .setRotation(Math.sin(step) * (strolls ? 0.07 : 0.03))
        .setTint(TINT);
    }
    this.people.finish();
    this.shadows.finish();
  }

  destroy(): void {
    this.people.destroy();
    this.shadows.destroy();
  }
}
