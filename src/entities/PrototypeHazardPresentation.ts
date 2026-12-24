import type { GameObjects, Scene } from 'phaser';
import {
  type PrototypeVerticalOffsetOrProjection,
  resolveVerticalProjection,
} from '../game/PrototypeFlightLayout';
import {
  isBehavioralLogicalHazard,
  isTargetLockStrikeHazardBehavior,
  isTelegraphedHazardBehavior,
  resolveHazardHitboxAtRunDistance,
  resolveTargetLockStrikeHitbox,
} from '../hazards/HazardArchetype';
import {
  PROTOTYPE_PLACEHOLDER_HAZARD,
  projectHazardHitboxToScreen,
} from '../hazards/PrototypeHazard';
import {
  isPrototypeMissileBehavior,
  PROTOTYPE_MISSILE_WARNING_BLINK_SECONDS,
  PROTOTYPE_MISSILE_WARNING_EDGE_MARGIN,
  resolvePrototypeMissileTravelHitbox,
} from '../hazards/PrototypeMissileHazard';
import type {
  TelegraphedHazardLifecycleState,
  TelegraphedHazardPhase,
} from '../hazards/TelegraphedHazardLifecycle';
import type { LogicalHazard } from '../systems/HazardCollision';
import type { RunMotionState } from '../systems/RunMotionSimulation';
import { ART_UNIT, addArt } from './GameArt';

const MISSILE_DEPTH = -44;
/** The accepted rocket drawing is slightly wider and taller than its forgiving hitbox. */
const MISSILE_WIDTH_SCALE = 1.75;
const MISSILE_HEIGHT_SCALE = 1.25;
/** In front of parcels and customers, which enter from the same edge. */
const WARNING_DEPTH = 30;
/** Moves the sign away from the screen edge, so it stays complete when it locks and trembles. */
const WARNING_INSET = 10;
const FLAME_FRAMES = 4;

export interface ScreenPlace {
  readonly x: number;
  readonly y: number;
}

/** Warning sign, rocket and exhaust of one missile. */
class MissileSprites {
  private readonly flame: GameObjects.Image;
  private readonly glow: GameObjects.Image;
  private readonly rocket: GameObjects.Image;
  private readonly sign: GameObjects.Image;

  /** Where the flame ends, while the rocket flies. */
  nozzle: Readonly<ScreenPlace> | null = null;

  constructor(
    scene: Scene,
    private readonly fromLeft: boolean,
  ) {
    this.glow = addArt(scene, 'zapper-halo', MISSILE_DEPTH - 2);
    this.flame = addArt(scene, 'flame-0', MISSILE_DEPTH - 1)
      .setOrigin(0.5, 0.06)
      .setRotation(fromLeft ? Math.PI / 2 : -Math.PI / 2);
    this.rocket = scene.add
      .image(0, 0, 'red-monster-missile')
      .setDepth(MISSILE_DEPTH)
      .setFlipX(fromLeft);
    // Painted flying to the right, like the rocket that will follow.
    this.sign = addArt(scene, 'missile-warning', WARNING_DEPTH).setFlipX(!fromLeft);
    this.hide();
  }

  hide(): void {
    this.nozzle = null;
    for (const image of [this.flame, this.glow, this.rocket, this.sign]) image.setVisible(false);
  }

  /** The sign follows the courier's height, then locks, turns yellow and trembles. */
  warn(x: number, y: number, locked: boolean, seconds: number): void {
    this.hide();
    const lit = locked || Math.floor(seconds / PROTOTYPE_MISSILE_WARNING_BLINK_SECONDS) % 2 === 0;
    const shake = locked ? Math.sin(seconds * 70) * 2.4 : 0;
    this.sign
      .setFrame(locked ? 'missile-lock' : 'missile-warning')
      .setPosition(x + shake + (this.fromLeft ? WARNING_INSET : -WARNING_INSET), y)
      .setScale(ART_UNIT * (locked ? 1.18 : 0.96 + Math.sin(seconds * 9) * 0.05))
      .setAlpha(lit ? 1 : 0.45)
      .setVisible(true);
  }

  fly(x: number, y: number, width: number, height: number, seconds: number): void {
    this.hide();
    const tail = this.fromLeft ? -1 : 1;
    const drawnWidth = width * MISSILE_WIDTH_SCALE;
    const wobble = Math.sin(seconds * 23) * 1.6;
    this.rocket
      .setPosition(x, y + wobble)
      .setDisplaySize(drawnWidth, height * MISSILE_HEIGHT_SCALE)
      .setRotation(Math.sin(seconds * 17) * 0.03)
      .setVisible(true);
    this.flame
      .setFrame(`flame-${Math.floor(seconds * 24) % FLAME_FRAMES}`)
      .setPosition(x + tail * drawnWidth * 0.4, y + wobble)
      .setScale(ART_UNIT * 0.95, ART_UNIT * (1.15 + Math.sin(seconds * 53) * 0.15))
      .setVisible(true);
    this.glow
      .setPosition(x + tail * drawnWidth * 0.5, y)
      .setScale(ART_UNIT * 1.3)
      .setVisible(true);
    this.nozzle = { x: x + tail * drawnWidth * 0.62, y: y + wobble };
  }

