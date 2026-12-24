import type { ViewportSnapshot } from '../core/ViewportService';
import type { InputService } from '../input/InputService';
import {
  type PrototypeZapperCollisionWorkCounters,
  resetPrototypeZapperCollisionWorkCounters,
} from '../systems/HazardCollision';
import { createDirectorResponsiveLayout } from './DirectorResponsiveLayout';
import type {
  PerformanceEvidenceCaptureMetadata,
  PerformanceRuntimeMetrics,
} from './PerformanceEvidence';
import { PerformanceSampler, type PerformanceSnapshot } from './PerformanceSampler';

export const DIRECTOR_PERFORMANCE_HUD_REFRESH_MILLISECONDS = 250;
export const DIRECTOR_FPS_LIMIT_OPTIONS = Object.freeze([0, 30, 60, 90, 120, 144] as const);
export const DIRECTOR_AUTOMATED_BENCHMARK_FPS_LIMIT = 60;

type DirectorAutomatedBenchmarkKind = 'normal' | 'zapper';

interface DirectorAutomatedBenchmarkState {
  readonly kind: DirectorAutomatedBenchmarkKind;
  readonly targetSampleCount: number;
  status: 'running' | 'captured';
}

export interface DirectorPerformanceHudControls {
  readonly setFpsLimit: (limit: number) => void;
  readonly setWireframesEnabled: (enabled: boolean) => void;
  readonly setGodModeEnabled?: (enabled: boolean) => void;
  readonly setAutoHazardsEnabled?: (enabled: boolean) => void;
  readonly spawnMissile?: () => void;
  readonly spawnSpike?: () => void;
  readonly spawnZapper?: () => void;
  readonly spawnZapperGroup?: () => void;
  readonly spawnLaser?: () => void;
  readonly clearHazards?: () => void;
  readonly setSimulationFrozen?: (frozen: boolean) => void;
  readonly triggerDeath?: () => void;
  /** Moves the run on, to look at a later speed or place without flying there. */
  readonly skipAhead?: () => void;
  readonly startNormalPerformancePreset?: () => void;
  readonly startZapperPerformancePreset?: () => void;
  readonly startMemoryEvidenceBenchmark?: () => void;
  readonly cancelMemoryEvidenceBenchmark?: () => void;
  readonly readMemoryEvidenceProgress?: () => number | null;
  readonly readRuntimeMetrics?: () => Readonly<PerformanceRuntimeMetrics>;
  readonly resetWorkCounters?: () => void;
  readonly exportPerformanceEvidence?: (
    snapshot: Readonly<PerformanceSnapshot>,
    measuredFramesPerSecond: number,
    fpsLimit: number,
    zapperWork?: Readonly<PrototypeZapperCollisionWorkCounters>,
    runtime?: Readonly<PerformanceRuntimeMetrics>,
    captureMetadata?: Readonly<PerformanceEvidenceCaptureMetadata>,
  ) => void;
}

type PerformanceHealth = 'good' | 'mild' | 'noticeable' | 'severe' | 'unknown';

const formatMilliseconds = (value: number | null): string =>
  value === null ? '--' : value.toFixed(1);

const formatFpsLimit = (limit: number): string => (limit === 0 ? '∞' : String(limit));

const getFrameTimeHealth = (frameTimeMilliseconds: number | null): PerformanceHealth => {
  if (frameTimeMilliseconds === null || !Number.isFinite(frameTimeMilliseconds)) {
    return 'unknown';
  }
  if (frameTimeMilliseconds <= 16.67) {
    return 'good';
  }
  if (frameTimeMilliseconds <= 25) {
    return 'mild';
  }
  if (frameTimeMilliseconds <= 50) {
    return 'noticeable';
  }
  return 'severe';
};

const getFpsHealth = (framesPerSecond: number): PerformanceHealth => {
  if (!Number.isFinite(framesPerSecond) || framesPerSecond <= 0) {
    return 'unknown';
  }
  if (framesPerSecond >= 59) {
    return 'good';
  }
  if (framesPerSecond >= 40) {
    return 'mild';
  }
  if (framesPerSecond >= 20) {
    return 'noticeable';
  }
  return 'severe';
};

const setTextIfChanged = (element: HTMLElement, value: string): void => {
  if (element.textContent !== value) {
    element.textContent = value;
  }
};

const setHealthIfChanged = (element: HTMLElement, health: PerformanceHealth): void => {
  if (element.dataset.health !== health) {
    element.dataset.health = health;
  }
};

