import { describe, expect, it } from 'vitest';
import { createAppServices } from '../../src/core/AppServices';
import { ViewportService } from '../../src/core/ViewportService';
import { createDirectorResponsiveLayout } from '../../src/devtools/DirectorResponsiveLayout';
import { DirectorTuningControls } from '../../src/devtools/DirectorTuningControls';
import { createStage, type StageObject } from '../support/StageObjectFake';

const EYE = '👁';

const setup = () => {
  const stage = createStage();
  const services = createAppServices();
  const controls = new DirectorTuningControls(stage.scene, services);
  const layout = (width: number, height: number) =>
    controls.layout(
      createDirectorResponsiveLayout(new ViewportService(width, height).getSnapshot())
        .tuningControls,
    );
  layout(844, 390);
  /** The two buttons on the line of a value. */
  const step = (label: string, sign: '−' | '+'): StageObject => {
    const { y } = stage.find(label);
    const button = stage.objects.find((object) => object.label === sign && object.y === y - 4);
    if (!button) throw new Error(`There is no ${sign} for ${label}.`);
    return button;
  };
  const press = (button: StageObject): boolean => {
    let stopped = false;
    const event = {
      stopPropagation: () => {
        stopped = true;
      },
    };
    button.emit('pointerdown', { id: 7 }, 0, 0, event);
    return stopped;
  };
  return { ...stage, ...services, layout, press, step };
};

describe('DirectorTuningControls', () => {
  it.each([
    ['Gravity', 'gravity', 100],
    ['Thrust', 'thrust', 100],
    ['Max fall', 'maxFallVelocity', 25],
    ['Max rise', 'maxRiseVelocity', 25],
  ] as const)('steps %s of the shared flight tuning both ways', (label, key, size) => {
    const { find, flightTuning, press, step } = setup();
    const before = flightTuning.getSnapshot()[key];
    press(step(label, '+'));
    press(step(label, '+'));
    expect(flightTuning.getSnapshot()[key]).toBe(before + 2 * size);
    expect(find(label).label).toContain(`${label}: ${before + 2 * size} px/s`);
    press(step(label, '−'));
    expect(flightTuning.getSnapshot()[key]).toBe(before + size);
  });

  it('keeps a changed run speed when the stage turns', () => {
    const { find, layout, objects, press, runMotion, step } = setup();
    press(step('Scroll', '+'));
    layout(390, 844);
    layout(844, 390);
    expect(runMotion.getSnapshot()).toEqual({ baseScrollSpeed: 325 });
    expect(find('Scroll').label).toBe('Scroll: 325 px/s');
    expect(objects.slice(1).every(({ resolution }) => resolution === 2)).toBe(true);
  });

  it('keeps the run moving however often its speed is turned down', () => {
    const { press, runMotion, step } = setup();
    for (let tap = 0; tap < 20; tap += 1) press(step('Scroll', '−'));
    expect(runMotion.getSnapshot().baseScrollSpeed).toBe(25);
  });

  it('turns no flight value below zero', () => {
    const { flightTuning, press, step } = setup();
    for (let tap = 0; tap < 100; tap += 1) press(step('Gravity', '−'));
    expect(flightTuning.getSnapshot().gravity).toBe(0);
  });

  it('lets a hold that ends on the eye control end the thrust', () => {
    const { input, point } = setup();
    input.pressPointer(5, 'touch');
    // Phaser hands a release on to the scene unless a button has stopped it.
    if (point('pointerup', EYE, 5)) input.releasePointer(5);
    expect(input.isThrustHeld()).toBe(false);
  });

  it('blocks gameplay during UI interaction and stops the UI pointer event', () => {
    const { input, press, step } = setup();
    const button = step('Scroll', '+');
    input.pressPointer(7, 'touch');
    button.emit('pointerover');
    expect(input.getSnapshot().gameplayBlocked).toBe(true);
    expect(input.isThrustHeld()).toBe(false);

    expect(press(button)).toBe(true);
    expect(input.getSnapshot().gameplayBlocked).toBe(true);
    button.emit('pointerup');
    expect(input.getSnapshot().gameplayBlocked).toBe(false);

    button.emit('pointerover');
    button.emit('pointerout');
    expect(input.getSnapshot().gameplayBlocked).toBe(false);
  });

  it('collapses and restores the tuning overlay from the eye control', () => {
    const { find, input, objects, tap } = setup();
    const others = objects.filter((object) => object !== find(EYE));
    const buttons = others.filter(({ label }) => label === '−' || label === '+');
    expect(buttons).toHaveLength(10);

    tap(EYE, 3);
    expect(input.getSnapshot().gameplayBlocked).toBe(false);
    expect(others.some(({ visible }) => visible)).toBe(false);
    expect(buttons.some(({ interactive }) => interactive)).toBe(false);
    expect(find(EYE)).toMatchObject({ interactive: true, visible: true });

    tap(EYE, 4);
    expect(others.every(({ visible }) => visible)).toBe(true);
    expect(buttons.every(({ interactive }) => interactive)).toBe(true);
  });
});
