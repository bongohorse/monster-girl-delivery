import type { GameObjects, Scene } from 'phaser';
import {
  type PrototypeVerticalOffsetOrProjection,
  projectLogicalYToScreen,
  resolveVerticalProjection,
} from '../game/PrototypeFlightLayout';
import type { LogicalHazardSpawnInstance } from '../generation/PatternSpawnScheduler';
import { isPrototypeLaserHazard } from '../hazards/PrototypeLaserHazard';
import type { TimedLaserLifecycleState } from '../hazards/TimedLaserLifecycle';
import type { RunMotionState } from '../systems/RunMotionSimulation';
import { ART_UNIT, addArt } from './GameArt';

const LASER_DEPTH = -45;
/** The drawn beam core is lethal at this thickness inside a 72 unit high sprite. */
const BEAM_CORE_THICKNESS = 24;
const BEAM_SPRITE_THICKNESS = 72;
const AIM_SPRITE_THICKNESS = 24;
const EMITTER_REST_INSET = 26;
const EMITTER_HIDDEN_INSET = -44;
/** Distance from the emitter center to its muzzle. */
const EMITTER_MUZZLE = 33;
const EMITTER_SLIDE_SHARE = 0.45;

const getLogicalViewport = (scene: Scene): Readonly<{ height: number; width: number }> | null => {
  const camera = scene.cameras?.main;
  const zoom = camera?.zoom;
  if (
    !camera ||
    !Number.isFinite(camera.width) ||
    !Number.isFinite(camera.height) ||
    !Number.isFinite(zoom) ||
    zoom === undefined ||
    zoom <= 0
  ) {
    return null;
  }
  return Object.freeze({ width: camera.width / zoom, height: camera.height / zoom });
};

const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));
const easeOut = (value: number): number => 1 - (1 - clamp01(value)) ** 3;

interface LaserLook {
  readonly aimAlpha: number;
  readonly aimThickness: number;
  readonly beamAlpha: number;
  readonly beamThickness: number;
  readonly emitterReach: number;
  readonly flare: number;
}

const HIDDEN_LOOK: Readonly<LaserLook> = Object.freeze({
  aimAlpha: 0,
  aimThickness: 1,
  beamAlpha: 0,
  beamThickness: 1,
  emitterReach: 0,
  flare: 0,
});

/** Appearance of one lifecycle moment. The full beam shows only while it is lethal. */
export const resolveLaserLook = (
  phase: TimedLaserLifecycleState['phase'],
  progress: number,
  seconds: number,
): Readonly<LaserLook> => {
  const shimmer = Math.sin(seconds * 47);
  switch (phase) {
    case 'off':
      return HIDDEN_LOOK;
    case 'telegraph':
      return {
        ...HIDDEN_LOOK,
        aimAlpha: clamp01((progress - 0.25) * 3) * (0.5 + 0.2 * Math.sin(seconds * 14)),
        emitterReach: easeOut(progress / EMITTER_SLIDE_SHARE),
        flare: 0.12 + 0.1 * progress,
      };
    case 'charge':
      return {
        ...HIDDEN_LOOK,
        aimAlpha: 0.65 + 0.35 * Math.abs(Math.sin(progress * Math.PI * 7)),
        aimThickness: 1 + progress * 0.7,
        emitterReach: 1,
        flare: 0.25 + 0.6 * progress,
      };
    case 'on':
      return {
        ...HIDDEN_LOOK,
        // A short overshoot sells the discharge without hiding the lethal core.
        beamAlpha: 1,
        beamThickness: 1 + 0.35 * (1 - clamp01(progress * 6)) + shimmer * 0.05,
        emitterReach: 1,
        flare: 1 + shimmer * 0.1,
      };
    default:
      return {
        ...HIDDEN_LOOK,
        beamAlpha: 0.7 * (1 - clamp01(progress * 2)),
        beamThickness: Math.max(0.05, 1 - progress * 2),
        emitterReach: 1 - easeOut(progress),
        flare: 0.4 * (1 - progress),
      };
  }
};

/** Presentation-only renderer; lifecycle and collision remain Phaser-independent authorities. */
export class PrototypeLaserPresentation {
  private readonly aim: GameObjects.Image;
  private readonly beam: GameObjects.Image;
  private readonly emitters: ReadonlyArray<GameObjects.Image>;
  private readonly flares: ReadonlyArray<GameObjects.Image>;

