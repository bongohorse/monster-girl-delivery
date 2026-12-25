import { afterEach, describe, expect, it, vi } from 'vitest';
import { ViewportService } from '../../../src/core/ViewportService';
import { getPrototypePlayerX } from '../../../src/game/PrototypeFlightLayout';
import {
  getLogicalHazardSpawnIdentity,
  type LogicalHazardSpawnInstance,
} from '../../../src/generation/PatternSpawnScheduler';
import { getTimedLaserLifecycle } from '../../../src/hazards/TelegraphedHazardSimulation';
import { createFoundation, type FoundationHarness } from '../../support/FoundationHarness';

const LASER = 'Spawn Timed Laser';
const NORMAL_BENCHMARK = 'Run 60 FPS normal benchmark';
const SPIKE = 'Spawn Spike';
const ZAPPER = 'Spawn next deterministic Zapper variant';
const ZAPPER_BENCHMARK = 'Run 60 FPS Zapper benchmark';

const centerY = ({ hitbox }: Readonly<LogicalHazardSpawnInstance>): number =>
  (hitbox.top + hitbox.bottom) / 2;

const screenLeft = (
  { run, viewportService }: FoundationHarness,
  spawn: Readonly<LogicalHazardSpawnInstance> | undefined,
): number =>
  getPrototypePlayerX(viewportService.getSnapshot()) +
  (spawn?.hitbox.left ?? 0) -
  run().motion.distance;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Foundation Director mode boundary', () => {
  it('spawns a real Missile from the Director HUD independently of the AUTO catalog', () => {
    const { click, manualHazards } = createFoundation({ director: true });
    click('Spawn Missile');
    expect(manualHazards()).toMatchObject([{ behavior: { kind: 'target-lock-strike' } }]);
  });

  it('spawns the selected static Spike through the Director HUD independently of AUTO', () => {
    const harness = createFoundation({ director: true });
    harness.click(SPIKE);
    const hazards = harness.manualHazards();
    expect(hazards).toHaveLength(1);
    expect(hazards[0]).toMatchObject({ behavior: { kind: 'static' }, type: 'molten-spike' });
    expect(screenLeft(harness, hazards[0])).toBeGreaterThan(
      harness.viewportService.getSnapshot().width,
    );
  });

  it('keeps a spawned hazard until it has left the screen', () => {
    const { click, foundation, manualHazards, run, stream, write } = createFoundation({
      director: true,
    });
    click('Godmode');
    click('Automatic encounter');
    click(SPIKE);
    const right = manualHazards()[0]?.hitbox.right ?? 0;
    const flyPast = (distanceBehind: number) => {
      const distance = right + distanceBehind;
      write('runState', { ...run(), motion: { distance, simulationSeconds: 0 } });
      write('hazardStream', { ...stream(), runDistance: distance });
      foundation.update(0, 16);
    };
    // Its right edge is still 20 units inside the left edge of the widest stage.
    flyPast(getPrototypePlayerX(new ViewportService(1_040, 480).getSnapshot()) - 20);
    expect(manualHazards()).toHaveLength(1);
    flyPast(500);
    expect(manualHazards()).toHaveLength(0);
  });

  it('keeps a spawned missile until it has flown', () => {
    const { click, foundation, manualHazards } = createFoundation({ director: true });
    click('Godmode');
    click('Automatic encounter');
    click('Spawn Missile');
    const run = (frames: number) => {
      for (let frame = 0; frame < frames; frame += 1) foundation.update(0, 50);
    };
    // It warns and locks for 3 seconds, then flies for 3.2.
    run(100);
    expect(manualHazards()).toHaveLength(1);
    run(40);
    expect(manualHazards()).toHaveLength(0);
  });

  it('varies SP heights deterministically without consuming AUTO generation state', () => {
    const collect = () => {
      const { click, manualHazards, stream } = createFoundation({ director: true });
      const streamBefore = stream();
      for (let index = 0; index < 8; index += 1) click(SPIKE);
      expect(stream()).toBe(streamBefore);
      const hazards = manualHazards();
      expect(hazards).toHaveLength(8);
      expect(hazards.every(({ behavior }) => behavior.kind === 'static')).toBe(true);
      return hazards.map(({ hitbox }) => hitbox.top);
    };
    const heights = collect();
    expect(heights).toEqual(collect());
    expect(new Set(heights).size).toBe(8);
  });

  it('does not construct Director tooling when Director mode is disabled', () => {
    const { container, foundation, read, run, scene, services } = createFoundation();
    const getLifecycleSnapshot = vi.spyOn(services.lifecycle, 'getSnapshot');
    const runMotionBefore = services.runMotion.getSnapshot();

    foundation.update(0, 16);

    expect(container.children).toEqual([]);
    expect(scene.texts).toEqual([]);
    expect(read('directorTools')).toBeUndefined();
    expect(run().motion.simulationSeconds).toBeCloseTo(0.016);
    expect(services.input.getSnapshot().gameplayBlocked).toBe(false);
    expect(services.runMotion.getSnapshot()).toEqual(runMotionBefore);
    expect(getLifecycleSnapshot).not.toHaveBeenCalled();
  });

  it('keeps Director tooling enabled when Director mode is enabled', () => {
    const { container, foundation, readTool, scene } = createFoundation({ director: true });

    expect(container.children).toHaveLength(1);
    expect(scene.texts.map(({ label }) => label)).toEqual(
      expect.arrayContaining(['Restart same seed', 'New random seed']),
    );
    expect(readTool('broadphaseWork')).toMatchObject({
      collectibleCandidateCount: 0,
      collectibleRetainedCount: 0,
      hazardCandidateCount: 0,
      hazardRetainedCount: 0,
    });
    expect(readTool('zapperWork')).toMatchObject({
      broadphaseRejectedCallCount: 0,
      candidateSampleCount: 0,
      collisionCallCount: 0,
      evaluatedSampleCount: 0,
      geometryResolutionCount: 0,
      primaryNarrowphaseCheckCount: 0,
      secondaryNarrowphaseCheckCount: 0,
    });
    for (let step = 0; step < 3; step += 1) container.find('FPS limit').dispatch('click');
    expect(scene.game.loop.setFPSLimit).toHaveBeenLastCalledWith(90);

    const update = vi.spyOn(readTool<{ update: () => void }>('hud'), 'update');
    foundation.update(1_000, 16);
    expect(update).toHaveBeenCalledWith(1_000, true);
  });

  it('uses Director Z to start the deterministic Zapper cycle fully beyond the right viewport edge', () => {
    const harness = createFoundation({ director: true });
    harness.click(ZAPPER);
    const hazards = harness.manualHazards();
    expect(hazards).toHaveLength(1);
    expect(hazards[0]?.behavior).toMatchObject({ kind: 'zapper', angleDegrees: 0, length: 80 });
    expect(screenLeft(harness, hazards[0])).toBeCloseTo(
      harness.viewportService.getSnapshot().width + 24,
      9,
    );
  });

  it('cycles all eight real Zapper variants in the approved order and registers TIMED authority', () => {
    const { click, manualHazards, read } = createFoundation({ director: true });
    for (let index = 0; index < 9; index += 1) click(ZAPPER);

    const hazards = manualHazards();
    expect(hazards.map(({ behavior }) => behavior)).toMatchObject([
      { kind: 'zapper', angleDegrees: 0, length: 80 },
      { kind: 'zapper', angleDegrees: 0, length: 200 },
      { kind: 'zapper', angleDegrees: 90, length: 80 },
      { kind: 'zapper', angleDegrees: -45, length: 80 },
      { kind: 'zapper', angleDegrees: 45, length: 80 },
      { kind: 'zapper', rotation: { direction: 'clockwise', speedDegreesPerSecond: 30 } },
      { kind: 'zapper', rotation: { direction: 'counterclockwise', speedDegreesPerSecond: 30 } },
      { kind: 'zapper', timing: { offSeconds: 0.8, chargeSeconds: 1.2, onSeconds: 1.2 } },
      { kind: 'zapper', angleDegrees: 0, length: 80 },
    ]);

    const { instances } = read<{
      instances: ReadonlyArray<{ lifecycle: { phase: string }; spawnIdentity: string }>;
    }>('timedZapperState');
    const timed = hazards[7];
    if (!timed) throw new Error('Expected the timed Zapper.');
    // The generated run may bring a blinking Zapper of its own.
    const manual = instances.filter(
      ({ spawnIdentity }) => spawnIdentity === getLogicalHazardSpawnIdentity(timed),
    );
    expect(manual).toHaveLength(1);
    expect(manual[0]?.lifecycle.phase).toBe('off');
  });

  it('uses ZG for deterministic multi-Zapper groups and CLR resets both cycles', () => {
    const { click, manualHazards } = createFoundation({ director: true });
    click('Spawn next deterministic Zapper test group');
    const [upper, lower, ...rest] = manualHazards();
    expect(rest).toEqual([]);
    for (const hazard of [upper, lower]) {
      expect(hazard?.behavior).toMatchObject({ angleDegrees: 0, length: 140 });
    }
    if (!upper || !lower) throw new Error('Expected two Zappers.');
    expect(centerY(upper)).not.toBe(centerY(lower));

    click(ZAPPER);
    click(ZAPPER);
    click('Clear active test hazards');
    expect(manualHazards()).toEqual([]);

    click(ZAPPER);
    expect(manualHazards()).toHaveLength(1);
    expect(manualHazards()[0]?.behavior).toMatchObject({ angleDegrees: 0, length: 80 });
  });

  it('cycles from single lanes into multi-Laser groups and registers every lifecycle', () => {
    const { click, manualHazards, telegraphs } = createFoundation({ director: true });
    for (let index = 0; index < 6; index += 1) click(LASER);

    const hazards = manualHazards();
    expect(hazards.map(centerY)).toEqual([294, 244, 195, 146, 96, 294, 244, 195]);
    for (const hazard of hazards) {
      expect(hazard.behavior.kind).toBe('laser');
      expect(getTimedLaserLifecycle(telegraphs(), hazard)).toMatchObject({
        complete: false,
        elapsedPhaseSeconds: 0,
        phase: 'off',
      });
    }
  });

  it('resets the Laser lane/group cycle to LOW when Director hazards are cleared', () => {
    const { click, manualHazards } = createFoundation({ director: true });
    for (let index = 0; index < 7; index += 1) click(LASER);
    click('Clear active test hazards');
    expect(manualHazards()).toEqual([]);

    click(LASER);
    expect(manualHazards()).toHaveLength(1);
    expect(manualHazards().map(centerY)).toEqual([294]);
  });

  it('restarts one fixed normal generated run and records its preset identity', () => {
    const { click, collectibles, foundation, manualHazards, read, readTool, run, stream } =
      createFoundation({
        director: true,
      });
    click(NORMAL_BENCHMARK);
    const first = { collectibles: collectibles(), stream: stream() };

    const expectFreshPreset = () => {
      expect(manualHazards()).toEqual([]);
      expect(readTool('presetId')).toBe('normal-run-v1');
      expect(read('directorGodModeEnabled')).toBe(true);
      expect(read('directorAutoHazardsEnabled')).toBe(true);
      expect(run()).toMatchObject({ motion: { distance: 0 } });
    };
    expectFreshPreset();

    foundation.update(0, 250);
    click(NORMAL_BENCHMARK);

    expectFreshPreset();
    expect(stream().generationState.seed).toBe(first.stream.generationState.seed);
    expect(stream().spawns).toEqual(first.stream.spawns);
    expect(collectibles()).toEqual(first.collectibles);

    click(ZAPPER);
    expect(readTool('presetId')).toBeNull();
  });

  it('restarts one fixed Zapper performance workload and records its preset identity', () => {
    const { click, foundation, manualHazards, read, readTool, run } = createFoundation({
      director: true,
    });
    click(ZAPPER_BENCHMARK);

    const first = manualHazards();
    expect(first).toHaveLength(14);
    const behaviors = first.map(({ behavior }) => {
      if (behavior.kind !== 'zapper') throw new Error('Expected only Zappers.');
      return behavior;
    });
    expect(new Set(first.map(({ patternId }) => patternId))).toEqual(
      new Set(['director-zapper-performance-v1:director-1']),
    );
    expect(
      new Set(behaviors.flatMap(({ rotation }) => rotation?.speedDegreesPerSecond ?? [])),
    ).toEqual(new Set([30, 60, 90]));
    expect(behaviors.some(({ timing }) => timing !== undefined)).toBe(true);

    const expectFreshPreset = () => {
      expect(manualHazards()).toEqual(first);
      expect(readTool('presetId')).toBe('zapper-heavy-v1');
      expect(read('directorGodModeEnabled')).toBe(true);
      expect(read('directorAutoHazardsEnabled')).toBe(false);
      expect(run()).toMatchObject({ motion: { distance: 0 } });
    };
    expectFreshPreset();

    foundation.update(0, 250);
    click(ZAPPER_BENCHMARK);
    expectFreshPreset();

    click(ZAPPER);
    expect(readTool('presetId')).toBeNull();
  });

  it('starts explicit new seeds and makes each one the same-seed restart authority', () => {
    const { foundation, run, services, stream, tap, telegraphs } = createFoundation({
      director: true,
    });
    const firstNewSeed = (stream().generationState.seed + 1) >>> 0;
    const secondNewSeed = (firstNewSeed + 1) >>> 0;
    // The same number twice: the second run still has to be a new one.
    const getRandomValues = vi.fn((values: Uint32Array) => values.fill(firstNewSeed));
    vi.stubGlobal('crypto', { getRandomValues });

    foundation.update(0, 50);
    services.input.pressPointer(7, 'touch');
    tap('New random seed');

    const first = { run: run(), stream: stream(), telegraphs: telegraphs() };
    expect(first.stream.generationState.seed).toBe(firstNewSeed);
    expect(first.run.motion.distance).toBe(0);
    expect(services.input.getSnapshot()).toMatchObject({
      activePointerId: null,
      gameplayBlocked: false,
      pointerHeld: false,
      thrustHeld: false,
    });
    expect(services.input.consumePrimaryActionPress()).toBe(false);

    for (let repeat = 0; repeat < 2; repeat += 1) {
      foundation.update(0, 50);
      tap('Restart same seed');
      expect(run()).toEqual(first.run);
      expect(stream()).toEqual(first.stream);
      expect(telegraphs()).toEqual(first.telegraphs);
    }

    tap('New random seed');
    expect(stream().generationState.seed).toBe(secondNewSeed);
    expect(run()).toEqual(first.run);
    expect(getRandomValues).toHaveBeenCalledTimes(2);
    expect(services.input.getSnapshot().gameplayBlocked).toBe(false);
    expect(services.input.isThrustHeld()).toBe(false);
    expect(services.input.consumePrimaryActionPress()).toBe(false);
  });

  it('gates raw samples during pause and on the first resume frame', () => {
    const { foundation, readTool, services } = createFoundation({ director: true });
    const update = vi.spyOn(readTool<{ update: () => void }>('hud'), 'update');

    services.lifecycle.pause('hidden');
    foundation.update(1_000, 5_000);
    expect(update).toHaveBeenLastCalledWith(1_000, false);

    services.lifecycle.resume('hidden');
    foundation.update(6_000, 5_000);
    expect(update).toHaveBeenLastCalledWith(6_000, false);

    foundation.update(6_016, 16);
    expect(update).toHaveBeenLastCalledWith(6_016, true);
  });
});

