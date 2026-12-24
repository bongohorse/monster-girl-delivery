import type { GameObjects, Scene } from 'phaser';
import type { VerticalFlightBounds } from '../systems/VerticalFlightSimulation';
import {
  COURIER_DRAWING_SCALE,
  COURIER_PART_ORDER,
  COURIER_TEXTURE_SCALE,
  type CourierPose,
  carryParcel,
  layoutCourierCargo,
  layoutCourierRig,
  mixCourierPose,
  resolveFlightPose,
  resolveHitPose,
  resolveRidePose,
  resolveRunPose,
} from './CourierRig';
import { DROP_DELAY_SECONDS } from './CourierTumble';
import { ART_UNIT, addArt } from './GameArt';

/** Position anchor to boot soles: exactly the bottom edge of the authoritative flight bounds. */
const SOLE_OFFSET = 28;
/** Hip height above the soles while standing, in logical units. */
const HIP_HEIGHT = 31.2;
/** Pack nozzle relative to the hip, in logical units. */
const NOZZLE = { x: -20.4, y: -3.2 } as const;
const CARGO_SCALE = ART_UNIT * 0.6;
const PART_SCALE = 1 / (COURIER_TEXTURE_SCALE * COURIER_DRAWING_SCALE);

const FULL_CLIMB_SPEED = 460;
const GROUND_TOLERANCE = 0.75;
const LANDING_SPEED = 130;
const LANDING_SECONDS = 0.18;
const MAXIMUM_FLIGHT_TILT = 0.17;
const FLAME_FRAME_SECONDS = 0.045;
const WINK_SECONDS = 1.1;

/** Rates per second for exponential smoothing. */
const CARRY_RESPONSE = 20;
const CLIMB_RESPONSE = 11;
const SADDLE_RESPONSE = 16;
const TAKE_OFF_RESPONSE = 24;
const LAND_RESPONSE = 30;
const FLAME_IGNITE_RESPONSE = 34;
const FLAME_FADE_RESPONSE = 13;

/** How far a courier has settled on the street after a hit. */
type Lying = Readonly<{ landed: number; restSeconds: number }>;
const STILL_UPRIGHT: Lying = Object.freeze({ landed: 0, restSeconds: 0 });

export interface CourierMotion {
  readonly bounds: Readonly<VerticalFlightBounds>;
  /** A parcel is aboard; she holds it in front of her with both hands. */
  readonly carrying?: boolean;
  /** Parcels handed over in this run; each new one earns a wink. */
  readonly deliveries?: number;
  readonly elapsedSeconds: number;
  readonly positionY: number;
  /** Sitting on a mount instead of running or hanging from the pack. */
  readonly riding?: boolean;
  readonly scrollSpeed: number;
  readonly thrusting: boolean;
  readonly velocityY: number;
}

const approach = (current: number, target: number, rate: number, seconds: number): number =>
  current + (target - current) * (1 - Math.exp(-rate * seconds));

const clampUnit = (value: number): number => Math.max(-1, Math.min(1, value));

/** Running cadence in strides per second. It grows slower than the world, so legs stay readable. */
export const resolveStrideRate = (scrollSpeed: number): number =>
  Math.min(4.4, 1.5 + Math.max(0, scrollSpeed) / 240);

/**
 * The animated courier: a cut-out rig that runs on the street, flies with the pack and tumbles when
 * hit. It only reads flight state; collision always uses the authoritative position.
 */
export class PrototypePlayerPresentation {
  private readonly cargo: GameObjects.Image;
  private readonly container: GameObjects.Container;
  private readonly flame: GameObjects.Image;
  private readonly flameGlow: GameObjects.Image;
  private readonly parts: ReadonlyArray<GameObjects.Image>;
  private airShare = 0;
  private carry = 0;
  private climb = 0;
  private deliveries = 0;
  private flamePower = 0;
  private hitSeconds = -1;
  private lying = STILL_UPRIGHT;
  private landing = 0;
  private lastVelocityY = 0;
  private saddle = 0;
  private seconds = 0;
  private steps = 0;
  private stride = 0;
  private winkSeconds = 0;

