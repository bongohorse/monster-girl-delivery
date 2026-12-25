import type { GameObjects, Input, Scene, Types } from 'phaser';
import type { ViewportSnapshot } from '../core/ViewportService';
import { ART_UNIT, addArt, residentFrame } from '../entities/GameArt';
import { CounterText } from './CounterText';
import { formatCount, formatMeters, GAME_TEXT } from './GameText';
import { createGameText, UI_COLORS } from './GameTextStyle';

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
const BUTTON_DEPTH = 400;
const BUTTON_PITCH = 60;
const EDGE = 14;
/** One meter: the odometer runs with the courier. */
const DISTANCE_REFRESH_UNITS = 10;
const WHITE = 0xffffff;
const GOLD = 0xffd84a;
const CUSTOMER_ICON_SIZE = 0.46;
const PARCEL_ICON_SIZE = 0.8;
const PULSE_MILLISECONDS = 110;

const pauseButtonX = ({ safeArea, width }: Readonly<ViewportSnapshot>): number =>
  width - safeArea.right - EDGE - 24;

/** Where the touch area of the sound button begins. Whatever shares its line ends before it. */
export const soundButtonLeft = (viewport: Readonly<ViewportSnapshot>): number =>
  pauseButtonX(viewport) - BUTTON_PITCH * 1.5;

/** Always-visible run information plus the two system buttons. */
export class RunHud {
  private readonly best: GameObjects.Text;
  private readonly bestIcon: GameObjects.Image;
  private readonly coinIcon: GameObjects.Image;
  private readonly coins: CounterText;
  private readonly deliveries: CounterText;
  private readonly deliveryIcon: GameObjects.Image;
  private readonly distance: CounterText;
  private readonly muteButton: GameObjects.Image;
  private readonly muteZone: GameObjects.Zone;
  private readonly pauseButton: GameObjects.Image;
  private readonly pauseZone: GameObjects.Zone;
  private readonly stopIcon: GameObjects.Image;
  private readonly stopText: CounterText;
  private shownDistance = Number.NEGATIVE_INFINITY;
  private shownBeaten = false;
  private shownStopDistance = Number.NEGATIVE_INFINITY;
  private running = false;
  private shown: Partial<RunHudState> = {};

  constructor(
    private readonly scene: Scene,
    actions: Readonly<RunHudActions>,
  ) {
    const counter = (size: number, tint: number) => new CounterText(scene, size, tint, HUD_DEPTH);
    const icon = (frame: string, size: number) =>
      addArt(scene, frame, HUD_DEPTH).setScale(ART_UNIT * size);
    // Neighbours in this order share a texture, and every change of texture costs a draw call.
    this.distance = counter(42, WHITE);
    this.best = createGameText(scene, 17, UI_COLORS.soft).setDepth(HUD_DEPTH).setOrigin(0, 0.5);
    this.bestIcon = icon('icon-record', 0.62);
    this.coinIcon = icon('coin-0', 0.95);
    this.deliveryIcon = icon('parcel', 0.62);
    this.stopIcon = icon('parcel', PARCEL_ICON_SIZE);
    this.coins = counter(26, GOLD).setOrigin(0, 0.5);
    this.deliveries = counter(26, WHITE).setOrigin(0, 0.5);
    this.stopText = counter(26, WHITE).setOrigin(0, 0.5);

    this.pauseButton = addArt(scene, 'button-pause', BUTTON_DEPTH);
    this.muteButton = addArt(scene, 'button-sound', BUTTON_DEPTH);
    this.pauseZone = this.createZone(actions.onPauseToggle, this.pauseButton);
    this.muteZone = this.createZone(actions.onMuteToggle, this.muteButton);
  }

  setMuted(muted: boolean): void {
    this.muteButton.setFrame(muted ? 'button-muted' : 'button-sound');
  }

  setPaused(paused: boolean): void {
    this.pauseButton.setFrame(paused ? 'button-play' : 'button-pause');
    this.offerSound(paused || !this.running);
  }

  /**
   * The title and results own the screen; only the sound button stays reachable there. A run shows
   * it again while it is paused, so nothing but the pause symbol sits above the flight.
   */
  setRunning(running: boolean): void {
    this.running = running;
    for (const object of this.runObjects()) object.setVisible(running);
    if (running) this.pauseZone.setInteractive();
    else this.pauseZone.disableInteractive();
    this.offerSound(!running);
    this.shown = {};
    this.shownDistance = Number.NEGATIVE_INFINITY;
    this.shownStopDistance = Number.NEGATIVE_INFINITY;
  }

