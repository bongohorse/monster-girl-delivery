import type { GameObjects, Scene } from 'phaser';
import type { ViewportSnapshot } from '../core/ViewportService';

export const GAME_FONT_KEY = 'MGD Pixel';
export const GAME_FONT_URL = 'assets/fonts/jersey-15-latin-400.woff2';

/** The face is narrow, so callers pass the cap size they want and get a slightly larger font. */
const FONT_SIZE_RATIO = 1.18;

const UI_REFERENCE_HEIGHT = 390;
/** Narrowest window that fits the result card at its designed size. */
const UI_REFERENCE_WIDTH = 410;
const UI_MAX_SCALE = 1.7;
const UI_MIN_SCALE = 0.5;

/**
 * Phones show the interface at its designed size and taller tablets enlarge it with the screen. Only
 * a narrow window, such as a portrait browser preview, shrinks it.
 */
export const getUiScale = (viewport: Readonly<ViewportSnapshot>): number =>
  Math.max(
    UI_MIN_SCALE,
    Math.min(
      UI_MAX_SCALE,
      viewport.width / UI_REFERENCE_WIDTH,
      Math.max(1, viewport.height / UI_REFERENCE_HEIGHT),
    ),
  );

export const toFontSize = (size: number): number => Math.round(size * FONT_SIZE_RATIO);

export const createGameText = (
  scene: Scene,
  size: number,
  color: string,
  outline = Math.max(3, Math.round(size / 5)),
): GameObjects.Text =>
  scene.add.text(0, 0, '', {
    color,
    fontFamily: `"${GAME_FONT_KEY}", Arial, sans-serif`,
    fontSize: `${toFontSize(size)}px`,
    stroke: '#1a1230',
    strokeThickness: outline,
  });