  destroy(): void {
    for (const image of [this.flame, this.glow, this.rocket, this.sign]) image.destroy();
  }
}

/** Temporary barrier presentation; logical collision and generated identity remain outside Phaser. */
export class PrototypeHazardPresentation {
  private graphics?: GameObjects.Graphics;
  private missile?: MissileSprites;
  private telegraphedPhase?: TelegraphedHazardPhase;

  constructor(
    private readonly scene: Scene,
    private readonly hazard: Readonly<LogicalHazard> = PROTOTYPE_PLACEHOLDER_HAZARD,
  ) {
    const graphics = scene.add.graphics().setDepth(-50);
    const moving = isBehavioralLogicalHazard(hazard) && hazard.behavior.kind === 'vertical-patrol';

    this.graphics = graphics;

    if (
      isBehavioralLogicalHazard(hazard) &&
      isTargetLockStrikeHazardBehavior(hazard.behavior) &&
      isPrototypeMissileBehavior(hazard.behavior)
    ) {
      // Missiles use drawn sprites in every phase; the primitive shape stays for fixtures only.
      this.missile = new MissileSprites(scene, hazard.behavior.missile.launchSide === 'left');
      graphics.setVisible(false);
      return;
    }

    if (
      isBehavioralLogicalHazard(hazard) &&
      isTelegraphedHazardBehavior(hazard.behavior) &&
      hazard.behavior.kind !== 'laser'
    ) {
      this.drawTelegraphedPhase('warning');
      return;
    }

    const width = hazard.hitbox.right - hazard.hitbox.left;
    const height = hazard.hitbox.bottom - hazard.hitbox.top;
    graphics
      .fillStyle(moving ? 0x8a4fff : 0xd93f55, 1)
      .fillRoundedRect(0, 0, width, height, 6)
      .lineStyle(4, moving ? 0x6fffe9 : 0xffd166, 1)
      .strokeRoundedRect(0, 0, width, height, 6)
      .fillStyle(moving ? 0x6fffe9 : 0xffd166, 0.9);

    for (let y = 12; y < height - 8; y += 24) {
      graphics.fillTriangle(8, y, width - 8, y + 8, 8, y + 16);
    }
  }

  render(
    runState: Readonly<RunMotionState>,
    playerScreenX: number,
    lifecycle: Readonly<TelegraphedHazardLifecycleState> | null = null,
    verticalProjection: PrototypeVerticalOffsetOrProjection = 0,
    missileLaunchRelativeLeft: number | null = null,
  ): void {
    const graphics = this.graphics;
    const missileSprites = this.missile;

    if (!graphics) {
      return;
    }

    const projection = resolveVerticalProjection(verticalProjection);

    let screenHitbox = projectHazardHitboxToScreen(
      { hitbox: resolveHazardHitboxAtRunDistance(this.hazard, runState.distance) },
      runState,
      playerScreenX,
      projection,
    );

    if (
      isBehavioralLogicalHazard(this.hazard) &&
      isTelegraphedHazardBehavior(this.hazard.behavior) &&
      this.hazard.behavior.kind !== 'laser'
    ) {
      const phase = lifecycle?.phase ?? 'warning';
      this.drawTelegraphedPhase(phase);

      if (phase === 'expired') {
        missileSprites?.hide();
        return;
      }

      const target =
        lifecycle === null
          ? null
          : phase === 'warning'
            ? lifecycle.latestObservedTarget
            : (lifecycle.lockedTarget ?? lifecycle.latestObservedTarget);
      const reactive = isTargetLockStrikeHazardBehavior(this.hazard.behavior);
      const missile = reactive && isPrototypeMissileBehavior(this.hazard.behavior);
      const camera = this.scene.cameras?.main;
      const cameraZoom = camera?.zoom;
      const logicalViewportWidth =
        camera &&
        Number.isFinite(camera.width) &&
        Number.isFinite(cameraZoom) &&
        cameraZoom !== undefined &&
        cameraZoom > 0
          ? camera.width / cameraZoom
          : null;

      if (reactive && target) {
        const resolvedHitbox =
          missile && lifecycle && phase === 'active' && logicalViewportWidth !== null
            ? resolvePrototypeMissileTravelHitbox(
                this.hazard,
                target,
                lifecycle.elapsedPhaseSeconds,
                {
                  playerRunDistance: runState.distance,
                  playerScreenX,
                  viewportLeft: 0,
                  viewportRight: logicalViewportWidth,
                },
                missileLaunchRelativeLeft,
              )
            : resolveTargetLockStrikeHitbox(this.hazard, target.positionY);
        screenHitbox = projectHazardHitboxToScreen(
          { hitbox: resolvedHitbox },
          runState,
          playerScreenX,
          projection,
        );
      }

      if (phase === 'warning' || phase === 'lock') {
        const centerX = (screenHitbox.left + screenHitbox.right) / 2;
        const centerY = (screenHitbox.top + screenHitbox.bottom) / 2;
        const geometry = this.hazard.behavior.lifecycle.warningGeometry;
        screenHitbox = {
          left: centerX + geometry.leftOffset,
          right: centerX + geometry.rightOffset,
          top: centerY + geometry.topOffset * projection.scaleY,
          bottom: centerY + geometry.bottomOffset * projection.scaleY,
        };

        if (missile && logicalViewportWidth !== null) {
          const width = screenHitbox.right - screenHitbox.left;
          if (this.hazard.behavior.missile.launchSide === 'right') {
            const right = logicalViewportWidth - PROTOTYPE_MISSILE_WARNING_EDGE_MARGIN;
            screenHitbox = { ...screenHitbox, left: right - width, right };
          } else {
            const left = PROTOTYPE_MISSILE_WARNING_EDGE_MARGIN;
            screenHitbox = { ...screenHitbox, left, right: left + width };
          }
        }
      }

      if (missileSprites) {
        const x = (screenHitbox.left + screenHitbox.right) / 2;
        const y = (screenHitbox.top + screenHitbox.bottom) / 2;
        const seconds = lifecycle?.elapsedPhaseSeconds ?? 0;
        if (phase === 'active') {
          missileSprites.fly(
            x,
            y,
            screenHitbox.right - screenHitbox.left,
            screenHitbox.bottom - screenHitbox.top,
            seconds,
          );
        } else {
          missileSprites.warn(x, y, phase === 'lock', seconds);
        }
        return;
      }
      graphics.setVisible(true);
    }

    graphics.setPosition(screenHitbox.left, screenHitbox.top);
    graphics.setScale?.(1, projection.scaleY);
  }

