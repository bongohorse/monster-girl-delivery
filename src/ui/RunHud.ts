import type { GameObjects, Input, Scene, Types } from 'phaser';
import type { ViewportSnapshot } from '../core/ViewportService';
import { customerTextureKey } from '../entities/PixelSprites';
import { formatCount, formatMeters, GAME_TEXT } from './GameText';
import { createGameText, getUiScale } from './GameTextStyle';

export interface RunHudState {
  readonly bestDistance: number;
  readonly carrying: boolean;
  readonly coins: number;
  /** Same queue position the city uses, so the icon always matches the waiting customer. */
  readonly customerIndex: number;
  readonly deliveries: number;
  /** Logical distance to the next parcel or customer; null while nothing is planned. */
  readonly distanceToStop: number | null;
  readonly runDistance: number;
}

export interface RunHudActions {
  readonly onMuteToggle: () => void;
  readonly onPauseToggle: () => void;
}

const HUD_DEPTH = 200;
const BUTTON_SIZE = 44;
const EDGE = 12;
/** Text textures are re-uploaded on every change, so the odometer ticks instead of streaming. */
const DISTANCE_REFRESH_UNITS = 30;
const COIN_ICON_SCALE = 0.5;
const DELIVERY_ICON_SCALE = 0.4;
const STOP_ICON_SCALE = 0.42;

type ButtonIcon = 'muted' | 'pause' | 'play' | 'sound';

const drawIcon = (graphics: GameObjects.Graphics, icon: ButtonIcon): void => {
  graphics.clear();
  graphics.fillStyle(0x1a1230, 0.72).fillRoundedRect(-18, -18, 36, 36, 6);
  graphics.lineStyle(2, 0x8d7fc4, 0.9).strokeRoundedRect(-18, -18, 36, 36, 6);
  graphics.fillStyle(0xf4e9ff, 1);
  if (icon === 'pause') graphics.fillRect(-7, -8, 5, 16).fillRect(3, -8, 5, 16);
  if (icon === 'play') graphics.fillTriangle(-6, -9, -6, 9, 10, 0);
  if (icon === 'sound' || icon === 'muted') {
    graphics.fillRect(-11, -4, 6, 8).fillTriangle(-7, 0, 1, -9, 1, 9);
    if (icon === 'sound') graphics.fillRect(5, -4, 2, 8).fillRect(9, -7, 2, 14);
    else {
      graphics.lineStyle(3, 0xff8fa8, 1).lineBetween(5, -5, 13, 5).lineBetween(13, -5, 5, 5);
    }
  }
};

/** Always-visible run information plus the two system buttons. */
export class RunHud {
  private readonly best: GameObjects.Text;
  private readonly coinIcon: GameObjects.Image;
  private readonly coins: GameObjects.Text;
  private readonly deliveries: GameObjects.Text;
  private readonly deliveryIcon: GameObjects.Image;
  private readonly distance: GameObjects.Text;
  private readonly muteButton: GameObjects.Graphics;
  private readonly muteZone: GameObjects.Zone;
  private readonly pauseButton: GameObjects.Graphics;
  private readonly pauseZone: GameObjects.Zone;
  private readonly stopIcon: GameObjects.Image;
  private readonly stopText: GameObjects.Text;
  private scale = 1;
  private shownDistance = Number.NEGATIVE_INFINITY;
  private shownStopDistance = Number.NEGATIVE_INFINITY;
  private shown: Partial<RunHudState> = {};

  constructor(
    private readonly scene: Scene,
    actions: Readonly<RunHudActions>,
  ) {
    const text = (size: number, color: string) =>
      createGameText(scene, size, color).setDepth(HUD_DEPTH);
    const icon = (key: string) => scene.add.image(0, 0, key).setDepth(HUD_DEPTH);
    this.distance = text(30, '#ffffff');
    this.best = text(14, '#c3b2e6');
    this.coinIcon = icon('mgd-coin-0');
    this.coins = text(19, '#ffd24a').setOrigin(0, 0.5);
    this.deliveryIcon = icon('mgd-parcel');
    this.deliveries = text(19, '#ffffff').setOrigin(0, 0.5);
    this.stopIcon = icon('mgd-parcel');
    this.stopText = text(17, '#ffffff').setOrigin(0, 0.5);

    this.pauseButton = scene.add.graphics().setDepth(HUD_DEPTH + 200);
    this.muteButton = scene.add.graphics().setDepth(HUD_DEPTH + 200);
    drawIcon(this.pauseButton, 'pause');
    drawIcon(this.muteButton, 'sound');
    this.pauseZone = this.createZone(actions.onPauseToggle);
    this.muteZone = this.createZone(actions.onMuteToggle);
  }

  setMuted(muted: boolean): void {
    drawIcon(this.muteButton, muted ? 'muted' : 'sound');
  }

  setPaused(paused: boolean): void {
    drawIcon(this.pauseButton, paused ? 'play' : 'pause');
  }

  /** The title and results own the screen; only the sound button stays reachable there. */
  setRunning(running: boolean): void {
    for (const object of [
      this.best,
      this.coinIcon,
      this.coins,
      this.deliveries,
      this.deliveryIcon,
      this.distance,
      this.pauseButton,
      this.stopIcon,
      this.stopText,
    ]) {
      object.setVisible(running);
    }
    if (running) this.pauseZone.setInteractive();
    else this.pauseZone.disableInteractive();
    this.shown = {};
    this.shownDistance = Number.NEGATIVE_INFINITY;
    this.shownStopDistance = Number.NEGATIVE_INFINITY;
  }

