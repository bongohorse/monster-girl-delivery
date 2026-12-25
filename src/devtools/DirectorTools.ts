import type { Scene } from 'phaser';
import type { AppServices } from '../core/AppServices';
import { readSafeAreaInsets, type ViewportSnapshot } from '../core/ViewportService';
import {
  type GeneratedHazardStreamState,
  PROTOTYPE_REFERENCE_RUN_SEED,
} from '../generation/GeneratedHazardStream';
import type { SeedInput } from '../generation/SeededPrng';
import type { TelegraphedHazardSimulationState } from '../hazards/TelegraphedHazardSimulation';
import { DirectorDebugOverlay } from './DirectorDebugOverlay';
import type { DirectorHazardKind } from './DirectorHazards';
import { DirectorPanel } from './DirectorPanel';
import {
  DirectorPerformanceHud,
  type DirectorPerformanceHudControls,
  type DirectorPresetId,
} from './DirectorPerformanceHud';
import { createDirectorResponsiveLayout } from './DirectorResponsiveLayout';
import { DirectorTuningControls } from './DirectorTuningControls';
import { MemoryEvidenceSampler } from './MemoryEvidenceSampler';
import {
  exportMemoryEvidence,
  exportPerformanceEvidence,
  type MeasuredRun,
  type PerformanceRuntimeMetrics,
} from './PerformanceEvidence';

type RunControls = Pick<
  DirectorPerformanceHudControls,
  | 'clearHazards'
  | 'readRuntime'
  | 'setAutoHazards'
  | 'setFrozen'
  | 'setGodMode'
  | 'skipAhead'
  | 'spawnHazard'
  | 'triggerDeath'
>;

/** What the tools see of the run and may do to it. The scene owns the run and answers. */
export interface DirectedRun extends RunControls {
  readonly readState: () => {
    readonly autoHazards: boolean;
    readonly frozen: boolean;
    readonly godMode: boolean;
    readonly runDistance: number;
    readonly scrollSpeed: number;
    readonly seed: number;
    readonly viewport: Readonly<ViewportSnapshot>;
  };
  readonly restart: (seed: SeedInput) => void;
  readonly restartWithNewSeed: () => void;
}

interface MemoryBenchmark {
  readonly conditions: ReturnType<DirectorTools['readConditions']>;
  readonly sampler: MemoryEvidenceSampler;
  readonly startRuntime: Readonly<PerformanceRuntimeMetrics>;
}

/**
 * Everything the Director sees: the bar with its measurements and tests, wireframes and, in a
 * development build, the panels on the stage. A published build shows the bar and wireframes only,
 * as diagnostics.
 */
export class DirectorTools {
  private readonly hud: DirectorPerformanceHud;
  private readonly panel?: DirectorPanel;
  private readonly tuningControls?: DirectorTuningControls;
  /** Names the standard run a report comes from; every change by hand makes it an ordinary run. */
  private presetId: DirectorPresetId | null = null;
  private wireframes: DirectorDebugOverlay | null = null;
  private memoryBenchmark: MemoryBenchmark | null = null;

  constructor(
    private readonly scene: Scene,
    private readonly services: AppServices,
    private readonly run: Readonly<DirectedRun>,
    private readonly isDiagnostics: boolean,
  ) {
    const container = document.getElementById('game-container');
    if (!container) throw new Error('The Director bar needs the game container.');
    /** A change by hand ends the preset. */
    const byHand =
      <Args extends unknown[]>(change: (...args: Args) => void) =>
      (...args: Args): void => {
        this.presetId = null;
        change(...args);
      };
    this.hud = new DirectorPerformanceHud(container, services.input, {
      cancelMemoryBenchmark: () => {
        if (this.isMemoryBenchmarkRunning()) this.memoryBenchmark = null;
      },
      clearHazards: byHand(run.clearHazards),
      exportEvidence: (capture) => exportPerformanceEvidence(capture, this.describeRun()),
      readMemoryProgress: () => this.memoryBenchmark?.sampler.getProgress() ?? null,
      readRuntime: run.readRuntime,
      setAutoHazards: byHand(run.setAutoHazards),
      setFpsLimit: (limit) => scene.game.loop.setFPSLimit(limit),
      setFrozen: byHand(run.setFrozen),
      setGodMode: byHand(run.setGodMode),
      setWireframes: byHand((enabled: boolean) => {
        this.wireframes?.destroy();
        this.wireframes = enabled ? new DirectorDebugOverlay(scene) : null;
      }),
      skipAhead: byHand(run.skipAhead),
      spawnHazard: byHand((kind: DirectorHazardKind) => run.spawnHazard(kind)),
      startPreset: (id) => this.startPreset(id),
      triggerDeath: run.triggerDeath,
    });
    if (isDiagnostics) return;
    this.panel = new DirectorPanel(
      scene,
      services,
      () => run.restart(run.readState().seed),
      run.restartWithNewSeed,
    );
    this.tuningControls = new DirectorTuningControls(scene, services);
  }

  /** Counters the collision code fills for the bar. */
  get broadphaseWork() {
    return this.hud.broadphaseWork;
  }

  get zapperWork() {
    return this.hud.zapperWork;
  }

