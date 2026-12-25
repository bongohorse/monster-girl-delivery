import { describe, expect, it, vi } from 'vitest';
import { createAppServices } from '../../src/core/AppServices';
import { ViewportService } from '../../src/core/ViewportService';
import { DirectorEncounterDiagnostics } from '../../src/devtools/DirectorEncounterDiagnostics';
import { DirectorPanel, fitDirectorDiagnosticLines } from '../../src/devtools/DirectorPanel';
import { createDirectorResponsiveLayout } from '../../src/devtools/DirectorResponsiveLayout';
import { createGeneratedHazardStream } from '../../src/generation/GeneratedHazardStream';
import { PROTOTYPE_LIVE_ENCOUNTER_POLICY_CONFIG } from '../../src/generation/LiveEncounterPolicy';
import { createTelegraphedHazardSimulationState } from '../../src/hazards/TelegraphedHazardSimulation';
import { PROTOTYPE_M4_HAZARD_PATTERN_FIXTURES } from '../support/HazardPatternSamples';
import { createStage } from '../support/StageObjectFake';
import { createTestStreamContext } from '../support/TestStreamContext';

const EYE = '👁';
const PAGE = 'M5 ';
const RESTART = 'Restart same seed';
const NEW_SEED = 'New random seed';

const setup = (width = 844, height = 390) => {
  const stage = createStage();
  const services = createAppServices();
  const restartSameSeed = vi.fn();
  const startNewSeed = vi.fn();
  const panel = new DirectorPanel(stage.scene, services, restartSameSeed, startNewSeed);
  const stream = createGeneratedHazardStream(
    3433278918,
    createTestStreamContext(PROTOTYPE_M4_HAZARD_PATTERN_FIXTURES, {
      policy: PROTOTYPE_LIVE_ENCOUNTER_POLICY_CONFIG,
    }),
    { baseScrollSpeed: 350 },
  );
  const viewport = new ViewportService(width, height).getSnapshot();
  const layout = () => panel.layout(createDirectorResponsiveLayout(viewport).diagnostics);
  layout();
  const [, , text] = stage.objects;
  if (!text) throw new Error('Expected the text of the panel.');
  return {
    ...stage,
    input: services.input,
    layout,
    refresh: (delta = 16) =>
      panel.update(delta, viewport, stream, createTelegraphedHazardSimulationState()),
    restartSameSeed,
    startNewSeed,
    text,
  };
};

