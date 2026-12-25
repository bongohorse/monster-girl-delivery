import { describe, expect, it } from 'vitest';
import {
  PERFORMANCE_SAMPLE_WINDOW_SIZE,
  PerformanceSampler,
} from '../../src/devtools/PerformanceSampler';

const EMPTY = {
  averageFrameTimeMilliseconds: null,
  currentFrameTimeMilliseconds: null,
  p95FrameTimeMilliseconds: null,
  p99FrameTimeMilliseconds: null,
  sampleCount: 0,
  slowFrameCount: 0,
  windowCapacity: 300,
  worstFrameTimeMilliseconds: null,
};

const sampleAll = (sampler: PerformanceSampler, samples: ReadonlyArray<number>): void => {
  for (const milliseconds of samples) sampler.sample(milliseconds);
};

describe('PerformanceSampler', () => {
  it('evicts a wrapped rolling window while retaining session-wide worst and slow counts', () => {
    const sampler = new PerformanceSampler();
    sampler.sample(100);
    expect(sampler.getSampleCount()).toBe(1);
    // One frame more than fits: the slow one leaves the window.
    sampleAll(sampler, Array(PERFORMANCE_SAMPLE_WINDOW_SIZE - 1).fill(2));
    sampler.sample(3);

    expect(sampler.getSampleCount()).toBe(PERFORMANCE_SAMPLE_WINDOW_SIZE);
    expect(sampler.createSnapshot()).toEqual({
      averageFrameTimeMilliseconds: (299 * 2 + 3) / 300,
      currentFrameTimeMilliseconds: 3,
      p95FrameTimeMilliseconds: 2,
      p99FrameTimeMilliseconds: 2,
      sampleCount: 300,
      slowFrameCount: 1,
      windowCapacity: 300,
      worstFrameTimeMilliseconds: 100,
    });
  });

  it('calculates nearest-rank P95 and P99, whatever the order of the frames', () => {
    const sampler = new PerformanceSampler();
    for (let milliseconds = 100; milliseconds >= 1; milliseconds -= 1) sampler.sample(milliseconds);
    expect(sampler.createSnapshot()).toMatchObject({
      averageFrameTimeMilliseconds: 50.5,
      p95FrameTimeMilliseconds: 95,
      p99FrameTimeMilliseconds: 99,
      sampleCount: 100,
    });
  });

  it('reports empty and partially populated snapshots', () => {
    const sampler = new PerformanceSampler();
    expect(sampler.createSnapshot()).toEqual(EMPTY);
    sampleAll(sampler, [10, 20]);
    expect(sampler.createSnapshot()).toMatchObject({
      averageFrameTimeMilliseconds: 15,
      currentFrameTimeMilliseconds: 20,
      p95FrameTimeMilliseconds: 20,
      p99FrameTimeMilliseconds: 20,
      sampleCount: 2,
    });
  });

  it('counts only frames strictly above the slow-frame threshold', () => {
    const sampler = new PerformanceSampler();
    sampleAll(sampler, [25, 25.01]);
    expect(sampler.createSnapshot().slowFrameCount).toBe(1);
  });

  it('starts again after a reset', () => {
    const sampler = new PerformanceSampler();
    sampleAll(sampler, [30, 40]);
    sampler.reset();
    expect(sampler.createSnapshot()).toEqual(EMPTY);
    sampler.sample(16);
    expect(sampler.createSnapshot()).toMatchObject({ sampleCount: 1, slowFrameCount: 0 });
  });
});
