import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAppServices } from '../../../src/core/AppServices';
import type { LifecycleListener } from '../../../src/core/LifecycleService';
import { ViewportService } from '../../../src/core/ViewportService';
import { DiagnosticsAccess } from '../../../src/devtools/DiagnosticsAccess';
import { Foundation } from '../../../src/game/scenes/Foundation';
import { PROTOTYPE_PATTERN_REACHABILITY_CONTEXT } from '../../../src/generation/FlightReachability';
import {
  createGeneratedHazardStream,
  type GeneratedHazardStreamState,
  PROTOTYPE_LIVE_RUN_SEED,
} from '../../../src/generation/GeneratedHazardStream';
import { PROTOTYPE_LIVE_ENCOUNTER_POLICY_CONFIG } from '../../../src/generation/LiveEncounterPolicy';
import { scheduleNextPattern } from '../../../src/generation/PatternSpawnScheduler';
import {
  PROTOTYPE_LASER_PATTERN,
  PROTOTYPE_MISSILE_PATTERN,
} from '../../../src/generation/PrototypeHazardPatternFixtures';
import { PROTOTYPE_TIMED_ZAPPER_PATTERN } from '../../../src/generation/PrototypeTimedZapperFixture';
import { createRunGenerationState } from '../../../src/generation/RunGenerationState';
import * as TelegraphedHazardSimulation from '../../../src/hazards/TelegraphedHazardSimulation';
import {
  createTelegraphedHazardSimulationState,
  getTelegraphedHazardLifecycle,
  stepTelegraphedHazardSimulation,
  type TelegraphedHazardSimulationState,
} from '../../../src/hazards/TelegraphedHazardSimulation';
import { getTimedZapperLifecycle } from '../../../src/hazards/TimedZapperSimulation';
import { EMPTY_DRAGON_MOUNT_RUN_STATE } from '../../../src/systems/DragonMount';
import {
  enterPrototypeFailState,
  PROTOTYPE_FAIL_STATE_DURATION_SECONDS,
  type PrototypeDeathRetryState,
} from '../../../src/systems/PrototypeDeathRetryFlow';
import { createPrototypeRunResultSnapshot } from '../../../src/systems/PrototypeRunResult';
import type { PrototypeRunState } from '../../../src/systems/PrototypeRunSimulation';
import { createCityBackdropFake } from '../../support/CityBackdropFake';
import { createCourierPresentationFake } from '../../support/CourierPresentationFake';
import { LIVE_HAZARD_CONTENT } from '../../support/LiveHazardContent';
import { createRunShowcaseFake } from '../../support/RunShowcaseFake';

vi.mock('phaser', () => ({
  Input: {
    Events: {
      POINTER_DOWN: 'pointerdown',
      POINTER_MOVE: 'pointermove',
      POINTER_UP: 'pointerup',
      POINTER_UP_OUTSIDE: 'pointerupoutside',
    },
  },
  Scale: { Events: { RESIZE: 'resize' } },
  Scene: class {},
  Scenes: { Events: { SHUTDOWN: 'shutdown' } },
}));