describe('DirectorPanel', () => {
  it('displays authoritative values and gates formatting to 4 Hz and visible pages', () => {
    const { find, objects, refresh, tap, text } = setup();
    const format = vi.spyOn(DirectorEncounterDiagnostics.prototype, 'lines');
    refresh();
    expect(text.label.split('\n')).toEqual(
      expect.arrayContaining(['Seed: 3433278918', 'Applied speed: 350.00', 'Pacing: low / 0']),
    );
    expect(find(PAGE).label).toBe('M5 Run 1/8 ›');
    // Everything but the background is a text, drawn as sharp as the stage.
    expect(objects.slice(1).every(({ resolution }) => resolution === 2)).toBe(true);
    refresh(100);
    expect(format).toHaveBeenCalledTimes(1);
    refresh(150);
    expect(format).toHaveBeenCalledTimes(2);
    for (let i = 0; i < 7; i++) tap(PAGE);
    expect(text.label).toBe('');
    refresh(1000);
    expect(format).toHaveBeenCalledTimes(2);
    tap(PAGE);
    refresh();
    expect(format).toHaveBeenCalledTimes(3);
    format.mockRestore();
  });

  it('collapses and restores everything but the eye without leaking gameplay input', () => {
    const { find, input, objects, refresh, tap } = setup();
    const format = vi.spyOn(DirectorEncounterDiagnostics.prototype, 'lines');
    const others = objects.filter((object) => object !== find(EYE));
    const buttons = [PAGE, RESTART, NEW_SEED].map(find);

    refresh();
    expect(format).toHaveBeenCalledTimes(1);
    tap(EYE);
    expect(input.getSnapshot().gameplayBlocked).toBe(false);
    expect(others.some(({ visible }) => visible)).toBe(false);
    expect(buttons.some(({ interactive }) => interactive)).toBe(false);
    expect(find(EYE)).toMatchObject({ interactive: true, visible: true });

    refresh(1000);
    expect(format).toHaveBeenCalledTimes(1);

    tap(EYE);
    expect(others.every(({ visible }) => visible)).toBe(true);
    expect(buttons.every(({ interactive }) => interactive)).toBe(true);
    refresh();
    expect(format).toHaveBeenCalledTimes(2);
    format.mockRestore();
  });

  it('blocks thrust and changes pages only for a completed matching pointer', () => {
    const { find, input, point } = setup();
    input.pressPointer(9, 'touch');
    input.setSpaceHeld(true);
    expect(point('pointerdown', PAGE, 1)).toBe(false);
    expect(input.isThrustHeld()).toBe(false);
    expect(input.getSnapshot().gameplayBlocked).toBe(true);
    expect(point('pointerup', PAGE, 2)).toBe(true);
    expect(input.getSnapshot().gameplayBlocked).toBe(true);
    expect(point('pointerup', PAGE, 1)).toBe(false);
    expect(find(PAGE).label).toBe('M5 Encounters 2/8 ›');
    expect(input.isThrustHeld()).toBe(false);
    expect(input.consumePrimaryActionPress()).toBe(false);
  });

  it.each([PAGE, EYE, RESTART])('lets a hold that ends on %s end the thrust', (label) => {
    const { input, point } = setup();
    input.pressPointer(5, 'touch');
    // Phaser hands a release on to the scene unless a button has stopped it.
    if (point('pointerup', label, 5)) input.releasePointer(5);
    expect(input.isThrustHeld()).toBe(false);
  });

  it('gives a press up when the finger, the window or the size of the stage changes', () => {
    const { canvas, find, gameEvents, input, layout, point, restartSameSeed } = setup();
    for (const cancel of [
      () => canvas.dispatchEvent(new Event('pointercancel')),
      () => gameEvents.emit('blur'),
      () => gameEvents.emit('hidden'),
      layout,
    ]) {
      for (const label of [PAGE, RESTART]) {
        point('pointerdown', label);
        expect(input.getSnapshot().gameplayBlocked).toBe(true);
        cancel();
        expect(input.getSnapshot().gameplayBlocked).toBe(false);
        point('pointerup', label);
      }
    }
    expect(find(PAGE).label).toBe('M5 Run 1/8 ›');
    expect(restartSameSeed).not.toHaveBeenCalled();
    input.pressPointer(7, 'touch');
    expect(input.isThrustHeld()).toBe(true);
  });

  it('puts both run buttons side by side at the bottom of the panel', () => {
    const { find } = setup();
    expect(find(RESTART)).toMatchObject({ height: 32, width: 164, x: 24, y: 208 });
    expect(find(NEW_SEED)).toMatchObject({ height: 32, width: 164, x: 196, y: 208 });
  });

  it('runs each action exactly once on a completed pointer interaction without gameplay leakage', () => {
    const { input, point, restartSameSeed, startNewSeed } = setup();
    for (const [label, pointerId] of [
      [RESTART, 7],
      [NEW_SEED, 8],
    ] as const) {
      input.pressPointer(pointerId, 'touch');
      point('pointerover', label, pointerId);
      expect(input.isThrustHeld()).toBe(false);
      expect(point('pointerdown', label, pointerId)).toBe(false);
      expect(input.getSnapshot()).toMatchObject({
        activePointerId: null,
        gameplayBlocked: true,
        pointerHeld: false,
        thrustHeld: false,
      });

      expect(point('pointerup', label, pointerId)).toBe(false);
      point('pointerup', label, pointerId);
      expect(input.getSnapshot().gameplayBlocked).toBe(false);
      expect(input.isThrustHeld()).toBe(false);
      expect(input.consumePrimaryActionPress()).toBe(false);
    }
    expect(restartSameSeed).toHaveBeenCalledOnce();
    expect(startNewSeed).toHaveBeenCalledOnce();
  });

  it('forgets a press that slides off its button', () => {
    const { input, point, startNewSeed } = setup();
    point('pointerdown', NEW_SEED, 9);
    point('pointerout', NEW_SEED, 9);
    expect(input.getSnapshot().gameplayBlocked).toBe(false);
    point('pointerup', NEW_SEED, 9);
    expect(startNewSeed).not.toHaveBeenCalled();
  });

  it.each([
    [640, 360],
    [844, 390],
    [1280, 720],
  ])('keeps eight diagnostic rows inside the existing %s × %s layout', (width, height) => {
    const { find, text } = setup(width, height);
    const buttonWidth = find(PAGE).width;
    const rows = fitDirectorDiagnosticLines(Array(8).fill('A'.repeat(100)), buttonWidth);
    expect(rows).toHaveLength(8);
    expect(rows.every((row) => row.length * 6.6 <= buttonWidth)).toBe(true);
    expect(text.y + 8 * 13).toBeLessThan(find(RESTART).y);
  });
});
