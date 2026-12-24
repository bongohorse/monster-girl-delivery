import { describe, expect, it, vi } from 'vitest';
import { AudioService } from '../../src/audio/AudioService';
import soundSprite from '../../src/audio/soundSprite.json';

const createParam = () => ({
  value: 0,
  setTargetAtTime: vi.fn(),
  setValueAtTime: vi.fn(),
});

const createNode = () => ({
  attack: createParam(),
  buffer: null as unknown,
  connect: vi.fn((target: unknown) => target),
  frequency: createParam(),
  gain: createParam(),
  loop: false,
  playbackRate: createParam(),
  ratio: createParam(),
  release: createParam(),
  start: vi.fn(),
  threshold: createParam(),
  type: '',
});

const createDevice = () => {
  const sources: Array<ReturnType<typeof createNode>> = [];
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
    decodeAudioData: vi.fn(() => Promise.resolve({})),
    destination: {},
    resume: vi.fn(() => Promise.resolve()),
    suspend: vi.fn(() => Promise.resolve()),
  };
  const createContext = vi.fn(() => context as unknown as AudioContext);
  const fetchFile = vi.fn((_url: string) => Promise.resolve(new ArrayBuffer(8)));
  return {
    audio: new AudioService({ createContext, fetchFile }),
    context,
    createContext,
    fetchFile,
    loops: () => sources.filter(({ loop }) => loop),
    /** Cues started since the last look. */
    takeCues: () => sources.splice(0).filter(({ loop }) => !loop),
  };
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const createUnlockedDevice = async () => {
  const device = createDevice();
  device.audio.unlock();
  await settle();
  return device;
};

describe('AudioService', () => {
  it('stays silent and harmless before a gesture and without a device or files', async () => {
    const fetchFile = () => Promise.reject(new Error('offline'));
    const { context } = createDevice();
    for (const createContext of [
      () => null,
      () => {
        throw new Error('no device');
      },
      () => context as unknown as AudioContext,
    ]) {
      const audio = new AudioService({ createContext, fetchFile });
      audio.play('coin');
      audio.preload();
      audio.unlock();
      await settle();
      audio.setMood('run', 2);
      audio.setThrust(true);
      audio.setHum(0.5);
      audio.setPaused(true);
      audio.setPaused(false);
      audio.play('coin');
      audio.destroy();
    }
  });

  it('loads every file once and builds one graph for repeated gestures', async () => {
    const { audio, createContext, fetchFile, loops } = createDevice();
    audio.preload();
    audio.unlock();
    audio.unlock();
    await settle();
    expect(createContext).toHaveBeenCalledOnce();
    expect(fetchFile.mock.calls.map(([url]) => url)).toEqual([
      'assets/audio/effects.mp3',
      'assets/audio/music-groove.mp3',
      'assets/audio/music-melody.mp3',
    ]);
    // Jet, hum and beam plus both music stems.
    expect(loops()).toHaveLength(5);
    const stems = loops().slice(-2);
    expect(stems[0]?.start.mock.calls).toEqual(stems[1]?.start.mock.calls);
  });

  it('plays each cue from its place in the sprite and only while audible', async () => {
    const { audio, takeCues } = await createUnlockedDevice();
    takeCues();
    audio.play('delivered');
    const { duration, start } = soundSprite.effects.delivered;
    expect(takeCues()[0]?.start).toHaveBeenCalledWith(1, start, duration);

    audio.setMuted(true);
    audio.play('delivered');
    audio.setMuted(false);
    audio.setPaused(true);
    audio.play('delivered');
    expect(takeCues()).toHaveLength(0);
    audio.setPaused(false);
    audio.play('delivered');
    expect(takeCues()).toHaveLength(1);
  });

  it('still plays the cue of the very tap that unlocked it, once the effects are ready', async () => {
    const { audio, takeCues } = createDevice();
    audio.unlock();
    audio.play('start');
    expect(takeCues()).toHaveLength(0);
    await settle();
    expect(takeCues()[0]?.start).toHaveBeenCalledWith(
      expect.any(Number),
      soundSprite.effects.start.start,
      soundSprite.effects.start.duration,
    );
  });

  it('climbs one octave along a coin line, starts over and never stays on the top note', async () => {
    const { audio, context, takeCues } = await createUnlockedDevice();
    takeCues();
    const collect = (seconds = 0.12): number => {
      context.currentTime += seconds;
      audio.play('coin');
      return takeCues()[0]?.playbackRate.value ?? 0;
    };
    const rates = Array.from({ length: 30 }, () => collect());
    expect(rates[0]).toBe(1);
    expect(Math.max(...rates)).toBe(2);
    rates.slice(1).forEach((rate, index) => {
      const previous = rates[index] ?? 0;
      expect(rate).toBe(previous === 2 ? 1 : Math.max(rate, previous));
      expect(rate).not.toBe(previous);
    });
    // The rest between two coin lines is long enough to begin again at the bottom.
    collect();
    expect(collect(0.5)).toBe(1);
  });

  it('fires the ignition once per burst of thrust', async () => {
    const { audio, takeCues } = await createUnlockedDevice();
    takeCues();
    audio.setThrust(true);
    audio.setThrust(true);
    expect(takeCues()).toHaveLength(1);
    audio.setThrust(false);
    audio.setThrust(true);
    expect(takeCues()).toHaveLength(1);
  });

  it('suspends with the game and never resumes a paused one through a tap', async () => {
    const { audio, context } = await createUnlockedDevice();
    audio.setPaused(true);
    expect(context.suspend).toHaveBeenCalledOnce();
    context.resume.mockClear();
    audio.unlock();
    expect(context.resume).not.toHaveBeenCalled();
    audio.setPaused(false);
    expect(context.resume).toHaveBeenCalledOnce();
  });
});
