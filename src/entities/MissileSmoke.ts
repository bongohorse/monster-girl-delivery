import type { GameObjects, Scene } from 'phaser';
import type { RunMotionState } from '../systems/RunMotionSimulation';
import { ART_UNIT, addArt } from './GameArt';

/** Behind rockets, coins and every other hazard, so it never hides anything that matters. */
const SMOKE_DEPTH = -48;
/** Way of the rocket between two puffs. */
const PUFF_SPACING = 13;
const PUFF_SECONDS = 1.7;
/** Enough for the full trails of three rockets; the oldest puff makes room for a new one. */
const PUFF_LIMIT = 168;
/** Rising quickly at first, then drifting. */
const RISE = { distance: 54, response: 1.1 } as const;
const SIZE = { from: 0.42, to: 1.8 } as const;
const OPACITY = 0.62;
/** A puff leaves the nozzle glowing and cools down to pale smoke. */
const TINTS = [0xffc27a, 0xf0c9b8, 0xd9d0e8, 0xc3badb, 0xb1a8ce] as const;
const GLOW_SECONDS = 0.16;

/** Where the exhaust of a rocket is; `runDistance` and `y` in the street, not on the screen. */
export interface SmokeSource {
  readonly runDistance: number;
  readonly y: number;
}

interface Puff {
  readonly image: GameObjects.Image;
  bornAt: number;
  runDistance: number;
  spread: number;
  y: number;
}

/**
 * Smoke behind the rockets. It stays where it was blown out while the run goes on, rises slowly,
 * grows and dissolves, and it outlives the rocket. Decoration only.
 */
export class MissileSmoke {
  private readonly puffs: Puff[] = [];
  private next = 0;
  private count = 0;
  private lastSeconds = 0;

  constructor(private readonly scene: Scene) {}

  /** Fills the way of a nozzle between two frames, so the trail has no holes at any frame rate. */
  trail(
    from: Readonly<SmokeSource> | null,
    to: Readonly<SmokeSource>,
    seconds: number,
  ): Readonly<SmokeSource> {
    if (!from) return to;
    const way = Math.hypot(to.runDistance - from.runDistance, to.y - from.y);
    const steps = Math.min(PUFF_LIMIT, Math.floor(way / PUFF_SPACING));
    if (steps === 0) return from;
    let last = from;
    for (let step = 1; step <= steps; step += 1) {
      const share = (step * PUFF_SPACING) / way;
      last = {
        runDistance: from.runDistance + (to.runDistance - from.runDistance) * share,
        y: from.y + (to.y - from.y) * share,
      };
      this.emit(last, seconds);
    }
    return last;
  }

  render(runState: Readonly<RunMotionState>, playerScreenX: number): void {
    const seconds = runState.simulationSeconds ?? 0;
    // A retry starts its clock at zero again and must not inherit the smoke.
    if (seconds < this.lastSeconds) {
      for (const puff of this.puffs) puff.bornAt = Number.NEGATIVE_INFINITY;
    }
    this.lastSeconds = seconds;
    for (const { bornAt, image, runDistance, spread, y } of this.puffs) {
      const age = seconds - bornAt;
      if (age >= PUFF_SECONDS) {
        image.setVisible(false);
        continue;
      }
      const share = age / PUFF_SECONDS;
      const risen = RISE.distance * (1 - Math.exp(-age * RISE.response));
      const tint = Math.min(TINTS.length - 1, Math.floor(age / GLOW_SECONDS));
      image
        .setPosition(
          playerScreenX + runDistance - runState.distance + spread * 16 * share,
          y - risen * (0.8 + spread * 0.35) + spread * 7,
        )
        .setScale(ART_UNIT * (SIZE.from + (SIZE.to - SIZE.from) * Math.sqrt(share)))
        .setRotation(spread * 3 + share * spread)
        .setTint(TINTS[tint] ?? 0xffffff)
        .setAlpha(OPACITY * (1 - share) ** 1.4)
        .setVisible(true);
    }
  }

  destroy(): void {
    for (const { image } of this.puffs) image.destroy();
    this.puffs.length = 0;
  }

  private emit({ runDistance, y }: Readonly<SmokeSource>, seconds: number): void {
    this.count += 1;
    // From -1 to 1, scattered but the same in every run.
    const spread = ((this.count * 61) % 97) / 48 - 1;
    const puff = this.puffs[this.next];
    if (puff) {
      Object.assign(puff, { bornAt: seconds, runDistance, spread, y });
    } else {
      const image = addArt(this.scene, 'puff', SMOKE_DEPTH).setVisible(false);
      this.puffs.push({ bornAt: seconds, image, runDistance, spread, y });
    }
    this.next = (this.next + 1) % PUFF_LIMIT;
  }
}
