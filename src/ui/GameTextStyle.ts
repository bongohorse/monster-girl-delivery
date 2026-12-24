import type { GameObjects, Scene } from 'phaser';
import { publicAssetUrl } from '../core/PublicAsset';
import { ART_ATLAS_KEY, ART_UNIT } from '../entities/GameArt';

export const GAME_FONT_KEY = 'MGD Display';
export const GAME_FONT_URL = publicAssetUrl('fonts/lilita-one.ttf');

export const GAME_FONT_FAMILY = `"${GAME_FONT_KEY}", Arial, sans-serif`;

export const UI_COLORS = Object.freeze({
  gold: '#ffd84a',
  ink: '#1a0c22',
  soft: '#d7c9ff',
  white: '#ffffff',
});

export const defaultOutline = (size: number): number => Math.max(4, Math.round(size / 4));

export const shadowDrop = (size: number): number => Math.max(1.5, size / 14);

/** Rounded display lettering with the same dark contour as the drawings. */
export const createGameText = (
  scene: Scene,
  size: number,
  color: string,
  outline = defaultOutline(size),
): GameObjects.Text =>
  scene.add
    .text(0, 0, '', {
      color,
      fontFamily: GAME_FONT_FAMILY,
      fontSize: `${size}px`,
      stroke: UI_COLORS.ink,
      strokeThickness: outline,
    })

    .setShadow(0, shadowDrop(size), UI_COLORS.ink, 0, true, true);

/** Stretchable frame from the atlas; `corner` is the unstretched border in logical units. */
export const createFrame = (
  scene: Scene,
  frame: 'action' | 'panel',
  width: number,
  height: number,
  corner: number,
): GameObjects.NineSlice => {
  const border = corner / ART_UNIT;
  return scene.add
    .nineslice(
      0,
      0,
      ART_ATLAS_KEY,
      frame,
      width / ART_UNIT,
      height / ART_UNIT,
      border,
      border,
      border,
      border,
    )
    .setScale(ART_UNIT);
};
