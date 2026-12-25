import type { GameObjects, Scene } from 'phaser';
import type { Song, SoundSet } from '../audio/SoundOptions';
import type { ViewportSnapshot } from '../core/ViewportService';
import { ART_LOGO_KEY, ART_UNIT, addArt } from '../entities/GameArt';
import { LARGEST_SHAKE } from '../game/Stage';
import type { PrototypeRunResultSnapshot } from '../systems/PrototypeRunResult';
import { calculateDeliveryReward } from '../systems/PrototypeRunResult';
import { formatCount, formatMeters, GAME_TEXT } from './GameText';
import { createFrame, createGameText, UI_COLORS } from './GameTextStyle';
import { SoundPicker, type SoundPickerActions } from './SoundPicker';

const PANEL_DEPTH = 300;
const CARD = { height: 222, width: 430 } as const;
const PULSE_MILLISECONDS = 560;

const getSafeCenter = (viewport: Readonly<ViewportSnapshot>) => ({
  x:
    viewport.safeArea.left +
    (viewport.width - viewport.safeArea.left - viewport.safeArea.right) / 2,
  y:
    viewport.safeArea.top +
    (viewport.height - viewport.safeArea.top - viewport.safeArea.bottom) / 2,
});

/** Breathing call to action. The whole screen reacts to the tap, so it has no input of its own. */
class ActionPrompt {
  readonly container: GameObjects.Container;
  private readonly text: GameObjects.Text;

  constructor(
    private readonly scene: Scene,
    width: number,
    symbol?: string,
  ) {
    this.text = createGameText(scene, 32, UI_COLORS.white).setOrigin(0.5).setPosition(0, -4);
    const label = symbol ? [addArt(scene, symbol, 0).setPosition(0, -4)] : [];
    this.container = scene.add
      .container(0, 0, [createFrame(scene, 'action', width, 62, 22), this.text, ...label])
      .setVisible(false);
  }

  setText(content: string): this {
    this.text.setText(content);
    return this;
  }

  show(): void {
    this.scene.tweens.killTweensOf(this.container);
    this.container.setScale(1).setVisible(true);
    this.scene.tweens.add({
      targets: this.container,
      scale: 1.06,
      duration: PULSE_MILLISECONDS,
      ease: 'Sine.easeInOut',
      yoyo: true,
      repeat: -1,
    });
  }

  hide(): void {
    this.scene.tweens.killTweensOf(this.container);
    this.container.setVisible(false);
  }

  setResolution(resolution: number): void {
    this.text.setResolution(resolution);
  }

  destroy(): void {
    this.scene.tweens.killTweensOf(this.container);
    this.container.destroy();
  }
}

/** Trophy and best distance, centered as one line. It stays empty until there is a record. */
class RecordLine {
  private readonly icon: GameObjects.Image;
  private readonly text: GameObjects.Text;

  constructor(scene: Scene, size: number, y: number) {
    this.icon = addArt(scene, 'icon-record', 0)
      .setScale((ART_UNIT * size) / 27)
      .setY(y);
    this.text = createGameText(scene, size, UI_COLORS.gold).setOrigin(0, 0.5).setY(y);
  }

  get objects(): ReadonlyArray<GameObjects.Image | GameObjects.Text> {
    return [this.icon, this.text];
  }

  show(bestDistance: number): void {
    const known = bestDistance > 0;
    this.text.setText(known ? formatMeters(bestDistance) : '').setVisible(known);
    this.icon.setVisible(known);
    const half = (this.text.displayWidth + this.icon.displayWidth) / 2;
    this.icon.x = this.icon.displayWidth / 2 - half;
    this.text.x = this.icon.displayWidth - half + 2;
  }

  setResolution(resolution: number): void {
    this.text.setResolution(resolution);
  }
}

/** Title over the living city: the first tap starts the run without another screen. */
export class TitlePanel {
  private readonly container: GameObjects.Container;
  private readonly logo: GameObjects.Image;
  private readonly prompt: ActionPrompt;
  private readonly record: RecordLine;

  constructor(private readonly scene: Scene) {
    this.logo = scene.add.image(0, -66, ART_LOGO_KEY).setScale(ART_UNIT);
    this.record = new RecordLine(scene, 24, 54);
    this.prompt = new ActionPrompt(scene, 230);
    this.prompt.container.setY(106);
    this.container = scene.add
      .container(0, 0, [this.logo, ...this.record.objects, this.prompt.container])
      .setDepth(PANEL_DEPTH)
      .setVisible(false);
  }

