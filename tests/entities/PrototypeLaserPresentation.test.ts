import { describe, expect, it } from 'vitest';
import {
  PrototypeLaserPresentation,
  resolveLaserLook,
} from '../../src/entities/PrototypeLaserPresentation';
import type { LogicalHazardSpawnInstance } from '../../src/generation/PatternSpawnScheduler';
import { createPrototypeLaserBehavior } from '../../src/hazards/PrototypeLaserHazard';
import type { TimedLaserLifecycleState } from '../../src/hazards/TimedLaserLifecycle';
import { createDisplayScene } from '../support/DisplayObjectFake';

const STAGE = Object.freeze({ height: 480, width: 1_000, zoom: 1 });

const SPAWN: Readonly<LogicalHazardSpawnInstance> = Object.freeze({
  behavior: createPrototypeLaserBehavior(),
  entryId: 'laser',
  hitbox: Object.freeze({ left: 300, right: 324, top: 183, bottom: 207 }),
  patternEntryIndex: 0,
  patternId: 'laser-presentation-test',
  runDistance: 300,
  type: 'placeholder-barrier',
});

const lifecycle = (phase: TimedLaserLifecycleState['phase'], elapsedPhaseSeconds: number) =>
  Object.freeze({ complete: false, elapsedPhaseSeconds, phase });
const ON_STATE = lifecycle('on', 0.35);

const createLaser = () => {
  const display = createDisplayScene(STAGE);
  const laser = new PrototypeLaserPresentation(display.scene, SPAWN);
  return { ...display, laser };
};

describe('PrototypeLaserPresentation', () => {
  it('spans the screen between two emitters at the authoritative height', () => {
    const { laser, shown } = createLaser();
    laser.render(ON_STATE, { offsetY: 20, scaleY: 1 });

    const [left, right] = shown('laser-emitter');
    const [beam] = shown('laser-beam');
    expect([beam?.y, left?.y, right?.y]).toEqual([215, 215, 215]);
    expect(left?.x).toBeGreaterThan(0);
    expect(right?.x).toBeLessThan(STAGE.width);
    expect(beam?.x).toBeCloseTo(STAGE.width / 2);
    expect(beam?.width).toBeGreaterThan(STAGE.width * 0.8);
  });

  it('shows the beam only while it is lethal and an aiming line before that', () => {
    const { laser, shown } = createLaser();
    laser.render(lifecycle('telegraph', 0.9));
    expect(shown('laser-aim')).toHaveLength(1);
    expect(shown('laser-beam')).toHaveLength(0);
    laser.render(lifecycle('charge', 0.4));
    expect(shown('laser-aim')).toHaveLength(1);
    expect(shown('laser-beam')).toHaveLength(0);
    laser.render(ON_STATE);
    expect(shown('laser-aim')).toHaveLength(0);
    expect(shown('laser-beam')).toHaveLength(1);
  });

  it('draws the lethal beam at least as thick as it kills', () => {
    for (let progress = 0; progress <= 1; progress += 0.1) {
      expect(resolveLaserLook('on', progress, progress * 0.7).beamThickness).toBeGreaterThan(0.94);
    }
  });

  it('hides a completed one-shot laser and releases every sprite', () => {
    const { laser, objects } = createLaser();
    laser.render({ complete: true, elapsedPhaseSeconds: 0, phase: 'off' });
    expect(objects.filter(({ visible }) => visible)).toHaveLength(0);
    laser.destroy();
    expect(objects.every(({ destroyed }) => destroyed)).toBe(true);
  });
});
