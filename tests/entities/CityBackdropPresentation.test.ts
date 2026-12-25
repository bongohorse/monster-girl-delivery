import { describe, expect, it } from 'vitest';
import { ViewportService } from '../../src/core/ViewportService';
import { CityBackdropPresentation } from '../../src/entities/CityBackdropPresentation';
import { DISTRICT_LOOKS } from '../../src/entities/DistrictLooks';
import { resolveDistrictStretch } from '../../src/entities/DistrictPlan';
import {
  DISTRICTS,
  type District,
  type DistrictLayer,
  districtAtlasKey,
  districtLayerKey,
  districtPavementKey,
} from '../../src/entities/GameArt';
import { StreetLights } from '../../src/entities/StreetLights';
import { getStreetTop, LARGEST_SHAKE } from '../../src/game/Stage';
import { createDisplayScene } from '../support/DisplayObjectFake';

const PHONE = new ViewportService(1_040, 480).getSnapshot();
const TALL = new ViewportService(1_000, 750).getSnapshot();
const PLAYER_X = 260;
const CITY = ['oldtown', 'forest'] as const;
const BORDER = resolveDistrictStretch(0, 0, CITY).end;

const createBackdrop = (districts: ReadonlyArray<District> = CITY) => {
  const display = createDisplayScene();
  const backdrop = new CityBackdropPresentation(display.scene, districts);
  const lights = new StreetLights();
  const render = (distance: number, viewport = PHONE): void => {
    lights.begin();
    backdrop.render(distance, 0, 0, PLAYER_X, viewport, lights);
  };
  /** Screen range covered by the visible pieces of a strip. */
  const cover = (district: District, layer: DistrictLayer) => {
    const strips = display.shown(districtLayerKey(district, layer));
    return {
      left: Math.min(...strips.map(({ x }) => x)),
      right: Math.max(...strips.map(({ width, x }) => x + width)),
    };
  };
  /** Things of a district on screen, by the name of their painting. */
  const things = (district: District) =>
    display.objects.filter(
      ({ depth, key, scaleY, texture, visible, destroyed }) =>
        key === districtAtlasKey(district) &&
        visible &&
        !destroyed &&
        scaleY > 0 &&
        texture !== 'moon' &&
        depth !== 0,
    );
  return { ...display, backdrop, cover, lights, render, things };
};

