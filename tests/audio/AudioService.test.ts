import { describe, expect, it, vi } from 'vitest';
import { AudioService } from '../../src/audio/AudioService';
import { midiToFrequency, readScoreStep, SCORE_STEPS } from '../../src/audio/MusicScore';

const createParam = () => ({
  value: 0,
  exponentialRampToValueAtTime: vi.fn(),
  linearRampToValueAtTime: vi.fn(),
  setTargetAtTime: vi.fn(),
  setValueAtTime: vi.fn(),
});

const createContextFake = () => {
  const node = () => ({
    connect: vi.fn((target: unknown) => target),
    frequency: createParam(),
    gain: createParam(),
    Q: createParam(),
    start: vi.fn(),
    stop: vi.fn(),
    type: '',
  });
  const oscillators: Array<ReturnType<typeof node>> = [];
  const context = {
    close: vi.fn(() => Promise.resolve()),
    createBiquadFilter: node,
    createBuffer: (_channels: number, length: number) => ({
      getChannelData: () => new Float32Array(length),
    }),
    createBufferSource: node,
    createDynamicsCompressor: node,
    createGain: node,
    createOscillator: () => {
      const oscillator = node();
      oscillators.push(oscillator);
      return oscillator;
    },
    currentTime: 1,
    destination: {},
    resume: vi.fn(() => Promise.resolve()),
    sampleRate: 64,
    state: 'running',
    suspend: vi.fn(() => Promise.resolve()),
  };
  return { context, oscillators };
};

const createService = () => {
  const { context, oscillators } = createContextFake();
  const create = vi.fn(() => context as unknown as AudioContext);
  return { audio: new AudioService(create), context, create, oscillators };
};

describe('AudioService', () => {
  it('stays silent and harmless before a gesture and without browser audio', () => {
    for (const audio of [
      createService().audio,
      new AudioService(() => null),
      new AudioService(() => {
        throw new Error('no device');
      }),
    ]) {
      expect(() => {
        audio.play('coin');
        audio.update();
        audio.unlock();
        audio.setMood('run', 2);
        audio.setThrust(true);
        audio.setPaused(true);
        audio.setPaused(false);
        audio.destroy();
      }).not.toThrow();
    }
  });

  it('builds one context for repeated gestures and plays cues only while audible', () => {
    const { audio, create, oscillators } = createService();
    audio.play('coin');
    expect(oscillators).toHaveLength(0);

    audio.unlock();
    audio.unlock();
    expect(create).toHaveBeenCalledOnce();

    audio.play('coin');
    const audible = oscillators.length;
    expect(audible).toBeGreaterThan(0);

    audio.setMuted(true);
    audio.play('delivered');
    audio.setMuted(false);
    audio.setPaused(true);
    audio.play('delivered');
    expect(oscillators).toHaveLength(audible);
  });

  it('schedules music only slightly ahead and never twice for the same time', () => {
    const { audio, context, oscillators } = createService();
    audio.unlock();
    audio.update();
    const firstSlice = oscillators.length;
    expect(firstSlice).toBeGreaterThan(0);
    expect(firstSlice).toBeLessThan(20);
    audio.update();
    expect(oscillators).toHaveLength(firstSlice);

    context.currentTime += 0.15;
    audio.update();
    expect(oscillators.length).toBeGreaterThan(firstSlice);
    expect(oscillators.length).toBeLessThan(firstSlice * 3);
  });

  it('synthesizes no music while muted and picks it up again when unmuted', () => {
    const { audio, oscillators } = createService();
    audio.unlock();
    audio.setMuted(true);
    audio.update();
    expect(oscillators).toHaveLength(0);
    audio.setMuted(false);
    audio.update();
    expect(oscillators.length).toBeGreaterThan(0);
  });

  it('raises the pitch of a quick coin chain and resets it after a gap', () => {
    const { audio, context, oscillators } = createService();
    audio.unlock();
    const playCoin = () => {
      const index = oscillators.length;
      audio.play('coin');
      return oscillators[index]?.frequency.setValueAtTime.mock.calls[0]?.[0] as number;
    };
    const first = playCoin();
    context.currentTime += 0.1;
    expect(playCoin()).toBeGreaterThan(first);
    context.currentTime += 5;
    expect(playCoin()).toBe(first);
  });

  it('suspends with the lifecycle and does not wake up on a tap while paused', () => {
    const { audio, context } = createService();
    audio.unlock();
    context.resume.mockClear();
    audio.setPaused(true);
    audio.unlock();
    expect(context.suspend).toHaveBeenCalledOnce();
    expect(context.resume).not.toHaveBeenCalled();
    audio.setPaused(false);
    expect(context.resume).toHaveBeenCalledOnce();
  });
});

describe('run theme score', () => {
  it('loops cleanly and keeps every note in an audible register', () => {
    for (let step = 0; step < SCORE_STEPS; step += 1) {
      const note = readScoreStep(step);
      expect(readScoreStep(step + SCORE_STEPS)).toEqual(note);
      for (const pitch of [note.arpeggio, note.bass, note.lead]) {
        if (pitch === null) continue;
        expect(midiToFrequency(pitch)).toBeGreaterThan(60);
        expect(midiToFrequency(pitch)).toBeLessThan(2_000);
      }
    }
    expect(midiToFrequency(69)).toBe(440);
  });
});
