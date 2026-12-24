import type { GameObjects } from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { type CourierTrail, RunEffects } from '../../src/entities/RunEffects';
import { createDisplayScene } from '../support/DisplayObjectFake';

describe('RunEffects', () => {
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
