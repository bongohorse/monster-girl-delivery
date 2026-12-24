import { describe, expect, it, vi } from 'vitest';
import { AudioService } from '../../src/audio/AudioService';
import generatedSounds from '../../src/audio/generatedSounds.json';
import soundSprite from '../../src/audio/soundSprite.json';
import { createAudioDevice, settle } from '../support/AudioDeviceFake';

const createDevice = () => {
  const { context, sources } = createAudioDevice();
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

  it('loads every chosen file once and builds one graph for repeated gestures', async () => {
    const { audio, createContext, fetchFile, loops } = createDevice();
    audio.preload();
    audio.unlock();
    audio.unlock();
    await settle();
    expect(createContext).toHaveBeenCalledOnce();
    expect(fetchFile.mock.calls.map(([url]) => url)).toEqual([
      'assets/audio/effects-new.mp3',
      'assets/audio/song-swing.mp3',
      'assets/audio/song-menu.mp3',
    ]);
    // Jet, hum and beam plus the song of the menu.
    expect(loops()).toHaveLength(4);
  });

  it('has every cue in both sets', () => {
    expect(Object.keys(generatedSounds.effects).sort()).toEqual(
      Object.keys(soundSprite.effects).sort(),
    );
  });

  it('plays the other set after a choice and keeps the sounds of the run going', async () => {
    const { audio, loops, takeCues } = await createUnlockedDevice();
    audio.setThrust(true);
    const [jet] = loops();
    audio.setPaused(true);
    audio.setSoundSet('old');
    audio.preview('delivered');
    await settle();
    expect(jet?.stop).toHaveBeenCalledOnce();
    const replaced = loops().slice(-3);
    expect(replaced.map(({ loopStart }) => loopStart)).toEqual(
      [soundSprite.effects.beam, soundSprite.effects.hum, soundSprite.effects.jet].map(
        ({ start }) => start,
      ),
    );
    const { duration, start } = soundSprite.effects.delivered;
    expect(takeCues().slice(-1)[0]?.start).toHaveBeenCalledWith(1, start, duration);
  });

  it('follows the last of several quick choices', async () => {
    const { audio, takeCues } = await createUnlockedDevice();
    audio.setPaused(true);
    takeCues();
    audio.setSoundSet('old');
    audio.setSoundSet('new');
    audio.preview('delivered');
    await settle();
    const { duration, start } = generatedSounds.effects.delivered;
    expect(takeCues()[0]?.start).toHaveBeenCalledWith(1, start, duration);
  });

  it('keeps the loaded set when the other cannot be loaded, and tries again later', async () => {
    const { audio, fetchFile, takeCues } = await createUnlockedDevice();
    fetchFile.mockRejectedValueOnce(new Error('offline'));
    audio.setSoundSet('old');
    await settle();
    takeCues();
    audio.play('delivered');
    expect(takeCues()[0]?.start).toHaveBeenCalledWith(
      1,
      generatedSounds.effects.delivered.start,
      generatedSounds.effects.delivered.duration,
    );
    audio.setSoundSet('old');
    await settle();
    takeCues();
    audio.play('delivered');
    expect(takeCues()[0]?.start).toHaveBeenCalledWith(
      1,
      soundSprite.effects.delivered.start,
      soundSprite.effects.delivered.duration,
    );
  });

  it('keeps warning a resumed run with the loaded set while the other is on its way', async () => {
    const { audio, takeCues } = await createUnlockedDevice();
    audio.setPaused(true);
    takeCues();
    audio.setSoundSet('old');
    audio.preview('jackpot');
    audio.setPaused(false);
    audio.play('warning');
    const { duration, start } = generatedSounds.effects.warning;
    expect(takeCues()[0]?.start).toHaveBeenCalledWith(1, start, duration);
    // The sound of the choice belonged to the pause and does not burst into the run.
    await settle();
    expect(takeCues()).toHaveLength(0);
  });

  it('lets the player hear a choice during a pause until the next interruption', async () => {
    const { audio, context, takeCues } = await createUnlockedDevice();
    takeCues();
    audio.setPaused(true);
    context.resume.mockClear();
    audio.preview('jackpot');
    expect(context.resume).toHaveBeenCalledOnce();
    expect(takeCues()).toHaveLength(1);
    // The app goes to the background: nothing may play on behind another app.
    context.suspend.mockClear();
    audio.setPaused(true);
    expect(context.suspend).toHaveBeenCalledOnce();
    audio.play('jackpot');
    expect(takeCues()).toHaveLength(0);
  });

  it('plays each cue from its place in the sprite and only while audible', async () => {
    const { audio, takeCues } = await createUnlockedDevice();
    takeCues();
    audio.play('delivered');
    const { duration, start } = generatedSounds.effects.delivered;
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
      generatedSounds.effects.start.start,
      generatedSounds.effects.start.duration,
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