  constructor(scene: Scene, x = 0, y = 0) {
    this.flameGlow = addArt(scene, 'glow', 0).setTint(0xff9a3c).setAlpha(0);
    this.flame = addArt(scene, 'flame-0', 0).setOrigin(0.5, 0.06).setAlpha(0);
    this.parts = COURIER_PART_ORDER.map((name) => addArt(scene, `courier-${name}`, 0));
    this.cargo = addArt(scene, 'parcel', 0).setVisible(false);
    // Only the near hand reaches over the parcel; everything else stays behind it.
    const nearArm = COURIER_PART_ORDER.indexOf('nearArm');
    this.container = scene.add.container(x, y, [
      this.flameGlow,
      this.flame,
      ...this.parts.slice(0, nearArm),
      this.cargo,
      ...this.parts.slice(nearArm),
    ]);
    this.pose();
  }

  isGrounded(): boolean {
    return this.hitSeconds < 0 && this.airShare < 0.5;
  }

  getStepCount(): number {
    return this.steps;
  }

  setPosition(x: number, y: number): void {
    this.container.setPosition(x, y);
  }

  setRotation(rotationRadians: number): void {
    if (!Number.isFinite(rotationRadians)) {
      throw new RangeError('Player presentation rotation must be finite.');
    }
    const lean = this.hitSeconds < 0 ? -this.climb * MAXIMUM_FLIGHT_TILT * this.airShare : 0;
    this.container.setRotation(rotationRadians + lean);
  }

  /** Advances the animation from the current flight state; a frozen run passes zero seconds. */
  animate(motion: Readonly<CourierMotion>): void {
    const { bounds, elapsedSeconds, positionY, scrollSpeed, thrusting, velocityY } = motion;
    const riding = motion.riding ?? false;
    if (!Number.isFinite(elapsedSeconds) || elapsedSeconds <= 0) return;
    this.seconds += elapsedSeconds;
    const deliveries = motion.deliveries ?? 0;
    this.winkSeconds =
      deliveries > this.deliveries ? WINK_SECONDS : Math.max(0, this.winkSeconds - elapsedSeconds);
    this.deliveries = deliveries;
    const carrying = motion.carrying ?? false;
    this.cargo.setVisible(carrying);
    this.carry = approach(this.carry, carrying ? 1 : 0, CARRY_RESPONSE, elapsedSeconds);
    const grounded = !riding && !thrusting && positionY >= bounds.floorY - GROUND_TOLERANCE;
    if (grounded && this.lastVelocityY > LANDING_SPEED) this.landing = 1;
    this.lastVelocityY = velocityY;
    this.landing = Math.max(0, this.landing - elapsedSeconds / LANDING_SECONDS);
    this.airShare = approach(
      this.airShare,
      grounded ? 0 : 1,
      grounded ? LAND_RESPONSE : TAKE_OFF_RESPONSE,
      elapsedSeconds,
    );
    this.saddle = approach(this.saddle, riding ? 1 : 0, SADDLE_RESPONSE, elapsedSeconds);
    this.climb = approach(
      this.climb,
      grounded ? 0 : clampUnit(-velocityY / FULL_CLIMB_SPEED),
      CLIMB_RESPONSE,
      elapsedSeconds,
    );
    this.flamePower = approach(
      this.flamePower,
      thrusting ? 1 : 0,
      thrusting ? FLAME_IGNITE_RESPONSE : FLAME_FADE_RESPONSE,
      elapsedSeconds,
    );
    const stride = this.stride + resolveStrideRate(scrollSpeed) * elapsedSeconds;
    // Two footfalls per stride, counted so sound can follow the drawn feet.
    if (Math.floor(stride * 2) !== Math.floor(this.stride * 2)) this.steps += 1;
    this.stride = stride % 1;
    this.pose();
  }

  /** Seconds since the hit that ended the run, and how far she has settled on the street. */
  animateHit(seconds: number, lying = STILL_UPRIGHT): void {
    this.hitSeconds = Math.max(0, seconds);
    this.lying = lying;
    this.flamePower = 0;
    // From here on the parcel belongs to `CrashPresentation`.
    this.cargo.setVisible(false);
    this.pose();
  }

