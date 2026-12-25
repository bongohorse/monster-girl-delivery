import type { Scene } from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { FlightTuningConfig } from '../../src/config/FlightTuningConfig';
import { RunMotionConfig } from '../../src/config/RunMotionConfig';
import { ViewportService } from '../../src/core/ViewportService';
import { DirectorTuningControls } from '../../src/devtools/DirectorTuningControls';
import { InputService } from '../../src/input/InputService';
import { stepRunMotion } from '../../src/systems/RunMotionSimulation';
import { stepVerticalFlight } from '../../src/systems/VerticalFlightSimulation';

type EventHandler = (...args: unknown[]) => void;

const createGameObjectFake = () => {
  const handlers = new Map<string, EventHandler>();
  const object = {
    destroy: vi.fn(),
    disableInteractive: vi.fn(),
    on: vi.fn((event: string, handler: EventHandler) => {
      handlers.set(event, handler);
      return object;
    }),
    setDepth: vi.fn(),
    setInteractive: vi.fn(),
    setOrigin: vi.fn(),
    setPosition: vi.fn(),
    setResolution: vi.fn(),
    setScrollFactor: vi.fn(),
    setSize: vi.fn(),
    setText: vi.fn(),
    setVisible: vi.fn(),
  };

  for (const method of [
    object.disableInteractive,
    object.setDepth,
    object.setInteractive,
    object.setOrigin,
    object.setPosition,
    object.setResolution,
    object.setScrollFactor,
    object.setSize,
    object.setText,
    object.setVisible,
  ]) {
    method.mockReturnValue(object);
  }

  return { handlers, object };
};

const createSceneFake = () => {
  const objects: ReturnType<typeof createGameObjectFake>[] = [];
  const addObject = () => {
    const entry = createGameObjectFake();
    objects.push(entry);
    return entry.object;
  };
  const scene = {
    add: {
      rectangle: vi.fn(addObject),
      text: vi.fn(addObject),
    },
    cameras: { main: { zoom: 2 } },
  } as unknown as Scene;

  return { objects, scene };
};