  show(bestDistance: number): void {
    this.record.show(bestDistance);
    this.prompt.setText(bestDistance > 0 ? GAME_TEXT.start : GAME_TEXT.firstStart).show();
    this.container.setAlpha(1).setVisible(true);
    this.scene.tweens.add({
      targets: this.logo,
      y: -72,
      angle: 1.2,
      duration: 1_700,
      ease: 'Sine.easeInOut',
      yoyo: true,
      repeat: -1,
    });
  }

  hide(): void {
    this.scene.tweens.killTweensOf(this.logo);
    this.prompt.hide();
    this.scene.tweens.add({
      targets: this.container,
      alpha: 0,
      y: this.container.y - 60,
      duration: 220,
      ease: 'Quad.easeIn',
      onComplete: () => this.container.setVisible(false),
    });
  }

  setResolution(resolution: number): void {
    this.prompt.setResolution(resolution);
    this.record.setResolution(resolution);
  }

  layout(viewport: Readonly<ViewportSnapshot>): void {
    const center = getSafeCenter(viewport);
    // The courier runs on the left quarter, so the title sits in the free space beside her.
    this.container.setPosition(center.x + viewport.width * 0.11, center.y - 8);
  }

  destroy(): void {
    this.scene.tweens.killTweensOf([this.container, this.logo]);
    this.prompt.destroy();
    this.container.destroy();
  }
}

export interface ResultPanelState {
  readonly newRecord: boolean;
  readonly previousBest: number;
  readonly result: Readonly<PrototypeRunResultSnapshot>;
  readonly retryReady: boolean;
  readonly revealedDeliveries: number;
}

const RESULT_COLUMNS = [
  { frame: 'coin-0', size: 1.2 },
  { frame: 'parcel', size: 0.82 },
  { frame: 'icon-graze', size: 1.15 },
] as const;
const COLUMN_PITCH = 128;

/** Presents the immutable result snapshot; every number comes from it. */
export class ResultPanel {
  private readonly container: GameObjects.Container;
  private readonly distance: GameObjects.Text;
  private readonly prompt: ActionPrompt;
  private readonly record: RecordLine;
  private readonly ribbon: GameObjects.Image;
  private readonly texts: ReadonlyArray<GameObjects.Text>;
  private readonly title: GameObjects.Text;
  private readonly values: ReadonlyArray<GameObjects.Text>;
  private promptShown = false;

  constructor(private readonly scene: Scene) {
    const top = -CARD.height / 2;
    // Only a record gets a headline; otherwise the distance speaks for itself.
    this.ribbon = addArt(scene, 'ribbon-gold', 0).setY(top + 2);
    this.title = createGameText(scene, 28, UI_COLORS.white)
      .setOrigin(0.5)
      .setPosition(0, top - 4)
      .setText(GAME_TEXT.newRecord);
    this.distance = createGameText(scene, 64, UI_COLORS.white)
      .setOrigin(0.5)
      .setPosition(0, top + 72);
    this.record = new RecordLine(scene, 20, top + 116);
    const columnX = (index: number) => (index - 1) * COLUMN_PITCH;
    const icons = RESULT_COLUMNS.map(({ frame, size }, index) =>
      addArt(scene, frame, 0)
        .setScale(ART_UNIT * size)
        .setPosition(columnX(index) - 28, top + 158),
    );
    this.values = RESULT_COLUMNS.map((_, index) =>
      createGameText(scene, 30, UI_COLORS.white)
        .setOrigin(0, 0.5)
        .setPosition(columnX(index) - 4, top + 158),
    );
    this.prompt = new ActionPrompt(scene, 200).setText(GAME_TEXT.retry);
    this.prompt.container.setPosition(0, -top + 4);
    this.texts = [this.title, this.distance, ...this.values];
    this.container = scene.add
      .container(0, 0, [
        createFrame(scene, 'panel', CARD.width, CARD.height, 28),
        this.ribbon,
        ...icons,
        ...this.record.objects,
        ...this.texts,
        this.prompt.container,
      ])
      .setDepth(PANEL_DEPTH)
      .setVisible(false);
  }

