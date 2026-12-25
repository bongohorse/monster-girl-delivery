import { publicAssetUrl } from '../core/PublicAsset';
import generatedSounds from './generatedSounds.json';
import { listMusicFiles, type MusicMood, MusicPlayer } from './MusicPlayer';
import { SONGS, SOUND_SETS, type Song, type SoundSet } from './SoundOptions';
import soundSprite from './soundSprite.json';

export type SoundCue = Exclude<keyof typeof soundSprite.effects, SoundLoop>;
type SoundLoop = 'beam' | 'hum' | 'jet';

const LOOPS: ReadonlyArray<SoundLoop> = ['beam', 'hum', 'jet'];

/** Every set is one file with the same cues at places of its own. */
const EFFECTS: Readonly<
  Record<SoundSet, Readonly<{ file: string; markers: typeof soundSprite.effects }>>
> = {
  new: { file: 'effects-new', markers: generatedSounds.effects },
  old: { file: 'effects', markers: soundSprite.effects },
};

const MASTER_GAIN = 0.85;
const EFFECTS_GAIN = 0.8;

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

interface LoadedEffects {
  readonly buffer: AudioBuffer;
  readonly loops: ReadonlyMap<
    SoundLoop,
    Readonly<{ gain: GainNode; source: AudioBufferSourceNode }>
  >;
  readonly markers: typeof soundSprite.effects;
  readonly set: SoundSet;
}

interface Graph {
  readonly context: AudioContext;
  readonly effects: GainNode;
  /** Sounds that last as long as something in the run does. */
  readonly loops: GainNode;
  readonly master: GainNode;
  readonly music: MusicPlayer;
  loaded: LoadedEffects | null;
}

export interface AudioEnvironment {
  readonly createContext: () => AudioContext | null;
  readonly fetchFile: (url: string) => Promise<ArrayBuffer>;
}

/** Without a new byte for this long a download hangs and has to fail, so a later run can ask again. */
const DOWNLOAD_STALL_MILLISECONDS = 30_000;

const fetchFile = async (url: string): Promise<ArrayBuffer> => {
  const line = new AbortController();
  const hangUp = () => line.abort();
  let stall = setTimeout(hangUp, DOWNLOAD_STALL_MILLISECONDS);
  try {
    const response = await fetch(url, { signal: line.signal });
    if (!response.ok || !response.body) {
      throw new Error(`Sound file ${url} answered ${response.status}.`);
    }
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    const reader = response.body.getReader();
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      chunks.push(part.value);
      clearTimeout(stall);
      stall = setTimeout(hangUp, DOWNLOAD_STALL_MILLISECONDS);
    }
    return await new Blob(chunks).arrayBuffer();
  } finally {
    clearTimeout(stall);
  }
};

const browserEnvironment: AudioEnvironment = {
  createContext: () =>
    typeof window === 'undefined' || typeof window.AudioContext !== 'function'
      ? null
      : new window.AudioContext({ latencyHint: 'interactive' }),
  fetchFile,
};

/**
 * Application-level audio boundary. It plays the files written by `scripts/audio` and feeds
 * nothing back: a browser without audio, a failed download or a muted player runs the same game.
 */
export class AudioService {
  private readonly files = new Map<string, Promise<ArrayBuffer>>();
  private graph: Graph | null = null;
  /** The chosen effects are still on their way. */
  private loadingEffects = false;
  /** Length and last moment of each running streak. */
  private readonly streaks = new Map<SoundCue, Readonly<{ at: number; length: number }>>();
  private readonly loopLevels = new Map<SoundLoop, number>();
  private mood: MusicMood = 'calm';
  private muted = false;
  private paused = false;
  /** The latest cue asked for while the effects were still decoding. */
  private pendingCue: SoundCue | null = null;
  /** The player listens to a choice while the run stands still. */
  private previewing = false;
  private song: Song = SONGS[0];
  private soundSet: SoundSet = SOUND_SETS[0];
  private tier = 0;

  constructor(private readonly environment: AudioEnvironment = browserEnvironment) {}

  /**
   * Asks for every chosen sound that is still missing, so each run start gives a failed download
   * another chance. Safe to repeat. Playback still waits for the first gesture.
   */
  preload(): void {
    const { graph } = this;
    if (!graph) {
      for (const name of [EFFECTS[this.soundSet].file, ...listMusicFiles(this.song)]) {
        void this.download(name);
      }
      return;
    }
    // Effects are asked for first, because they are needed first, but nothing waits for them.
    if (!this.loadingEffects && graph.loaded?.set !== this.soundSet) void this.loadEffects(graph);
    void graph.music.choose(this.song);
  }

  /** `onKept` hears which set stays in use if the chosen one cannot be loaded. */
  setSoundSet(set: SoundSet, onKept?: (set: SoundSet) => void): void {
    this.soundSet = set;
    if (!this.graph) return;
    if (this.graph.loaded?.set === set) this.loadingEffects = false;
    else void this.loadEffects(this.graph, onKept);
  }

  /** `onKept` hears which song goes on if the chosen one cannot be loaded. */
  setSong(song: Song, onKept?: (song: Song) => void): void {
    this.song = song;
    void this.graph?.music.choose(song).then((kept) => {
      if (!kept) return;
      this.song = kept;
      onKept?.(kept);
    });
  }