  update(state: Readonly<RunHudState>): void {
    if (Math.abs(state.runDistance - this.shownDistance) >= DISTANCE_REFRESH_UNITS) {
      this.shownDistance = state.runDistance;
      this.distance.setText(formatMeters(state.runDistance));
      const beaten = state.bestDistance > 0 && state.runDistance > state.bestDistance;
      if (beaten !== this.shownBeaten) {
        this.shownBeaten = beaten;
        this.distance.setTint(beaten ? GOLD : WHITE);
        if (beaten) this.best.setText(GAME_TEXT.newRecord);
      }
    }
    if (state.bestDistance !== this.shown.bestDistance) {
      const known = state.bestDistance > 0;
      this.best.setText(known ? formatMeters(state.bestDistance) : '').setVisible(known);
      this.bestIcon.setVisible(known);
    }
    if (state.coins !== this.shown.coins) {
      this.coins.setText(formatCount(state.coins));
      this.placeDeliveries(this.deliveryIcon.y);
      if (state.coins > (this.shown.coins ?? state.coins)) this.pulse(this.coinIcon, 0.95);
    }
    if (state.deliveries !== this.shown.deliveries) {
      this.deliveries.setText(formatCount(state.deliveries));
      if (state.deliveries > (this.shown.deliveries ?? state.deliveries)) {
        this.pulse(this.deliveryIcon, 0.62);
      }
    }
    if (
      state.carrying !== this.shown.carrying ||
      state.customerIndex !== this.shown.customerIndex
    ) {
      this.stopIcon
        .setFrame(state.carrying ? residentFrame(state.customerIndex, 'wave') : 'parcel')
        .setOrigin(0.5)
        .setScale(ART_UNIT * (state.carrying ? CUSTOMER_ICON_SIZE : PARCEL_ICON_SIZE));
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
    const left = viewport.safeArea.left + EDGE;
    const top = viewport.safeArea.top + EDGE;
    this.distance.setPosition(left - 4, top - 10);
    this.bestIcon.setPosition(left + 12, top + 83);
    this.best.setPosition(left + 28, top + 83);
    const countersY = top + 53;
    this.coinIcon.setPosition(left + 13, countersY);
    this.coins.setPosition(left + 32, countersY);
    this.deliveryIcon.setY(countersY);
    this.placeDeliveries(countersY);
    const center = (viewport.safeArea.left + viewport.width - viewport.safeArea.right) / 2;
    this.stopIcon.setPosition(center - 30, top + 14);
    this.stopText.setPosition(center - 4, top + 14);
    const buttonY = top + 18;
    const pauseX = pauseButtonX(viewport);
    for (const [button, zone, x] of [
      [this.pauseButton, this.pauseZone, pauseX],
      [this.muteButton, this.muteZone, pauseX - BUTTON_PITCH],
    ] as const) {
      button.setPosition(x, buttonY);
      zone.setPosition(x, buttonY);
    }
  }

  destroy(): void {
    this.scene.tweens.killTweensOf([this.coinIcon, this.deliveryIcon]);
    for (const object of [...this.runObjects(), this.muteButton, this.muteZone, this.pauseZone]) {
      object.destroy();
    }
  }

  private runObjects() {
    return [
      this.best,
      this.bestIcon,
      this.coinIcon,
      this.coins,
      this.deliveries,
      this.deliveryIcon,
      this.distance,
      this.pauseButton,
      this.stopIcon,
      this.stopText,
    ] as const;
  }

  private placeDeliveries(y: number): void {
    this.deliveryIcon.x = this.coins.x + this.coins.displayWidth + 28;
    this.deliveries.setPosition(this.deliveryIcon.x + 20, y);
  }

  private offerSound(offered: boolean): void {
    this.muteButton.setVisible(offered);
    if (offered) this.muteZone.setInteractive();
    else this.muteZone.disableInteractive();
  }

  private pulse(icon: GameObjects.Image, size: number): void {
    this.scene.tweens.killTweensOf(icon);
    icon.setScale(ART_UNIT * size * 1.3);
    this.scene.tweens.add({ targets: icon, scale: ART_UNIT * size, duration: PULSE_MILLISECONDS });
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

  private createZone(onPress: () => void, button: GameObjects.Image): GameObjects.Zone {
    const zone = this.scene.add
      .zone(0, 0, BUTTON_PITCH, BUTTON_PITCH)
      .setDepth(BUTTON_DEPTH + 1)
      .setInteractive({ useHandCursor: true });
    zone.on(
      'pointerdown',
      (_pointer: Input.Pointer, _x: number, _y: number, event: Types.Input.EventData) => {
        // A system button must never double as thrust, start, retry or resume.
        event.stopPropagation();
        this.scene.tweens.add({
          targets: button,
          scale: { from: ART_UNIT * 0.86, to: ART_UNIT },
          duration: 160,
          ease: 'Back.easeOut',
        });
        onPress();
      },
    );
    return zone;
  }
}
