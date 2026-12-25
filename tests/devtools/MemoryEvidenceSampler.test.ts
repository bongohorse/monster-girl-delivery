import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MEMORY_EVIDENCE_DURATION_MILLISECONDS,
  MEMORY_EVIDENCE_HEAP_DROP_THRESHOLD_BYTES,
  MemoryEvidenceSampler,
} from '../../src/devtools/MemoryEvidenceSampler';

/** A browser that tells how large its heap is; the last size stays. */
const stubHeap = (...sizes: number[]) => {
  const read = vi.fn(() => ({
    jsHeapSizeLimit: 256_000_000,
    totalJSHeapSize: 32_000_000,
    usedJSHeapSize: (sizes.length > 1 ? sizes.shift() : sizes[0]) ?? 0,
  }));
  vi.stubGlobal('performance', {
    get memory() {
      return read();
    },
  });
  return read;
};

afterEach(() => vi.unstubAllGlobals());

describe('MemoryEvidenceSampler', () => {
  it('captures a bounded active-time frame window and periodic Chromium heap samples', () => {
    stubHeap(10_000_000, 10_500_000, 9_500_000, 10_250_000);
    const sampler = new MemoryEvidenceSampler(0);
    for (let elapsed = 1_000; elapsed <= MEMORY_EVIDENCE_DURATION_MILLISECONDS; elapsed += 1_000) {
      expect(sampler.getProgress()).toBeLessThan(1);
      const isComplete = elapsed === MEMORY_EVIDENCE_DURATION_MILLISECONDS;
      expect(sampler.sample(elapsed, 0.05)).toBe(isComplete);
    }
    expect(sampler.getProgress()).toBe(1);

    const result = sampler.createResult();
    expect(result.activeWallDurationMilliseconds).toBe(MEMORY_EVIDENCE_DURATION_MILLISECONDS);
    expect(result.config).toMatchObject({
      durationClock: 'active-wall-clock',
      heapDropThresholdBytes: MEMORY_EVIDENCE_HEAP_DROP_THRESHOLD_BYTES,
      targetDurationMilliseconds: MEMORY_EVIDENCE_DURATION_MILLISECONDS,
    });
    expect(result.simulationDurationMilliseconds).toBeCloseTo(3_000);
    expect(result.frame).toMatchObject({
      averageFrameTimeMilliseconds: 1_000,
      frameSampleCount: 60,
      samplesTruncated: false,
      slowFrameCount: 60,
    });
    expect(result.heap).toMatchObject({
      available: true,
      firstUsedJSHeapSizeBytes: 10_000_000,
      lastUsedJSHeapSizeBytes: 10_250_000,
      maximumTotalJSHeapSizeBytes: 32_000_000,
      maximumUsedJSHeapSizeBytes: 10_500_000,
      minimumUsedJSHeapSizeBytes: 9_500_000,
      sampleCount: 61,
      source: 'chromium-performance-memory',
    });
  });

  it('treats heap decreases as allocation-pressure evidence without calling them GC events', () => {
    const drop = MEMORY_EVIDENCE_HEAP_DROP_THRESHOLD_BYTES + 10_000;
    stubHeap(1_000_000, 1_500_000, 1_500_000 - drop);
    const sampler = new MemoryEvidenceSampler(0);
    sampler.sample(1_000, 0.05);
    sampler.sample(2_000, 0.05);
    expect(sampler.createResult().heap).toMatchObject({
      heapDropCount: 1,
      largestHeapDropBytes: drop,
      negativeHeapDeltaBytes: drop,
      positiveHeapDeltaBytes: 500_000,
    });
  });

  it('excludes frames of a pause and the first one after it', () => {
    const sampler = new MemoryEvidenceSampler(0);
    sampler.sample(16, 0.016);
    sampler.sample(1_016, 0);
    sampler.sample(2_016, 0);
    sampler.sample(2_032, 0.016);

    const result = sampler.createResult();
    expect(result.activeWallDurationMilliseconds).toBe(32);
    expect(result.simulationDurationMilliseconds).toBe(32);
    expect(result.frame.frameSampleCount).toBe(2);
    expect(result.frame.averageFrameTimeMilliseconds).toBe(16);
  });

  it('does not burst heap reads to catch up after a long frame stall', () => {
    const read = stubHeap(10_000_000);
    const sampler = new MemoryEvidenceSampler(0);
    expect(read).toHaveBeenCalledTimes(1);

    sampler.sample(5_000, 0.05);
    expect(read).toHaveBeenCalledTimes(2);

    sampler.sample(5_016, 0.016);
    sampler.sample(5_032, 0.016);
    expect(read).toHaveBeenCalledTimes(2);

    sampler.sample(6_000, 0.05);
    expect(read).toHaveBeenCalledTimes(3);
  });

  it('keeps long stalls in frame evidence without claiming matching simulation time', () => {
    const sampler = new MemoryEvidenceSampler(0);
    sampler.sample(5_000, 0.05);

    const result = sampler.createResult();
    expect(result.activeWallDurationMilliseconds).toBe(5_000);
    expect(result.simulationDurationMilliseconds).toBe(50);
    expect(result.frame.worstFrameTimeMilliseconds).toBe(5_000);
    expect(result.frame.slowFrameCount).toBe(1);
  });

  it('reports unavailable heap evidence explicitly when Chromium memory is absent', () => {
    vi.stubGlobal('performance', {});
    const sampler = new MemoryEvidenceSampler(0);
    sampler.sample(16, 0.016);
    expect(sampler.createResult().heap).toMatchObject({
      available: false,
      firstUsedJSHeapSizeBytes: null,
      lastUsedJSHeapSizeBytes: null,
      sampleCount: 0,
      source: 'unavailable',
    });
  });
});
