interface TimeServiceOptions {
  readonly maxDeltaSeconds?: number;
  /** Null takes the frame lengths of the engine as they are, for tests without a browser. */
  readonly frameClockMilliseconds?: (() => number) | null;
}

const MAX_SIMULATION_DELTA_SECONDS = 0.05;

const getBrowserClock = (): (() => number) | null =>
  typeof window === 'undefined' ? null : () => performance.now();

/** Owns authoritative simulation elapsed time and prevents inactive frames from reaching gameplay. */
export class TimeService {
  private readonly maxDeltaSeconds: number;
  private readonly frameClockMilliseconds: (() => number) | null;
  private previousClockMilliseconds: number | null = null;
  private paused = false;
  private discardNextDelta = false;
  private frameSeconds = 0;

  constructor({
    maxDeltaSeconds = MAX_SIMULATION_DELTA_SECONDS,
    frameClockMilliseconds = getBrowserClock(),
  }: TimeServiceOptions = {}) {
    this.maxDeltaSeconds = maxDeltaSeconds;
    this.frameClockMilliseconds = frameClockMilliseconds;
  }

  /** Returns how far the simulation has to move in this frame. */
  update(frameDeltaMilliseconds: number): number {
    this.frameSeconds = this.measureFrameMilliseconds(frameDeltaMilliseconds) / 1_000;
    if (this.paused || this.discardNextDelta) {
      this.discardNextDelta = false;
      return 0;
    }
    return Math.min(this.frameSeconds, this.maxDeltaSeconds);
  }

  pause(): void {
    this.paused = true;
    this.previousClockMilliseconds = null;
  }

  resume(): void {
    if (!this.paused) return;
    this.paused = false;
    this.previousClockMilliseconds = null;
    this.discardNextDelta = true;
  }

  /** Real length of the latest frame, also while paused. For presentation only, never for gameplay. */
  getFrameSeconds(): number {
    return this.frameSeconds;
  }

  private measureFrameMilliseconds(engineDeltaMilliseconds: number): number {
    const previous = this.previousClockMilliseconds;
    const now = this.frameClockMilliseconds?.() ?? null;
    this.previousClockMilliseconds = now;
    // The clock has nothing to compare with in the first frame and after a pause.
    return now === null || previous === null ? engineDeltaMilliseconds : now - previous;
  }
}
