import type { GameObjects, Scene } from 'phaser';
import type { ViewportSnapshot } from '../core/ViewportService';
import type { PrototypeRunResultSnapshot } from '../systems/PrototypeRunResult';
import { calculateDeliveryReward } from '../systems/PrototypeRunResult';
import { formatCount, formatMeters, GAME_TEXT } from './GameText';
import { createGameText, getUiScale } from './GameTextStyle';

const PANEL_DEPTH = 300;
const CARD_WIDTH = 380;
const CARD_HEIGHT = 262;
const PROMPT_BLINK_MILLISECONDS = 620;

const getSafeCenter = (viewport: Readonly<ViewportSnapshot>) => ({
  x:
    viewport.safeArea.left +
    (viewport.width - viewport.safeArea.left - viewport.safeArea.right) / 2,
  y:
    viewport.safeArea.top +
    (viewport.height - viewport.safeArea.top - viewport.safeArea.bottom) / 2,
});

class Prompt {
  readonly text: GameObjects.Text;

  constructor(
    private readonly scene: Scene,
    size: number,
  ) {
    this.text = createGameText(scene, size, '#ffffff').setOrigin(0.5).setVisible(false);
  }

  show(content: string): void {
    this.scene.tweens.killTweensOf(this.text);
    this.text.setText(content).setAlpha(1).setVisible(true);
    this.scene.tweens.add({
      targets: this.text,
      alpha: 0.35,
      duration: PROMPT_BLINK_MILLISECONDS,
      yoyo: true,
      repeat: -1,
    });
  }

  hide(): void {
    this.scene.tweens.killTweensOf(this.text);
    this.text.setVisible(false);
  }

  destroy(): void {
    this.scene.tweens.killTweensOf(this.text);
    this.text.destroy();
  }
}

/** Title over the living city: the first tap starts the run without another screen. */
export class TitlePanel {
  private readonly container: GameObjects.Container;
  private readonly prompt: Prompt;
  private readonly record: GameObjects.Text;
  private readonly texts: ReadonlyArray<GameObjects.Text>;

  constructor(private readonly scene: Scene) {
    const top = createGameText(scene, 34, '#ffffff', 8).setOrigin(0.5).setText(GAME_TEXT.titleTop);
    const bottom = createGameText(scene, 58, '#ffb03b', 11)
      .setOrigin(0.5)
      .setText(GAME_TEXT.titleBottom)
      .setY(46);
    this.record = createGameText(scene, 17, '#ffd24a').setOrigin(0.5).setY(100);
    this.prompt = new Prompt(scene, 24);
    this.prompt.text.setY(146);
    const hint = createGameText(scene, 15, '#c3b2e6')
      .setOrigin(0.5)
      .setText(GAME_TEXT.startHint)
      .setY(180);
    this.texts = [top, bottom, this.record, this.prompt.text, hint];
    this.container = scene.add
      .container(0, 0, [...this.texts])
      .setDepth(PANEL_DEPTH)
      .setVisible(false);
  }

  show(bestDistance: number): void {
    this.record.setText(
      bestDistance > 0
        ? `${GAME_TEXT.bestLabel} ${formatMeters(bestDistance)}`
        : GAME_TEXT.firstShift,
    );
    this.prompt.show(GAME_TEXT.start);
    this.container.setAlpha(1).setVisible(true);
  }

  hide(): void {
    this.prompt.hide();
    this.scene.tweens.add({
      targets: this.container,
      alpha: 0,
      duration: 160,
      onComplete: () => this.container.setVisible(false),
    });
  }

  setResolution(resolution: number): void {
    for (const text of this.texts) text.setResolution(resolution);
  }

  layout(viewport: Readonly<ViewportSnapshot>): void {
    const center = getSafeCenter(viewport);
    // The courier hovers on the left quarter, so the title sits in the free space beside her.
    const scale = getUiScale(viewport);
    this.container
      .setPosition(center.x + viewport.width * 0.09, center.y - 86 * scale)
      .setScale(scale);
  }

