import { describe, expect, it, vi } from 'vitest';
import { ViewportService } from '../../src/core/ViewportService';
import {
  DirectorPerformanceHud,
  type DirectorPerformanceHudControls,
} from '../../src/devtools/DirectorPerformanceHud';
import { InputService } from '../../src/input/InputService';
import { FakeDocument, FakeElement } from '../support/FakeDom';

/** Every benchmark waits for this many frames. */
const WINDOW = 300;
const AUTO = 'Automatic encounter generation';
const EVIDENCE = 'Copy structured performance evidence JSON';
const GOD_MODE = 'Godmode';
const MEMORY = 'Run 60-second no-thrust heap';
const MISSILE = 'Spawn Missile';
const NORMAL_BENCHMARK = 'Run 60 FPS normal benchmark';
const RESET = 'Reset performance statistics';
const WIREFRAMES = 'Show collision and gameplay wireframes';
const ZAPPER_BENCHMARK = 'Run 60 FPS Zapper benchmark';

const createHarness = () => {
  const container = new FakeElement(new FakeDocument());
  const input = new InputService();
  const controls = {
    cancelMemoryBenchmark: vi.fn(),
    clearHazards: vi.fn(),
    exportEvidence: vi.fn<DirectorPerformanceHudControls['exportEvidence']>(),
    readMemoryProgress: vi.fn<() => number | null>(() => null),
    readRuntime: vi.fn(() => ({
      activeCollectibleCount: 5,
      activeHazardCount: 7,
      laserPresentationCount: 1,
      presentedCollectibleCount: 5,
      presentedHazardCount: 7,
      primitiveHazardPresentationCount: 2,
      sceneGameObjectCount: 12,
      zapperPresentationCount: 4,
    })),
    setAutoHazards: vi.fn(),
    setFpsLimit: vi.fn(),
    setFrozen: vi.fn(),
    setGodMode: vi.fn(),
    setWireframes: vi.fn(),
    skipAhead: vi.fn(),
    spawnHazard: vi.fn(),
    startPreset: vi.fn(),
    triggerDeath: vi.fn(),
  } satisfies DirectorPerformanceHudControls;
  const hud = new DirectorPerformanceHud(container as unknown as HTMLElement, input, controls);
  const [root] = container.children;
  const [eye, fixedControls, values] = root?.children ?? [];
  const [frameTime, statistics, zapperWork, runtime, benchmarkStatus] = values?.children ?? [];
  if (
    !root ||
    !eye ||
    !fixedControls ||
    !values ||
    !frameTime ||
    !statistics ||
    !zapperWork ||
    !runtime ||
    !benchmarkStatus
  ) {
    throw new Error('Expected the Director HUD structure.');
  }
  let timestamp = 0;
  const find = (description: string) => container.find(description);
  return {
    benchmarkStatus,
    click: (description: string) => find(description).dispatch('click'),
    container,
    controls,
    eye,
    find,
    fixedControls,
    fps: find('FPS limit'),
    frameTime,
    hud,
    input,
    root,
    /** Lets frames of this length pass. The very first one only starts the measurement. */
    run: (milliseconds: number, frames = 1, counts = true): void => {
      if (timestamp === 0) hud.update(timestamp, true);
      for (let frame = 0; frame < frames; frame += 1) {
        timestamp += milliseconds;
        hud.update(timestamp, counts);
      }
    },
    runtime,
    /** Switches the collision wireframes like a tap on the box. */
    setWireframes: (checked: boolean): void => {
      const checkbox = find(WIREFRAMES);
      checkbox.checked = checked;
      checkbox.dispatch('change');
    },
    statistics,
    values,
    zapperWork,
  };
};

