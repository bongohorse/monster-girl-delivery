import type { GameObjects, Scene } from 'phaser';
import type { VerticalFlightBounds } from '../systems/VerticalFlightSimulation';

export const ART_GATE_POSE_A_TEXTURE_KEY = 'art-gate-pose-a-concept';
export const ART_GATE_POSE_B_TEXTURE_KEY = 'art-gate-pose-b-ascent';
export const ART_GATE_POSE_C_TEXTURE_KEY = 'art-gate-pose-c-descent';

/** Measured alpha > 64 contours in the existing 1254 × 1254 previews.
 * Center the visible courier, rather than the unequal transparent texture margins.
 */
const ART_GATE_VISIBLE_BOUNDS = [
  { left: 181, right: 1037, top: 110, bottom: 1156 },
  { left: 128, right: 1100, top: 51, bottom: 1181 },
  { left: 59, right: 1180, top: 37, bottom: 1203 },
] as const;
const ART_GATE_TEXTURE_SIZE = 1254;
export const ART_GATE_TEXTURE_KEYS = [
  ART_GATE_POSE_A_TEXTURE_KEY,
  ART_GATE_POSE_B_TEXTURE_KEY,
  ART_GATE_POSE_C_TEXTURE_KEY,
] as const;
const POSE_VELOCITY_THRESHOLD = 90;
const POSE_SETTLE_SECONDS = 0.12;
const POSE_MIN_HOLD_SECONDS = 0.18;
type FlightPose = 0 | 1 | 2;

/**
 * PROTOTYPE visible height in logical units: about 22 % of the baseline screen, inside the 20–24 %
 * range from the Director's phone review (#487). The collision body stays 48 units tall, so horns,
 * hair and boots forgive near misses instead of causing deaths.
 */
export const COURIER_VISIBLE_HEIGHT = 86;
/** How far the drawn courier stays inside the flight bounds, so she never leaves the screen. */
const COURIER_HEADROOM = 17;
const COURIER_LEGROOM = 21;
const MAXIMUM_TILT_RADIANS = 0.2;
const TILT_VELOCITY = 520;
const TILT_RESPONSE_PER_SECOND = 10;

/** Presentation only: collision always uses the unclamped flight position. */
export const resolveCourierDisplayY = (
  positionY: number,
  bounds: Readonly<VerticalFlightBounds>,
): number => {
  const highest = bounds.ceilingY + COURIER_HEADROOM;
  const lowest = bounds.floorY - COURIER_LEGROOM;
  return highest > lowest ? positionY : Math.min(lowest, Math.max(highest, positionY));
};

/**
 * Visual-only placeholder scale. The primitive artwork extends 28 logical units below its origin;
 * 6 / 7 keeps that drawn edge at 24, exactly covering the authoritative collision bottom extent.
 */
export const PROTOTYPE_PLAYER_PRESENTATION_SCALE = 6 / 7;

const drawPrototypePlayer = (graphics: GameObjects.Graphics): void => {
  const outline = 0x18233d;

  // Wings and parcel make the placeholder readable as a flying courier at prototype scale.
  graphics
    .fillStyle(0x52ded2, 1)
    .fillTriangle(-14, -12, -44, -28, -30, 2)
    .fillTriangle(-14, 10, -40, 28, -28, -2)
    .fillStyle(0xf5b942, 1)
    .fillRoundedRect(-32, -14, 20, 29, 4)
    .lineStyle(3, outline, 1)
    .strokeRoundedRect(-32, -14, 20, 29, 4)
    .fillStyle(0xff6b61, 1)
    .fillRoundedRect(-18, -18, 38, 38, 12)
    .lineStyle(3, outline, 1)
    .strokeRoundedRect(-18, -18, 38, 38, 12)
    .fillStyle(0xffd2ad, 1)
    .fillCircle(16, -20, 14)
    .lineStyle(3, outline, 1)
    .strokeCircle(16, -20, 14)
    .fillStyle(outline, 1)
    .fillTriangle(5, -30, 8, -45, 14, -31)
    .fillTriangle(18, -33, 26, -44, 25, -27)
    .fillStyle(0xffffff, 1)
    .fillCircle(21, -22, 4)
    .fillStyle(outline, 1)
    .fillCircle(22, -22, 2);
};

/**
 * Provisional player artwork with a Phaser-primitives fallback.
 * Scene orchestration owns gameplay state and drives this object's position.
 */
export class PrototypePlayerPresentation {
  private graphics?: GameObjects.Graphics;
  private image?: GameObjects.Image;
  private imageProjectionScale = 1;
  private appliedImageScale = -1;
  private pose: FlightPose = 0;
  private pendingPose: FlightPose = 0;
  private pendingSeconds = 0;
  private poseSeconds = 0;
  private tilt = 0;

