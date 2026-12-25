import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Time } from 'phaser';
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
import { PICTURE_SHOWN, Preloader } from '../../../src/game/scenes/Preloader';
import { ASSET_RED_MONSTER_MISSILE } from '../../../src/generated/assets';
import { GAME_TEXT } from '../../../src/ui/GameText';
import { GAME_FONT_KEY } from '../../../src/ui/GameTextStyle';
import { createDisplayScene, type DisplayObjectFake } from '../../support/DisplayObjectFake';

vi.mock('phaser', () => ({
  Core: { Events: { POST_RENDER: 'postrender' } },
  Input: { Events: { POINTER_DOWN: 'pointerdown' } },
  Loader: {
    Events: { FILE_LOAD_ERROR: 'loaderror', FILE_PROGRESS: 'fileprogress', PROGRESS: 'progress' },
  },
  Scale: { Events: { RESIZE: 'resize' } },
  Scene: class {},
  Scenes: { Events: { SHUTDOWN: 'shutdown' } },
}));

const Clock = createRequire(import.meta.url)('../../../node_modules/phaser/src/time/Clock.js') as {
  new (scene: { sys: { events: EventEmitter } }): Time.Clock;
};

/** Records every requested file by its key and, like the engine, skips pictures it already has. */
const createLoader = (textures: ReadonlySet<string> = new Set()) => {
  const files = new Map<string, string>();
  const list = new Set<{ key: string; type: string }>();
  const add =
    (type: string) =>
    (file: string | { key: string; normalMap: string; url: string }, url = '') => {
      const key = typeof file === 'string' ? file : file.key;
      if (type === 'image' && textures.has(key)) return;
      list.add({ key, type });
      if (typeof file === 'string') files.set(file, url);
      else files.set(file.key, file.url).set(`${file.key} relief`, file.normalMap);
    };
  return {
    atlas: vi.fn(add('image')),
    files,
    font: vi.fn(add('font')),
    image: vi.fn(add('image')),
    inflight: new Set<{ xhrLoader: { abort: () => void } }>(),
    list,
    off: vi.fn(),
    on: vi.fn(),
    queue: new Set<{ onProcessError: () => void }>(),
  };
};

const TITLE_ART = [ART_HERO_KEY, ART_LOGO_KEY];

const createPreloaderHarness = (
  width = 1_040,
  height = 480,
  zoom = 1,
  textures = new Set<string>(TITLE_ART),
) => {
  const preloader = new Preloader();
  const display = createDisplayScene();
  const load = createLoader(textures);
  const main = { setOrigin: vi.fn(), setZoom: vi.fn() };
  main.setOrigin.mockReturnValue(main);
  const cameras = { main, resize: vi.fn() };
  const scale = { height, off: vi.fn(), on: vi.fn(), width, zoom };
  const events = { once: vi.fn() };
  const game = { events: { emit: vi.fn(), once: vi.fn() }, loop: { frame: 0 } };
  const input = { keyboard: { once: vi.fn() }, once: vi.fn() };
  const start = vi.fn();
  const restart = vi.fn();
  const time = new Clock({ sys: { events: new EventEmitter() } });
  Object.assign(preloader, {
    ...display.scene,
    cameras,
    events,
    game,
    input,
    load,
    scale,
    scene: { restart, start },
    textures: {
      ...(Reflect.get(display.scene, 'textures') as object),
      exists: (key: string) => textures.has(key),
    },
    time,
  });
  preloader.init();
  const [frame, fill] = display.objects.filter(({ kind }) => kind === 'rectangle');
  const emit = (source: ReturnType<typeof vi.fn>, ...args: unknown[]): void => {
    for (const [, handler] of source.mock.calls) handler(...args);
  };
  /** Everything that was requested arrives, apart from the files with these keys. */
  const finishLoading = (...failed: ReadonlyArray<string>): void => {
    preloader.preload();
    for (const { key, type } of load.list) {
      if (type === 'image' && !failed.includes(key)) textures.add(key);
    }
    load.list.clear();
    preloader.create();
  };
  /** Lets this much time pass, with 20 frames a second. */
  const wait = (seconds: number): void => {
    for (let frame = 0; frame < seconds * 20; frame += 1) {
      time.preUpdate();
      time.update(time.now + 50, 50);
    }
  };
  return {
    ...display,
    cameras,
    emit,
    events,
    fill,
    finishLoading,
    frame,
    game,
    input,
    load,
    preloader,
    restart,
    scale,
    start,
    textures,
    wait,
  };
};

