import { Game } from 'phaser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import StartGame from '../../src/game/main';

vi.mock('phaser', () => {
  class FakeScene {
    constructor(readonly key: string) {}
  }

  return {
    AUTO: 'AUTO',
    Game: vi.fn(function (this: { config: unknown }, config: unknown) {
      this.config = config;
    }),
    Scale: {
      NONE: 'NONE',
    },
    Scene: FakeScene,
  };
});

beforeEach(() => {
  const parent = { getBoundingClientRect: () => ({ width: 390, height: 844 }) };
  vi.stubGlobal('document', {
    getElementById: (id: string) => (id === 'game-container' ? parent : null),
  });
  vi.stubGlobal('window', { devicePixelRatio: 3 });
});

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe('StartGame browser configuration', () => {
  it('suppresses browser gestures while preserving keyboard and window events', () => {
    StartGame('game-container', { directorMode: false });

    expect(Game).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        disableContextMenu: true,
        input: {
          activePointers: 6,
          keyboard: true,
          mouse: {
            preventDefaultWheel: true,
          },
          touch: {
            capture: true,
          },
          windowEvents: true,
        },
      }),
    );
  });

  it('creates a capped high-DPI backing buffer without enabling pixel-art filtering', () => {
    StartGame('game-container', { directorMode: false });

    expect(Game).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        antialias: true,
        pixelArt: false,
        scale: {
          parent: 'game-container',
          mode: 'NONE',
          width: 975,
          height: 2110,
          zoom: 0.4,
        },
      }),
    );
  });
});
