import { publicAssetUrl } from '../core/PublicAsset';
import soundSprite from './soundSprite.json';

export type SoundCue = Exclude<keyof typeof soundSprite.effects, SoundLoop>;
type SoundLoop = 'beam' | 'hum' | 'jet';

/** `calm` keeps the theme muffled behind menus and results; `run` opens it up and adds the groove. */
export type MusicMood = 'calm' | 'run';

const SOUND_FILES = ['effects', 'music-groove', 'music-melody'] as const;
type SoundFile = (typeof SOUND_FILES)[number];

const MASTER_GAIN = 0.85;
const EFFECTS_GAIN = 0.8;
const GROOVE_GAIN = 0.44;
const MELODY_GAIN = { calm: 0.62, run: 0.4 } as const;
const MUSIC_CUTOFF = { calm: 850, run: 18_000 } as const;
/** The theme speeds up slightly with every tier; both stems always share one rate. */
const RATE_PER_TIER = 0.012;
const MAXIMUM_RATE = 1.09;

const LOOP_GAINS: Readonly<Record<SoundLoop, number>> = { beam: 0.5, hum: 0.55, jet: 0.62 };
const CUE_GAINS: Partial<Readonly<Record<SoundCue, number>>> = {
  coin: 0.62,
  gate: 0.7,
  ignite: 0.75,
  land: 0.8,
  step: 0.5,
};

/**
 * Coins in a row climb a ladder of tones. `hold` is longer than the gap between two coins of one
 * line and shorter than the gap between two lines; closer than `spacing` one sound is enough.
 */
const STREAKS: Partial<Readonly<Record<SoundCue, Readonly<{ hold: number; spacing: number }>>>> = {
  coin: { hold: 0.32, spacing: 0.035 },
  'super-coin': { hold: 1.2, spacing: 0.06 },
};
/** Semitones above the first coin: one friendly octave that starts over instead of getting stuck. */
const COIN_LADDER = [0, 2, 4, 7, 9, 12] as const;

interface MusicStem {
  readonly gain: GainNode;
  readonly source: AudioBufferSourceNode;
}

interface Graph {
  readonly context: AudioContext;
  readonly effects: GainNode;
  readonly loops: Map<SoundLoop, GainNode>;
  readonly master: GainNode;
  readonly musicFilter: BiquadFilterNode;
  effectsBuffer: AudioBuffer | null;
  groove: MusicStem | null;
  melody: MusicStem | null;
}

export interface AudioEnvironment {
  readonly createContext: () => AudioContext | null;
  readonly fetchFile: (url: string) => Promise<ArrayBuffer>;
}

