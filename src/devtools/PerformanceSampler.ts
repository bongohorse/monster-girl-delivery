export const PERFORMANCE_SAMPLE_WINDOW_SIZE = 300;
export const PERFORMANCE_SLOW_FRAME_THRESHOLD_MILLISECONDS = 25;

export interface PerformanceSnapshot {
  readonly averageFrameTimeMilliseconds: number | null;
  readonly currentFrameTimeMilliseconds: number | null;
  readonly p95FrameTimeMilliseconds: number | null;
  readonly p99FrameTimeMilliseconds: number | null;
  readonly sampleCount: number;
  readonly slowFrameCount: number;
  readonly windowCapacity: number;
  readonly worstFrameTimeMilliseconds: number | null;
}

/** Fixed-capacity game-step interval sampler with an allocation-free O(1) recording path. */
export class PerformanceSampler {
  private readonly samples = new Float64Array(PERFORMANCE_SAMPLE_WINDOW_SIZE);
  private currentFrameTimeMilliseconds: number | null = null;
  private nextSampleIndex = 0;
  private rollingSampleCount = 0;
  private rollingSumMilliseconds = 0;
  private slowFrameCount = 0;
  private worstFrameTimeMilliseconds: number | null = null;

  /** Records the time between two game steps. */
  sample(intervalMilliseconds: number): void {
    if (this.rollingSampleCount === this.samples.length) {
      this.rollingSumMilliseconds -= this.samples[this.nextSampleIndex] ?? 0;
    } else {
      this.rollingSampleCount += 1;
    }
    this.samples[this.nextSampleIndex] = intervalMilliseconds;
    this.nextSampleIndex = (this.nextSampleIndex + 1) % this.samples.length;
    this.rollingSumMilliseconds += intervalMilliseconds;
    this.currentFrameTimeMilliseconds = intervalMilliseconds;
    this.worstFrameTimeMilliseconds = Math.max(
      this.worstFrameTimeMilliseconds ?? 0,
      intervalMilliseconds,
    );
    if (intervalMilliseconds > PERFORMANCE_SLOW_FRAME_THRESHOLD_MILLISECONDS) {
      this.slowFrameCount += 1;
    }
  }

  getSampleCount(): number {
    return this.rollingSampleCount;
  }

  /** Computes distribution values only when the low-frequency HUD asks for them. */
  createSnapshot(): Readonly<PerformanceSnapshot> {
    const count = this.rollingSampleCount;
    const sorted = this.samples.slice(0, count).sort();
    const percentile = (share: number): number | null =>
      sorted[Math.ceil(count * share) - 1] ?? null;

    return {
      averageFrameTimeMilliseconds: count === 0 ? null : this.rollingSumMilliseconds / count,
      currentFrameTimeMilliseconds: this.currentFrameTimeMilliseconds,
      p95FrameTimeMilliseconds: percentile(0.95),
      p99FrameTimeMilliseconds: percentile(0.99),
      sampleCount: count,
      slowFrameCount: this.slowFrameCount,
      windowCapacity: this.samples.length,
      worstFrameTimeMilliseconds: this.worstFrameTimeMilliseconds,
    };
  }

  reset(): void {
    this.currentFrameTimeMilliseconds = null;
    this.nextSampleIndex = 0;
    this.rollingSampleCount = 0;
    this.rollingSumMilliseconds = 0;
    this.slowFrameCount = 0;
    this.worstFrameTimeMilliseconds = null;
  }
}
