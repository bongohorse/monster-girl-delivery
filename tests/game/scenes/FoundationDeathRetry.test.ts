import { afterEach, describe, expect, it, vi } from 'vitest';
import { getLogicalHazardSpawnIdentity } from '../../../src/generation/PatternSpawnScheduler';
import {
  PROTOTYPE_LASER_PATTERN,
  PROTOTYPE_LINE_PATTERN,
  PROTOTYPE_MISSILE_PATTERN,
  PROTOTYPE_TIMED_PULSE_PATTERN,
} from '../../../src/generation/PrototypeHazardPatternFixtures';
import { PROTOTYPE_TIMED_ZAPPER_PATTERN } from '../../../src/generation/PrototypeTimedZapperFixture';
import * as TelegraphedHazardSimulation from '../../../src/hazards/TelegraphedHazardSimulation';
import {
  createTelegraphedHazardSimulationState,
  getTelegraphedHazardLifecycle,
  stepTelegraphedHazardSimulation,
} from '../../../src/hazards/TelegraphedHazardSimulation';
import { getTimedZapperLifecycle } from '../../../src/hazards/TimedZapperSimulation';
import { EMPTY_DRAGON_MOUNT_RUN_STATE } from '../../../src/systems/DragonMount';
import {
  enterPrototypeFailState,
  PROTOTYPE_FAIL_STATE_DURATION_SECONDS,
} from '../../../src/systems/PrototypeDeathRetryFlow';
import { createPrototypeRunResultSnapshot } from '../../../src/systems/PrototypeRunResult';
import {
  createFoundation,
  type FoundationHarness,
  scheduleHazard,
} from '../../support/FoundationHarness';

/** Frames of 50 milliseconds from the hit to the moment a tap may retry. */
const FRAMES_UNTIL_RETRY = Math.ceil(PROTOTYPE_FAIL_STATE_DURATION_SECONDS / 0.05);

const pass = ({ foundation }: FoundationHarness, frames: number, milliseconds = 50): void => {
  for (let frame = 0; frame < frames; frame += 1) foundation.update(0, milliseconds);
};

/** A run that is over, as it stands at the moment of the hit. */
const endRun = (
  { write }: FoundationHarness,
  distance: number,
  counters?: Parameters<typeof createPrototypeRunResultSnapshot>[1],
) => {
  const finalResult = createPrototypeRunResultSnapshot(distance, counters);
  const deadState = {
    phase: 'dead',
    motion: { distance },
    flight: { positionY: 195, velocityY: 0 },
    finalResult,
  };
  write('runState', deadState);
  write('deathRetryState', enterPrototypeFailState(finalResult));
  return { deadState, finalResult };
};

/** A real hit in the live simulation. */
const crash = ({ foundation, run }: FoundationHarness): void => {
  const { flight, motion } = run();
  vi.spyOn(
    TelegraphedHazardSimulation,
    'getCollisionHazardsForTelegraphedSimulation',
  ).mockReturnValue([
    {
      ...scheduleHazard(PROTOTYPE_LINE_PATTERN),
      hitbox: {
        left: motion.distance,
        right: motion.distance + 30,
        top: flight.positionY - 35,
        bottom: flight.positionY + 35,
      },
    },
  ]);
  foundation.update(0, 16);
  expect(run().phase).toBe('dead');
};

const stubSeed = (seed: number): void => {
  vi.stubGlobal('crypto', { getRandomValues: (values: Uint32Array) => values.fill(seed) });
};

/** A finger as Phaser reports it, to the hidden switch and to the controls alike. */
const createFinger = ({ scene }: FoundationHarness, id: number) => {
  const report = (event: string, wasCanceled = false): void => {
    scene.input.emit(event, { button: 0, id, wasCanceled, wasTouch: true, x: id * 20, y: 120 });
  };
  return {
    cancel: () => report('pointerup', true),
    down: () => report('pointerdown'),
    up: () => report('pointerup'),
  };
};

