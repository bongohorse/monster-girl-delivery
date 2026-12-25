import { describe, expect, it, vi } from 'vitest';
import generatedSounds from '../../src/audio/generatedSounds.json';
import { listMusicFiles, MusicPlayer } from '../../src/audio/MusicPlayer';
import { SONGS } from '../../src/audio/SoundOptions';
import { createAudioDevice, type SourceFake, settle } from '../support/AudioDeviceFake';

const createPlayer = () => {
  const { context, sources } = createAudioDevice();
  /** Buffers carry the name of their file, so a test can tell which one plays. */
  const load = vi.fn(
    (file: string): Promise<AudioBuffer | null> =>
      Promise.resolve({ file } as unknown as AudioBuffer),
  );
  const music = new MusicPlayer(
    context as unknown as AudioContext,
    {} as unknown as AudioNode,
    load,
  );
  const fileOf = ({ buffer }: SourceFake) => (buffer as { file: string }).file;
  return {
    context,
    load,
    music,
    playing: () => sources.filter(({ stop }) => stop.mock.calls.length === 0).map(fileOf),
    sources,
  };
};

describe('MusicPlayer', () => {
  it('changes between the song of a run and the one of the menu, each from its top', async () => {
    const { context, music, playing, sources } = createPlayer();
    await music.choose('folk');
    expect(playing()).toEqual(['song-menu']);
    for (const run of [1, 2]) {
      context.currentTime += 5;
      music.setMood('run', 0);
      expect(playing()).toEqual(['song-folk']);
      const song = sources[run * 2 - 1];
      expect(song?.start.mock.lastCall?.[0]).toBeCloseTo(context.currentTime, 1);
      expect(song?.start.mock.lastCall?.[1]).toBe(0);
      expect(song).toMatchObject({ loop: true, ...generatedSounds.songs.folk });
      music.setMood('calm', 0);
      expect(playing()).toEqual(['song-menu']);
    }
  });

  it('speeds the running song up with every tier without starting it again', async () => {
    const { music, sources } = createPlayer();
    music.setMood('run', 0);
    await music.choose('pop');
    music.setMood('run', 1);
    music.setMood('run', 2);
    expect(sources).toHaveLength(1);
    const rates = sources[0]?.playbackRate.setValueAtTime.mock.calls.map(([rate]) => rate) ?? [];
    expect(rates).toEqual([...rates].sort());
    expect(new Set(rates).size).toBe(3);
  });

  it('keeps both layers of the old theme in step through every mood', async () => {
    const { context, music, playing, sources } = createPlayer();
    // A real audio clock moves on while the game sets up its sources.
    let time = 1;
    Object.defineProperty(context, 'currentTime', { get: () => (time += 0.003) });
    await music.choose('old');
    music.setMood('run', 3);
    music.setMood('calm', 0);
    expect(playing()).toEqual(['music-groove', 'music-melody']);
    const [groove, melody] = sources;
    expect(groove?.start.mock.calls).toEqual(melody?.start.mock.calls);
    expect(groove?.playbackRate.setValueAtTime.mock.calls).toEqual(
      melody?.playbackRate.setValueAtTime.mock.calls,
    );
  });

  it('replaces the running song by the last one chosen', async () => {
    const { music, playing } = createPlayer();
    music.setMood('run', 0);
    await music.choose('swing');
    void music.choose('funk');
    void music.choose('old');
    await settle();
    expect(playing()).toEqual(['music-groove', 'music-melody']);
  });

  it('keeps the running song if the next one cannot be loaded, and may try it again', async () => {
    const { load, music, playing } = createPlayer();
    music.setMood('run', 0);
    await music.choose('swing');
    // The menu song is shared and already there, so only the song of the run is missing.
    load.mockResolvedValueOnce(null);
    expect(await music.choose('funk')).toBe('swing');
    expect(playing()).toEqual(['song-swing']);
    expect(await music.choose('funk')).toBeNull();
    expect(playing()).toEqual(['song-funk']);
  });

  it('lets the running song go on when the player returns to it at once', async () => {
    const { music, playing, sources } = createPlayer();
    music.setMood('run', 0);
    await music.choose('swing');
    void music.choose('pop');
    void music.choose('swing');
    await settle();
    expect(playing()).toEqual(['song-swing']);
    expect(sources).toHaveLength(1);
  });

  it('plays a song whose menu part is missing and adds that part without a break', async () => {
    const { load, music, playing, sources } = createPlayer();
    load.mockImplementationOnce((file) => Promise.resolve({ file } as unknown as AudioBuffer));
    load.mockResolvedValueOnce(null);
    music.setMood('run', 0);
    await music.choose('swing');
    expect(playing()).toEqual(['song-swing']);
    await music.choose('swing');
    expect(load.mock.calls.map(([file]) => file)).toEqual(['song-swing', 'song-menu', 'song-menu']);
    expect(sources).toHaveLength(1);
    music.setMood('calm', 0);
    expect(playing()).toEqual(['song-menu']);
    // Nothing is missing any more.
    await music.choose('swing');
    expect(load).toHaveBeenCalledTimes(3);
  });

  it('starts both layers of the old theme together when one of them comes late', async () => {
    const { load, music, playing, sources } = createPlayer();
    load.mockResolvedValueOnce(null);
    await music.choose('old');
    expect(playing()).toEqual(['music-melody']);
    await music.choose('old');
    expect(playing().sort()).toEqual(['music-groove', 'music-melody']);
    const [groove, melody] = sources.slice(-2);
    expect(groove?.start.mock.calls).toEqual(melody?.start.mock.calls);
  });

  it('gives every option music of its own for the run', () => {
    expect(new Set(SONGS.map((song) => listMusicFiles(song)[0])).size).toBe(SONGS.length);
  });
});