describe('DirectorPerformanceHud', () => {
  it('creates one compact DOM row and lays it out inside safe-area bounds', () => {
    const { container, fixedControls, hud, root, values } = createHarness();
    const safeArea = { bottom: 0, left: 44, right: 44, top: 12 };
    hud.layout(new ViewportService(844, 390, safeArea).getSnapshot());

    expect(container.children).toHaveLength(1);
    expect(root.className).toBe('director-performance-hud');
    expect(root.style).toMatchObject({ left: '52px', top: '20px', maxWidth: '740px' });
    expect(fixedControls.children).toHaveLength(5);
    expect(values.children).toHaveLength(5);
    const [, wireframes, playground] = fixedControls.children;
    expect(wireframes?.children).toHaveLength(2);
    expect(playground?.children.map(({ textContent }) => textContent)).toEqual(
      'GOD AUTO M Z ZG L SP CLR ⏸ ☠ NP ZP MEM +1K'.split(' '),
    );
  });

  it('samples every frame but refreshes formatted values at most every 250 ms', () => {
    const { controls, fps, frameTime, run, statistics } = createHarness();
    run(16, 17);

    // Once when the bar was made, with the first frame, and 250 ms later.
    expect(controls.readRuntime).toHaveBeenCalledTimes(3);
    expect(fps.textContent).toBe('63 FPS [∞]');
    expect(frameTime.textContent).toBe(' | 16.0 ms');
    expect(statistics.textContent).toContain('P95 16.0 | P99 16.0');
    expect(fps.dataset.health).toBe('good');
    expect(frameTime.dataset.health).toBe('good');
  });

  it('refreshes authoritative Zapper work only on the existing HUD cadence', () => {
    const { hud, run, zapperWork } = createHarness();
    Object.assign(hud.zapperWork, {
      broadphaseRejectedCallCount: 1,
      candidateSampleCount: 40,
      collisionCallCount: 2,
      evaluatedSampleCount: 30,
      geometryResolutionCount: 30,
      primaryNarrowphaseCheckCount: 30,
      secondaryNarrowphaseCheckCount: 12,
    });
    run(16);
    expect(zapperWork.textContent).toBe(' | Z C 2 B 1 Sm 30/40 G 30 N 30/12');
    const writesAfterRefresh = zapperWork.textWriteCount;

    hud.zapperWork.evaluatedSampleCount = 99;
    run(16, 15);
    expect(zapperWork.textWriteCount).toBe(writesAfterRefresh);
    expect(zapperWork.textContent).toContain('Sm 30/40');

    run(16);
    expect(zapperWork.textContent).toContain('Sm 99/40');
    expect(zapperWork.textWriteCount).toBe(writesAfterRefresh + 1);
  });

  it('reads and formats runtime counts only on the existing HUD cadence', () => {
    const { controls, hud, run, runtime } = createHarness();
    Object.assign(hud.broadphaseWork, {
      collectibleCandidateCount: 8,
      collectibleCollisionEvaluationCount: 6,
      collectibleContactResolutionCount: 4,
      collectibleRetainedCount: 50,
      hazardCandidateCount: 10,
      hazardCollisionEvaluationCount: 12,
      hazardRetainedCount: 70,
    });
    run(16);
    expect(controls.readRuntime).toHaveBeenCalledTimes(2);
    expect(runtime.textContent).toBe(
      ' | R H 7/7 C 5/5 P 2 L 1 Z 4 GO 12 | BP H 10/70 E 12 C 8/50 E 6 T 4',
    );
    run(16, 15);
    expect(controls.readRuntime).toHaveBeenCalledTimes(2);
    run(16);
    expect(controls.readRuntime).toHaveBeenCalledTimes(3);
  });

  it('cycles runtime FPS limits from unlimited through all requested presets', () => {
    const { controls, fps, run } = createHarness();
    run(16);
    expect(fps.title).toBe('FPS limit ∞; click for 30');
    const limits = [30, 60, 90, 120, 144, 0];
    for (const limit of limits) {
      fps.dispatch('click');
      expect(controls.setFpsLimit).toHaveBeenLastCalledWith(limit);
      expect(fps.textContent).toBe(`-- FPS [${limit || '∞'}]`);
    }
    expect(controls.setFpsLimit.mock.calls.map(([limit]) => limit)).toEqual(limits);
  });

  it('derives measured FPS from actual game-step wall-clock intervals', () => {
    const { click, controls, run } = createHarness();
    run(1000 / 60, 8);
    click(EVIDENCE);
    expect(controls.exportEvidence).toHaveBeenCalledOnce();
    expect(controls.exportEvidence.mock.calls[0]?.[0].measuredFps).toBeCloseTo(60, 9);
  });

  it('leaves out frames that do not count, however long they were', () => {
    const { click, controls, run } = createHarness();
    run(16);
    run(5_000, 2, false);
    run(17);
    click(EVIDENCE);
    expect(controls.exportEvidence.mock.calls[0]?.[0].frameTime).toMatchObject({
      averageFrameTimeMilliseconds: 16.5,
      currentFrameTimeMilliseconds: 17,
      sampleCount: 2,
      slowFrameCount: 0,
      worstFrameTimeMilliseconds: 17,
    });
  });

  it('uses the specified frame-time and FPS health bands', () => {
    const { click, fps, frameTime, run } = createHarness();
    expect(fps.dataset.health).toBe('unknown');
    expect(frameTime.dataset.health).toBe('unknown');
    for (const [milliseconds, health] of [
      [16, 'good'],
      [20, 'mild'],
      [30, 'noticeable'],
      [60, 'severe'],
    ] as const) {
      click(RESET);
      run(milliseconds, 20);
      expect(fps.dataset.health).toBe(health);
      expect(frameTime.dataset.health).toBe(health);
    }
  });

  it('hides values and playground controls together while sampling continues', () => {
    const { click, controls, eye, fixedControls, frameTime, root, run, statistics, values } =
      createHarness();
    run(16);
    const countWrites = () =>
      values.children.reduce((total, child) => total + child.textWriteCount, 0);
    const writesBeforeHide = countWrites();

    eye.dispatch('click');
    run(30, 20);
    for (const part of [fixedControls, values]) {
      expect(part.hidden).toBe(true);
      expect(part.style.display).toBe('none');
    }
    expect(eye.getAttribute('aria-pressed')).toBe('true');
    expect(root.dataset.collapsed).toBe('true');
    expect(countWrites()).toBe(writesBeforeHide);

    eye.dispatch('click');
    for (const part of [fixedControls, values]) {
      expect(part.hidden).toBe(false);
      expect(part.style.display).toBe('');
    }
    expect(eye.getAttribute('aria-pressed')).toBe('false');
    expect(frameTime.textContent).toBe(' | 30.0 ms');
    expect(statistics.textContent).toContain('S 20');
    click(EVIDENCE);
    expect(controls.exportEvidence.mock.calls[0]?.[0].frameTime.sampleCount).toBe(21);
  });

  it('toggles authoritative wireframe rendering from the compact HB control', () => {
    const { controls, setWireframes } = createHarness();
    setWireframes(true);
    expect(controls.setWireframes).toHaveBeenLastCalledWith(true);
    setWireframes(false);
    expect(controls.setWireframes).toHaveBeenLastCalledWith(false);
  });

  it.each([
    [GOD_MODE, 'setGodMode', false],
    [AUTO, 'setAutoHazards', true],
    ['Freeze gameplay', 'setFrozen', false],
  ] as const)('switches %s and shows its state', (description, control, initial) => {
    const { controls, find } = createHarness();
    const button = find(description);
    expect(button.dataset.active).toBe(String(initial));
    for (const active of [!initial, initial]) {
      button.dispatch('click');
      expect(controls[control]).toHaveBeenLastCalledWith(active);
      expect(button.dataset.active).toBe(String(active));
      expect(button.getAttribute('aria-pressed')).toBe(String(active));
    }
  });

  it('turns the freeze button into a play button', () => {
    const { find } = createHarness();
    const button = find('Freeze gameplay simulation');
    button.dispatch('click');
    expect(button.textContent).toBe('▶');
    expect(button.title).toBe('Resume gameplay simulation');
    button.dispatch('click');
    expect(button.textContent).toBe('⏸');
    expect(button.title).toBe('Freeze gameplay simulation');
  });

  it.each([
    [MISSILE, 'missile'],
    ['Spawn next deterministic Zapper variant', 'zapper'],
    ['Spawn next deterministic Zapper test group', 'zapper-group'],
    ['Spawn Timed Laser', 'laser'],
    ['Spawn Spike hazard', 'spike'],
  ])('%s: puts one %s on the course', (description, kind) => {
    const { click, controls } = createHarness();
    click(description);
    expect(controls.spawnHazard).toHaveBeenCalledExactlyOnceWith(kind);
  });

  it.each([
    ['Clear active test hazards', 'clearHazards'],
    ['Trigger normal death / fail-state flow', 'triggerDeath'],
    ['Skip ahead by 1,000 m', 'skipAhead'],
  ] as const)('%s: acts once', (description, control) => {
    const { click, controls } = createHarness();
    click(description);
    expect(controls[control]).toHaveBeenCalledOnce();
  });

  it.each([
    [NORMAL_BENCHMARK, 'NP', 'normal-run-v1', true],
    [ZAPPER_BENCHMARK, 'ZP', 'zapper-heavy-v1', false],
  ] as const)(
    '%s: captures the first full sample window under fixed conditions',
    (description, label, presetId, autoHazards) => {
      const { benchmarkStatus, click, controls, find, hud, run, setWireframes } = createHarness();
      const button = find(description);
      const freeze = find('Freeze gameplay simulation');
      const checkbox = find(WIREFRAMES);
      run(30);
      hud.zapperWork.candidateSampleCount = 50;
      if (autoHazards) click(AUTO);
      setWireframes(true);
      freeze.dispatch('click');

      button.dispatch('click');

      expect(controls.setFpsLimit).toHaveBeenLastCalledWith(60);
      expect(controls.setGodMode).toHaveBeenLastCalledWith(true);
      expect(controls.setAutoHazards).toHaveBeenLastCalledWith(autoHazards);
      expect(controls.setFrozen).toHaveBeenLastCalledWith(false);
      expect(controls.setWireframes).toHaveBeenLastCalledWith(false);
      expect(controls.startPreset).toHaveBeenCalledExactlyOnceWith(presetId);
      expect(find(GOD_MODE).dataset.active).toBe('true');
      expect(find(AUTO).dataset.active).toBe(String(autoHazards));
      expect(button.dataset.benchmarkState).toBe('running');
      expect(benchmarkStatus.hidden).toBe(false);
      expect(benchmarkStatus.textContent).toBe(` | BENCH ${label} 0/300`);
      expect(freeze.dataset.active).toBe('false');
      expect(freeze.textContent).toBe('⏸');
      expect(checkbox.checked).toBe(false);
      expect(hud.zapperWork.candidateSampleCount).toBe(0);

      // The first frame has nothing to be measured from.
      run(16, WINDOW);
      expect(controls.exportEvidence).not.toHaveBeenCalled();
      run(16);
      expect(button.dataset.benchmarkState).toBe('captured');
      expect(benchmarkStatus.textContent).toBe(` | BENCH ${label} 300/300 ✓`);
      run(16, WINDOW);
      expect(controls.exportEvidence).toHaveBeenCalledOnce();
      expect(controls.exportEvidence.mock.calls[0]?.[0]).toMatchObject({
        fpsLimit: 60,
        frameTime: { sampleCount: WINDOW, windowCapacity: WINDOW },
        measuredFps: 62.5,
        targetSampleCount: WINDOW,
        trigger: 'auto-window-full',
      });
    },
  );

  it('starts the 60-second memory evidence preset and reflects progress', () => {
    const { click, controls, find, run } = createHarness();
    const button = find(MEMORY);
    click(AUTO);
    controls.readMemoryProgress.mockReturnValue(0);
    button.dispatch('click');

    expect(controls.setFpsLimit).toHaveBeenLastCalledWith(60);
    expect(controls.setGodMode).toHaveBeenLastCalledWith(true);
    expect(controls.setAutoHazards).toHaveBeenLastCalledWith(true);
    expect(controls.startPreset).toHaveBeenCalledExactlyOnceWith('allocation-long-run-v1');
    for (const [progress, label, state] of [
      [0, 'MEM 0s', 'running'],
      [0.5, 'MEM 30s', 'running'],
      [1, 'MEM✓', 'captured'],
      [null, 'MEM', undefined],
    ] as const) {
      controls.readMemoryProgress.mockReturnValue(progress);
      run(16, 20);
      expect(button.textContent).toBe(label);
      expect(button.dataset.benchmarkState).toBe(state);
    }
  });

  it('cancels an active memory evidence run when a workload control changes', () => {
    const { click, controls, find } = createHarness();
    controls.readMemoryProgress.mockReturnValue(0);
    click(MEMORY);
    expect(find(MEMORY).dataset.benchmarkState).toBe('running');
    controls.cancelMemoryBenchmark.mockClear();
    controls.cancelMemoryBenchmark.mockImplementation(() =>
      controls.readMemoryProgress.mockReturnValue(null),
    );

    click(MISSILE);

    expect(controls.cancelMemoryBenchmark).toHaveBeenCalledOnce();
    expect(find(MEMORY).textContent).toBe('MEM');
    expect(find(MEMORY).dataset.benchmarkState).toBeUndefined();
  });

  it('cancels automated capture when a manual workload control changes the run', () => {
    const { benchmarkStatus, click, controls, find, run } = createHarness();
    click(NORMAL_BENCHMARK);
    run(16, 20);
    expect(find(NORMAL_BENCHMARK).dataset.benchmarkState).toBe('running');

    click(MISSILE);

    expect(find(NORMAL_BENCHMARK).dataset.benchmarkState).toBeUndefined();
    expect(benchmarkStatus.hidden).toBe(true);
    run(16, WINDOW + 1);
    expect(controls.exportEvidence).not.toHaveBeenCalled();
  });

  it('blocks gameplay and suppresses DOM control events without queuing thrust', () => {
    const { eye, find, fixedControls, input } = createHarness();
    input.pressPointer(7, 'touch');

    const down = eye.dispatch('pointerdown');
    expect(down.preventDefault).toHaveBeenCalledOnce();
    expect(down.stopPropagation).toHaveBeenCalledOnce();
    expect(input.getSnapshot()).toMatchObject({
      activePointerId: null,
      gameplayBlocked: true,
      pointerHeld: false,
      thrustHeld: false,
    });

    const up = eye.dispatch('pointerup');
    expect(up.preventDefault).toHaveBeenCalledOnce();
    expect(up.stopPropagation).toHaveBeenCalledOnce();
    expect(input.getSnapshot().gameplayBlocked).toBe(false);
    expect(input.consumePrimaryActionPress()).toBe(false);

    const wireframes = fixedControls.children[1];
    for (const control of [find(GOD_MODE), wireframes]) {
      for (const release of ['pointerup', 'pointercancel', 'pointerleave']) {
        control?.dispatch('pointerdown');
        expect(input.getSnapshot().gameplayBlocked).toBe(true);
        control?.dispatch(release);
        expect(input.getSnapshot().gameplayBlocked).toBe(false);
      }
    }
    // The browser still has to tick the box itself.
    expect(wireframes?.dispatch('pointerdown').preventDefault).not.toHaveBeenCalled();
  });

  it('exports one structured snapshot on demand without retaining live counter references', () => {
    const { click, controls, hud, run } = createHarness();
    run(16);
    Object.assign(hud.zapperWork, {
      candidateSampleCount: 40,
      collisionCallCount: 3,
      evaluatedSampleCount: 12,
    });
    hud.broadphaseWork.hazardCandidateCount = 10;

    click(EVIDENCE);

    expect(controls.exportEvidence).toHaveBeenCalledOnce();
    const capture = controls.exportEvidence.mock.calls[0]?.[0];
    const expected = {
      fpsLimit: 0,
      frameTime: { currentFrameTimeMilliseconds: 16, sampleCount: 1 },
      measuredFps: 62.5,
      runtime: {
        activeCollectibleCount: 5,
        activeHazardCount: 7,
        broadphaseWork: { hazardCandidateCount: 10 },
        sceneGameObjectCount: 12,
      },
      targetSampleCount: null,
      trigger: 'manual',
      zapperWork: { candidateSampleCount: 40, collisionCallCount: 3, evaluatedSampleCount: 12 },
    };
    expect(capture).toMatchObject(expected);
    hud.zapperWork.evaluatedSampleCount = 99;
    hud.broadphaseWork.hazardCandidateCount = 99;
    expect(capture).toMatchObject(expected);
  });

  it('resets frame metrics and collision work without replacing either owner', () => {
    const { click, frameTime, hud, run, runtime, statistics, zapperWork } = createHarness();
    const { broadphaseWork, zapperWork: zapperCounters } = hud;
    run(30);
    for (const counters of [broadphaseWork, zapperCounters]) {
      for (const name of Object.keys(counters)) Reflect.set(counters, name, 60);
    }

    click(RESET);

    expect(hud.broadphaseWork).toBe(broadphaseWork);
    expect(hud.zapperWork).toBe(zapperCounters);
    for (const counters of [broadphaseWork, zapperCounters]) {
      expect(Object.values(counters).every((count) => count === 0)).toBe(true);
    }
    expect(frameTime.textContent).toBe(' | -- ms');
    expect(statistics.textContent).toContain('M -- | S 0');
    expect(zapperWork.textContent).toBe(' | Z C 0 B 0 Sm 0/0 G 0 N 0/0');
    expect(runtime.textContent).toContain(' | BP H 0/0 E 0 C 0/0 E 0 T 0');
  });

  it('takes its DOM away and gives the input back when diagnostics are switched off', () => {
    const { eye, hud, input, root } = createHarness();
    eye.dispatch('pointerdown');
    hud.destroy();
    expect(root.removed).toBe(true);
    expect(input.getSnapshot().gameplayBlocked).toBe(false);
  });
});
