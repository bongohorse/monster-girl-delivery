/** PROTOTYPE run theme as plain data: eight bars, sixteen steps each, MIDI note numbers. */
export const STEPS_PER_BAR = 16;
export const SCORE_BARS = 8;
export const SCORE_STEPS = STEPS_PER_BAR * SCORE_BARS;

interface Bar {
  readonly bass: number;
  readonly chord: readonly [number, number, number];
  /** Eighth notes; null is a rest. */
  readonly lead: ReadonlyArray<number | null>;
}

const _ = null;

const BARS: ReadonlyArray<Readonly<Bar>> = [
  { bass: 41, chord: [65, 69, 72], lead: [69, 72, _, 69, 72, _, 77, 76] },
  { bass: 43, chord: [67, 71, 74], lead: [74, _, 71, 74, _, 67, 71, 74] },
  { bass: 40, chord: [64, 67, 71], lead: [76, _, 79, 76, _, 71, 74, _] },
  { bass: 45, chord: [69, 72, 76], lead: [72, _, _, 69, 72, 74, 76, _] },
  { bass: 41, chord: [65, 69, 72], lead: [77, _, 76, 74, 72, _, 69, 72] },
  { bass: 43, chord: [67, 71, 74], lead: [74, _, 74, 76, _, 79, _, 76] },
  { bass: 48, chord: [64, 67, 72], lead: [79, _, 76, _, 72, _, 74, 76] },
  { bass: 40, chord: [64, 68, 71], lead: [76, _, _, 68, 71, _, 76, _] },
];

export interface ScoreStep {
  readonly arpeggio: number;
  readonly bass: number | null;
  readonly hat: boolean;
  readonly kick: boolean;
  readonly lead: number | null;
  readonly snare: boolean;
}

export const readScoreStep = (step: number): Readonly<ScoreStep> => {
  const position = ((step % SCORE_STEPS) + SCORE_STEPS) % SCORE_STEPS;
  const bar = BARS[Math.floor(position / STEPS_PER_BAR)] ?? BARS[0];
  if (!bar) throw new RangeError('The run theme needs at least one bar.');
  const beat = position % STEPS_PER_BAR;
  const onEighth = beat % 2 === 0;
  return {
    arpeggio: bar.chord[(beat % 3) as 0 | 1 | 2] + (beat % 6 >= 3 ? 12 : 0),
    bass: onEighth ? bar.bass + (beat % 4 === 2 ? 12 : 0) : null,
    hat: beat % 4 === 2,
    kick: beat === 0 || beat === 8 || beat === 10,
    lead: onEighth ? (bar.lead[beat / 2] ?? null) : null,
    snare: beat === 4 || beat === 12,
  };
};

export const midiToFrequency = (note: number): number => 440 * 2 ** ((note - 69) / 12);
