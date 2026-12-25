import type { ViewportSnapshot } from '../core/ViewportService';
import type { InputService } from '../input/InputService';
import {
  createPrototypeZapperCollisionWorkCounters,
  type PrototypeZapperCollisionWorkCounters,
  resetPrototypeZapperCollisionWorkCounters,
} from '../systems/HazardCollision';
import {
  createPrototypeBroadphaseWorkCounters,
  resetPrototypeBroadphaseWorkCounters,
} from '../systems/PrototypeBroadphaseWork';
import type { DirectorHazardKind } from './DirectorHazards';
import { createDirectorResponsiveLayout } from './DirectorResponsiveLayout';
import type { PerformanceCapture, PerformanceRuntimeMetrics } from './PerformanceEvidence';
import {
  PERFORMANCE_SAMPLE_WINDOW_SIZE,
  PerformanceSampler,
  type PerformanceSnapshot,
} from './PerformanceSampler';

const CLASS_NAME = 'director-performance-hud';
const REFRESH_MILLISECONDS = 250;
/** 0 stands for no limit. */
const FPS_LIMITS = [0, 30, 60, 90, 120, 144];
const BENCHMARK_FPS_LIMIT = 60;

export type DirectorPresetId = 'allocation-long-run-v1' | 'normal-run-v1' | 'zapper-heavy-v1';

/** What the bar may do. It shows the state of its own switches and measures frames, nothing else. */
export interface DirectorPerformanceHudControls {
  /** Ends a benchmark that still runs; a finished one keeps its tick. */
  readonly cancelMemoryBenchmark: () => void;
  readonly clearHazards: () => void;
  readonly exportEvidence: (capture: Readonly<PerformanceCapture>) => void;
  /** From 0 to 1, or null while there is no memory benchmark. */
  readonly readMemoryProgress: () => number | null;
  readonly readRuntime: () => Readonly<Omit<PerformanceRuntimeMetrics, 'broadphaseWork'>>;
  readonly setAutoHazards: (enabled: boolean) => void;
  readonly setFpsLimit: (limit: number) => void;
  readonly setFrozen: (frozen: boolean) => void;
  readonly setGodMode: (enabled: boolean) => void;
  readonly setWireframes: (enabled: boolean) => void;
  /** Moves the run on, to look at a later speed or place without flying there. */
  readonly skipAhead: () => void;
  readonly spawnHazard: (kind: DirectorHazardKind) => void;
  readonly startPreset: (id: DirectorPresetId) => void;
  readonly triggerDeath: () => void;
}

type PerformanceHealth = 'good' | 'mild' | 'noticeable' | 'severe' | 'unknown';

interface Toggle {
  active: boolean;
  readonly apply: (active: boolean) => void;
  readonly button: HTMLButtonElement;
}

interface AutomatedBenchmark {
  readonly button: HTMLButtonElement;
  captured: boolean;
  readonly label: string;
}

const formatMilliseconds = (value: number | null): string =>
  value === null ? '--' : value.toFixed(1);

const formatFpsLimit = (limit: number): string => (limit === 0 ? '∞' : String(limit));

const formatStatistics = (snapshot: Readonly<PerformanceSnapshot>): string =>
  ` | A ${formatMilliseconds(snapshot.averageFrameTimeMilliseconds)}` +
  ` | P95 ${formatMilliseconds(snapshot.p95FrameTimeMilliseconds)}` +
  ` | P99 ${formatMilliseconds(snapshot.p99FrameTimeMilliseconds)}` +
  ` | M ${formatMilliseconds(snapshot.worstFrameTimeMilliseconds)}` +
  ` | S ${snapshot.slowFrameCount}`;

const formatRuntime = ({
  broadphaseWork: work,
  ...runtime
}: Readonly<PerformanceRuntimeMetrics>): string =>
  ` | R H ${runtime.activeHazardCount}/${runtime.presentedHazardCount}` +
  ` C ${runtime.activeCollectibleCount}/${runtime.presentedCollectibleCount}` +
  ` P ${runtime.primitiveHazardPresentationCount}` +
  ` L ${runtime.laserPresentationCount}` +
  ` Z ${runtime.zapperPresentationCount}` +
  ` GO ${runtime.sceneGameObjectCount}` +
  ` | BP H ${work.hazardCandidateCount}/${work.hazardRetainedCount}` +
  ` E ${work.hazardCollisionEvaluationCount}` +
  ` C ${work.collectibleCandidateCount}/${work.collectibleRetainedCount}` +
  ` E ${work.collectibleCollisionEvaluationCount}` +
  ` T ${work.collectibleContactResolutionCount}`;

