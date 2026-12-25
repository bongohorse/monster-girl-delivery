import type { Scene } from 'phaser';
import { describe, expect, it } from 'vitest';
import { CounterText } from '../../src/ui/CounterText';

/** Keeps every digit sheet that a real texture manager would hold in graphics memory. */
const createScene = () => {
  const sheets = new Map<string, { drawnAt: string; width: number }>();
  const fonts = new Map<string, { data: { size: number }; texture: string }>();
  const shown: string[] = [];
  const createCanvas = (key: string) => {
    const sheet = { drawnAt: '', width: 1 };
    sheets.set(key, sheet);
    const context = {
      clearRect: () => undefined,
      fillText: () => {
        sheet.drawnAt = context.font;
      },
      font: '',
      measureText: (text: string) => {
        const pixels = Number.parseFloat(context.font);
        return {
          actualBoundingBoxAscent: pixels,
          actualBoundingBoxDescent: pixels / 4,
          width: (pixels / 2) * text.length,
        };
      },
      strokeText: () => undefined,
    };
    const canvas = {
      getContext: () => context,
      refresh: () => undefined,
      setSize: (width: number) => {
        sheet.width = width;
      },
    };
    canvases.set(key, canvas);
    return canvas;
  };
  const canvases = new Map<string, unknown>();
  const createLayer = () => {
    const index = shown.push('') - 1;
    const layer = {
      setDepth: () => layer,
      setFont: (key: string) => {
        shown[index] = key;
        return layer;
      },
      setTint: () => layer,
    };
    return layer;
  };
  const scene = {
    add: { bitmapText: createLayer },
    cache: {
      bitmapFont: {
        add: (key: string, font: { data: { size: number }; texture: string }) =>
          fonts.set(key, font),
        get: (key: string) => fonts.get(key),
      },
    },
    textures: {
      createCanvas,
      exists: (key: string) => sheets.has(key),
      get: (key: string) => canvases.get(key),
    },
  } as unknown as Scene;
  return { fonts, scene, sheets, shown };
};

describe('CounterText', () => {
  it('keeps one sheet of digits per size, as sharp as the window, while it is resized', () => {
    const { fonts, scene, sheets, shown } = createScene();
    const counters = [42, 26, 26].map((size) => new CounterText(scene, size, 0, 0));
    const before = sheets.size;
    let resolution = 1;
    for (let step = 0; step < 200; step += 1) {
      resolution = 1 + step / 137;
      for (const counter of counters) counter.setResolution(resolution);
    }
    expect(before).toBe(2);
    expect(sheets.size).toBe(before);
    const sizes = shown.map((key) => fonts.get(key)?.data.size);
    expect(sizes).toEqual([42, 42, 26, 26, 26, 26].map((size) => size * resolution));
    for (const key of shown) {
      const { data, texture } = fonts.get(key) ?? { data: { size: 0 }, texture: '' };
      expect(sheets.get(texture)?.drawnAt).toContain(`${data.size}px`);
    }
  });
});
