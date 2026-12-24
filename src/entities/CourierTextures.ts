import type { Textures } from 'phaser';
import { ART_GATE_TEXTURE_KEYS } from './PrototypePlayerPresentation';

const COURIER_TEXTURE_SIZE = 314;

/**
 * Replaces the 1254-pixel concept previews with filtered copies near their displayed size. Sampling
 * the originals directly shimmers in motion and keeps about 19 MB of texture memory for one sprite.
 */
export const shrinkCourierTextures = (textures: Textures.TextureManager): void => {
  for (const key of ART_GATE_TEXTURE_KEYS) {
    if (!textures.exists(key)) continue;
    const source = textures.get(key).getSourceImage();
    if (!(source instanceof HTMLImageElement) || source.width <= COURIER_TEXTURE_SIZE) continue;
    // Halving in steps averages every source pixel; one large reduction would skip most of them.
    let current: CanvasImageSource = source;
    let size = source.width;
    while (size > COURIER_TEXTURE_SIZE) {
      size = Math.max(COURIER_TEXTURE_SIZE, Math.round(size / 2));
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      // Phaser reads a canvas texture back once, which a software canvas answers without a GPU stall.
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) return;
      context.imageSmoothingQuality = 'high';
      context.drawImage(current, 0, 0, size, size);
      current = canvas;
    }
    textures.remove(key);
    textures.addCanvas(key, current as HTMLCanvasElement);
  }
};