  constructor(
    private readonly scene: Scene,
    x = 0,
    y = 0,
  ) {
    // Use the accepted provisional poses until final player artwork replaces them.
    if (scene.textures?.exists(ART_GATE_POSE_A_TEXTURE_KEY)) {
      this.image = scene.add.image(x, y, ART_GATE_POSE_A_TEXTURE_KEY);
      this.applyImagePoseGeometry();
      return;
    }

    const graphics = scene.add.graphics({ x, y });
    drawPrototypePlayer(graphics);
    this.graphics = graphics;
  }

  setPosition(x: number, y: number): void {
    this.graphics?.setPosition(x, y);
    this.image?.setPosition(x, y);
  }

  setRotation(rotationRadians: number): void {
    if (!Number.isFinite(rotationRadians)) {
      throw new RangeError('Player presentation rotation must be finite.');
    }

    this.graphics?.setRotation(rotationRadians + this.tilt);
    this.image?.setRotation(rotationRadians + this.tilt);
  }

  /** Presentation only: use sustained vertical movement, never raw touch transitions. */
  setFlightVelocity(velocityY: number, elapsedSeconds: number): void {
    if (
      !this.image ||
      !Number.isFinite(velocityY) ||
      !Number.isFinite(elapsedSeconds) ||
      elapsedSeconds <= 0
    ) {
      return;
    }

    const targetTilt = Math.max(-1, Math.min(1, velocityY / TILT_VELOCITY)) * MAXIMUM_TILT_RADIANS;
    this.tilt +=
      (targetTilt - this.tilt) * (1 - Math.exp(-TILT_RESPONSE_PER_SECOND * elapsedSeconds));

    const requested: FlightPose =
      velocityY < -POSE_VELOCITY_THRESHOLD ? 1 : velocityY > POSE_VELOCITY_THRESHOLD ? 2 : 0;
    this.poseSeconds += elapsedSeconds;
    if (requested !== this.pendingPose) {
      this.pendingPose = requested;
      this.pendingSeconds = 0;
    }
    if (requested === this.pose) {
      this.pendingSeconds = 0;
      return;
    }

    this.pendingSeconds += elapsedSeconds;
    if (this.pendingSeconds < POSE_SETTLE_SECONDS || this.poseSeconds < POSE_MIN_HOLD_SECONDS) {
      return;
    }

    this.pose = this.scene.textures.exists(ART_GATE_TEXTURE_KEYS[requested]) ? requested : 0;
    this.pendingSeconds = 0;
    this.poseSeconds = 0;
    this.image.setTexture(ART_GATE_TEXTURE_KEYS[this.pose]);
    this.applyImagePoseGeometry();
  }

  resetFlightPose(): void {
    this.pendingPose = 0;
    this.pendingSeconds = 0;
    this.poseSeconds = 0;
    this.tilt = 0;
    if (this.image && this.pose !== 0) {
      this.pose = 0;
      this.image.setTexture(ART_GATE_POSE_A_TEXTURE_KEY);
      this.applyImagePoseGeometry();
    }
  }

  setScale(x: number, y: number): void {
    if (this.image) {
      // Uniform fit preserves the asset aspect ratio while following logical world projection.
      const projectionScale = Math.min(x, y);
      if (projectionScale !== this.imageProjectionScale) {
        this.imageProjectionScale = projectionScale;
        this.applyImageScale();
      }
      return;
    }

    this.graphics?.setScale(
      x * PROTOTYPE_PLAYER_PRESENTATION_SCALE,
      y * PROTOTYPE_PLAYER_PRESENTATION_SCALE,
    );
  }

  private applyImagePoseGeometry(): void {
    const bounds = ART_GATE_VISIBLE_BOUNDS[this.pose];
    const texelScale = this.getTexelScale();
    this.image?.setDisplayOrigin(
      ((bounds.left + bounds.right) / 2) * texelScale,
      ((bounds.top + bounds.bottom) / 2) * texelScale,
    );
    this.applyImageScale();
  }

  /** Loaded textures may be resized copies of the measured previews. */
  private getTexelScale(): number {
    return (this.image?.width || ART_GATE_TEXTURE_SIZE) / ART_GATE_TEXTURE_SIZE;
  }

  private applyImageScale(): void {
    const bounds = ART_GATE_VISIBLE_BOUNDS[this.pose];
    const visibleHeight = (bounds.bottom - bounds.top) * this.getTexelScale();
    const scale = (COURIER_VISIBLE_HEIGHT / visibleHeight) * this.imageProjectionScale;
    if (scale !== this.appliedImageScale) {
      this.appliedImageScale = scale;
      this.image?.setScale(scale);
    }
  }

  destroy(): void {
    const graphics = this.graphics;

    this.image?.destroy();
    this.image = undefined;

    if (!graphics) {
      return;
    }

    this.graphics = undefined;
    graphics.destroy();
  }
}
