import {
  addReverb,
  addVoice,
  createNoise,
  frequencyOf,
  master,
  SAMPLE_RATE,
  seconds,
  Track,
  type Voice,
} from './synth';

/**
 * Sound effects of the run. Rewards sit high and bright, danger sits in the rough middle, impacts
 * own the low end, so the player hears the difference without looking.
 */
export interface SoundEffect {
  /** Cues that repeat seamlessly while they are active. */
  readonly loop?: boolean;
  readonly name: string;
  readonly track: Track;
}

/** Mono loudness target per effect, relative to the mix. */
const create = (
  name: string,
  duration: number,
  loudness: number,
  draw: (track: Track, room: Track, loop: boolean) => void,
  { loop = false, room = 0 }: Readonly<{ loop?: boolean; room?: number }> = {},
): SoundEffect => {
  const track = new Track(seconds(duration));
  const wet = new Track(track.length);
  draw(track, wet, loop);
  if (room > 0) {
    wet.mix(track);
    addReverb(track, wet, { decay: 0.9, gain: room, wrap: loop });
  }
  master(track, loudness);
  if (!loop) {
    const fade = seconds(0.03);
    track.map((value, index) => value * Math.min(1, (track.length - index) / fade));
  }
  return { loop, name, track };
};

const noise = (track: Track, voice: Omit<Voice, 'from' | 'wave'>, loop = false): void =>
  addVoice(track, { ...voice, from: 1, wave: 'noise' }, loop);

const ping = (track: Track, start: number, midi: number, gain: number, decay = 0.16): void => {
  const from = frequencyOf(midi);
  addVoice(track, {
    attack: 0.001,
    decay,
    duration: decay * 4,
    from,
    gain,
    start,
    wave: 'triangle',
  });
  addVoice(track, {
    attack: 0.001,
    decay: decay * 0.5,
    duration: decay * 2,
    from: from * 2.01,
    gain: gain * 0.5,
    start,
    wave: 'sine',
  });
  addVoice(track, {
    attack: 0.0005,
    decay: 0.012,
    duration: 0.05,
    from: from * 5.4,
    gain: gain * 0.4,
    start,
    wave: 'sine',
  });
};

const brass = (
  track: Track,
  start: number,
  notes: ReadonlyArray<number>,
  length: number,
  gain: number,
): void => {
  for (const midi of notes) {
    const to = frequencyOf(midi);
    addVoice(track, {
      attack: 0.01,
      decay: length * 1.6,
      duration: length,
      filter: { fall: 0.05, from: 1_100, kind: 'low', to: 5_200 },
      from: to * 0.97,
      gain,
      glide: 0.03,
      release: 0.06,
      start,
      to,
      unison: { cents: 12, count: 3 },
      wave: 'saw',
    });
  }
};

const boom = (track: Track, start: number, gain: number): void => {
  addVoice(track, {
    attack: 0.001,
    decay: 0.2,
    duration: 0.6,
    from: 190,
    gain,
    glide: 0.16,
    start,
    to: 42,
    wave: 'sine',
  });
  noise(track, {
    attack: 0.001,
    decay: 0.16,
    duration: 0.6,
    filter: { fall: 0.4, from: 3_800, kind: 'low', to: 240 },
    gain: gain * 1.1,
    start,
  });
};

/** Irregular electric crackle. */
const crackle = (
  track: Track,
  start: number,
  duration: number,
  gain: number,
  loop = false,
): void => {
  const random = createNoise(4_711);
  for (let time = 0; time < duration; time += 0.011 + Math.abs(random()) * 0.03) {
    noise(
      track,
      {
        attack: 0.0005,
        decay: 0.006,
        duration: 0.02,
        filter: { from: 2_600 + Math.abs(random()) * 4_500, kind: 'band', resonance: 1.4 },
        gain: gain * (0.4 + Math.abs(random())),
        start: start + time,
      },
      loop,
    );
  }
};

