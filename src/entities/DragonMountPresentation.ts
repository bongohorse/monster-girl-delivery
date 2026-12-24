import type { GameObjects, Scene } from 'phaser';
import {
  type PrototypeVerticalProjection,
  projectLogicalYToScreen,
} from '../game/PrototypeFlightLayout';
import type { DragonLantern } from '../systems/DragonMount';
import { ART_UNIT, addArt } from './GameArt';

/** Behind the courier, in front of parcels and street life. */
const DRAGON_DEPTH = -0.5;
const LANTERN_DEPTH = 18;
const DRAGON_SCALE = ART_UNIT * 0.64;
const BODY_COUNT = 6;
const LINK_SPACING = 23;
/** The courier sits on the second link from the front. */
const NECK_OFFSET_X = 22;
const HEAD_OFFSET = { x: 58, y: -5 } as const;
const SEAT_OFFSET_Y = 21;
/** Later links repeat her flight, which makes the body snake through every arc. */
const LINK_DELAY_SECONDS = 0.05;
const HISTORY_STEP_SECONDS = 1 / 60;
const HISTORY_LENGTH = 40;
const WAVE_HEIGHT = 3.5;
const UNCOIL_SECONDS = 0.42;
const SCATTER_SECONDS = 1.1;
const SCATTER_GRAVITY = 1_100;
const OFFSCREEN_MARGIN = 100;

export interface DragonMountFrame {
  readonly courierX: number;
  readonly courierY: number;
  readonly elapsedSeconds: number;
  readonly lantern: Readonly<DragonLantern> | null;
  readonly projection: Readonly<PrototypeVerticalProjection>;
  readonly riding: boolean;
  readonly runDistance: number;
  readonly viewportWidth: number;
}

interface ScatteredLink {
  readonly x: number;
  readonly y: number;
}

/**
 * The lantern that calls the dragon and the dragon itself. It follows the flight that has already
 * been simulated; the extra hit and the coin reach belong to `DragonMount`.
 */
export class DragonMountPresentation {
  private readonly glow: GameObjects.Image;
  private readonly head: GameObjects.Image;
  private readonly lantern: GameObjects.Image;
  /** Tail first, neck last, so every link overlaps the one behind it. */
  private readonly links: ReadonlyArray<GameObjects.Image>;
  private readonly history: number[] = [];
  private historySeconds = 0;
  private lossSeconds = Number.POSITIVE_INFINITY;
  private lossOrigins: ReadonlyArray<ScatteredLink> = [];
  private rideSeconds = 0;
  private riding = false;
  private seconds = 0;

  constructor(scene: Scene) {
    this.glow = addArt(scene, 'glow', LANTERN_DEPTH - 1)
      .setTint(0xff9a4c)
      .setVisible(false);
    this.lantern = addArt(scene, 'dragon-lantern', LANTERN_DEPTH).setVisible(false);
    this.links = [
      addArt(scene, 'dragon-tail', DRAGON_DEPTH).setOrigin(0.85, 0.5),
      ...Array.from({ length: BODY_COUNT }, () => addArt(scene, 'dragon-body', DRAGON_DEPTH)),
    ];
    this.head = addArt(scene, 'dragon-head', DRAGON_DEPTH);
    this.hideDragon();
  }

  render(frame: Readonly<DragonMountFrame>): void {
    this.seconds += frame.elapsedSeconds;
    this.renderLantern(frame);
    if (frame.riding) {
      if (!this.riding) this.beginRide(frame.courierY);
      this.rideSeconds += frame.elapsedSeconds;
      this.recordHistory(frame.courierY, frame.elapsedSeconds);
      this.renderRide(frame.courierX, frame.courierY);
      return;
    }
    if (this.riding) {
      this.riding = false;
      this.lossSeconds = 0;
      this.lossOrigins = [...this.links, this.head].map(({ x, y }) => ({ x, y }));
    }
    if (this.lossSeconds >= SCATTER_SECONDS) return;
    this.lossSeconds += frame.elapsedSeconds;
    this.renderLoss();
  }

  reset(): void {
    this.riding = false;
    this.lossSeconds = Number.POSITIVE_INFINITY;
    this.hideDragon();
    this.lantern.setVisible(false);
    this.glow.setVisible(false);
  }

  destroy(): void {
    for (const image of [this.glow, this.head, this.lantern, ...this.links]) image.destroy();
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

  private beginRide(courierY: number): void {
    this.riding = true;
    this.rideSeconds = 0;
    this.lossSeconds = Number.POSITIVE_INFINITY;
    this.historySeconds = 0;
    this.history.length = 0;
    for (let index = 0; index < HISTORY_LENGTH; index += 1) this.history.push(courierY);
  }

  /** Newest height first, sampled at a fixed rate so the body looks the same at any frame rate. */
  private recordHistory(courierY: number, elapsedSeconds: number): void {
    this.historySeconds += elapsedSeconds;
    const steps = Math.floor(this.historySeconds / HISTORY_STEP_SECONDS);
    if (steps === 0) return;
    this.historySeconds -= steps * HISTORY_STEP_SECONDS;
    const previous = this.history[0] ?? courierY;
    for (let step = 1; step <= Math.min(steps, HISTORY_LENGTH); step += 1) {
      this.history.unshift(previous + ((courierY - previous) * step) / steps);
    }
    this.history.length = HISTORY_LENGTH;
  }

  private readHistory(secondsAgo: number): number {
    const position = secondsAgo / HISTORY_STEP_SECONDS;
    const index = Math.min(HISTORY_LENGTH - 2, Math.floor(position));
    const newer = this.history[index] ?? 0;
    const older = this.history[index + 1] ?? newer;
    return newer + (older - newer) * Math.min(1, position - index);
  }

  private renderRide(courierX: number, courierY: number): void {
    const last = this.links.length - 1;
    let aheadX = courierX + HEAD_OFFSET.x;
    let aheadY = courierY + SEAT_OFFSET_Y + HEAD_OFFSET.y;
    for (let index = last; index >= 0; index -= 1) {
      const behind = last - index;
      const link = this.links[index];
      const x = courierX + NECK_OFFSET_X - behind * LINK_SPACING;
      const y =
        this.readHistory(Math.max(0, behind - 1) * LINK_DELAY_SECONDS) +
        SEAT_OFFSET_Y +
        Math.sin(this.seconds * 7 - behind * 0.8) * WAVE_HEIGHT * Math.min(1, behind / 2);
      link
        ?.setPosition(x, y)
        .setRotation(Math.atan2(aheadY - y, aheadX - x))
        .setScale(DRAGON_SCALE * this.getGrowth(behind + 1) * (1 - behind * 0.045))
        .setAlpha(1)
        .setVisible(true);
      aheadX = x;
      aheadY = y;
    }
    // The head looks where she is about to be and nods a little on its own.
    const slope = (courierY - this.readHistory(0.09)) / 45;
    this.head
      .setPosition(
        courierX + HEAD_OFFSET.x,
        courierY + SEAT_OFFSET_Y + HEAD_OFFSET.y + Math.sin(this.seconds * 5) * 1.5,
      )
      .setRotation(Math.max(-0.45, Math.min(0.45, slope)) + Math.sin(this.seconds * 3.4) * 0.04)
      .setScale(DRAGON_SCALE * this.getGrowth(0))
      .setAlpha(1)
      .setVisible(true);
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
        .setRotation(image.rotation + (spread - 0.5) * 0.22)
        .setAlpha(Math.min(1, (SCATTER_SECONDS - time) * 2.2));
    });
  }

  private hideDragon(): void {
    for (const image of [...this.links, this.head]) image.setVisible(false);
  }
}