/** Low-frequency DOM presentation for the pure raw frame-time sampler and Director playground. */
export class DirectorPerformanceHud {
  private readonly root: HTMLDivElement;
  private readonly visibilityButton: HTMLButtonElement;
  private readonly fixedControls: HTMLSpanElement;
  private readonly values: HTMLSpanElement;
  private readonly fpsValue: HTMLButtonElement;
  private readonly frameTimeValue: HTMLSpanElement;
  private readonly statisticsValue: HTMLSpanElement;
  private readonly zapperWorkValue: HTMLSpanElement;
  private readonly runtimeValue: HTMLSpanElement;
  private readonly benchmarkStatusValue: HTMLSpanElement;
  private readonly wireframeLabel: HTMLLabelElement;
  private readonly wireframeCheckbox: HTMLInputElement;
  private readonly playgroundControls: HTMLSpanElement;
  private readonly godModeButton: HTMLButtonElement;
  private readonly autoHazardsButton: HTMLButtonElement;
  private readonly missileButton: HTMLButtonElement;
  private readonly zapperButton: HTMLButtonElement;
  private readonly zapperGroupButton: HTMLButtonElement;
  private readonly laserButton: HTMLButtonElement;
  private readonly spikeButton: HTMLButtonElement;
  private readonly clearButton: HTMLButtonElement;
  private readonly freezeButton: HTMLButtonElement;
  private readonly deathButton: HTMLButtonElement;
  private readonly skipButton: HTMLButtonElement;
  private readonly resetButton: HTMLButtonElement;
  private readonly evidenceButton: HTMLButtonElement;
  private readonly normalPerformanceButton: HTMLButtonElement;
  private readonly zapperPerformanceButton: HTMLButtonElement;
  private readonly memoryEvidenceButton: HTMLButtonElement;
  private destroyed = false;
  private discardNextPerformanceSample = false;
  private elapsedSinceRefreshMilliseconds = Number.POSITIVE_INFINITY;
  private fpsLimitIndex = 0;
  private hidden = false;
  private previousGameStepTimestampMilliseconds: number | null = null;
  private godModeEnabled = false;
  private autoHazardsEnabled = true;
  private simulationFrozen = false;
  private automatedBenchmark: DirectorAutomatedBenchmarkState | null = null;