describe('DirectorTuningControls', () => {
  it('updates the shared runtime config used by the flight simulation', () => {
    const { scene } = createSceneFake();
    const tuning = new FlightTuningConfig();
    const input = new InputService();
    const controls = new DirectorTuningControls(scene, tuning, new RunMotionConfig(), input);

    expect(controls.setValue('gravity', 1_000)).toBe(true);
    expect(controls.setValue('thrust', 2_000)).toBe(true);
    expect(tuning.getSnapshot().gravity).toBe(1_000);
    expect(tuning.getSnapshot().thrust).toBe(2_000);

    const stepped = stepVerticalFlight(
      { positionY: 400, velocityY: 0 },
      0.05,
      true,
      tuning.getSnapshot(),
      { ceilingY: 0, floorY: 800 },
    );

    expect(stepped.velocityY).toBeLessThan(0);
  });

  it('updates run speed live without resetting accumulated distance', () => {
    const { objects, scene } = createSceneFake();
    const runMotion = new RunMotionConfig();
    const controls = new DirectorTuningControls(
      scene,
      new FlightTuningConfig(),
      runMotion,
      new InputService(),
    );
    const initialState = { distance: 200 };

    expect(controls.setValue('baseScrollSpeed', 500)).toBe(true);
    controls.layout(new ViewportService(390, 844).getSnapshot());
    controls.layout(new ViewportService(844, 390).getSnapshot());
    expect(runMotion.getSnapshot()).toEqual({ baseScrollSpeed: 500 });
    expect(stepRunMotion(initialState, 0.1, runMotion.getSnapshot())).toEqual({ distance: 250 });
    expect(
      objects.some((entry) =>
        entry.object.setText.mock.calls.some(([text]) => text === 'Scroll: 500 px/s'),
      ),
    ).toBe(true);
    expect(
      objects.slice(1).every((entry) => entry.object.setResolution.mock.lastCall?.[0] === 2),
    ).toBe(true);
  });

  it('rejects invalid values without changing effective tuning', () => {
    const { scene } = createSceneFake();
    const tuning = new FlightTuningConfig();
    const runMotion = new RunMotionConfig();
    const controls = new DirectorTuningControls(scene, tuning, runMotion, new InputService());
    const flightBefore = tuning.getSnapshot();
    const runBefore = runMotion.getSnapshot();

    expect(controls.setValue('gravity', Number.NaN)).toBe(false);
    expect(controls.setValue('thrust', Number.POSITIVE_INFINITY)).toBe(false);
    expect(controls.setValue('maxFallVelocity', -1)).toBe(false);
    expect(controls.setValue('baseScrollSpeed', Number.NEGATIVE_INFINITY)).toBe(false);
    expect(tuning.getSnapshot()).toEqual(flightBefore);
    expect(runMotion.getSnapshot()).toEqual(runBefore);
  });

  it('keeps the run moving however often its speed is turned down', () => {
    const { objects, scene } = createSceneFake();
    const runMotion = new RunMotionConfig();
    const controls = new DirectorTuningControls(
      scene,
      new FlightTuningConfig(),
      runMotion,
      new InputService(),
    );
    // The last row holds its label, minus and plus.
    const minus = objects.slice(-2)[0];
    for (let tap = 0; tap < 20; tap += 1) minus?.handlers.get('pointerdown')?.();
    expect(runMotion.getSnapshot().baseScrollSpeed).toBe(25);
    expect(controls.setValue('baseScrollSpeed', 0)).toBe(false);
    expect(runMotion.getSnapshot().baseScrollSpeed).toBe(25);
  });

  it('lets a hold that ends on the eye control end the thrust', () => {
    const { objects, scene } = createSceneFake();
    const input = new InputService();
    new DirectorTuningControls(scene, new FlightTuningConfig(), new RunMotionConfig(), input);
    input.pressPointer(5, 'touch');
    // Phaser hands a release on to the scene unless a button has stopped it.
    let stopped = false;
    const stopPropagation = () => {
      stopped = true;
    };
    objects[2]?.handlers.get('pointerup')?.({ id: 5 }, undefined, undefined, { stopPropagation });
    if (!stopped) input.releasePointer(5);
    expect(input.isThrustHeld()).toBe(false);
  });

  it('blocks gameplay during UI interaction and stops the UI pointer event', () => {
    const { objects, scene } = createSceneFake();
    const tuning = new FlightTuningConfig();
    const runMotion = new RunMotionConfig();
    const input = new InputService();
    new DirectorTuningControls(scene, tuning, runMotion, input);
    const interactiveObjects = objects.filter(
      (entry) => entry.object.setInteractive.mock.calls.length > 0,
    );
    const interactive = interactiveObjects[interactiveObjects.length - 1];

    expect(interactive).toBeDefined();
    if (!interactive) {
      throw new Error('Expected an interactive Director control.');
    }

    input.pressPointer(7, 'touch');
    interactive.handlers.get('pointerover')?.();
    expect(input.getSnapshot().gameplayBlocked).toBe(true);
    expect(input.isThrustHeld()).toBe(false);

    const stopPropagation = vi.fn();
    interactive.handlers.get('pointerdown')?.(undefined, undefined, undefined, { stopPropagation });
    expect(stopPropagation).toHaveBeenCalledOnce();
    expect(input.getSnapshot().gameplayBlocked).toBe(true);
    expect(runMotion.getSnapshot().baseScrollSpeed).toBe(325);

    interactive.handlers.get('pointerup')?.(undefined, undefined, undefined, { stopPropagation });
    expect(input.getSnapshot().gameplayBlocked).toBe(false);
  });

  it('collapses and restores the tuning overlay from the eye control', () => {
    const { objects, scene } = createSceneFake();
    const input = new InputService();
    const controls = new DirectorTuningControls(
      scene,
      new FlightTuningConfig(),
      new RunMotionConfig(),
      input,
    );
    const [background, title, visibilityButton, ...rowObjects] = objects;
    const rowButtons = rowObjects.filter(
      (entry) => entry.object.setInteractive.mock.calls.length > 0,
    );

    expect(background).toBeDefined();
    expect(title).toBeDefined();
    expect(visibilityButton).toBeDefined();
    if (!background || !title || !visibilityButton) {
      throw new Error('Expected Director tuning overlay objects.');
    }

    const clickVisibility = (id: number) => {
      const stopPropagation = vi.fn();
      visibilityButton.handlers.get('pointerdown')?.({ id }, undefined, undefined, {
        stopPropagation,
      });
      visibilityButton.handlers.get('pointerup')?.({ id }, undefined, undefined, {
        stopPropagation,
      });
      expect(stopPropagation).toHaveBeenCalledTimes(2);
    };

    clickVisibility(3);
    expect(input.getSnapshot().gameplayBlocked).toBe(false);
    expect(background.object.setVisible).toHaveBeenLastCalledWith(false);
    expect(title.object.setVisible).toHaveBeenLastCalledWith(false);
    expect(rowObjects.every((entry) => entry.object.setVisible.mock.lastCall?.[0] === false)).toBe(
      true,
    );
    expect(
      rowButtons.every((entry) => entry.object.disableInteractive.mock.calls.length === 1),
    ).toBe(true);
    expect(visibilityButton.object.setVisible).not.toHaveBeenCalledWith(false);

    clickVisibility(4);
    expect(background.object.setVisible).toHaveBeenLastCalledWith(true);
    expect(title.object.setVisible).toHaveBeenLastCalledWith(true);
    expect(rowObjects.every((entry) => entry.object.setVisible.mock.lastCall?.[0] === true)).toBe(
      true,
    );
    expect(rowButtons.every((entry) => entry.object.setInteractive.mock.calls.length === 2)).toBe(
      true,
    );

    controls.destroy();
  });

  it('cleans up idempotently and always releases gameplay blocking', () => {
    const { objects, scene } = createSceneFake();
    const input = new InputService();
    const controls = new DirectorTuningControls(
      scene,
      new FlightTuningConfig(),
      new RunMotionConfig(),
      input,
    );
    const interactive = objects.find((entry) => entry.handlers.has('pointerover'));

    interactive?.handlers.get('pointerover')?.();
    expect(input.getSnapshot().gameplayBlocked).toBe(true);

    controls.destroy();
    controls.destroy();

    expect(input.getSnapshot().gameplayBlocked).toBe(false);
    for (const entry of objects) {
      expect(entry.object.destroy).toHaveBeenCalledOnce();
    }
  });
});