  show(state: Readonly<ResultPanelState>): void {
    const { newRecord, previousBest, result, retryReady, revealedDeliveries } = state;
    if (!this.container.visible) {
      this.promptShown = false;
      this.container.setVisible(true).setScale(0.7).setAlpha(0);
      this.scene.tweens.add({
        targets: this.container,
        alpha: 1,
        scale: 1,
        duration: 260,
        ease: 'Back.easeOut',
      });
    }
    this.ribbon.setVisible(newRecord);
    this.title.setVisible(newRecord);
    this.distance
      .setText(formatMeters(result.finalDistance))
      .setColor(newRecord ? UI_COLORS.gold : UI_COLORS.white);
    this.record.show(previousBest);
    const bonus = calculateDeliveryReward(revealedDeliveries);
    const counts = [
      result.earnedReward - result.deliveryReward + bonus,
      revealedDeliveries,
      result.grazeCount,
    ];
    this.values.forEach((value, index) => {
      value.setText(formatCount(counts[index] ?? 0));
    });
    if (retryReady && !this.promptShown) {
      this.promptShown = true;
      this.prompt.show();
    }
  }

  hide(): void {
    this.scene.tweens.killTweensOf(this.container);
    this.prompt.hide();
    this.container.setVisible(false);
  }

  setResolution(resolution: number): void {
    this.prompt.setResolution(resolution);
    this.record.setResolution(resolution);
    for (const text of this.texts) text.setResolution(resolution);
  }

  layout(viewport: Readonly<ViewportSnapshot>): void {
    const center = getSafeCenter(viewport);
    this.scene.tweens.killTweensOf(this.container);
    this.container.setPosition(center.x, center.y).setScale(1).setAlpha(1);
  }

  destroy(): void {
    this.scene.tweens.killTweensOf(this.container);
    this.prompt.destroy();
    this.container.destroy();
  }
}

/**
 * Dims the frozen run, offers to continue and lets the player choose the sound of the game. The run
 * comes back into view while it is counted in.
 */
export class PausePanel {
  private readonly count: GameObjects.Text;
  private readonly prompt: ActionPrompt;
  private readonly shade: GameObjects.Rectangle;
  private readonly sounds: SoundPicker;
  private readonly title: GameObjects.Text;

  constructor(scene: Scene, actions: Readonly<SoundPickerActions>) {
    this.shade = scene.add
      .rectangle(-LARGEST_SHAKE, -LARGEST_SHAKE, 1, 1, 0x120a24, 0.66)
      .setOrigin(0, 0)
      .setDepth(PANEL_DEPTH)
      .setVisible(false);
    this.title = createGameText(scene, 58, UI_COLORS.white)
      .setOrigin(0.5)
      .setDepth(PANEL_DEPTH)
      .setText(GAME_TEXT.pause)
      .setVisible(false);
    this.prompt = new ActionPrompt(scene, 130, 'button-play');
    this.prompt.container.setDepth(PANEL_DEPTH);
    this.sounds = new SoundPicker(scene, PANEL_DEPTH, actions);
    this.count = createGameText(scene, 120, UI_COLORS.gold)
      .setOrigin(0.5)
      .setDepth(PANEL_DEPTH)
      .setVisible(false);
  }

  /** Lights the chosen options. */
  markSounds(set: SoundSet, song: Song): void {
    this.sounds.mark(set, song);
  }

  /** `beats` falls from 3 to 0; every whole beat shows one number that pops up and settles. */
  countIn(beats: number): void {
    const number = Math.ceil(beats);
    if (!this.count.visible) this.setVisible(false);
    if (this.count.text !== String(number)) this.count.setText(String(number));
    this.count.setScale(1 + 0.45 * (beats - (number - 1)) ** 3).setVisible(true);
  }

  setVisible(visible: boolean): void {
    this.count.setVisible(false);
    this.shade.setVisible(visible);
    this.sounds.setVisible(visible);
    this.title.setVisible(visible);
    if (visible) this.prompt.show();
    else this.prompt.hide();
  }

  setResolution(resolution: number): void {
    this.title.setResolution(resolution);
    this.sounds.setResolution(resolution);
    this.count.setResolution(resolution);
    this.prompt.setResolution(resolution);
  }

  layout(viewport: Readonly<ViewportSnapshot>): void {
    const center = getSafeCenter(viewport);
    this.count.setPosition(center.x, center.y);
    this.shade.setSize(viewport.width + 2 * LARGEST_SHAKE, viewport.height + 2 * LARGEST_SHAKE);
    this.title.setPosition(center.x, center.y - 142);
    this.sounds.setPosition(center.x, center.y - 62);
    this.prompt.container.setPosition(center.x, center.y + 92);
  }

  destroy(): void {
    this.count.destroy();
    this.prompt.destroy();
    this.shade.destroy();
    this.sounds.destroy();
    this.title.destroy();
  }
}
