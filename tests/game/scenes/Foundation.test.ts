import { afterEach, describe, expect, it, vi } from 'vitest';
import { StreetLights } from '../../../src/entities/StreetLights';
import {
  getPrototypeVerticalProjection,
  PROTOTYPE_LOGICAL_FLIGHT_BOUNDS,
  projectLogicalYToScreen,
} from '../../../src/game/PrototypeFlightLayout';
import { getCorridorTop } from '../../../src/game/Stage';
import { createFirstDeliveryRoute } from '../../../src/generation/FirstDeliveryRoute';
import { PROTOTYPE_PATTERN_REACHABILITY_CONTEXT } from '../../../src/generation/FlightReachability';
import * as GeneratedHazardStream from '../../../src/generation/GeneratedHazardStream';
import {
  advanceGeneratedHazardStream,
  createGeneratedHazardStream,
  PROTOTYPE_LIVE_RUN_SEED,
  planGeneratedHazardMotion,
} from '../../../src/generation/GeneratedHazardStream';
import type { HazardPattern } from '../../../src/generation/HazardPattern';
import { PROTOTYPE_LIVE_ENCOUNTER_POLICY_CONFIG } from '../../../src/generation/LiveEncounterPolicy';
import { LIVE_PROTECTED_INTERVALS } from '../../../src/generation/LiveProtectedIntervals';
import {
  PROTOTYPE_LINE_PATTERN,
  PROTOTYPE_TARGET_LOCK_STRIKE_PATTERN,
  PROTOTYPE_TIMED_PULSE_PATTERN,
  PROTOTYPE_ZAPPER_PATTERN,
} from '../../../src/generation/PrototypeHazardPatternFixtures';
import * as TelegraphedHazardSimulation from '../../../src/hazards/TelegraphedHazardSimulation';
import {
  createTelegraphedHazardSimulationState,
  getTelegraphedHazardLifecycle,
  stepTelegraphedHazardSimulation,
} from '../../../src/hazards/TelegraphedHazardSimulation';
import { stepRunMotion } from '../../../src/systems/RunMotionSimulation';
import {
  stepVerticalFlight,
  type VerticalFlightState,
} from '../../../src/systems/VerticalFlightSimulation';
import {
  createFoundation,
  type FoundationHarness,
  scheduleHazard,
} from '../../support/FoundationHarness';