const createFingers = (harness: FoundationHarness, count: number) =>
  Array.from({ length: count }, (_, index) => createFinger(harness, index + 1));

const shownTexts = ({ scene }: FoundationHarness): string[] =>
  scene.texts.flatMap(({ destroyed, label }) => (destroyed ? [] : label));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('Foundation M5 death-to-retry flow', () => {
  it('shows a chosen place at once on the title, but after a run only with the retry', () => {
    const { backdrop, read, showcase, write } = createFoundation({ title: true });
    const choose = read<(index: number) => void>('handlePlaceChoice');
    const restart = read<() => void>('handleRestartSameSeed');
    choose(3);
    expect(showcase.setKeptPlace).toHaveBeenLastCalledWith(3);
    expect(backdrop.startIn).toHaveBeenLastCalledWith(3);

    write('awaitingStart', false);
    choose(5);
    expect(backdrop.startIn).toHaveBeenCalledOnce();
    restart();
    expect(backdrop.startIn).toHaveBeenLastCalledWith(5);
    choose(5);
    expect(showcase.setKeptPlace).toHaveBeenLastCalledWith(null);
    restart();
    expect(backdrop.startIn).toHaveBeenLastCalledWith(6);
  });

  it('reveals the same earned delivery coins automatically or immediately on tap, then retries on a fresh tap', () => {
    const harness = createFoundation();
    const { foundation, retry, run, services, showcase, write } = harness;
    const { finalResult } = endRun(harness, 800, {
      collectedCount: 2,
      collectedValue: 2,
      earnedReward: 2,
      grazeCount: 0,
      deliveryCount: 4,
    });

    pass(harness, FRAMES_UNTIL_RETRY - 1);
    expect(retry().phase).toBe('fail-state');
    const counted = showcase.showResult.mock.calls.map(([, shown]) => shown);
    expect(counted).toEqual([0, 1, 2, 3]);
    expect(run().finalResult).toBe(finalResult);

    write('deathRetryState', enterPrototypeFailState(finalResult));
    services.input.pressPointer(1, 'touch');
    foundation.update(0, 0);
    // The finger that was still flying must not skip her fall.
    expect(retry().phase).toBe('fail-state');
    services.input.releasePointer(1);
    pass(harness, 12);
    expect(retry().phase).toBe('fail-state');

    services.input.pressPointer(1, 'touch');
    foundation.update(0, 0);
    expect(retry().phase).toBe('retry-ready');
    expect(showcase.showResult).toHaveBeenLastCalledWith(finalResult, 4, true);
    expect(run().finalResult).toBe(finalResult);

    services.input.releasePointer(1);
    services.input.pressPointer(2, 'touch');
    foundation.update(0, 0);
    expect(run().phase).toBe('running');
  });

  it('freezes authoritative run truth through aftermath and accepts exactly one fresh post-ready retry action', () => {
    const harness = createFoundation();
    const { courier, foundation, retry, run, services, showcase, stream, telegraphs } = harness;
    const initialStream = stream();
    stubSeed(123_456_789);

    crash(harness);

    const dead = { run: run(), stream: stream(), telegraphs: telegraphs() };
    const { finalResult } = dead.run;
    expect(finalResult).toBeDefined();
    expect(retry()).toMatchObject({ elapsedSeconds: 0, phase: 'fail-state', result: finalResult });
    expect(showcase.endRun).toHaveBeenCalledExactlyOnceWith(
      finalResult,
      expect.any(Number),
      expect.any(Number),
      true,
    );
    expect(showcase.showResult).not.toHaveBeenCalled();
    expect(services.input.isThrustHeld()).toBe(false);

    services.input.pressPointer(4, 'touch');
    pass(harness, 1);
    services.input.releasePointer(4);
    pass(harness, FRAMES_UNTIL_RETRY - 2);

    expect(retry().phase).toBe('fail-state');
    expect(run()).toBe(dead.run);
    expect(stream()).toBe(dead.stream);
    expect(telegraphs()).toBe(dead.telegraphs);

    services.input.setSpaceHeld(true);
    pass(harness, 1);
    expect(retry().phase).toBe('retry-ready');
    expect(showcase.showResult).toHaveBeenLastCalledWith(finalResult, 0, true);
    expect(showcase.beginRun).not.toHaveBeenCalled();
    expect(run()).toBe(dead.run);
    expect(services.input.consumePrimaryActionPress()).toBe(false);

    services.input.setSpaceHeld(false);
    services.input.setSpaceHeld(true);
    foundation.update(0, 0);

    expect(run()).toMatchObject({ phase: 'running', motion: { distance: 0 } });
    expect(run().finalResult).toBeUndefined();
    expect(retry()).toEqual({ elapsedSeconds: 0, phase: 'running', result: null });
    expect(stream().generationState.seed).toBe(123_456_789);
    expect(stream().generationState.seed).not.toBe(initialStream.generationState.seed);
    expect(services.input.isThrustHeld()).toBe(false);
    expect(services.input.consumePrimaryActionPress()).toBe(false);
    expect(courier.setRotation).toHaveBeenLastCalledWith(0);
    expect(showcase.beginRun).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('leaves no hazard and no warning of the old run behind', () => {
    const harness = createFoundation();
    const { foundation, place, services, stream, telegraphs, write } = harness;
    stubSeed(0x7654_3210);
    const wall = place(PROTOTYPE_LINE_PATTERN, 1_400);
    const pulse = place(PROTOTYPE_TIMED_PULSE_PATTERN, 10_000);
    write('hazardStream', { ...stream(), spawns: [wall, pulse], status: 'exhausted' });
    write(
      'telegraphedHazardState',
      stepTelegraphedHazardSimulation(createTelegraphedHazardSimulationState(), [wall, pulse], 0, {
        positionY: 195,
        runDistance: 1_000,
      }),
    );
    const warnings = () => telegraphs().instances.map(({ spawnIdentity }) => spawnIdentity);
    expect(warnings()).toEqual([getLogicalHazardSpawnIdentity(pulse)]);
    endRun(harness, 1_000);
    pass(harness, FRAMES_UNTIL_RETRY);
    expect(warnings()).toEqual([getLogicalHazardSpawnIdentity(pulse)]);

    services.input.setSpaceHeld(true);
    foundation.update(0, 0);

    expect(stream().generationState.seed).toBe(0x7654_3210);
    const identities = stream().spawns.map(getLogicalHazardSpawnIdentity);
    for (const old of [wall, pulse]) {
      expect(identities).not.toContain(getLogicalHazardSpawnIdentity(old));
    }
    expect(warnings()).not.toContain(getLogicalHazardSpawnIdentity(pulse));
  });

  it.each([
    ['rocket', PROTOTYPE_MISSILE_PATTERN, 10],
    ['rocket', PROTOTYPE_MISSILE_PATTERN, 50],
    ['laser', PROTOTYPE_LASER_PATTERN, 10],
    ['laser', PROTOTYPE_LASER_PATTERN, 50],
  ])(
    'lets a live %s run out after the crash without touching the result (%#)',
    (_, pattern, milliseconds) => {
      const harness = createFoundation();
      const { place, retry, run, services, stream, telegraphs, write } = harness;
      const spawn = place(pattern);
      const lifecycle = () => {
        const current = getTelegraphedHazardLifecycle(telegraphs(), spawn);
        if (!current) throw new Error('Expected a lifecycle.');
        return current;
      };
      let live = createTelegraphedHazardSimulationState();
      while (getTelegraphedHazardLifecycle(live, spawn)?.phase !== 'active') {
        live = stepTelegraphedHazardSimulation(live, [spawn], 0.05, {
          positionY: 195,
          runDistance: 800,
        });
      }
      write('hazardStream', { ...stream(), spawns: [spawn] });
      write('telegraphedHazardState', live);
      const { deadState, finalResult } = endRun(harness, 800);
      const wait = (seconds: number) =>
        pass(harness, Math.round((seconds * 1_000) / milliseconds), milliseconds);

      const { elapsedPhaseSeconds } = lifecycle();
      wait(0.1);
      expect(lifecycle().elapsedPhaseSeconds).toBeCloseTo(elapsedPhaseSeconds + 0.1, 9);
      services.lifecycle.pause('hidden');
      wait(1);
      expect(lifecycle().elapsedPhaseSeconds).toBeCloseTo(elapsedPhaseSeconds + 0.1, 9);
      services.lifecycle.resume('hidden');
      wait(5);
      expect(lifecycle().phase).toBe('expired');
      expect(run()).toBe(deadState);
      expect(retry().result).toBe(finalResult);
    },
  );

  it.each([10, 50])('lets a blinking zapper blink on after the crash (%s ms frames)', (frame) => {
    const harness = createFoundation();
    const { read, run, services, stream, write } = harness;
    const spawn = scheduleHazard(PROTOTYPE_TIMED_ZAPPER_PATTERN, 800);
    write('hazardStream', { ...stream(), spawns: [spawn] });
    const { deadState } = endRun(harness, 100);
    const phase = () => getTimedZapperLifecycle(read('timedZapperState'), spawn)?.phase;
    const wait = (seconds: number) => pass(harness, (seconds * 1_000) / frame, frame);

    wait(0.5);
    expect(phase()).toBe('off');
    wait(1);
    expect(phase()).toBe('charge');
    services.lifecycle.pause('hidden');
    wait(1);
    expect(phase()).toBe('charge');
    services.lifecycle.resume('hidden');
    wait(1);
    expect(phase()).toBe('on');
    expect(run()).toBe(deadState);
  });

  it('does not advance fail-state time while paused or on the first resume frame', () => {
    const harness = createFoundation();
    const { foundation, retry, run, services, stream } = harness;
    crash(harness);
    const dead = { run: run(), stream: stream() };

    services.lifecycle.pause('hidden');
    pass(harness, 10, 1_000);
    expect(retry().elapsedSeconds).toBe(0);
    expect(run()).toBe(dead.run);
    expect(stream()).toBe(dead.stream);

    services.lifecycle.resume('hidden');
    foundation.update(0, 1_000);
    expect(retry().elapsedSeconds).toBe(0);

    foundation.update(0, 50);
    expect(retry()).toMatchObject({ elapsedSeconds: 0.05, phase: 'fail-state' });
  });

  it('keeps dead run, result, generation, hazards, and retry timing immutable across resize', () => {
    const harness = createFoundation();
    const { retry, run, scene, stream, telegraphs } = harness;
    crash(harness);
    pass(harness, 1);
    const dead = { retry: retry(), run: run(), stream: stream(), telegraphs: telegraphs() };

    scene.scale.emit('resize', { width: 844, height: 390 });

    expect(run()).toBe(dead.run);
    expect(stream()).toBe(dead.stream);
    expect(telegraphs()).toBe(dead.telegraphs);
    expect(retry()).toBe(dead.retry);
  });

  it('reuses scene-owned presentation across repeated logical retries without stale result/input', () => {
    const harness = createFoundation();
    const { backdrop, courier, foundation, hazardDrawing, read, retry, run, services, stream } =
      harness;
    for (const seed of [11, 22, 33]) {
      stubSeed(seed);
      endRun(harness, 600);
      pass(harness, FRAMES_UNTIL_RETRY);
      services.input.pressPointer(seed, 'touch');
      foundation.update(0, 0);

      expect(run()).toMatchObject({ phase: 'running', motion: { distance: 0 } });
      expect(run().finalResult).toBeUndefined();
      expect(retry().phase).toBe('running');
      expect(stream().generationState.seed).toBe(seed);
      expect(services.input.isThrustHeld()).toBe(false);
    }
    expect(read('playerPresentation')).toBe(courier);
    expect(read('generatedHazardPresentation')).toBe(hazardDrawing);
    expect(read('cityBackdropPresentation')).toBe(backdrop);
    for (const drawing of [backdrop, courier, hazardDrawing]) {
      expect(drawing.destroy).not.toHaveBeenCalled();
    }
  });
});

describe('Foundation runs with a tool', () => {
  const GOD_MODE = 'Godmode';
  const AUTO = 'Automatic encounter';
  const DEATH = 'Trigger normal death';

  it('lets diagnostics leave the title for a run but never end a run behind it', () => {
    const { click, foundation, run, showcase, tap, write } = createFoundation({ director: true });
    write('awaitingStart', true);
    click(DEATH);
    expect(run().phase).toBe('running');
    expect(showcase.endRun).not.toHaveBeenCalled();

    tap('Restart same seed');
    expect(showcase.beginRun).toHaveBeenCalledExactlyOnceWith(true);
    foundation.update(0, 50);
    expect(run().motion.distance).toBeGreaterThan(0);
  });

  it('ends the run from the Director panel even while the dragon protects her', () => {
    const { click, run, showcase, write } = createFoundation({ director: true });
    write('runState', { ...run(), mount: { ...EMPTY_DRAGON_MOUNT_RUN_STATE, riding: true } });
    click(DEATH);
    expect(run().phase).toBe('dead');
    expect(showcase.endRun).toHaveBeenCalledOnce();
  });

  it.each(['user', 'hidden', 'suspended'] as const)(
    'saves how far she got once when the run is interrupted (%s), unless a tool helped',
    (reason) => {
      const { foundation, run, services, showcase, write } = createFoundation();
      foundation.update(0, 16);
      expect(showcase.saveRecord).not.toHaveBeenCalled();
      services.lifecycle.pause(reason);
      foundation.update(0, 16);
      expect(showcase.saveRecord).toHaveBeenCalledExactlyOnceWith(run().motion.distance);

      services.lifecycle.resume(reason);
      services.lifecycle.resume('user');
      write('directorGodModeEnabled', true);
      foundation.update(0, 16);
      foundation.update(0, 16);
      showcase.saveRecord.mockClear();
      services.lifecycle.pause(reason);
      expect(showcase.saveRecord).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['cleared hazards', ['Clear active test hazards']],
    ['god mode', [GOD_MODE, GOD_MODE]],
    ['no automatic hazards', [AUTO, AUTO]],
  ])('keeps a run out of the records once it had %s, until the next run', (_, [help, undo]) => {
    const { click, foundation, showcase, tap } = createFoundation({ director: true });
    if (help) click(help);
    foundation.update(0, 16);
    if (undo) click(undo);
    foundation.update(0, 16);
    click(DEATH);
    expect(showcase.endRun.mock.lastCall?.[3]).toBe(false);

    tap('Restart same seed');
    foundation.update(0, 16);
    click(DEATH);
    expect(showcase.endRun.mock.lastCall?.[3]).toBe(true);
  });

  it('keeps Director same-seed restart distinct from ordinary new-seed retry', () => {
    const { retry, run, stream, tap } = createFoundation({ director: true });
    const { seed } = stream().generationState;
    tap('Restart same seed');
    expect(stream().generationState.seed).toBe(seed);
    expect(run().phase).toBe('running');
    expect(retry().phase).toBe('running');
  });
});

describe('Foundation diagnostics of a published build', () => {
  it('recognizes four fingers placed during the death aftermath and keeps them through retry readiness', () => {
    const harness = createFoundation({ published: true });
    const { container, foundation, retry, run } = harness;
    const now = vi.spyOn(performance, 'now').mockReturnValue(1_000);
    crash(harness);
    for (const [index, finger] of createFingers(harness, 4).entries()) {
      now.mockReturnValue(1_020 + index * 20);
      finger.down();
    }
    expect(shownTexts(harness)).not.toEqual([]);

    now.mockReturnValue(1_500);
    pass(harness, FRAMES_UNTIL_RETRY);
    expect(retry().phase).toBe('retry-ready');
    expect(run().phase).toBe('dead');
    expect(shownTexts(harness)).not.toEqual([]);

    now.mockReturnValue(3_079);
    foundation.update(0, 0);
    expect(container.children).toHaveLength(0);
    now.mockReturnValue(3_080);
    foundation.update(0, 0);
    foundation.update(0, 0);
    expect(container.children).toHaveLength(1);
    expect(shownTexts(harness)).toContain('DIAG');
    expect(run().phase).toBe('dead');
  });

  it('opens and closes the Director bar with Shift+D and undoes its settings', () => {
    const harness = createFoundation({ published: true });
    const { click, container, read, run, scene } = harness;
    const press = (init: object) =>
      scene.input.keyboard.emit('keydown-D', { repeat: false, shiftKey: true, ...init });
    press({ shiftKey: false });
    press({ repeat: true });
    expect(container.children).toHaveLength(0);

    press({});
    expect(container.children).toHaveLength(1);
    // Only the bar: the panels on the stage belong to development.
    expect(shownTexts(harness)).toEqual(['DIAG']);
    click('Godmode');
    click('Automatic encounter');
    click('Freeze');
    click('Show collision');
    click('Spawn Spike');
    expect(read('directorGodModeEnabled')).toBe(true);

    press({});
    expect(container.children[0]?.removed).toBe(true);
    expect(shownTexts(harness)).toEqual([]);
    expect(scene.game.loop.setFPSLimit).toHaveBeenLastCalledWith(0);
    expect(read('directorGodModeEnabled')).toBe(false);
    expect(harness.manualHazards()).toEqual([]);
    const { distance } = run().motion;
    pass(harness, 1);
    expect(run().motion.distance).toBeGreaterThan(distance);
  });

  it('removes gesture text on scene shutdown', () => {
    const harness = createFoundation({ published: true });
    crash(harness);
    for (const finger of createFingers(harness, 2)) finger.down();
    expect(shownTexts(harness)).toHaveLength(3);
    harness.scene.events.emit('shutdown');
    expect(shownTexts(harness)).toEqual([]);
  });

  it('claims a failed multi-touch diagnostics attempt without retrying, then allows a normal single-touch retry', () => {
    const harness = createFoundation({ published: true });
    const { foundation, retry, run } = harness;
    crash(harness);
    pass(harness, FRAMES_UNTIL_RETRY);
    expect(retry().phase).toBe('retry-ready');

    const fingers = createFingers(harness, 5);
    for (const finger of fingers) finger.down();
    foundation.update(0, 0);
    expect(shownTexts(harness)).toHaveLength(3);
    expect(run().phase).toBe('dead');
    for (const finger of fingers) finger.up();
    foundation.update(0, 0);
    expect(run().phase).toBe('dead');
    expect(shownTexts(harness)).toEqual([]);

    const single = createFinger(harness, 3);
    single.down();
    foundation.update(0, 0);
    expect(run().phase).toBe('dead');
    single.up();
    foundation.update(0, 0);
    expect(run().phase).toBe('running');
  });

  it('keeps the result when the system takes the touch away or the app is left', () => {
    const harness = createFoundation({ published: true });
    const { run, services } = harness;
    crash(harness);
    pass(harness, FRAMES_UNTIL_RETRY);
    const finger = createFinger(harness, 1);
    const touch = () => {
      finger.down();
      pass(harness, 1, 16);
    };

    touch();
    finger.cancel();
    pass(harness, 1, 16);
    expect(run().phase).toBe('dead');

    touch();
    services.lifecycle.pause('hidden');
    pass(harness, 1, 16);
    services.lifecycle.resume('hidden');
    pass(harness, 1, 16);
    expect(run().phase).toBe('dead');

    // Leaving the app also ends the touch.
    finger.up();
    touch();
    finger.up();
    pass(harness, 1, 16);
    expect(run().phase).toBe('running');
  });
});
