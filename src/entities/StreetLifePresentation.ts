import type { Scene } from 'phaser';
import type { ViewportSnapshot } from '../core/ViewportService';
import { getStreetTop } from '../game/Stage';
import { decorHash as hash } from './DecorHash';
import { ART_UNIT, ArtPool, RESIDENTS, residentFrame } from './GameArt';
import { type CourierInTheStreet, resolveResidentReaction } from './ResidentReaction';

const DEPTH = -60;
/** One resident per block of more than three screens: a rare sight that never crowds the street. */
const BLOCK_LENGTH = 3_600;
/** Kept free at the end of a block, so two neighbours never share one view for long. */
const BLOCK_GAP = 1_200;
const SCALE = 0.86;
/** Behind the play plane: darker and cooler than waiting customers. */
const TINT = 0xd9d0ee;
const MARGIN = 60;

/** Everyone passes once per round, so nobody meets a twin on the next corner. */
const residentOf = (block: number): number => {
  const count = RESIDENTS.length;
  const round = Math.floor(block / count);
  return ((block % count) + count + Math.floor(hash(round) * count)) % count;
};

/** Residents on the pavement. They stroll, wave, duck and cheer, and nothing can touch them. */
export class StreetLifePresentation {
  private readonly people: ArtPool;
  private readonly shadows: ArtPool;
  /** Where the run ended; `null` while she flies. */
  private crashDistance: number | null = null;

  constructor(scene: Scene) {
    this.shadows = new ArtPool(scene, DEPTH - 1);
    this.people = new ArtPool(scene, DEPTH);
  }

  render(
    distance: number,
    seconds: number,
    playerScreenX: number,
    viewport: Readonly<ViewportSnapshot>,
    courier: Readonly<CourierInTheStreet>,
    /** The lake on the screen, from its left to its right edge; empty without one. */
    [shore, farShore]: readonly [number, number] = [0, 0],
  ): void {
    this.people.begin();
    this.shadows.begin();
    const streetTop = getStreetTop(viewport.height);
    const { crashSeconds } = courier;
    this.crashDistance = crashSeconds === null ? null : (this.crashDistance ?? distance);
    // Whoever was in sight at the crash stays to the end, wherever the street slides and she runs.
    const left = (this.crashDistance ?? distance) - playerScreenX - MARGIN;
    const strollSeconds = seconds - (crashSeconds ?? 0);
    const right = left + viewport.width + MARGIN * 2;
    for (
      let block = Math.floor((left - BLOCK_LENGTH) / BLOCK_LENGTH);
      block <= Math.floor(right / BLOCK_LENGTH);
      block += 1
    ) {
      const strolls = hash(block * 3 + 1) > 0.4;
      const phase = hash(block * 3 + 3) * 20;
      const offset = strolls ? Math.sin((strollSeconds + phase) * 0.25) * 90 : 0;
      const forward = Math.cos((strollSeconds + phase) * 0.25) >= 0 ? 1 : -1;
      const at = block * BLOCK_LENGTH + hash(block * 3 + 4) * (BLOCK_LENGTH - BLOCK_GAP) + offset;
      if (at < left || at > right) continue;
      const reaction = resolveResidentReaction(at - distance, courier, seconds * 9 + phase);
      const worried = reaction.mood === 'worried';
      const home = playerScreenX + at - distance;
      // Nobody strolls across the lake.
      if (home > shore && home < farShore) continue;
      const wanted = home + reaction.offsetX;
      // Whoever hurries to a courier out on the lake waits at the edge of it.
      const x =
        shore === farShore
          ? wanted
          : home <= shore
            ? Math.min(wanted, shore)
            : Math.max(wanted, farShore);
      const hurries = reaction.hurrying && x === wanted;
      const walks = worried ? hurries : strolls;
      const step = seconds * (hurries ? 17 : walks ? 9 : 3) + phase;
      // The happy pose belongs to a customer with her parcel; passers-by cheer by waving.
      const cheers = reaction.mood === 'cheers' || reaction.mood === 'leaps';
      const frame = worried ? 'sad' : strolls && !cheers ? 'walk' : 'wave';
      // A stroller looks where she goes; everyone else follows the courier with her eyes.
      const looksRight = frame === 'walk' ? forward > 0 : distance > at;
      const feetY = streetTop + 7 + hash(block * 3 + 5) * 6;
      this.shadows
        .next('shadow')
        .setPosition(x, feetY)
        .setScale(ART_UNIT * 0.62, ART_UNIT * 0.5)
        .setAlpha(0.7);
      this.people
        .next(residentFrame(residentOf(block), frame))
        .setPosition(x, feetY - reaction.jump - (walks ? Math.abs(Math.sin(step)) * 2.4 : 0))
        .setScale(
          ART_UNIT * SCALE * (1 + (1 - reaction.squash) * 0.35),
          ART_UNIT * SCALE * reaction.squash,
        )
        .setFlipX(looksRight)
        .setRotation(Math.sin(step) * (walks ? 0.07 : 0.03))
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
