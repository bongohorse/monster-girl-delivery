import type { Game } from 'phaser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createRenderResolutionSnapshot,
  getLogicalViewportFromBacking,
  installRenderResolutionController,
  measureRenderResolution,
} from '../../src/game/RenderResolution';

afterEach(() => vi.unstubAllGlobals());

describe('render resolution policy', () => {
  it('uses native DPR up to the 2.5x cap of the shipped artwork', () => {
    const scaleAt = (devicePixelRatio: number) =>
      createRenderResolutionSnapshot(390, 844, devicePixelRatio).renderScale;
    expect(scaleAt(1)).toBe(1);
    expect(scaleAt(1.25)).toBe(1.25);
    expect(scaleAt(1.5)).toBe(1.5);
    expect(scaleAt(2)).toBe(2);
    expect(scaleAt(3)).toBe(2.5);
    expect(scaleAt(4)).toBe(2.5);
  });

  it('keeps CSS-pixel layout separate from the backing buffer', () => {
    expect(createRenderResolutionSnapshot(390, 844, 3)).toEqual({
      logicalWidth: 390,
      logicalHeight: 844,
      backingWidth: 975,
      backingHeight: 2110,
      devicePixelRatio: 3,
      renderScale: 2.5,
    });
  });

  it('fills the backing buffer with the logical stage', () => {
    const stage = getLogicalViewportFromBacking(1_920, 960, 0.5);

    // 960 x 480 CSS pixels are narrower than the stage, so the whole width stays visible.
    expect(stage).toMatchObject({ width: 1_000, height: 500, cssScale: 0.96, renderScale: 1.92 });
    expect(stage.width * stage.renderScale).toBeCloseTo(1_920, 9);
    expect(stage.height * stage.renderScale).toBeCloseTo(960, 9);
  });

  it('supports a lower presentation cap without changing logical dimensions', () => {
    expect(createRenderResolutionSnapshot(844, 390, 3, 1.5)).toEqual({
      logicalWidth: 844,
      logicalHeight: 390,
      backingWidth: 1266,
      backingHeight: 585,
      devicePixelRatio: 3,
      renderScale: 1.5,
    });
  });

  it('resizes only the backing buffer when the CSS viewport or DPR changes', () => {
    let width = 390;
    let height = 844;
    let devicePixelRatio = 1;
    const parent = { getBoundingClientRect: () => ({ width, height }) };
    vi.stubGlobal('document', {
      getElementById: (id: string) => (id === 'game-container' ? parent : null),
    });
    const observe = vi.fn();
    const disconnect = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        readonly disconnect = disconnect;
        readonly observe = observe;
      },
    );
    const windowListeners = new Map<string, Set<EventListenerOrEventListenerObject>>();
    const listening = {
      addEventListener: (type: string, listener: EventListenerOrEventListenerObject) => {
        const listeners =
          windowListeners.get(type) ?? new Set<EventListenerOrEventListenerObject>();
        listeners.add(listener);
        windowListeners.set(type, listeners);
      },
      removeEventListener: (type: string, listener: EventListenerOrEventListenerObject) => {
        windowListeners.get(type)?.delete(listener);
      },
    };
    vi.stubGlobal('window', {
      ...listening,
      get devicePixelRatio() {
        return devicePixelRatio;
      },
      matchMedia: () => listening,
    });
    const resize = vi.fn();
    const once = vi.fn();
    const off = vi.fn();
    const canvas = { dataset: {} as DOMStringMap } as HTMLCanvasElement;
    const game = {
      canvas,
      events: { once, off },
      scale: { resize, zoom: 1 },
    } as unknown as Game;

    expect(measureRenderResolution('game-container', 2)).toMatchObject({
      logicalWidth: 390,
      logicalHeight: 844,
      backingWidth: 390,
      backingHeight: 844,
      renderScale: 1,
    });

    const controller = installRenderResolutionController(game, 'game-container', 2);
    expect(observe).toHaveBeenCalledExactlyOnceWith(parent);
    expect([...windowListeners.keys()]).toEqual(['resize', 'change']);
    expect(canvas.dataset.mgdRenderScale).toBe('1.00');
    expect(resize).not.toHaveBeenCalled();

    width = 844;
    height = 390;
    devicePixelRatio = 3;
    controller.sync();

    expect(game.scale.zoom).toBe(0.5);
    expect(resize).toHaveBeenCalledExactlyOnceWith(1688, 780);
    expect(controller.getSnapshot()).toMatchObject({
      logicalWidth: 844,
      logicalHeight: 390,
      backingWidth: 1688,
      backingHeight: 780,
      renderScale: 2,
    });
    expect(canvas.dataset).toMatchObject({
      mgdLogicalSize: '844x390',
      mgdBackingSize: '1688x780',
      mgdDevicePixelRatio: '3.00',
      mgdRenderScale: '2.00',
    });

    controller.destroy();
    expect(disconnect).toHaveBeenCalledOnce();
    expect([...windowListeners.values()].every((listeners) => listeners.size === 0)).toBe(true);
    expect(off).toHaveBeenCalledWith('destroy', expect.any(Function));
  });
});
