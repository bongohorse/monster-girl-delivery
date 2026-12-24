/** Small offline synthesizer: everything the game plays is composed and rendered from here. */
export const SAMPLE_RATE = 44_100;

export const seconds = (time: number): number => Math.round(time * SAMPLE_RATE);
export const frequencyOf = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

/** Deterministic noise, so a rebuild produces the same files. */
export const createNoise = (seed: number) => {
  let state = seed | 0 || 1;
  return (): number => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return state / 0x8000_0000;
  };
};

/** Stereo mix buffer. */
export class Track {
  readonly left: Float32Array;
  readonly right: Float32Array;

  constructor(readonly length: number) {
    this.left = new Float32Array(length);
    this.right = new Float32Array(length);
  }

  /** `wrap` folds tails over the end back to the start, which makes a loop seamless. */
  add(index: number, value: number, pan: number, wrap: boolean): void {
    let at = index;
    if (at >= this.length) {
      if (!wrap) return;
      at %= this.length;
    }
    const angle = ((pan + 1) * Math.PI) / 4;
    this.left[at] = (this.left[at] ?? 0) + value * Math.cos(angle) * Math.SQRT2;
    this.right[at] = (this.right[at] ?? 0) + value * Math.sin(angle) * Math.SQRT2;
  }

  mix(other: Track, gain = 1): void {
    for (let index = 0; index < this.length; index += 1) {
      this.left[index] = (this.left[index] ?? 0) + (other.left[index] ?? 0) * gain;
      this.right[index] = (this.right[index] ?? 0) + (other.right[index] ?? 0) * gain;
    }
  }

  map(transform: (value: number, index: number) => number): void {
    for (const channel of [this.left, this.right]) {
      for (let index = 0; index < channel.length; index += 1) {
        channel[index] = transform(channel[index] ?? 0, index);
      }
    }
  }
}

export type Wave = 'noise' | 'pulse' | 'saw' | 'sine' | 'square' | 'triangle';
export type FilterKind = 'band' | 'high' | 'low';

export interface Voice {
  readonly attack?: number;
  /** Seconds until the level has fallen to a third; omit it for a held note. */
  readonly decay?: number;
  readonly duration: number;
  readonly filter?: Readonly<{
    /** Seconds for the sweep from `from` to `to`. */
    fall?: number;
    from: number;
    kind: FilterKind;
    resonance?: number;
    to?: number;
  }>;
  readonly from: number;
  readonly gain: number;
  readonly pan?: number;
  readonly pulseWidth?: number;
  readonly release?: number;
  readonly start: number;
  /** Target frequency of a glide, reached after `glide` seconds (default: the whole duration). */
  readonly to?: number;
  readonly glide?: number;
  /** Detuned copies, spread over the stereo field. */
  readonly unison?: Readonly<{ cents: number; count: number; width?: number }>;
  readonly vibrato?: Readonly<{ cents: number; delay?: number; rate: number }>;
  readonly wave: Wave;
}

const polyBlep = (phase: number, step: number): number => {
  if (phase < step) {
    const t = phase / step;
    return t + t - t * t - 1;
  }
  if (phase > 1 - step) {
    const t = (phase - 1) / step;
    return t * t + t + t + 1;
  }
  return 0;
};

const oscillate = (wave: Wave, phase: number, step: number, width: number): number => {
  switch (wave) {
    case 'sine':
      return Math.sin(phase * Math.PI * 2);
    case 'triangle':
      return 1 - 4 * Math.abs(((phase + 0.25) % 1) - 0.5);
    case 'saw':
      return 2 * phase - 1 - polyBlep(phase, step);
    default: {
      const share = wave === 'square' ? 0.5 : width;
      const shifted = (phase + 1 - share) % 1;
      return (phase < share ? 1 : -1) + polyBlep(phase, step) - polyBlep(shifted, step);
    }
  }
};

let noiseSerial = 0;

export const addVoice = (track: Track, voice: Readonly<Voice>, wrap = false): void => {
  const { duration, filter, from, gain, to, wave } = voice;
  const attack = Math.max(0.0015, voice.attack ?? 0.003);
  const release = Math.max(0.004, voice.release ?? 0.03);
  const glide = voice.glide ?? duration;
  const copies = voice.unison?.count ?? 1;
  const cents = voice.unison?.cents ?? 0;
  const width = voice.unison?.width ?? 0;
  const first = seconds(voice.start);
  const total = seconds(duration + release);
  noiseSerial += 1;
  for (let copy = 0; copy < copies; copy += 1) {
    const offset = copies === 1 ? 0 : (copy / (copies - 1)) * 2 - 1;
    const detune = 2 ** ((offset * cents) / 1_200);
    const pan = Math.max(-1, Math.min(1, (voice.pan ?? 0) + offset * width));
    const noise = createNoise(noiseSerial * 7_919 + copy * 104_729);
    let phase = (copy * 0.37) % 1;
    let low = 0;
    let band = 0;
    for (let index = 0; index < total; index += 1) {
      const time = index / SAMPLE_RATE;
      let frequency =
        to === undefined ? from : from * (to / from) ** Math.min(1, time / Math.max(0.001, glide));
      if (voice.vibrato) {
        const depth = Math.min(1, Math.max(0, time - (voice.vibrato.delay ?? 0)) * 6);
        frequency *=
          2 **
          ((Math.sin(time * Math.PI * 2 * voice.vibrato.rate) * voice.vibrato.cents * depth) /
            1_200);
      }
      const step = Math.min(0.49, (frequency * detune) / SAMPLE_RATE);
      phase = (phase + step) % 1;
      let value =
        wave === 'noise' ? noise() : oscillate(wave, phase, step, voice.pulseWidth ?? 0.25);
      if (filter) {
        const sweep = filter.to === undefined ? 0 : Math.min(1, time / (filter.fall ?? duration));
        const cutoff = filter.from * ((filter.to ?? filter.from) / filter.from) ** sweep;
        // Two half steps keep the state-variable filter stable up to high cutoffs.
        const coefficient = 2 * Math.sin((Math.PI * Math.min(cutoff, 15_000)) / (SAMPLE_RATE * 2));
        const damping = 1 / (filter.resonance ?? 0.8);
        let high = 0;
        for (let pass = 0; pass < 2; pass += 1) {
          high = value - low - damping * band;
          band += coefficient * high;
          low += coefficient * band;
        }
        value = filter.kind === 'low' ? low : filter.kind === 'band' ? band * damping : high;
      }
      const rise = Math.min(1, time / attack);
      const fall = voice.decay ? Math.exp(-Math.max(0, time - attack) / voice.decay) : 1;
      const fade = time > duration ? Math.max(0, 1 - (time - duration) / release) : 1;
      track.add(first + index, (value * rise * fall * fade * gain) / Math.sqrt(copies), pan, wrap);
    }
  }
};

