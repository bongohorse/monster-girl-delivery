import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SCENERY_ATLAS_SCALE } from '../../src/entities/GameArt';
import {
  FURNITURE_SPACING,
  OLD_TOWN_BUILDINGS,
  OLD_TOWN_FURNITURE,
  planBuildingRow,
} from '../../src/entities/StreetPlan';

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

  it('leaves most of every house visible behind the furniture', () => {
    const row = planBuildingRow(OLD_TOWN_FURNITURE, 9, FURNITURE_SPACING);
    const covered = row.buildings.reduce((sum, { halfWidth }) => sum + halfWidth * 2, 0);
    expect(covered / row.length).toBeLessThan(0.35);
  });

  it('plans with the width the paintings really have in the atlas', () => {
    const { frames } = JSON.parse(readFileSync('public/assets/art/scenery.json', 'utf8')) as {
      frames: Record<string, { frame: { w: number } }>;
    };
    for (const { frame, width } of [...OLD_TOWN_BUILDINGS, ...OLD_TOWN_FURNITURE]) {
      const drawn = (frames[frame]?.frame.w ?? 0) / SCENERY_ATLAS_SCALE;
      expect(Math.abs(drawn - width), frame).toBeLessThan(6);
    }
  });
});
