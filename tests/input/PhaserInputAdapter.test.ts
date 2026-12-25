import type { Scene } from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { InputService } from '../../src/input/InputService';
import { PhaserInputAdapter } from '../../src/input/PhaserInputAdapter';
import { FakeEventEmitter } from '../support/FakeEventEmitter';

vi.mock('phaser', () => ({
  Input: {
    Events: {
      POINTER_DOWN: 'pointerdown',
      POINTER_UP: 'pointerup',
      POINTER_UP_OUTSIDE: 'pointerupoutside',
    },
    Keyboard: { KeyCodes: { SPACE: 32 } },
  },
}));

const createScene = () => {
  const keyboard = Object.assign(new FakeEventEmitter(), {
    addCapture: vi.fn<(keyCode: number) => void>(),
  });
  const input = Object.assign(new FakeEventEmitter(), { keyboard });
  return { input, keyboard, scene: { input } as unknown as Scene };
};

const pointer = (
  id: number,
  options: { button?: number; wasCanceled?: boolean; wasTouch?: boolean } = {},
) => ({
  button: options.button ?? 0,
  id,
  wasCanceled: options.wasCanceled ?? false,
  wasTouch: options.wasTouch ?? true,
});

describe('PhaserInputAdapter', () => {
  it('captures only SPACE and avoids capturing arrow keys or broad keyboard input', () => {
    const { keyboard, scene } = createScene();
    const inputService = new InputService();
    new PhaserInputAdapter(scene, inputService);

    expect(keyboard.addCapture).toHaveBeenCalledExactlyOnceWith(32);
  });

  it('routes touch cancellation through the active pointer identity', () => {
    const { input, scene } = createScene();
    const inputService = new InputService();
    const cancelPointer = vi
      .spyOn(inputService, 'cancelPointer')
      .mockImplementation((pointerId) => {
        InputService.prototype.releasePointer.call(inputService, pointerId);
      });
    const releasePointer = vi.spyOn(inputService, 'releasePointer');
    new PhaserInputAdapter(scene, inputService);

    input.emit('pointerdown', pointer(4));
    input.emit('pointerdown', pointer(8));
    input.emit('pointerup', pointer(8, { wasCanceled: true }));

    expect(cancelPointer).toHaveBeenCalledExactlyOnceWith(8);
    expect(releasePointer).not.toHaveBeenCalled();
    expect(inputService.getSnapshot()).toMatchObject({
      activePointerId: 4,
      pointerHeld: true,
      pointerSource: 'touch',
    });

    input.emit('pointerup', pointer(4, { wasCanceled: true }));
    expect(cancelPointer).toHaveBeenNthCalledWith(2, 4);
    expect(releasePointer).not.toHaveBeenCalled();
    expect(inputService.isThrustHeld()).toBe(false);
  });

  it('releases the active pointer when pointer-up occurs outside the game canvas', () => {
    const { input, scene } = createScene();
    const inputService = new InputService();
    new PhaserInputAdapter(scene, inputService);

    input.emit('pointerdown', pointer(2, { wasTouch: false }));
    input.emit('pointerupoutside', pointer(2, { wasTouch: false }));

    expect(inputService.getSnapshot()).toMatchObject({
      activePointerId: null,
      pointerHeld: false,
      pointerSource: null,
      thrustHeld: false,
    });
  });

  it('keeps thrust while the left mouse button is held, whatever the other buttons do', () => {
    const { input, scene } = createScene();
    const inputService = new InputService();
    new PhaserInputAdapter(scene, inputService);
    const mouse = (button: number) => pointer(0, { button, wasTouch: false });

    input.emit('pointerdown', mouse(2));
    expect(inputService.isThrustHeld()).toBe(false);
    input.emit('pointerdown', mouse(0));
    input.emit('pointerup', mouse(2));
    expect(inputService.isThrustHeld()).toBe(true);
    input.emit('pointerupoutside', mouse(0));
    expect(inputService.isThrustHeld()).toBe(false);
  });

  it('does not turn a held Space key repeat into a fresh action press', () => {
    const { keyboard, scene } = createScene();
    const inputService = new InputService();
    new PhaserInputAdapter(scene, inputService);

    keyboard.emit('keydown-SPACE', { repeat: false });
    expect(inputService.consumePrimaryActionPress()).toBe(true);
    expect(inputService.isThrustHeld()).toBe(true);
    keyboard.emit('keyup-SPACE');
    expect(inputService.isThrustHeld()).toBe(false);

    keyboard.emit('keydown-SPACE', { repeat: true });
    expect(inputService.consumePrimaryActionPress()).toBe(false);
    expect(inputService.isThrustHeld()).toBe(false);
  });
});