  /** Plays music and one cue even though the game is paused, until it resumes or pauses again. */
  preview(cue: SoundCue): void {
    if (this.paused && this.graph) {
      this.previewing = true;
      this.graph.loops.gain.value = 0;
      this.resumeContext();
    }
    this.play(cue);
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
      // A new context runs at once, although the game may have been paused before it existed.
      if (this.isSilent()) this.suspendContext();
    }
    // Every press comes through here, but only an interrupted context needs waking.
    if (!this.isSilent() && this.graph.context.state !== 'running') this.resumeContext();
  };

  setMuted(muted: boolean): void {
    this.muted = muted;
    const graph = this.graph;
    graph?.master.gain.setTargetAtTime(muted ? 0 : MASTER_GAIN, graph.context.currentTime, 0.02);
  }

  setPaused(paused: boolean): void {
    if (this.paused === paused && !this.previewing) return;
    this.paused = paused;
    this.previewing = false;
    this.pendingCue = null;
    if (paused) this.suspendContext();
    else {
      if (this.graph) this.graph.loops.gain.value = 1;
      this.resumeContext();
    }
  }

  setMood(mood: MusicMood, tier = 0): void {
    this.mood = mood;
    this.tier = tier;
    this.graph?.music.setMood(mood, tier);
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
    if (!graph || this.muted || this.isSilent()) return;
    const effects = graph.loaded;
    if (!effects || (this.loadingEffects && this.previewing)) {
      // The tap that unlocks the sound also starts the run, so its cue would always be lost. A
      // choice waits for its own sound, but a run goes on with the loaded ones.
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
    const { duration, start } = effects.markers[cue];
    const source = graph.context.createBufferSource();
    source.buffer = effects.buffer;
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

  private isSilent(): boolean {
    return this.paused && !this.previewing;
  }

  private suspendContext(): void {
    void this.graph?.context.suspend().catch(() => undefined);
  }

  private resumeContext(): void {
    void this.graph?.context.resume().catch(() => undefined);
  }

  private setLoop(loop: SoundLoop, level: number, seconds: number): void {
    if ((this.loopLevels.get(loop) ?? 0) === level) return;
    this.loopLevels.set(loop, level);
    const graph = this.graph;
    graph?.loaded?.loops
      .get(loop)
      ?.gain.gain.setTargetAtTime(LOOP_GAINS[loop] * level, graph.context.currentTime, seconds);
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
    const loops = context.createGain();
    loops.connect(effects);
    const music = new MusicPlayer(context, master, (name, isWanted) =>
      this.decode(context, name, isWanted),
    );
    music.setMood(this.mood, this.tier);
    return { context, effects, loaded: null, loops, master, music };
  }

  /** One download per file, however often it is chosen; a failed one may be tried again. */
  private download(name: string): Promise<ArrayBuffer | null> {
    let file = this.files.get(name);
    if (!file) {
      file = this.environment.fetchFile(publicAssetUrl(`audio/${name}.mp3`));
      this.files.set(name, file);
    }
    return file.catch(() => {
      this.files.delete(name);
      return null;
    });
  }

  private async decode(
    context: AudioContext,
    name: string,
    isWanted: () => boolean,
  ): Promise<AudioBuffer | null> {
    const file = await this.download(name);
    // A decoded song takes about twenty megabytes, so a choice that is already over gets none.
    if (!file || !isWanted()) return null;
    try {
      // Decoding detaches its input, and a later choice may need the download again.
      return await context.decodeAudioData(file.slice(0));
    } catch {
      // Whatever arrived was no sound, so the next attempt has to download it again.
      this.files.delete(name);
      return null;
    }
  }

  /** Puts the chosen effects in place of the loaded ones, which stay if the new ones fail. */
  private async loadEffects(graph: Graph, onKept?: (set: SoundSet) => void): Promise<void> {
    const set = this.soundSet;
    const { file, markers } = EFFECTS[set];
    this.loadingEffects = true;
    const buffer = await this.decode(graph.context, file, () => this.soundSet === set);
    // A later choice or a new graph finishes the loading itself.
    if (this.graph !== graph || this.soundSet !== set || graph.loaded?.set === set) return;
    this.loadingEffects = false;
    if (buffer) {
      for (const { gain, source } of graph.loaded?.loops.values() ?? []) {
        source.stop();
        gain.disconnect();
      }
      const loops = new Map(
        LOOPS.map((loop) => [loop, this.startLoop(graph, buffer, loop, markers[loop])]),
      );
      graph.loaded = { buffer, loops, markers, set };
    } else if (graph.loaded) {
      this.soundSet = graph.loaded.set;
      onKept?.(graph.loaded.set);
    }
    const cue = this.pendingCue;
    this.pendingCue = null;
    if (cue && graph.loaded) this.play(cue);
  }

  private startLoop(
    { context, loops }: Graph,
    buffer: AudioBuffer,
    loop: SoundLoop,
    { duration, start }: Readonly<{ duration: number; start: number }>,
  ) {
    const gain = context.createGain();
    gain.gain.value = LOOP_GAINS[loop] * (this.loopLevels.get(loop) ?? 0);
    gain.connect(loops);
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = start;
    source.loopEnd = start + duration;
    source.connect(gain);
    source.start(context.currentTime, start);
    return { gain, source };
  }
}
