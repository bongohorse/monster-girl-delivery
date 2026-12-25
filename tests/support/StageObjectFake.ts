import type { Scene } from 'phaser';
import { FakeEventEmitter } from './FakeEventEmitter';

export interface StageObject {
  readonly destroyed: boolean;
  readonly height: number;
  readonly interactive: boolean;
  readonly label: string;
  readonly resolution: number;
  readonly visible: boolean;
  readonly width: number;
  readonly x: number;
  readonly y: number;
  emit(event: string, ...args: unknown[]): void;
}

/** A text or a box of the Director tools: it keeps what it shows and answers to its listeners. */
export const createStageObject = (label = ''): StageObject => {
  const events = new FakeEventEmitter();
  const state: Record<string, unknown> = {
    destroyed: false,
    height: 0,
    interactive: false,
    label,
    resolution: 1,
    visible: true,
    width: 0,
    x: 0,
    y: 0,
  };
  const calls: Record<string, (...args: never[]) => void> = {
    destroy: () => Object.assign(state, { destroyed: true }),
    disableInteractive: () => Object.assign(state, { interactive: false }),
    emit: (event: string, ...args: unknown[]) => events.emit(event, ...args),
    on: (event: string, listener: () => void) => events.on(event, listener),
    setFixedSize: (width: number, height: number) => Object.assign(state, { height, width }),
    setInteractive: () => Object.assign(state, { interactive: true }),
    setPosition: (x: number, y: number) => Object.assign(state, { x, y }),
    setResolution: (resolution: number) => Object.assign(state, { resolution }),
    setSize: (width: number, height: number) => Object.assign(state, { height, width }),
    setText: (text: string | string[]) =>
      Object.assign(state, { label: Array.isArray(text) ? text.join('\n') : text }),
    setVisible: (visible: boolean) => Object.assign(state, { visible }),
  };
  // Everything that only styles the object answers with the object itself.
  const object: unknown = new Proxy(state, {
    get: (_, name: string) =>
      name in state
        ? state[name]
        : (...args: never[]) => {
            calls[name]?.(...args);
            return object;
          },
  });
  return object as StageObject;
};

/** The part of a scene the Director panels use. */
export const createStage = () => {
  const objects: StageObject[] = [];
  const add = (label?: string): StageObject => {
    const object = createStageObject(label);
    objects.push(object);
    return object;
  };
  const canvas = new EventTarget();
  const gameEvents = new FakeEventEmitter();
  const find = (label: string): StageObject => {
    const found = objects.find((object) => object.label.startsWith(label));
    if (!found) throw new Error(`Nothing on the stage says "${label}".`);
    return found;
  };
  /** Sends a pointer event to a button and returns whether the scene still hears of it. */
  const point = (event: string, label: string, id = 1): boolean => {
    let stopped = false;
    const stopPropagation = (): void => {
      stopped = true;
    };
    find(label).emit(event, { id }, 0, 0, { stopPropagation });
    return !stopped;
  };
  return {
    canvas,
    find,
    gameEvents,
    objects,
    point,
    scene: {
      add: {
        rectangle: () => add(),
        text: (_x: number, _y: number, label: string) => add(label),
      },
      cameras: { main: { zoom: 2 } },
      game: { canvas, events: gameEvents },
    } as unknown as Scene,
    tap: (label: string, id = 1): void => {
      point('pointerdown', label, id);
      point('pointerup', label, id);
    },
  };
};
