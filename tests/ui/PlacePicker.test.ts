import type { Scene } from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { ViewportService } from '../../src/core/ViewportService';
import { DISTRICTS } from '../../src/entities/GameArt';
import { PlacePicker } from '../../src/ui/PlacePicker';
import { createDisplayScene } from '../support/DisplayObjectFake';

const SAFE = { bottom: 20, left: 40, right: 0, top: 10 };

/** The recorded scene plus the one thing it does not know: which area listens to taps. */
const createPicker = () => {
  const display = createDisplayScene();
  const listeners: Array<(...args: unknown[]) => void> = [];
  let listening = false;
  const zone = {
    destroy: vi.fn(),
    disableInteractive: () => {
      listening = false;
    },
    on: (_event: string, listener: (...args: unknown[]) => void) => listeners.push(listener),
    setDepth: () => zone,
    setInteractive: () => {
      listening = true;
    },
    setPosition: vi.fn(),
    width: 0,
  };
  const add = {
    ...(Reflect.get(display.scene, 'add') as object),
    zone: (_x: number, _y: number, width: number) => Object.assign(zone, { width }),
  };
  const onChoice = vi.fn();
  const scene = { ...display.scene, add } as unknown as Scene;
  const picker = new PlacePicker(scene, onChoice);
  picker.layout(new ViewportService(1_040, 480, SAFE).getSnapshot());
  const tap = (x: number) => {
    const event = { stopPropagation: vi.fn() };
    if (listening) for (const listener of listeners) listener({}, x, 30, event);
    return event;
  };
  return { ...display, onChoice, picker, tap, zone };
};

describe('PlacePicker', () => {
  it('has a picture of every place and reports the tapped one without starting a run', () => {
    const { onChoice, picker, shown, tap, zone } = createPicker();
    tap(zone.width / 2);
    expect(onChoice).not.toHaveBeenCalled();
    picker.show('bottom');
    DISTRICTS.forEach((district, index) => {
      expect(shown(`place-${district}`)).toHaveLength(1);
      const event = tap(((index + 0.5) * zone.width) / DISTRICTS.length);
      expect(event.stopPropagation).toHaveBeenCalledOnce();
      expect(onChoice).toHaveBeenLastCalledWith(index);
    });
    // The outermost pixels still belong to a place.
    tap(zone.width);
    expect(onChoice).toHaveBeenLastCalledWith(DISTRICTS.length - 1);
    picker.hide();
    onChoice.mockClear();
    tap(zone.width / 2);
    expect(onChoice).not.toHaveBeenCalled();
  });

  it('marks only the place that the game keeps', () => {
    const { picker, shown } = createPicker();
    picker.show('top');
    const marked = () =>
      shown('place-frame').flatMap(({ alpha }, index) => (alpha === 1 ? [index] : []));
    picker.setKept(3);
    expect(marked()).toEqual([3]);
    picker.setKept(null);
    expect(marked()).toEqual([]);
  });

  it('stays inside the safe area at either edge', () => {
    const { picker, zone } = createPicker();
    picker.show('bottom');
    const [x, bottom] = zone.setPosition.mock.lastCall ?? [];
    expect(x).toBe((1_040 + SAFE.left) / 2);
    expect(bottom).toBeLessThan(480 - SAFE.bottom - 25);
    picker.show('top');
    expect(zone.setPosition.mock.lastCall?.[1]).toBeGreaterThan(SAFE.top + 25);
  });
});