  destroy(): void {
    this.prompt.destroy();
    this.scene.tweens.killTweensOf(this.container);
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

/** Presents the immutable result snapshot; every number comes from it. */
export class ResultPanel {
  private readonly container: GameObjects.Container;
  private readonly distance: GameObjects.Text;
  private readonly prompt: Prompt;
  private readonly record: GameObjects.Text;
  private readonly rows: ReadonlyArray<
    Readonly<{ label: GameObjects.Text; value: GameObjects.Text }>
  >;
  private readonly title: GameObjects.Text;
  private promptShown = false;
  private scale = 1;

  constructor(private readonly scene: Scene) {
    const card = scene.add.graphics();
    const left = -CARD_WIDTH / 2;
    const top = -CARD_HEIGHT / 2;
    card.fillStyle(0x100b22, 0.9).fillRoundedRect(left, top, CARD_WIDTH, CARD_HEIGHT, 12);
    card.lineStyle(3, 0x8d7fc4, 1).strokeRoundedRect(left, top, CARD_WIDTH, CARD_HEIGHT, 12);
    this.title = createGameText(scene, 20, '#ff9d9d')
      .setOrigin(0.5)
      .setPosition(0, top + 26)
      .setText(GAME_TEXT.resultTitle);
    this.distance = createGameText(scene, 46, '#ffffff', 8)
      .setOrigin(0.5)
      .setPosition(0, top + 68);
    this.record = createGameText(scene, 17, '#c3b2e6')
      .setOrigin(0.5)
      .setPosition(0, top + 104);
    this.rows = [GAME_TEXT.resultCoins, GAME_TEXT.resultDeliveries, GAME_TEXT.resultGrazes].map(
      (label, index) => ({
        label: createGameText(scene, 18, '#d9cfe8')
          .setOrigin(0, 0.5)
          .setPosition(left + 46, top + 136 + index * 26)
          .setText(label),
        value: createGameText(scene, 18, '#ffd24a')
          .setOrigin(1, 0.5)
          .setPosition(-left - 46, top + 136 + index * 26),
      }),
    );
    this.prompt = new Prompt(scene, 18);
    this.prompt.text.setPosition(0, -top - 24);
    this.container = scene.add
      .container(0, 0, [
        card,
        this.title,
        this.distance,
        this.record,
        ...this.rows.flatMap(({ label, value }) => [label, value]),
        this.prompt.text,
      ])
      .setDepth(PANEL_DEPTH)
      .setVisible(false);
  }

  show(state: Readonly<ResultPanelState>): void {
    const { newRecord, previousBest, result, retryReady, revealedDeliveries } = state;
    if (!this.container.visible) {
      this.promptShown = false;
      this.container
        .setVisible(true)
        .setScale(this.scale * 0.86)
        .setAlpha(0);
      this.scene.tweens.add({
        targets: this.container,
        alpha: 1,
        scale: this.scale,
        duration: 220,
        ease: 'Back.easeOut',
      });
    }
    this.distance.setText(formatMeters(result.finalDistance));
    this.record
      .setText(
        newRecord ? GAME_TEXT.newRecord : `${GAME_TEXT.bestLabel} ${formatMeters(previousBest)}`,
      )
      .setColor(newRecord ? '#ffd24a' : '#c3b2e6');
    const bonus = calculateDeliveryReward(revealedDeliveries);
    const values = [
      formatCount(result.earnedReward - result.deliveryReward + bonus),
      revealedDeliveries > 0
        ? `${formatCount(revealedDeliveries)}  (+${formatCount(bonus)})`
        : formatCount(revealedDeliveries),
      formatCount(result.grazeCount),
    ];
    this.rows.forEach(({ value }, index) => {
      value.setText(values[index] ?? '');
    });
    if (retryReady && !this.promptShown) {
      this.promptShown = true;
      this.prompt.show(GAME_TEXT.retry);
    }
  }

  hide(): void {
    this.scene.tweens.killTweensOf(this.container);
    this.prompt.hide();
    this.container.setVisible(false);
  }

  setResolution(resolution: number): void {
    const values = this.rows.flatMap(({ label, value }) => [label, value]);
    for (const text of [this.title, this.distance, this.record, this.prompt.text, ...values]) {
      text.setResolution(resolution);
    }
  }

  layout(viewport: Readonly<ViewportSnapshot>): void {
    const center = getSafeCenter(viewport);
    this.scale = getUiScale(viewport);
    this.scene.tweens.killTweensOf(this.container);
    this.container.setPosition(center.x, center.y).setScale(this.scale).setAlpha(1);
  }

  destroy(): void {
    this.prompt.destroy();
    this.scene.tweens.killTweensOf(this.container);
    this.container.destroy();
  }
}

/** Dims the frozen run and explains how to continue. */
export class PausePanel {
  private readonly prompt: Prompt;
  private readonly shade: GameObjects.Rectangle;
  private readonly title: GameObjects.Text;

  constructor(scene: Scene) {
    this.shade = scene.add
      .rectangle(0, 0, 1, 1, 0x0b0818, 0.62)
      .setOrigin(0, 0)
      .setDepth(PANEL_DEPTH)
      .setVisible(false);
    this.title = createGameText(scene, 46, '#ffffff', 9)
      .setOrigin(0.5)
      .setDepth(PANEL_DEPTH)
      .setText(GAME_TEXT.pause)
      .setVisible(false);
    this.prompt = new Prompt(scene, 20);
    this.prompt.text.setDepth(PANEL_DEPTH);
  }

  setVisible(visible: boolean): void {
    this.shade.setVisible(visible);
    this.title.setVisible(visible);
    if (visible) this.prompt.show(GAME_TEXT.resume);
    else this.prompt.hide();
  }

  setResolution(resolution: number): void {
    this.title.setResolution(resolution);
    this.prompt.text.setResolution(resolution);
  }

  layout(viewport: Readonly<ViewportSnapshot>): void {
    const center = getSafeCenter(viewport);
    this.shade.setSize(viewport.width, viewport.height);
    const scale = getUiScale(viewport);
    this.title.setPosition(center.x, center.y - 24 * scale).setScale(scale);
    this.prompt.text.setPosition(center.x, center.y + 26 * scale).setScale(scale);
  }

  destroy(): void {
    this.prompt.destroy();
    this.shade.destroy();
    this.title.destroy();
  }
}
