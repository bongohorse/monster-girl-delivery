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

  it('resizes only the backing buffer when the CSS viewport or DPR changes', () => {
    let width = 390;
    let height = 844;
    let devicePixelRatio = 1;
    const parent = { getBoundingClientRect: () => ({ width, height }) };
    vi.stubGlobal('document', {
      getElementById: (id: string) => (id === 'game-container' ? parent : null),
    });
    const observe = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        readonly observe = observe;
      },
    );
    const windowListeners = new Map<string, Set<() => void>>();
    const listening = {
      addEventListener: (type: string, listener: () => void) => {
        const listeners = windowListeners.get(type) ?? new Set<() => void>();
        listeners.add(listener);
        windowListeners.set(type, listeners);
      },
      removeEventListener: (type: string, listener: () => void) => {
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
    const canvas = {
      dataset: {} as DOMStringMap,
      style: {} as CSSStyleDeclaration,
    } as HTMLCanvasElement;
    const game = {
      canvas,
      scale: { resize, zoom: 1 },
    } as unknown as Game;

    expect(measureRenderResolution('game-container')).toMatchObject({
      logicalWidth: 390,
      logicalHeight: 844,
      backingWidth: 390,
      backingHeight: 844,
      renderScale: 1,
    });

    installRenderResolutionController(game, 'game-container');
    expect(observe).toHaveBeenCalledExactlyOnceWith(parent);
    expect([...windowListeners.keys()]).toEqual(['resize', 'change']);
    expect(canvas.dataset.mgdRenderScale).toBe('1.00');
    expect(resize).not.toHaveBeenCalled();

    width = 844;
    height = 390;
    devicePixelRatio = 3;
    for (const listener of windowListeners.get('resize') ?? []) listener();

    expect(game.scale.zoom).toBe(0.4);
    expect(resize).toHaveBeenCalledExactlyOnceWith(2110, 975);
    expect(canvas.dataset).toMatchObject({
      mgdLogicalSize: '844x390',
      mgdBackingSize: '2110x975',
      mgdDevicePixelRatio: '3.00',
      mgdRenderScale: '2.50',
    });

    // Phaser writes no size of its own at a ratio of 1, so the one it wrote before has to go.
    Object.assign(canvas.style, { height: '390px', width: '844px' });
    width = 1280;
    height = 720;
    devicePixelRatio = 1;
    for (const listener of windowListeners.get('resize') ?? []) listener();
    expect(resize).toHaveBeenLastCalledWith(1280, 720);
    expect(canvas.style).toMatchObject({ height: '', width: '' });
  });
});
