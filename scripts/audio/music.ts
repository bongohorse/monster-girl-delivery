import {
  addReverb,
  addVoice,
  frequencyOf,
  highPass,
  master,
  SAMPLE_RATE,
  seconds,
  Track,
  type Voice,
} from './synth';

/**
 * "Nachtschicht": the original run theme, 32 bars of funk in D minor. It is rendered as two stems
 * of identical length, so the game can start the groove under the melody when a run begins.
 */
export const BEATS_PER_MINUTE = 136;
export const BARS = 32;
const STEP = 60 / BEATS_PER_MINUTE / 4;
const STEPS_PER_BAR = 16;
export const LOOP_SECONDS = BARS * STEPS_PER_BAR * STEP;

type Note = readonly [step: number, midi: number, length: number];

interface Chord {
  readonly bass: number;
  readonly tones: ReadonlyArray<number>;
}
const chord = (bass: number, ...tones: number[]): Chord => ({ bass, tones });
const Dm = chord(38, 62, 65, 69, 72);
const G7 = chord(43, 62, 65, 67, 71);
const Bb = chord(46, 62, 65, 70, 74);
const C7 = chord(36, 64, 67, 70, 72);
const A7 = chord(45, 61, 64, 67, 69);
const Am = chord(45, 60, 64, 67, 69);
const Gm = chord(43, 62, 65, 67, 70);
const F = chord(41, 60, 65, 69, 72);

const VERSE = [Dm, Dm, G7, G7, Bb, C7, Dm, A7];
const CHORUS = [Bb, C7, Am, Dm, Gm, C7, F, A7];
const BRIDGE = [Dm, Dm, Bb, Bb, Gm, Gm, A7, A7];
const HARMONY = [...VERSE, ...CHORUS, ...VERSE, ...BRIDGE];

const HOOK: ReadonlyArray<ReadonlyArray<Note>> = [
  [
    [0, 74, 3],
    [3, 77, 3],
    [6, 79, 2],
    [8, 81, 4],
    [12, 79, 2],
    [14, 77, 2],
  ],
  [
    [0, 74, 3],
    [3, 72, 3],
    [6, 74, 6],
  ],
  [
    [0, 74, 3],
    [3, 77, 3],
    [6, 79, 2],
    [8, 83, 4],
    [12, 81, 2],
    [14, 79, 2],
  ],
  [
    [0, 77, 3],
    [3, 74, 3],
    [6, 79, 6],
  ],
  [
    [0, 82, 3],
    [3, 81, 3],
    [6, 77, 2],
    [8, 74, 4],
    [12, 77, 2],
    [14, 74, 2],
  ],
  [
    [0, 76, 3],
    [3, 79, 3],
    [6, 84, 4],
    [10, 82, 2],
    [12, 79, 4],
  ],
  [
    [0, 81, 4],
    [4, 77, 2],
    [6, 74, 2],
    [8, 77, 3],
    [11, 79, 3],
    [14, 80, 2],
  ],
  [
    [0, 81, 6],
    [8, 76, 2],
    [10, 79, 2],
    [12, 81, 3],
  ],
];
const REFRAIN: ReadonlyArray<ReadonlyArray<Note>> = [
  [
    [0, 74, 6],
    [6, 77, 2],
    [8, 81, 8],
  ],
  [
    [0, 79, 6],
    [6, 76, 2],
    [8, 72, 6],
  ],
  [
    [0, 72, 6],
    [6, 76, 2],
    [8, 79, 8],
  ],
  [
    [0, 77, 6],
    [6, 76, 2],
    [8, 74, 6],
  ],
  [
    [0, 70, 6],
    [6, 74, 2],
    [8, 77, 8],
  ],
  [
    [0, 76, 6],
    [6, 79, 2],
    [8, 82, 6],
  ],
  [
    [0, 81, 8],
    [8, 84, 8],
  ],
  [
    [0, 85, 4],
    [4, 81, 4],
    [8, 76, 4],
    [12, 81, 4],
  ],
];
/** Octave-jumping sixteenths; the offset is added to the chord root. */
const BASS_VERSE: ReadonlyArray<Note> = [
  [0, 0, 2],
  [3, 12, 1],
  [4, 0, 1],
  [6, 10, 1],
  [7, 12, 1],
  [8, 0, 2],
  [10, 7, 1],
  [11, 0, 1],
  [14, 10, 1],
  [15, 12, 1],
];
const BASS_CHORUS: ReadonlyArray<Note> = [
  [0, 0, 1],
  [2, 12, 1],
  [4, 0, 1],
  [6, 12, 1],
  [8, 0, 1],
  [10, 12, 1],
  [12, 0, 1],
  [13, 7, 1],
  [14, 12, 1],
];
const CLAV_STEPS = [2, 5, 7, 10, 13, 15];

