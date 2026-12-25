import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryEvidenceSampler } from '../../src/devtools/MemoryEvidenceSampler';
import {
  exportMemoryEvidence,
  exportPerformanceEvidence,
  type MeasuredRun,
  type PerformanceCapture,
} from '../../src/devtools/PerformanceEvidence';

const RUNTIME = {
  activeCollectibleCount: 9,
  activeHazardCount: 14,
  broadphaseWork: {
    collectibleCandidateCount: 4,
    collectibleCollisionEvaluationCount: 3,
    collectibleContactResolutionCount: 2,
    collectibleRetainedCount: 40,
    hazardCandidateCount: 6,
    hazardCollisionEvaluationCount: 8,
    hazardRetainedCount: 70,
  },
  laserPresentationCount: 2,
  presentedCollectibleCount: 9,
  presentedHazardCount: 14,
  primitiveHazardPresentationCount: 3,
  sceneGameObjectCount: 17,
  zapperPresentationCount: 9,
};
const CAPTURE: Readonly<PerformanceCapture> = {
  fpsLimit: 60,
  frameTime: {
    averageFrameTimeMilliseconds: 16.4,
    currentFrameTimeMilliseconds: 16.2,
    p95FrameTimeMilliseconds: 17.2,
    p99FrameTimeMilliseconds: 21.5,
    sampleCount: 300,
    slowFrameCount: 4,
    windowCapacity: 300,
    worstFrameTimeMilliseconds: 41.2,
  },
  measuredFps: 60.1,
  runtime: RUNTIME,
  targetSampleCount: 300,
  trigger: 'auto-window-full',
  zapperWork: {
    broadphaseRejectedCallCount: 2,
    candidateSampleCount: 50,
    collisionCallCount: 7,
    evaluatedSampleCount: 20,
    geometryResolutionCount: 20,
    primaryNarrowphaseCheckCount: 20,
    secondaryNarrowphaseCheckCount: 9,
  },
};
const RUN: Readonly<MeasuredRun> = {
  context: {
    diagnosticsEnabled: true,
    directorAutoHazardsEnabled: false,
    directorGodModeEnabled: true,
    directorSimulationFrozen: false,
    performancePresetId: 'zapper-heavy-v1',
    runDistance: 1234.5,
    runSeed: 12_345,
    tuning: {
      baseScrollSpeed: 350,
      effectiveScrollSpeed: 350,
      flightGravity: 1_600,
      flightMaxFallVelocity: 700,
      flightMaxRiseVelocity: 550,
      flightThrust: 2_600,
    },
    wireframesEnabled: false,
  },
  display: {
    canvasBackingHeight: 780,
    canvasBackingWidth: 1688,
    devicePixelRatio: 2,
    renderScale: 2,
    userAgent: 'Test Browser/1.0',
    viewportHeight: 390,
    viewportWidth: 844,
  },
};
const CAPTURED_AT = '2026-09-19T18:00:00.000Z';

/** A browser that keeps, copies and downloads what it is given, unless a test takes that away. */
const stubBrowser = () => {
  const stored = new Map<string, string>();
  const setItem = vi.fn((key: string, value: string) => void stored.set(key, value));
  const writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());
  const anchor = { append: vi.fn(), click: vi.fn(), download: '', remove: vi.fn() };
  vi.stubGlobal('window', { localStorage: { setItem }, setTimeout: vi.fn() });
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  vi.stubGlobal('document', { body: { append: vi.fn() }, createElement: () => anchor });
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:evidence');
  const print = vi.spyOn(console, 'info').mockImplementation(() => undefined);
  return { anchor, print, setItem, stored, writeText };
};

