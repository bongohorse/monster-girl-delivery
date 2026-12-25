import type { Scene } from 'phaser';

export interface DisplayObjectFake {
  alpha: number;
  angle: number;
  destroyed: boolean;
  displayWidth: number;
  depth: number;
  displayHeight: number;
  /** Of a 3D world; 0 until it was drawn for the first time. */
  drawCalls: number;
  readonly frame: Readonly<{ height: number; name: string; width: number }>;
  readonly key: string;
  readonly kind:
    | 'container'
    | 'graphics'
    | 'image'
    | 'mesh'
    | 'nineslice'
    | 'particles'
    | 'rectangle'
    | 'shader'
    | 'text'
    | 'tileSprite'
    | 'world3D'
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
  /** What a shader hands to its program when it is drawn. */
  uniforms?: () => Readonly<Record<string, unknown>>;
  visible: boolean;
  width: number;
  height: number;
  x: number;
  y: number;
}

const TEXTURE_SIZE = 512;

const createVector = (x = 0, y = 0) => ({
  clone: () => createVector(x, y),
  set(nextX: number, nextY: number) {
    return Object.assign(this, { x: nextX, y: nextY });
  },
  x,
  y,
});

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
    members: Readonly<Record<string, unknown>> = {},
  ) => {
    const state: DisplayObjectFake = {
      alpha: 1,
      angle: 0,
      depth: 0,
      destroyed: false,
      displayHeight: 0,
      displayWidth: 0,
      drawCalls: 1,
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
      setDisplaySize: (w = 0, h = 0) =>
        Object.assign(state, { displayHeight: h, displayWidth: w, height: h, width: w }),
      setPosition: (px = 0, py = 0) => Object.assign(state, { x: px, y: py }),
      setRotation: (rotation = 0) => Object.assign(state, { rotation }),
      setScale: (sx = 1, sy = sx) => Object.assign(state, { scaleX: sx, scaleY: sy }),
      setSize: (w = 0, h = 0) => Object.assign(state, { height: h, width: w }),
      setTint: (tint = 0xffffff) => Object.assign(state, { tint }),
      setAlpha: (alpha = 1) => Object.assign(state, { alpha }),
      setDepth: (depth = 0) => Object.assign(state, { depth }),
      setTextureScroll: (scroll = 0) => Object.assign(state, { tilePositionX: scroll }),
    };
    const proxy: unknown = new Proxy(state, {
      get(target, property) {
        if (typeof property === 'string' && property in members) return members[property];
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
  /** Anything that is only configured: every call answers with the object itself. */
  const chain: unknown = new Proxy({}, { get: () => () => chain });
  /** Surfaces of a 3D world count as objects of their own; their place is given in its units. */
  const createWorld = (x: number, y: number, width: number, height: number) => {
    const world = create('world3D', x, y, 'world3D', width, height, undefined, [], {
      addContainer: (px: number, py: number, _z: number, children: ReadonlyArray<unknown>) => {
        const container = create('container', px, py, 'container', 0, 0, undefined, children);
        const state = objects[objects.length - 1];
        if (state) state.parent = owner;
        return container;
      },
      addLight: () => chain,
      addMesh: (px: number, _y: number, _z: number, geometry: string, key = geometry) =>
        addSurface(px, 0, 0, key),
      addPlane: (px: number, _y: number, _z: number, w: number, d: number, key: string) =>
        addSurface(px, w, d, key),
      addQuad: (px: number, _y: number, _z: number, w: number, h: number, key: string) =>
        addSurface(px, w, h, key),
      camera: chain,
    });
    const owner = objects[objects.length - 1] ?? null;
    const addSurface = (px: number, w: number, h: number, key: string) => {
      const mesh = create('mesh', px, 0, key, w, h);
      const state = objects[objects.length - 1];
      if (state) state.parent = owner;
      return mesh;
    };
    return world;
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
      shader: (
        config: { setupUniforms: (set: (name: string, value: unknown) => void) => void },
        x: number,
        y: number,
        width: number,
        height: number,
      ) => {
        const shader = create('shader', x, y, 'shader', width, height, undefined, [], {
          textures: [],
        });
        const state = objects[objects.length - 1];
        if (state) {
          state.uniforms = () => {
            const values: Record<string, unknown> = {};
            config.setupUniforms((name, value) => {
              values[name] = value;
            });
            return values;
          };
        }
        return shader;
      },
      tileSprite: (x: number, y: number, width: number, height: number, key: string) =>
        create('tileSprite', x, y, key, width, height),
      text: (x: number, y: number) => create('text', x, y, 'text'),
      world3D: createWorld,
      zone: (x: number, y: number, width: number, height: number) =>
        create('zone', x, y, 'zone', width, height),
    },
    cameras: {
      // The prototype keeps later changes of the test's own camera visible.
      main: Object.assign(Object.create(camera), {
        flash: () => undefined,
        shake: () => undefined,
        shakeEffect: { intensity: createVector() },
      }),
    },
    // Ready-made digits are never drawn: tests describe the text, not its pixels.
    cache: { bitmapFont: { get: () => undefined } },
    textures: {
      addDynamicTexture: () => null,
      createCanvas: () => null,
      exists: () => false,
      remove: () => undefined,
    },
    time: { now: 0 },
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
