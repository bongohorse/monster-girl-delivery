import type { GameObjects } from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { type CourierTrail, RunEffects } from '../../src/entities/RunEffects';
import { LARGEST_SHAKE } from '../../src/game/Stage';
import { createDisplayScene } from '../support/DisplayObjectFake';

const EFFECTS: Readonly<Record<string, (effects: RunEffects) => void>> = {
  blast: (effects) => effects.blast(300, 200, []),
  burn: (effects) => effects.burn([]),
  death: (effects) => effects.death(300, 200),
  jackpot: (effects) => effects.jackpot(300, 200, false),
  mountLost: (effects) => effects.mountLost(300, 200),
  superJackpot: (effects) => effects.jackpot(300, 200, true),
};

/** Largest shift in logical units that Phaser makes of every shake on one screen. */
const readShakes = (camera: Readonly<{ height: number; width: number; zoom: number }>) =>
  Object.entries(EFFECTS).map(([name, play]) => {
    const { scene } = createDisplayScene(camera);
    const shake = vi.spyOn(scene.cameras.main, 'shake');
    play(new RunEffects(scene));
    const intensity = shake.mock.lastCall?.[1] ?? 0;
    const share = typeof intensity === 'number' ? { x: intensity, y: intensity } : intensity;
    // `Shake.update` times the zoom, moved within the already zoomed matrix of the camera.
    return {
      name,
      x: share.x * camera.width * camera.zoom,
      y: share.y * camera.height * camera.zoom,
    };
  });

describe('RunEffects', () => {
  it.each([
    ['a sharp phone', { height: 1_030, width: 2_288, zoom: 1_030 / 480 }],
    ['a plain phone', { height: 360, width: 780, zoom: 0.75 }],
    ['a desktop window', { height: 945, width: 1_920, zoom: 1.92 }],
  ])('shakes %s as far as every other screen, and never beyond its margin', (_name, camera) => {
    const reference = readShakes({ height: 480, width: 1_000, zoom: 1 });
    readShakes(camera).forEach(({ x, y }, index) => {
      expect(x).toBeCloseTo(reference[index]?.x ?? 0);
      expect(y).toBeCloseTo(x);
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThanOrEqual(LARGEST_SHAKE + 1e-9);
    });
  });

  it('never bursts from a streaming emitter, because Phaser would end its flow for good', () => {
    const { scene } = createDisplayScene();
    const emitters: Array<{ explode: ReturnType<typeof vi.fn>; streaming: boolean }> = [];
    vi.spyOn(scene.add, 'particles').mockImplementation((_x, _y, _key, config) => {
      const emitter = {
        addParticleBounds: () => ({ bounds: {} }),
        emitting: false,
        explode: vi.fn(),
        setDepth: () => emitter,
        setPosition: () => emitter,
        start: () => emitter,
        stop: () => emitter,
        streaming: config?.frequency !== undefined,
      };
      emitters.push(emitter);
      return emitter as unknown as GameObjects.Particles.ParticleEmitter;
    });
    const effects = new RunEffects(scene);
    const trail: CourierTrail = {
      grounded: false,
      landed: false,
      streetY: 416,
      thrusting: true,
      x: 300,
      y: 380,
    };
    effects.follow(trail);
    effects.follow({ ...trail, grounded: true, landed: true, thrusting: false });
    effects.death(300, 380);

    const streaming = emitters.filter((emitter) => emitter.streaming);
    expect(streaming.length).toBeGreaterThan(0);
    for (const { explode } of streaming) expect(explode).not.toHaveBeenCalled();
    expect(emitters.filter(({ explode }) => explode.mock.calls.length > 0).length).toBe(2);
  });
});