  update(state: Readonly<RunHudState>): void {
    if (Math.abs(state.runDistance - this.shownDistance) >= DISTANCE_REFRESH_UNITS) {
      this.shownDistance = state.runDistance;
      this.distance.setText(formatMeters(state.runDistance));
      const beaten = state.bestDistance > 0 && state.runDistance > state.bestDistance;
      this.distance.setColor(beaten ? '#ffd24a' : '#ffffff');
      if (beaten) this.best.setText(GAME_TEXT.newRecord);
    }
    if (state.bestDistance !== this.shown.bestDistance) {
      this.best.setText(
        state.bestDistance > 0
          ? `${GAME_TEXT.bestLabel} ${formatMeters(state.bestDistance)}`
          : GAME_TEXT.firstShift,
      );
    }
    if (state.coins !== this.shown.coins) {
      this.coins.setText(formatCount(state.coins));
      this.placeDeliveries();
    }
    if (state.deliveries !== this.shown.deliveries) {
      this.deliveries.setText(formatCount(state.deliveries));
    }
    if (
      state.carrying !== this.shown.carrying ||
      state.customerIndex !== this.shown.customerIndex
    ) {
      this.stopIcon
        .setTexture(state.carrying ? customerTextureKey(state.customerIndex) : 'mgd-parcel')
        .setScale(STOP_ICON_SCALE * this.scale);
      this.shownStopDistance = Number.NEGATIVE_INFINITY;
    }
    this.updateStop(state.distanceToStop);
    this.shown = state;
  }

  setResolution(resolution: number): void {
    for (const text of [this.best, this.coins, this.deliveries, this.distance, this.stopText]) {
      text.setResolution(resolution);
    }
  }

  layout(viewport: Readonly<ViewportSnapshot>): void {
    const scale = getUiScale(viewport);
    this.scale = scale;
    const left = viewport.safeArea.left + EDGE;
    const top = viewport.safeArea.top + EDGE - 4;
    const right = viewport.width - viewport.safeArea.right - EDGE;
    for (const text of [this.best, this.coins, this.deliveries, this.distance, this.stopText]) {
      text.setScale(scale);
    }
    this.coinIcon.setScale(COIN_ICON_SCALE * scale);
    this.deliveryIcon.setScale(DELIVERY_ICON_SCALE * scale);
    this.stopIcon.setScale(STOP_ICON_SCALE * scale);
    this.distance.setPosition(left, top);
    this.best.setPosition(left + 1, top + 34 * scale);
    const countersY = top + 68 * scale;
    this.coinIcon.setPosition(left + 10 * scale, countersY);
    this.coins.setPosition(left + 26 * scale, countersY);
    this.deliveryIcon.setY(countersY);
    this.deliveries.setY(countersY);
    this.placeDeliveries();
    const center = (viewport.safeArea.left + viewport.width - viewport.safeArea.right) / 2;
    this.stopIcon.setPosition(center - 30 * scale, top + 18 * scale);
    this.stopText.setPosition(center - 10 * scale, top + 18 * scale);
    const buttonY = top + (BUTTON_SIZE / 2 - 2) * scale;
    const pauseX = right - (BUTTON_SIZE / 2 - 4) * scale;
    const muteX = pauseX - BUTTON_SIZE * scale;
    for (const [button, zone, x] of [
      [this.pauseButton, this.pauseZone, pauseX],
      [this.muteButton, this.muteZone, muteX],
    ] as const) {
      button.setPosition(x, buttonY).setScale(scale);
      zone.setPosition(x, buttonY).setScale(scale);
    }
  }

  destroy(): void {
    for (const object of [
      this.best,
      this.coinIcon,
      this.coins,
      this.deliveries,
      this.deliveryIcon,
      this.distance,
      this.muteButton,
      this.muteZone,
      this.pauseButton,
      this.pauseZone,
      this.stopIcon,
      this.stopText,
    ]) {
      object.destroy();
    }
  }

  private placeDeliveries(): void {
    this.deliveryIcon.x = this.coins.x + this.coins.displayWidth + 24 * this.scale;
    this.deliveries.x = this.deliveryIcon.x + 16 * this.scale;
  }

  private updateStop(distanceToStop: number | null): void {
    const visible = distanceToStop !== null && distanceToStop > 0;
    this.stopIcon.setVisible(visible);
    this.stopText.setVisible(visible);
    if (!visible) return;
    if (Math.abs(distanceToStop - this.shownStopDistance) < DISTANCE_REFRESH_UNITS) return;
    this.shownStopDistance = distanceToStop;
    this.stopText.setText(formatMeters(distanceToStop));
  }

  private createZone(onPress: () => void): GameObjects.Zone {
    const zone = this.scene.add
      .zone(0, 0, BUTTON_SIZE, BUTTON_SIZE)
      .setDepth(HUD_DEPTH + 201)
      .setInteractive({ useHandCursor: true });
    zone.on(
      'pointerdown',
      (_pointer: Input.Pointer, _x: number, _y: number, event: Types.Input.EventData) => {
        // A system button must never double as thrust, start, retry or resume.
        event.stopPropagation();
        onPress();
      },
    );
    return zone;
  }
}
