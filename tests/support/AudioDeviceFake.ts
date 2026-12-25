import { vi } from 'vitest';

const createParam = () => ({
  value: 0,
  setTargetAtTime: vi.fn(),
  setValueAtTime: vi.fn(),
});

const createNode = () => ({
  attack: createParam(),
  buffer: null as unknown,
  connect: vi.fn((target: unknown) => target),
  disconnect: vi.fn(),
  frequency: createParam(),
  gain: createParam(),
  loop: false,
  loopEnd: 0,
  loopStart: 0,
  playbackRate: createParam(),
  ratio: createParam(),
  release: createParam(),
  start: vi.fn(),
  stop: vi.fn(),
  threshold: createParam(),
  type: '',
});

export type SourceFake = ReturnType<typeof createNode>;

/** An audio context that records which sources start and stop instead of making a sound. */
export const createAudioDevice = () => {
  const sources: SourceFake[] = [];
  const context = {
    close: vi.fn(() => Promise.resolve()),
    createBiquadFilter: createNode,
    createBufferSource: () => {
      const source = createNode();
      sources.push(source);
      return source;
    },
    createDynamicsCompressor: createNode,
    createGain: createNode,
    currentTime: 1,
    decodeAudioData: vi.fn((file: ArrayBuffer): Promise<unknown> => Promise.resolve({ file })),
    destination: {},
    resume: vi.fn(() => Promise.resolve()),
    state: 'suspended' as AudioContextState,
    suspend: vi.fn(() => Promise.resolve()),
  };
  return { context, sources };
};

/** Lets every download and decoding step that is already possible finish. */
export const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
