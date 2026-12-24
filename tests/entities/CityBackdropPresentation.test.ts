import { describe, expect, it, vi } from 'vitest';
import { ViewportService } from '../../src/core/ViewportService';
import { CityBackdropPresentation } from '../../src/entities/CityBackdropPresentation';
import {
  BACKDROP_LAYER_SIZES,
  BACKDROP_PIXEL_SIZE,
  BACKDROP_SKY_KEY,
} from '../../src/entities/CityBackdropTextures';
import { getStreetTopY } from '../../src/game/CityBackdropLayout';
import { createDisplayScene } from '../support/DisplayObjectFake';

vi.mock('phaser', () => ({ Textures: { FilterMode: { NEAREST: 1 } } }));

const PHONE = new ViewportService(844, 390).getSnapshot();
const TALL = new ViewportService(1_024, 768).getSnapshot();

describe('CityBackdropPresentation', () => {
  it.each([
    ['phone', PHONE],
    ['tablet', TALL],
  ])('stands the city on the street that hazards and player share on a %s', (_name, viewport) => {
    const { scene, shown } = createDisplayScene();
    new CityBackdropPresentation(scene).render(0, viewport);

    const streetTop = getStreetTopY(viewport);
    const street = shown('mgd-street')[0];
    expect(street?.y).toBe(streetTop);
    expect((street?.y ?? 0) + (street?.height ?? 0)).toBeGreaterThanOrEqual(viewport.height);
    for (const key of ['mgd-city-far', 'mgd-city-middle', 'mgd-city-near']) {
      const layer = shown(key)[0];
      expect((layer?.y ?? 0) + (layer?.height ?? 0)).toBe(streetTop);
      expect(layer?.width).toBe(viewport.width);
    }
    expect(shown(BACKDROP_SKY_KEY)[0]).toMatchObject({
      height: viewport.height,
      width: viewport.width,
    });
  });

  it('moves the street with the run and distant layers more slowly', () => {
    const { scene, shown } = createDisplayScene();
    const presentation = new CityBackdropPresentation(scene);
    presentation.render(30, PHONE);

    const shift = (key: string) => (shown(key)[0]?.tilePositionX ?? 0) * BACKDROP_PIXEL_SIZE;
    expect(shift('mgd-street')).toBeCloseTo(30);
    expect(shift('mgd-city-near')).toBeLessThan(shift('mgd-street'));
    expect(shift('mgd-city-middle')).toBeLessThan(shift('mgd-city-near'));
    expect(shift('mgd-city-far')).toBeLessThan(shift('mgd-city-middle'));

    // Presentation keeps no progress of its own, so a retry jumps straight back.
    presentation.render(0, PHONE);
    expect(shift('mgd-street')).toBe(0);
  });

  it('keeps texture coordinates small on very long runs', () => {
    const { scene, shown } = createDisplayScene();
    new CityBackdropPresentation(scene).render(5_000_000, PHONE);
    expect(shown('mgd-street')[0]?.tilePositionX).toBeLessThan(
      BACKDROP_LAYER_SIZES['mgd-street'].width,
    );
  });

  it('changes the light per tier but leaves the street readable', () => {
    const { scene, shown } = createDisplayScene();
    const presentation = new CityBackdropPresentation(scene);
    presentation.setTier(3);
    expect(shown(BACKDROP_SKY_KEY)[0]?.tint).not.toBe(0xffffff);
    expect(shown('mgd-street')[0]?.tint).toBe(0xffffff);
    presentation.setTier(99);
    presentation.setTier(0);
    expect(shown(BACKDROP_SKY_KEY)[0]?.tint).toBe(0xffffff);
  });

  it('releases every display object', () => {
    const { objects, scene } = createDisplayScene();
    new CityBackdropPresentation(scene).destroy();
    expect(objects.length).toBeGreaterThan(0);
    expect(objects.every((entry) => entry.destroyed)).toBe(true);
  });
});