describe('CityBackdropPresentation', () => {
  it.each([
    ['phone', PHONE],
    ['tablet', TALL],
  ])('fills the screen behind the street on a %s', (_name, viewport) => {
    const { cover, render, shown, things } = createBackdrop();
    render(0, viewport);
    for (const layer of DISTRICT_LOOKS.oldtown.layers) {
      expect(cover('oldtown', layer).left).toBeLessThanOrEqual(0);
      expect(cover('oldtown', layer).right).toBeGreaterThanOrEqual(viewport.width);
    }
    const pavement = shown(districtPavementKey('oldtown'))[0];
    expect(pavement?.width).toBeGreaterThan(viewport.width);
    expect(things('oldtown').length).toBeGreaterThan(1);
    expect(things('oldtown').every(({ y }) => y < getStreetTop(viewport.height))).toBe(true);
  });

  it.each(DISTRICTS)('leaves no strip uncovered in the %s while the screen shakes', (district) => {
    const { cover, objects, render, shown } = createBackdrop([district]);
    render(1_000);
    const { ground, layers } = DISTRICT_LOOKS[district];
    for (const layer of layers) {
      expect(cover(district, layer).left).toBeLessThanOrEqual(-LARGEST_SHAKE);
      expect(cover(district, layer).right).toBeGreaterThanOrEqual(PHONE.width + LARGEST_SHAKE);
    }
    const [sky] = shown(districtLayerKey(district, 'far'));
    expect(sky?.y).toBeLessThanOrEqual(-LARGEST_SHAKE);
    const kind = ground === 'water' ? 'shader' : 'world3D';
    const floor = objects.find((entry) => entry.kind === kind && entry.visible && entry.width > 1);
    const { height = 0, width = 0, x = 0, y = 0 } = floor ?? {};
    expect(x).toBeLessThanOrEqual(-LARGEST_SHAKE);
    expect(x + width).toBeGreaterThanOrEqual(PHONE.width + LARGEST_SHAKE);
    expect(y + height).toBeGreaterThanOrEqual(PHONE.height + LARGEST_SHAKE);
  });

  it('moves distant layers more slowly and jumps straight back for a retry', () => {
    const { render, shown } = createBackdrop();
    const readShifts = (distance: number) => {
      render(distance);
      return (['ceiling', 'mid', 'far'] as const).map(
        (layer) => shown(districtLayerKey('oldtown', layer))[0]?.tilePositionX ?? 0,
      );
    };
    const start = readShifts(100);
    const shifts = readShifts(130).map((shift, index) => shift - (start[index] ?? 0));
    expect(shifts.every((shift) => shift > 0)).toBe(true);
    expect([...shifts].sort((first, second) => second - first)).toEqual(shifts);
    expect(readShifts(100)).toEqual(start);
  });

  it('lets lanterns, trees and crates pass faster than the houses behind them', () => {
    const { render, things } = createBackdrop(['oldtown']);
    const speeds = new Map<string, number>();
    for (let distance = 1_000; distance < 9_000; distance += 400) {
      render(distance);
      const before = things('oldtown').map(({ texture, x }) => ({ texture, x }));
      render(distance + 10);
      const after = things('oldtown');
      before.forEach(({ texture, x }, index) => {
        const moved = x - (after[index]?.x ?? 0);
        if (after[index]?.texture === texture && moved > 0) speeds.set(texture, moved);
      });
    }
    const houses = [...speeds].filter(([name]) => name.startsWith('house'));
    const objects = [...speeds].filter(([name]) => !name.startsWith('house'));
    expect(houses.length).toBe(4);
    expect(objects.length).toBe(4);
    const slowest = Math.min(...objects.map(([, speed]) => speed));
    expect(slowest).toBeGreaterThan(Math.max(...houses.map(([, speed]) => speed)));
    expect(Math.max(...objects.map(([, speed]) => speed))).toBeLessThan(10);
  });

  it('hangs the moon in one place while the city passes', () => {
    const { objects, render } = createBackdrop();
    const readMoon = (distance: number) => {
      render(distance);
      const moon = objects.find(({ texture }) => texture === 'moon');
      return [moon?.x, moon?.y];
    };
    expect(readMoon(100)).toEqual(readMoon(4_000));
  });

  it('keeps texture coordinates small on very long runs', () => {
    const { objects, render } = createBackdrop();
    render(5_000_000);
    const strips = objects.filter(({ kind, visible }) => kind === 'tileSprite' && visible);
    expect(strips.length).toBeGreaterThan(0);
    expect(strips.every((strip) => Math.abs(strip.tilePositionX) < strip.frame.width)).toBe(true);
  });

  it('joins two districts at their border and drops the old one behind it', () => {
    const { cover, render, shown } = createBackdrop();
    const street = districtPavementKey('oldtown');
    const path = districtPavementKey('forest');

    render(BORDER - 400);
    const borderX = PLAYER_X + 400;
    // Surfaces count from the middle of the screen.
    const [old] = shown(street);
    const [next] = shown(path);
    expect((old?.x ?? 0) + (old?.width ?? 0) / 2).toBeCloseTo(borderX - PHONE.width / 2);
    expect((next?.x ?? 0) - (next?.width ?? 0) / 2).toBeCloseTo(borderX - PHONE.width / 2);
    // The new sky already fades in before the border and leaves no gap behind the old one.
    expect(cover('forest', 'far').left).toBeLessThan(borderX);
    expect(cover('forest', 'far').right).toBeGreaterThanOrEqual(PHONE.width);
    expect(cover('oldtown', 'far').right).toBeGreaterThan(borderX);

    render(BORDER + 1_000);
    expect(shown(street)).toHaveLength(0);
    expect(shown(districtLayerKey('oldtown', 'far'))).toHaveLength(0);
    expect(shown(path)[0]?.width).toBeGreaterThan(PHONE.width);
    expect(cover('forest', 'far').left).toBeLessThanOrEqual(0);
  });

  it('shows no border while the whole city is one district', () => {
    const { render, shown } = createBackdrop(['oldtown']);
    render(BORDER - 400);
    expect(shown(districtPavementKey('oldtown'))).toHaveLength(1);
    expect(shown(districtPavementKey('oldtown'))[0]?.width).toBeGreaterThan(PHONE.width);
  });

  it('replaces the pavement with water on the lake', () => {
    const { backdrop, objects, render, shown } = createBackdrop(['lake', 'bridge']);
    render(1_000);
    const isShown = (kind: string): boolean =>
      objects.some((entry) => entry.kind === kind && entry.visible && !entry.destroyed);
    expect(isShown('shader')).toBe(true);
    expect(shown(districtPavementKey('bridge'))).toHaveLength(0);
    expect(backdrop.isWaterAt(PLAYER_X)).toBe(true);

    render(BORDER - 100);
    expect(isShown('shader')).toBe(true);
    expect(shown(districtPavementKey('bridge')).length).toBeGreaterThan(0);
    expect(backdrop.isWaterAt(PLAYER_X)).toBe(true);
    expect(backdrop.isWaterAt(PLAYER_X + 200)).toBe(false);

    render(BORDER + 1_000);
    expect(isShown('shader')).toBe(false);
    expect(backdrop.isWaterAt(PLAYER_X)).toBe(false);
  });

  it('draws both halves of the gate once beside the screen before a border needs them', () => {
    const { objects, render } = createBackdrop();
    const [, ...worlds] = objects.filter(({ kind }) => kind === 'world3D');
    expect(worlds).toHaveLength(2);
    for (const world of worlds) world.drawCalls = 0;
    render(0);
    for (const { visible, width, x } of worlds) {
      expect(visible).toBe(true);
      expect(x + width).toBeLessThan(-LARGEST_SHAKE);
    }

    for (const world of worlds) world.drawCalls = 1;
    render(1);
    expect(worlds.some(({ visible }) => visible)).toBe(false);
  });

  it('lets her fly through a gate whose front pillar opens where a danger passes behind it', () => {
    const { backdrop, objects, render } = createBackdrop();
    /** Pictures of both halves of the gate, from the back to the front. */
    const readGate = (distance: number) => {
      render(distance);
      return objects
        .filter(({ kind, visible, width }) => {
          return (kind === 'world3D' || kind === 'shader') && visible && width < PHONE.width;
        })
        .filter(({ width }) => width > 1)
        .sort((first, second) => first.depth - second.depth);
    };
    expect(readGate(BORDER - 3_000)).toHaveLength(0);
    backdrop.openGate(() => {
      throw new Error('Nothing to open.');
    });

    for (const ahead of [500, 200, 0]) {
      const [back, front] = readGate(BORDER - ahead);
      // Hazards are drawn from -50 up, the courier at 0, parcels at 20, warnings at 30.
      expect(back?.depth).toBeLessThan(-52);
      expect(front?.depth).toBeGreaterThan(20);
      expect(front?.depth).toBeLessThan(30);
      const { width = 0, x = 0 } = front ?? {};
      const mine = { x: x + width / 2, y: 200 };
      const far = { x: x + width + 300, y: 200 };
      backdrop.openGate(() => [
        { from: far, radius: 40, to: far },
        { from: mine, radius: 40, to: mine },
      ]);
      const { 'uLines[0]': lines, 'uRadii[0]': radii } = front?.uniforms?.() ?? {};
      expect((lines as number[]).slice(0, 4)).toEqual([mine.x, 200, mine.x, 200]);
      expect((radii as number[]).slice(0, 2)).toEqual([40, 0]);
    }
    for (const half of readGate(BORDER)) {
      expect(half.x).toBeLessThan(PLAYER_X);
      expect(half.x + half.width).toBeGreaterThan(PLAYER_X - 40);
    }
    expect(readGate(BORDER + 1_500)).toHaveLength(0);
  });

  it('never lets the lamp of the front pillar shine over a danger', () => {
    const { backdrop, render, shown } = createBackdrop();
    render(BORDER - 200);
    const glow = () => {
      const front = shown('glow').find(({ depth }) => depth > 20);
      if (!front) throw new Error('Expected the glow of the front lamp.');
      return front;
    };
    const { x, y } = glow();
    const shine = (away: number) => {
      const mine = { x: x + away, y };
      backdrop.openGate(() => [{ from: mine, radius: 30, to: mine }]);
      return glow().alpha;
    };
    const [full, ...nearer] = [400, 70, 50, 30, 0].map(shine);
    expect(full).toBe(0.6);
    expect(nearer).toEqual([...nearer].sort((first, second) => second - first));
    expect(nearer[0]).toBeLessThan(0.6);
    expect(nearer[3]).toBe(0);
    backdrop.openGate(() => []);
    expect(glow().alpha).toBe(0.6);
  });

  it('starts a run in the chosen district', () => {
    const { backdrop, render, shown } = createBackdrop();
    render(0);
    backdrop.startIn(1);
    render(0);
    expect(shown(districtPavementKey('forest'))).toHaveLength(1);
    expect(shown(districtPavementKey('oldtown'))).toHaveLength(0);
  });

  it('releases every display object', () => {
    const { backdrop, objects, render } = createBackdrop();
    render(BORDER - 400);
    backdrop.destroy();
    expect(objects.length).toBeGreaterThan(0);
    const left = objects.filter(({ destroyed, parent }) => !destroyed && parent === null);
    expect(left).toHaveLength(0);
  });
});
