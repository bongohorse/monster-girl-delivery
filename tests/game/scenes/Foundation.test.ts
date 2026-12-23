import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAppServices } from '../../../src/core/AppServices';
import type { LifecycleListener } from '../../../src/core/LifecycleService';
import { ViewportService } from '../../../src/core/ViewportService';
import { MemoryEvidenceSampler } from '../../../src/devtools/MemoryEvidenceSampler';
import {
  createPrototypeFlightBounds,
  getPrototypeVerticalProjection,
  projectLogicalYToScreen,
} from '../../../src/game/PrototypeFlightLayout';
import { Foundation } from '../../../src/game/scenes/Foundation';
import { createEncounterExitStateEnvelope } from '../../../src/generation/EncounterTransitionValidator';
import {
  createFirstDeliveryRoute,
  FIRST_DELIVERY_PROTECTED_INTERVALS,
} from '../../../src/generation/FirstDeliveryRoute';
import { PROTOTYPE_PATTERN_REACHABILITY_CONTEXT } from '../../../src/generation/FlightReachability';
import {
  advanceGeneratedHazardStream,
  createGeneratedHazardStream,
  type GeneratedHazardStreamState,
  PROTOTYPE_LIVE_RUN_SEED,
  planGeneratedHazardMotion,
} from '../../../src/generation/GeneratedHazardStream';
import { evaluateHazardApproachTiming } from '../../../src/generation/HazardApproachTiming';
import type { HazardPattern } from '../../../src/generation/HazardPattern';
import { PROTOTYPE_LIVE_ENCOUNTER_POLICY_CONFIG } from '../../../src/generation/LiveEncounterPolicy';
import { scheduleNextPattern } from '../../../src/generation/PatternSpawnScheduler';
import {
  PROTOTYPE_LINE_PATTERN,
  PROTOTYPE_M4_HAZARD_PATTERN_FIXTURES,
  PROTOTYPE_TARGET_LOCK_STRIKE_PATTERN,
  PROTOTYPE_TIMED_PULSE_PATTERN,
  PROTOTYPE_ZAPPER_PATTERN,
} from '../../../src/generation/PrototypeHazardPatternFixtures';
import { createPrototypeHazardVerticalDomain } from '../../../src/generation/PrototypeHazardVerticalDomain';
import { createRunGenerationState } from '../../../src/generation/RunGenerationState';
import { resolveHazardHitboxAtRunDistance } from '../../../src/hazards/HazardArchetype';
import * as TelegraphedHazardSimulation from '../../../src/hazards/TelegraphedHazardSimulation';
import {
  createTelegraphedHazardSimulationState,
  getTelegraphedHazardLifecycle,
  stepTelegraphedHazardSimulation,
  type TelegraphedHazardSimulationState,
} from '../../../src/hazards/TelegraphedHazardSimulation';
import type { PrototypeRunState } from '../../../src/systems/PrototypeRunSimulation';
import { type RunMotionState, stepRunMotion } from '../../../src/systems/RunMotionSimulation';
import {
  stepVerticalFlight,
  type VerticalFlightState,
} from '../../../src/systems/VerticalFlightSimulation';
import { createRunShowcaseFake } from '../../support/RunShowcaseFake';

vi.mock('phaser', () => ({
  Scale: { Events: { RESIZE: 'resize' } },
  Scene: class {},
  Scenes: { Events: { SHUTDOWN: 'shutdown' } },
}));

const getFlightState = (foundation: Foundation): VerticalFlightState =>
  (Reflect.get(foundation, 'runState') as PrototypeRunState).flight;
const getRunMotionState = (foundation: Foundation): RunMotionState =>
  (Reflect.get(foundation, 'runState') as PrototypeRunState).motion;
const getRunState = (foundation: Foundation): PrototypeRunState =>
  Reflect.get(foundation, 'runState') as PrototypeRunState;
const getHazardStream = (foundation: Foundation): Readonly<GeneratedHazardStreamState> =>
  Reflect.get(foundation, 'hazardStream') as Readonly<GeneratedHazardStreamState>;
const getTelegraphedHazardState = (
  foundation: Foundation,
): Readonly<TelegraphedHazardSimulationState> =>
  Reflect.get(foundation, 'telegraphedHazardState') as Readonly<TelegraphedHazardSimulationState>;
const createTestHazardStreamContext = (
  services: ReturnType<typeof createAppServices>,
  catalog: ReadonlyArray<Readonly<HazardPattern>> = PROTOTYPE_M4_HAZARD_PATTERN_FIXTURES,
) =>
  Object.freeze({
    catalog,
    policy: PROTOTYPE_LIVE_ENCOUNTER_POLICY_CONFIG,
    reachability: Object.freeze({
      flightState: PROTOTYPE_PATTERN_REACHABILITY_CONTEXT.flightState,
      flightTuning: services.flightTuning.getSnapshot(),
      playerExtents: PROTOTYPE_PATTERN_REACHABILITY_CONTEXT.playerExtents,
    }),
  });

const createLowPhaseHazardStream = (services: ReturnType<typeof createAppServices>) => {
  const context = createTestHazardStreamContext(services, [PROTOTYPE_ZAPPER_PATTERN]);
  const initial = createGeneratedHazardStream(
    PROTOTYPE_LIVE_RUN_SEED,
    context,
    services.runMotion.getSnapshot(),
  );
  const stream = advanceGeneratedHazardStream(
    initial,
    900,
    context,
    services.runMotion.getSnapshot(),
  );

  return Object.freeze({ context, stream });
};

