import type { GameObjects, Scene } from 'phaser';
import {
  type PrototypeVerticalProjection,
  projectLogicalYToScreen,
} from '../game/PrototypeFlightLayout';
import { CORRIDOR_HEIGHT } from '../game/Stage';
import type { DragonLantern } from '../systems/DragonMount';
import { ART_UNIT, addArt } from './GameArt';

/** Behind the courier, in front of parcels and street life. */
const DRAGON_DEPTH = -0.5;
const LANTERN_DEPTH = 18;
/** Long enough to run out past the left edge of the screen, tail and all. */
const BODY_COUNT = 14;
const LINK_SPACING = 30;
/** The courier sits on the second link from the front. */
const NECK_OFFSET_X = 22;
const HEAD_OFFSET = { x: 70, y: -6 } as const;
const HEAD_SIZE = 1.14;
const BODY_SIZE = 1.14;
/** Head and body lie on the street instead of sinking into it. */
const HEAD_CLEARANCE = 27;
const BODY_CLEARANCE = 13;
/** From the middle of the head to the open mouth. */
const MOUTH_OFFSET = { x: 47, y: 13 } as const;
const FIRE_LENGTH = 170;
const FIRE_CLEARANCE = 18;
const SEAT_OFFSET_Y = 20;
/** The body follows the very path she has flown, sampled along the run. */
const PATH_STEP = 5;
const PATH_LENGTH = 115;
/** The body swims through the air: a wave that runs from the neck to the tail and grows on its way. */
const WAVE = { height: 19, links: 4.5, speed: 6.6, step: 0.86 } as const;
const HEAD_BOB = 7;
const UNCOIL_SECONDS = 0.42;
const SCATTER_SECONDS = 1.1;
const SCATTER_GRAVITY = 1_100;
/** Radians per second between the slowest and the fastest link. */
const SCATTER_SPIN = 13.2;
const OFFSCREEN_MARGIN = 100;

export interface DragonMountFrame {
  /** The next press lights a fire; its embers already glow between the teeth. */
  readonly breathReady?: boolean;
  readonly courierX: number;
  readonly courierY: number;
  readonly elapsedSeconds: number;
  readonly lantern: Readonly<DragonLantern> | null;
  readonly projection: Readonly<PrototypeVerticalProjection>;
  readonly riding: boolean;
  readonly runDistance: number;
  readonly viewportWidth: number;
}

interface PathPoint {
  readonly runDistance: number;
  readonly y: number;
}

/** Where the fire leaves the dragon and which way it points. */
export interface DragonMouth {
  readonly rotation: number;
  readonly x: number;
  readonly y: number;
}

interface ScatteredLink {
  readonly rotation: number;
  readonly x: number;
  readonly y: number;
}

/**
 * The lantern that calls the dragon and the dragon itself. It follows the flight that has already
 * been simulated; the extra hit and the coin reach belong to `DragonMount`.
 */
export class DragonMountPresentation {
  private readonly embers: GameObjects.Image;
  private readonly glow: GameObjects.Image;
  private readonly head: GameObjects.Image;
  private readonly lantern: GameObjects.Image;
  /** Neck first, tail last: every link covers the end of the one ahead, so its gold ring shows. */
  private readonly links: ReadonlyArray<GameObjects.Image>;
  /** Newest place first. */
  private readonly path: PathPoint[] = [];
  private lossSeconds = Number.POSITIVE_INFINITY;
  private lossOrigins: ReadonlyArray<ScatteredLink> = [];
  private rideSeconds = 0;
  private riding = false;
  private seconds = 0;
  private streetY = 0;

  constructor(scene: Scene) {
    this.glow = addArt(scene, 'glow', LANTERN_DEPTH - 1)
      .setTint(0xff9a4c)
      .setVisible(false);
    this.lantern = addArt(scene, 'dragon-lantern', LANTERN_DEPTH).setVisible(false);
    this.links = [
      ...Array.from({ length: BODY_COUNT }, () => addArt(scene, 'dragon-body', DRAGON_DEPTH)),
      addArt(scene, 'dragon-tail', DRAGON_DEPTH),
    ];
    // The collar lies over the neck.
    this.head = addArt(scene, 'dragon-head', DRAGON_DEPTH);
    this.embers = addArt(scene, 'glow', DRAGON_DEPTH).setTint(0xff7a2a).setBlendMode('ADD');
    this.hideDragon();
  }

