import { midiToFrequency, readScoreStep, STEPS_PER_BAR } from './MusicScore';

export type SoundCue =
  | 'coin'
  | 'death'
  | 'delivered'
  | 'graze'
  | 'missed'
  | 'pickup'
  | 'record'
  | 'speed-up'
  | 'start'
  | 'tap'
  | 'warning';

/** `calm` keeps the theme muffled behind menus and results; `run` opens it up. */
export type MusicMood = 'calm' | 'run';

const LOOKAHEAD_SECONDS = 0.2;
const BASE_BEATS_PER_MINUTE = 134;
const BEATS_PER_MINUTE_PER_TIER = 5;
const MUSIC_GAIN = 0.3;
const EFFECTS_GAIN = 0.55;
const THRUST_GAIN = 0.05;
const COIN_STREAK_SECONDS = 0.7;
const COIN_SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];

interface Tone {
  readonly at?: number;
  readonly duration: number;
  readonly from: number;
  readonly gain: number;
  readonly to?: number;
  readonly type: OscillatorType;
}

interface Graph {
  readonly context: AudioContext;
  readonly effects: GainNode;
  readonly master: GainNode;
  readonly music: GainNode;
  readonly musicFilter: BiquadFilterNode;
  readonly noise: AudioBuffer;
  readonly thrust: GainNode;
}

const createBrowserAudioContext = (): AudioContext | null =>
  typeof window === 'undefined' || typeof window.AudioContext !== 'function'
    ? null
    : new window.AudioContext({ latencyHint: 'interactive' });

/**
 * Application-level audio boundary. Every sound is synthesized, so the game ships no audio files.
 * Nothing here feeds gameplay: a browser without audio, or a muted player, runs the same game.
 */
export class AudioService {
  private graph: Graph | null = null;
  private muted = false;
  private paused = false;
  private mood: MusicMood = 'calm';
  private tier = 0;
  private nextStep = 0;
  private nextStepTime = 0;
  private coinStreak = 0;
  private lastCoinTime = Number.NEGATIVE_INFINITY;
  private thrusting = false;

  constructor(private readonly createContext = createBrowserAudioContext) {}