const stepAt = (bar: number, step: number): number => {
  // A little swing on every second sixteenth keeps the loop from sounding mechanical.
  const swing = step % 2 === 1 ? 0.09 : 0;
  return (bar * STEPS_PER_BAR + step + swing) * STEP;
};

const isBridge = (bar: number): boolean => bar >= 24;
const isBuild = (bar: number): boolean => bar >= 28;

const addDrums = (track: Track, room: Track): void => {
  const kick = (time: number, gain = 1): void => {
    addVoice(
      track,
      {
        attack: 0.001,
        decay: 0.12,
        duration: 0.3,
        from: 180,
        gain: 0.9 * gain,
        glide: 0.06,
        start: time,
        to: 54,
        wave: 'sine',
      },
      true,
    );
    addVoice(
      track,
      {
        attack: 0.0005,
        decay: 0.008,
        duration: 0.03,
        filter: { from: 3_200, kind: 'band' },
        from: 1,
        gain: 0.55 * gain,
        start: time,
        wave: 'noise',
      },
      true,
    );
  };
  const snare = (time: number, gain = 1): void => {
    for (const target of [track, room]) {
      const level = gain * (target === room ? 0.5 : 1);
      addVoice(
        target,
        {
          attack: 0.001,
          decay: 0.07,
          duration: 0.2,
          filter: { from: 2_300, kind: 'band', resonance: 0.6 },
          from: 1,
          gain: 1.05 * level,
          start: time,
          wave: 'noise',
        },
        true,
      );
      addVoice(
        target,
        {
          attack: 0.001,
          decay: 0.05,
          duration: 0.14,
          from: 240,
          gain: 0.5 * level,
          glide: 0.05,
          start: time,
          to: 180,
          wave: 'triangle',
        },
        true,
      );
      addVoice(
        target,
        {
          attack: 0.001,
          decay: 0.045,
          duration: 0.14,
          filter: { from: 6_500, kind: 'high' },
          from: 1,
          gain: 0.3 * level,
          start: time,
          wave: 'noise',
        },
        true,
      );
    }
  };
  const hat = (time: number, gain: number, open = false): void =>
    addVoice(
      track,
      {
        attack: 0.001,
        decay: open ? 0.09 : 0.022,
        duration: open ? 0.2 : 0.06,
        filter: { from: 8_200, kind: 'high' },
        from: 1,
        gain,
        pan: 0.22,
        start: time,
        wave: 'noise',
      },
      true,
    );
  const clap = (time: number): void => {
    for (const delay of [0, 0.011, 0.023]) {
      addVoice(
        room,
        {
          attack: 0.001,
          decay: 0.035,
          duration: 0.1,
          filter: { from: 1_500, kind: 'band', resonance: 0.9 },
          from: 1,
          gain: 0.42,
          pan: -0.1,
          start: time + delay,
          wave: 'noise',
        },
        true,
      );
      addVoice(
        track,
        {
          attack: 0.001,
          decay: 0.035,
          duration: 0.1,
          filter: { from: 1_500, kind: 'band', resonance: 0.9 },
          from: 1,
          gain: 0.4,
          pan: -0.1,
          start: time + delay,
          wave: 'noise',
        },
        true,
      );
    }
  };
  const tom = (time: number, from: number, pan: number): void =>
    addVoice(
      track,
      {
        attack: 0.001,
        decay: 0.11,
        duration: 0.26,
        from,
        gain: 0.6,
        glide: 0.12,
        pan,
        start: time,
        to: from * 0.6,
        wave: 'sine',
      },
      true,
    );

  for (let bar = 0; bar < BARS; bar += 1) {
    const fill = bar % 8 === 7;
    if (isBuild(bar)) {
      // Snare roll that doubles into the return of the hook.
      const spacing = bar < 30 ? 4 : bar < 31 ? 2 : 1;
      for (let step = 0; step < 16; step += spacing) {
        snare(stepAt(bar, step), 0.35 + ((bar - 28) * 16 + step) / 110);
      }
      for (const step of [0, 4, 8, 12]) kick(stepAt(bar, step), 0.9);
      continue;
    }
    const half = isBridge(bar);
    for (const step of half ? [0, 7, 10] : [0, 4, 7, 8, 12])
      kick(stepAt(bar, step), step === 7 ? 0.7 : 1);
    for (const step of half ? [8] : [4, 12]) {
      snare(stepAt(bar, step));
      if (bar >= 8) clap(stepAt(bar, step));
    }
    if (!half) snare(stepAt(bar, 9), 0.18);
    for (let step = 0; step < 16; step += 1) {
      const accent = step % 4 === 2;
      hat(
        stepAt(bar, step),
        accent ? 0.3 : step % 2 === 0 ? 0.17 : 0.1,
        accent && bar % 2 === 1 && step === 14,
      );
    }
    if (fill) {
      [
        [10, 210, -0.4],
        [11, 210, -0.4],
        [12, 165, 0],
        [13, 165, 0],
        [14, 125, 0.4],
        [15, 125, 0.4],
      ].forEach(([step = 0, from = 0, pan = 0]) => {
        tom(stepAt(bar, step), from, pan);
      });
    }
  }
};

