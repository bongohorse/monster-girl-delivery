import { describe, expect, it, vi } from 'vitest';
import { Preloader } from '../../../src/game/scenes/Preloader';
import { ASSET_MOLTEN_SPIKE_TRIAL, ASSET_RED_MONSTER_MISSILE } from '../../../src/generated/assets';
import { GAME_FONT_KEY } from '../../../src/ui/GameTextStyle';

vi.mock('phaser', () => ({
  Loader: { Events: { PROGRESS: 'progress' } },
  Scale: { Events: { RESIZE: 'resize' } },
  Scene: class {},
  Scenes: { Events: { SHUTDOWN: 'shutdown' } },
  Textures: { FilterMode: { NEAREST: 1 } },
}));

const createResizableObject = () => {
  const gameObject = {
    setDisplaySize: vi.fn(),
    setOrigin: vi.fn(),
    setPosition: vi.fn(),
    setSize: vi.fn(),
    setStrokeStyle: vi.fn(),
  };
  gameObject.setDisplaySize.mockReturnValue(gameObject);
  gameObject.setOrigin.mockReturnValue(gameObject);
  gameObject.setPosition.mockReturnValue(gameObject);
  gameObject.setSize.mockReturnValue(gameObject);
  gameObject.setStrokeStyle.mockReturnValue(gameObject);
  return gameObject;
};

const createPreloaderHarness = (
  initialScale: Readonly<{ width: number; height: number; zoom: number }> = {
    width: 390,
    height: 844,
    zoom: 1,
  },
) => {
  const preloader = new Preloader();
  const background = createResizableObject();
  const frame = createResizableObject();
  const fill = createResizableObject();
  const addImage = vi.fn(() => background);
  const addRectangle = vi.fn().mockReturnValueOnce(frame).mockReturnValueOnce(fill);
  const loadOn = vi.fn();
  const loadOff = vi.fn();
  const loadFont = vi.fn();
  const loadImage = vi.fn();
  const scaleOn = vi.fn();
  const scaleOff = vi.fn();
  const sceneOnce = vi.fn();
  const cameraResize = vi.fn();
  const cameraSetZoom = vi.fn();
  const cameraMain = { setOrigin: vi.fn(), setZoom: cameraSetZoom };
  cameraMain.setOrigin.mockReturnValue(cameraMain);
  const scale = {
    width: initialScale.width,
    height: initialScale.height,
    zoom: initialScale.zoom,
    on: scaleOn,
    off: scaleOff,
  };

  Reflect.set(preloader, 'add', { image: addImage, rectangle: addRectangle });
  Reflect.set(preloader, 'load', {
    on: loadOn,
    off: loadOff,
    font: loadFont,
    image: loadImage,
  });
  Reflect.set(preloader, 'scale', scale);
  Reflect.set(preloader, 'events', { once: sceneOnce });
  Reflect.set(preloader, 'cameras', {
    main: cameraMain,
    resize: cameraResize,
  });
  Reflect.set(preloader, 'scene', { start: vi.fn() });

  preloader.init();

  return {
    addImage,
    addRectangle,
    background,
    cameraResize,
    cameraSetOrigin: cameraMain.setOrigin,
    cameraSetZoom,
    fill,
    frame,
    loadOff,
    loadFont,
    loadImage,
    loadOn,
    preloader,
    scale,
    scaleOff,
    scaleOn,
    sceneOnce,
  };
};

const getHandler = (preloader: Preloader, name: string): ((...args: unknown[]) => void) => {
  const handler: unknown = Reflect.get(preloader, name);
  expect(handler).toBeTypeOf('function');
  if (typeof handler !== 'function') {
    throw new TypeError(`Preloader ${name} is unavailable.`);
  }
  return handler as (...args: unknown[]) => void;
};

