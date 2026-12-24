import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DISTRICT_LOOKS, getGroundScale } from '../../src/entities/DistrictLooks';
import { DISTRICTS, SCENERY_ATLAS_SCALE } from '../../src/entities/GameArt';
import { planBuildingRow } from '../../src/entities/StreetPlan';

const LENGTH = 15_000;
const rows = DISTRICTS.flatMap((district) => {
  const { buildings, furniture, ground } = DISTRICT_LOOKS[district];
  const scaleAt = (rise: number): number => getGroundScale(ground, rise);
  return [
    { name: `${district} buildings`, plan: buildings, scaleAt },
    { name: `${district} furniture`, plan: furniture, scaleAt },
  ].filter(({ plan }) => plan.kinds.length > 0);
});

describe('building row', () => {
  it.each(rows)('keeps everything on its own ground and never beside its twin: $name', (row) => {
    const { buildings, length } = planBuildingRow(row.plan, 5, LENGTH, row.scaleAt);
    const edges = buildings.map(({ kind, size, x }) => {
      const half = (kind.width * size) / row.scaleAt(kind.rise) / 2;
      return { frame: kind.frame, left: x - half, right: x + half };
    });
    expect(edges.length).toBeGreaterThan(5);
    edges.forEach(({ frame, right }, index) => {
      const next = edges[index + 1];
      expect(right).toBeLessThanOrEqual((next?.left ?? length) + 0.001);
      expect(next?.frame).not.toBe(frame);
    });
    expect(new Set(edges.map(({ frame }) => frame))).toEqual(
      new Set(row.plan.kinds.map(({ frame }) => frame)),
    );
  });

  it('opens the view between groups of houses', () => {
    const { buildings: plan } = DISTRICT_LOOKS.oldtown;
    const scaleAt = (rise: number): number => getGroundScale('street', rise);
    const { buildings } = planBuildingRow(plan, 5, LENGTH, scaleAt);
    const groups: number[] = [1];
    buildings.slice(1).forEach(({ kind, size, x }, index) => {
      const before = buildings[index];
      if (!before) return;
      const reach = (kind.width * size + before.kind.width * before.size) / 2;
      const gap = x - before.x - reach / scaleAt(kind.rise);
      if (gap >= plan.open[0]) groups.push(1);
      else groups[groups.length - 1] = (groups[groups.length - 1] ?? 0) + 1;
    });
    // The last group may be cut short by the end of the row.
    expect(groups.length).toBeGreaterThan(5);
    expect(Math.max(...groups)).toBeLessThanOrEqual(plan.group[1]);
    expect(Math.min(...groups.slice(0, -1))).toBeGreaterThanOrEqual(plan.group[0]);
  });

  it('builds the same street from the same seed and another one from the next', () => {
    const { buildings: plan, ground } = DISTRICT_LOOKS.forest;
    const build = (seed: number) =>
      planBuildingRow(plan, seed, LENGTH, (rise) => getGroundScale(ground, rise));
    expect(build(5)).toEqual(build(5));
    expect(build(36)).not.toEqual(build(5));
  });

  it.each(DISTRICTS)('plans %s with the size its paintings really have', (district) => {
    const { frames } = JSON.parse(
      readFileSync(`public/assets/art/${district}/scenery.json`, 'utf8'),
    ) as { frames: Record<string, { frame: { h: number; w: number } }> };
    const { buildings, furniture } = DISTRICT_LOOKS[district];
    for (const { frame, height, width } of [...buildings.kinds, ...furniture.kinds]) {
      const drawn = frames[frame]?.frame;
      expect(Math.abs((drawn?.w ?? 0) / SCENERY_ATLAS_SCALE - width), frame).toBeLessThan(6);
      expect(Math.abs((drawn?.h ?? 0) / SCENERY_ATLAS_SCALE - height), frame).toBeLessThan(6);
    }
  });
});
