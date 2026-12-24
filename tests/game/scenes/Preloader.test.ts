import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { DISTRICT_LOOKS } from '../../../src/entities/DistrictLooks';
import {
  ART_ATLAS_KEY,
  ART_HERO_KEY,
  ART_LOGO_KEY,
  DISTRICTS,
  districtAtlasKey,
  districtLayerKey,
  districtPavementKey,
  districtWallKey,
} from '../../../src/entities/GameArt';
import { Boot } from '../../../src/game/scenes/Boot';
import { Preloader } from '../../../src/game/scenes/Preloader';
import { ASSET_RED_MONSTER_MISSILE } from '../../../src/generated/assets';
import { GAME_FONT_KEY } from '../../../src/ui/GameTextStyle';
import { createDisplayScene, type DisplayObjectFake } from '../../support/DisplayObjectFake';

vi.mock('phaser', () => ({
  Core: { Events: { POST_RENDER: 'postrender' } },
  Loader: { Events: { PROGRESS: 'progress' } },
  Scale: { Events: { RESIZE: 'resize' } },
  Scene: class {},
  Scenes: { Events: { SHUTDOWN: 'shutdown' } },
}));

/** Records every requested file by its key. */
const createLoader = () => {
  const files = new Map<string, string>();
  const add = (file: string | { key: string; normalMap: string; url: string }, url = '') => {
    if (typeof file === 'string') files.set(file, url);
    else files.set(file.key, file.url).set(`${file.key} relief`, file.normalMap);
  };
  return {
    atlas: vi.fn(add),
    files,
    font: vi.fn(add),
    image: vi.fn(add),
    off: vi.fn(),
    on: vi.fn(),
  };
};

const createPreloaderHarness = (width = 1_040, height = 480, zoom = 1) => {
  const preloader = new Preloader();
  const display = createDisplayScene();
  const load = createLoader();
  const main = { setOrigin: vi.fn(), setZoom: vi.fn() };
  main.setOrigin.mockReturnValue(main);
  const cameras = { main, resize: vi.fn() };
  const scale = { height, off: vi.fn(), on: vi.fn(), width, zoom };
  const events = { once: vi.fn() };
  const game = { events: { once: vi.fn() }, loop: { frame: 0 } };
  const start = vi.fn();
  Object.assign(preloader, {
    ...display.scene,
    cameras,
    events,
    game,
    load,
    scale,
    scene: { start },
  });
  preloader.init();
  const [frame, fill] = display.objects.filter(({ kind }) => kind === 'rectangle');
  const emit = (source: ReturnType<typeof vi.fn>, ...args: unknown[]): void => {
    for (const [, handler] of source.mock.calls) handler(...args);
  };
  return { ...display, cameras, emit, events, fill, frame, game, load, preloader, scale, start };
};

describe('loading scenes', () => {
  it('shows only files that the boot scene has already loaded', () => {
    const load = createLoader();
    const boot = new Boot();
    Object.assign(boot, { load });
    boot.preload();
    const { objects } = createPreloaderHarness();
    const shown = objects.filter(({ kind }) => kind === 'image').map(({ texture }) => texture);
    expect(shown).toEqual([ART_HERO_KEY, ART_LOGO_KEY]);
    expect([...load.files.keys()].sort()).toEqual([...shown].sort());
  });

  it('requests the font, the rocket and all artwork from files that are shipped', () => {
    const { load, preloader } = createPreloaderHarness();
    preloader.preload();
    expect(load.files.get('red-monster-missile')).toBe(ASSET_RED_MONSTER_MISSILE.url);
    const keys = [
      GAME_FONT_KEY,
      ART_ATLAS_KEY,
      ...DISTRICTS.flatMap((district) => {
        const { ground, layers } = DISTRICT_LOOKS[district];
        const pavement = districtPavementKey(district);
        return [
          districtAtlasKey(district),
          ...layers.map((layer) => districtLayerKey(district, layer)),
          ...(ground === 'street'
            ? [pavement, `${pavement} relief`, districtWallKey(district)]
            : []),
        ];
      }),
    ];
    for (const key of keys) {
      const url = load.files.get(key);
      expect(url, key).toBeDefined();
      expect(readFileSync(`public/${url}`).byteLength, key).toBeGreaterThan(0);
    }
  });

  it('keeps the progress while the window changes', () => {
    const { cameras, emit, fill, frame, load, scale } = createPreloaderHarness();
    expect(fill?.width).toBeLessThan(10);
    emit(load.on, 0.5);
    const half = fill?.width;
    expect(half).toBeCloseTo(((frame?.width ?? 0) - 8) / 2);

    emit(scale.on, { height: 960, width: 2_400 });
    expect(cameras.resize).toHaveBeenCalledExactlyOnceWith(2_400, 960);
    expect(fill?.width).toBe(half);
  });

  it('lays out logical units while the backing buffer runs at a higher density', () => {
    const { cameras, frame } = createPreloaderHarness(2_080, 960, 0.5);
    expect(cameras.main.setZoom).toHaveBeenLastCalledWith(2);
    expect(frame?.x).toBeLessThan(1_040);
  });

  it('draws water and street once behind the loading picture before the game starts', () => {
    const { emit, game, objects, preloader, shown, start } = createPreloaderHarness();
    const picture = objects.slice();
    preloader.create();
    const [cover, ...scenery] = objects.slice(picture.length);
    expect(scenery.map(({ kind }) => kind)).toEqual(expect.arrayContaining(['shader', 'world3D']));
    for (const { depth } of scenery) expect(depth).toBeLessThan(cover?.depth ?? 0);
    for (const { depth } of picture) expect(depth).toBeGreaterThan(cover?.depth ?? 0);
    expect(start).not.toHaveBeenCalled();

    emit(game.events.once);
    expect(start).toHaveBeenCalledExactlyOnceWith('Foundation');
    const isGone = ({ destroyed, parent }: DisplayObjectFake): boolean =>
      destroyed || (parent !== null && isGone(parent));
    expect(scenery.every(isGone)).toBe(true);
    expect(shown(ART_HERO_KEY)).toHaveLength(1);
  });

  it('removes its listeners exactly once on shutdown', () => {
    const { emit, events, load, scale } = createPreloaderHarness();
    emit(events.once);
    emit(events.once);
    expect(load.off.mock.calls).toEqual(load.on.mock.calls);
    expect(scale.off.mock.calls).toEqual(scale.on.mock.calls);
  });
});
