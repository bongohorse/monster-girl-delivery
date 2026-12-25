import type { PrototypeZapperCollisionWorkCounters } from '../systems/HazardCollision';
import type { PrototypeBroadphaseWorkCounters } from '../systems/PrototypeBroadphaseWork';
import type { MemoryEvidenceResult } from './MemoryEvidenceSampler';
import type { PerformanceSnapshot } from './PerformanceSampler';

export interface PerformanceRuntimeMetrics {
  readonly activeCollectibleCount: number;
  readonly activeHazardCount: number;
  readonly broadphaseWork: Readonly<PrototypeBroadphaseWorkCounters>;
  readonly laserPresentationCount: number;
  readonly presentedCollectibleCount: number;
  readonly presentedHazardCount: number;
  readonly primitiveHazardPresentationCount: number;
  readonly sceneGameObjectCount: number;
  readonly zapperPresentationCount: number;
}

/** What the Director bar has measured when a report leaves the game. */
export interface PerformanceCapture {
  readonly fpsLimit: number;
  readonly frameTime: Readonly<PerformanceSnapshot>;
  readonly measuredFps: number | null;
  readonly runtime: Readonly<PerformanceRuntimeMetrics>;
  /** The full window of an automatic benchmark; a manual snapshot has no target. */
  readonly targetSampleCount: number | null;
  readonly trigger: 'auto-window-full' | 'manual';
  readonly zapperWork: Readonly<PrototypeZapperCollisionWorkCounters>;
}

/** The run and the screen a measurement belongs to. Reports are only comparable if these match. */
export interface MeasuredRun {
  readonly context: {
    readonly diagnosticsEnabled: boolean;
    readonly directorAutoHazardsEnabled: boolean;
    readonly directorGodModeEnabled: boolean;
    readonly directorSimulationFrozen: boolean;
    readonly performancePresetId: string | null;
    readonly runDistance: number;
    readonly runSeed: number;
    readonly tuning: {
      readonly baseScrollSpeed: number;
      readonly effectiveScrollSpeed: number;
      readonly flightGravity: number;
      readonly flightMaxFallVelocity: number;
      readonly flightMaxRiseVelocity: number;
      readonly flightThrust: number;
    };
    readonly wireframesEnabled: boolean;
  };
  readonly display: {
    readonly canvasBackingHeight: number;
    readonly canvasBackingWidth: number;
    readonly devicePixelRatio: number;
    readonly renderScale: number;
    readonly userAgent: string;
    readonly viewportHeight: number;
    readonly viewportWidth: number;
  };
}

type EvidenceKind = 'memory' | 'performance';

/** The Android app reads the stored report under these keys as soon as its download starts. */
const STORAGE_KEYS = {
  memory: 'mgd:last-memory-evidence',
  performance: 'mgd:last-performance-evidence',
} as const satisfies Readonly<Record<EvidenceKind, string>>;

const describeBuild = () => ({
  commit: __MGD_BUILD_COMMIT__,
  mode: import.meta.env.DEV ? 'development' : 'production',
});

const download = (filename: string, serialized: string): void => {
  const url = URL.createObjectURL(
    new Blob([serialized], { type: 'application/json;charset=utf-8' }),
  );
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.hidden = true;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
};

/** Keeps a report, downloads it under the name of its preset and copies it for a chat or an issue. */
const deliver = <
  Report extends {
    build: { commit: string };
    capturedAtIso: string;
    context: { performancePresetId: string | null };
  },
>(
  kind: EvidenceKind,
  report: Report,
  downloads: boolean,
): void => {
  const serialized = JSON.stringify(report, null, 2);
  try {
    window.localStorage.setItem(STORAGE_KEYS[kind], serialized);
  } catch {
    // A locked-down browser has no storage; the download and the clipboard still have the report.
  }
  if (downloads) {
    const preset = report.context.performancePresetId ?? 'manual';
    const commit = report.build.commit.slice(0, 12);
    const timestamp = report.capturedAtIso.replace(/[:.]/g, '-');
    download(`mgd-${kind}-${preset}-${commit}-${timestamp}.json`, serialized);
  }
  const print = (): void => console.info(`MGD ${kind} evidence`, serialized);
  // Browsers offer the clipboard on secure pages only, not on a phone that opens the dev server.
  if (navigator.clipboard) void navigator.clipboard.writeText(serialized).catch(print);
  else print();
};

export const exportPerformanceEvidence = (
  capture: Readonly<PerformanceCapture>,
  { context, display }: Readonly<MeasuredRun>,
): void => {
  deliver(
    'performance',
    {
      build: describeBuild(),
      capture: { ...capture, timingSource: 'game-step-wall-clock' },
      context,
      display,
      capturedAtIso: new Date().toISOString(),
      schemaVersion: 7,
    },
    capture.trigger === 'auto-window-full',
  );
};

export const exportMemoryEvidence = (
  result: Readonly<MemoryEvidenceResult>,
  startRuntime: Readonly<PerformanceRuntimeMetrics>,
  endRuntime: Readonly<PerformanceRuntimeMetrics>,
  { context, display }: Readonly<MeasuredRun>,
): void => {
  const { diagnosticsEnabled, performancePresetId, runDistance, runSeed } = context;
  deliver(
    'memory',
    {
      benchmark: { id: performancePresetId, ...result },
      build: describeBuild(),
      capturedAtIso: new Date().toISOString(),
      context: {
        diagnosticsEnabled,
        endRuntime,
        heapDropInterpretation:
          'Heap drops are inferred from usedJSHeapSize decreases and are not authoritative GC events.',
        heapTrendInterpretation:
          '1 Hz heap deltas are endpoint differences, not allocated bytes or a GC timeline.',
        inputProtocol: 'no-thrust-cancel-on-input',
        performancePresetId,
        runDistance,
        runSeed,
        startRuntime,
      },
      display,
      schemaVersion: 1,
    },
    true,
  );
};
