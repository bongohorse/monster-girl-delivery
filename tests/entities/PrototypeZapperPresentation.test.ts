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

const createZappers = (width = 1_000, zoom = 1) => {
  const display = createDisplayScene({ height: 480 * zoom, width: width * zoom, zoom });
  const presentation = new PrototypeZapperPresentation(display.scene);
  const beams = () =>
    display.objects.filter(({ texture, visible }) => visible && texture.startsWith('zapper-beam-'));
  return { ...display, beams, presentation };
};

const timedState = (
  spawn: Readonly<LogicalHazardSpawnInstance>,
  phase: 'charge' | 'on',
  elapsedPhaseSeconds: number,
) => ({
  timedZappers: {
    stepElapsedSeconds: elapsedPhaseSeconds,
    instances: [
      {
        spawnIdentity: `${spawn.patternId}:${spawn.patternEntryIndex}:${spawn.entryId}:${spawn.runDistance}`,
        lethalIntervals: [],
        lifecycle: { complete: false, elapsedPhaseSeconds, phase },
      },
    ],
  },
});

describe('PrototypeZapperPresentation', () => {
  it.each([0, 45, 90])(
    'stretches the bolt between both nodes of a beam at %i degrees',
    (angleDegrees) => {
      const { beams, presentation, shown } = createZappers();
      const spawn = createSpawn('zapper', angleDegrees, 400);
      presentation.render([spawn], { distance: 0, simulationSeconds: 0 }, 100);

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
    const { beams, presentation } = createZappers(400, 2);
    const passed = Array.from({ length: 12 }, (_, index) =>
      createSpawn(`old-${index}`, 90, 100 + index * 10),
    );
    presentation.render(
      [...passed, createSpawn('visible', 0, 850), createSpawn('future', 0, 1_400)],
      { distance: 700, simulationSeconds: 0 },
      100,
    );
    expect(beams()).toHaveLength(1);
    expect(beams()[0]?.x).toBeCloseTo(250);
  });

  it('reuses its sprites from frame to frame', () => {
    const { objects, presentation } = createZappers();
    const spawns = [createSpawn('first', 0, 280), createSpawn('second', 90, 520)];
    presentation.render(spawns, { distance: 0, simulationSeconds: 0 }, 100);
    const created = objects.length;
    presentation.render(spawns, { distance: 20, simulationSeconds: 0.1 }, 100);
    expect(objects).toHaveLength(created);

    presentation.render([], { distance: 40, simulationSeconds: 0.2 }, 100);
    expect(objects.some(({ visible }) => visible)).toBe(false);
    presentation.destroy();
    expect(objects.every(({ destroyed }) => destroyed)).toBe(true);
  });

  it('derives ON, CHARGE, OFF, disabled, and destroyed visuals only from authoritative state', () => {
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
    expect(
      resolvePrototypeZapperPresentationSample(
        timed,
        { complete: false, elapsedPhaseSeconds: 0.2, phase: 'on' },
        'disabled',
      ),
    ).toEqual({ chargeProgress: 0, state: 'disabled' });
    expect(
      resolvePrototypeZapperPresentationSample(
        timed,
        { complete: false, elapsedPhaseSeconds: 0.2, phase: 'on' },
        'destroyed',
      ),
    ).toEqual({ chargeProgress: 0, state: 'destroyed' });
  });

  it('turns with authoritative simulation time and follows the vertical projection', () => {
    const { presentation, shown } = createZappers();
    const spawn = createSpawn('rotating', 45, 400, { rotating: true });
    const readNode = () => {
      const node = shown('zapper-node')[0];
      return { x: node?.x ?? 0, y: node?.y ?? 0 };
    };
    presentation.render([spawn], { distance: 0, simulationSeconds: 0 }, 100);
    const start = readNode();
    presentation.render([spawn], { distance: 0, simulationSeconds: 1 }, 100);
    expect(readNode()).not.toEqual(start);
    presentation.render([spawn], { distance: 0, simulationSeconds: 0 }, 100, {
      offsetY: 20,
      scaleY: 0.5,
    });
    expect(readNode()).toEqual({ x: start.x, y: 20 + start.y * 0.5 });
  });

  it('spins the ends of a turning Zapper evenly and flickers without a jump', () => {
    const { presentation, shown } = createZappers();
    const spawn = createSpawn('rotating', 45, 400, { rotating: true });
    const read = (simulationSeconds: number) => {
      presentation.render([spawn], { distance: 0, simulationSeconds }, 100);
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
    const { beams, presentation, shown } = createZappers();
    const motion = { distance: 0, simulationSeconds: 0.3 };

    presentation.render([timed], motion, 100);
    expect(beams()).toHaveLength(0);
    expect(shown('zapper-node')).toHaveLength(2);

    presentation.render([timed], motion, 100, 0, timedState(timed, 'charge', 0.3));
    const charging = { ...beams()[0] };
    presentation.render([timed], motion, 100, 0, timedState(timed, 'on', 0.2));
    const live = beams()[0];
    expect(charging.height).toBeLessThan((live?.height ?? 0) / 2);
    expect(charging.alpha).toBeLessThan(live?.alpha ?? 0);
  });
});