  /** Browsers only start audio inside a user gesture, so call this from one. Safe to repeat. */
  readonly unlock = (): void => {
    if (!this.graph) {
      try {
        const context = this.createContext();
        if (!context) return;
        this.graph = this.buildGraph(context);
      } catch {
        // Audio is optional: a device that refuses a context keeps the silent game.
        return;
      }
    }
    if (!this.paused) this.resumeContext();
  };

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyMaster();
  }

  setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    if (paused) void this.graph?.context.suspend().catch(() => undefined);
    else this.resumeContext();
  }

  setMood(mood: MusicMood, tier = 0): void {
    if (mood === 'run' && this.mood !== 'run') this.nextStep = 0;
    this.mood = mood;
    this.tier = tier;
    const graph = this.graph;
    graph?.musicFilter.frequency.setTargetAtTime(
      mood === 'run' ? 9_000 : 620,
      graph.context.currentTime,
      0.12,
    );
  }

  setThrust(active: boolean): void {
    if (this.thrusting === active) return;
    this.thrusting = active;
    this.graph?.thrust.gain.setTargetAtTime(
      active ? THRUST_GAIN : 0,
      this.graph.context.currentTime,
      active ? 0.03 : 0.08,
    );
  }

  /** Schedules the next slice of music; call once per rendered frame. */
  update(): void {
    const graph = this.graph;
    if (!graph || this.muted || this.paused || graph.context.state !== 'running') return;
    const now = graph.context.currentTime;
    if (this.nextStepTime < now) this.nextStepTime = now + 0.04;
    const beatsPerMinute =
      BASE_BEATS_PER_MINUTE + (this.mood === 'run' ? this.tier * BEATS_PER_MINUTE_PER_TIER : -20);
    const stepSeconds = 240 / beatsPerMinute / STEPS_PER_BAR;
    while (this.nextStepTime < now + LOOKAHEAD_SECONDS) {
      this.scheduleStep(graph, this.nextStep, this.nextStepTime, stepSeconds);
      this.nextStep += 1;
      this.nextStepTime += stepSeconds;
    }
  }

  play(cue: SoundCue): void {
    const graph = this.graph;
    if (!graph || this.muted || this.paused) return;
    switch (cue) {
      case 'coin': {
        const now = graph.context.currentTime;
        this.coinStreak = now - this.lastCoinTime < COIN_STREAK_SECONDS ? this.coinStreak + 1 : 0;
        this.lastCoinTime = now;
        const step = COIN_SCALE[Math.min(this.coinStreak, COIN_SCALE.length - 1)] ?? 0;
        const frequency = midiToFrequency(81 + step);
        this.tone({ type: 'square', from: frequency, duration: 0.05, gain: 0.1 });
        this.tone({ type: 'square', from: frequency * 1.5, duration: 0.11, gain: 0.09, at: 0.045 });
        break;
      }
      case 'graze':
        this.noise(0.16, 2_200, 6_500, 0.32);
        this.tone({ type: 'triangle', from: 880, to: 1_760, duration: 0.14, gain: 0.2 });
        break;
      case 'pickup':
        this.melody('square', [67, 72, 76], 0.07, 0.14);
        break;
      case 'delivered':
        this.melody('square', [72, 76, 79, 84], 0.09, 0.17);
        this.melody('triangle', [60, 64, 67, 72], 0.09, 0.3);
        this.tone({
          type: 'triangle',
          from: midiToFrequency(88),
          duration: 0.5,
          gain: 0.2,
          at: 0.36,
        });
        break;
      case 'missed':
        this.melody('triangle', [67, 63, 60], 0.13, 0.26);
        break;
      case 'death':
        this.noise(0.5, 1_800, 90, 0.7);
        this.tone({ type: 'sawtooth', from: 330, to: 55, duration: 0.55, gain: 0.26 });
        break;
      case 'record':
        this.melody('square', [72, 72, 72, 76, 79, 84], 0.1, 0.18);
        break;
      case 'speed-up':
        this.tone({ type: 'sawtooth', from: 220, to: 880, duration: 0.35, gain: 0.12 });
        this.melody('square', [76, 81], 0.12, 0.12);
        break;
      case 'start':
        this.noise(0.4, 300, 3_200, 0.36);
        this.melody('square', [60, 67, 72], 0.06, 0.13);
        break;
      case 'tap':
        this.tone({ type: 'triangle', from: 660, duration: 0.05, gain: 0.2 });
        break;
      case 'warning':
        this.melody('square', [83, 83], 0.12, 0.1);
        break;
    }
  }

  destroy(): void {
    void this.graph?.context.close().catch(() => undefined);
    this.graph = null;
    this.thrusting = false;
  }

  private resumeContext(): void {
    void this.graph?.context.resume().catch(() => undefined);
  }

  private applyMaster(): void {
    const graph = this.graph;
    graph?.master.gain.setTargetAtTime(this.muted ? 0 : 0.9, graph.context.currentTime, 0.02);
  }

  private buildGraph(context: AudioContext): Graph {
    const limiter = context.createDynamicsCompressor();
    limiter.connect(context.destination);
    const master = context.createGain();
    master.gain.value = this.muted ? 0 : 0.9;
    master.connect(limiter);

    const effects = context.createGain();
    effects.gain.value = EFFECTS_GAIN;
    effects.connect(master);
    const musicFilter = context.createBiquadFilter();
    musicFilter.type = 'lowpass';
    musicFilter.frequency.value = this.mood === 'run' ? 9_000 : 620;
    const music = context.createGain();
    music.gain.value = MUSIC_GAIN;
    music.connect(musicFilter).connect(master);

    const noise = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const samples = noise.getChannelData(0);
    // A tiny fixed generator: presentation noise must not touch the gameplay random stream.
    let seed = 0x2f6e2b1;
    for (let index = 0; index < samples.length; index += 1) {
      seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) | 0;
      samples[index] = seed / 0x8000_0000;
    }

    const thrust = context.createGain();
    thrust.gain.value = this.thrusting ? THRUST_GAIN : 0;
    thrust.connect(master);
    const thrustFilter = context.createBiquadFilter();
    thrustFilter.type = 'bandpass';
    thrustFilter.frequency.value = 520;
    thrustFilter.Q.value = 0.6;
    thrustFilter.connect(thrust);
    const thrustNoise = context.createBufferSource();
    thrustNoise.buffer = noise;
    thrustNoise.loop = true;
    thrustNoise.connect(thrustFilter);
    thrustNoise.start();

    return { context, effects, master, music, musicFilter, noise, thrust };
  }

  private scheduleStep(graph: Graph, step: number, at: number, stepSeconds: number): void {
    const note = readScoreStep(step);
    if (note.bass !== null) {
      this.voice(graph, graph.music, 'triangle', note.bass, at, stepSeconds * 1.7, 0.5);
    }
    this.voice(graph, graph.music, 'square', note.arpeggio, at, stepSeconds * 0.8, 0.05);
    if (note.lead !== null) {
      this.voice(graph, graph.music, 'square', note.lead, at, stepSeconds * 1.8, 0.15);
    }
    if (note.kick) this.drum(graph, at);
    if (note.snare) this.noiseVoice(graph, graph.music, at, 0.12, 1_800, 1_200, 0.32);
    if (note.hat) this.noiseVoice(graph, graph.music, at, 0.04, 8_000, 8_000, 0.18);
  }

  private voice(
    graph: Graph,
    output: AudioNode,
    type: OscillatorType,
    note: number,
    at: number,
    duration: number,
    gain: number,
  ): void {
    const frequency = midiToFrequency(note);
    this.oscillate(graph, output, { type, from: frequency, duration, gain }, at);
  }

  private drum(graph: Graph, at: number): void {
    const kick: Tone = { type: 'sine', from: 150, to: 42, duration: 0.14, gain: 0.8 };
    this.oscillate(graph, graph.music, kick, at);
  }

  private tone(tone: Tone): void {
    const graph = this.graph;
    if (graph)
      this.oscillate(graph, graph.effects, tone, graph.context.currentTime + (tone.at ?? 0));
  }

  private melody(
    type: OscillatorType,
    notes: ReadonlyArray<number>,
    spacing: number,
    gain: number,
  ): void {
    notes.forEach((note, index) => {
      this.tone({
        type,
        from: midiToFrequency(note),
        duration: spacing * 1.6,
        gain,
        at: index * spacing,
      });
    });
  }

  private oscillate(graph: Graph, output: AudioNode, tone: Tone, at: number): void {
    const oscillator = graph.context.createOscillator();
    oscillator.type = tone.type;
    oscillator.frequency.setValueAtTime(tone.from, at);
    if (tone.to !== undefined) {
      oscillator.frequency.exponentialRampToValueAtTime(tone.to, at + tone.duration);
    }
    this.playThroughEnvelope(graph, oscillator, output, at, tone.duration, tone.gain);
  }

  private noise(duration: number, from: number, to: number, gain: number): void {
    const graph = this.graph;
    if (!graph) return;
    this.noiseVoice(graph, graph.effects, graph.context.currentTime, duration, from, to, gain);
  }

  private noiseVoice(
    graph: Graph,
    output: AudioNode,
    at: number,
    duration: number,
    from: number,
    to: number,
    gain: number,
  ): void {
    const source = graph.context.createBufferSource();
    source.buffer = graph.noise;
    source.loop = true;
    const filter = graph.context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(from, at);
    filter.frequency.exponentialRampToValueAtTime(to, at + duration);
    source.connect(filter);
    this.playThroughEnvelope(graph, source, output, at, duration, gain, filter);
  }

  private playThroughEnvelope(
    graph: Graph,
    source: AudioScheduledSourceNode,
    output: AudioNode,
    at: number,
    duration: number,
    gain: number,
    tail: AudioNode = source,
  ): void {
    const envelope = graph.context.createGain();
    envelope.gain.setValueAtTime(0.0001, at);
    envelope.gain.linearRampToValueAtTime(gain, at + 0.004);
    envelope.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    tail.connect(envelope).connect(output);
    source.start(at);
    source.stop(at + duration + 0.02);
  }
}