const createStreamContext = (
  { services }: Pick<FoundationHarness, 'services'>,
  catalog: ReadonlyArray<Readonly<HazardPattern>>,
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

/** A run with one accepted zapper ahead, before the course becomes faster. */
const approachZapper = (harness: FoundationHarness) => {
  const context = createStreamContext(harness, [PROTOTYPE_ZAPPER_PATTERN]);
  const runMotion = harness.services.runMotion.getSnapshot();
  const stream = advanceGeneratedHazardStream(
    createGeneratedHazardStream(PROTOTYPE_LIVE_RUN_SEED, context, runMotion),
    800,
    context,
    runMotion,
  );
  expect(stream.spawns.length).toBeGreaterThan(0);
  harness.write('hazardStream', stream);
  return { context, stream };
};

const fly = (
  { write }: FoundationHarness,
  distance: number,
  positionY = 195,
  velocityY = 0,
): void => {
  write('runState', {
    phase: 'running',
    motion: { distance },
    flight: { positionY, velocityY },
  });
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Foundation scene gameplay orchestration', () => {
  it('picks up the planned parcel through the live simulation and presents the active route', () => {
    const { click, deliveryDrawing, foundation, run, write } = createFoundation({ director: true });
    const route = createFirstDeliveryRoute(PROTOTYPE_LOGICAL_FLIGHT_BOUNDS);
    click('Automatic encounter');
    write('runState', {
      phase: 'running',
      motion: { distance: route.pickup.runDistance - 35, simulationSeconds: 0 },
      flight: { positionY: route.pickup.y, velocityY: 0 },
    });

    foundation.update(100, 100);

    expect(run().delivery?.phase).toBe('carrying');
    expect(deliveryDrawing.render).toHaveBeenLastCalledWith(
      route,
      expect.objectContaining({ phase: 'carrying' }),
      expect.any(Number),
      expect.any(Number),
      expect.any(Number),
      expect.any(Object),
    );
  });

  it('plans the next spaced parcel after a handoff while retaining the completed count', () => {
    const { click, foundation, read, run, write } = createFoundation({ director: true });
    const route = createFirstDeliveryRoute(PROTOTYPE_LOGICAL_FLIGHT_BOUNDS);
    click('Automatic encounter');
    write('runState', {
      phase: 'running',
      motion: { distance: route.recipient.runDistance - 20, simulationSeconds: 0 },
      flight: { positionY: route.recipient.y, velocityY: 0 },
      delivery: { phase: 'carrying', routeId: route.id, completedCount: 0 },
    });

    foundation.update(100, 100);

    expect(run().delivery).toMatchObject({ phase: 'delivered', completedCount: 1 });
    expect(read('deliveryRoute')).toMatchObject({
      id: 'delivery-2',
      pickup: { runDistance: 28_830 },
    });
  });

  it('reuses the frozen stream context until the flight tuning changes', () => {
    const { foundation, services } = createFoundation();
    const plan = vi.spyOn(GeneratedHazardStream, 'planGeneratedHazardMotion');
    const planWith = () => {
      foundation.update(0, 16);
      return plan.mock.lastCall?.[1];
    };

    const context = planWith();
    expect(Object.isFrozen(context)).toBe(true);
    expect(planWith()).toBe(context);

    services.flightTuning.update({ gravity: services.flightTuning.getSnapshot().gravity + 1 });
    expect(planWith()).not.toBe(context);
  });

  it('passes the lifecycle-resolved collision intervals into the authoritative run step', () => {
    const harness = createFoundation();
    fly(harness, 1_180);
    const collisionHazards = vi
      .spyOn(TelegraphedHazardSimulation, 'getCollisionHazardsForTelegraphedSimulation')
      .mockReturnValue([scheduleHazard(PROTOTYPE_LINE_PATTERN, 1_080)]);

    harness.foundation.update(0, 16);

    expect(collisionHazards).toHaveBeenCalledOnce();
    expect(harness.run().phase).toBe('dead');
  });

  it('commits new telegraphs after the frame step and keeps reservation and lifecycle clocks aligned', () => {
    const harness = createFoundation();
    const { foundation, services, write } = harness;
    const context = Object.freeze({
      ...createStreamContext(harness, [PROTOTYPE_TIMED_PULSE_PATTERN]),
      protectedIntervals: LIVE_PROTECTED_INTERVALS,
    });
    // The scene reuses this context while the tuning is unchanged.
    write('cachedHazardStreamContext', context);
    write('cachedHazardStreamContextFlightTuning', services.flightTuning.getSnapshot());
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

    write('hazardStream', initial);
    fly(harness, admissionDistance, 400);
    foundation.update(0, 16);
    const stream = harness.stream();
    const spawn = stream.spawns[0];
    const reservation = stream.policy?.readability.reservations[0];
    if (!spawn || !reservation || spawn.behavior.archetype !== 'timed') {
      throw new Error('Expected the seeded timed hazard.');
    }
    // Admitted on the way through the frame; both clocks have been running since then.
    const { observedAtRunDistance, scrollSpeed } = spawn.approachTiming;
    expect(observedAtRunDistance).toBeGreaterThan(admissionDistance);
    const sinceAdmission = (harness.run().motion.distance - observedAtRunDistance) / scrollSpeed;
    expect(sinceAdmission).toBeGreaterThan(0);
    const lifecycle = getTelegraphedHazardLifecycle(harness.telegraphs(), spawn);
    expect(lifecycle?.phase).toBe('warning');
    expect(lifecycle?.elapsedPhaseSeconds).toBeCloseTo(sinceAdmission, 9);
    const durations = spawn.behavior.lifecycle.durations;
    expect(reservation.warningWindows[0]?.endSeconds).toBeCloseTo(
      durations.warningSeconds + durations.lockSeconds - sinceAdmission,
      9,
    );
    expect(reservation.activeWindow.endSeconds).toBeCloseTo(
      durations.warningSeconds + durations.lockSeconds + durations.activeSeconds - sinceAdmission,
      9,
    );
  });

  it('steps flight and horizontal progress from the same TimeService delta', () => {
    const harness = createFoundation({ director: true });
    const { backdrop, courier, foundation, hazardDrawing, services, viewportService } = harness;
    const panelUpdate = vi.spyOn(harness.read<{ update: () => void }>('directorPanel'), 'update');
    const projection = getPrototypeVerticalProjection(viewportService.getSnapshot());
    fly(harness, 0);
    services.input.setSpaceHeld(true);

    foundation.update(0, 1_000);

    const expected = stepVerticalFlight(
      { positionY: 195, velocityY: 0 },
      0.05,
      true,
      services.flightTuning.getSnapshot(),
      PROTOTYPE_LOGICAL_FLIGHT_BOUNDS,
    );
    const { flight, motion } = harness.run();
    const expectedMotion = stepRunMotion({ distance: 0 }, 0.05, services.runMotion.getSnapshot());
    expect(flight.positionY).toBeCloseTo(expected.positionY);
    expect(flight.velocityY).toBeCloseTo(expected.velocityY);
    expect(courier.setPosition).toHaveBeenLastCalledWith(
      120,
      projectLogicalYToScreen(expected.positionY, projection),
    );
    expect(motion).toEqual(expectedMotion);
    expect(backdrop.render).toHaveBeenLastCalledWith(
      expectedMotion.distance,
      0,
      expect.any(Number),
      120,
      viewportService.getSnapshot(),
      expect.any(StreetLights),
    );
    expect(hazardDrawing.sync).toHaveBeenLastCalledWith(
      harness.stream().spawns,
      expectedMotion,
      120,
      harness.telegraphs(),
      projection,
      { timedZappers: harness.read('timedZapperState') },
    );
    expect(panelUpdate).toHaveBeenLastCalledWith(
      1_000,
      viewportService.getSnapshot(),
      services.input.getSnapshot(),
      services.lifecycle.getSnapshot(),
      harness.stream(),
      harness.telegraphs(),
    );
  });

  it('keeps an unsafe requested speed increase out of the authoritative run path', () => {
    const harness = createFoundation();
    const { stream } = approachZapper(harness);
    fly(harness, stream.runDistance, 400);

    harness.services.runMotion.update({ baseScrollSpeed: 700 });
    harness.foundation.update(0, 0);

    expect(harness.services.runMotion.getSnapshot()).toEqual({ baseScrollSpeed: 700 });
    expect(harness.stream()).toBe(stream);
    expect(harness.stream().schedulingWindow.scrollSpeed).toBe(300);
    expect(harness.run().motion).toEqual({ distance: stream.runDistance });
  });

  it('keeps player screen-space X stable while the world advances', () => {
    const { backdrop, courier, foundation } = createFoundation();

    foundation.update(0, 16);
    foundation.update(0, 16);

    expect(courier.setPosition.mock.calls.map(([x]) => x)).toEqual([120, 120]);
    const [first = 0, second = 0] = backdrop.render.mock.calls.map(([distance]) => distance);
    expect(second).toBeGreaterThan(first);
  });

  it('uses retained policy flight tuning while a Director change waits for accepted hazards', () => {
    const harness = createFoundation();
    const { stream } = approachZapper(harness);
    const { services } = harness;
    fly(harness, stream.runDistance);
    const acceptedTuning = services.flightTuning.getSnapshot();
    services.flightTuning.update({ gravity: 200 });
    harness.foundation.update(0, 16);
    expect(harness.stream().policy?.flightTuning).toEqual(acceptedTuning);
    expect(harness.run().flight).toEqual(
      stepVerticalFlight(
        { positionY: 195, velocityY: 0 },
        0.016,
        false,
        acceptedTuning,
        PROTOTYPE_LOGICAL_FLIGHT_BOUNDS,
      ),
    );
    expect(services.flightTuning.getSnapshot().gravity).toBe(200);
  });

  it('does not jump while paused or on the first frame after resume', () => {
    const harness = createFoundation({ director: true });
    const { backdrop, foundation, run, services, stream, telegraphs } = harness;
    fly(harness, 0);
    services.input.pressPointer(7, 'touch');
    services.lifecycle.pause('hidden');
    const { flight, motion } = run();
    const hazards = stream();
    const warnings = telegraphs();
    const expectUnchanged = () => {
      expect(run().flight).toEqual(flight);
      expect(run().motion).toEqual(motion);
      expect(stream()).toBe(hazards);
      expect(telegraphs()).toBe(warnings);
    };

    foundation.update(0, 5_000);
    expectUnchanged();
    expect(backdrop.render).toHaveBeenLastCalledWith(
      motion.distance,
      0,
      expect.any(Number),
      expect.any(Number),
      expect.any(Object),
      expect.any(StreetLights),
    );
    expect(services.input.isThrustHeld()).toBe(false);

    services.lifecycle.resume('hidden');
    foundation.update(0, 5_000);
    expectUnchanged();

    foundation.update(0, 16);
    expect(run().flight.positionY).toBeGreaterThan(flight.positionY);
    expect(run().motion.distance).toBeGreaterThan(motion.distance);
  });

  it('waits on the title until a fresh press starts the run', () => {
    const { foundation, run, services, showcase } = createFoundation({ title: true });
    const before = run();

    for (let frame = 0; frame < 40; frame += 1) foundation.update(0, 50);
    expect(run()).toBe(before);
    expect(showcase.beginRun).not.toHaveBeenCalled();
    expect(showcase.update).not.toHaveBeenCalled();

    services.input.pressPointer(1, 'touch');
    foundation.update(0, 50);
    expect(showcase.beginRun).toHaveBeenCalledExactlyOnceWith(true);
    expect(run().motion.distance).toBeGreaterThan(0);
    // The starting press already lifts the courier instead of being swallowed by the title.
    expect(run().flight.velocityY).toBeLessThan(0);
  });

  it('freezes a user pause and counts the run back in after the button or a fresh press', () => {
    const { foundation, read, run, services, showcase } = createFoundation();
    const togglePause = read<() => void>('handlePauseToggle');

    togglePause();
    const paused = run();
    for (let frame = 0; frame < 10; frame += 1) foundation.update(0, 50);
    expect(run()).toBe(paused);
    expect(showcase.setPaused).toHaveBeenLastCalledWith(true);
    expect(showcase.countIn).not.toHaveBeenCalled();

    togglePause();
    for (let frame = 0; frame < 20; frame += 1) foundation.update(0, 50);
    expect(run()).toBe(paused);
    const numbers = showcase.countIn.mock.calls.map(([beats]) => Math.ceil(beats));
    expect([...new Set(numbers)]).toEqual([3, 2, 1]);
    for (let frame = 0; frame < 10; frame += 1) foundation.update(0, 50);
    expect(services.lifecycle.isPaused()).toBe(false);
    expect(showcase.setPaused).toHaveBeenLastCalledWith(false);

    togglePause();
    const pausedAgain = run();
    services.input.pressPointer(1, 'touch');
    for (let frame = 0; frame < 40; frame += 1) foundation.update(0, 50);
    expect(services.lifecycle.isPaused()).toBe(false);
    expect(run().motion.distance).toBeGreaterThan(pausedAgain.motion.distance);
    // The finger that asked to continue is still down and lifts the courier.
    expect(run().flight.velocityY).toBeLessThan(0);
  });

  it('returns to the pause when the count is interrupted', () => {
    const { foundation, read, services, showcase } = createFoundation();
    const togglePause = read<() => void>('handlePauseToggle');

    togglePause();
    togglePause();
    foundation.update(0, 50);
    services.lifecycle.pause('hidden');
    services.lifecycle.resume('hidden');
    showcase.countIn.mockClear();
    for (let frame = 0; frame < 60; frame += 1) foundation.update(0, 50);

    expect(showcase.countIn).not.toHaveBeenCalled();
    expect(services.lifecycle.isPausedBy('user')).toBe(true);
    expect(showcase.setPaused).toHaveBeenLastCalledWith(true);
  });

  it.each(['hidden', 'blur'] as const)(
    'turns losing the app during a run (%s) into a pause that survives the return',
    (reason) => {
      const { services, showcase } = createFoundation();

      services.lifecycle.pause(reason);
      services.lifecycle.resume(reason);

      expect(services.lifecycle.getSnapshot()).toEqual({ pauseReasons: ['user'], paused: true });
      expect(showcase.setPaused).toHaveBeenLastCalledWith(true);
    },
  );

  it('enters death once and holds authoritative simulation throughout the fail state', () => {
    const harness = createFoundation();
    const { context, stream: scheduled } = approachZapper(harness);
    const { foundation, run, services, showcase, stream, write } = harness;
    const hazard = scheduled.spawns.find(({ behavior }) => behavior.archetype === 'geometric');
    if (!hazard) throw new Error('Expected the stream to contain a collision hazard.');
    // Exactly the 50 ms step below brings the courier to the front of the hazard.
    const distance = hazard.hitbox.left - services.runMotion.getSnapshot().baseScrollSpeed * 0.05;
    write(
      'hazardStream',
      advanceGeneratedHazardStream(
        scheduled,
        distance,
        context,
        services.runMotion.getSnapshot(),
        (distance - scheduled.runDistance) / scheduled.schedulingWindow.scrollSpeed,
      ),
    );
    fly(harness, distance, (hazard.hitbox.top + hazard.hitbox.bottom) / 2);

    foundation.update(0, 50);

    const deadState = run();
    const deadStream = stream();
    expect(deadState.phase).toBe('dead');
    expect(deadState.motion.distance).toBe(hazard.hitbox.left);
    expect(deadState.finalResult).toBeDefined();
    expect(services.input.isThrustHeld()).toBe(false);
    expect(showcase.endRun).toHaveBeenCalledExactlyOnceWith(
      deadState.finalResult,
      expect.any(Number),
      expect.any(Number),
      true,
    );

    for (let frame = 0; frame < 5; frame += 1) foundation.update(0, 50);

    expect(run()).toBe(deadState);
    expect(stream()).toBe(deadStream);

    services.input.pressPointer(9, 'touch');
    foundation.update(0, 16);

    expect(run()).toBe(deadState);
    expect(stream()).toBe(deadStream);
    expect(services.input.consumePrimaryActionPress()).toBe(false);
  });

  it('recalculates resize bounds immediately without advancing simulation time', () => {
    const harness = createFoundation();
    const { backdrop, courier, foundation, run, scene, services, stream, viewportService } =
      harness;
    fly(harness, 123, 250, 120);
    services.time.update(16);
    const streamBefore = stream();
    const tuningBefore = services.flightTuning.getSnapshot();
    const runTuningBefore = services.runMotion.getSnapshot();
    const expectUnchanged = () => {
      expect(run().flight).toEqual({ positionY: 250, velocityY: 120 });
      expect(run().motion).toEqual({ distance: 123 });
      expect(stream()).toBe(streamBefore);
    };

    scene.scale.emit('resize', { width: 800, height: 600 });

    expect(scene.cameras.resize).toHaveBeenLastCalledWith(800, 600);
    expect(viewportService.getSnapshot().orientation).toBe('landscape');
    expect(courier.setPosition).toHaveBeenLastCalledWith(300, getCorridorTop(750) + 250);
    expect(services.flightTuning.getSnapshot()).toEqual(tuningBefore);
    expect(services.runMotion.getSnapshot()).toEqual(runTuningBefore);
    expectUnchanged();
    expect(backdrop.render).toHaveBeenLastCalledWith(
      123,
      0,
      expect.any(Number),
      300,
      viewportService.getSnapshot(),
      expect.any(StreetLights),
    );

    scene.scale.emit('resize', { width: 800, height: 300 });

    expectUnchanged();
    expect(courier.setPosition).toHaveBeenLastCalledWith(
      viewportService.getSnapshot().width * 0.3,
      projectLogicalYToScreen(250, getPrototypeVerticalProjection(viewportService.getSnapshot())),
    );

    foundation.update(0, 0);
    expect(run().flight).toEqual({ positionY: 250, velocityY: 120 });
    expect(run().motion).toEqual({ distance: 123 });
  });

  it('shows the same stage while the backing buffer runs at 2x', () => {
    const harness = createFoundation();
    const { courier, run, scene, viewportService } = harness;
    scene.scale.zoom = 0.5;
    fly(harness, 123, 250, 120);

    scene.scale.emit('resize', { width: 1600, height: 1200 });

    expect(scene.cameras.resize).toHaveBeenLastCalledWith(1600, 1200);
    expect(scene.cameras.main.setOrigin).toHaveBeenLastCalledWith(0, 0);
    expect(scene.cameras.main.setZoom).toHaveBeenLastCalledWith(1.6);
    expect(viewportService.getSnapshot()).toMatchObject({
      width: 1_000,
      height: 750,
      orientation: 'landscape',
    });
    expect(run().motion).toEqual({ distance: 123 });
    expect(run().flight).toEqual({ positionY: 250, velocityY: 120 });
    expect(courier.setPosition).toHaveBeenLastCalledWith(300, getCorridorTop(750) + 250);
  });

  it('refreshes left/right safe-area insets across same-size landscape rotation', () => {
    const { read, viewportService } = createFoundation();
    const inset = { left: 44, right: 0 };
    vi.stubGlobal('document', { getElementById: () => ({}) });
    vi.stubGlobal('window', {
      getComputedStyle: () => ({
        paddingTop: '0px',
        paddingRight: `${inset.right}px`,
        paddingBottom: '0px',
        paddingLeft: `${inset.left}px`,
      }),
    });
    const handleSafeAreaChange = read<() => void>('handleSafeAreaChange');

    handleSafeAreaChange();
    expect(viewportService.getSnapshot()).toMatchObject({
      width: 1_000,
      height: 2_000,
      safeArea: { top: 0, right: 0, bottom: 0, left: 110 },
    });

    Object.assign(inset, { left: 0, right: 44 });
    handleSafeAreaChange();
    expect(viewportService.getSnapshot()).toMatchObject({
      width: 1_000,
      height: 2_000,
      safeArea: { top: 0, right: 110, bottom: 0, left: 0 },
    });
  });

  it('cleans scene-owned integration once while keeping application time reusable', () => {
    const { backdrop, container, courier, foundation, hazardDrawing, scene, services, showcase } =
      createFoundation({ director: true });
    services.input.pressPointer(1, 'touch');
    container.find('Godmode').dispatch('pointerdown');
    services.lifecycle.pause('user');
    services.lifecycle.pause('hidden');

    scene.events.emit('shutdown');
    scene.events.emit('shutdown');

    expect(scene.scale.listenerCount('resize')).toBe(0);
    expect(scene.input.listenerCount('pointerdown')).toBe(0);
    expect(container.children[0]?.removed).toBe(true);
    expect(scene.texts.every(({ destroyed }) => destroyed)).toBe(true);
    for (const drawing of [backdrop, courier, hazardDrawing, showcase]) {
      expect(drawing.destroy).toHaveBeenCalledOnce();
    }
    expect(services.input.getSnapshot()).toMatchObject({
      gameplayBlocked: false,
      thrustHeld: false,
    });
    services.lifecycle.resume('hidden');
    expect(showcase.setPaused).not.toHaveBeenCalledAfter(showcase.destroy);
    expect(services.lifecycle.isPaused()).toBe(false);
    services.time.update(16);
    expect(services.time.update(16)).toBeCloseTo(0.016);
    expect(foundation).toBeDefined();
  });

  it('samples the exact warning-to-lock target and preserves locked/active hazards across resize', () => {
    const harness = createFoundation();
    const { foundation, run, scene, stream, telegraphs, write } = harness;
    const spawn = harness.place(PROTOTYPE_TARGET_LOCK_STRIKE_PATTERN, 1_000, 100);
    // Ahead of the courier, so the stream keeps it.
    write('hazardStream', { ...stream(), spawns: [spawn] });
    // The warning lasts 1.40 seconds, so the lock comes 0.02 seconds into the next frame.
    const warningSeconds = 1.38;
    const boundarySeconds = 1.4 - warningSeconds;
    write(
      'telegraphedHazardState',
      stepTelegraphedHazardSimulation(
        createTelegraphedHazardSimulationState(),
        [spawn],
        warningSeconds,
        { positionY: 150, runDistance: 100 },
      ),
    );
    const lifecycle = () => getTelegraphedHazardLifecycle(telegraphs(), spawn);
    expect(lifecycle()).toMatchObject({ lockedTarget: null, phase: 'warning' });
    expect(lifecycle()?.elapsedPhaseSeconds).toBeCloseTo(warningSeconds, 9);
    const flight: VerticalFlightState = { positionY: 150, velocityY: 100 };
    fly(harness, 100, flight.positionY, flight.velocityY);

    foundation.update(0, 30);

    expect(lifecycle()?.phase).toBe('lock');
    expect(lifecycle()?.elapsedPhaseSeconds).toBeCloseTo(0.03 - boundarySeconds, 9);
    // The target is where the authoritative flight is at the lock, not where the frame began.
    const lockedTarget = lifecycle()?.lockedTarget;
    const expectedFlight = stepVerticalFlight(
      flight,
      boundarySeconds,
      false,
      stream().policy?.flightTuning ?? harness.services.flightTuning.getSnapshot(),
      PROTOTYPE_LOGICAL_FLIGHT_BOUNDS,
    );
    const expectedMotion = stepRunMotion({ distance: 100 }, boundarySeconds, {
      baseScrollSpeed: stream().schedulingWindow.scrollSpeed,
    });
    expect(lockedTarget?.positionY).toBeCloseTo(expectedFlight.positionY, 9);
    expect(lockedTarget?.runDistance).toBeCloseTo(expectedMotion.distance, 9);
    expect(Math.abs((lockedTarget?.positionY ?? 0) - flight.positionY)).toBeGreaterThan(1);
    expect(Math.abs((lockedTarget?.runDistance ?? 0) - 100)).toBeGreaterThan(5);

    for (const phase of ['lock', 'active']) {
      if (phase === 'active') {
        for (let frame = 0; frame < 8; frame += 1) foundation.update(0, 50);
      }
      expect(lifecycle()?.phase).toBe(phase);
      expect(lifecycle()?.lockedTarget).toEqual(lockedTarget);
      const before = { motion: run().motion, stream: stream(), telegraphs: telegraphs() };
      for (const height of [390, 720]) {
        scene.scale.emit('resize', { width: 844, height });
        expect(telegraphs()).toBe(before.telegraphs);
        expect(stream()).toBe(before.stream);
        expect(run().motion).toBe(before.motion);
      }
    }
  });
});