  constructor(
    container: HTMLElement,
    private readonly inputService: InputService,
    private readonly sampler: PerformanceSampler = new PerformanceSampler(),
    private readonly controls?: Readonly<DirectorPerformanceHudControls>,
    private readonly zapperCollisionWorkCounters?: PrototypeZapperCollisionWorkCounters,
  ) {
    const ownerDocument = container.ownerDocument;
    this.root = ownerDocument.createElement('div');
    this.root.className = 'director-performance-hud';
    this.root.setAttribute('role', 'group');
    this.root.setAttribute('aria-label', 'Director performance monitor and playground controls');

    this.visibilityButton = ownerDocument.createElement('button');
    this.visibilityButton.className = 'director-performance-hud__button';
    this.visibilityButton.type = 'button';
    this.visibilityButton.textContent = '👁';
    this.visibilityButton.title = 'Hide Director values and controls';
    this.visibilityButton.setAttribute('aria-label', 'Hide Director values and controls');
    this.visibilityButton.setAttribute('aria-pressed', 'false');

    this.fixedControls = ownerDocument.createElement('span');
    this.fixedControls.className = 'director-performance-hud__fixed-controls';

    this.values = ownerDocument.createElement('span');
    this.values.className = 'director-performance-hud__values';
    this.fpsValue = ownerDocument.createElement('button');
    this.fpsValue.className = 'director-performance-hud__button director-performance-hud__fps';
    this.fpsValue.type = 'button';
    this.frameTimeValue = ownerDocument.createElement('span');
    this.statisticsValue = ownerDocument.createElement('span');
    this.zapperWorkValue = ownerDocument.createElement('span');
    this.zapperWorkValue.hidden = this.zapperCollisionWorkCounters === undefined;
    this.zapperWorkValue.title =
      'Zapper work: calls, broadphase rejects, evaluated/candidate samples, geometry resolutions, core/Graze narrowphase checks';
    this.runtimeValue = ownerDocument.createElement('span');
    this.runtimeValue.hidden = this.controls?.readRuntimeMetrics === undefined;
    this.runtimeValue.title =
      'Runtime counts: active/presented hazards, active/presented collectibles, primitive/Laser/Zapper presentations, Phaser Scene Game Objects';
    this.benchmarkStatusValue = ownerDocument.createElement('span');
    this.benchmarkStatusValue.className = 'director-performance-hud__benchmark-status';
    this.benchmarkStatusValue.hidden = true;
    this.benchmarkStatusValue.title =
      'Automated benchmark progress; capture occurs exactly when the bounded sample window first fills';
    this.values.append(
      this.frameTimeValue,
      this.statisticsValue,
      this.zapperWorkValue,
      this.runtimeValue,
      this.benchmarkStatusValue,
    );

    this.wireframeLabel = ownerDocument.createElement('label');
    this.wireframeLabel.className = 'director-performance-hud__toggle';
    this.wireframeLabel.title = 'Show collision and gameplay wireframes';
    this.wireframeCheckbox = ownerDocument.createElement('input');
    this.wireframeCheckbox.type = 'checkbox';
    this.wireframeCheckbox.setAttribute('aria-label', 'Show collision and gameplay wireframes');
    const wireframeText = ownerDocument.createElement('span');
    wireframeText.textContent = 'HB';
    this.wireframeLabel.append(this.wireframeCheckbox, wireframeText);

    this.playgroundControls = ownerDocument.createElement('span');
    this.playgroundControls.className = 'director-performance-hud__playground';
    this.godModeButton = this.createButton(
      ownerDocument,
      'GOD',
      'Godmode: survive lethal hazard contact',
    );
    this.autoHazardsButton = this.createButton(
      ownerDocument,
      'AUTO',
      'Automatic encounter generation',
    );
    this.missileButton = this.createButton(ownerDocument, 'M', 'Spawn Missile');
    this.zapperButton = this.createButton(
      ownerDocument,
      'Z',
      'Spawn next deterministic Zapper variant',
    );
    this.zapperGroupButton = this.createButton(
      ownerDocument,
      'ZG',
      'Spawn next deterministic Zapper test group',
    );
    this.laserButton = this.createButton(ownerDocument, 'L', 'Spawn Timed Laser');
    this.spikeButton = this.createButton(ownerDocument, 'SP', 'Spawn Spike hazard');
    this.clearButton = this.createButton(ownerDocument, 'CLR', 'Clear active test hazards');
    this.freezeButton = this.createButton(ownerDocument, '⏸', 'Freeze gameplay simulation');
    this.deathButton = this.createButton(
      ownerDocument,
      '☠',
      'Trigger normal death / fail-state flow',
    );
    this.normalPerformanceButton = this.createButton(
      ownerDocument,
      'NP',
      'Run 60 FPS normal benchmark and auto-capture when the sample window is full',
    );
    this.zapperPerformanceButton = this.createButton(
      ownerDocument,
      'ZP',
      'Run 60 FPS Zapper benchmark and auto-capture when the sample window is full',
    );
    this.memoryEvidenceButton = this.createButton(
      ownerDocument,
      'MEM',
      'Run 60-second no-thrust heap/slow-frame trend; input cancels capture',
    );
    this.skipButton = this.createButton(ownerDocument, '+1K', 'Skip ahead by 1,000 m');
    this.playgroundControls.append(
      this.godModeButton,
      this.autoHazardsButton,
      this.missileButton,
      this.zapperButton,
      this.zapperGroupButton,
      this.laserButton,
      this.spikeButton,
      this.clearButton,
      this.freezeButton,
      this.deathButton,
      this.normalPerformanceButton,
      this.zapperPerformanceButton,
      this.memoryEvidenceButton,
      this.skipButton,
    );
    this.setToggleState(this.godModeButton, false);
    this.setToggleState(this.autoHazardsButton, true);
    this.setToggleState(this.freezeButton, false);

    this.resetButton = ownerDocument.createElement('button');
    this.resetButton.className = 'director-performance-hud__button';
    this.resetButton.type = 'button';
    this.resetButton.textContent = '↻';
    this.resetButton.title = 'Reset performance statistics and collision work counters';
    this.resetButton.setAttribute(
      'aria-label',
      'Reset performance statistics and collision work counters',
    );

    this.evidenceButton = this.createButton(
      ownerDocument,
      'CP',
      'Copy structured performance evidence JSON',
    );

    this.fixedControls.append(
      this.fpsValue,
      this.wireframeLabel,
      this.playgroundControls,
      this.resetButton,
      this.evidenceButton,
    );
    this.root.append(this.visibilityButton, this.fixedControls, this.values);
    container.append(this.root);

    this.addControlListeners(this.visibilityButton, this.handleVisibilityClick);
    this.addControlListeners(this.fpsValue, this.handleFpsLimitClick);
    this.addControlListeners(this.godModeButton, this.handleGodModeClick);
    this.addControlListeners(this.autoHazardsButton, this.handleAutoHazardsClick);
    this.addControlListeners(this.missileButton, this.handleMissileClick);
    this.addControlListeners(this.zapperButton, this.handleZapperClick);
    this.addControlListeners(this.zapperGroupButton, this.handleZapperGroupClick);
    this.addControlListeners(this.laserButton, this.handleLaserClick);
    this.addControlListeners(this.spikeButton, this.handleSpikeClick);
    this.addControlListeners(this.clearButton, this.handleClearClick);
    this.addControlListeners(this.freezeButton, this.handleFreezeClick);
    this.addControlListeners(this.deathButton, this.handleDeathClick);
    this.addControlListeners(this.skipButton, this.handleSkipClick);
    this.addControlListeners(this.normalPerformanceButton, this.handleNormalPerformanceClick);
    this.addControlListeners(this.zapperPerformanceButton, this.handleZapperPerformanceClick);
    this.addControlListeners(this.memoryEvidenceButton, this.handleMemoryEvidenceClick);
    this.addControlListeners(this.resetButton, this.handleResetClick);
    this.addControlListeners(this.evidenceButton, this.handleEvidenceClick);
    this.addTogglePointerListeners(this.wireframeLabel);
    this.wireframeCheckbox.addEventListener('change', this.handleWireframeChange);
    this.refreshFpsLimitTitle();
    this.refreshVisibleValues();
  }