describe('Foundation evidence', () => {
  /** What a browser offers the export, with the order in which it is used. */
  const stubBrowser = () => {
    const steps: string[] = [];
    const stored = new Map<string, string>();
    const writeText = vi.fn(async (_text: string) => undefined);
    const anchor = {
      click: vi.fn(() => steps.push(`download ${Reflect.get(anchor, 'download')}`)),
      remove: vi.fn(),
    };
    vi.stubGlobal('__MGD_BUILD_COMMIT__', '0123456789abcdef');
    vi.stubGlobal('navigator', { clipboard: { writeText }, userAgent: 'test browser' });
    vi.stubGlobal('window', {
      addEventListener: vi.fn(),
      devicePixelRatio: 2,
      localStorage: {
        setItem: (key: string, value: string) => {
          steps.push(`store ${key}`);
          stored.set(key, value);
        },
      },
      setTimeout: vi.fn(),
    });
    vi.stubGlobal('document', {
      body: { append: vi.fn() },
      createElement: () => anchor,
      getElementById: () => null,
    });
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:evidence');
    return { steps, stored, writeText };
  };

  it('keeps and copies performance evidence on request', () => {
    const { click, foundation, services, stream } = createFoundation({ director: true });
    const { steps, stored, writeText } = stubBrowser();
    for (let frame = 1; frame <= 11; frame += 1) foundation.update(frame * 20, 20);

    click('Copy structured performance evidence JSON');

    expect(steps).toEqual(['store mgd:last-performance-evidence']);
    const text = stored.get('mgd:last-performance-evidence') ?? '';
    expect(writeText).toHaveBeenCalledExactlyOnceWith(text);
    const report = JSON.parse(text);
    expect(Object.keys(report)).toEqual([
      'build',
      'capture',
      'context',
      'display',
      'capturedAtIso',
      'schemaVersion',
    ]);
    expect(report).toMatchObject({
      build: { commit: '0123456789abcdef', mode: 'development' },
      capture: {
        fpsLimit: 0,
        frameTime: { sampleCount: 10 },
        runtime: { broadphaseWork: { hazardCandidateCount: expect.any(Number) } },
        targetSampleCount: null,
        trigger: 'manual',
        zapperWork: { collisionCallCount: expect.any(Number) },
      },
      context: {
        directorAutoHazardsEnabled: true,
        directorGodModeEnabled: false,
        performancePresetId: null,
        runSeed: stream().generationState.seed,
        tuning: {
          baseScrollSpeed: services.runMotion.getSnapshot().baseScrollSpeed,
          effectiveScrollSpeed: stream().schedulingWindow.scrollSpeed,
          flightGravity: services.flightTuning.getSnapshot().gravity,
          flightThrust: services.flightTuning.getSnapshot().thrust,
        },
      },
      display: { canvasBackingHeight: 800, canvasBackingWidth: 400, devicePixelRatio: 2 },
      schemaVersion: 7,
    });
    expect(report.capture.measuredFps).toBeCloseTo(50);
    expect(Object.keys(report.context).sort()).toEqual([
      'diagnosticsEnabled',
      'directorAutoHazardsEnabled',
      'directorGodModeEnabled',
      'directorSimulationFrozen',
      'performancePresetId',
      'runDistance',
      'runSeed',
      'tuning',
      'wireframesEnabled',
    ]);
  });

  it('saves a full benchmark as a file, after storing it for the app', () => {
    const { click, foundation } = createFoundation({ director: true });
    const { steps, stored } = stubBrowser();
    click(NORMAL_BENCHMARK);
    for (let frame = 1; frame <= 310; frame += 1) foundation.update(frame * 16, 16);

    expect(steps).toEqual([
      'store mgd:last-performance-evidence',
      expect.stringMatching(/^download mgd-performance-normal-run-v1-0123456789ab-[\dTZ-]+\.json$/),
    ]);
    expect(JSON.parse(stored.get('mgd:last-performance-evidence') ?? '')).toMatchObject({
      capture: { fpsLimit: 60, targetSampleCount: 300, trigger: 'auto-window-full' },
      context: { directorGodModeEnabled: true, performancePresetId: 'normal-run-v1' },
    });
  });

  it('measures the heap for a minute without a finger and saves the result', () => {
    const { click, container, foundation, readTool, stream } = createFoundation({ director: true });
    const { steps, stored } = stubBrowser();
    const now = vi.spyOn(performance, 'now').mockReturnValue(0);
    const button = () => container.find('Run 60-second no-thrust heap').textContent;
    click('Run 60-second no-thrust heap');
    expect(button()).toBe('MEM 0s');
    expect(readTool('presetId')).toBe('allocation-long-run-v1');

    for (let frame = 1; frame <= 605; frame += 1) {
      now.mockReturnValue(frame * 100);
      foundation.update(frame * 100, 50);
      if (frame === 300) expect(button()).toMatch(/^MEM (29|30)s$/);
    }

    expect(button()).toBe('MEM✓');
    expect(steps).toEqual([
      'store mgd:last-memory-evidence',
      expect.stringMatching(
        /^download mgd-memory-allocation-long-run-v1-0123456789ab-[\dTZ-]+\.json$/,
      ),
    ]);
    const report = JSON.parse(stored.get('mgd:last-memory-evidence') ?? '');
    expect(Object.keys(report)).toEqual([
      'benchmark',
      'build',
      'capturedAtIso',
      'context',
      'display',
      'schemaVersion',
    ]);
    expect(Object.keys(report.context).sort()).toEqual([
      'diagnosticsEnabled',
      'endRuntime',
      'heapDropInterpretation',
      'heapTrendInterpretation',
      'inputProtocol',
      'performancePresetId',
      'runDistance',
      'runSeed',
      'startRuntime',
    ]);
    expect(report).toMatchObject({
      benchmark: { id: 'allocation-long-run-v1', schemaVersion: expect.any(Number) },
      context: {
        performancePresetId: 'allocation-long-run-v1',
        runSeed: stream().generationState.seed,
      },
      schemaVersion: 1,
    });
  });

  it.each(['thrust', 'resize', 'tuning'])(
    'gives up the heap measurement after a change: %s',
    (change) => {
      const { click, container, foundation, scene, services } = createFoundation({
        director: true,
      });
      stubBrowser();
      click('Run 60-second no-thrust heap');
      foundation.update(16, 16);
      const button = container.find('Run 60-second no-thrust heap');
      expect(button.textContent).toBe('MEM 0s');

      if (change === 'thrust') services.input.setSpaceHeld(true);
      if (change === 'resize') scene.scale.emit('resize', { width: 844, height: 390 });
      if (change === 'tuning') services.flightTuning.update({ gravity: 900 });
      for (let frame = 2; frame <= 30; frame += 1) foundation.update(frame * 16, 16);
      expect(button.textContent).toBe('MEM');
    },
  );
});
