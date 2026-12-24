import type { Scene } from 'phaser';

export interface DisplayObjectFake {
  alpha: number;
  angle: number;
  destroyed: boolean;
  displayWidth: number;
  readonly key: string;
  readonly kind: 'container' | 'graphics' | 'image' | 'text' | 'tileSprite' | 'zone';
  rotation: number;
  scaleX: number;
  scaleY: number;
  text: string;
  texture: string;
  tint: number;
  tilePositionX: number;
  visible: boolean;
  width: number;
  height: number;
  x: number;
  y: number;
}

/**
 * Records the final state of display objects instead of their call order, so presentation tests can
 * describe what is on screen and stay independent of how it was drawn.
 */
export const createDisplayScene = () => {
  const objects: DisplayObjectFake[] = [];
  const create = (
    kind: DisplayObjectFake['kind'],
    x: number,
    y: number,
    key: string,
    width = 0,
    height = 0,
  ) => {
    const state: DisplayObjectFake = {
      alpha: 1,
      angle: 0,
      destroyed: false,
      displayWidth: 0,
      height,
      key,
      kind,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      text: '',
      texture: key,
      tilePositionX: 0,
      tint: 0xffffff,
      visible: true,
      width,
      x,
      y,
    };
    objects.push(state);
    const setters: Record<string, (...args: number[]) => void> = {
      setDisplaySize: (w = 0, h = 0) => Object.assign(state, { height: h, width: w }),
      setPosition: (px = 0, py = 0) => Object.assign(state, { x: px, y: py }),
      setRotation: (rotation = 0) => Object.assign(state, { rotation }),
      setScale: (sx = 1, sy = sx) => Object.assign(state, { scaleX: sx, scaleY: sy }),
      setSize: (w = 0, h = 0) => Object.assign(state, { height: h, width: w }),
      setTint: (tint = 0xffffff) => Object.assign(state, { tint }),
      setAlpha: (alpha = 1) => Object.assign(state, { alpha }),
    };
    const proxy: unknown = new Proxy(state, {
      get(target, property) {
        if (typeof property !== 'string' || property in target) {
          return Reflect.get(target, property);
        }
        if (property === 'destroy') return () => Object.assign(state, { destroyed: true });
        return (...args: unknown[]) => {
          if (property === 'setTexture') state.texture = String(args[0]);
          else if (property === 'setText') state.text = String(args[0]);
          else if (property === 'setVisible') state.visible = args[0] === true;
          else setters[property]?.(...(args as number[]));
          return proxy;
        };
      },
    });
    return proxy;
  };
  const scene = {
    add: {
      container: () => create('container', 0, 0, 'container'),
      graphics: () => create('graphics', 0, 0, 'graphics'),
      image: (x: number, y: number, key: string) => create('image', x, y, key),
      tileSprite: (x: number, y: number, width: number, height: number, key: string) =>
        create('tileSprite', x, y, key, width, height),
      text: (x: number, y: number) => create('text', x, y, 'text'),
      zone: (x: number, y: number, width: number, height: number) =>
        create('zone', x, y, 'zone', width, height),
    },
    tweens: { add: () => undefined, killTweensOf: () => undefined },
  } as unknown as Scene;
  return {
    objects,
    scene,
    /** Every text the player can currently read. */
    texts: () =>
      objects
        .filter((entry) => entry.kind === 'text' && entry.visible && entry.text !== '')
        .map((entry) => entry.text),
    /** Visible, living objects showing one texture. */
    shown: (texture: string) =>
      objects.filter((entry) => entry.visible && !entry.destroyed && entry.texture === texture),
  };
};