const browserEnvironment: AudioEnvironment = {
  createContext: () =>
    typeof window === 'undefined' || typeof window.AudioContext !== 'function'
      ? null
      : new window.AudioContext({ latencyHint: 'interactive' }),
  fetchFile: async (url) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Sound file ${url} answered ${response.status}.`);
    return response.arrayBuffer();
  },
};

/**
 * Application-level audio boundary. It plays the files rendered by `scripts/audio` and feeds
 * nothing back: a browser without audio, a failed download or a muted player runs the same game.
 */
export class AudioService {
  private files: Map<SoundFile, Promise<ArrayBuffer>> | null = null;
  private graph: Graph | null = null;
  /** Length and last moment of each running streak. */
  private readonly streaks = new Map<SoundCue, Readonly<{ at: number; length: number }>>();
  private readonly loopLevels = new Map<SoundLoop, number>();
  private mood: MusicMood = 'calm';
  private muted = false;
  private paused = false;
  /** The latest cue asked for while the effects were still decoding. */
  private pendingCue: SoundCue | null = null;
  private tier = 0;

  constructor(private readonly environment: AudioEnvironment = browserEnvironment) {}

  /** Starts the downloads. Playback still waits for the first gesture. */
  preload(): void {
    if (this.files) return;
    this.files = new Map(
      SOUND_FILES.map((name) => {
        const file = this.environment.fetchFile(publicAssetUrl(`audio/${name}.mp3`));
        // `connect` handles the failure; this only keeps it from surfacing as unhandled before.
        file.catch(() => undefined);
        return [name, file];
      }),
    );
  }

  /** Browsers only start audio inside a user gesture, so call this from one. Safe to repeat. */
  readonly unlock = (): void => {
    if (!this.graph) {
      try {
        const context = this.environment.createContext();
        if (!context) return;
        this.graph = this.buildGraph(context);
      } catch {
        // Audio is optional: a device that refuses a context keeps the silent game.
        return;
      }
      this.preload();
      void this.connect(this.graph);
    }
    if (!this.paused) this.resumeContext();
  };

  setMuted(muted: boolean): void {
    this.muted = muted;
    const graph = this.graph;
    graph?.master.gain.setTargetAtTime(muted ? 0 : MASTER_GAIN, graph.context.currentTime, 0.02);
  }

  setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    if (paused) void this.graph?.context.suspend().catch(() => undefined);
    else this.resumeContext();
  }

  setMood(mood: MusicMood, tier = 0): void {
    this.mood = mood;
    this.tier = tier;
    this.applyMood(0.12);
  }

  setThrust(active: boolean): void {
    if (active && !this.loopLevels.get('jet')) this.play('ignite');
    this.setLoop('jet', active ? 1 : 0, active ? 0.02 : 0.07);
  }

  /** Electric hum of the nearest Zapper, from 0 (none) to 1 (right beside the courier). */
  setHum(level: number): void {
    this.setLoop('hum', Math.max(0, Math.min(1, level)), 0.06);
  }

  setBeam(active: boolean): void {
    this.setLoop('beam', active ? 1 : 0, 0.04);
  }

  play(cue: SoundCue): void {
    const graph = this.graph;
    if (!graph || this.muted || this.paused) return;
    if (!graph.effectsBuffer) {
      // The tap that unlocks the sound also starts the run, so its cue would always be lost.
      this.pendingCue = cue;
      return;
    }
    const now = graph.context.currentTime;
    let rate = 1;
    const streak = STREAKS[cue];
    if (streak) {
      const { at, length } = this.streaks.get(cue) ?? { at: Number.NEGATIVE_INFINITY, length: -1 };
      if (now - at < streak.spacing) return;
      const next = now - at < streak.hold ? length + 1 : 0;
      this.streaks.set(cue, { at: now, length: next });
      rate = 2 ** ((COIN_LADDER[next % COIN_LADDER.length] ?? 0) / 12);
    }
    const { duration, start } = soundSprite.effects[cue];
    const source = graph.context.createBufferSource();
    source.buffer = graph.effectsBuffer;
    source.playbackRate.value = rate;
    const gain = graph.context.createGain();
    gain.gain.value = CUE_GAINS[cue] ?? 1;
    source.connect(gain).connect(graph.effects);
    source.start(now, start, duration);
  }

  destroy(): void {
    void this.graph?.context.close().catch(() => undefined);
    this.graph = null;
    this.loopLevels.clear();
  }

  private resumeContext(): void {
    void this.graph?.context.resume().catch(() => undefined);
  }

  private setLoop(loop: SoundLoop, level: number, seconds: number): void {
    if ((this.loopLevels.get(loop) ?? 0) === level) return;
    this.loopLevels.set(loop, level);
    const graph = this.graph;
    graph?.loops
      .get(loop)
      ?.gain.setTargetAtTime(LOOP_GAINS[loop] * level, graph.context.currentTime, seconds);
  }

  private applyMood(seconds: number): void {
    const graph = this.graph;
    if (!graph) return;
    const now = graph.context.currentTime;
    const running = this.mood === 'run';
    graph.musicFilter.frequency.setTargetAtTime(MUSIC_CUTOFF[this.mood], now, seconds);
    graph.groove?.gain.gain.setTargetAtTime(running ? GROOVE_GAIN : 0, now, seconds);
    graph.melody?.gain.gain.setTargetAtTime(MELODY_GAIN[this.mood], now, seconds);
    const rate = running ? Math.min(MAXIMUM_RATE, 1 + this.tier * RATE_PER_TIER) : 1;
    for (const stem of [graph.groove, graph.melody]) {
      stem?.source.playbackRate.setValueAtTime(rate, now);
    }
  }

  private buildGraph(context: AudioContext): Graph {
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.ratio.value = 8;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.12;
    limiter.connect(context.destination);
    const master = context.createGain();
    master.gain.value = this.muted ? 0 : MASTER_GAIN;
    master.connect(limiter);
    const effects = context.createGain();
    effects.gain.value = EFFECTS_GAIN;
    effects.connect(master);
    const musicFilter = context.createBiquadFilter();
    musicFilter.type = 'lowpass';
    musicFilter.frequency.value = MUSIC_CUTOFF[this.mood];
    musicFilter.connect(master);
    return {
      context,
      effects,
      effectsBuffer: null,
      groove: null,
      loops: new Map(),
      master,
      melody: null,
      musicFilter,
    };
  }

  /** Decodes the downloads into the running graph. Effects come first, because they are needed first. */
  private async connect(graph: Graph): Promise<void> {
    const decode = async (name: SoundFile): Promise<AudioBuffer | null> => {
      try {
        const file = await this.files?.get(name);
        // Decoding detaches its input, and a recreated graph may need the download again.
        return file ? await graph.context.decodeAudioData(file.slice(0)) : null;
      } catch {
        return null;
      }
    };
    const effects = await decode('effects');
    if (this.graph !== graph) return;
    if (effects) {
      graph.effectsBuffer = effects;
      for (const loop of ['beam', 'hum', 'jet'] as const) {
        const { duration, start } = soundSprite.effects[loop];
        const gain = graph.context.createGain();
        gain.gain.value = LOOP_GAINS[loop] * (this.loopLevels.get(loop) ?? 0);
        gain.connect(graph.effects);
        this.startLoop(graph, effects, gain, start, duration, graph.context.currentTime);
        graph.loops.set(loop, gain);
      }
      if (this.pendingCue) this.play(this.pendingCue);
      this.pendingCue = null;
    }
    const [groove, melody] = await Promise.all([decode('music-groove'), decode('music-melody')]);
    if (this.graph !== graph) return;
    // One shared start time keeps the stems sample-aligned for the whole session.
    const at = graph.context.currentTime + 0.05;
    const createStem = (buffer: AudioBuffer): MusicStem => {
      const gain = graph.context.createGain();
      gain.gain.value = 0;
      gain.connect(graph.musicFilter);
      const { duration, start } = soundSprite.music;
      return { gain, source: this.startLoop(graph, buffer, gain, start, duration, at) };
    };
    if (groove) graph.groove = createStem(groove);
    if (melody) graph.melody = createStem(melody);
    this.applyMood(0.3);
  }

  private startLoop(
    graph: Graph,
    buffer: AudioBuffer,
    output: AudioNode,
    start: number,
    duration: number,
    at: number,
  ): AudioBufferSourceNode {
    const source = graph.context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = start;
    source.loopEnd = start + duration;
    source.connect(output);
    source.start(at, start);
    return source;
  }
}