  /** The end of a flying rocket's flame on the screen; `null` for everything else. */
  getMissileNozzle(): Readonly<ScreenPlace> | null {
    return this.missile?.nozzle ?? null;
  }

  private drawTelegraphedPhase(phase: TelegraphedHazardPhase): void {
    const graphics = this.graphics;
    if (
      !graphics ||
      this.missile ||
      this.telegraphedPhase === phase ||
      !isBehavioralLogicalHazard(this.hazard) ||
      !isTelegraphedHazardBehavior(this.hazard.behavior) ||
      this.hazard.behavior.kind === 'laser'
    ) {
      return;
    }

    this.telegraphedPhase = phase;
    graphics.clear();
    graphics.setVisible(phase !== 'expired');

    if (phase === 'expired') {
      return;
    }

    const warningGeometry = this.hazard.behavior.lifecycle.warningGeometry;
    const warningWidth = warningGeometry.rightOffset - warningGeometry.leftOffset;
    const warningHeight = warningGeometry.bottomOffset - warningGeometry.topOffset;
    const activeWidth = this.hazard.hitbox.right - this.hazard.hitbox.left;
    const activeHeight = isTargetLockStrikeHazardBehavior(this.hazard.behavior)
      ? this.hazard.behavior.strikeHeight
      : this.hazard.hitbox.bottom - this.hazard.hitbox.top;
    const safePhase = phase === 'warning' || phase === 'lock';
    const width = safePhase ? warningWidth : activeWidth;
    const height = safePhase ? warningHeight : activeHeight;
    const reactive = isTargetLockStrikeHazardBehavior(this.hazard.behavior);
    const fillColor = reactive
      ? phase === 'warning'
        ? 0x6fffe9
        : phase === 'lock'
          ? 0x3a86ff
          : 0xff2d95
      : phase === 'warning'
        ? 0xffd166
        : phase === 'lock'
          ? 0xff9f1c
          : 0xf72545;
    const fillAlpha = phase === 'warning' ? 0.16 : phase === 'lock' ? 0.36 : 0.95;
    const strokeColor = phase === 'active' ? 0xffffff : reactive ? 0x6fffe9 : 0xffd166;
    const lineWidth = phase === 'warning' ? 3 : 5;

    graphics
      .fillStyle(fillColor, fillAlpha)
      .fillRoundedRect(0, 0, width, height, 8)
      .lineStyle(lineWidth, strokeColor, 1)
      .strokeRoundedRect(0, 0, width, height, 8)
      .fillStyle(strokeColor, phase === 'warning' ? 0.45 : 0.9);

    for (let y = 10; y < height - 8; y += 20) {
      graphics.fillTriangle(8, y, width - 8, y + 6, 8, y + 12);
    }
  }

  destroy(): void {
    const graphics = this.graphics;

    if (!graphics) {
      return;
    }

    this.graphics = undefined;
    this.missile?.destroy();
    this.missile = undefined;
    graphics.destroy();
  }
}