const addBass = (track: Track): void => {
  HARMONY.forEach(({ bass }, bar) => {
    const pattern = bar >= 8 && bar < 16 ? BASS_CHORUS : BASS_VERSE;
    if (isBuild(bar)) {
      for (let step = 0; step < 16; step += 2) {
        addVoice(
          track,
          {
            decay: 0.2,
            duration: STEP * 1.5,
            filter: {
              fall: 0.12,
              from: 500 + (bar - 28) * 500,
              kind: 'low',
              resonance: 1.6,
              to: 260,
            },
            from: frequencyOf(bass),
            gain: 0.5,
            start: stepAt(bar, step),
            wave: 'saw',
          },
          true,
        );
      }
      return;
    }
    for (const [step, offset, length] of pattern) {
      const start = stepAt(bar, step);
      const from = frequencyOf(bass + offset);
      const high = offset >= 10;
      addVoice(
        track,
        {
          decay: high ? 0.1 : 0.22,
          duration: length * STEP * 0.92,
          filter: { fall: 0.09, from: high ? 3_400 : 1_900, kind: 'low', resonance: 2.2, to: 320 },
          from,
          gain: high ? 0.42 : 0.52,
          release: 0.02,
          start,
          wave: 'saw',
        },
        true,
      );
      addVoice(
        track,
        {
          decay: 0.3,
          duration: length * STEP * 0.9,
          from: high ? from / 2 : from,
          gain: high ? 0.14 : 0.36,
          release: 0.02,
          start,
          wave: 'sine',
        },
        true,
      );
    }
  });
};

const addClav = (track: Track): void => {
  HARMONY.forEach(({ tones }, bar) => {
    if (isBuild(bar)) return;
    for (const step of CLAV_STEPS) {
      const accent = step === 7 || step === 13;
      for (const tone of tones.slice(0, 3)) {
        addVoice(
          track,
          {
            decay: 0.05,
            duration: STEP * (accent ? 0.95 : 0.5),
            filter: {
              fall: 0.08,
              from: accent ? 5_200 : 3_600,
              kind: 'band',
              resonance: 1.1,
              to: 1_900,
            },
            from: frequencyOf(tone),
            gain: accent ? 0.34 : 0.24,
            pan: 0.42,
            pulseWidth: 0.18,
            release: 0.015,
            start: stepAt(bar, step),
            wave: 'pulse',
          },
          true,
        );
      }
    }
  });
};

const addBrass = (track: Track): void => {
  const stab = (
    bar: number,
    step: number,
    tones: ReadonlyArray<number>,
    length: number,
    gain: number,
  ) => {
    for (const tone of tones) {
      addVoice(
        track,
        {
          attack: 0.012,
          decay: 0.5,
          duration: length * STEP,
          filter: { fall: 0.05, from: 900, kind: 'low', resonance: 0.9, to: 6_500 },
          from: frequencyOf(tone) * 0.985,
          gain,
          glide: 0.035,
          release: 0.05,
          start: stepAt(bar, step),
          to: frequencyOf(tone),
          unison: { cents: 11, count: 3, width: 0.55 },
          wave: 'saw',
        },
        true,
      );
    }
  };
  HARMONY.forEach(({ tones }, bar) => {
    if (bar >= 8 && bar < 16) {
      stab(bar, 0, tones, 3, 0.13);
      stab(bar, 6, tones, 1.4, 0.12);
      return;
    }
    if (bar >= 16 && bar < 24) {
      if (bar % 2 === 1) {
        stab(bar, 10, tones, 1.2, 0.14);
        stab(bar, 13, tones, 2.4, 0.14);
      }
      return;
    }
    if (isBridge(bar) && !isBuild(bar)) stab(bar, 0, tones, 12, 0.08);
    if (bar === 31) stab(bar, 12, tones, 3, 0.17);
  });
};

