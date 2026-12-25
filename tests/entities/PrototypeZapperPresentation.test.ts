import { describe, expect, it } from 'vitest';
import {
  PrototypeZapperPresentation,
  resolvePrototypeZapperPresentationSample,
} from '../../src/entities/PrototypeZapperPresentation';
import type { LogicalHazardSpawnInstance } from '../../src/generation/PatternSpawnScheduler';
import {
  createPrototypeZapperBehavior,
  createPrototypeZapperHitbox,
  PROTOTYPE_ZAPPER_LENGTHS,
  PROTOTYPE_ZAPPER_ROTATION_SPEEDS,
} from '../../src/hazards/PrototypeZapperHazard';
import { PROTOTYPE_TIMED_ZAPPER_CONFIG } from '../../src/hazards/TimedZapperLifecycle';
import {
  createTimedZapperSimulationState,
  type TimedZapperSimulationState,
} from '../../src/hazards/TimedZapperSimulation';
import type { RunMotionState } from '../../src/systems/RunMotionSimulation';
import { createDisplayScene } from '../support/DisplayObjectFake';

const createSpawn = (
  entryId: string,
  angleDegrees: number,
  centerX: number,
  options: Readonly<{ length?: number; rotating?: boolean; timed?: boolean }> = {},
): Readonly<LogicalHazardSpawnInstance> => {
  const baseBehavior = createPrototypeZapperBehavior(
    angleDegrees,
    options.length ?? PROTOTYPE_ZAPPER_LENGTHS.medium,
    options.rotating
      ? {
          direction: 'clockwise',
          speedDegreesPerSecond: PROTOTYPE_ZAPPER_ROTATION_SPEEDS.slow,
        }
      : undefined,
  );
  const behavior = Object.freeze({
    ...baseBehavior,
    ...(options.timed ? { timing: PROTOTYPE_TIMED_ZAPPER_CONFIG } : {}),
  });
  const hitbox = createPrototypeZapperHitbox(centerX, 195, behavior);
  return Object.freeze({
    behavior,
    entryId,
    hitbox,
    patternEntryIndex: 0,
    patternId: `zapper-${entryId}`,
    runDistance: hitbox.left,
    type: 'placeholder-barrier',
  });
};

const createZappers = (viewWidth = 1_000) => {
  const display = createDisplayScene();
  const presentation = new PrototypeZapperPresentation(display.scene);
  const render = (
    spawns: ReadonlyArray<Readonly<LogicalHazardSpawnInstance>>,
    motion: Readonly<RunMotionState>,
    timedZappers: Readonly<TimedZapperSimulationState> = createTimedZapperSimulationState(),
    offsetY = 0,
  ): void => presentation.render(spawns, motion, 100, timedZappers, offsetY, viewWidth);
  const beams = () =>
    display.objects.filter(({ texture, visible }) => visible && texture.startsWith('zapper-beam-'));
  return { ...display, beams, presentation, render };
};

const timedState = (
  spawn: Readonly<LogicalHazardSpawnInstance>,
  phase: 'charge' | 'on',
  elapsedPhaseSeconds: number,
) => ({
  stepElapsedSeconds: elapsedPhaseSeconds,
  instances: [
    {
      spawnIdentity: `${spawn.patternId}:${spawn.patternEntryIndex}:${spawn.entryId}:${spawn.runDistance}`,
      lethalIntervals: [],
      lifecycle: { complete: false, elapsedPhaseSeconds, phase },
    },
  ],
});