const jet = create(
  'jet',
  1.6,
  0.16,
  (track, _room, loop) => {
    // Throat, roar and hiss of the pack, chopped by a fast flutter that reads as thrust.
    noise(
      track,
      {
        attack: 0.0015,
        duration: 1.6,
        filter: { from: 190, kind: 'low', resonance: 1.6 },
        gain: 1.5,
        release: 0.004,
        start: 0,
      },
      loop,
    );
    noise(
      track,
      {
        attack: 0.0015,
        duration: 1.6,
        filter: { from: 900, kind: 'band', resonance: 0.7 },
        gain: 0.55,
        release: 0.004,
        start: 0,
      },
      loop,
    );
    noise(
      track,
      {
        attack: 0.0015,
        duration: 1.6,
        filter: { from: 4_200, kind: 'band', resonance: 0.6 },
        gain: 0.16,
        release: 0.004,
        start: 0,
      },
      loop,
    );
    const flutterRate = 20 / 1.6;
    track.map((value, index) => {
      const time = index / SAMPLE_RATE;
      const pulse = 0.72 + 0.28 * Math.sin(time * Math.PI * 2 * flutterRate * 2);
      // Crossfade the seam: noise has no phase to match.
      const edge = Math.min(1, index / 400, (track.length - index) / 400);
      return value * pulse * (0.35 + 0.65 * edge);
    });
  },
  { loop: true },
);

const hum = create(
  'hum',
  1,
  0.12,
  (track, _room, loop) => {
    for (const [frequency, gain] of [
      [100, 0.5],
      [200, 0.4],
      [301, 0.2],
      [500, 0.12],
    ] as const) {
      addVoice(
        track,
        {
          attack: 0.0015,
          duration: 0.996,
          filter: { from: 2_400, kind: 'low' },
          from: Math.round(frequency),
          gain,
          release: 0.004,
          start: 0,
          wave: 'saw',
        },
        loop,
      );
    }
    crackle(track, 0, 0.98, 1.1, loop);
  },
  { loop: true },
);

const beam = create(
  'beam',
  1,
  0.14,
  (track, _room, loop) => {
    for (const frequency of [110, 111, 220, 331, 660]) {
      addVoice(
        track,
        {
          attack: 0.0015,
          duration: 0.996,
          filter: { from: 3_800, kind: 'low', resonance: 1.2 },
          from: frequency,
          gain: 0.3,
          release: 0.004,
          start: 0,
          wave: 'saw',
        },
        loop,
      );
    }
    noise(
      track,
      {
        attack: 0.0015,
        duration: 0.996,
        filter: { from: 5_200, kind: 'band' },
        gain: 0.22,
        release: 0.004,
        start: 0,
      },
      loop,
    );
  },
  { loop: true },
);