const createFoundationHarness = () => {
  const services = createAppServices();
  const foundation = new Foundation(services, true);
  const viewportService = new ViewportService(400, 800);
  const directorPanel = { layout: vi.fn(), update: vi.fn(), destroy: vi.fn(), reset: vi.fn() };
  const directorRunControls = { destroy: vi.fn(), layout: vi.fn() };
  const directorTuningControls = { destroy: vi.fn(), layout: vi.fn() };
  const generatedHazardPresentation = { destroy: vi.fn(), sync: vi.fn() };
  const showcase = createRunShowcaseFake();
  const playerPresentation = {
    setFlightVelocity: vi.fn(),
    resetFlightPose: vi.fn(),
    destroy: vi.fn(),
    setPosition: vi.fn(),
    setRotation: vi.fn(),
    setScale: vi.fn(),
  };
  const cityBackdropPresentation = { destroy: vi.fn(), render: vi.fn(), setTier: vi.fn() };
  const scaleOff = vi.fn();
  const cameraResize = vi.fn();
  const cameraSetZoom = vi.fn();
  const cameraMain = { setOrigin: vi.fn(), setZoom: cameraSetZoom };
  cameraMain.setOrigin.mockReturnValue(cameraMain);

  Reflect.set(foundation, 'viewportService', viewportService);
  Reflect.set(foundation, 'directorPanel', directorPanel);
  Reflect.set(foundation, 'directorRunControls', directorRunControls);
  Reflect.set(foundation, 'directorTuningControls', directorTuningControls);
  Reflect.set(foundation, 'generatedHazardPresentation', generatedHazardPresentation);
  const hazardStream = createGeneratedHazardStream(
    PROTOTYPE_LIVE_RUN_SEED,
    createTestHazardStreamContext(services),
    services.runMotion.getSnapshot(),
  );
  Reflect.set(foundation, 'hazardStream', hazardStream);
  Reflect.set(
    foundation,
    'telegraphedHazardState',
    stepTelegraphedHazardSimulation(
      createTelegraphedHazardSimulationState(),
      hazardStream.spawns,
      0,
      { positionY: 195, runDistance: 0 },
    ),
  );
  Reflect.set(foundation, 'showcase', showcase);
  Reflect.set(foundation, 'playerPresentation', playerPresentation);
  Reflect.set(foundation, 'cityBackdropPresentation', cityBackdropPresentation);
  Reflect.set(foundation, 'runState', {
    phase: 'running',
    motion: { distance: 0 },
    flight: { positionY: 195, velocityY: 0 },
  });
  Reflect.set(foundation, 'game', { loop: { actualFps: 60, rawDelta: 16 } });
  Reflect.set(foundation, 'scale', {
    height: 800,
    off: scaleOff,
    width: 400,
    zoom: 1,
  });
  Reflect.set(foundation, 'cameras', {
    main: cameraMain,
    resize: cameraResize,
  });

  return {
    cameraResize,
    cameraSetOrigin: cameraMain.setOrigin,
    cameraSetZoom,
    directorTuningControls,
    directorPanel,
    directorRunControls,
    foundation,
    generatedHazardPresentation,
    showcase,
    playerPresentation,
    cityBackdropPresentation,
    scaleOff,
    services,
    viewportService,
  };
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Foundation scene gameplay orchestration', () => {
  it('picks up the planned parcel through the live simulation and presents the active route', () => {
    const { foundation, viewportService } = createFoundationHarness();
    const route = createFirstDeliveryRoute(
      createPrototypeFlightBounds(viewportService.getSnapshot()),
    );
    const presentation = { render: vi.fn(), destroy: vi.fn() };
    Reflect.set(foundation, 'deliveryRoute', route);
    Reflect.set(foundation, 'firstDeliveryPresentation', presentation);
    Reflect.set(foundation, 'directorAutoHazardsEnabled', false);
    Reflect.set(foundation, 'runState', {
      phase: 'running',
      motion: { distance: route.pickup.runDistance - 35, simulationSeconds: 0 },
      flight: { positionY: route.pickup.y, velocityY: 0 },
    });

    foundation.update(100, 100);

    expect(getRunState(foundation).delivery?.phase).toBe('carrying');
    expect(presentation.render).toHaveBeenCalledWith(
      route,
      expect.objectContaining({ phase: 'carrying' }),
      expect.any(Number),
      expect.any(Number),
      expect.any(Number),
      expect.any(Object),
      expect.any(Number),
    );
  });

  it('plans the next spaced parcel after a handoff while retaining the completed count', () => {
    const { foundation, viewportService } = createFoundationHarness();
    const route = createFirstDeliveryRoute(
      createPrototypeFlightBounds(viewportService.getSnapshot()),
    );
    Reflect.set(foundation, 'deliveryRoute', route);
    Reflect.set(foundation, 'directorAutoHazardsEnabled', false);
    Reflect.set(foundation, 'runState', {
      phase: 'running',
      motion: { distance: route.recipient.runDistance - 20, simulationSeconds: 0 },
      flight: { positionY: route.recipient.y, velocityY: 0 },
      delivery: { phase: 'carrying', routeId: route.id, completedCount: 0 },
    });

    foundation.update(100, 100);

    expect(getRunState(foundation).delivery).toMatchObject({
      phase: 'delivered',
      completedCount: 1,
    });
    expect(Reflect.get(foundation, 'deliveryRoute')).toMatchObject({
      id: 'delivery-2',
      pickup: { runDistance: 6_900 },
    });
  });

  it('keeps a no-input MEM capture active across equivalent snapshots and cancels on thrust', () => {
    const { foundation, services, viewportService } = createFoundationHarness();
    const sampler = new MemoryEvidenceSampler(() => null);
    const initialViewport = viewportService.getSnapshot();
    sampler.start(performance.now());
    Reflect.set(foundation, 'directorPerformanceHud', { update: vi.fn() });
    Reflect.set(foundation, 'memoryEvidenceSampler', sampler);
    Reflect.set(foundation, 'memoryEvidenceStartViewport', initialViewport);
    Reflect.set(foundation, 'memoryEvidenceStartFlightTuning', services.flightTuning.getSnapshot());
    Reflect.set(foundation, 'memoryEvidenceStartRunMotion', services.runMotion.getSnapshot());
    Reflect.set(foundation, 'directorPerformancePresetId', 'allocation-long-run-v1');

    foundation.update(16, 16);
    expect(sampler.isRunning()).toBe(true);

    services.input.pressPointer(1, 'touch');
    foundation.update(32, 16);
    expect(sampler.isRunning()).toBe(false);
    expect(Reflect.get(foundation, 'memoryEvidenceSampler')).toBeUndefined();
  });

  it('reuses runtime wrapper caches until their authoritative inputs change', () => {
    const { foundation, services, viewportService } = createFoundationHarness();
    const callCache = (name: string, ...args: unknown[]): unknown => {
      const method = Reflect.get(foundation, name);
      if (typeof method !== 'function') {
        throw new TypeError(`Foundation cache helper is unavailable: ${name}`);
      }
      return Reflect.apply(method, foundation, args);
    };

    const initialViewport = viewportService.getSnapshot();
    const firstBounds = callCache('getCachedFlightBounds', initialViewport);
    const repeatedBounds = callCache('getCachedFlightBounds', initialViewport);
    expect(repeatedBounds).toBe(firstBounds);
    expect(Object.isFrozen(firstBounds)).toBe(true);

    viewportService.resize(401, 800);
    const resizedBounds = callCache('getCachedFlightBounds', viewportService.getSnapshot());
    expect(resizedBounds).not.toBe(firstBounds);

    const flightTuning = services.flightTuning.getSnapshot();
    const firstContext = callCache('getCachedLiveHazardStreamContext', flightTuning);
    const repeatedContext = callCache('getCachedLiveHazardStreamContext', flightTuning);
    expect(repeatedContext).toBe(firstContext);
    expect(Object.isFrozen(firstContext)).toBe(true);

    services.flightTuning.update({ gravity: flightTuning.gravity + 1 });
    const tunedContext = callCache(
      'getCachedLiveHazardStreamContext',
      services.flightTuning.getSnapshot(),
    );
    expect(tunedContext).not.toBe(firstContext);

    const replacementDomain = createPrototypeHazardVerticalDomain(
      resizedBounds as ReturnType<typeof createPrototypeFlightBounds>,
    );
    Reflect.set(foundation, 'hazardVerticalDomain', replacementDomain);
    const resizedDomainContext = callCache(
      'getCachedLiveHazardStreamContext',
      services.flightTuning.getSnapshot(),
    );
    expect(resizedDomainContext).not.toBe(tunedContext);

    const firstRunMotion = callCache('getCachedRunMotionTuning', 350);
    expect(callCache('getCachedRunMotionTuning', 350)).toBe(firstRunMotion);
    expect(Object.isFrozen(firstRunMotion)).toBe(true);
    expect(callCache('getCachedRunMotionTuning', 400)).not.toBe(firstRunMotion);
  });

  it('passes the lifecycle-resolved collision intervals into the authoritative run step', () => {
    const { foundation } = createFoundationHarness();
    const schedule = scheduleNextPattern({
      catalog: [PROTOTYPE_LINE_PATTERN],
      patternStartDistance: 1_080,
      state: createRunGenerationState('foundation-collision-wiring'),
    });
    if (schedule.status !== 'accepted' || !schedule.spawns[0]) {
      throw new Error('Expected a scheduled collision hazard.');
    }
    Reflect.set(foundation, 'runState', {
      phase: 'running',
      motion: { distance: 1_180 },
      flight: { positionY: 195, velocityY: 0 },
    });
    const collisionHazards = vi
      .spyOn(TelegraphedHazardSimulation, 'getCollisionHazardsForTelegraphedSimulation')
      .mockReturnValue([schedule.spawns[0]]);

    foundation.update(0, 16);

    expect(collisionHazards).toHaveBeenCalledOnce();
    expect(getRunState(foundation).phase).toBe('dead');
  });

  it('commits new telegraphs after the frame step and keeps reservation and lifecycle clocks aligned', () => {
    const { foundation, services, viewportService } = createFoundationHarness();
    const domain = createPrototypeHazardVerticalDomain(
      createPrototypeFlightBounds(viewportService.getSnapshot()),
      [PROTOTYPE_TIMED_PULSE_PATTERN],
    );
    Reflect.set(foundation, 'hazardVerticalDomain', domain);
    const context = Object.freeze({
      ...createTestHazardStreamContext(services, domain.catalog),
      constraints: domain.constraints,
      protectedIntervals: FIRST_DELIVERY_PROTECTED_INTERVALS,
    });
    let initial = createGeneratedHazardStream(1, context, services.runMotion.getSnapshot());
    let distance = 0;
    let admissionDistance: number | null = null;

    for (let frame = 0; frame < 2_000 && admissionDistance === null; frame += 1) {
      const resolved = advanceGeneratedHazardStream(
        initial,
        distance,
        context,
        services.runMotion.getSnapshot(),
        0,
        false,
      );
      const deltaSeconds = 0.016;
      const motionPlan = planGeneratedHazardMotion(
        resolved,
        context,
        services.runMotion.getSnapshot(),
        deltaSeconds,
      );
      const committed = advanceGeneratedHazardStream(
        motionPlan.stream,
        motionPlan.endRunDistance,
        context,
        services.runMotion.getSnapshot(),
        0,
        true,
      );
      if (committed.spawns.length > resolved.spawns.length) {
        initial = resolved;
        admissionDistance = distance;
        break;
      }
      initial = committed;
      distance = motionPlan.endRunDistance;
    }

    expect(admissionDistance).not.toBeNull();
    if (admissionDistance === null) {
      throw new Error('Expected the isolated timed hazard to reach an admission frame.');
    }

    Reflect.set(foundation, 'hazardStream', initial);
    Reflect.set(foundation, 'runState', {
      phase: 'running',
      motion: { distance: admissionDistance },
      flight: { positionY: 400, velocityY: 0 },
    });
    foundation.update(0, 16);
    const stream = getHazardStream(foundation);
    const spawn = stream.spawns[0];
    const reservation = stream.policy?.readability.reservations[0];
    if (!spawn || !reservation || spawn.behavior.archetype !== 'timed') {
      throw new Error('Expected the seeded timed hazard.');
    }
    expect(spawn.approachTiming.observedAtRunDistance).toBeCloseTo(
      getRunMotionState(foundation).distance,
    );
    expect(
      getTelegraphedHazardLifecycle(getTelegraphedHazardState(foundation), spawn),
    ).toMatchObject({ phase: 'warning', elapsedPhaseSeconds: 0 });
    const durations = spawn.behavior.lifecycle.durations;
    expect(reservation.warningWindows[0]?.endSeconds).toBeCloseTo(
      durations.warningSeconds + durations.lockSeconds,
    );
    expect(reservation.activeWindow.endSeconds).toBeCloseTo(
      durations.warningSeconds + durations.lockSeconds + durations.activeSeconds,
    );
  });

  it('steps flight and horizontal progress from the same TimeService delta', () => {
    const {
      foundation,
      directorPanel,
      generatedHazardPresentation,
      playerPresentation,
      cityBackdropPresentation,
      services,
      viewportService,
    } = createFoundationHarness();
    const initialState: VerticalFlightState = { positionY: 195, velocityY: 0 };
    services.input.setSpaceHeld(true);

    foundation.update(0, 1_000);

    expect(services.time.getDeltaSeconds()).toBe(0.05);
    const expected = stepVerticalFlight(
      initialState,
      services.time.getDeltaSeconds(),
      true,
      services.flightTuning.getSnapshot(),
      createPrototypeFlightBounds(viewportService.getSnapshot()),
    );
    const actual = getFlightState(foundation);
    const expectedRunMotion = stepRunMotion(
      { distance: 0 },
      services.time.getDeltaSeconds(),
      services.runMotion.getSnapshot(),
    );
    expect(actual.positionY).toBeCloseTo(expected.positionY);
    expect(actual.velocityY).toBeCloseTo(expected.velocityY);
    expect(playerPresentation.setPosition).toHaveBeenLastCalledWith(
      100,
      projectLogicalYToScreen(
        expected.positionY,
        getPrototypeVerticalProjection(viewportService.getSnapshot()),
      ),
    );
    expect(playerPresentation.setScale).toHaveBeenLastCalledWith(
      1,
      getPrototypeVerticalProjection(viewportService.getSnapshot()).scaleY,
    );
    expect(getRunMotionState(foundation)).toEqual(expectedRunMotion);
    expect(cityBackdropPresentation.render).toHaveBeenLastCalledWith(
      expectedRunMotion.distance,
      viewportService.getSnapshot(),
    );
    expect(generatedHazardPresentation.sync).toHaveBeenLastCalledWith(
      getHazardStream(foundation).spawns,
      expectedRunMotion,
      100,
      getTelegraphedHazardState(foundation),
      getPrototypeVerticalProjection(viewportService.getSnapshot()),
    );
    expect(directorPanel.update).toHaveBeenLastCalledWith(
      1_000,
      viewportService.getSnapshot(),
      services.input.getSnapshot(),
      services.lifecycle.getSnapshot(),
      getHazardStream(foundation),
      getTelegraphedHazardState(foundation),
    );
  });

  it('keeps an unsafe requested speed increase out of the authoritative run path', () => {
    const { foundation, services } = createFoundationHarness();
    const { stream: scheduledHazardStream } = createLowPhaseHazardStream(services);

    expect(scheduledHazardStream.spawns.length).toBeGreaterThan(0);

    Reflect.set(foundation, 'hazardStream', scheduledHazardStream);
    Reflect.set(foundation, 'runState', {
      phase: 'running',
      motion: { distance: scheduledHazardStream.runDistance },
      flight: { positionY: 400, velocityY: 0 },
    });

    services.runMotion.update({ baseScrollSpeed: 700 });
    foundation.update(0, 0);

    expect(services.runMotion.getSnapshot()).toEqual({ baseScrollSpeed: 700 });
    expect(getHazardStream(foundation)).toBe(scheduledHazardStream);
    expect(getHazardStream(foundation).schedulingWindow.scrollSpeed).toBe(350);
    expect(getRunMotionState(foundation)).toEqual({
      distance: scheduledHazardStream.runDistance,
    });
  });

  it('keeps player screen-space X stable while the world advances', () => {
    const { foundation, playerPresentation, cityBackdropPresentation } = createFoundationHarness();

    foundation.update(0, 16);
    foundation.update(0, 16);

    expect(playerPresentation.setPosition.mock.calls.map(([x]) => x)).toEqual([100, 100]);
    const renderedDistances = cityBackdropPresentation.render.mock.calls.map(
      ([distance]) => distance as number,
    );
    expect(renderedDistances[1]).toBeGreaterThan(renderedDistances[0] ?? 0);
  });

  it('uses retained policy flight tuning while a Director change waits for accepted hazards', () => {
    const { foundation, services, viewportService } = createFoundationHarness();
    const { stream } = createLowPhaseHazardStream(services);
    const flight = { positionY: 195, velocityY: 0 };
    Reflect.set(foundation, 'hazardStream', stream);
    Reflect.set(foundation, 'runState', {
      phase: 'running',
      motion: { distance: stream.runDistance },
      flight,
    });
    const acceptedTuning = services.flightTuning.getSnapshot();
    services.flightTuning.update({ gravity: 200 });
    foundation.update(0, 16);
    expect(getHazardStream(foundation).policy?.flightTuning).toEqual(acceptedTuning);
    expect(getFlightState(foundation)).toEqual(
      stepVerticalFlight(
        flight,
        0.016,
        false,
        acceptedTuning,
        createPrototypeFlightBounds(viewportService.getSnapshot()),
      ),
    );
    expect(services.flightTuning.getSnapshot().gravity).toBe(200);
  });

  it('does not jump while paused or on the first frame after resume', () => {
    const { foundation, cityBackdropPresentation, services } = createFoundationHarness();
    services.input.pressPointer(7, 'touch');
    services.lifecycle.pause('hidden');
    const beforePause = getFlightState(foundation);
    const runBeforePause = getRunMotionState(foundation);
    const hazardsBeforePause = getHazardStream(foundation);
    const telegraphedHazardsBeforePause = getTelegraphedHazardState(foundation);

    foundation.update(0, 5_000);
    expect(getFlightState(foundation)).toEqual(beforePause);
    expect(getRunMotionState(foundation)).toEqual(runBeforePause);
    expect(getHazardStream(foundation)).toBe(hazardsBeforePause);
    expect(getTelegraphedHazardState(foundation)).toBe(telegraphedHazardsBeforePause);
    expect(cityBackdropPresentation.render).toHaveBeenLastCalledWith(
      runBeforePause.distance,
      expect.any(Object),
    );
    expect(services.input.isThrustHeld()).toBe(false);

    services.lifecycle.resume('hidden');
    foundation.update(0, 5_000);
    expect(getFlightState(foundation)).toEqual(beforePause);
    expect(getRunMotionState(foundation)).toEqual(runBeforePause);
    expect(getHazardStream(foundation)).toBe(hazardsBeforePause);
    expect(getTelegraphedHazardState(foundation)).toBe(telegraphedHazardsBeforePause);

    foundation.update(0, 16);
    expect(getFlightState(foundation).positionY).toBeGreaterThan(beforePause.positionY);
    expect(getRunMotionState(foundation).distance).toBeGreaterThan(runBeforePause.distance);
  });

  it('waits on the title until a fresh press starts the run', () => {
    const { foundation, services, showcase } = createFoundationHarness();
    Reflect.set(foundation, 'awaitingStart', true);
    const before = getRunState(foundation);

    for (let frame = 0; frame < 40; frame += 1) foundation.update(0, 50);
    expect(getRunState(foundation)).toBe(before);
    expect(showcase.beginRun).not.toHaveBeenCalled();
    expect(showcase.update).not.toHaveBeenCalled();

    services.input.pressPointer(1, 'touch');
    foundation.update(0, 50);
    expect(showcase.beginRun).toHaveBeenCalledExactlyOnceWith(true);
    expect(getRunMotionState(foundation).distance).toBeGreaterThan(0);
    // The starting press already lifts the courier instead of being swallowed by the title.
    expect(getFlightState(foundation).velocityY).toBeLessThan(0);
  });

  it('freezes a user pause until the pause button or a fresh press resumes it', () => {
    const { foundation, services, showcase } = createFoundationHarness();
    const connect = Reflect.get(foundation, 'handleLifecycleChange') as LifecycleListener;
    const togglePause = Reflect.get(foundation, 'handlePauseToggle') as () => void;
    services.lifecycle.setListener(connect);

    togglePause();
    const paused = getRunState(foundation);
    for (let frame = 0; frame < 10; frame += 1) foundation.update(0, 50);
    expect(getRunState(foundation)).toBe(paused);
    expect(showcase.setPaused).toHaveBeenLastCalledWith(true);

    togglePause();
    expect(services.lifecycle.isPaused()).toBe(false);
    expect(showcase.setPaused).toHaveBeenLastCalledWith(false);

    togglePause();
    services.input.pressPointer(1, 'touch');
    foundation.update(0, 50);
    expect(services.lifecycle.isPaused()).toBe(false);
    // The first frame after a resume never carries paused time into the run.
    foundation.update(0, 50);
    foundation.update(0, 50);
    expect(getRunMotionState(foundation).distance).toBeGreaterThan(paused.motion.distance);
  });

  it.each(['hidden', 'blur'] as const)(
    'turns losing the app during a run (%s) into a pause that survives the return',
    (reason) => {
      const { foundation, services, showcase } = createFoundationHarness();
      Reflect.set(foundation, 'directorMode', false);
      services.lifecycle.setListener(
        Reflect.get(foundation, 'handleLifecycleChange') as LifecycleListener,
      );

      services.lifecycle.pause(reason);
      services.lifecycle.resume(reason);

      expect(services.lifecycle.getSnapshot()).toEqual({ pauseReasons: ['user'], paused: true });
      expect(showcase.setPaused).toHaveBeenLastCalledWith(true);
    },
  );

  it('enters death once and holds authoritative simulation throughout the fail state', () => {
    const { foundation, services, showcase } = createFoundationHarness();
    const { context: lowPhaseContext, stream: scheduledHazardStream } =
      createLowPhaseHazardStream(services);
    const collisionHazard = scheduledHazardStream.spawns.find(
      (spawn) => spawn.behavior.archetype === 'geometric',
    );

    expect(collisionHazard).toBeDefined();
    if (!collisionHazard) {
      throw new Error('Expected the live generated stream to contain a collision hazard.');
    }
    const collisionHitbox = resolveHazardHitboxAtRunDistance(
      collisionHazard,
      collisionHazard.hitbox.left,
    );
    const collisionRunDistance = collisionHazard.hitbox.left - 17.5;
    const progressedHazardStream = advanceGeneratedHazardStream(
      scheduledHazardStream,
      collisionRunDistance,
      lowPhaseContext,
      services.runMotion.getSnapshot(),
      (collisionRunDistance - scheduledHazardStream.runDistance) /
        scheduledHazardStream.schedulingWindow.scrollSpeed,
    );

    Reflect.set(foundation, 'hazardStream', progressedHazardStream);
    Reflect.set(foundation, 'runState', {
      phase: 'running',
      motion: { distance: collisionHazard.hitbox.left - 17.5 },
      flight: {
        positionY: (collisionHitbox.top + collisionHitbox.bottom) / 2,
        velocityY: 0,
      },
    });

    foundation.update(0, 50);

    const deadState = getRunState(foundation);
    const deadStream = getHazardStream(foundation);
    expect(deadState.phase).toBe('dead');
    expect(deadState.motion.distance).toBe(collisionHazard.hitbox.left);
    expect(deadState.finalResult).toBeDefined();
    expect(services.input.isThrustHeld()).toBe(false);
    expect(showcase.endRun).toHaveBeenCalledExactlyOnceWith(
      deadState.finalResult,
      expect.any(Number),
      expect.any(Number),
      true,
    );

    for (let frame = 0; frame < 5; frame += 1) {
      foundation.update(0, 50);
    }

    expect(getRunState(foundation)).toBe(deadState);
    expect(getHazardStream(foundation)).toBe(deadStream);

    services.input.pressPointer(9, 'touch');
    foundation.update(0, 16);

    expect(getRunState(foundation)).toBe(deadState);
    expect(getHazardStream(foundation)).toBe(deadStream);
    expect(services.input.consumePrimaryActionPress()).toBe(false);
  });

  it('recalculates resize bounds immediately without advancing simulation time', () => {
    const {
      cameraResize,
      foundation,
      playerPresentation,
      cityBackdropPresentation,
      services,
      viewportService,
    } = createFoundationHarness();
    vi.stubGlobal('document', { getElementById: vi.fn(() => null) });
    Reflect.set(foundation, 'runState', {
      phase: 'running',
      motion: { distance: 123 },
      flight: { positionY: 250, velocityY: 120 },
    });
    services.time.update(16);
    const hazardStreamBeforeResize = getHazardStream(foundation);
    const tuningBefore = services.flightTuning.getSnapshot();
    const runTuningBefore = services.runMotion.getSnapshot();

    const handleResize: unknown = Reflect.get(foundation, 'handleResize');
    expect(handleResize).toBeTypeOf('function');
    if (typeof handleResize !== 'function') {
      throw new TypeError('Foundation resize handler is unavailable.');
    }

    handleResize({ width: 800, height: 600 });

    expect(cameraResize).toHaveBeenLastCalledWith(800, 600);
    expect(viewportService.getSnapshot().orientation).toBe('landscape');
    expect(getFlightState(foundation)).toEqual({ positionY: 250, velocityY: 120 });
    expect(playerPresentation.setPosition).toHaveBeenLastCalledWith(200, 460);
    expect(services.time.getDeltaSeconds()).toBeCloseTo(0.016);
    expect(services.flightTuning.getSnapshot()).toEqual(tuningBefore);
    expect(services.runMotion.getSnapshot()).toEqual(runTuningBefore);
    expect(getRunMotionState(foundation)).toEqual({ distance: 123 });
    expect(getHazardStream(foundation)).toBe(hazardStreamBeforeResize);
    expect(cityBackdropPresentation.render).toHaveBeenLastCalledWith(
      123,
      viewportService.getSnapshot(),
    );

    handleResize({ width: 800, height: 300 });

    expect(getFlightState(foundation)).toEqual({ positionY: 250, velocityY: 120 });
    expect(playerPresentation.setPosition).toHaveBeenLastCalledWith(
      200,
      projectLogicalYToScreen(250, getPrototypeVerticalProjection(viewportService.getSnapshot())),
    );
    expect(playerPresentation.setScale).toHaveBeenLastCalledWith(1, 300 / 390);
    expect(services.time.getDeltaSeconds()).toBeCloseTo(0.016);

    foundation.update(0, 0);
    expect(getFlightState(foundation)).toEqual({ positionY: 250, velocityY: 120 });
    expect(getRunMotionState(foundation)).toEqual({ distance: 123 });
  });

  it('keeps gameplay in CSS-pixel coordinates while the backing buffer runs at 2x', () => {
    const {
      cameraResize,
      cameraSetOrigin,
      cameraSetZoom,
      foundation,
      playerPresentation,
      viewportService,
    } = createFoundationHarness();
    vi.stubGlobal('document', { getElementById: vi.fn(() => null) });
    const scale = Reflect.get(foundation, 'scale') as { zoom: number };
    scale.zoom = 0.5;
    Reflect.set(foundation, 'runState', {
      phase: 'running',
      motion: { distance: 123 },
      flight: { positionY: 250, velocityY: 120 },
    });
    const handleResize = Reflect.get(foundation, 'handleResize') as (size: {
      width: number;
      height: number;
    }) => void;

    handleResize({ width: 1600, height: 1200 });

    expect(cameraResize).toHaveBeenLastCalledWith(1600, 1200);
    expect(cameraSetOrigin).toHaveBeenLastCalledWith(0, 0);
    expect(cameraSetZoom).toHaveBeenLastCalledWith(2);
    expect(viewportService.getSnapshot()).toMatchObject({
      width: 800,
      height: 600,
      orientation: 'landscape',
    });
    expect(getRunMotionState(foundation)).toEqual({ distance: 123 });
    expect(getFlightState(foundation)).toEqual({ positionY: 250, velocityY: 120 });
    expect(playerPresentation.setPosition).toHaveBeenLastCalledWith(200, 460);
  });

  it('refreshes left/right safe-area insets across same-size landscape rotation', () => {
    const { foundation, viewportService } = createFoundationHarness();
    const probe = {} as HTMLElement;
    let leftInset = 44;
    let rightInset = 0;
    vi.stubGlobal('document', {
      getElementById: vi.fn((id: string) => (id === 'safe-area-probe' ? probe : null)),
    });
    vi.stubGlobal('window', {
      getComputedStyle: vi.fn(() => ({
        paddingTop: '0px',
        paddingRight: `${rightInset}px`,
        paddingBottom: '0px',
        paddingLeft: `${leftInset}px`,
      })),
    });

    const handleOrientationChange = Reflect.get(
      foundation,
      'handleOrientationChange',
    ) as () => void;

    handleOrientationChange();
    expect(viewportService.getSnapshot()).toMatchObject({
      width: 400,
      height: 800,
      safeArea: { top: 0, right: 0, bottom: 0, left: 44 },
    });

    leftInset = 0;
    rightInset = 44;
    handleOrientationChange();

    expect(viewportService.getSnapshot()).toMatchObject({
      width: 400,
      height: 800,
      safeArea: { top: 0, right: 44, bottom: 0, left: 0 },
    });
  });

  it('flies into the added upper room and clamps on shrink without resetting the run', () => {
    const { foundation, services, playerPresentation } = createFoundationHarness();
    vi.stubGlobal('document', { getElementById: vi.fn(() => null) });
    const handleResize = Reflect.get(foundation, 'handleResize') as (size: {
      width: number;
      height: number;
    }) => void;
    const initialStream = getHazardStream(foundation);
    handleResize({ width: 1280, height: 720 });
    expect(getHazardStream(foundation)).toBe(initialStream);
    services.input.setSpaceHeld(true);

    for (let frame = 0; frame < 110; frame += 1) {
      foundation.update(0, 50);
    }

    expect(getRunState(foundation).phase).toBe('running');
    expect(getFlightState(foundation)).toEqual({ positionY: -302, velocityY: 0 });
    // The larger drawn courier keeps her horns on screen while the body rests on the ceiling.
    expect(playerPresentation.setPosition).toHaveBeenLastCalledWith(320, 45);
    expect(playerPresentation.setScale).toHaveBeenLastCalledWith(1, 1);
    const motion = getRunMotionState(foundation);
    const naturallyProgressedStream = getHazardStream(foundation);
    if (!naturallyProgressedStream.policy) {
      throw new Error('Expected live encounter policy state before resize.');
    }
    // Keep the resize integration test independent of whichever encounter the seeded live stream
    // happened to accept: inject retained out-of-domain history, then prove resize reconciles only
    // that history while preserving the run, generation state, spawns, readability, and lifecycle.
    const stream = Object.freeze({
      ...naturallyProgressedStream,
      policy: Object.freeze({
        ...naturallyProgressedStream.policy,
        exitEnvelope: createEncounterExitStateEnvelope({
          runDistance: naturallyProgressedStream.policy.exitEnvelope.runDistance,
          states: [
            ...naturallyProgressedStream.policy.exitEnvelope.states,
            { positionY: -100, velocityY: -100 },
          ],
        }),
      }),
    });
    Reflect.set(foundation, 'hazardStream', stream);
    const telegraphs = getTelegraphedHazardState(foundation);
    expect(stream.policy.exitEnvelope.states.some((state) => state.positionY < 28)).toBe(true);

    handleResize({ width: 844, height: 390 });

    expect(getFlightState(foundation)).toEqual({ positionY: 28, velocityY: 0 });
    expect(getRunMotionState(foundation)).toBe(motion);
    const resizedStream = getHazardStream(foundation);
    expect(resizedStream).toEqual({
      ...stream,
      policy: { ...stream.policy, exitEnvelope: resizedStream.policy?.exitEnvelope },
    });
    expect(resizedStream.generationState).toBe(stream.generationState);
    expect(resizedStream.spawns).toBe(stream.spawns);
    expect(resizedStream.policy?.readability).toBe(stream.policy?.readability);
    expect(resizedStream.policy?.pacing).toBe(stream.policy?.pacing);
    expect(resizedStream.policy?.exitEnvelope.runDistance).toBe(
      stream.policy?.exitEnvelope.runDistance,
    );
    expect(
      resizedStream.policy?.exitEnvelope.states.every(
        (state) => state.positionY >= 72 && state.positionY <= 318,
      ),
    ).toBe(true);
    expect(Object.isFrozen(resizedStream)).toBe(true);
    expect(stream.policy?.exitEnvelope.states.some((state) => state.positionY < 28)).toBe(true);
    expect(getTelegraphedHazardState(foundation)).toBe(telegraphs);
    expect(services.time.getDeltaSeconds()).toBe(0.05);

    expect(() => foundation.update(0, 50)).not.toThrow();
    expect(() => {
      for (let frame = 0; frame < 100; frame += 1) foundation.update(0, 50);
    }).not.toThrow();
    expect(getHazardStream(foundation).scheduledPatternCount).toBeGreaterThan(
      stream.scheduledPatternCount,
    );
  });

  it('cleans scene-owned integration once while keeping application time reusable', () => {
    const {
      directorTuningControls,
      directorRunControls,
      foundation,
      generatedHazardPresentation,
      playerPresentation,
      scaleOff,
      cityBackdropPresentation,
      services,
    } = createFoundationHarness();
    const inputAdapter = { destroy: vi.fn() };
    const lifecycleAdapter = { destroy: vi.fn() };
    const directorPerformanceHud = { destroy: vi.fn() };
    Reflect.set(foundation, 'inputAdapter', inputAdapter);
    Reflect.set(foundation, 'lifecycleAdapter', lifecycleAdapter);
    Reflect.set(foundation, 'directorPerformanceHud', directorPerformanceHud);
    services.input.pressPointer(1, 'touch');
    services.input.setGameplayBlocked(true);
    services.time.update(16);

    const handleShutdown: unknown = Reflect.get(foundation, 'handleShutdown');
    expect(handleShutdown).toBeTypeOf('function');

    if (typeof handleShutdown !== 'function') {
      throw new TypeError('Foundation shutdown handler is unavailable.');
    }

    directorTuningControls.destroy.mockImplementation(() => {
      services.input.setGameplayBlocked(false);
    });

    handleShutdown();
    handleShutdown();

    expect(scaleOff).toHaveBeenCalledOnce();
    expect(directorTuningControls.destroy).toHaveBeenCalledOnce();
    expect(directorRunControls.destroy).toHaveBeenCalledOnce();
    expect(directorPerformanceHud.destroy).toHaveBeenCalledOnce();
    expect(playerPresentation.destroy).toHaveBeenCalledOnce();
    expect(generatedHazardPresentation.destroy).toHaveBeenCalledOnce();
    expect(cityBackdropPresentation.destroy).toHaveBeenCalledOnce();
    expect(inputAdapter.destroy).toHaveBeenCalledOnce();
    expect(lifecycleAdapter.destroy).toHaveBeenCalledOnce();
    expect(services.input.getSnapshot().gameplayBlocked).toBe(false);
    expect(services.input.isThrustHeld()).toBe(false);
    expect(services.lifecycle.isPaused()).toBe(false);
    expect(services.time.isPaused()).toBe(false);
    expect(services.time.update(16)).toBeCloseTo(0.016);
  });

  it('samples the exact warning-to-lock target and preserves locked/active hazards across resize', () => {
    const { foundation, services, viewportService } = createFoundationHarness();

    // 1. Establish a real target-lock spawn through the scheduler authority
    const scheduleResult = scheduleNextPattern({
      catalog: [PROTOTYPE_TARGET_LOCK_STRIKE_PATTERN],
      patternStartDistance: 1_000,
      state: createRunGenerationState('foundation-target-lock-regression'),
    });
    if (scheduleResult.status !== 'accepted' || !scheduleResult.spawns[0]) {
      throw new Error('Expected target lock pattern to be accepted.');
    }
    const rawSpawn = scheduleResult.spawns[0];
    const currentStream = Reflect.get(foundation, 'hazardStream') as GeneratedHazardStreamState;
    const targetLockSpawn = Object.freeze({
      ...rawSpawn,
      approachTiming: evaluateHazardApproachTiming(
        rawSpawn.runDistance,
        0,
        currentStream.schedulingWindow,
      ),
    });

    // Inject into stream ahead of current distance so it is retained by generation
    Reflect.set(foundation, 'hazardStream', {
      ...currentStream,
      spawns: [targetLockSpawn],
    });

    // 2. Place the lifecycle shortly before the warning -> lock boundary.
    // Authored warning duration is 1.40s. Place elapsed at 1.38s (boundary is at delta 0.02s).
    const preInitialTarget = { positionY: 150, runDistance: 100 };
    const initialTelegraphedState = stepTelegraphedHazardSimulation(
      createTelegraphedHazardSimulationState(),
      [targetLockSpawn],
      1.38,
      preInitialTarget,
    );
    Reflect.set(foundation, 'telegraphedHazardState', initialTelegraphedState);

    const beforeLifecycle = getTelegraphedHazardLifecycle(
      getTelegraphedHazardState(foundation),
      targetLockSpawn,
    );
    expect(beforeLifecycle?.phase).toBe('warning');
    expect(beforeLifecycle?.elapsedPhaseSeconds).toBeCloseTo(1.38, 9);
    expect(beforeLifecycle?.lockedTarget).toBeNull();

    // 3. Use a player state that is moving at the boundary
    const initialFlight: VerticalFlightState = { positionY: 150, velocityY: 100 };
    const initialMotion: RunMotionState = { distance: 100 };
    Reflect.set(foundation, 'runState', {
      phase: 'running',
      flight: initialFlight,
      motion: initialMotion,
    });
    services.input.setSpaceHeld(false);

    // 4. Run one foundation.update() whose normalized delta crosses that boundary.
    // 30 ms raw delta produces 0.030s simulation delta.
    // Boundary transition occurs at 1.40s - 1.38s = 0.020s into the frame.
    const updateDeltaMs = 30;
    const boundaryDeltaSeconds = 1.4 - 1.38; // 0.02s

    foundation.update(0, updateDeltaMs);

    // 5. Assert:
    const afterLifecycle = getTelegraphedHazardLifecycle(
      getTelegraphedHazardState(foundation),
      targetLockSpawn,
    );
    expect(afterLifecycle).not.toBeNull();
    if (!afterLifecycle) {
      throw new Error('Expected telegraphed hazard lifecycle.');
    }

    // Lifecycle must have entered lock phase
    expect(afterLifecycle.phase).toBe('lock');
    expect(afterLifecycle.elapsedPhaseSeconds).toBeCloseTo(0.03 - boundaryDeltaSeconds, 9);
    expect(afterLifecycle.lockedTarget).not.toBeNull();

    // Authoritative expected flight at exact boundary delta (0.02s)
    const flightBounds = createPrototypeFlightBounds(viewportService.getSnapshot());
    const stream = Reflect.get(foundation, 'hazardStream') as GeneratedHazardStreamState;
    const activeFlightTuning = stream.policy?.flightTuning ?? services.flightTuning.getSnapshot();
    const expectedBoundaryFlight = stepVerticalFlight(
      initialFlight,
      boundaryDeltaSeconds,
      false,
      activeFlightTuning,
      flightBounds,
    );

    // Authoritative expected motion at exact boundary delta (0.02s)
    const runMotionTuning = Object.freeze({
      baseScrollSpeed: stream.schedulingWindow.scrollSpeed,
    });
    const expectedBoundaryMotion = stepRunMotion(
      initialMotion,
      boundaryDeltaSeconds,
      runMotionTuning,
    );

    // Assert lockedTarget matches authoritative motion at the exact boundary delta
    expect(afterLifecycle.lockedTarget?.positionY).toBeCloseTo(expectedBoundaryFlight.positionY, 9);
    expect(afterLifecycle.lockedTarget?.runDistance).toBeCloseTo(
      expectedBoundaryMotion.distance,
      9,
    );

    // Assert the locked target is not merely the pre-step player target
    expect(afterLifecycle.lockedTarget?.positionY).not.toBe(initialFlight.positionY);
    expect(afterLifecycle.lockedTarget?.runDistance).not.toBe(initialMotion.distance);
    expect(
      Math.abs((afterLifecycle.lockedTarget?.positionY ?? 0) - initialFlight.positionY),
    ).toBeGreaterThan(1.0);
    expect(
      Math.abs((afterLifecycle.lockedTarget?.runDistance ?? 0) - initialMotion.distance),
    ).toBeGreaterThan(5.0);

    vi.stubGlobal('document', { getElementById: vi.fn(() => null) });
    const handleResize = Reflect.get(foundation, 'handleResize') as (size: {
      width: number;
      height: number;
    }) => void;
    for (const phase of ['lock', 'active']) {
      if (phase === 'active') {
        for (let frame = 0; frame < 8; frame += 1) foundation.update(0, 50);
      }
      const telegraphs = getTelegraphedHazardState(foundation);
      expect(getTelegraphedHazardLifecycle(telegraphs, targetLockSpawn)?.phase).toBe(phase);
      expect(getTelegraphedHazardLifecycle(telegraphs, targetLockSpawn)?.lockedTarget).toEqual(
        afterLifecycle.lockedTarget,
      );
      const beforeResize = getHazardStream(foundation);
      const distance = getRunMotionState(foundation);
      const delta = services.time.getDeltaSeconds();
      for (const height of [390, 720]) {
        handleResize({ width: 844, height });
        expect(getTelegraphedHazardState(foundation)).toBe(telegraphs);
        expect(getHazardStream(foundation).spawns).toBe(beforeResize.spawns);
        expect(getHazardStream(foundation).generationState).toBe(beforeResize.generationState);
        expect(getRunMotionState(foundation)).toBe(distance);
        expect(services.time.getDeltaSeconds()).toBe(delta);
      }
    }
  });
});
