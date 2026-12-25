import { PERFORMANCE_SLOW_FRAME_THRESHOLD_MILLISECONDS } from './PerformanceSampler';

export const MEMORY_EVIDENCE_DURATION_MILLISECONDS = 60_000;
const HEAP_SAMPLE_INTERVAL_MILLISECONDS = 1_000;
const MAX_FRAME_SAMPLES = 8_192;
export const MEMORY_EVIDENCE_HEAP_DROP_THRESHOLD_BYTES = 64 * 1024;

interface MemoryEvidenceHeapSample {
  readonly activeElapsedMilliseconds: number;
  readonly jsHeapSizeLimitBytes: number;
  readonly totalJSHeapSizeBytes: number;
  readonly usedJSHeapSizeBytes: number;
}

export type MemoryEvidenceResult = ReturnType<MemoryEvidenceSampler['createResult']>;

/** Only Chromium tells how large its heap is. */
interface PerformanceWithMemory {
  readonly memory?: Readonly<
    Record<'jsHeapSizeLimit' | 'totalJSHeapSize' | 'usedJSHeapSize', number>
  >;
}

/** Records one minute of play: every frame, and the size of the heap once a second. */
export class MemoryEvidenceSampler {
  private readonly frameSamples = new Float64Array(MAX_FRAME_SAMPLES);
  private readonly heapSamples: MemoryEvidenceHeapSample[] = [];
  private activeElapsedMilliseconds = 0;
  private simulationElapsedMilliseconds = 0;
  private frameSampleCount = 0;
  private frameSamplesTruncated = false;
  private nextHeapSampleAtMilliseconds = 0;

  constructor(private previousTimestampMilliseconds: number) {
    this.captureHeapSampleIfDue();
  }

  /**
   * Returns true for the frame that completes the minute. Frames that move nothing, in a pause and
   * right after it, do not count.
   */
  sample(timestampMilliseconds: number, simulationDeltaSeconds: number): boolean {
    const intervalMilliseconds = timestampMilliseconds - this.previousTimestampMilliseconds;
    this.previousTimestampMilliseconds = timestampMilliseconds;
    if (simulationDeltaSeconds === 0) return false;

    this.activeElapsedMilliseconds += intervalMilliseconds;
    this.simulationElapsedMilliseconds += simulationDeltaSeconds * 1_000;
    if (this.frameSampleCount < MAX_FRAME_SAMPLES) {
      this.frameSamples[this.frameSampleCount] = intervalMilliseconds;
      this.frameSampleCount += 1;
    } else {
      this.frameSamplesTruncated = true;
    }
    this.captureHeapSampleIfDue();
    return this.activeElapsedMilliseconds >= MEMORY_EVIDENCE_DURATION_MILLISECONDS;
  }

  /** From 0 to 1; 1 once the minute is complete. */
  getProgress(): number {
    return Math.min(1, this.activeElapsedMilliseconds / MEMORY_EVIDENCE_DURATION_MILLISECONDS);
  }

  createResult() {
    const frames = this.frameSamples.slice(0, this.frameSampleCount).sort();
    const percentile = (share: number): number | null =>
      frames[Math.ceil(frames.length * share) - 1] ?? null;
    const used = this.heapSamples.map((sample) => sample.usedJSHeapSizeBytes);
    const growth = used.slice(1).map((bytes, index) => bytes - (used[index] ?? bytes));
    const drops = growth.filter((bytes) => bytes < 0).map((bytes) => -bytes);
    const sum = (values: ReadonlyArray<number>): number =>
      values.reduce((total, value) => total + value, 0);
    const hasHeap = used.length > 0;

    return {
      activeWallDurationMilliseconds: this.activeElapsedMilliseconds,
      simulationDurationMilliseconds: this.simulationElapsedMilliseconds,
      config: {
        durationClock: 'active-wall-clock',
        heapDropThresholdBytes: MEMORY_EVIDENCE_HEAP_DROP_THRESHOLD_BYTES,
        heapSampleIntervalMilliseconds: HEAP_SAMPLE_INTERVAL_MILLISECONDS,
        maxFrameSamples: MAX_FRAME_SAMPLES,
        targetDurationMilliseconds: MEMORY_EVIDENCE_DURATION_MILLISECONDS,
      },
      frame: {
        averageFrameTimeMilliseconds: sum([...frames]) / frames.length,
        frameSampleCount: frames.length,
        p95FrameTimeMilliseconds: percentile(0.95),
        p99FrameTimeMilliseconds: percentile(0.99),
        samplesTruncated: this.frameSamplesTruncated,
        slowFrameCount: frames.filter(
          (milliseconds) => milliseconds > PERFORMANCE_SLOW_FRAME_THRESHOLD_MILLISECONDS,
        ).length,
        slowFrameThresholdMilliseconds: PERFORMANCE_SLOW_FRAME_THRESHOLD_MILLISECONDS,
        worstFrameTimeMilliseconds: percentile(1),
      },
      heap: {
        available: hasHeap,
        firstUsedJSHeapSizeBytes: used[0] ?? null,
        heapDropCount: drops.filter((bytes) => bytes >= MEMORY_EVIDENCE_HEAP_DROP_THRESHOLD_BYTES)
          .length,
        largestHeapDropBytes: Math.max(0, ...drops),
        lastUsedJSHeapSizeBytes: used[used.length - 1] ?? null,
        maximumTotalJSHeapSizeBytes: hasHeap
          ? Math.max(...this.heapSamples.map((sample) => sample.totalJSHeapSizeBytes))
          : null,
        maximumUsedJSHeapSizeBytes: hasHeap ? Math.max(...used) : null,
        minimumUsedJSHeapSizeBytes: hasHeap ? Math.min(...used) : null,
        negativeHeapDeltaBytes: sum(drops),
        positiveHeapDeltaBytes: sum(growth.filter((bytes) => bytes > 0)),
        sampleCount: used.length,
        samples: this.heapSamples,
        source: hasHeap ? 'chromium-performance-memory' : 'unavailable',
      },
      schemaVersion: 2,
    };
  }

  private captureHeapSampleIfDue(): void {
    if (this.activeElapsedMilliseconds < this.nextHeapSampleAtMilliseconds) return;
    this.nextHeapSampleAtMilliseconds =
      this.activeElapsedMilliseconds + HEAP_SAMPLE_INTERVAL_MILLISECONDS;
    const { memory } = performance as PerformanceWithMemory;
    if (!memory) return;
    this.heapSamples.push({
      activeElapsedMilliseconds: this.activeElapsedMilliseconds,
      jsHeapSizeLimitBytes: memory.jsHeapSizeLimit,
      totalJSHeapSizeBytes: memory.totalJSHeapSize,
      usedJSHeapSizeBytes: memory.usedJSHeapSize,
    });
  }
}
