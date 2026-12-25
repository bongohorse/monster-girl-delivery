import { Input, type Scene } from 'phaser';
import type { InputService } from './InputService';

/** Bridges Phaser input events to InputService and owns all raw gameplay listeners. */
export class PhaserInputAdapter {
  constructor(
    { input }: Scene,
    private readonly inputService: InputService,
  ) {
    input.on(Input.Events.POINTER_DOWN, this.handlePointerDown);
    input.on(Input.Events.POINTER_UP, this.handlePointerUp);
    input.on(Input.Events.POINTER_UP_OUTSIDE, this.handlePointerUp);
    const { keyboard } = input;
    keyboard?.addCapture(Input.Keyboard.KeyCodes.SPACE);
    keyboard?.on('keydown-SPACE', (event: KeyboardEvent) => {
      if (!event.repeat) inputService.setSpaceHeld(true);
    });
    keyboard?.on('keyup-SPACE', () => inputService.setSpaceHeld(false));
  }

  private readonly handlePointerDown = (pointer: Phaser.Input.Pointer): void => {
    if (pointer.button !== 0) return;
    this.inputService.pressPointer(pointer.id, pointer.wasTouch ? 'touch' : 'mouse');
  };

  private readonly handlePointerUp = (pointer: Phaser.Input.Pointer): void => {
    // All mouse buttons share one pointer; only the left one flies.
    if (pointer.button !== 0) return;
    if (pointer.wasCanceled) this.inputService.cancelPointer(pointer.id);
    else this.inputService.releasePointer(pointer.id);
  };
}
