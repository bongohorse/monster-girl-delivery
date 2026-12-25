import type { Scene } from 'phaser';
import { describe, expect, it, type Mock, vi } from 'vitest';
import { ViewportService } from '../../src/core/ViewportService';
import { DISTRICTS } from '../../src/entities/GameArt';
import { resolveStageSize } from '../../src/game/Stage';
import { PlacePicker } from '../../src/ui/PlacePicker';
import { RunHud } from '../../src/ui/RunHud';
import { createDisplayScene } from '../support/DisplayObjectFake';

const SAFE = { bottom: 20, left: 40, right: 0, top: 10 };

/** The recorded scene plus the one thing it does not know: which area listens to taps. */
const createPicker = () => {
  const display = createDisplayScene();
  const listeners: Array<(...args: unknown[]) => void> = [];
  let listening = false;
  const zone: Record<string, unknown> & { setPosition: Mock; width: number } = {
    destroy: vi.fn(),
    disableInteractive: () => {
      listening = false;
    },
    on: (_event: string, listener: (...args: unknown[]) => void) => listeners.push(listener),
    setDepth: () => zone,
    setInteractive: () => {
      listening = true;
    },
    setPosition: vi.fn(() => zone),
    setScale: () => zone,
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

  // CSS pixels: the screen, then the insets of its left and right side.
  it.each([
    ['16:9 without a cutout', 667, 375, 0, 0, true],
    ['tablet', 1_024, 768, 0, 0, true],
    ['Android 20:9 with a cutout', 800, 360, 40, 0, true],
    ['Android 19.5:9 with a wide cutout', 780, 360, 48, 0, false],
    ['Android 16:9 with a cutout on both sides', 640, 360, 48, 48, false],
    ['iPhone 14 from the home screen', 844, 390, 47, 47, false],
    ['iPhone 14 Pro from the home screen', 852, 393, 59, 59, false],
    ['iPhone 16 Pro Max from the home screen', 956, 440, 62, 62, false],
  ])(
    'fits between the edge and the sound button on a result: %s',
    (_, cssWidth, cssHeight, left, right, centered) => {
      const { cssScale, height, width } = resolveStageSize(cssWidth, cssHeight);
      const safeArea = { bottom: 0, left: left / cssScale, right: right / cssScale, top: 0 };
      const viewport = new ViewportService(width, height, safeArea).getSnapshot();
      const { objects, scene } = createDisplayScene();
      new RunHud(scene, { onMuteToggle: vi.fn(), onPauseToggle: vi.fn() }).layout(viewport);
      const sound = Math.min(...objects.filter(({ kind }) => kind === 'zone').map(({ x }) => x));
      const picker = new PlacePicker(scene, vi.fn());
      picker.layout(viewport);
      picker.show('top');
      const [row] = objects.filter(({ kind }) => kind === 'zone').slice(-1);
      const half = ((row?.width ?? 0) * (row?.scaleX ?? 0)) / 2;
      expect((row?.x ?? 0) + half).toBeLessThanOrEqual(sound - 30);
      expect((row?.x ?? 0) - half).toBeGreaterThanOrEqual(safeArea.left);
      // Each picture stays wide enough for a finger.
      expect(((2 * half) / DISTRICTS.length) * cssScale).toBeGreaterThan(48);
      const center = (safeArea.left + width - safeArea.right) / 2;
      expect(Math.abs((row?.x ?? 0) - center) < 0.01 && row?.scaleX === 1).toBe(centered);

      // The title has no sound button beside the row.
      picker.show('bottom');
      expect(row?.x).toBeCloseTo(center);
      expect(row?.scaleX).toBe(1);
    },
  );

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
