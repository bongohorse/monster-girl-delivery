import type { Scene } from 'phaser';

export interface DisplayObjectFake {
  alpha: number;
  angle: number;
  destroyed: boolean;
  displayWidth: number;
  depth: number;
  displayHeight: number;
  readonly frame: Readonly<{ height: number; name: string; width: number }>;
  readonly key: string;
  readonly kind:
    | 'container'
    | 'graphics'
    | 'image'
    | 'nineslice'
    | 'particles'
    | 'rectangle'
    | 'text'
    | 'tileSprite'
    | 'zone';
  /** Container this object was placed in, which also decides whether it is on screen. */
  parent: DisplayObjectFake | null;
  rotation: number;
  scaleX: number;
  scaleY: number;
  text: string;
  /** Atlas frame if the object shows one, otherwise the texture key. */
  texture: string;
  tint: number;
  tilePositionX: number;
  visible: boolean;
  width: number;
  height: number;
  x: number;
  y: number;
}

const TEXTURE_SIZE = 512;

const isOnScreen = (entry: Readonly<DisplayObjectFake>): boolean =>
  entry.visible && !entry.destroyed && (entry.parent === null || isOnScreen(entry.parent));

/**
 * Records the final state of display objects instead of their call order, so presentation tests can
 * describe what is on screen and stay independent of how it was drawn.
 */
export const createDisplayScene = (
  camera: Readonly<{ height: number; width: number; zoom: number }> = {
    height: 480,
    width: 1_040,
    zoom: 1,
  },
) => {
  const objects: DisplayObjectFake[] = [];
  const proxies = new Map<DisplayObjectFake, unknown>();
  const create = (
    kind: DisplayObjectFake['kind'],
    x: number,
    y: number,
    key: string,
    width = 0,
    height = 0,
    frame?: string,
    children: ReadonlyArray<unknown> = [],
  ) => {
    const state: DisplayObjectFake = {
      alpha: 1,
      angle: 0,
      depth: 0,
      destroyed: false,
      displayHeight: 0,
      displayWidth: 0,
      get frame() {
        return { height: TEXTURE_SIZE, name: state.texture, width: TEXTURE_SIZE };
      },
      height,
      key,
      kind,
      parent: null,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      text: '',
      texture: frame ?? key,
      tilePositionX: 0,
      tint: 0xffffff,
      visible: true,
      width,
      x,
      y,
    };
    objects.push(state);
    const adopt = (added: ReadonlyArray<unknown>): void => {
      for (const child of added) {
        const entry = objects.find((object) => proxies.get(object) === child);
        if (entry) entry.parent = state;
      }
    };
    adopt(children);
    const setters: Record<string, (...args: number[]) => void> = {
      setDisplaySize: (w = 0, h = 0) => Object.assign(state, { height: h, width: w }),
      setPosition: (px = 0, py = 0) => Object.assign(state, { x: px, y: py }),
      setRotation: (rotation = 0) => Object.assign(state, { rotation }),
      setScale: (sx = 1, sy = sx) => Object.assign(state, { scaleX: sx, scaleY: sy }),
      setSize: (w = 0, h = 0) => Object.assign(state, { height: h, width: w }),
      setTint: (tint = 0xffffff) => Object.assign(state, { tint }),
      setAlpha: (alpha = 1) => Object.assign(state, { alpha }),
      setDepth: (depth = 0) => Object.assign(state, { depth }),
    };
    const proxy: unknown = new Proxy(state, {
      get(target, property) {
        if (typeof property !== 'string' || property in target) {
          return Reflect.get(target, property);
        }
        if (property === 'destroy') return () => Object.assign(state, { destroyed: true });
        return (...args: unknown[]) => {
          if (property === 'setTexture') state.texture = String(args[1] ?? args[0]);
          else if (property === 'setFrame') state.texture = String(args[0]);
          else if (property === 'add') adopt(args.flat());
          else if (property === 'setText') state.text = String(args[0]);
          else if (property === 'setVisible') state.visible = args[0] === true;
          else setters[property]?.(...(args as number[]));
          return proxy;
        };
      },
    });
    proxies.set(state, proxy);
    return proxy;
  };
  const scene = {
    add: {
      bitmapText: (x: number, y: number) => create('text', x, y, 'text'),
      container: (x = 0, y = 0, children: ReadonlyArray<unknown> = []) =>
        create('container', x, y, 'container', 0, 0, undefined, children),
      graphics: () => create('graphics', 0, 0, 'graphics'),
      image: (x: number, y: number, key: string, frame?: string) =>
        create('image', x, y, key, TEXTURE_SIZE, TEXTURE_SIZE, frame),
      nineslice: (
        x: number,
        y: number,
        key: string,
        frame?: string,
        width?: number,
        height?: number,
      ) => create('nineslice', x, y, key, width, height, frame),
      particles: (x: number, y: number, key: string) => create('particles', x, y, key),
      rectangle: (x: number, y: number, width: number, height: number) =>
        create('rectangle', x, y, 'rectangle', width, height),
      tileSprite: (x: number, y: number, width: number, height: number, key: string) =>
        create('tileSprite', x, y, key, width, height),
      text: (x: number, y: number) => create('text', x, y, 'text'),
      zone: (x: number, y: number, width: number, height: number) =>
        create('zone', x, y, 'zone', width, height),
    },
    cameras: {
      // The prototype keeps later changes of the test's own camera visible.
      main: Object.assign(Object.create(camera), {
        flash: () => undefined,
        shake: () => undefined,
      }),
    },
    // Fonts of ready-made digits count as drawn: tests describe the text, not its pixels.
    textures: { exists: () => true },
    tweens: { add: () => undefined, killTweensOf: () => undefined },
  } as unknown as Scene;
  return {
    objects,
    scene,
    /** Every text the player can currently read. */
    texts: () =>
      objects
        .filter((entry) => entry.kind === 'text' && isOnScreen(entry) && entry.text !== '')
        .map((entry) => entry.text),
    /** Visible, living objects showing one texture or atlas frame. */
    shown: (texture: string) =>
      objects.filter((entry) => isOnScreen(entry) && entry.texture === texture),
  };
};
