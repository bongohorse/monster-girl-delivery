import generatedSounds from './generatedSounds.json';
import type { Song } from './SoundOptions';
import soundSprite from './soundSprite.json';

/** `calm` belongs to menus and results, `run` to the flight. */
export type MusicMood = 'calm' | 'run';

interface Loop {
  /** Where the very first round begins; every later one begins at `loopStart`. */
  readonly entry: number;
  readonly loopEnd: number;
  readonly loopStart: number;
}

interface Part {
  readonly file: string;
  readonly gains: Readonly<Record<MusicMood, number>>;
  readonly loop: Loop;
}

interface Score {
  readonly cutoff: Readonly<Record<MusicMood, number>>;
  readonly parts: ReadonlyArray<Part>;
  /**
   * Layers of one piece run side by side all the time and only change their levels. Otherwise each
   * part is a piece of its own that begins at its top whenever its mood does.
   */
  readonly layered: boolean;
}

const OPEN_CUTOFF = 18_000;
/** The theme speeds up slightly with every tier. */
const RATE_PER_TIER = 0.012;
const MAXIMUM_RATE = 1.09;
const FADE_SECONDS = 0.12;
/** The calm piece lets the crash speak first. */
const CALM_RISE_SECONDS = 0.5;
/** The clock moves on between two calls, so layers share one start just ahead of it. */
const START_DELAY_SECONDS = 0.03;
/** An exponential fade is inaudible after this many time constants. */
const FADE_CONSTANTS = 6;

const themeLoop: Loop = {
  entry: soundSprite.music.start,
  loopEnd: soundSprite.music.start + soundSprite.music.duration,
  loopStart: soundSprite.music.start,
};

const createSong = (name: Exclude<keyof typeof generatedSounds.songs, 'menu'>): Score => ({
  cutoff: { calm: OPEN_CUTOFF, run: OPEN_CUTOFF },
  layered: false,
  parts: [
    {
      file: `song-${name}`,
      gains: { calm: 0, run: 0.8 },
      loop: { entry: 0, ...generatedSounds.songs[name] },
    },
    {
      file: 'song-menu',
      gains: { calm: 0.45, run: 0 },
      loop: { entry: 0, ...generatedSounds.songs.menu },
    },
  ],
});

const SCORES: Readonly<Record<Song, Score>> = {
  folk: createSong('folk'),
  funk: createSong('funk'),
  // Muffled behind menus and results; a run opens it up and adds the groove.
  old: {
    cutoff: { calm: 850, run: OPEN_CUTOFF },
    layered: true,
    parts: [
      { file: 'music-groove', gains: { calm: 0, run: 0.44 }, loop: themeLoop },
      { file: 'music-melody', gains: { calm: 0.62, run: 0.4 }, loop: themeLoop },
    ],
  },
  pop: createSong('pop'),
  swing: createSong('swing'),
};

export const listMusicFiles = (song: Song): ReadonlyArray<string> =>
  SCORES[song].parts.map(({ file }) => file);

interface Voice {
  readonly gain: GainNode;
  readonly source: AudioBufferSourceNode;
}

interface LoadedPart extends Part {
  readonly buffer: AudioBuffer;
  voice: Voice | null;
}

/** Plays the chosen song in the current mood and changes songs without a gap. */
export class MusicPlayer {
  private readonly filter: BiquadFilterNode;
  private mood: MusicMood = 'calm';
  private parts: ReadonlyArray<LoadedPart> = [];
  private playing: Song | null = null;
  private tier = 0;
  private wanted: Song | null = null;

  constructor(
    private readonly context: AudioContext,
    output: AudioNode,
    private readonly load: (file: string) => Promise<AudioBuffer | null>,
  ) {
    this.filter = context.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = OPEN_CUTOFF;
    this.filter.connect(output);
  }

  setMood(mood: MusicMood, tier: number): void {
    this.mood = mood;
    this.tier = tier;
    this.apply();
  }

  /** The running song goes on until the new one is ready, and stays if that cannot be loaded. */
  async choose(song: Song): Promise<void> {
    if (this.wanted === song) return;
    this.wanted = song;
    if (this.playing === song) return;
    const loaded = await Promise.all(
      SCORES[song].parts.map(async (part): Promise<LoadedPart | null> => {
        const buffer = await this.load(part.file);
        return buffer && { ...part, buffer, voice: null };
      }),
    );
    if (this.wanted !== song || this.playing === song) return;
    const parts = loaded.filter((part) => part !== null);
    if (parts.length < loaded.length) {
      this.wanted = this.playing;
      return;
    }
    for (const part of this.parts) this.release(part);
    this.parts = parts;
    this.playing = song;
    this.apply();
  }

  private apply(): void {
    if (!this.playing) return;
    const { cutoff, layered } = SCORES[this.playing];
    const now = this.context.currentTime;
    const rate = this.mood === 'run' ? Math.min(MAXIMUM_RATE, 1 + this.tier * RATE_PER_TIER) : 1;
    this.filter.frequency.setTargetAtTime(cutoff[this.mood], now, FADE_SECONDS);
    for (const part of this.parts) {
      const level = part.gains[this.mood];
      if (level === 0 && !layered) {
        this.release(part);
        continue;
      }
      if (part.voice) part.voice.gain.gain.setTargetAtTime(level, now, FADE_SECONDS);
      else part.voice = this.start(part, level, layered, now + START_DELAY_SECONDS);
      part.voice.source.playbackRate.setValueAtTime(rate, now);
    }
  }

  private start({ buffer, loop }: LoadedPart, level: number, layered: boolean, at: number): Voice {
    const gain = this.context.createGain();
    // The song of a run comes in on its first beat; everything else rises.
    if (this.mood === 'run' && !layered) gain.gain.value = level;
    else {
      gain.gain.value = 0;
      gain.gain.setTargetAtTime(level, at, layered ? FADE_SECONDS : CALM_RISE_SECONDS);
    }
    gain.connect(this.filter);
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = loop.loopStart;
    source.loopEnd = loop.loopEnd;
    source.connect(gain);
    source.start(at, loop.entry);
    return { gain, source };
  }

  private release(part: LoadedPart): void {
    if (!part.voice) return;
    const now = this.context.currentTime;
    part.voice.gain.gain.setTargetAtTime(0, now, FADE_SECONDS);
    part.voice.source.stop(now + FADE_SECONDS * FADE_CONSTANTS);
    part.voice = null;
  }
}