const createHarness = () => {
  const services = createAppServices();
  const foundation = new Foundation(services, false);
  const viewportService = new ViewportService(400, 800);
  const verticalDomain = LIVE_HAZARD_CONTENT;
  const streamContext = Object.freeze({
    catalog: verticalDomain.catalog,
    constraints: verticalDomain.constraints,
    policy: PROTOTYPE_LIVE_ENCOUNTER_POLICY_CONFIG,
    reachability: Object.freeze({
      flightState: Object.freeze({
        ...PROTOTYPE_PATTERN_REACHABILITY_CONTEXT.flightState,
        positionY: PROTOTYPE_PATTERN_REACHABILITY_CONTEXT.flightState.positionY,
      }),
      flightTuning: services.flightTuning.getSnapshot(),
      playerExtents: PROTOTYPE_PATTERN_REACHABILITY_CONTEXT.playerExtents,
    }),
  });
  const hazardStream = createGeneratedHazardStream(
    PROTOTYPE_LIVE_RUN_SEED,
    streamContext,
    services.runMotion.getSnapshot(),
  );
  const telegraphedHazardState = stepTelegraphedHazardSimulation(
    createTelegraphedHazardSimulationState(),
    hazardStream.spawns,
    0,
    { positionY: -10, runDistance: 0 },
  );
  const showcase = createRunShowcaseFake();
  const playerPresentation = createCourierPresentationFake();
  const generatedHazardPresentation = {
    destroy: vi.fn(),
    getNozzles: vi.fn(() => []),
    sync: vi.fn(),
  };
  const cityBackdropPresentation = createCityBackdropFake();
  const cameraMain = { setOrigin: vi.fn(), setZoom: vi.fn() };
  cameraMain.setOrigin.mockReturnValue(cameraMain);
  cameraMain.setZoom.mockReturnValue(cameraMain);

  Reflect.set(foundation, 'viewportService', viewportService);
  Reflect.set(foundation, 'hazardStream', hazardStream);
  Reflect.set(foundation, 'telegraphedHazardState', telegraphedHazardState);
  Reflect.set(foundation, 'showcase', showcase);
  Reflect.set(foundation, 'playerPresentation', playerPresentation);
  Reflect.set(foundation, 'generatedHazardPresentation', generatedHazardPresentation);
  Reflect.set(foundation, 'cityBackdropPresentation', cityBackdropPresentation);
  Reflect.set(foundation, 'runState', {
    phase: 'running',
    motion: { distance: 100 },
    flight: { positionY: 195, velocityY: 0 },
  } satisfies PrototypeRunState);
  Reflect.set(foundation, 'game', { loop: { actualFps: 60, rawDelta: 16 } });
  Reflect.set(foundation, 'scale', {
    height: 800,
    off: vi.fn(),
    width: 400,
    zoom: 1,
  });
  Reflect.set(foundation, 'cameras', {
    main: cameraMain,
    resize: vi.fn(),
  });

  return {
    foundation,
    generatedHazardPresentation,
    hazardStream,
    showcase,
    playerPresentation,
    cityBackdropPresentation,
    services,
    telegraphedHazardState,
    viewportService,
  };
};

const getRunState = (foundation: Foundation): PrototypeRunState =>
  Reflect.get(foundation, 'runState') as PrototypeRunState;
const getDeathRetryState = (foundation: Foundation): Readonly<PrototypeDeathRetryState> =>
  Reflect.get(foundation, 'deathRetryState') as Readonly<PrototypeDeathRetryState>;
const getHazardStream = (foundation: Foundation): Readonly<GeneratedHazardStreamState> =>
  Reflect.get(foundation, 'hazardStream') as Readonly<GeneratedHazardStreamState>;
const getTelegraphedState = (foundation: Foundation): Readonly<TelegraphedHazardSimulationState> =>
  Reflect.get(foundation, 'telegraphedHazardState') as Readonly<TelegraphedHazardSimulationState>;