  constructor(
    private readonly scene: Scene,
    private readonly hazard: Readonly<LogicalHazardSpawnInstance>,
  ) {
    if (!isPrototypeLaserHazard(hazard)) {
      throw new TypeError('PrototypeLaserPresentation requires a Laser hazard.');
    }
    const add = (frame: string, depth: number) => addArt(scene, frame, depth).setVisible(false);
    this.aim = add('laser-aim', LASER_DEPTH);
    this.beam = add('laser-beam', LASER_DEPTH);
    this.flares = [add('laser-flare', LASER_DEPTH + 1), add('laser-flare', LASER_DEPTH + 1)];
    this.emitters = [add('laser-emitter', LASER_DEPTH + 2), add('laser-emitter', LASER_DEPTH + 2)];
  }

  render(
    runState: Readonly<RunMotionState>,
    playerScreenX: number,
    lifecycle: Readonly<TimedLaserLifecycleState> | null,
    verticalProjection: PrototypeVerticalOffsetOrProjection = 0,
  ): void {
    const viewport = getLogicalViewport(this.scene);
    if (!viewport || !isPrototypeLaserHazard(this.hazard)) return;
    const phase = lifecycle && !lifecycle.complete ? lifecycle.phase : 'off';
    const { behavior } = this.hazard;
    const phaseSeconds = {
      charge: behavior.lifecycle.chargeSeconds,
      off: behavior.lifecycle.offSeconds,
      on: behavior.lifecycle.onSeconds,
      recovery: behavior.lifecycle.recoverySeconds,
      telegraph: behavior.lifecycle.telegraphSeconds,
    }[phase];
    const elapsed = lifecycle?.elapsedPhaseSeconds ?? 0;
    const progress = clamp01(phaseSeconds > 0 ? elapsed / phaseSeconds : 1);
    const look = resolveLaserLook(phase, progress, elapsed);

    const projection = resolveVerticalProjection(verticalProjection);
    const horizontal = behavior.orientation === 'horizontal';
    const { hitbox } = this.hazard;
    const centerX = playerScreenX + (hitbox.left + hitbox.right) / 2 - runState.distance;
    const centerY = projectLogicalYToScreen((hitbox.top + hitbox.bottom) / 2, projection);
    const finiteLength = behavior.finiteLength ?? 1;
    // Everything below works along the beam; `place` turns it into screen coordinates.
    const across = horizontal
      ? centerY
      : behavior.span === 'screen'
        ? viewport.width * (behavior.screenPositionRatio ?? 0.5)
        : centerX;
    const fullLength = horizontal ? viewport.width : viewport.height;
    const alongCenter = horizontal ? centerX : centerY;
    const start = behavior.span === 'screen' ? 0 : alongCenter - finiteLength / 2;
    const end = behavior.span === 'screen' ? fullLength : alongCenter + finiteLength / 2;
    const place = (image: GameObjects.Image, along: number): GameObjects.Image =>
      horizontal ? image.setPosition(along, across) : image.setPosition(across, along);
    const turn = horizontal ? 0 : Math.PI / 2;

    const inset =
      behavior.span === 'screen'
        ? EMITTER_HIDDEN_INSET + (EMITTER_REST_INSET - EMITTER_HIDDEN_INSET) * look.emitterReach
        : 0;
    const muzzles = [start + inset + EMITTER_MUZZLE, end - inset - EMITTER_MUZZLE] as const;
    const length = Math.max(1, muzzles[1] - muzzles[0]);
    const stretch = (image: GameObjects.Image, thickness: number, alpha: number): void => {
      place(image, (muzzles[0] + muzzles[1]) / 2)
        .setVisible(alpha > 0)
        .setAlpha(alpha)
        .setDisplaySize(length, thickness)
        .setRotation(turn);
    };
    stretch(this.aim, AIM_SPRITE_THICKNESS * look.aimThickness, look.aimAlpha);
    stretch(
      this.beam,
      (BEAM_SPRITE_THICKNESS * behavior.lethalThickness * look.beamThickness) / BEAM_CORE_THICKNESS,
      look.beamAlpha,
    );
    this.emitters.forEach((emitter, index) => {
      place(emitter, index === 0 ? start + inset : end - inset)
        .setVisible(look.emitterReach > 0)
        .setFlipX(index === 1)
        .setRotation(turn);
    });
    this.flares.forEach((flare, index) => {
      place(flare, muzzles[index] ?? 0)
        .setVisible(look.flare > 0)
        .setAlpha(Math.min(1, look.flare))
        .setScale(ART_UNIT * (0.45 + look.flare * 0.65))
        .setRotation(elapsed * 3);
    });
  }

  destroy(): void {
    for (const image of [this.aim, this.beam, ...this.emitters, ...this.flares]) image.destroy();
  }
}