  reset(): void {
    this.airShare = 0;
    this.cargo.setVisible(false);
    this.carry = 0;
    this.climb = 0;
    this.deliveries = 0;
    this.flamePower = 0;
    this.hitSeconds = -1;
    this.lying = STILL_UPRIGHT;
    this.landing = 0;
    this.lastVelocityY = 0;
    this.saddle = 0;
    this.winkSeconds = 0;
    this.setGuarded(false);
    this.pose();
  }

  /** She flickers while hits are ignored. */
  setGuarded(guarded: boolean): void {
    const dimmed = guarded && Math.floor(this.seconds * 14) % 2 === 1;
    this.container.setAlpha(dimmed ? 0.45 : 1);
  }

  destroy(): void {
    this.container.destroy();
  }

  private resolvePose(): Readonly<CourierPose> {
    if (this.hitSeconds >= 0) {
      return resolveHitPose(
        this.hitSeconds,
        this.lying.landed,
        this.lying.restSeconds,
        this.lying.restSeconds - DROP_DELAY_SECONDS,
      );
    }
    return this.carry < 0.01
      ? this.resolveMovingPose()
      : carryParcel(this.resolveMovingPose(), this.carry);
  }

  private resolveMovingPose(): Readonly<CourierPose> {
    if (this.saddle < 0.01) return this.resolveFreePose();
    const ride = resolveRidePose(this.climb, this.seconds);
    return this.saddle > 0.99 ? ride : mixCourierPose(this.resolveFreePose(), ride, this.saddle);
  }

  private resolveFreePose(): Readonly<CourierPose> {
    if (this.airShare < 0.01) return resolveRunPose(this.stride);
    const flight = resolveFlightPose(this.climb, this.seconds);
    if (this.airShare > 0.99) return flight;
    return mixCourierPose(resolveRunPose(this.stride), flight, this.airShare);
  }

  private pose(): void {
    const pose = this.resolvePose();
    const squash = Math.sin(this.landing * Math.PI) * 0.13;
    const width = 1 + squash;
    const height = 1 - squash;
    const hipY = SOLE_OFFSET - HIP_HEIGHT * height;
    layoutCourierRig(pose).forEach(({ rotation, x, y }, index) => {
      this.parts[index]
        ?.setPosition(
          (x / COURIER_DRAWING_SCALE) * width,
          hipY + (y / COURIER_DRAWING_SCALE) * height,
        )
        .setScale(PART_SCALE * width, PART_SCALE * height)
        .setRotation(rotation);
    });
    this.showFace(this.hitSeconds >= 0 ? 'headHit' : this.winkSeconds > 0 ? 'headWink' : 'head');
    if (this.cargo.visible) this.poseCargo(pose, hipY);
    this.poseFlame(pose.torso, hipY);
  }

  private poseCargo(pose: Readonly<CourierPose>, hipY: number): void {
    const { rotation, x, y } = layoutCourierCargo(pose);
    this.cargo
      .setPosition(x / COURIER_DRAWING_SCALE, hipY + y / COURIER_DRAWING_SCALE)
      .setRotation(rotation)
      .setScale(CARGO_SCALE * (0.6 + this.carry * 0.4));
  }

  private showFace(name: 'head' | 'headHit' | 'headWink'): void {
    const head = this.parts[COURIER_PART_ORDER.indexOf('head')];
    const frame = `courier-${name}`;
    if (head && head.frame?.name !== frame) head.setFrame(frame);
  }

  private poseFlame(torso: number, hipY: number): void {
    const cos = Math.cos(torso);
    const sin = Math.sin(torso);
    const x = NOZZLE.x * cos - NOZZLE.y * sin;
    const y = hipY + NOZZLE.x * sin + NOZZLE.y * cos;
    const flicker = 0.92 + Math.sin(this.seconds * 61) * 0.08;
    const frame = Math.floor(this.seconds / FLAME_FRAME_SECONDS) % 4;
    this.flame
      .setFrame(`flame-${frame}`)
      .setPosition(x, y)
      .setRotation(torso + 0.16)
      .setScale(ART_UNIT * (0.45 + this.flamePower * 0.35), ART_UNIT * this.flamePower * flicker)
      .setAlpha(Math.min(1, this.flamePower * 3));
    this.flameGlow.setPosition(x - 2, y + 18).setAlpha(this.flamePower * 0.55 * flicker);
  }
}
