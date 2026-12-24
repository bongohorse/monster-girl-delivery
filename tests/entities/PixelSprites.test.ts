import { describe, expect, it } from 'vitest';
import {
  CUSTOMER_VARIANTS,
  customerTextureKey,
  getPixelSpriteColor,
  PIXEL_SPRITE_KEYS,
  readPixelSprite,
  scalePixelRowsTwice,
} from '../../src/entities/PixelSprites';

describe('text-authored pixel sprites', () => {
  it.each(PIXEL_SPRITE_KEYS)('%s is rectangular and uses only palette symbols', (key) => {
    const rows = readPixelSprite(key);
    expect(new Set(rows.map((row) => row.length)).size).toBe(1);
    for (const symbol of new Set(rows.join('').replace(/\./g, ''))) {
      expect(getPixelSpriteColor(symbol), `${key}: ${symbol}`).not.toBeNull();
    }
  });

  it('has artwork for every customer the route can request', () => {
    for (let delivery = 0; delivery < CUSTOMER_VARIANTS * 2; delivery += 1) {
      expect(PIXEL_SPRITE_KEYS).toContain(customerTextureKey(delivery));
    }
  });

  it('doubles sprites with rounded corners and without inventing symbols', () => {
    expect(scalePixelRowsTwice(['##', '##'])).toEqual(['.##.', '####', '####', '.##.']);
    const diagonal = scalePixelRowsTwice(['#.', '.#']);
    expect(diagonal).toHaveLength(4);
    expect(diagonal.every((row) => /^[#.]{4}$/.test(row))).toBe(true);
  });
});
