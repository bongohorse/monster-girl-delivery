import type { GameObjects, Scene } from 'phaser';
import {
  type PrototypeVerticalOffsetOrProjection,
  resolveVerticalProjection,
} from '../game/PrototypeFlightLayout';
import type { LogicalHazardSpawnInstance } from '../generation/PatternSpawnScheduler';
import { resolveHazardHitboxAtRunDistance } from '../hazards/HazardArchetype';
import type { RunMotionState } from '../systems/RunMotionSimulation';
import { decorHash } from './DecorHash';
import { ART_UNIT, addArt, MINES } from './GameArt';

/** Diameter of the drawn mine body; the spikes around it only warn and forgive. */
const DRAWN_BODY_SIZE = 52;
/** Reaches past the spikes: a dark mine in front of dark houses glows like every other danger. */
const GLOW_SCALE = 1.8;

/** The spike mine follows its logical hitbox, resting or drifting; it never owns collision. */
export class MoltenSpikePresentation {
  private readonly glow: GameObjects.Image;
  private readonly image: GameObjects.Image;

  constructor(
    scene: Scene,
    private readonly hazard: Readonly<LogicalHazardSpawnInstance>,
  ) {
    this.glow = addArt(scene, 'zapper-halo', -51);
    const face = Math.floor(decorHash(Math.round(hazard.hitbox.left)) * MINES.length);
    this.image = addArt(scene, MINES[face] ?? MINES[0], -50);
  }

  render(
    runState: Readonly<RunMotionState>,
    playerScreenX: number,
    verticalProjection: PrototypeVerticalOffsetOrProjection = 0,
  ): void {
    const projection = resolveVerticalProjection(verticalProjection);
    const hitbox = resolveHazardHitboxAtRunDistance(this.hazard, runState.distance);
    const x = playerScreenX + (hitbox.left + hitbox.right) / 2 - runState.distance;
    const y = projection.offsetY + ((hitbox.top + hitbox.bottom) / 2) * projection.scaleY;
    const scale = (ART_UNIT * (hitbox.right - hitbox.left)) / DRAWN_BODY_SIZE;
    const beat = (runState.simulationSeconds ?? 0) * 4;
    this.image
      .setPosition(x, y)
      .setScale(scale * 1.08 * (1 + Math.sin(beat) * 0.035))
      .setRotation(Math.sin(beat * 0.6) * 0.16);
    this.glow
      .setPosition(x, y)
      .setScale(scale * GLOW_SCALE)
      .setAlpha(0.8 + Math.sin(beat) * 0.15);
  }

  destroy(): void {
    this.glow.destroy();
    this.image.destroy();
  }
}