describe('loading scenes', () => {
  it('shows only files that the boot scene has already loaded', () => {
    const load = createLoader();
    const boot = new Boot();
    Object.assign(boot, { load, textures: { exists: () => false } });
    boot.preload();
    const { objects } = createPreloaderHarness();
    const shown = objects.filter(({ kind }) => kind === 'image').map(({ texture }) => texture);
    expect(shown).toEqual(TITLE_ART);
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
    load.on.mock.calls.find(([event]) => event === 'progress')?.[1](0.5);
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
    const { emit, finishLoading, game, objects, shown, start } = createPreloaderHarness();
    const picture = objects.slice();
    finishLoading();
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

  it('waits for a tap instead of starting without a picture, then asks only for what is missing', () => {
    const {
      emit,
      fill,
      finishLoading,
      game,
      input,
      load,
      objects,
      preloader,
      restart,
      start,
      texts,
    } = createPreloaderHarness();
    const before = objects.length;
    finishLoading(ART_ATLAS_KEY);
    emit(game.events.once);
    expect(start).not.toHaveBeenCalled();
    expect(texts()).toEqual([GAME_TEXT.retry]);
    expect(objects).toHaveLength(before + 1);
    expect(fill?.visible).toBe(false);
    expect(restart).not.toHaveBeenCalled();
    emit(input.once);
    expect(restart).toHaveBeenCalledOnce();

    load.files.clear();
    preloader.init();
    preloader.preload();
    expect([...load.files.keys()].sort()).toEqual([ART_ATLAS_KEY, GAME_FONT_KEY].sort());
  });

  it('reports its picture only once it is drawn, or once it has to ask for a retry', () => {
    const complete = createPreloaderHarness();
    expect(complete.game.events.emit).not.toHaveBeenCalled();
    complete.emit(complete.game.events.once);
    expect(complete.game.events.emit).toHaveBeenCalledExactlyOnceWith(PICTURE_SHOWN);

    const offline = createPreloaderHarness(1_040, 480, 1, new Set());
    offline.emit(offline.game.events.once);
    expect(offline.objects.filter(({ kind }) => kind === 'image')).toHaveLength(0);
    expect(offline.game.events.emit).not.toHaveBeenCalled();
    offline.finishLoading(ART_HERO_KEY, ART_LOGO_KEY);
    offline.emit(offline.game.events.once);
    expect(offline.texts()).toEqual([GAME_TEXT.retry]);
    expect(offline.game.events.emit).toHaveBeenCalledExactlyOnceWith(PICTURE_SHOWN);
  });

  it('reports its picture when hero and logo arrive only at the second attempt', () => {
    const { finishLoading, game, preloader, start } = createPreloaderHarness(
      1_040,
      480,
      1,
      new Set(),
    );
    finishLoading();
    expect(Reflect.get(preloader, 'retryText')).toBeUndefined();
    for (const [, drawn] of game.events.once.mock.calls) drawn();
    expect(game.events.emit).toHaveBeenCalledWith(PICTURE_SHOWN);
    expect(start).toHaveBeenCalledWith('Foundation');
  });

  it('offers the retry at once instead of waiting until every other file has failed, too', () => {
    const { load, preloader, texts } = createPreloaderHarness();
    preloader.preload();
    expect(load.list.size).toBeGreaterThan(10);
    load.on.mock.calls.find(([event]) => event === 'loaderror')?.[1]();
    expect(load.list.size).toBe(0);
    preloader.create();
    expect(texts()).toEqual([GAME_TEXT.retry]);
  });

  it('gives up on downloads that hang, but never on a line that still moves', () => {
    const { load, preloader, wait } = createPreloaderHarness();
    preloader.preload();
    const abort = vi.fn();
    const onProcessError = vi.fn();
    load.inflight.add({ xhrLoader: { abort } }).add({ xhrLoader: { abort } });
    load.queue.add({ onProcessError });
    const hear = (event: string, ...args: unknown[]) =>
      load.on.mock.calls.find(([name]) => name === event)?.[1](...args);
    for (let piece = 0; piece < 20; piece += 1) {
      wait(20);
      hear('fileprogress', {}, piece / 20);
    }
    wait(20);
    hear('progress', 0.5);
    wait(20);
    expect(abort).not.toHaveBeenCalled();
    expect(onProcessError).not.toHaveBeenCalled();

    wait(15);
    expect(abort).toHaveBeenCalledTimes(2);
    expect(onProcessError).toHaveBeenCalledOnce();
  });

  it('removes its listeners exactly once on shutdown', () => {
    const { emit, events, load, scale } = createPreloaderHarness();
    emit(events.once);
    emit(events.once);
    expect(load.off.mock.calls).toEqual(load.on.mock.calls);
    expect(scale.off.mock.calls).toEqual(scale.on.mock.calls);
  });
});