const forceLethalCollision = (foundation: Foundation): void => {
  vi.spyOn(
    TelegraphedHazardSimulation,
    'getCollisionHazardsForTelegraphedSimulation',
  ).mockReturnValue([
    {
      behavior: { archetype: 'geometric', kind: 'static' },
      entryId: 'death-retry-lethal',
      hitbox: { left: 100, right: 130, top: 160, bottom: 230 },
      patternEntryIndex: 0,
      patternId: 'death-retry-test',
      runDistance: 100,
      type: 'placeholder-barrier',
    },
  ]);
  foundation.update(0, 16);
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Frames of 50 milliseconds from the hit to the moment a tap may retry. */
const FRAMES_UNTIL_RETRY = Math.ceil(PROTOTYPE_FAIL_STATE_DURATION_SECONDS / 0.05);

describe('Foundation M5 death-to-retry flow', () => {
  it('shows a chosen place at once on the title, but after a run only with the retry', () => {
    const { cityBackdropPresentation, foundation, showcase } = createHarness();
    const choose = (index: number) => Reflect.get(foundation, 'handlePlaceChoice')(index);
    const restart = () => Reflect.get(foundation, 'restartRun').call(foundation);
    Reflect.set(foundation, 'awaitingStart', true);
    choose(3);
    expect(showcase.setKeptPlace).toHaveBeenLastCalledWith(3);
    expect(cityBackdropPresentation.startIn).toHaveBeenLastCalledWith(3);

    Reflect.set(foundation, 'awaitingStart', false);
    choose(5);
    expect(cityBackdropPresentation.startIn).toHaveBeenCalledOnce();
    restart();
    expect(cityBackdropPresentation.startIn).toHaveBeenLastCalledWith(5);
    choose(5);
    expect(showcase.setKeptPlace).toHaveBeenLastCalledWith(null);
    restart();
    expect(cityBackdropPresentation.startIn).toHaveBeenLastCalledWith(6);
  });

  it('reveals the same earned delivery coins automatically or immediately on tap, then retries on a fresh tap', () => {
    const { foundation, services, showcase } = createHarness();
    const result = createPrototypeRunResultSnapshot(800, {
      collectedCount: 2,
      collectedValue: 2,
      earnedReward: 2,
      grazeCount: 0,
      deliveryCount: 4,
    });
    Reflect.set(foundation, 'runState', {
      phase: 'dead',
      motion: { distance: 800 },
      flight: { positionY: 195, velocityY: 0 },
      finalResult: result,
    } satisfies PrototypeRunState);
    Reflect.set(foundation, 'deathRetryState', enterPrototypeFailState(result));

    for (let frame = 1; frame < FRAMES_UNTIL_RETRY; frame += 1) foundation.update(0, 50);
    expect(getDeathRetryState(foundation).phase).toBe('fail-state');
    const counted = showcase.showResult.mock.calls.map(([, shown]) => shown);
    expect(counted).toEqual([0, 1, 2, 3]);
    expect(getRunState(foundation).finalResult).toBe(result);

    Reflect.set(foundation, 'deathRetryState', enterPrototypeFailState(result));
    services.input.pressPointer(1, 'touch');
    foundation.update(0, 0);
    // The finger that was still flying must not skip her fall.
    expect(getDeathRetryState(foundation).phase).toBe('fail-state');
    services.input.releasePointer(1);
    for (let frame = 0; frame < 12; frame += 1) foundation.update(0, 50);
    expect(getDeathRetryState(foundation).phase).toBe('fail-state');

    services.input.pressPointer(1, 'touch');
    foundation.update(0, 0);
    expect(getDeathRetryState(foundation).phase).toBe('retry-ready');
    expect(showcase.showResult).toHaveBeenLastCalledWith(result, 4, true);
    expect(getRunState(foundation).finalResult).toBe(result);

    services.input.releasePointer(1);
    services.input.pressPointer(2, 'touch');
    foundation.update(0, 0);
    expect(getRunState(foundation).phase).toBe('running');
  });

  it('recognizes four fingers placed during the death aftermath and keeps them through retry readiness', () => {
    const { foundation, services } = createHarness();
    const access = new DiagnosticsAccess(null);
    Reflect.set(foundation, 'diagnosticsAccess', access);
    const render = vi.fn();
    const destroy = vi.fn();
    const layout = vi.fn();
    const now = vi.spyOn(performance, 'now').mockReturnValue(1_000);

    forceLethalCollision(foundation);
    expect(getDeathRetryState(foundation).phase).toBe('fail-state');
    const pointerDown = Reflect.get(foundation, 'handleDiagnosticsPointerDown') as (
      pointer: unknown,
    ) => void;
    for (let id = 1; id <= 4; id += 1) {
      now.mockReturnValue(1_000 + id * 20);
      services.input.pressPointer(id, 'touch');
      pointerDown.call(foundation, { id, x: id * 20, y: 100, button: 0, wasTouch: true });
      if (id === 1) {
        Reflect.set(foundation, 'diagnosticsGestureOverlay', { render, destroy, layout });
      }
    }

    expect(access.getGestureSnapshot(1_080)).toMatchObject({ phase: 'holding', claimed: true });
    expect(render).toHaveBeenCalled();
    now.mockReturnValue(1_500);
    for (let frame = 0; frame < FRAMES_UNTIL_RETRY; frame += 1) foundation.update(0, 50);
    expect(getDeathRetryState(foundation).phase).toBe('retry-ready');
    expect(getRunState(foundation).phase).toBe('dead');
    expect(access.getGestureSnapshot(1_500).phase).toBe('holding');
    expect(destroy).not.toHaveBeenCalled();

    const handleToggle = vi.fn();
    Reflect.set(foundation, 'handleProductionDiagnosticsToggle', handleToggle);
    now.mockReturnValue(3_079);
    foundation.update(0, 0);
    expect(handleToggle).not.toHaveBeenCalled();
    now.mockReturnValue(3_080);
    foundation.update(0, 0);
    foundation.update(0, 0);
    expect(handleToggle).toHaveBeenCalledExactlyOnceWith(true);
    expect(getRunState(foundation).phase).toBe('dead');
  });

  it('removes production touch listeners and gesture text on scene shutdown', () => {
    const { foundation } = createHarness();
    const on = vi.fn();
    const off = vi.fn();
    Reflect.set(foundation, 'input', { on, off });
    const destroyed = vi.fn();
    Reflect.set(foundation, 'add', {
      text: () => ({
        setDepth() {
          return this;
        },
        setPosition() {
          return this;
        },
        setText() {
          return this;
        },
        setColor() {
          return this;
        },
        destroy: destroyed,
      }),
    });
    const initialize = Reflect.get(foundation, 'initializeProductionDiagnostics') as () => void;
    initialize.call(foundation);
    expect(on).toHaveBeenCalledTimes(3);
    const access = Reflect.get(foundation, 'diagnosticsAccess') as DiagnosticsAccess;
    access.setEligible(true);
    const pointerDown = Reflect.get(foundation, 'handleDiagnosticsPointerDown') as (
      pointer: unknown,
    ) => void;
    for (let id = 1; id <= 2; id += 1) {
      pointerDown.call(foundation, { id, x: id * 20, y: 100, button: 0, wasTouch: true });
    }
    const shutdown = Reflect.get(foundation, 'handleShutdown') as () => void;
    shutdown.call(foundation);
    expect(off).toHaveBeenCalledTimes(3);
    expect(destroyed).toHaveBeenCalledTimes(3);
    expect(Reflect.get(foundation, 'diagnosticsAccess')).toBeUndefined();
  });

  it('claims a failed multi-touch diagnostics attempt without retrying, then allows a normal single-touch retry', () => {
    const { foundation, services } = createHarness();
    forceLethalCollision(foundation);
    for (let frame = 0; frame < FRAMES_UNTIL_RETRY; frame += 1) foundation.update(0, 50);
    expect(getDeathRetryState(foundation).phase).toBe('retry-ready');

    const access = new DiagnosticsAccess(null);
    access.setEligible(true);
    Reflect.set(foundation, 'diagnosticsAccess', access);
    const destroyed = vi.fn();
    const createText = () => ({
      setDepth() {
        return this;
      },
      setPosition() {
        return this;
      },
      setText() {
        return this;
      },
      setColor() {
        return this;
      },
      destroy: destroyed,
    });
    Reflect.set(foundation, 'add', { text: createText });
    const pointerDown = Reflect.get(foundation, 'handleDiagnosticsPointerDown') as (
      pointer: unknown,
    ) => void;
    const pointerUp = Reflect.get(foundation, 'handleDiagnosticsPointerUp') as (
      pointer: unknown,
    ) => void;
    const touch = (id: number) => ({ id, x: id * 20, y: 120, button: 0, wasTouch: true });

    services.input.pressPointer(1, 'touch');
    pointerDown(touch(1));
    pointerDown(touch(2));
    pointerDown(touch(3));
    pointerDown(touch(4));
    pointerDown(touch(5));
    foundation.update(0, 0);
    expect(access.isGestureClaimed()).toBe(true);
    expect(access.getGestureSnapshot(performance.now()).phase).toBe('failed-await-release');
    expect(getRunState(foundation).phase).toBe('dead');
    for (let id = 1; id <= 5; id += 1) pointerUp(touch(id));
    foundation.update(0, 0);
    expect(getRunState(foundation).phase).toBe('dead');
    expect(destroyed).toHaveBeenCalledTimes(3);

    services.input.pressPointer(3, 'touch');
    pointerDown(touch(3));
    foundation.update(0, 0);
    expect(getRunState(foundation).phase).toBe('dead');
    services.input.releasePointer(3);
    pointerUp(touch(3));
    foundation.update(0, 0);
    expect(getRunState(foundation).phase).toBe('running');
  });

  it('keeps the result when the system takes the touch away or the app is left', () => {
    const { foundation, services } = createHarness();
    forceLethalCollision(foundation);
    for (let frame = 0; frame < FRAMES_UNTIL_RETRY; frame += 1) foundation.update(0, 50);
    Reflect.set(foundation, 'diagnosticsAccess', new DiagnosticsAccess(null));
    services.lifecycle.setListener(Reflect.get(foundation, 'handleLifecycleChange'));
    const pointerUp = Reflect.get(foundation, 'handleDiagnosticsPointerUp') as (
      pointer: unknown,
    ) => void;
    const touch = () => {
      services.input.pressPointer(1, 'touch');
      foundation.update(0, 16);
    };

    touch();
    services.input.cancelPointer(1);
    pointerUp({ button: 0, id: 1, wasCanceled: true, wasTouch: true });
    foundation.update(0, 16);
    expect(getRunState(foundation).phase).toBe('dead');

    touch();
    services.lifecycle.pause('hidden');
    foundation.update(0, 16);
    services.lifecycle.resume('hidden');
    foundation.update(0, 16);
    expect(getRunState(foundation).phase).toBe('dead');

    touch();
    services.input.releasePointer(1);
    pointerUp({ button: 0, id: 1, wasCanceled: false, wasTouch: true });
    foundation.update(0, 16);
    expect(getRunState(foundation).phase).toBe('running');
  });

  it('freezes authoritative run truth through aftermath and accepts exactly one fresh post-ready retry action', () => {
    const {
      foundation,
      hazardStream: initialStream,
      showcase,
      playerPresentation,
      services,
    } = createHarness();
    vi.stubGlobal('crypto', {
      getRandomValues: vi.fn((values: Uint32Array) => {
        values[0] = 123_456_789;
        return values;
      }),
    });

    forceLethalCollision(foundation);

    const deadState = getRunState(foundation);
    const deadStream = getHazardStream(foundation);
    const deadTelegraphs = getTelegraphedState(foundation);
    const finalResult = deadState.finalResult;
    expect(deadState.phase).toBe('dead');
    expect(finalResult).toBeDefined();
    expect(getDeathRetryState(foundation)).toMatchObject({
      elapsedSeconds: 0,
      phase: 'fail-state',
      result: finalResult,
    });
    expect(showcase.endRun).toHaveBeenCalledExactlyOnceWith(
      finalResult,
      expect.any(Number),
      expect.any(Number),
      true,
    );
    expect(showcase.showResult).not.toHaveBeenCalled();
    expect(services.input.isThrustHeld()).toBe(false);

    services.input.pressPointer(4, 'touch');
    foundation.update(0, 50);
    services.input.releasePointer(4);
    for (let frame = 2; frame < FRAMES_UNTIL_RETRY; frame += 1) {
      foundation.update(0, 50);
    }

    expect(getDeathRetryState(foundation).phase).toBe('fail-state');
    expect(getRunState(foundation)).toBe(deadState);
    expect(getRunState(foundation).finalResult).toBe(finalResult);
    expect(getHazardStream(foundation)).toBe(deadStream);
    expect(getTelegraphedState(foundation)).toBe(deadTelegraphs);

    services.input.setSpaceHeld(true);
    foundation.update(0, 50);
    expect(getDeathRetryState(foundation).phase).toBe('retry-ready');
    expect(showcase.showResult).toHaveBeenLastCalledWith(finalResult, 0, true);
    expect(showcase.beginRun).not.toHaveBeenCalled();
    expect(getRunState(foundation)).toBe(deadState);
    expect(services.input.consumePrimaryActionPress()).toBe(false);

    services.input.setSpaceHeld(false);
    services.input.setSpaceHeld(true);
    foundation.update(0, 0);

    const restarted = getRunState(foundation);
    expect(restarted).toMatchObject({ phase: 'running', motion: { distance: 0 } });
    expect(restarted.finalResult).toBeUndefined();
    expect(getDeathRetryState(foundation)).toEqual({
      elapsedSeconds: 0,
      phase: 'running',
      result: null,
    });
    expect(getHazardStream(foundation).generationState.seed).toBe(123_456_789);
    expect(getHazardStream(foundation).generationState.seed).not.toBe(
      initialStream.generationState.seed,
    );
    expect(services.input.isThrustHeld()).toBe(false);
    expect(services.input.consumePrimaryActionPress()).toBe(false);
    expect(playerPresentation.setRotation).toHaveBeenLastCalledWith(0);
    expect(showcase.beginRun).toHaveBeenCalledExactlyOnceWith(false);
  });

  it.each([
    ['rocket', PROTOTYPE_MISSILE_PATTERN, 10],
    ['rocket', PROTOTYPE_MISSILE_PATTERN, 50],
    ['laser', PROTOTYPE_LASER_PATTERN, 10],
    ['laser', PROTOTYPE_LASER_PATTERN, 50],
  ])(
    'lets a live %s run out after the crash without touching the result (%#)',
    (_, pattern, frameMilliseconds) => {
      const { foundation, services } = createHarness();
      const schedule = scheduleNextPattern({
        catalog: [pattern],
        patternStartDistance: 0,
        state: createRunGenerationState('live-hazard-after-crash'),
      });
      const spawn = schedule.status === 'accepted' ? schedule.spawns[0] : undefined;
      if (!spawn) throw new Error('Expected a hazard.');
      const lifecycle = () => {
        const current = getTelegraphedHazardLifecycle(getTelegraphedState(foundation), spawn);
        if (!current) throw new Error('Expected a lifecycle.');
        return current;
      };
      const target = { positionY: 195, runDistance: 800 };
      let live = createTelegraphedHazardSimulationState();
      while (getTelegraphedHazardLifecycle(live, spawn)?.phase !== 'active') {
        live = stepTelegraphedHazardSimulation(live, [spawn], 0.05, target);
      }
      const result = createPrototypeRunResultSnapshot(800);
      const deadState: PrototypeRunState = {
        phase: 'dead',
        motion: { distance: 800 },
        flight: { positionY: 195, velocityY: 0 },
        finalResult: result,
      };
      Reflect.set(foundation, 'directorManualHazards', Object.freeze([spawn]));
      Reflect.set(foundation, 'telegraphedHazardState', live);
      Reflect.set(foundation, 'runState', deadState);
      Reflect.set(foundation, 'deathRetryState', enterPrototypeFailState(result));
      const pass = (seconds: number) => {
        const frames = Math.round((seconds * 1_000) / frameMilliseconds);
        for (let frame = 0; frame < frames; frame += 1) foundation.update(0, frameMilliseconds);
      };

      const { elapsedPhaseSeconds } = lifecycle();
      pass(0.1);
      expect(lifecycle().elapsedPhaseSeconds).toBeCloseTo(elapsedPhaseSeconds + 0.1, 9);
      services.lifecycle.pause('hidden');
      pass(1);
      expect(lifecycle().elapsedPhaseSeconds).toBeCloseTo(elapsedPhaseSeconds + 0.1, 9);
      services.lifecycle.resume('hidden');
      pass(5);
      expect(lifecycle().phase).toBe('expired');
      expect(getRunState(foundation)).toBe(deadState);
      expect(getDeathRetryState(foundation).result).toBe(result);
    },
  );

  it.each([10, 50])('lets a blinking zapper blink on after the crash (%s ms frames)', (frame) => {
    const { foundation, services } = createHarness();
    const schedule = scheduleNextPattern({
      catalog: [PROTOTYPE_TIMED_ZAPPER_PATTERN],
      patternStartDistance: 800,
      state: createRunGenerationState('blinking-zapper-after-crash'),
    });
    const spawn = schedule.status === 'accepted' ? schedule.spawns[0] : undefined;
    if (!spawn) throw new Error('Expected a hazard.');
    const phase = () =>
      getTimedZapperLifecycle(Reflect.get(foundation, 'timedZapperState'), spawn)?.phase;
    const pass = (seconds: number) => {
      for (let time = 0; time < seconds * 1_000 - 1; time += frame) foundation.update(0, frame);
    };
    const deadState = { ...getRunState(foundation), phase: 'dead' as const };
    Reflect.set(foundation, 'directorManualHazards', Object.freeze([spawn]));
    Reflect.set(foundation, 'runState', deadState);
    Reflect.set(
      foundation,
      'deathRetryState',
      enterPrototypeFailState(createPrototypeRunResultSnapshot(100)),
    );

    pass(0.5);
    expect(phase()).toBe('off');
    pass(1);
    expect(phase()).toBe('charge');
    services.lifecycle.pause('hidden');
    pass(1);
    expect(phase()).toBe('charge');
    services.lifecycle.resume('hidden');
    pass(1);
    expect(phase()).toBe('on');
    expect(getRunState(foundation)).toBe(deadState);
  });

  it('does not advance fail-state time while paused or on the first resume frame', () => {
    const { foundation, services } = createHarness();
    forceLethalCollision(foundation);
    const deadState = getRunState(foundation);
    const deadStream = getHazardStream(foundation);

    services.lifecycle.pause('hidden');
    for (let frame = 0; frame < 10; frame += 1) {
      foundation.update(0, 1_000);
    }
    expect(getDeathRetryState(foundation).elapsedSeconds).toBe(0);
    expect(getRunState(foundation)).toBe(deadState);
    expect(getHazardStream(foundation)).toBe(deadStream);

    services.lifecycle.resume('hidden');
    foundation.update(0, 1_000);
    expect(getDeathRetryState(foundation).elapsedSeconds).toBe(0);

    foundation.update(0, 50);
    expect(getDeathRetryState(foundation)).toMatchObject({
      elapsedSeconds: 0.05,
      phase: 'fail-state',
    });
  });

  it('keeps dead run, result, generation, hazards, and retry timing immutable across resize', () => {
    const { foundation, services } = createHarness();
    vi.stubGlobal('document', { getElementById: vi.fn(() => null) });
    forceLethalCollision(foundation);
    foundation.update(0, 50);

    const deadState = getRunState(foundation);
    const finalResult = deadState.finalResult;
    const deadStream = getHazardStream(foundation);
    const deadTelegraphs = getTelegraphedState(foundation);
    const retryState = getDeathRetryState(foundation);
    const handleResize = Reflect.get(foundation, 'handleResize') as (size: {
      width: number;
      height: number;
    }) => void;

    handleResize({ width: 844, height: 390 });

    expect(getRunState(foundation)).toBe(deadState);
    expect(getRunState(foundation).finalResult).toBe(finalResult);
    expect(getHazardStream(foundation)).toBe(deadStream);
    expect(getHazardStream(foundation).generationState).toBe(deadStream.generationState);
    expect(getTelegraphedState(foundation)).toBe(deadTelegraphs);
    expect(getDeathRetryState(foundation)).toBe(retryState);
    expect(services.time.getDeltaSeconds()).toBe(0.05);
  });

  it('lets diagnostics leave the title for a run but never end a run behind it', () => {
    const { foundation, showcase } = createHarness();
    Reflect.set(foundation, 'awaitingStart', true);
    (Reflect.get(foundation, 'handleDirectorDeath') as () => void)();
    expect(getRunState(foundation).phase).toBe('running');
    expect(showcase.endRun).not.toHaveBeenCalled();

    (Reflect.get(foundation, 'handleRestartSameSeed') as () => void)();
    expect(showcase.beginRun).toHaveBeenCalledExactlyOnceWith(true);
    foundation.update(0, 50);
    expect(getRunState(foundation).motion.distance).toBeGreaterThan(0);
  });

  it('ends the run from the Director panel even while the dragon protects her', () => {
    const { foundation, showcase } = createHarness();
    Reflect.set(foundation, 'runState', {
      ...getRunState(foundation),
      mount: { ...EMPTY_DRAGON_MOUNT_RUN_STATE, riding: true },
    });
    (Reflect.get(foundation, 'handleDirectorDeath') as () => void)();
    expect(getRunState(foundation).phase).toBe('dead');
    expect(showcase.endRun).toHaveBeenCalledOnce();
  });

  it.each(['user', 'hidden', 'suspended'] as const)(
    'saves how far she got once when the run is interrupted (%s), unless a tool helped',
    (reason) => {
      const { foundation, services, showcase } = createHarness();
      services.lifecycle.setListener(
        Reflect.get(foundation, 'handleLifecycleChange') as LifecycleListener,
      );
      foundation.update(0, 16);
      expect(showcase.saveRecord).not.toHaveBeenCalled();
      services.lifecycle.pause(reason);
      foundation.update(0, 16);
      expect(showcase.saveRecord).toHaveBeenCalledExactlyOnceWith(
        getRunState(foundation).motion.distance,
      );

      services.lifecycle.resume(reason);
      services.lifecycle.resume('user');
      Reflect.set(foundation, 'directorGodModeEnabled', true);
      foundation.update(0, 16);
      foundation.update(0, 16);
      showcase.saveRecord.mockClear();
      services.lifecycle.pause(reason);
      expect(showcase.saveRecord).not.toHaveBeenCalled();
    },
  );

  it('keeps a run out of the records once its hazards were cleared', () => {
    const { foundation, showcase } = createHarness();
    (Reflect.get(foundation, 'clearDirectorHazards') as () => void)();
    foundation.update(0, 16);
    (Reflect.get(foundation, 'handleDirectorDeath') as () => void)();
    expect(showcase.endRun.mock.lastCall?.[3]).toBe(false);

    (Reflect.get(foundation, 'handleRestartSameSeed') as () => void)();
    foundation.update(0, 16);
    (Reflect.get(foundation, 'handleDirectorDeath') as () => void)();
    expect(showcase.endRun.mock.lastCall?.[3]).toBe(true);
  });

  it.each(['directorGodModeEnabled', 'directorAutoHazardsEnabled'])(
    'keeps a run out of the records once %s helped, until the next run',
    (setting) => {
      const { foundation, showcase } = createHarness();
      const normal = Reflect.get(foundation, setting) as boolean;
      Reflect.set(foundation, setting, !normal);
      foundation.update(0, 16);
      Reflect.set(foundation, setting, normal);
      forceLethalCollision(foundation);
      expect(showcase.endRun).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.any(Number),
        expect.any(Number),
        false,
      );

      vi.restoreAllMocks();
      (Reflect.get(foundation, 'handleRestartSameSeed') as () => void)();
      foundation.update(0, 16);
      (Reflect.get(foundation, 'handleDirectorDeath') as () => void)();
      expect(showcase.endRun).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.any(Number),
        expect.any(Number),
        true,
      );
    },
  );

  it('keeps Director same-seed restart distinct from ordinary new-seed retry', () => {
    const { foundation } = createHarness();
    const currentSeed = getHazardStream(foundation).generationState.seed;
    const handleRestartSameSeed = Reflect.get(foundation, 'handleRestartSameSeed') as () => void;

    handleRestartSameSeed();

    expect(getHazardStream(foundation).generationState.seed).toBe(currentSeed);
    expect(getRunState(foundation).phase).toBe('running');
    expect(getDeathRetryState(foundation).phase).toBe('running');
  });

  it('reuses scene-owned presentation across repeated logical retries without stale result/input', () => {
    const {
      foundation,
      generatedHazardPresentation,
      playerPresentation,
      cityBackdropPresentation,
      services,
    } = createHarness();
    const restartRun = (Reflect.get(foundation, 'restartRun') as (seed: number) => void).bind(
      foundation,
    );
    const result = createPrototypeRunResultSnapshot(600, {
      collectedCount: 0,
      collectedValue: 0,
      earnedReward: 0,
      grazeCount: 3,
    });

    for (const seed of [11, 22, 33]) {
      Reflect.set(foundation, 'runState', {
        phase: 'dead',
        motion: { distance: result.finalDistance },
        flight: { positionY: 195, velocityY: 0 },
        finalResult: result,
      } satisfies PrototypeRunState);
      Reflect.set(foundation, 'deathRetryState', enterPrototypeFailState(result));
      services.input.pressPointer(seed, 'touch');

      restartRun(seed);

      expect(getRunState(foundation)).toMatchObject({ phase: 'running', motion: { distance: 0 } });
      expect(getRunState(foundation).finalResult).toBeUndefined();
      expect(getDeathRetryState(foundation).phase).toBe('running');
      expect(getHazardStream(foundation).generationState.seed).toBe(seed);
      expect(services.input.isThrustHeld()).toBe(false);
      expect(Reflect.get(foundation, 'playerPresentation')).toBe(playerPresentation);
      expect(Reflect.get(foundation, 'generatedHazardPresentation')).toBe(
        generatedHazardPresentation,
      );
      expect(Reflect.get(foundation, 'cityBackdropPresentation')).toBe(cityBackdropPresentation);
    }

    expect(playerPresentation.destroy).not.toHaveBeenCalled();
    expect(generatedHazardPresentation.destroy).not.toHaveBeenCalled();
    expect(cityBackdropPresentation.destroy).not.toHaveBeenCalled();
  });
});