const addLead = (track: Track): void => {
  const sing = (bar: number, [step, midi, length]: Note, gain: number, octave = 0): void => {
    const from = frequencyOf(midi + octave);
    const base: Omit<Voice, 'gain' | 'wave'> = {
      attack: 0.008,
      decay: 1.4,
      duration: length * STEP * 0.9,
      from: from * 0.97,
      glide: 0.03,
      release: 0.06,
      start: stepAt(bar, step),
      to: from,
      vibrato: { cents: 16, delay: 0.14, rate: 5.6 },
    };
    addVoice(
      track,
      {
        ...base,
        filter: { fall: 0.12, from: 9_000, kind: 'low', resonance: 1.1, to: 4_600 },
        gain: gain * 0.7,
        unison: { cents: 7, count: 2, width: 0.25 },
        wave: 'saw',
      },
      true,
    );
    addVoice(
      track,
      {
        ...base,
        filter: { from: 5_500, kind: 'low' },
        gain: gain * 0.36,
        pulseWidth: 0.32,
        wave: 'pulse',
      },
      true,
    );
  };
  const bell = (time: number, midi: number, gain: number, pan: number): void => {
    addVoice(
      track,
      {
        attack: 0.001,
        decay: 0.22,
        duration: 0.7,
        from: frequencyOf(midi),
        gain,
        pan,
        start: time,
        wave: 'sine',
      },
      true,
    );
    addVoice(
      track,
      {
        attack: 0.001,
        decay: 0.09,
        duration: 0.3,
        from: frequencyOf(midi) * 2.76,
        gain: gain * 0.45,
        pan,
        start: time,
        wave: 'sine',
      },
      true,
    );
  };
  HOOK.forEach((notes, index) => {
    for (const note of notes) sing(index, note, 0.36);
    for (const note of notes) {
      sing(16 + index, note, 0.33);
      // The second verse answers with bells one octave above.
      bell(stepAt(16 + index, note[0]), note[1] + 12, 0.13, -0.35);
    }
  });
  REFRAIN.forEach((notes, index) => {
    for (const note of notes) {
      sing(8 + index, note, 0.34);
      sing(8 + index, note, 0.16, -12);
    }
  });
  HARMONY.forEach(({ tones }, bar) => {
    if (!isBridge(bar)) return;
    for (let step = 0; step < 16; step += 2) {
      const tone = tones[(step / 2) % tones.length] ?? 62;
      bell(
        stepAt(bar, step),
        tone + 12 + (step % 8 === 6 ? 12 : 0),
        0.13 + (bar - 24) * 0.008,
        step % 4 === 0 ? -0.45 : 0.45,
      );
    }
  });
};

/** Dotted echoes that travel from side to side. */
const addEcho = (track: Track, source: Track, gain: number): void => {
  const delay = seconds(STEP * 3);
  for (let repeat = 1; repeat <= 3; repeat += 1) {
    const level = gain * 0.45 ** (repeat - 1);
    const leftLevel = repeat % 2 === 1 ? level : level * 0.35;
    const rightLevel = repeat % 2 === 1 ? level * 0.35 : level;
    for (let index = 0; index < track.length; index += 1) {
      const from = (index - delay * repeat + track.length * 2) % track.length;
      const mono = ((source.left[from] ?? 0) + (source.right[from] ?? 0)) / 2;
      track.left[index] = (track.left[index] ?? 0) + mono * leftLevel;
      track.right[index] = (track.right[index] ?? 0) + mono * rightLevel;
    }
  }
};

/** Everything but the drums ducks under the kick, which gives the loop its bounce. */
const duck = (track: Track, depth: number): void => {
  const gains = new Float32Array(track.length).fill(1);
  for (let bar = 0; bar < BARS; bar += 1) {
    for (const step of [0, 4, 8, 12]) {
      const start = seconds(stepAt(bar, step));
      const length = seconds(0.16);
      for (let index = 0; index < length && start + index < gains.length; index += 1) {
        gains[start + index] = 1 - depth * (1 - index / length) ** 2;
      }
    }
  }
  track.map((value, index) => value * (gains[index] ?? 1));
};

export interface MusicStems {
  readonly groove: Track;
  readonly melody: Track;
}

export const renderMusic = (): MusicStems => {
  const length = Math.round(LOOP_SECONDS * SAMPLE_RATE);
  const create = () => new Track(length);

  const groove = create();
  const drums = create();
  const drumRoom = create();
  addDrums(drums, drumRoom);
  const bass = create();
  addBass(bass);
  duck(bass, 0.55);
  groove.mix(drums, 1);
  addReverb(groove, drumRoom, { decay: 0.7, gain: 0.9, wrap: true });
  groove.mix(bass, 0.95);
  highPass(groove, 42);
  master(groove, 0.2);

  const melody = create();
  const clav = create();
  addClav(clav);
  const brass = create();
  addBrass(brass);
  const lead = create();
  addLead(lead);
  melody.mix(clav, 1);
  melody.mix(brass, 1);
  melody.mix(lead, 1);
  addEcho(melody, lead, 0.24);
  duck(melody, 0.3);
  const room = create();
  room.mix(brass, 0.7);
  room.mix(lead, 0.8);
  room.mix(clav, 0.3);
  addReverb(melody, room, { decay: 1.6, gain: 0.75, wrap: true });
  highPass(melody, 230);
  master(melody, 0.13);
  return { groove, melody };
};