beforeEach(() => {
  vi.stubGlobal('__MGD_BUILD_COMMIT__', 'abc123def4567890');
  vi.useFakeTimers({ now: new Date(CAPTURED_AT), toFake: ['Date'] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('exportPerformanceEvidence', () => {
  it('reports build, device, tuning, benchmark, frame times and work counters', () => {
    const { anchor, stored, writeText } = stubBrowser();
    exportPerformanceEvidence(CAPTURE, RUN);

    const text = stored.get('mgd:last-performance-evidence') ?? '';
    expect(JSON.parse(text)).toEqual({
      build: { commit: 'abc123def4567890', mode: 'development' },
      capture: { ...CAPTURE, timingSource: 'game-step-wall-clock' },
      ...RUN,
      capturedAtIso: CAPTURED_AT,
      schemaVersion: 7,
    });
    expect(text).toContain('\n  "schemaVersion": 7');
    expect(writeText).toHaveBeenCalledExactlyOnceWith(text);
    expect(anchor.download).toBe(
      'mgd-performance-zapper-heavy-v1-abc123def456-2026-09-19T18-00-00-000Z.json',
    );
    expect(anchor.click).toHaveBeenCalledOnce();
  });

  it('downloads nothing for a look by hand', () => {
    const { anchor, stored, writeText } = stubBrowser();
    exportPerformanceEvidence({ ...CAPTURE, targetSampleCount: null, trigger: 'manual' }, RUN);
    expect(stored.size).toBe(1);
    expect(writeText).toHaveBeenCalledOnce();
    expect(anchor.click).not.toHaveBeenCalled();
  });

  it('still downloads and copies when the browser keeps nothing', () => {
    const { anchor, setItem, writeText } = stubBrowser();
    setItem.mockImplementation(() => {
      throw new Error('blocked');
    });
    exportPerformanceEvidence(CAPTURE, RUN);
    expect(anchor.click).toHaveBeenCalledOnce();
    expect(writeText).toHaveBeenCalledOnce();
  });

  it('prints the report when there is no clipboard or it refuses', async () => {
    const { print, stored, writeText } = stubBrowser();
    writeText.mockReturnValue(Promise.reject(new Error('denied')));
    exportPerformanceEvidence(CAPTURE, RUN);
    await vi.waitFor(() => expect(print).toHaveBeenCalledOnce());

    vi.stubGlobal('navigator', {});
    exportPerformanceEvidence(CAPTURE, RUN);
    expect(print).toHaveBeenCalledTimes(2);
    expect(print).toHaveBeenLastCalledWith(
      'MGD performance evidence',
      stored.get('mgd:last-performance-evidence'),
    );
  });
});

describe('exportMemoryEvidence', () => {
  it('reports the measured minute with the runtime counts around it', () => {
    const { anchor, stored } = stubBrowser();
    const sampler = new MemoryEvidenceSampler(0);
    sampler.sample(16, 0.016);
    const result = sampler.createResult();
    const context = { ...RUN.context, performancePresetId: 'allocation-long-run-v1' };
    const endRuntime = { ...RUNTIME, sceneGameObjectCount: 20 };
    exportMemoryEvidence(result, RUNTIME, endRuntime, { ...RUN, context });

    expect(JSON.parse(stored.get('mgd:last-memory-evidence') ?? '')).toEqual({
      benchmark: { id: 'allocation-long-run-v1', ...result },
      build: { commit: 'abc123def4567890', mode: 'development' },
      capturedAtIso: CAPTURED_AT,
      context: {
        diagnosticsEnabled: true,
        endRuntime,
        heapDropInterpretation: expect.stringContaining('not authoritative GC events'),
        heapTrendInterpretation: expect.stringContaining('not allocated bytes'),
        inputProtocol: 'no-thrust-cancel-on-input',
        performancePresetId: 'allocation-long-run-v1',
        runDistance: 1234.5,
        runSeed: 12_345,
        startRuntime: RUNTIME,
      },
      display: RUN.display,
      schemaVersion: 1,
    });
    expect(anchor.download).toBe(
      'mgd-memory-allocation-long-run-v1-abc123def456-2026-09-19T18-00-00-000Z.json',
    );
  });
});