  update(
    gameStepTimestampMilliseconds: number,
    lifecyclePaused: boolean,
    discardCurrentSample = false,
  ): void {
    if (this.destroyed) {
      return;
    }

    const previousGameStepTimestampMilliseconds = this.previousGameStepTimestampMilliseconds;
    const timestampIsValid =
      Number.isFinite(gameStepTimestampMilliseconds) && gameStepTimestampMilliseconds >= 0;
    this.previousGameStepTimestampMilliseconds = timestampIsValid
      ? gameStepTimestampMilliseconds
      : null;
    const rawGameStepIntervalMilliseconds =
      timestampIsValid &&
      previousGameStepTimestampMilliseconds !== null &&
      gameStepTimestampMilliseconds > previousGameStepTimestampMilliseconds
        ? gameStepTimestampMilliseconds - previousGameStepTimestampMilliseconds
        : Number.NaN;

    const discardPresetSetupSample = this.discardNextPerformanceSample;
    this.discardNextPerformanceSample = false;
    const accepted = this.sampler.sample(
      rawGameStepIntervalMilliseconds,
      lifecyclePaused,
      discardCurrentSample ||
        discardPresetSetupSample ||
        previousGameStepTimestampMilliseconds === null,
    );

    if (accepted) {
      this.completeAutomatedBenchmarkIfReady();
    }

    if (!accepted || this.hidden) {
      return;
    }

    this.elapsedSinceRefreshMilliseconds += rawGameStepIntervalMilliseconds;
    if (this.elapsedSinceRefreshMilliseconds < DIRECTOR_PERFORMANCE_HUD_REFRESH_MILLISECONDS) {
      return;
    }

    this.elapsedSinceRefreshMilliseconds = 0;
    this.refreshVisibleValues();
  }

  layout(viewport: Readonly<ViewportSnapshot>): void {
    if (this.destroyed) {
      return;
    }

    const { performanceHud } = createDirectorResponsiveLayout(viewport);

    this.root.style.left = `${performanceHud.x}px`;
    this.root.style.top = `${performanceHud.y}px`;
    this.root.style.maxWidth = `${performanceHud.width}px`;
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }

