import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SCENERY_ATLAS_SCALE } from '../../src/entities/GameArt';
import { OLD_TOWN_BUILDINGS, planBuildingRow } from '../../src/entities/StreetPlan';

describe('building row', () => {
  const { buildings, length } = planBuildingRow(OLD_TOWN_BUILDINGS, 5);

  it('never puts twins next to each other, not even where the row repeats', () => {
    buildings.forEach(({ frame }, index) => {
      expect(frame).not.toBe(buildings[(index + 1) % buildings.length]?.frame);
    });
    expect(new Set(buildings.map(({ frame }) => frame)).size).toBe(OLD_TOWN_BUILDINGS.length);
  });

  it('keeps every house on its own ground', () => {
    buildings.forEach(({ halfWidth, x }, index) => {
      const next = buildings[index + 1];
      const nextLeft = next ? next.x - next.halfWidth : length;
      expect(x + halfWidth).toBeLessThanOrEqual(nextLeft);
    });
  });

  it('plans with the width the houses really have in the atlas', () => {
    const { frames } = JSON.parse(readFileSync('public/assets/art/scenery.json', 'utf8')) as {
      frames: Record<string, { frame: { w: number } }>;
    };
    for (const { frame, width } of OLD_TOWN_BUILDINGS) {
      const drawn = (frames[frame]?.frame.w ?? 0) / SCENERY_ATLAS_SCALE;
      expect(Math.abs(drawn - width), frame).toBeLessThan(6);
    }
  });
});
