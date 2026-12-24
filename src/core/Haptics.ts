/** Milliseconds of vibration, or vibration and pause in turn. Short, so it never masks the next tap. */
const PATTERNS = {
  blast: [45, 30, 25],
  bonk: [22],
  crash: [55, 45, 30],
  delivered: [18, 50, 28],
  graze: [10],
  jackpot: [30, 40, 20, 40, 20],
  land: [16],
  'mount-lost': [40],
  record: [18, 45, 18, 45, 36],
  'super-coin': [20],
  'super-jackpot': [60, 40, 30, 30, 30, 30, 50],
} as const satisfies Readonly<Record<string, ReadonlyArray<number>>>;

export type HapticCue = keyof typeof PATTERNS;
type Vibrator = Pick<Navigator, 'vibrate'>;

/** Lets a phone answer the few moments that should be felt. Devices without a motor ignore it. */
export class Haptics {
  private muted = false;

  constructor(
    private readonly vibrator: Partial<Vibrator> | undefined = typeof navigator === 'undefined'
      ? undefined
      : navigator,
  ) {}

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  play(cue: HapticCue): void {
    if (!this.muted) this.vibrator?.vibrate?.([...PATTERNS[cue]]);
  }
}
