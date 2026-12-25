import { describe, expect, it } from 'vitest';
import {
  PrototypeLaserPresentation,
  resolveLaserLook,
} from '../../src/entities/PrototypeLaserPresentation';
import { laser as laserEntry } from '../../src/generation/EncounterParts';
import { isLaserHazardBehavior } from '../../src/hazards/HazardArchetype';
import type { TimedLaserLifecycleState } from '../../src/hazards/TimedLaserLifecycle';
import { createDisplayScene } from '../support/DisplayObjectFake';

const WIDTH = 1_000;

const lifecycle = (phase: TimedLaserLifecycleState['phase'], elapsedPhaseSeconds: number) =>
  Object.freeze({ complete: false, elapsedPhaseSeconds, phase });
const ON_STATE = lifecycle('on', 0.35);

const createLaser = () => {
  const { behavior, hitbox } = laserEntry('laser', 195);
  if (!behavior || !isLaserHazardBehavior(behavior)) throw new Error('Expected a Laser.');
  const display = createDisplayScene();
  const laser = new PrototypeLaserPresentation(display.scene, { behavior, hitbox });
  return { ...display, laser };
};

describe('PrototypeLaserPresentation', () => {
  it('spans the screen between two emitters at the authoritative height', () => {
    const { laser, shown } = createLaser();
    laser.render(ON_STATE, 20, WIDTH);

    const [left, right] = shown('laser-emitter');
    const [beam] = shown('laser-beam');
    expect([beam?.y, left?.y, right?.y]).toEqual([215, 215, 215]);
    expect(left?.x).toBeGreaterThan(0);
    expect(right?.x).toBeLessThan(WIDTH);
    expect(beam?.x).toBeCloseTo(WIDTH / 2);
    expect(beam?.width).toBeGreaterThan(WIDTH * 0.8);
  });

  it('shows the beam only while it is lethal and an aiming line before that', () => {
    const { laser, shown } = createLaser();
    laser.render(lifecycle('telegraph', 0.9), 0, WIDTH);
    expect(shown('laser-aim')).toHaveLength(1);
    expect(shown('laser-beam')).toHaveLength(0);
    laser.render(lifecycle('charge', 0.4), 0, WIDTH);
    expect(shown('laser-aim')).toHaveLength(1);
    expect(shown('laser-beam')).toHaveLength(0);
    laser.render(ON_STATE, 0, WIDTH);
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
    laser.render({ complete: true, elapsedPhaseSeconds: 0, phase: 'off' }, 0, WIDTH);
    expect(objects.filter(({ visible }) => visible)).toHaveLength(0);
    laser.destroy();
    expect(objects.every(({ destroyed }) => destroyed)).toBe(true);
  });
});