const formatZapperWork = (work: Readonly<PrototypeZapperCollisionWorkCounters>): string =>
  ` | Z C ${work.collisionCallCount}` +
  ` B ${work.broadphaseRejectedCallCount}` +
  ` Sm ${work.evaluatedSampleCount}/${work.candidateSampleCount}` +
  ` G ${work.geometryResolutionCount}` +
  ` N ${work.primaryNarrowphaseCheckCount}/${work.secondaryNarrowphaseCheckCount}`;

const getFrameTimeHealth = (milliseconds: number | null): PerformanceHealth => {
  if (milliseconds === null) return 'unknown';
  if (milliseconds <= 16.67) return 'good';
  if (milliseconds <= 25) return 'mild';
  return milliseconds <= 50 ? 'noticeable' : 'severe';
};

const getFpsHealth = (framesPerSecond: number | null): PerformanceHealth => {
  if (framesPerSecond === null) return 'unknown';
  if (framesPerSecond >= 59) return 'good';
  if (framesPerSecond >= 40) return 'mild';
  return framesPerSecond >= 20 ? 'noticeable' : 'severe';
};

const getMeasuredFps = (snapshot: Readonly<PerformanceSnapshot>): number | null =>
  snapshot.averageFrameTimeMilliseconds === null
    ? null
    : 1000 / snapshot.averageFrameTimeMilliseconds;

const setText = (element: HTMLElement, value: string): void => {
  if (element.textContent !== value) element.textContent = value;
};

const setHealth = (element: HTMLElement, health: PerformanceHealth): void => {
  if (element.dataset.health !== health) element.dataset.health = health;
};

const describe = (element: HTMLElement, title: string): void => {
  element.title = title;
  element.setAttribute('aria-label', title);
};

/** The bar of the Director: live frame times and work counters, and a button for every test. */
export class DirectorPerformanceHud {
  /** Filled by the run, shown and reset here. */
  readonly broadphaseWork = createPrototypeBroadphaseWorkCounters();
  readonly zapperWork = createPrototypeZapperCollisionWorkCounters();
  private readonly sampler = new PerformanceSampler();
  private readonly document: Document;
  private readonly root: HTMLElement;
  private readonly visibilityButton: HTMLButtonElement;
  private readonly fixedControls: HTMLElement;
  private readonly values: HTMLElement;
  private readonly fpsButton: HTMLButtonElement;
  private readonly wireframeCheckbox: HTMLInputElement;
  private readonly godMode: Toggle;
  private readonly autoHazards: Toggle;
  private readonly frozen: Toggle;
  private readonly memoryButton: HTMLButtonElement;
  private readonly frameTime: HTMLElement;
  private readonly statistics: HTMLElement;
  private readonly zapperWorkValue: HTMLElement;
  private readonly runtime: HTMLElement;
  private readonly benchmarkStatus: HTMLElement;
  private benchmark: AutomatedBenchmark | null = null;
  private fpsLimit = 0;
  private hidden = false;
  private millisecondsSinceRefresh = Number.POSITIVE_INFINITY;
  private previousTimestamp: number | null = null;

