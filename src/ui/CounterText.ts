import type { GameObjects, Scene, Textures, Types } from 'phaser';
import { defaultOutline, GAME_FONT_FAMILY, shadowDrop, UI_COLORS } from './GameTextStyle';

/** Everything `formatCount` and `formatMeters` can produce. */
const GLYPHS = '0123456789, m';
/** The letters Phaser measures ordinary text with, so counters and texts share one line height. */
const HEIGHT_SAMPLE = '|MÉqgy';

type Layer = 'fill' | 'outline';
/** The engine reads `xAdvance`, but its type definition leaves it out. */
type Glyph = Types.GameObjects.BitmapText.BitmapFontCharacterData & { xAdvance: number };

const fontKey = (size: number, layer: Layer): string => `counter-${size}-${layer}`;

/**
 * Draws the digits once into a texture and registers both layers as bitmap fonts. The outline is its
 * own layer because the contour of one digit would otherwise cover the digit before it. Counters of
 * one size share the texture and a new resolution redraws it, so resizing a window piles up nothing.
 */
const ensureFonts = (scene: Scene, size: number, resolution: number): void => {
  const texture = fontKey(size, 'fill');
  if (scene.cache.bitmapFont.get(texture)?.data.size === size * resolution) return;
  const font = `${size * resolution}px ${GAME_FONT_FAMILY}`;
  const outline = defaultOutline(size) * resolution;
  const drop = shadowDrop(size) * resolution;
  const pad = Math.ceil(outline / 2 + drop) + 2;

  const canvas = scene.textures.exists(texture)
    ? (scene.textures.get(texture) as Textures.CanvasTexture)
    : scene.textures.createCanvas(texture, 1, 1);
  if (!canvas) return;
  const context = canvas.getContext();
  context.font = font;
  const sample = context.measureText(HEIGHT_SAMPLE);
  const ascent = sample.actualBoundingBoxAscent;
  const lineHeight = ascent + sample.actualBoundingBoxDescent + outline;
  const cellHeight = Math.ceil(lineHeight) + pad * 2;
  const cells = [...GLYPHS].map((glyph) => {
    const advance = context.measureText(glyph).width;
    return { advance, code: glyph.charCodeAt(0), glyph, width: Math.ceil(advance) + pad * 2 };
  });
  const sheetWidth = cells.reduce((width, cell) => width + cell.width, 0);
  const sheetHeight = cellHeight * 2;
  canvas.setSize(sheetWidth, sheetHeight);

  // Resizing a canvas resets its state, but the same size again would keep the old digits.
  context.clearRect(0, 0, sheetWidth, sheetHeight);
  context.font = font;
  context.textBaseline = 'alphabetic';
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.lineWidth = outline;
  context.strokeStyle = UI_COLORS.ink;
  const baseline = pad + outline / 2 + ascent;
  for (const [row, layer] of (['fill', 'outline'] as const).entries()) {
    const chars: Record<number, Glyph> = {};
    let x = 0;
    for (const { advance, code, glyph, width } of cells) {
      const y = row * cellHeight;
      if (layer === 'fill') {
        context.fillStyle = UI_COLORS.white;
        context.fillText(glyph, x + pad, y + baseline);
      } else {
        context.fillStyle = UI_COLORS.ink;
        for (const shift of [0, drop]) {
          context.strokeText(glyph, x + pad, y + baseline + shift);
          context.fillText(glyph, x + pad, y + baseline + shift);
        }
      }
      chars[code] = {
        x,
        y,
        width,
        height: cellHeight,
        centerX: width / 2,
        centerY: cellHeight / 2,
        xOffset: outline / 2 - pad,
        yOffset: -pad,
        xAdvance: advance,
        data: {},
        kerning: {},
        u0: x / sheetWidth,
        // The engine counts texture height from the bottom.
        v0: 1 - y / sheetHeight,
        u1: (x + width) / sheetWidth,
        v1: 1 - (y + cellHeight) / sheetHeight,
      };
      x += width;
    }
    const key = fontKey(size, layer);
    scene.cache.bitmapFont.add(key, {
      data: { chars, font: key, lineHeight, retroFont: false, size: size * resolution },
      frame: null,
      texture,
    });
  }
  canvas.refresh();
};

/**
 * A number that changes many times per second. It looks like `createGameText`, but a new value only
 * rearranges ready-made digits instead of drawing and uploading a picture of the whole text.
 */
export class CounterText {
  private readonly fill: GameObjects.BitmapText;
  private readonly outline: GameObjects.BitmapText;

  constructor(
    private readonly scene: Scene,
    private readonly size: number,
    tint: number,
    depth: number,
  ) {
    ensureFonts(scene, size, 1);
    const layer = (name: Layer) =>
      scene.add.bitmapText(0, 0, fontKey(size, name), '', size).setDepth(depth);
    this.outline = layer('outline');
    this.fill = layer('fill').setTint(tint);
  }

  get x(): number {
    return this.fill.x;
  }

  /** Width on screen including the contour on both sides. */
  get displayWidth(): number {
    return this.fill.displayWidth + defaultOutline(this.size);
  }

  setOrigin(x: number, y: number): this {
    for (const layer of [this.outline, this.fill]) layer.setOrigin(x, y);
    return this;
  }

  setPosition(x: number, y: number): this {
    for (const layer of [this.outline, this.fill]) layer.setPosition(x, y);
    return this;
  }

  /** Every counter of one size has to follow, because they share their digits. */
  setResolution(resolution: number): this {
    ensureFonts(this.scene, this.size, resolution);
    this.outline.setFont(fontKey(this.size, 'outline'), this.size);
    this.fill.setFont(fontKey(this.size, 'fill'), this.size);
    return this;
  }

  setText(text: string): this {
    for (const layer of [this.outline, this.fill]) layer.setText(text);
    return this;
  }

  setTint(tint: number): this {
    this.fill.setTint(tint);
    return this;
  }

  setVisible(visible: boolean): this {
    for (const layer of [this.outline, this.fill]) layer.setVisible(visible);
    return this;
  }

  destroy(): void {
    for (const layer of [this.outline, this.fill]) layer.destroy();
  }
}
