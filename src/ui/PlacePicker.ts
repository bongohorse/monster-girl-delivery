import type { GameObjects, Input, Scene, Types } from 'phaser';
import type { ViewportSnapshot } from '../core/ViewportService';
import { ART_UNIT, addArt, DISTRICTS } from '../entities/GameArt';
import { soundButtonLeft } from './RunHud';

const DEPTH = 310;
const SCALE = 0.9;
const PITCH = 92;
const ROW_WIDTH = DISTRICTS.length * PITCH;
/** A finger needs more height than the pictures have. */
const TOUCH_HEIGHT = 68;
/** From the edge of the screen to the middle of the pictures. */
const EDGE = 33;
const FADE_MILLISECONDS = 220;
const GOLD = 0xffd84a;
const WHITE = 0xffffff;

/**
 * One small picture per place to start in. It only reports the tapped picture; the golden frame
 * marks the place that the game keeps.
 */
export class PlacePicker {
  private readonly container: GameObjects.Container;
  private readonly frames: ReadonlyArray<GameObjects.Image>;
  private readonly pictures: ReadonlyArray<GameObjects.Image>;
  /** One area for the whole row, so a tap between two pictures never starts a run. */
  private readonly zone: GameObjects.Zone;
  private atTop = false;
  private viewport: Readonly<ViewportSnapshot> | null = null;

  constructor(
    private readonly scene: Scene,
    onChoice: (index: number) => void,
  ) {
    const place = (image: GameObjects.Image, index: number) =>
      image.setScale(ART_UNIT * SCALE).setPosition((index + 0.5) * PITCH - ROW_WIDTH / 2, 0);
    this.pictures = DISTRICTS.map((district, index) =>
      place(addArt(scene, `place-${district}`, 0), index),
    );
    this.frames = DISTRICTS.map((_, index) => place(addArt(scene, 'place-frame', 0), index));
    this.container = scene.add
      .container(0, 0, [...this.pictures, ...this.frames])
      .setDepth(DEPTH)
      .setVisible(false);
    this.zone = scene.add.zone(0, 0, ROW_WIDTH, TOUCH_HEIGHT).setDepth(DEPTH + 1);
    this.zone.on(
      'pointerdown',
      (_pointer: Input.Pointer, x: number, _y: number, event: Types.Input.EventData) => {
        event.stopPropagation();
        const index = Math.min(DISTRICTS.length - 1, Math.max(0, Math.floor(x / PITCH)));
        this.pop(index);
        onChoice(index);
      },
    );
  }

  /** Results show it at the top, where no thumb rests that wants to fly again at once. */
  show(edge: 'bottom' | 'top'): void {
    this.atTop = edge === 'top';
    this.place();
    this.scene.tweens.killTweensOf(this.container);
    this.container.setAlpha(1).setVisible(true);
    this.zone.setInteractive({ useHandCursor: true });
  }

  hide(): void {
    this.zone.disableInteractive();
    this.scene.tweens.add({
      targets: this.container,
      alpha: 0,
      duration: FADE_MILLISECONDS,
      onComplete: () => this.container.setVisible(false),
    });
  }

  /** `index` is the place that every run begins at, if the player wants one. */
  setKept(index: number | null): void {
    this.frames.forEach((frame, at) => {
      frame.setTint(at === index ? GOLD : WHITE).setAlpha(at === index ? 1 : 0.55);
    });
  }

  layout(viewport: Readonly<ViewportSnapshot>): void {
    this.viewport = viewport;
    this.place();
  }

  destroy(): void {
    this.scene.tweens.killTweensOf([this.container, ...this.pictures, ...this.frames]);
    this.container.destroy();
    this.zone.destroy();
  }

  private place(): void {
    if (!this.viewport) return;
    const { height, safeArea, width } = this.viewport;
    const right = width - safeArea.right;
    // Wide insets push the sound button into the row, so the row makes room and shrinks if it must.
    const end = this.atTop ? soundButtonLeft(this.viewport) : right;
    const scale = Math.min(1, (end - safeArea.left) / ROW_WIDTH);
    const x = Math.min((safeArea.left + right) / 2, end - (ROW_WIDTH * scale) / 2);
    const y = this.atTop ? safeArea.top + EDGE : height - safeArea.bottom - EDGE;
    this.container.setPosition(x, y).setScale(scale);
    this.zone.setPosition(x, y).setScale(scale);
  }

  private pop(index: number): void {
    const targets = [this.pictures[index], this.frames[index]];
    this.scene.tweens.killTweensOf(targets);
    this.scene.tweens.add({
      targets,
      scale: { from: ART_UNIT * SCALE * 0.86, to: ART_UNIT * SCALE },
      duration: 160,
      ease: 'Back.easeOut',
    });
  }
}