/** Dense synthetic room. The loop variant lets the tail run around the end. */
export const addReverb = (
  track: Track,
  source: Track,
  { decay, gain, wrap = false }: Readonly<{ decay: number; gain: number; wrap?: boolean }>,
): void => {
  const channels = [
    { combs: [1_557, 1_617, 1_491, 1_422, 1_277, 1_356], input: source.left, output: track.left },
    { combs: [1_580, 1_640, 1_514, 1_445, 1_300, 1_379], input: source.right, output: track.right },
  ];
  for (const { combs, input, output } of channels) {
    const lines = combs.map((size) => ({
      buffer: new Float32Array(size),
      feedback: 10 ** ((-3 * size) / (decay * SAMPLE_RATE)),
      smooth: 0,
      write: 0,
    }));
    const passes = [225, 556, 441, 341].map((size) => ({
      buffer: new Float32Array(size),
      write: 0,
    }));
    const length = input.length;
    const total = wrap ? length + seconds(decay) : length;
    for (let index = 0; index < total; index += 1) {
      const dry = (input[index % length] ?? 0) * 0.16;
      let sum = 0;
      for (const line of lines) {
        const delayed = line.buffer[line.write] ?? 0;
        line.smooth = delayed * 0.72 + line.smooth * 0.28;
        line.buffer[line.write] = dry + line.smooth * line.feedback;
        line.write = (line.write + 1) % line.buffer.length;
        sum += delayed;
      }
      for (const pass of passes) {
        const delayed = pass.buffer[pass.write] ?? 0;
        pass.buffer[pass.write] = sum + delayed * 0.5;
        pass.write = (pass.write + 1) % pass.buffer.length;
        sum = delayed - sum * 0.5;
      }
      // The first round of a loop only fills the room.
      if (!wrap || index >= total - length) {
        const at = index % length;
        output[at] = (output[at] ?? 0) + sum * gain;
      }
    }
  }
};

/** One-pole high-pass; keeps rumble out of parts that do not need it. */
export const highPass = (track: Track, cutoff: number): void => {
  const coefficient = Math.exp((-2 * Math.PI * cutoff) / SAMPLE_RATE);
  for (const channel of [track.left, track.right]) {
    let low = 0;
    for (let index = 0; index < channel.length; index += 1) {
      const value = channel[index] ?? 0;
      low = value * (1 - coefficient) + low * coefficient;
      channel[index] = value - low;
    }
  }
};

const rootMeanSquare = ({ left, right }: Track): number => {
  let sum = 0;
  for (let index = 0; index < left.length; index += 1) {
    sum += (left[index] ?? 0) ** 2 + (right[index] ?? 0) ** 2;
  }
  return Math.sqrt(sum / (left.length * 2));
};

/** Drives a mix to the requested loudness and rounds the peaks off instead of clipping them. */
export const drive = (track: Track, target: number, measure: (track: Track) => number): void => {
  let gain = target / Math.max(1e-6, measure(track));
  const source = { left: track.left.slice(), right: track.right.slice() };
  for (let round = 0; round < 4; round += 1) {
    track.left.set(source.left);
    track.right.set(source.right);
    track.map((value) => Math.tanh(value * gain) * 0.97);
    gain *= target / Math.max(1e-6, measure(track));
  }
};

export const master = (track: Track, targetRms: number): void =>
  drive(track, targetRms, rootMeanSquare);

/** 16-bit PCM file. */
export const encodeWav = (channels: ReadonlyArray<Float32Array>): Buffer => {
  const frames = channels[0]?.length ?? 0;
  const block = channels.length * 2;
  const file = Buffer.alloc(44 + frames * block);
  file.write('RIFF', 0);
  file.writeUInt32LE(36 + frames * block, 4);
  file.write('WAVEfmt ', 8);
  file.writeUInt32LE(16, 16);
  file.writeUInt16LE(1, 20);
  file.writeUInt16LE(channels.length, 22);
  file.writeUInt32LE(SAMPLE_RATE, 24);
  file.writeUInt32LE(SAMPLE_RATE * block, 28);
  file.writeUInt16LE(block, 32);
  file.writeUInt16LE(16, 34);
  file.write('data', 36);
  file.writeUInt32LE(frames * block, 40);
  for (let frame = 0; frame < frames; frame += 1) {
    channels.forEach((channel, index) => {
      const value = Math.max(-1, Math.min(1, channel[frame] ?? 0));
      file.writeInt16LE(Math.round(value * 32_767), 44 + frame * block + index * 2);
    });
  }
  return file;
};