  constructor(
    container: HTMLElement,
    private readonly input: InputService,
    private readonly controls: Readonly<DirectorPerformanceHudControls>,
  ) {
    this.document = container.ownerDocument;
    this.root = this.createElement('div', CLASS_NAME);
    this.root.setAttribute('role', 'group');
    this.root.setAttribute('aria-label', 'Director performance monitor and playground controls');

    this.visibilityButton = this.createButton('👁', 'Hide Director values and controls', () =>
      this.toggleVisibility(),
    );
    this.visibilityButton.setAttribute('aria-pressed', 'false');
    this.fpsButton = this.createAction('', '', () => this.selectNextFpsLimit());
    this.fpsButton.className += ` ${CLASS_NAME}__fps`;
    this.wireframeCheckbox = this.createElement('input');
    this.godMode = this.createToggle(
      'GOD',
      'Godmode: survive lethal hazard contact',
      false,
      controls.setGodMode,
    );
    this.autoHazards = this.createToggle(
      'AUTO',
      'Automatic encounter generation',
      true,
      controls.setAutoHazards,
    );
    this.frozen = this.createToggle('⏸', 'Freeze gameplay simulation', false, (frozen) => {
      this.frozen.button.textContent = frozen ? '▶' : '⏸';
      describe(
        this.frozen.button,
        frozen ? 'Resume gameplay simulation' : 'Freeze gameplay simulation',
      );
      controls.setFrozen(frozen);
    });
    this.memoryButton = this.createAction(
      'MEM',
      'Run 60-second no-thrust heap/slow-frame trend; input cancels capture',
      () => this.startMemoryBenchmark(),
    );

    const playground = this.createElement('span', `${CLASS_NAME}__playground`);
    playground.append(
      this.godMode.button,
      this.autoHazards.button,
      this.createSpawner('M', 'Spawn Missile', 'missile'),
      this.createSpawner('Z', 'Spawn next deterministic Zapper variant', 'zapper'),
      this.createSpawner('ZG', 'Spawn next deterministic Zapper test group', 'zapper-group'),
      this.createSpawner('L', 'Spawn Timed Laser', 'laser'),
      this.createSpawner('SP', 'Spawn Spike hazard', 'spike'),
      this.createAction('CLR', 'Clear active test hazards', controls.clearHazards),
      this.frozen.button,
      this.createAction('☠', 'Trigger normal death / fail-state flow', controls.triggerDeath),
      this.createAction(
        'NP',
        'Run 60 FPS normal benchmark and auto-capture when the sample window is full',
        (button) => this.startBenchmark(button, 'NP', 'normal-run-v1', true),
      ),
      this.createAction(
        'ZP',
        'Run 60 FPS Zapper benchmark and auto-capture when the sample window is full',
        (button) => this.startBenchmark(button, 'ZP', 'zapper-heavy-v1', false),
      ),
      this.memoryButton,
      this.createAction('+1K', 'Skip ahead by 1,000 m', controls.skipAhead),
    );
    this.fixedControls = this.createElement('span', `${CLASS_NAME}__fixed-controls`);
    this.fixedControls.append(
      this.fpsButton,
      this.createWireframeToggle(),
      playground,
      this.createAction('↻', 'Reset performance statistics and collision work counters', () =>
        this.resetMeasurements(),
      ),
      // A look at the numbers does not disturb a benchmark.
      this.createButton('CP', 'Copy structured performance evidence JSON', () =>
        this.exportEvidence('manual'),
      ),
    );

    this.frameTime = this.createElement('span');
    this.statistics = this.createElement('span');
    this.zapperWorkValue = this.createElement('span');
    this.zapperWorkValue.title =
      'Zapper work: calls, broadphase rejects, evaluated/candidate samples, geometry resolutions, core/Graze narrowphase checks';
    this.runtime = this.createElement('span');
    this.runtime.title =
      'Runtime counts: active/presented hazards, active/presented collectibles, primitive/Laser/Zapper presentations, Phaser Scene Game Objects';
    this.benchmarkStatus = this.createElement('span', `${CLASS_NAME}__benchmark-status`);
    this.benchmarkStatus.hidden = true;
    this.benchmarkStatus.title =
      'Automated benchmark progress; capture occurs exactly when the bounded sample window first fills';
    this.values = this.createElement('span', `${CLASS_NAME}__values`);
    this.values.append(
      this.frameTime,
      this.statistics,
      this.zapperWorkValue,
      this.runtime,
      this.benchmarkStatus,
    );

    this.root.append(this.visibilityButton, this.fixedControls, this.values);
    container.append(this.root);
    this.describeFpsLimit();
    this.refreshValues();
  }

  /** Measures from game step to game step. The first step after a reset only starts it. */
  update(timestamp: number, counts: boolean): void {
    const interval = timestamp - (this.previousTimestamp ?? timestamp);
    this.previousTimestamp = timestamp;
    if (!counts || interval <= 0) return;
    this.sampler.sample(interval);

    this.captureFullBenchmark();
    if (this.hidden) return;
    this.millisecondsSinceRefresh += interval;
    if (this.millisecondsSinceRefresh < REFRESH_MILLISECONDS) return;
    this.millisecondsSinceRefresh = 0;
    this.refreshValues();
  }

  /** The bar is part of the page, so it wants CSS pixels. */
  layout(viewport: Readonly<ViewportSnapshot>): void {
    const { performanceHud } = createDirectorResponsiveLayout(viewport);
    this.root.style.left = `${performanceHud.x}px`;
    this.root.style.top = `${performanceHud.y}px`;
    this.root.style.maxWidth = `${performanceHud.width}px`;
  }

  readRuntime(): Readonly<PerformanceRuntimeMetrics> {
    return { ...this.controls.readRuntime(), broadphaseWork: { ...this.broadphaseWork } };
  }