describe('Preloader scene responsive layout', () => {
  it('preloads the game font, live hazard textures and all three provisional player poses', () => {
    const { loadFont, loadImage, preloader } = createPreloaderHarness();
    preloader.preload();
    expect(loadFont).toHaveBeenCalledExactlyOnceWith(
      GAME_FONT_KEY,
      'assets/fonts/jersey-15-latin-400.woff2',
      'woff2',
    );
    expect(loadImage).toHaveBeenCalledTimes(5);
    expect(loadImage).toHaveBeenNthCalledWith(
      1,
      'molten-spike-trial',
      ASSET_MOLTEN_SPIKE_TRIAL.url,
    );
    expect(loadImage).toHaveBeenNthCalledWith(
      2,
      'red-monster-missile',
      ASSET_RED_MONSTER_MISSILE.url,
    );
    expect(loadImage).toHaveBeenCalledWith(
      'art-gate-pose-a-concept',
      'assets/art-gate/pose-a-concept-preview.png',
    );
    expect(loadImage).toHaveBeenCalledWith(
      'art-gate-pose-b-ascent',
      'assets/art-gate/pose-b-concept-preview.png',
    );
    expect(loadImage).toHaveBeenCalledWith(
      'art-gate-pose-c-descent',
      'assets/art-gate/pose-c-concept-preview.png',
    );
  });
  it('creates the loading presentation and registers one listener per event', () => {
    const { addImage, addRectangle, cameraSetZoom, loadOn, preloader, scaleOn, sceneOnce } =
      createPreloaderHarness();
    const handleProgress = getHandler(preloader, 'handleProgress');
    const handleResize = getHandler(preloader, 'handleResize');
    const handleShutdown = getHandler(preloader, 'handleShutdown');

    expect(addImage).toHaveBeenCalledWith(195, 422, 'background');
    expect(addRectangle).toHaveBeenNthCalledWith(1, 195, 422, 334, 32);
    expect(addRectangle).toHaveBeenNthCalledWith(2, 32, 422, 4, 28, 0xffffff);
    expect(cameraSetZoom).toHaveBeenCalledExactlyOnceWith(1);
    expect(loadOn).toHaveBeenCalledOnce();
    expect(loadOn).toHaveBeenCalledWith('progress', handleProgress);
    expect(scaleOn).toHaveBeenCalledOnce();
    expect(scaleOn).toHaveBeenCalledWith('resize', handleResize);
    expect(sceneOnce).toHaveBeenCalledOnce();
    expect(sceneOnce).toHaveBeenCalledWith('shutdown', handleShutdown);
  });

  it('preserves progress while relaying out repeated resize events', () => {
    const { background, cameraResize, fill, frame, preloader, scaleOn } = createPreloaderHarness();
    const handleProgress = getHandler(preloader, 'handleProgress');
    const handleResize = getHandler(preloader, 'handleResize');

    handleProgress(0.5);
    handleResize({ width: 844, height: 390 });
    handleResize({ width: 320, height: 568 });

    expect(cameraResize).toHaveBeenCalledTimes(2);
    expect(cameraResize).toHaveBeenNthCalledWith(1, 844, 390);
    expect(cameraResize).toHaveBeenLastCalledWith(320, 568);
    expect(background.setPosition).toHaveBeenLastCalledWith(160, 284);
    expect(background.setDisplaySize).toHaveBeenLastCalledWith(320, 568);
    expect(frame.setPosition).toHaveBeenLastCalledWith(160, 284);
    expect(frame.setSize).toHaveBeenLastCalledWith(264, 32);
    expect(fill.setPosition).toHaveBeenLastCalledWith(32, 284);
    expect(fill.setSize).toHaveBeenLastCalledWith(128, 28);
    expect(Reflect.get(preloader, 'loadProgress')).toBe(0.5);
    expect(scaleOn).toHaveBeenCalledOnce();
  });

  it('keeps layout in CSS pixels while the backing buffer runs at 2x', () => {
    const { background, cameraResize, cameraSetOrigin, cameraSetZoom, frame, preloader } =
      createPreloaderHarness({
        width: 780,
        height: 1688,
        zoom: 0.5,
      });
    const handleResize = getHandler(preloader, 'handleResize');

    expect(cameraSetOrigin).toHaveBeenCalledExactlyOnceWith(0, 0);
    expect(cameraSetZoom).toHaveBeenCalledExactlyOnceWith(2);
    expect(background.setDisplaySize).toHaveBeenLastCalledWith(390, 844);

    handleResize({ width: 1688, height: 780 });

    expect(cameraResize).toHaveBeenLastCalledWith(1688, 780);
    expect(cameraSetOrigin).toHaveBeenLastCalledWith(0, 0);
    expect(cameraSetZoom).toHaveBeenLastCalledWith(2);
    expect(background.setDisplaySize).toHaveBeenLastCalledWith(844, 390);
    expect(frame.setPosition).toHaveBeenLastCalledWith(422, 195);
  });

  it('removes external listeners exactly once on shutdown', () => {
    const { loadOff, preloader, scaleOff } = createPreloaderHarness();
    const handleProgress = getHandler(preloader, 'handleProgress');
    const handleResize = getHandler(preloader, 'handleResize');
    const handleShutdown = getHandler(preloader, 'handleShutdown');

    handleShutdown();
    handleShutdown();

    expect(loadOff).toHaveBeenCalledOnce();
    expect(loadOff).toHaveBeenCalledWith('progress', handleProgress);
    expect(scaleOff).toHaveBeenCalledOnce();
    expect(scaleOff).toHaveBeenCalledWith('resize', handleResize);
    expect(Reflect.get(preloader, 'background')).toBeUndefined();
    expect(Reflect.get(preloader, 'loadingBarFrame')).toBeUndefined();
    expect(Reflect.get(preloader, 'loadingBarFill')).toBeUndefined();
  });
});
