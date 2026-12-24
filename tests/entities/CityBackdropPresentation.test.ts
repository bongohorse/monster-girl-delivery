import { describe, expect, it } from 'vitest';
import { ViewportService } from '../../src/core/ViewportService';
import { CityBackdropPresentation } from '../../src/entities/CityBackdropPresentation';
import { resolveDistrictStretch } from '../../src/entities/DistrictPlan';
import {
  ART_GATE_KEY,
  DISTRICT_LAYERS,
  districtLayerKey,
  SCENERY_ATLAS_KEY,
} from '../../src/entities/GameArt';
import { getStreetTop } from '../../src/game/Stage';
import { createDisplayScene } from '../support/DisplayObjectFake';

const PHONE = new ViewportService(1_040, 480).getSnapshot();
const TALL = new ViewportService(1_000, 750).getSnapshot();
const PLAYER_X = 260;
const CITY = ['oldtown', 'metro'] as const;
const GATE = resolveDistrictStretch(0, 0, CITY).end;

const createBackdrop = () => {
  const display = createDisplayScene();
  return { ...display, backdrop: new CityBackdropPresentation(display.scene, CITY) };
};

describe('CityBackdropPresentation', () => {
  it.each([
    ['phone', PHONE],
    ['tablet', TALL],
  ])('stands the city on the street that hazards and player share on a %s', (_name, viewport) => {
    const { backdrop, shown } = createBackdrop();
    backdrop.render(0, 0, PLAYER_X, viewport);

    expect(shown(districtLayerKey('oldtown', 'floor'))[0]?.y).toBe(getStreetTop(viewport.height));
    for (const layer of DISTRICT_LAYERS) {
      const strip = shown(districtLayerKey('oldtown', layer))[0];
      expect(strip?.x).toBeLessThanOrEqual(0);
      expect((strip?.x ?? 0) + (strip?.width ?? 0)).toBeGreaterThanOrEqual(viewport.width);
    }
  });

  it('moves the street with the run and distant layers more slowly', () => {
    const { backdrop, shown } = createBackdrop();
    const readShifts = (distance: number) => {
      backdrop.render(distance, 0, PLAYER_X, PHONE);
      return (['floor', 'near', 'mid', 'far'] as const).map(
        (layer) => shown(districtLayerKey('oldtown', layer))[0]?.tilePositionX ?? 0,
      );
    };
    const start = readShifts(100);
    const shifts = readShifts(130).map((shift, index) => shift - (start[index] ?? 0));
    expect(shifts.every((shift) => shift > 0)).toBe(true);
    expect([...shifts].sort((first, second) => second - first)).toEqual(shifts);
    // Presentation keeps no progress of its own, so a retry jumps straight back.
    expect(readShifts(100)).toEqual(start);
  });

  it('hangs the moon in one place while the city passes', () => {
    const { backdrop, objects } = createBackdrop();
    const readMoon = (distance: number) => {
      backdrop.render(distance, 0, PLAYER_X, PHONE);
      const moon = objects.find(({ frame }) => frame.name === 'moon');
      return [moon?.x, moon?.y];
    };
    expect(readMoon(100)).toEqual(readMoon(4_000));
  });

  it('keeps texture coordinates small on very long runs', () => {
    const { backdrop, objects } = createBackdrop();
    backdrop.render(5_000_000, 0, PLAYER_X, PHONE);
    const strips = objects.filter(({ kind, visible }) => kind === 'tileSprite' && visible);
    expect(strips.length).toBeGreaterThan(0);
    expect(strips.every((strip) => Math.abs(strip.tilePositionX) < strip.frame.width)).toBe(true);
  });

  it('meets the next district exactly at the gate and drops the old one behind it', () => {
    const { backdrop, shown } = createBackdrop();
    const street = districtLayerKey('oldtown', 'floor');
    const platform = districtLayerKey('metro', 'floor');

    backdrop.render(GATE - 400, 0, PLAYER_X, PHONE);
    const gateX = PLAYER_X + 400;
    expect(shown(ART_GATE_KEY)[0]?.x).toBe(gateX);
    const left = shown(street)[0];
    expect((left?.x ?? 0) + (left?.width ?? 0)).toBe(gateX);
    expect(shown(platform)[0]?.x).toBe(gateX);

    backdrop.render(GATE + 1_000, 0, PLAYER_X, PHONE);
    expect(shown(street)).toHaveLength(0);
    expect(shown(platform)[0]?.x).toBeLessThanOrEqual(0);
  });

  it('shows no gate while the whole city is one district', () => {
    const { scene, shown } = createDisplayScene();
    const backdrop = new CityBackdropPresentation(scene, ['oldtown']);
    backdrop.render(GATE - 400, 0, PLAYER_X, PHONE);
    expect(shown(ART_GATE_KEY)).toHaveLength(0);
    const street = shown(districtLayerKey('oldtown', 'floor'))[0];
    expect((street?.x ?? 0) + (street?.width ?? 0)).toBeGreaterThanOrEqual(PHONE.width);
  });

  it('stands painted houses on the street that slide more slowly than the run', () => {
    const { backdrop, objects } = createBackdrop();
    const readHouses = (distance: number) => {
      backdrop.render(distance, 0, PLAYER_X, PHONE);
      return objects
        .filter(({ frame }) => frame.name !== 'moon')
        .filter(({ key, visible }) => key === SCENERY_ATLAS_KEY && visible)
        .map(({ texture, x, y }) => ({ texture, x, y }));
    };
    const before = readHouses(1_000);
    expect(before.length).toBeGreaterThan(2);
    expect(before.every(({ y }) => y >= getStreetTop(PHONE.height))).toBe(true);
    const after = readHouses(1_010);
    const shift = (before[1]?.x ?? 0) - (after[1]?.x ?? 0);
    expect(after[1]?.texture).toBe(before[1]?.texture);
    expect(shift).toBeGreaterThan(0);
    expect(shift).toBeLessThan(10);
  });

  it('starts the next run in another district', () => {
    const { backdrop, shown } = createBackdrop();
    backdrop.startNextRun();
    backdrop.render(0, 0, PLAYER_X, PHONE);
    expect(shown(districtLayerKey('metro', 'floor'))).toHaveLength(1);
  });

  it('releases every display object', () => {
    const { backdrop, objects } = createBackdrop();
    backdrop.destroy();
    expect(objects.length).toBeGreaterThan(0);
    expect(objects.every((entry) => entry.destroyed)).toBe(true);
  });
});