  destroy(): void {
    this.input.setGameplayBlocked(false);
    this.root.remove();
  }

  private createElement<Tag extends 'button' | 'div' | 'input' | 'label' | 'span'>(
    tag: Tag,
    className?: string,
  ): HTMLElementTagNameMap[Tag] {
    const element = this.document.createElement(tag);
    if (className) element.className = className;
    return element;
  }

  private createButton(
    label: string,
    title: string,
    onClick: (button: HTMLButtonElement) => void,
  ): HTMLButtonElement {
    const button = this.createElement('button', `${CLASS_NAME}__button`);
    button.type = 'button';
    button.textContent = label;
    describe(button, title);
    this.blockGameplayBehind(button, true);
    button.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      onClick(button);
    });
    return button;
  }

  /** Changes the run or the measurement, so a benchmark that is under way is void. */
  private createAction(
    label: string,
    title: string,
    act: (button: HTMLButtonElement) => void,
  ): HTMLButtonElement {
    return this.createButton(label, title, (button) => {
      this.cancelBenchmarks();
      act(button);
    });
  }

  private createSpawner(label: string, title: string, kind: DirectorHazardKind): HTMLButtonElement {
    return this.createAction(label, title, () => this.controls.spawnHazard(kind));
  }

  private createToggle(
    label: string,
    title: string,
    active: boolean,
    apply: (active: boolean) => void,
  ): Toggle {
    const button = this.createAction(label, title, () => this.setToggle(toggle, !toggle.active));
    const toggle: Toggle = { active, apply, button };
    this.showToggle(toggle);
    return toggle;
  }

  private createWireframeToggle(): HTMLLabelElement {
    const title = 'Show collision and gameplay wireframes';
    const label = this.createElement('label', `${CLASS_NAME}__toggle`);
    label.title = title;
    this.wireframeCheckbox.type = 'checkbox';
    this.wireframeCheckbox.setAttribute('aria-label', title);
    this.wireframeCheckbox.addEventListener('change', (event) => {
      event.stopPropagation();
      this.cancelBenchmarks();
      this.controls.setWireframes(this.wireframeCheckbox.checked);
    });
    const text = this.createElement('span');
    text.textContent = 'HB';
    label.append(this.wireframeCheckbox, text);
    this.blockGameplayBehind(label, false);
    return label;
  }

  /** A finger on the bar must not fly her. */
  private blockGameplayBehind(element: HTMLElement, preventDefault: boolean): void {
    const listen = (type: string, blocked: boolean): void =>
      element.addEventListener(type, (event) => {
        if (preventDefault) event.preventDefault();
        event.stopPropagation();
        this.input.setGameplayBlocked(blocked);
      });
    listen('pointerdown', true);
    for (const type of ['pointerup', 'pointercancel', 'pointerleave']) listen(type, false);
  }

  private setToggle(toggle: Toggle, active: boolean): void {
    if (toggle.active === active) return;
    toggle.active = active;
    this.showToggle(toggle);
    toggle.apply(active);
  }

  private showToggle({ active, button }: Readonly<Toggle>): void {
    button.dataset.active = String(active);
    button.setAttribute('aria-pressed', String(active));
  }

  private toggleVisibility(): void {
    this.hidden = !this.hidden;
    for (const part of [this.fixedControls, this.values]) {
      part.hidden = this.hidden;
      part.style.display = this.hidden ? 'none' : '';
    }
    describe(
      this.visibilityButton,
      this.hidden ? 'Show Director values and controls' : 'Hide Director values and controls',
    );
    this.visibilityButton.setAttribute('aria-pressed', String(this.hidden));
    this.root.dataset.collapsed = String(this.hidden);
    if (this.hidden) return;
    this.millisecondsSinceRefresh = 0;
    this.refreshValues();
  }

  private selectNextFpsLimit(): void {
    this.setFpsLimit(this.getNextFpsLimit());
    this.resetMeasurements();
  }

  private getNextFpsLimit(): number {
    return FPS_LIMITS[(FPS_LIMITS.indexOf(this.fpsLimit) + 1) % FPS_LIMITS.length] ?? 0;
  }

  private setFpsLimit(limit: number): void {
    this.fpsLimit = limit;
    this.controls.setFpsLimit(limit);
    this.describeFpsLimit();
  }

  private describeFpsLimit(): void {
    describe(
      this.fpsButton,
      `FPS limit ${formatFpsLimit(this.fpsLimit)}; click for ${formatFpsLimit(this.getNextFpsLimit())}`,
    );
  }

  private resetMeasurements(): void {
    this.sampler.reset();
    this.previousTimestamp = null;
    resetPrototypeZapperCollisionWorkCounters(this.zapperWork);
    resetPrototypeBroadphaseWorkCounters(this.broadphaseWork);
    this.millisecondsSinceRefresh = 0;
    this.refreshValues();
  }

  /** Every benchmark runs under the same conditions, whatever the Director had switched on. */
  private prepareBenchmark(autoHazards: boolean): void {
    this.setFpsLimit(BENCHMARK_FPS_LIMIT);
    this.setToggle(this.godMode, true);
    this.setToggle(this.autoHazards, autoHazards);
    this.setToggle(this.frozen, false);
    if (this.wireframeCheckbox.checked) {
      this.wireframeCheckbox.checked = false;
      this.controls.setWireframes(false);
    }
    this.resetMeasurements();
  }

  private startBenchmark(
    button: HTMLButtonElement,
    label: string,
    presetId: DirectorPresetId,
    autoHazards: boolean,
  ): void {
    this.prepareBenchmark(autoHazards);
    this.controls.startPreset(presetId);
    this.benchmark = { button, captured: false, label };
    this.refreshBenchmarkStatus();
  }

  private startMemoryBenchmark(): void {
    this.prepareBenchmark(true);
    this.controls.startPreset('allocation-long-run-v1');
    this.refreshMemoryStatus();
  }

  private captureFullBenchmark(): void {
    if (
      !this.benchmark ||
      this.benchmark.captured ||
      this.sampler.getSampleCount() < PERFORMANCE_SAMPLE_WINDOW_SIZE
    ) {
      return;
    }
    this.benchmark.captured = true;
    this.refreshBenchmarkStatus();
    this.exportEvidence('auto-window-full');
  }

  private cancelBenchmarks(): void {
    this.controls.cancelMemoryBenchmark();
    this.refreshMemoryStatus();
    delete this.benchmark?.button.dataset.benchmarkState;
    this.benchmark = null;
    this.refreshBenchmarkStatus();
  }

  private exportEvidence(trigger: PerformanceCapture['trigger']): void {
    const snapshot = this.sampler.createSnapshot();
    this.controls.exportEvidence({
      measuredFps: getMeasuredFps(snapshot),
      fpsLimit: this.fpsLimit,
      frameTime: snapshot,
      targetSampleCount: trigger === 'manual' ? null : PERFORMANCE_SAMPLE_WINDOW_SIZE,
      trigger,
      runtime: this.readRuntime(),
      zapperWork: { ...this.zapperWork },
    });
  }

  private refreshValues(): void {
    const snapshot = this.sampler.createSnapshot();
    const fps = getMeasuredFps(snapshot);
    const frameTime = snapshot.currentFrameTimeMilliseconds;
    setText(
      this.fpsButton,
      `${fps === null ? '--' : Math.round(fps)} FPS [${formatFpsLimit(this.fpsLimit)}]`,
    );
    setHealth(this.fpsButton, getFpsHealth(fps));
    setText(this.frameTime, ` | ${formatMilliseconds(frameTime)} ms`);
    setHealth(this.frameTime, getFrameTimeHealth(frameTime));
    setText(this.statistics, formatStatistics(snapshot));
    setText(this.zapperWorkValue, formatZapperWork(this.zapperWork));
    setText(this.runtime, formatRuntime(this.readRuntime()));
    this.refreshBenchmarkStatus();
    this.refreshMemoryStatus();
  }

  private refreshBenchmarkStatus(): void {
    const { benchmark } = this;
    this.benchmarkStatus.hidden = benchmark === null;
    if (!benchmark) {
      setText(this.benchmarkStatus, '');
      return;
    }
    benchmark.button.dataset.benchmarkState = benchmark.captured ? 'captured' : 'running';
    setText(
      this.benchmarkStatus,
      ` | BENCH ${benchmark.label} ${this.sampler.getSampleCount()}/${PERFORMANCE_SAMPLE_WINDOW_SIZE}` +
        (benchmark.captured ? ' ✓' : ''),
    );
  }

  private refreshMemoryStatus(): void {
    const progress = this.controls.readMemoryProgress();
    if (progress === null) {
      setText(this.memoryButton, 'MEM');
      delete this.memoryButton.dataset.benchmarkState;
      return;
    }
    setText(this.memoryButton, progress >= 1 ? 'MEM✓' : `MEM ${Math.round(progress * 60)}s`);
    this.memoryButton.dataset.benchmarkState = progress >= 1 ? 'captured' : 'running';
  }
}