  render(frame: Readonly<DragonMountFrame>): void {
    this.seconds += frame.elapsedSeconds;
    this.renderLantern(frame);
    if (frame.riding) {
      if (!this.riding) this.beginRide(frame);
      this.rideSeconds += frame.elapsedSeconds;
      this.recordPath(frame);
      this.renderRide(frame);
      this.renderEmbers(frame.breathReady ?? false);
      return;
    }
    if (this.riding) {
      this.riding = false;
      this.lossSeconds = 0;
      this.lossOrigins = [...this.links, this.head].map(({ rotation, x, y }) => ({
        rotation,
        x,
        y,
      }));
      this.embers.setVisible(false);
    }
    if (this.lossSeconds >= SCATTER_SECONDS) return;
    this.lossSeconds += frame.elapsedSeconds;
    this.renderLoss();
  }

  /** Only while she rides; the fire starts here. */
  getMouth(): Readonly<DragonMouth> | null {
    if (!this.riding) return null;
    const { rotation, x, y } = this.head;
    const cosine = Math.cos(rotation);
    const sine = Math.sin(rotation);
    const mouthY = y + MOUTH_OFFSET.x * sine + MOUTH_OFFSET.y * cosine;
    const room = this.streetY - FIRE_CLEARANCE - mouthY;
    return {
      // Close to the street the fire rolls along it instead of vanishing into it.
      rotation: Math.min(rotation, Math.atan2(room, FIRE_LENGTH)),
      x: x + MOUTH_OFFSET.x * cosine - MOUTH_OFFSET.y * sine,
      y: mouthY,
    };
  }

  reset(): void {
    this.riding = false;
    this.lossSeconds = Number.POSITIVE_INFINITY;
    this.hideDragon();
    this.lantern.setVisible(false);
    this.glow.setVisible(false);
  }

  destroy(): void {
    for (const image of [this.embers, this.glow, this.head, this.lantern, ...this.links]) {
      image.destroy();
    }
  }

  private renderLantern({
    courierX,
    lantern,
    projection,
    runDistance,
    viewportWidth,
  }: Readonly<DragonMountFrame>): void {
    const x = lantern ? courierX + lantern.runDistance - runDistance : Number.NaN;
    const visible = x > -OFFSCREEN_MARGIN && x < viewportWidth + OFFSCREEN_MARGIN;
    this.lantern.setVisible(visible);
    this.glow.setVisible(visible);
    if (!lantern || !visible) return;
    const y = projectLogicalYToScreen(lantern.y, projection) + Math.sin(this.seconds * 2.6) * 5;
    this.lantern
      .setPosition(x, y)
      .setScale(ART_UNIT * 0.95)
      .setRotation(Math.sin(this.seconds * 1.9) * 0.09);
    this.glow
      .setPosition(x, y)
      .setScale(ART_UNIT * (1.7 + Math.sin(this.seconds * 5) * 0.12))
      .setAlpha(0.75);
  }

  private beginRide({ courierY, runDistance }: Readonly<DragonMountFrame>): void {
    this.riding = true;
    this.rideSeconds = 0;
    this.lossSeconds = Number.POSITIVE_INFINITY;
    this.path.length = 0;
    for (let index = 0; index < PATH_LENGTH; index += 1) {
      this.path.push({ runDistance: runDistance - index * PATH_STEP, y: courierY });
    }
  }

  private recordPath({ courierY, runDistance }: Readonly<DragonMountFrame>): void {
    const newest = this.path[0];
    if (!newest) return;
    const steps = Math.floor((runDistance - newest.runDistance) / PATH_STEP);
    const slope = (courierY - newest.y) / Math.max(PATH_STEP, runDistance - newest.runDistance);
    for (let step = 1; step <= Math.min(steps, PATH_LENGTH); step += 1) {
      this.path.unshift({
        runDistance: newest.runDistance + step * PATH_STEP,
        y: newest.y + slope * step * PATH_STEP,
      });
    }
    this.path.length = PATH_LENGTH;
  }