describe('PrototypeZapperPresentation', () => {
  it.each([0, 45, 90])(
    'stretches the bolt between both nodes of a beam at %i degrees',
    (angleDegrees) => {
      const { beams, render, shown } = createZappers();
      const spawn = createSpawn('zapper', angleDegrees, 400);
      render([spawn], { distance: 0, simulationSeconds: 0 });

      const [a, b] = shown('zapper-node');
      const [beam] = beams();
      if (!a || !b || !beam) throw new Error('A live Zapper shows two nodes and one bolt.');
      expect(beam.x).toBeCloseTo((a.x + b.x) / 2);
      expect(beam.y).toBeCloseTo((a.y + b.y) / 2);
      expect(beam.width).toBeCloseTo(Math.hypot(b.x - a.x, b.y - a.y));
      expect(Math.abs(Math.sin(beam.rotation))).toBeCloseTo(
        Math.abs(Math.sin((angleDegrees * Math.PI) / 180)),
      );
    },
  );

  it('draws only Zappers that touch the logical viewport', () => {
    const { beams, render } = createZappers(400);
    const passed = Array.from({ length: 12 }, (_, index) =>
      createSpawn(`old-${index}`, 90, 100 + index * 10),
    );
    render([...passed, createSpawn('visible', 0, 850), createSpawn('future', 0, 1_400)], {
      distance: 700,
      simulationSeconds: 0,
    });
    expect(beams()).toHaveLength(1);
    expect(beams()[0]?.x).toBeCloseTo(250);
  });

  it('reuses its sprites from frame to frame', () => {
    const { objects, presentation, render } = createZappers();
    const spawns = [createSpawn('first', 0, 280), createSpawn('second', 90, 520)];
    render(spawns, { distance: 0, simulationSeconds: 0 });
    const created = objects.length;
    render(spawns, { distance: 20, simulationSeconds: 0.1 });
    expect(objects).toHaveLength(created);

    render([], { distance: 40, simulationSeconds: 0.2 });
    expect(objects.some(({ visible }) => visible)).toBe(false);
    presentation.destroy();
    expect(objects.every(({ destroyed }) => destroyed)).toBe(true);
  });

  it('derives ON, CHARGE and OFF visuals only from authoritative state', () => {
    const permanent = createSpawn('permanent', 0, 280);
    const timed = createSpawn('timed', 0, 520, { timed: true });

    expect(resolvePrototypeZapperPresentationSample(permanent, null)).toEqual({
      chargeProgress: 1,
      state: 'on',
    });
    expect(resolvePrototypeZapperPresentationSample(timed, null)).toEqual({
      chargeProgress: 0,
      state: 'off',
    });
    expect(
      resolvePrototypeZapperPresentationSample(timed, {
        complete: false,
        elapsedPhaseSeconds: 0.3,
        phase: 'charge',
      }),
    ).toEqual({ chargeProgress: 0.25, state: 'charge' });
    expect(
      resolvePrototypeZapperPresentationSample(timed, {
        complete: false,
        elapsedPhaseSeconds: 0.2,
        phase: 'on',
      }),
    ).toEqual({ chargeProgress: 1, state: 'on' });
  });

  it('turns with authoritative simulation time and follows the vertical projection', () => {
    const { render, shown } = createZappers();
    const spawn = createSpawn('rotating', 45, 400, { rotating: true });
    const readNode = () => {
      const node = shown('zapper-node')[0];
      return { x: node?.x ?? 0, y: node?.y ?? 0 };
    };
    render([spawn], { distance: 0, simulationSeconds: 0 });
    const start = readNode();
    render([spawn], { distance: 0, simulationSeconds: 1 });
    expect(readNode()).not.toEqual(start);
    render([spawn], { distance: 0, simulationSeconds: 0 }, undefined, 20);
    expect(readNode()).toEqual({ x: start.x, y: 20 + start.y });
  });

  it('spins the ends of a turning Zapper evenly and flickers without a jump', () => {
    const { render, shown } = createZappers();
    const spawn = createSpawn('rotating', 45, 400, { rotating: true });
    const read = (simulationSeconds: number) => {
      render([spawn], { distance: 0, simulationSeconds });
      return { halo: shown('zapper-halo')[0]?.alpha ?? 0, node: shown('zapper-node')[0]?.rotation };
    };
    let before = read(0);
    for (let frame = 1; frame <= 480; frame += 1) {
      const now = read(frame / 120);
      expect((now.node ?? 0) - (before.node ?? 0)).toBeCloseTo(1.7 / 120, 6);
      expect(Math.abs(now.halo - before.halo)).toBeLessThan(0.01);
      before = now;
    }
  });

  it('tells a timed Zapper that is off, charging and live apart', () => {
    const timed = createSpawn('timed', 0, 400, { timed: true });
    const { beams, render, shown } = createZappers();
    const motion = { distance: 0, simulationSeconds: 0.3 };

    render([timed], motion);
    expect(beams()).toHaveLength(0);
    expect(shown('zapper-node')).toHaveLength(2);

    render([timed], motion, timedState(timed, 'charge', 0.3));
    const charging = { ...beams()[0] };
    render([timed], motion, timedState(timed, 'on', 0.2));
    const live = beams()[0];
    expect(charging.height).toBeLessThan((live?.height ?? 0) / 2);
    expect(charging.alpha).toBeLessThan(live?.alpha ?? 0);
  });
});
