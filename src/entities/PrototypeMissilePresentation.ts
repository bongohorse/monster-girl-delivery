import type { GameObjects, Scene } from 'phaser';
import { projectLogicalYToScreen } from '../game/PrototypeFlightLayout';
import type { LogicalHazardSpawnInstance } from '../generation/PatternSpawnScheduler';
import {
  isTargetLockStrikeHazardBehavior,
  resolveTargetLockStrikeHitbox,
} from '../hazards/HazardArchetype';
import {
  PROTOTYPE_MISSILE_WARNING_BLINK_SECONDS,
  PROTOTYPE_MISSILE_WARNING_EDGE_MARGIN,
} from '../hazards/PrototypeMissileHazard';
import {
  getTelegraphedHazardLifecycle,
  type TelegraphedHazardSimulationState,
} from '../hazards/TelegraphedHazardSimulation';
import type { RunMotionState } from '../systems/RunMotionSimulation';
import { ART_UNIT, addArt } from './GameArt';
import { getFlyingMissileHitbox, type ScreenPoint } from './HazardPlaces';
import type { SmokeSource } from './MissileSmoke';

const MISSILE_DEPTH = -44;
/** The accepted rocket drawing is slightly wider and taller than its forgiving hitbox. */
const MISSILE_WIDTH_SCALE = 1.75;
const MISSILE_HEIGHT_SCALE = 1.25;
/** In front of parcels and customers, which enter from the same edge. */
const WARNING_DEPTH = 30;
/** Moves the sign away from the screen edge, so it stays complete when it locks and trembles. */
const WARNING_INSET = 10;
const FLAME_FRAMES = 4;

/** Warning sign, rocket and exhaust of one missile. It always comes from the right. */
export class PrototypeMissilePresentation {
  private readonly flame: GameObjects.Image;
  private readonly glow: GameObjects.Image;
  private readonly rocket: GameObjects.Image;
  private readonly sign: GameObjects.Image;

  /** Where the flame ends, while the rocket flies. */
  nozzle: Readonly<ScreenPoint> | null = null;
  /** Where the smoke behind it ends so far. */
  smokeEnd: Readonly<SmokeSource> | null = null;

  constructor(
    scene: Scene,
    private readonly hazard: Readonly<LogicalHazardSpawnInstance>,
  ) {
    this.glow = addArt(scene, 'zapper-halo', MISSILE_DEPTH - 2);
    this.flame = addArt(scene, 'flame-0', MISSILE_DEPTH - 1)
      .setOrigin(0.5, 0.06)
      .setRotation(-Math.PI / 2);
    this.rocket = scene.add.image(0, 0, 'red-monster-missile').setDepth(MISSILE_DEPTH);
    // Painted flying to the right, like the rocket that will follow.
    this.sign = addArt(scene, 'missile-warning', WARNING_DEPTH).setFlipX(true);
  }

  render(
    { distance }: Readonly<RunMotionState>,
    playerScreenX: number,
    telegraphed: Readonly<TelegraphedHazardSimulationState>,
    offsetY: number,
    viewWidth: number,
  ): void {
    this.nozzle = null;
    for (const image of [this.flame, this.glow, this.rocket, this.sign]) image.setVisible(false);
    const { behavior } = this.hazard;
    const lifecycle = getTelegraphedHazardLifecycle(telegraphed, this.hazard);
    if (!lifecycle || !isTargetLockStrikeHazardBehavior(behavior)) return;

    const { elapsedPhaseSeconds, phase } = lifecycle;
    const target = lifecycle.lockedTarget ?? lifecycle.latestObservedTarget;
    if (phase === 'active') {
      const { bottom, left, right, top } = getFlyingMissileHitbox(
        this.hazard,
        telegraphed,
        lifecycle,
        { courierX: playerScreenX, runDistance: distance, width: viewWidth },
      );
      const x = playerScreenX + (left + right) / 2 - distance;
      const y = projectLogicalYToScreen((top + bottom) / 2, offsetY);
      this.fly(x, y, right - left, bottom - top, elapsedPhaseSeconds);
    } else if (phase !== 'expired') {
      const { bottom, top } = resolveTargetLockStrikeHitbox(this.hazard, target.positionY);
      const { leftOffset, rightOffset } = behavior.lifecycle.warningGeometry;
      const edge = PROTOTYPE_MISSILE_WARNING_EDGE_MARGIN + (rightOffset - leftOffset) / 2;
      this.warn(
        viewWidth - edge - WARNING_INSET,
        projectLogicalYToScreen((top + bottom) / 2, offsetY),
        phase === 'lock',
        elapsedPhaseSeconds,
      );
    }
  }

  destroy(): void {
    for (const image of [this.flame, this.glow, this.rocket, this.sign]) image.destroy();
  }

  /** The sign follows the courier's height, then locks, turns yellow and trembles. */
  private warn(x: number, y: number, locked: boolean, seconds: number): void {
    const lit = locked || Math.floor(seconds / PROTOTYPE_MISSILE_WARNING_BLINK_SECONDS) % 2 === 0;
    const shake = locked ? Math.sin(seconds * 70) * 2.4 : 0;
    this.sign
      .setFrame(locked ? 'missile-lock' : 'missile-warning')
      .setPosition(x + shake, y)
      .setScale(ART_UNIT * (locked ? 1.18 : 0.96 + Math.sin(seconds * 9) * 0.05))
      .setAlpha(lit ? 1 : 0.45)
      .setVisible(true);
  }

  private fly(x: number, y: number, width: number, height: number, seconds: number): void {
    const drawnWidth = width * MISSILE_WIDTH_SCALE;
    const wobble = Math.sin(seconds * 23) * 1.6;
    this.rocket
      .setPosition(x, y + wobble)
      .setDisplaySize(drawnWidth, height * MISSILE_HEIGHT_SCALE)
      .setRotation(Math.sin(seconds * 17) * 0.03)
      .setVisible(true);
    this.flame
      .setFrame(`flame-${Math.floor(seconds * 24) % FLAME_FRAMES}`)
      .setPosition(x + drawnWidth * 0.4, y + wobble)
      .setScale(ART_UNIT * 0.95, ART_UNIT * (1.15 + Math.sin(seconds * 53) * 0.15))
      .setVisible(true);
    this.glow
      .setPosition(x + drawnWidth * 0.5, y)
      .setScale(ART_UNIT * 1.3)
      .setVisible(true);
    this.nozzle = { x: x + drawnWidth * 0.62, y: y + wobble };
  }
}
