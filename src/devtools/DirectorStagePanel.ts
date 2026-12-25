import type { Scene } from 'phaser';
import type { InputService } from '../input/InputService';
import type { DirectorPanelPlacement } from './DirectorResponsiveLayout';

type Text = Phaser.GameObjects.Text;
type TextStyle = Phaser.Types.GameObjects.Text.TextStyle;
type PointerHandler = (
  pointer: Readonly<{ id: number }>,
  x: number,
  y: number,
  event: Readonly<{ stopPropagation(): void }>,
) => void;

export const DIRECTOR_FONT = 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';

/** A dark panel on the stage with an eye that hides the rest of it. A finger on it does not fly. */
export class DirectorStagePanel {
  private readonly background: Phaser.GameObjects.Rectangle;
  private readonly eye: Text;
  private readonly texts: Text[] = [];
  private readonly buttons: Text[] = [];
  private pressed: Readonly<{ button: Text; pointerId: number }> | null = null;
  private hidden = false;

  constructor(
    private readonly scene: Scene,
    private readonly inputService: InputService,
  ) {
    this.background = scene.add.rectangle(0, 0, 0, 0, 0x080a14, 0.88).setOrigin(0).setDepth(10_000);
    this.eye = this.createButton('👁', { fixedWidth: 28, fontSize: '14px', padding: { y: 3 } });
    this.listenForRelease(this.eye, () => this.setHidden(!this.hidden));
    // The browser takes a touch away without a release.
    scene.game.canvas.addEventListener('pointercancel', this.cancelPress);
    scene.game.events.on('blur', this.cancelPress);
    scene.game.events.on('hidden', this.cancelPress);
  }

  isHidden(): boolean {
    return this.hidden;
  }

  addText(label: string, style: TextStyle): Text {
    const text = this.scene.add.text(0, 0, label, style).setDepth(10_001);
    this.texts.push(text);
    return text;
  }

  /** Acts when the finger that has pressed the button lets go on it. */
  addButton(label: string, style: TextStyle, onRelease: () => void): Text {
    const button = this.createButton(label, style);
    this.buttons.push(button);
    this.listenForRelease(button, onRelease);
    return button;
  }

  /** Acts at once with every press. */
  addStepper(label: string, style: TextStyle, onPress: () => void): Text {
    const button = this.createButton(label, style);
    this.buttons.push(button);
    const handlePress: PointerHandler = (_pointer, _x, _y, event) => {
      event.stopPropagation();
      this.inputService.setGameplayBlocked(true);
      onPress();
    };
    button.on('pointerdown', handlePress);
    button.on('pointerup', () => this.inputService.setGameplayBlocked(false));
    this.blockUnder(button);
    return button;
  }

  /** Neither the mouse over this button nor a finger that slides there flies. */
  blockUnder(button: Text): void {
    button.on('pointerover', () => this.inputService.setGameplayBlocked(true));
    button.on('pointerout', () => this.inputService.setGameplayBlocked(false));
  }

  layout({ height, width, x, y }: Readonly<DirectorPanelPlacement>): void {
    this.background.setPosition(x, y).setSize(width, height);
    this.eye.setPosition(x + width - 40, y + 8);
    for (const text of [this.eye, ...this.texts, ...this.buttons]) {
      text.setResolution(this.scene.cameras.main.zoom);
    }
    this.cancelPress();
  }

  readonly cancelPress = (): void => {
    if (this.pressed) this.inputService.setGameplayBlocked(false);
    this.pressed = null;
  };

  private createButton(label: string, style: TextStyle): Text {
    return this.scene.add
      .text(0, 0, label, {
        align: 'center',
        backgroundColor: '#26314f',
        color: '#ffffff',
        fontFamily: DIRECTOR_FONT,
        ...style,
      })
      .setDepth(10_002)
      .setInteractive();
  }

  private listenForRelease(button: Text, onRelease: () => void): void {
    const handlePress: PointerHandler = (pointer, _x, _y, event) => {
      event.stopPropagation();
      if (this.pressed) return;
      this.pressed = { button, pointerId: pointer.id };
      this.inputService.setGameplayBlocked(true);
    };
    const handleRelease: PointerHandler = (pointer, _x, _y, event) => {
      // A release that began elsewhere belongs to the game, where that finger may hold the thrust.
      if (this.pressed?.button !== button || this.pressed.pointerId !== pointer.id) return;
      event.stopPropagation();
      this.cancelPress();
      onRelease();
    };
    button.on('pointerdown', handlePress);
    button.on('pointerup', handleRelease);
    button.on('pointerout', this.cancelPress);
  }

  private setHidden(hidden: boolean): void {
    this.hidden = hidden;
    for (const part of [this.background, ...this.texts, ...this.buttons]) part.setVisible(!hidden);
    for (const button of this.buttons) {
      if (hidden) button.disableInteractive();
      else button.setInteractive();
    }
  }
}