    this.destroyed = true;
    this.inputService.setGameplayBlocked(false);
    this.removeControlListeners(this.visibilityButton, this.handleVisibilityClick);
    this.removeControlListeners(this.fpsValue, this.handleFpsLimitClick);
    this.removeControlListeners(this.godModeButton, this.handleGodModeClick);
    this.removeControlListeners(this.autoHazardsButton, this.handleAutoHazardsClick);
    this.removeControlListeners(this.missileButton, this.handleMissileClick);
    this.removeControlListeners(this.zapperButton, this.handleZapperClick);
    this.removeControlListeners(this.zapperGroupButton, this.handleZapperGroupClick);
    this.removeControlListeners(this.laserButton, this.handleLaserClick);
    this.removeControlListeners(this.spikeButton, this.handleSpikeClick);
    this.removeControlListeners(this.clearButton, this.handleClearClick);
    this.removeControlListeners(this.freezeButton, this.handleFreezeClick);
    this.removeControlListeners(this.deathButton, this.handleDeathClick);
    this.removeControlListeners(this.skipButton, this.handleSkipClick);
    this.removeControlListeners(this.normalPerformanceButton, this.handleNormalPerformanceClick);
    this.removeControlListeners(this.zapperPerformanceButton, this.handleZapperPerformanceClick);
    this.removeControlListeners(this.memoryEvidenceButton, this.handleMemoryEvidenceClick);
    this.removeControlListeners(this.resetButton, this.handleResetClick);
    this.removeControlListeners(this.evidenceButton, this.handleEvidenceClick);
    this.removeTogglePointerListeners(this.wireframeLabel);
    this.wireframeCheckbox.removeEventListener('change', this.handleWireframeChange);
    this.root.remove();
  }

  private createButton(document: Document, label: string, title: string): HTMLButtonElement {
    const button = document.createElement('button');
    button.className = 'director-performance-hud__button';
    button.type = 'button';
    button.textContent = label;
    button.title = title;
    button.setAttribute('aria-label', title);
    return button;
  }

  private setToggleState(button: HTMLButtonElement, active: boolean): void {
    button.dataset.active = String(active);
    button.setAttribute('aria-pressed', String(active));
  }

  private readonly handlePointerDown = (event: Event): void => {
    this.stopControlEvent(event);
    this.inputService.setGameplayBlocked(true);
  };

  private readonly handlePointerRelease = (event: Event): void => {
    this.stopControlEvent(event);
    this.inputService.setGameplayBlocked(false);
  };

  private readonly handleTogglePointerDown = (event: Event): void => {
    event.stopPropagation();
    this.inputService.setGameplayBlocked(true);
  };

  private readonly handleTogglePointerRelease = (event: Event): void => {
    event.stopPropagation();
    this.inputService.setGameplayBlocked(false);
  };

  private readonly handleVisibilityClick = (event: Event): void => {
    this.stopControlEvent(event);
    this.hidden = !this.hidden;
    this.fixedControls.hidden = this.hidden;
    this.fixedControls.style.display = this.hidden ? 'none' : '';
    this.values.hidden = this.hidden;
    this.values.style.display = this.hidden ? 'none' : '';
    this.visibilityButton.title = this.hidden
      ? 'Show Director values and controls'
      : 'Hide Director values and controls';
    this.visibilityButton.setAttribute('aria-label', this.visibilityButton.title);
    this.visibilityButton.setAttribute('aria-pressed', String(this.hidden));
    this.root.dataset.collapsed = String(this.hidden);

    if (!this.hidden) {
      this.elapsedSinceRefreshMilliseconds = 0;
      this.refreshVisibleValues();
    }
  };

  private readonly handleFpsLimitClick = (event: Event): void => {
    this.stopControlEvent(event);
    this.clearAutomatedBenchmark();
    this.fpsLimitIndex = (this.fpsLimitIndex + 1) % DIRECTOR_FPS_LIMIT_OPTIONS.length;
    const limit = DIRECTOR_FPS_LIMIT_OPTIONS[this.fpsLimitIndex] ?? 0;
    this.controls?.setFpsLimit(limit);
    this.resetPerformanceMeasurements();
    this.refreshFpsLimitTitle();
  };

  private readonly handleWireframeChange = (event: Event): void => {
    event.stopPropagation();
    this.clearAutomatedBenchmark();
    this.controls?.setWireframesEnabled(this.wireframeCheckbox.checked);
  };

  private readonly handleGodModeClick = (event: Event): void => {
    this.stopControlEvent(event);
    this.clearAutomatedBenchmark();
    this.godModeEnabled = !this.godModeEnabled;
    this.setToggleState(this.godModeButton, this.godModeEnabled);
    this.controls?.setGodModeEnabled?.(this.godModeEnabled);
  };

  private readonly handleAutoHazardsClick = (event: Event): void => {
    this.stopControlEvent(event);
    this.clearAutomatedBenchmark();
    this.autoHazardsEnabled = !this.autoHazardsEnabled;
    this.setToggleState(this.autoHazardsButton, this.autoHazardsEnabled);
    this.controls?.setAutoHazardsEnabled?.(this.autoHazardsEnabled);
  };

  private readonly handleMissileClick = (event: Event): void => {
    this.stopControlEvent(event);
    this.clearAutomatedBenchmark();
    this.controls?.spawnMissile?.();
  };

  private readonly handleZapperClick = (event: Event): void => {
    this.stopControlEvent(event);
    this.clearAutomatedBenchmark();
    this.controls?.spawnZapper?.();
  };

  private readonly handleZapperGroupClick = (event: Event): void => {
    this.stopControlEvent(event);
    this.clearAutomatedBenchmark();
    this.controls?.spawnZapperGroup?.();
  };

  private readonly handleLaserClick = (event: Event): void => {
    this.stopControlEvent(event);
    this.clearAutomatedBenchmark();
    this.controls?.spawnLaser?.();
  };

  private readonly handleSpikeClick = (event: Event): void => {
    this.stopControlEvent(event);
    this.clearAutomatedBenchmark();
    this.controls?.spawnSpike?.();
  };

  private readonly handleClearClick = (event: Event): void => {
    this.stopControlEvent(event);
    this.clearAutomatedBenchmark();
    this.controls?.clearHazards?.();
  };

  private readonly handleFreezeClick = (event: Event): void => {
    this.stopControlEvent(event);
    this.clearAutomatedBenchmark();
    this.simulationFrozen = !this.simulationFrozen;
    this.setToggleState(this.freezeButton, this.simulationFrozen);
    this.freezeButton.textContent = this.simulationFrozen ? '▶' : '⏸';
    this.freezeButton.title = this.simulationFrozen
      ? 'Resume gameplay simulation'
      : 'Freeze gameplay simulation';
    this.freezeButton.setAttribute('aria-label', this.freezeButton.title);
    this.controls?.setSimulationFrozen?.(this.simulationFrozen);
  };

  private readonly handleDeathClick = (event: Event): void => {
    this.stopControlEvent(event);
    this.clearAutomatedBenchmark();
    this.controls?.triggerDeath?.();
  };

  private readonly handleSkipClick = (event: Event): void => {
    this.stopControlEvent(event);
    this.clearAutomatedBenchmark();
    this.controls?.skipAhead?.();
  };

  private resetPerformanceMeasurements(): void {
    this.sampler.reset();
    this.previousGameStepTimestampMilliseconds = null;
    if (this.zapperCollisionWorkCounters) {
      resetPrototypeZapperCollisionWorkCounters(this.zapperCollisionWorkCounters);
    }
    this.controls?.resetWorkCounters?.();
    this.elapsedSinceRefreshMilliseconds = 0;
    this.refreshVisibleValues();
  }

  private readonly handleResetClick = (event: Event): void => {
    this.stopControlEvent(event);
    this.clearAutomatedBenchmark();
    this.resetPerformanceMeasurements();
  };

  private preparePerformancePreset(autoHazardsEnabled: boolean): void {
    if (!this.godModeEnabled) {
      this.godModeEnabled = true;
      this.setToggleState(this.godModeButton, true);
      this.controls?.setGodModeEnabled?.(true);
    }
    if (this.autoHazardsEnabled !== autoHazardsEnabled) {
      this.autoHazardsEnabled = autoHazardsEnabled;
      this.setToggleState(this.autoHazardsButton, autoHazardsEnabled);
      this.controls?.setAutoHazardsEnabled?.(autoHazardsEnabled);
    }
    if (this.simulationFrozen) {
      this.simulationFrozen = false;
      this.setToggleState(this.freezeButton, false);
      this.freezeButton.textContent = '⏸';
      this.freezeButton.title = 'Freeze gameplay simulation';
      this.freezeButton.setAttribute('aria-label', this.freezeButton.title);
      this.controls?.setSimulationFrozen?.(false);
    }
    if (this.wireframeCheckbox.checked) {
      this.wireframeCheckbox.checked = false;
      this.controls?.setWireframesEnabled(false);
    }

    this.resetPerformanceMeasurements();
    this.discardNextPerformanceSample = true;
  }

  private readonly handleNormalPerformanceClick = (event: Event): void => {
    this.stopControlEvent(event);
    this.startAutomatedBenchmark('normal');
  };

  private readonly handleZapperPerformanceClick = (event: Event): void => {
    this.stopControlEvent(event);
    this.startAutomatedBenchmark('zapper');
  };

  private readonly handleMemoryEvidenceClick = (event: Event): void => {
    this.stopControlEvent(event);
    this.clearAutomatedBenchmark();
    const benchmarkFpsIndex = DIRECTOR_FPS_LIMIT_OPTIONS.indexOf(
      DIRECTOR_AUTOMATED_BENCHMARK_FPS_LIMIT,
    );
    if (benchmarkFpsIndex < 0) {
      throw new RangeError('Memory evidence benchmark FPS limit is unavailable.');
    }

    this.fpsLimitIndex = benchmarkFpsIndex;
    this.controls?.setFpsLimit(DIRECTOR_AUTOMATED_BENCHMARK_FPS_LIMIT);
    this.refreshFpsLimitTitle();
    this.preparePerformancePreset(true);
    this.memoryEvidenceButton.dataset.benchmarkState = 'running';
    this.controls?.startMemoryEvidenceBenchmark?.();
    this.refreshMemoryEvidenceStatus();
  };

  private readonly handleEvidenceClick = (event: Event): void => {
    this.stopControlEvent(event);
    this.exportPerformanceEvidence({ targetSampleCount: null, trigger: 'manual' });
  };

  private startAutomatedBenchmark(kind: DirectorAutomatedBenchmarkKind): void {
    this.clearAutomatedBenchmark();
    const benchmarkFpsIndex = DIRECTOR_FPS_LIMIT_OPTIONS.indexOf(
      DIRECTOR_AUTOMATED_BENCHMARK_FPS_LIMIT,
    );
    if (benchmarkFpsIndex < 0) {
      throw new RangeError('Automated Director benchmark FPS limit is unavailable.');
    }

    this.fpsLimitIndex = benchmarkFpsIndex;
    this.controls?.setFpsLimit(DIRECTOR_AUTOMATED_BENCHMARK_FPS_LIMIT);
    this.refreshFpsLimitTitle();
    this.preparePerformancePreset(kind === 'normal');

    if (kind === 'normal') {
      this.controls?.startNormalPerformancePreset?.();
    } else {
      this.controls?.startZapperPerformancePreset?.();
    }

    this.automatedBenchmark = {
      kind,
      status: 'running',
      targetSampleCount: this.sampler.getWindowCapacity(),
    };
    this.refreshAutomatedBenchmarkStatus();
  }

  private completeAutomatedBenchmarkIfReady(): void {
    const benchmark = this.automatedBenchmark;
    if (
      benchmark === null ||
      benchmark.status !== 'running' ||
      this.sampler.getSampleCount() < benchmark.targetSampleCount
    ) {
      return;
    }

    benchmark.status = 'captured';
    this.refreshAutomatedBenchmarkStatus();
    this.exportPerformanceEvidence({
      targetSampleCount: benchmark.targetSampleCount,
      trigger: 'auto-window-full',
    });
  }

  private clearAutomatedBenchmark(): void {
    if (this.memoryEvidenceButton.dataset.benchmarkState === 'running') {
      this.controls?.cancelMemoryEvidenceBenchmark?.();
      this.memoryEvidenceButton.textContent = 'MEM';
      delete this.memoryEvidenceButton.dataset.benchmarkState;
    }

    if (this.automatedBenchmark === null) {
      return;
    }

    this.automatedBenchmark = null;
    delete this.normalPerformanceButton.dataset.benchmarkState;
    delete this.zapperPerformanceButton.dataset.benchmarkState;
    this.benchmarkStatusValue.hidden = true;
    setTextIfChanged(this.benchmarkStatusValue, '');
  }

  private refreshAutomatedBenchmarkStatus(): void {
    const benchmark = this.automatedBenchmark;
    if (benchmark === null) {
      this.benchmarkStatusValue.hidden = true;
      return;
    }

    const button =
      benchmark.kind === 'normal' ? this.normalPerformanceButton : this.zapperPerformanceButton;
    const otherButton =
      benchmark.kind === 'normal' ? this.zapperPerformanceButton : this.normalPerformanceButton;
    button.dataset.benchmarkState = benchmark.status;
    delete otherButton.dataset.benchmarkState;

    const label = benchmark.kind === 'normal' ? 'NP' : 'ZP';
    const sampleCount = Math.min(this.sampler.getSampleCount(), benchmark.targetSampleCount);
    const capturedSuffix = benchmark.status === 'captured' ? ' ✓' : '';
    this.benchmarkStatusValue.hidden = false;
    setTextIfChanged(
      this.benchmarkStatusValue,
      ` | BENCH ${label} ${sampleCount}/${benchmark.targetSampleCount}${capturedSuffix}`,
    );
  }

  private exportPerformanceEvidence(
    captureMetadata: Readonly<PerformanceEvidenceCaptureMetadata>,
  ): void {
    const limit = DIRECTOR_FPS_LIMIT_OPTIONS[this.fpsLimitIndex] ?? 0;
    const zapperWork = this.zapperCollisionWorkCounters
      ? Object.freeze({ ...this.zapperCollisionWorkCounters })
      : undefined;
    const runtime = this.controls?.readRuntimeMetrics?.();
    const snapshot = this.sampler.createSnapshot();
    const measuredFramesPerSecond =
      snapshot.averageFrameTimeMilliseconds !== null &&
      Number.isFinite(snapshot.averageFrameTimeMilliseconds) &&
      snapshot.averageFrameTimeMilliseconds > 0
        ? 1000 / snapshot.averageFrameTimeMilliseconds
        : 0;
    this.controls?.exportPerformanceEvidence?.(
      snapshot,
      measuredFramesPerSecond,
      limit,
      zapperWork,
      runtime,
      captureMetadata,
    );
  }

  private addControlListeners(element: HTMLElement, clickHandler: (event: Event) => void): void {
    element.addEventListener('pointerdown', this.handlePointerDown);
    element.addEventListener('pointerup', this.handlePointerRelease);
    element.addEventListener('pointercancel', this.handlePointerRelease);
    element.addEventListener('pointerleave', this.handlePointerRelease);
    element.addEventListener('click', clickHandler);
  }

  private removeControlListeners(element: HTMLElement, clickHandler: (event: Event) => void): void {
    element.removeEventListener('pointerdown', this.handlePointerDown);
    element.removeEventListener('pointerup', this.handlePointerRelease);
    element.removeEventListener('pointercancel', this.handlePointerRelease);
    element.removeEventListener('pointerleave', this.handlePointerRelease);
    element.removeEventListener('click', clickHandler);
  }

  private addTogglePointerListeners(element: HTMLElement): void {
    element.addEventListener('pointerdown', this.handleTogglePointerDown);
    element.addEventListener('pointerup', this.handleTogglePointerRelease);
    element.addEventListener('pointercancel', this.handleTogglePointerRelease);
    element.addEventListener('pointerleave', this.handleTogglePointerRelease);
  }

  private removeTogglePointerListeners(element: HTMLElement): void {
    element.removeEventListener('pointerdown', this.handleTogglePointerDown);
    element.removeEventListener('pointerup', this.handleTogglePointerRelease);
    element.removeEventListener('pointercancel', this.handleTogglePointerRelease);
    element.removeEventListener('pointerleave', this.handleTogglePointerRelease);
  }

  private stopControlEvent(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
  }

  private refreshFpsLimitTitle(): void {
    const currentLimit = DIRECTOR_FPS_LIMIT_OPTIONS[this.fpsLimitIndex] ?? 0;
    const nextLimit =
      DIRECTOR_FPS_LIMIT_OPTIONS[(this.fpsLimitIndex + 1) % DIRECTOR_FPS_LIMIT_OPTIONS.length] ?? 0;
    this.fpsValue.title = `FPS limit ${formatFpsLimit(currentLimit)}; click for ${formatFpsLimit(nextLimit)}`;
    this.fpsValue.setAttribute('aria-label', this.fpsValue.title);
  }

  private refreshVisibleValues(): void {
    const snapshot = this.sampler.createSnapshot();
    const measuredFramesPerSecond =
      snapshot.averageFrameTimeMilliseconds !== null &&
      Number.isFinite(snapshot.averageFrameTimeMilliseconds) &&
      snapshot.averageFrameTimeMilliseconds > 0
        ? 1000 / snapshot.averageFrameTimeMilliseconds
        : null;
    const measuredFps =
      measuredFramesPerSecond !== null ? `${Math.round(measuredFramesPerSecond)} FPS` : '-- FPS';
    const limit = DIRECTOR_FPS_LIMIT_OPTIONS[this.fpsLimitIndex] ?? 0;

    setTextIfChanged(this.fpsValue, `${measuredFps} [${formatFpsLimit(limit)}]`);
    setTextIfChanged(
      this.frameTimeValue,
      ` | ${formatMilliseconds(snapshot.currentFrameTimeMilliseconds)} ms`,
    );
    setTextIfChanged(this.statisticsValue, this.formatStatistics(snapshot));
    if (this.zapperCollisionWorkCounters) {
      setTextIfChanged(
        this.zapperWorkValue,
        this.formatZapperWorkCounters(this.zapperCollisionWorkCounters),
      );
    }
    const runtime = this.controls?.readRuntimeMetrics?.();
    if (runtime) {
      setTextIfChanged(this.runtimeValue, this.formatRuntimeMetrics(runtime));
    }
    this.refreshAutomatedBenchmarkStatus();
    this.refreshMemoryEvidenceStatus();
    setHealthIfChanged(this.fpsValue, getFpsHealth(measuredFramesPerSecond ?? 0));
    setHealthIfChanged(
      this.frameTimeValue,
      getFrameTimeHealth(snapshot.currentFrameTimeMilliseconds),
    );
  }

  private refreshMemoryEvidenceStatus(): void {
    const progress = this.controls?.readMemoryEvidenceProgress?.() ?? null;
    if (progress === null) {
      this.memoryEvidenceButton.textContent = 'MEM';
      delete this.memoryEvidenceButton.dataset.benchmarkState;
      return;
    }

    const clampedProgress = Math.min(1, Math.max(0, progress));
    if (clampedProgress >= 1) {
      this.memoryEvidenceButton.textContent = 'MEM✓';
      this.memoryEvidenceButton.dataset.benchmarkState = 'captured';
      return;
    }

    this.memoryEvidenceButton.textContent = `MEM ${Math.round(clampedProgress * 60)}s`;
    this.memoryEvidenceButton.dataset.benchmarkState = 'running';
  }

  private formatStatistics(snapshot: Readonly<PerformanceSnapshot>): string {
    return (
      ` | A ${formatMilliseconds(snapshot.averageFrameTimeMilliseconds)}` +
      ` | P95 ${formatMilliseconds(snapshot.p95FrameTimeMilliseconds)}` +
      ` | P99 ${formatMilliseconds(snapshot.p99FrameTimeMilliseconds)}` +
      ` | M ${formatMilliseconds(snapshot.worstFrameTimeMilliseconds)}` +
      ` | S ${snapshot.slowFrameCount}`
    );
  }

  private formatRuntimeMetrics(runtime: Readonly<PerformanceRuntimeMetrics>): string {
    return (
      ` | R H ${runtime.activeHazardCount}/${runtime.presentedHazardCount}` +
      ` C ${runtime.activeCollectibleCount}/${runtime.presentedCollectibleCount}` +
      ` P ${runtime.primitiveHazardPresentationCount}` +
      ` L ${runtime.laserPresentationCount}` +
      ` Z ${runtime.zapperPresentationCount}` +
      ` GO ${runtime.sceneGameObjectCount}` +
      (runtime.broadphaseWork
        ? ` | BP H ${runtime.broadphaseWork.hazardCandidateCount}/${runtime.broadphaseWork.hazardRetainedCount}` +
          ` E ${runtime.broadphaseWork.hazardCollisionEvaluationCount}` +
          ` C ${runtime.broadphaseWork.collectibleCandidateCount}/${runtime.broadphaseWork.collectibleRetainedCount}` +
          ` E ${runtime.broadphaseWork.collectibleCollisionEvaluationCount}` +
          ` T ${runtime.broadphaseWork.collectibleContactResolutionCount}`
        : '')
    );
  }

  private formatZapperWorkCounters(
    counters: Readonly<PrototypeZapperCollisionWorkCounters>,
  ): string {
    return (
      ` | Z C ${counters.collisionCallCount}` +
      ` B ${counters.broadphaseRejectedCallCount}` +
      ` Sm ${counters.evaluatedSampleCount}/${counters.candidateSampleCount}` +
      ` G ${counters.geometryResolutionCount}` +
      ` N ${counters.primaryNarrowphaseCheckCount}/${counters.secondaryNarrowphaseCheckCount}`
    );
  }
}