export const renderEffects = (): ReadonlyArray<SoundEffect> => [
  jet,
  hum,
  beam,
  create('coin', 0.34, 0.13, (track) => {
    ping(track, 0, 88, 0.5, 0.05);
    ping(track, 0.045, 93, 0.6, 0.085);
  }),
  create(
    'gem',
    0.7,
    0.15,
    (track) => {
      [84, 88, 91, 96, 100].forEach((midi, index) => {
        ping(track, index * 0.045, midi, 0.5, 0.11);
      });
    },
    { room: 0.35 },
  ),
  create('ignite', 0.34, 0.2, (track) => {
    addVoice(track, {
      attack: 0.004,
      decay: 0.09,
      duration: 0.28,
      from: 85,
      gain: 1,
      start: 0,
      to: 48,
      wave: 'sine',
    });
    noise(track, {
      attack: 0.006,
      decay: 0.08,
      duration: 0.28,
      filter: { fall: 0.16, from: 400, kind: 'band', resonance: 0.7, to: 2_400 },
      gain: 1.1,
      start: 0,
    });
  }),
  create('step', 0.09, 0.1, (track) => {
    noise(track, {
      attack: 0.001,
      decay: 0.014,
      duration: 0.05,
      filter: { from: 1_500, kind: 'band' },
      gain: 0.8,
      start: 0,
    });
    addVoice(track, {
      attack: 0.001,
      decay: 0.02,
      duration: 0.06,
      from: 190,
      gain: 0.5,
      start: 0,
      to: 90,
      wave: 'sine',
    });
  }),
  create('land', 0.26, 0.17, (track) => {
    addVoice(track, {
      attack: 0.001,
      decay: 0.06,
      duration: 0.2,
      from: 170,
      gain: 1,
      start: 0,
      to: 55,
      wave: 'sine',
    });
    noise(track, {
      attack: 0.001,
      decay: 0.035,
      duration: 0.14,
      filter: { from: 1_100, kind: 'low' },
      gain: 0.8,
      start: 0,
    });
  }),
  create('graze', 0.4, 0.16, (track) => {
    noise(track, {
      attack: 0.07,
      decay: 0.09,
      duration: 0.3,
      filter: { fall: 0.22, from: 900, kind: 'band', resonance: 1.6, to: 5_200 },
      gain: 1.4,
      start: 0,
    });
    ping(track, 0.07, 95, 0.32, 0.08);
  }),
  create(
    'pickup',
    0.6,
    0.17,
    (track) => {
      noise(track, {
        attack: 0.001,
        decay: 0.02,
        duration: 0.08,
        filter: { from: 900, kind: 'band' },
        gain: 0.9,
        start: 0,
      });
      [74, 78, 81, 86].forEach((midi, index) => {
        ping(track, 0.02 + index * 0.06, midi, 0.55, 0.11);
      });
    },
    { room: 0.25 },
  ),
  create(
    'delivered',
    1.5,
    0.19,
    (track) => {
      brass(track, 0, [62, 66, 69], 0.1, 0.22);
      brass(track, 0.13, [62, 66, 69], 0.1, 0.22);
      brass(track, 0.26, [66, 69, 74, 78], 0.55, 0.24);
      [86, 90, 93, 98, 102].forEach((midi, index) => {
        ping(track, 0.3 + index * 0.055, midi, 0.42, 0.14);
      });
      // The register rings: two coins on the counter.
      ping(track, 0.7, 95, 0.4, 0.1);
      ping(track, 0.78, 100, 0.5, 0.2);
    },
    { room: 0.4 },
  ),
  create(
    'missed',
    0.8,
    0.14,
    (track) => {
      [67, 66, 65, 60].forEach((midi, index) => {
        brass(track, index * 0.14, [midi - 12], index === 3 ? 0.3 : 0.1, 0.4);
      });
    },
    { room: 0.2 },
  ),
  // A parcel on a forehead: a hollow wooden knock with a small wobble behind it.
  create('bonk', 0.5, 0.2, (track) => {
    for (const [from, gain] of [
      [520, 1],
      [905, 0.55],
      [1_430, 0.25],
    ] as const) {
      addVoice(track, {
        attack: 0.001,
        decay: 0.045,
        duration: 0.2,
        from,
        gain,
        start: 0,
        to: from * 0.82,
        wave: 'sine',
      });
    }
    noise(track, {
      attack: 0.001,
      decay: 0.008,
      duration: 0.03,
      filter: { from: 2_600, kind: 'low' },
      gain: 0.5,
      start: 0,
    });
    [0.13, 0.22, 0.31].forEach((start, index) => {
      addVoice(track, {
        attack: 0.008,
        decay: 0.05,
        duration: 0.1,
        from: 760 + index * 110,
        gain: 0.2 - index * 0.05,
        start,
        to: 1_020 + index * 110,
        wave: 'sine',
      });
    });
  }),
  create('oink', 0.42, 0.15, (track) => {
    [0, 0.19].forEach((start, index) => {
      addVoice(track, {
        attack: 0.012,
        duration: 0.13,
        filter: { fall: 0.12, from: 1_500, kind: 'band', resonance: 3, to: 760 },
        from: 250 + index * 34,
        gain: 0.9,
        release: 0.03,
        start,
        to: 168 + index * 34,
        vibrato: { cents: 160, rate: 46 },
        wave: 'saw',
      });
      noise(track, {
        attack: 0.01,
        duration: 0.11,
        filter: { from: 1_100, kind: 'band', resonance: 2 },
        gain: 0.35,
        release: 0.03,
        start,
      });
    });
  }),
  // Porcelain gives way, then a till's worth of coins comes down.
  create(
    'jackpot',
    1.7,
    0.2,
    (track) => {
      noise(track, {
        attack: 0.001,
        decay: 0.05,
        duration: 0.22,
        filter: { from: 3_200, kind: 'high' },
        gain: 0.7,
        start: 0,
      });
      [2_310, 3_140, 4_470, 5_260].forEach((from, index) => {
        addVoice(track, {
          attack: 0.001,
          decay: 0.05 + index * 0.012,
          duration: 0.3,
          from,
          gain: 0.4 - index * 0.07,
          start: index * 0.018,
          wave: 'sine',
        });
      });
      [88, 91, 95, 93, 96, 100, 95, 98, 103, 100, 96, 103, 98, 107].forEach((midi, index) => {
        ping(track, 0.12 + index * 0.075 + (index % 3) * 0.012, midi, 0.5 - index * 0.02, 0.1);
      });
    },
    { room: 0.35 },
  ),
  create('warning', 0.44, 0.15, (track) => {
    for (const start of [0, 0.2]) {
      addVoice(track, {
        attack: 0.004,
        duration: 0.11,
        filter: { from: 4_200, kind: 'low' },
        from: 988,
        gain: 0.5,
        release: 0.02,
        start,
        wave: 'square',
      });
      addVoice(track, {
        attack: 0.004,
        duration: 0.11,
        from: 1_482,
        gain: 0.25,
        release: 0.02,
        start,
        wave: 'square',
      });
    }
  }),
  create('lock', 0.42, 0.16, (track) => {
    for (const start of [0, 0.075, 0.15, 0.225]) {
      addVoice(track, {
        attack: 0.002,
        duration: 0.045,
        filter: { from: 5_200, kind: 'low' },
        from: 1_319,
        gain: 0.5,
        release: 0.012,
        start,
        wave: 'square',
      });
    }
  }),
  create('launch', 1.1, 0.2, (track) => {
    // Passing rocket: it swells, screams by and drops in pitch.
    noise(track, {
      attack: 0.18,
      decay: 0.3,
      duration: 0.9,
      filter: { fall: 0.8, from: 2_600, kind: 'band', resonance: 0.8, to: 420 },
      gain: 1.6,
      start: 0,
    });
    addVoice(track, {
      attack: 0.14,
      decay: 0.32,
      duration: 0.9,
      filter: { from: 1_900, kind: 'low' },
      from: 420,
      gain: 0.35,
      glide: 0.8,
      start: 0,
      to: 120,
      wave: 'saw',
    });
  }),
  create('charge', 0.9, 0.13, (track) => {
    addVoice(track, {
      attack: 0.5,
      duration: 0.84,
      filter: { from: 3_600, kind: 'low' },
      from: 140,
      gain: 0.4,
      start: 0,
      to: 980,
      unison: { cents: 14, count: 2 },
      wave: 'saw',
    });
    crackle(track, 0.2, 0.6, 0.7);
  }),
  create('discharge', 0.42, 0.22, (track) => {
    boom(track, 0, 0.7);
    addVoice(track, {
      attack: 0.001,
      decay: 0.09,
      duration: 0.3,
      filter: { from: 6_000, kind: 'low' },
      from: 1_900,
      gain: 0.5,
      glide: 0.12,
      start: 0,
      to: 220,
      wave: 'saw',
    });
  }),
  create(
    'death',
    1.5,
    0.21,
    (track) => {
      boom(track, 0, 1);
      crackle(track, 0.02, 0.45, 1.2);
      // Cartoon tumble down, then the landing.
      addVoice(track, {
        attack: 0.02,
        decay: 0.7,
        duration: 0.55,
        from: 880,
        gain: 0.32,
        start: 0.12,
        to: 190,
        vibrato: { cents: 60, rate: 11 },
        wave: 'triangle',
      });
      addVoice(track, {
        attack: 0.001,
        decay: 0.08,
        duration: 0.3,
        from: 150,
        gain: 0.8,
        start: 0.68,
        to: 48,
        wave: 'sine',
      });
      noise(track, {
        attack: 0.001,
        decay: 0.05,
        duration: 0.2,
        filter: { from: 900, kind: 'low' },
        gain: 0.7,
        start: 0.68,
      });
      addVoice(track, {
        attack: 0.001,
        decay: 0.06,
        duration: 0.2,
        from: 130,
        gain: 0.4,
        start: 0.92,
        to: 52,
        wave: 'sine',
      });
    },
    { room: 0.3 },
  ),
  create(
    'shield',
    0.9,
    0.2,
    (track) => {
      boom(track, 0, 0.7);
      [96, 91, 88, 84, 79].forEach((midi, index) => {
        ping(track, 0.03 + index * 0.05, midi, 0.36, 0.13);
      });
    },
    { room: 0.3 },
  ),
  create(
    'mount',
    1.4,
    0.2,
    (track) => {
      // Friendly dragon growl under a rising fanfare.
      addVoice(track, {
        attack: 0.05,
        decay: 0.4,
        duration: 0.6,
        filter: { fall: 0.4, from: 500, kind: 'low', resonance: 2, to: 1_700 },
        from: 82,
        gain: 0.8,
        start: 0,
        to: 130,
        vibrato: { cents: 180, rate: 24 },
        wave: 'saw',
      });
      brass(track, 0.16, [62, 65, 69], 0.12, 0.2);
      brass(track, 0.32, [67, 71, 74], 0.12, 0.2);
      brass(track, 0.48, [69, 74, 77, 81], 0.6, 0.22);
      [93, 98, 101, 105].forEach((midi, index) => {
        ping(track, 0.52 + index * 0.06, midi, 0.32, 0.14);
      });
    },
    { room: 0.35 },
  ),
  create(
    'blast',
    1.3,
    0.24,
    (track) => {
      // The dragon's roar runs over the street and the hazards go off behind it.
      noise(track, {
        attack: 0.02,
        decay: 0.3,
        duration: 0.7,
        filter: { fall: 0.5, from: 2_400, kind: 'low', resonance: 0.8, to: 180 },
        gain: 0.9,
        start: 0,
      });
      [0, 0.07, 0.15, 0.26].forEach((start, index) => {
        boom(track, start, 0.95 - index * 0.17);
      });
      crackle(track, 0.1, 0.5, 0.7);
    },
    { room: 0.3 },
  ),
  create(
    'fire',
    0.75,
    0.16,
    (track) => {
      // One breath: a throaty rush that swells, holds and runs out with the dive.
      noise(track, {
        attack: 0.05,
        decay: 0.55,
        duration: 0.72,
        filter: { fall: 0.6, from: 1_500, kind: 'low', resonance: 0.7, to: 420 },
        gain: 0.8,
        start: 0,
      });
      crackle(track, 0.05, 0.55, 0.45);
    },
    { room: 0.2 },
  ),
  create(
    'burn',
    0.6,
    0.18,
    (track) => {
      boom(track, 0, 0.6);
      crackle(track, 0.02, 0.4, 0.8);
    },
    { room: 0.25 },
  ),
  create('gate', 0.8, 0.13, (track) => {
    noise(track, {
      attack: 0.22,
      decay: 0.2,
      duration: 0.7,
      filter: { fall: 0.6, from: 500, kind: 'band', resonance: 0.8, to: 2_600 },
      gain: 1.2,
      start: 0,
    });
  }),
  create(
    'speed-up',
    0.9,
    0.17,
    (track) => {
      noise(track, {
        attack: 0.3,
        decay: 0.16,
        duration: 0.7,
        filter: { fall: 0.5, from: 700, kind: 'band', resonance: 1.2, to: 6_000 },
        gain: 1.1,
        start: 0,
      });
      brass(track, 0.06, [69], 0.08, 0.36);
      brass(track, 0.16, [74], 0.08, 0.36);
      brass(track, 0.26, [74, 81], 0.34, 0.34);
    },
    { room: 0.25 },
  ),
  create(
    'start',
    1.1,
    0.19,
    (track) => {
      noise(track, {
        attack: 0.12,
        decay: 0.14,
        duration: 0.5,
        filter: { fall: 0.4, from: 400, kind: 'band', to: 3_800 },
        gain: 1,
        start: 0,
      });
      brass(track, 0, [57, 62], 0.09, 0.26);
      brass(track, 0.12, [60, 65], 0.09, 0.26);
      brass(track, 0.24, [62, 67, 74], 0.4, 0.26);
    },
    { room: 0.3 },
  ),
  create(
    'record',
    1.9,
    0.19,
    (track) => {
      [
        [0, 69],
        [0.12, 69],
        [0.24, 69],
        [0.36, 74],
      ].forEach(([start = 0, midi = 0]) => {
        brass(track, start, [midi - 5, midi], 0.09, 0.26);
      });
      brass(track, 0.54, [66, 69, 74, 78], 0.16, 0.22);
      brass(track, 0.76, [69, 74, 78, 81], 0.8, 0.24);
      [90, 93, 98, 102, 105].forEach((midi, index) => {
        ping(track, 0.8 + index * 0.07, midi, 0.34, 0.16);
      });
    },
    { room: 0.4 },
  ),
  create('count', 0.12, 0.1, (track) => ping(track, 0, 91, 0.5, 0.025)),
  create('tap', 0.12, 0.13, (track) => {
    addVoice(track, {
      attack: 0.001,
      decay: 0.02,
      duration: 0.08,
      from: 620,
      gain: 0.7,
      start: 0,
      to: 420,
      wave: 'triangle',
    });
    noise(track, {
      attack: 0.0005,
      decay: 0.006,
      duration: 0.02,
      filter: { from: 3_200, kind: 'band' },
      gain: 0.5,
      start: 0,
    });
  }),
  // A giant coin rings like a small bell: a deep strike with its own shimmer above it.
  create(
    'super-coin',
    1.1,
    0.18,
    (track) => {
      noise(track, {
        attack: 0.0005,
        decay: 0.01,
        duration: 0.04,
        filter: { from: 3_600, kind: 'high' },
        gain: 0.4,
        start: 0,
      });
      ping(track, 0, 60, 0.7, 0.26);
      ping(track, 0.004, 72, 0.6, 0.24);
      ping(track, 0.05, 79, 0.42, 0.18);
      ping(track, 0.1, 84, 0.38, 0.17);
      ping(track, 0.16, 91, 0.26, 0.14);
    },
    { room: 0.4 },
  ),
  // The same pig, only huge, and something sparkles inside.
  create(
    'super-oink',
    1.1,
    0.19,
    (track) => {
      [0, 0.3].forEach((start, index) => {
        addVoice(track, {
          attack: 0.018,
          duration: 0.22,
          filter: { fall: 0.2, from: 900, kind: 'band', resonance: 3, to: 420 },
          from: 128 + index * 20,
          gain: 1.1,
          release: 0.05,
          start,
          to: 82 + index * 20,
          vibrato: { cents: 170, rate: 31 },
          wave: 'saw',
        });
        noise(track, {
          attack: 0.014,
          duration: 0.19,
          filter: { from: 640, kind: 'band', resonance: 2 },
          gain: 0.45,
          release: 0.05,
          start,
        });
      });
      [79, 84, 88, 91, 96].forEach((midi, index) => {
        ping(track, 0.52 + index * 0.06, midi, 0.36, 0.14);
      });
    },
    { room: 0.35 },
  ),
];