  /** The panel explains why the generator took or refused an encounter. */
  get observeEncounter() {
    return this.panel?.observeEncounter;
  }

  /** Before the run moves: measures the frame that has just ended. */
  measureFrame(timestamp: number, simulationSeconds: number): void {
    // Neither a paused frame nor the first one after it moves anything or says anything of the game.
    this.hud.update(timestamp, simulationSeconds > 0);
    this.updateMemoryBenchmark(simulationSeconds);
  }

  drawWireframes(frame: Parameters<DirectorDebugOverlay['render']>[0]): void {
    this.wireframes?.render(frame);
  }

  /** After the run has moved. */
  updatePanel(
    frameMilliseconds: number,
    viewport: Readonly<ViewportSnapshot>,
    stream: Readonly<GeneratedHazardStreamState>,
    telegraphs: Readonly<TelegraphedHazardSimulationState>,
  ): void {
    this.panel?.update(frameMilliseconds, viewport, stream, telegraphs);
  }

  layout(viewport: Readonly<ViewportSnapshot>, cssScale: number): void {
    this.hud.layout({
      height: viewport.height * cssScale,
      orientation: viewport.orientation,
      safeArea: readSafeAreaInsets(document.getElementById('safe-area-probe')),
      width: viewport.width * cssScale,
    });
    this.wireframes?.layout();
    const { diagnostics, tuningControls } = createDirectorResponsiveLayout(viewport);
    this.panel?.layout(diagnostics);
    this.tuningControls?.layout(tuningControls);
  }

  /** A new run begins; neither a preset nor a measurement carries over. */
  reset(): void {
    this.presetId = null;
    this.memoryBenchmark = null;
    this.panel?.reset();
  }

  /** Only diagnostics are ever switched off again, and they have no panels. */
  destroy(): void {
    this.scene.game.loop.setFPSLimit(0);
    this.hud.destroy();
    this.wireframes?.destroy();
  }

  private startPreset(id: DirectorPresetId): void {
    this.run.restart(PROTOTYPE_REFERENCE_RUN_SEED);
    if (id === 'zapper-heavy-v1') this.run.spawnHazard('zapper-benchmark');
    this.presetId = id;
    if (id !== 'allocation-long-run-v1') return;
    this.memoryBenchmark = {
      conditions: this.readConditions(),
      sampler: new MemoryEvidenceSampler(performance.now()),
      startRuntime: this.hud.readRuntime(),
    };
  }

  private isMemoryBenchmarkRunning(): boolean {
    return this.memoryBenchmark !== null && this.memoryBenchmark.sampler.getProgress() < 1;
  }

  /** What has to stay the same for a minute, or the heap would tell about something else. */
  private readConditions() {
    return {
      flightTuning: this.services.flightTuning.getSnapshot(),
      runMotion: this.services.runMotion.getSnapshot(),
      viewport: this.run.readState().viewport,
    };
  }

  private updateMemoryBenchmark(simulationSeconds: number): void {
    const benchmark = this.memoryBenchmark;
    if (!benchmark || !this.isMemoryBenchmarkRunning()) return;
    const { flightTuning, runMotion, viewport } = this.readConditions();
    const { conditions } = benchmark;
    const isDisturbed =
      this.services.input.isThrustHeld() ||
      flightTuning !== conditions.flightTuning ||
      runMotion !== conditions.runMotion ||
      // The browser may report a size again that has not changed.
      (viewport !== conditions.viewport &&
        JSON.stringify(viewport) !== JSON.stringify(conditions.viewport));
    if (isDisturbed) {
      this.memoryBenchmark = null;
      return;
    }
    const { sampler, startRuntime } = benchmark;
    if (!sampler.sample(performance.now(), simulationSeconds)) return;
    exportMemoryEvidence(
      sampler.createResult(),
      startRuntime,
      this.hud.readRuntime(),
      this.describeRun(),
    );
  }

  private describeRun(): Readonly<MeasuredRun> {
    const { canvas } = this.scene.game;
    const { baseScrollSpeed } = this.services.runMotion.getSnapshot();
    const flight = this.services.flightTuning.getSnapshot();
    const state = this.run.readState();
    return {
      context: {
        diagnosticsEnabled: this.isDiagnostics,
        directorAutoHazardsEnabled: state.autoHazards,
        directorGodModeEnabled: state.godMode,
        directorSimulationFrozen: state.frozen,
        performancePresetId: this.presetId,
        runDistance: state.runDistance,
        runSeed: state.seed,
        tuning: {
          baseScrollSpeed,
          effectiveScrollSpeed: state.scrollSpeed,
          flightGravity: flight.gravity,
          flightMaxFallVelocity: flight.maxFallVelocity,
          flightMaxRiseVelocity: flight.maxRiseVelocity,
          flightThrust: flight.thrust,
        },
        wireframesEnabled: this.wireframes !== null,
      },
      display: {
        canvasBackingHeight: canvas.height,
        canvasBackingWidth: canvas.width,
        devicePixelRatio: window.devicePixelRatio,
        renderScale: this.scene.cameras.main.zoom,
        userAgent: navigator.userAgent,
        viewportHeight: state.viewport.height,
        viewportWidth: state.viewport.width,
      },
    };
  }
}