  private renderRide({
    courierX,
    courierY,
    projection,
    runDistance,
  }: Readonly<DragonMountFrame>): void {
    this.streetY = projectLogicalYToScreen(CORRIDOR_HEIGHT, projection);
    const seatY = courierY + SEAT_OFFSET_Y;
    // Links keep their distance along the body, so a steep dive never pulls gaps into it.
    let x = courierX + NECK_OFFSET_X;
    let y = seatY;
    let pathIndex = 0;
    let aheadX = courierX + HEAD_OFFSET.x;
    let aheadY = seatY + HEAD_OFFSET.y;
    this.links.forEach((link, behind) => {
      let missing = behind === 0 ? 0 : LINK_SPACING;
      while (missing > 0) {
        const point = this.path[pathIndex];
        const pointX = point ? courierX + point.runDistance - runDistance : x - missing;
        const pointY = point ? point.y + SEAT_OFFSET_Y : y;
        const length = Math.hypot(pointX - x, pointY - y);
        if (pointX >= x) {
          pathIndex += 1;
          continue;
        }
        const share = Math.min(1, missing / length);
        x += (pointX - x) * share;
        y += (pointY - y) * share;
        // Never by subtraction alone: a rounding rest would keep the walk going forever.
        missing = share < 1 ? 0 : missing - length;
        if (share === 1) pathIndex += 1;
      }
      const height = WAVE.height * Math.min(1, (behind + 0.6) / WAVE.links);
      const wave = Math.sin(this.seconds * WAVE.speed - behind * WAVE.step) * height;
      // Low over the street the whole wave moves up instead of being cut off at the bottom.
      const linkY = Math.min(this.streetY - BODY_CLEARANCE - height, y) + wave;
      link
        .setPosition(x, linkY)
        .setRotation(Math.atan2(aheadY - linkY, aheadX - x))
        .setScale(ART_UNIT * BODY_SIZE * this.getGrowth(behind + 1) * (1 - behind * 0.022))
        .setAlpha(1)
        .setVisible(true);
      aheadX = x;
      aheadY = linkY;
    });
    // The head looks where she is about to be and nods a little on its own.
    const before = this.path[8];
    const slope = before
      ? (courierY - before.y) / Math.max(PATH_STEP, runDistance - before.runDistance)
      : 0;
    this.head
      .setPosition(
        courierX + HEAD_OFFSET.x,
        Math.min(
          this.streetY - HEAD_CLEARANCE,
          seatY +
            HEAD_OFFSET.y +
            Math.max(-14, Math.min(26, slope * 26)) +
            Math.sin(this.seconds * WAVE.speed + WAVE.step * 2) * HEAD_BOB,
        ),
      )
      .setRotation(
        Math.max(-0.4, Math.min(0.6, slope * 0.6)) +
          Math.cos(this.seconds * WAVE.speed + WAVE.step * 2) * 0.07,
      )
      .setScale(ART_UNIT * HEAD_SIZE * this.getGrowth(0))
      .setAlpha(1)
      .setVisible(true);
  }

  private renderEmbers(ready: boolean): void {
    const mouth = this.getMouth();
    this.embers.setVisible(ready && mouth !== null);
    if (!mouth) return;
    this.embers
      .setPosition(mouth.x - 8, mouth.y)
      .setScale(ART_UNIT * (0.62 + Math.sin(this.seconds * 9) * 0.08))
      .setAlpha(0.85);
  }

  /** Links pop up one after the other, from the head to the tail. */
  private getGrowth(order: number): number {
    const delay = (order / (this.links.length + 1)) * UNCOIL_SECONDS * 0.6;
    const share = Math.max(0, Math.min(1, (this.rideSeconds - delay) / (UNCOIL_SECONDS * 0.4)));
    return share * (1 + Math.sin(share * Math.PI) * 0.35);
  }

  /** The dragon took the hit: its links tumble away and fade. */
  private renderLoss(): void {
    const time = this.lossSeconds;
    [...this.links, this.head].forEach((image, index) => {
      const origin = this.lossOrigins[index];
      if (!origin || time >= SCATTER_SECONDS) {
        image.setVisible(false);
        return;
      }
      const spread = ((index * 37) % 11) / 11;
      image
        .setPosition(
          origin.x + (-260 + spread * 330) * time,
          origin.y - (230 + spread * 200) * time + 0.5 * SCATTER_GRAVITY * time * time,
        )
        .setRotation(origin.rotation + (spread - 0.5) * SCATTER_SPIN * time)
        .setAlpha(Math.min(1, (SCATTER_SECONDS - time) * 2.2));
    });
  }

  private hideDragon(): void {
    for (const image of [...this.links, this.head, this.embers]) image.setVisible(false);
  }
}
