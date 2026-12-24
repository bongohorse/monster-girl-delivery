import type { Scene } from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import {
  ART_GATE_POSE_A_TEXTURE_KEY,
  COURIER_VISIBLE_HEIGHT,
  PROTOTYPE_PLAYER_PRESENTATION_SCALE,
  PrototypePlayerPresentation,
  resolveCourierDisplayY,
} from '../../src/entities/PrototypePlayerPresentation';
import {
  createPrototypeFlightBounds,
  getPrototypeVerticalProjection,
  projectLogicalYToScreen,
} from '../../src/game/PrototypeFlightLayout';

/** First and last opaque preview row of the neutral, ascent and descent poses. */
const VISIBLE_ROWS = [
  [110, 1156],
  [51, 1181],
  [37, 1203],
] as const;

const createSceneFake = () => {
  const graphics = {
    destroy: vi.fn(),
    fillCircle: vi.fn(),
    fillRoundedRect: vi.fn(),
    fillStyle: vi.fn(),
    fillTriangle: vi.fn(),
    lineStyle: vi.fn(),
    setPosition: vi.fn(),
    setRotation: vi.fn(),
    setScale: vi.fn(),
    strokeCircle: vi.fn(),
    strokeRoundedRect: vi.fn(),
  };

  for (const method of [
    graphics.fillCircle,
    graphics.fillRoundedRect,
    graphics.fillStyle,
    graphics.fillTriangle,
    graphics.lineStyle,
    graphics.setPosition,
    graphics.setRotation,
    graphics.strokeCircle,
    graphics.strokeRoundedRect,
  ]) {
    method.mockReturnValue(graphics);
  }

  const addGraphics = vi.fn(() => graphics);
  const scene = { add: { graphics: addGraphics } } as unknown as Scene;

  return { addGraphics, graphics, scene };
};

describe('PrototypePlayerPresentation', () => {
  it('creates a visible primitive placeholder at the supplied position', () => {
    const { addGraphics, graphics, scene } = createSceneFake();

    new PrototypePlayerPresentation(scene, 120, 240);

    expect(addGraphics).toHaveBeenCalledOnce();
    expect(addGraphics).toHaveBeenCalledWith({ x: 120, y: 240 });
    expect(graphics.fillRoundedRect).toHaveBeenCalled();
    expect(graphics.fillCircle).toHaveBeenCalled();
    expect(graphics.fillTriangle).toHaveBeenCalled();
  });

  it('accepts position and fail-state rotation updates from scene orchestration', () => {
    const { graphics, scene } = createSceneFake();
    const presentation = new PrototypePlayerPresentation(scene);

    presentation.setPosition(320, 180);
    presentation.setPosition(330, 170);
    presentation.setRotation(Math.PI / 2);

    expect(graphics.setPosition).toHaveBeenNthCalledWith(1, 320, 180);
    expect(graphics.setPosition).toHaveBeenNthCalledWith(2, 330, 170);
    expect(graphics.setRotation).toHaveBeenCalledWith(Math.PI / 2);
  });

  it('uses a smaller visual placeholder without changing caller-owned gameplay projection', () => {
    const { graphics, scene } = createSceneFake();
    const presentation = new PrototypePlayerPresentation(scene);

    presentation.setScale(1, 0.5);

    expect(PROTOTYPE_PLAYER_PRESENTATION_SCALE).toBe(6 / 7);
    expect(PROTOTYPE_PLAYER_PRESENTATION_SCALE * 28).toBe(24);
    expect(graphics.setScale).toHaveBeenLastCalledWith(6 / 7, 3 / 7);
  });

  it('shows the loaded Art Gate concept at the same world size across browser heights and applies uniform short-viewport projection', () => {
    const image = {
      destroy: vi.fn(),
      setPosition: vi.fn(),
      setRotation: vi.fn(),
      setScale: vi.fn(),
      setDisplayOrigin: vi.fn(),
    };
    const addImage = vi.fn(() => image);
    const scale = { height: 800, zoom: 0.5 };
    const scene = {
      add: { graphics: vi.fn(), image: addImage },
      scale,
      textures: { exists: vi.fn(() => true) },
    } as unknown as Scene;
    const presentation = new PrototypePlayerPresentation(scene, 120, 240);

    presentation.setScale(1, 0.75);
    expect(addImage).toHaveBeenCalledWith(120, 240, ART_GATE_POSE_A_TEXTURE_KEY);
    expect(image.setScale).toHaveBeenLastCalledWith((COURIER_VISIBLE_HEIGHT / 1046) * 0.75);
    expect(image.setDisplayOrigin).toHaveBeenLastCalledWith(609, 633);
    expect(scene.add.graphics).not.toHaveBeenCalled();

    presentation.setPosition(130, 250);
    presentation.setRotation(0.25);
    expect(image.setPosition).toHaveBeenCalledWith(130, 250);
    expect(image.setRotation).toHaveBeenCalledWith(0.25);

    scale.height = 1600;
    presentation.setScale(1, 1);
    expect(image.setScale).toHaveBeenLastCalledWith(COURIER_VISIBLE_HEIGHT / 1046);
    scale.zoom = 1;
    presentation.setScale(1, 1);
    expect(image.setScale).toHaveBeenLastCalledWith(COURIER_VISIBLE_HEIGHT / 1046);

    scale.height = 600;
    presentation.setScale(1, 0.5);
    expect(image.setScale).toHaveBeenLastCalledWith((COURIER_VISIBLE_HEIGHT / 1046) * 0.5);
    presentation.destroy();
    expect(image.destroy).toHaveBeenCalledOnce();
  });

  it('waits for sustained motion before changing pose and keeps quick taps visually steady', () => {
    const image = {
      destroy: vi.fn(),
      setTexture: vi.fn(),
      setScale: vi.fn(),
      setDisplayOrigin: vi.fn(),
    };
    const scene = {
      add: { image: vi.fn(() => image) },
      scale: { height: 800, zoom: 0.5 },
      textures: { exists: vi.fn(() => true) },
    } as unknown as Scene;
    const presentation = new PrototypePlayerPresentation(scene);

    presentation.setFlightVelocity(-220, 0.07);
    presentation.setFlightVelocity(180, 0.06);
    presentation.setFlightVelocity(-300, 0.06);
    expect(image.setTexture).not.toHaveBeenCalled();

    presentation.setFlightVelocity(-300, 0.07);
    expect(image.setTexture).toHaveBeenCalledWith('art-gate-pose-b-ascent');
    expect(image.setScale).toHaveBeenLastCalledWith(COURIER_VISIBLE_HEIGHT / 1130);
    expect(image.setDisplayOrigin).toHaveBeenLastCalledWith(614, 616);

    presentation.setFlightVelocity(300, 0.13);
    expect(image.setTexture).toHaveBeenCalledTimes(1);
    presentation.setFlightVelocity(300, 0.05);
    expect(image.setTexture).toHaveBeenLastCalledWith('art-gate-pose-c-descent');
    expect(image.setScale).toHaveBeenLastCalledWith(COURIER_VISIBLE_HEIGHT / 1166);
    expect(image.setDisplayOrigin).toHaveBeenLastCalledWith(619.5, 620);

    presentation.setFlightVelocity(0, 0.13);
    presentation.setFlightVelocity(0, 0.13);
    expect(image.setTexture).toHaveBeenLastCalledWith(ART_GATE_POSE_A_TEXTURE_KEY);

    presentation.setFlightVelocity(-300, 0.13);
    presentation.setFlightVelocity(-300, 0.13);
    presentation.resetFlightPose();
    expect(image.setTexture).toHaveBeenLastCalledWith(ART_GATE_POSE_A_TEXTURE_KEY);
  });

  it.each([300, 390, 800, 1200])(
    'keeps the visible courier of all three poses on screen at height %s, even at floor and ceiling',
    (height) => {
      const image = { setTexture: vi.fn(), setScale: vi.fn(), setDisplayOrigin: vi.fn() };
      const scene = {
        add: { image: () => image },
        textures: { exists: () => true },
      } as unknown as Scene;
      const presentation = new PrototypePlayerPresentation(scene);
      const viewport = { height, safeArea: { top: 12, bottom: 18, left: 0, right: 0 } };
      const projection = getPrototypeVerticalProjection(viewport);
      const bounds = createPrototypeFlightBounds(viewport);
      presentation.setScale(1, projection.scaleY);
      for (const [index, velocity] of [0, -300, 300].entries()) {
        presentation.setFlightVelocity(velocity, 0.13);
        presentation.setFlightVelocity(velocity, 0.13);
        const scale = image.setScale.mock.lastCall?.[0] as number;
        const originY = image.setDisplayOrigin.mock.lastCall?.[1] as number;
        const highest = projectLogicalYToScreen(
          resolveCourierDisplayY(bounds.ceilingY, bounds),
          projection,
        );
        const lowest = projectLogicalYToScreen(
          resolveCourierDisplayY(bounds.floorY, bounds),
          projection,
        );
        const [visibleTop, visibleBottom] = VISIBLE_ROWS[index] ?? [0, 1254];
        expect(highest - (originY - visibleTop) * scale).toBeGreaterThanOrEqual(12 - 1);
        expect(lowest + (visibleBottom - originY) * scale).toBeLessThanOrEqual(height - 18 + 1);
      }
    },
  );

  it('only limits where the courier is drawn near floor and ceiling', () => {
    const bounds = { ceilingY: 28, floorY: 362 };
    expect(resolveCourierDisplayY(195, bounds)).toBe(195);
    expect(resolveCourierDisplayY(28, bounds)).toBeGreaterThan(28);
    expect(resolveCourierDisplayY(362, bounds)).toBeLessThan(362);
    expect(resolveCourierDisplayY(40, { ceilingY: 30, floorY: 50 })).toBe(40);
  });

  it('leans into sustained climbs and dives and levels out on reset', () => {
    const image = { setDisplayOrigin: vi.fn(), setRotation: vi.fn(), setScale: vi.fn() };
    const scene = {
      add: { image: () => image },
      textures: { exists: (key: string) => key === ART_GATE_POSE_A_TEXTURE_KEY },
    } as unknown as Scene;
    const presentation = new PrototypePlayerPresentation(scene);
    const rotationAfter = (velocity: number): number => {
      presentation.setFlightVelocity(velocity, 0.05);
      presentation.setRotation(0);
      return image.setRotation.mock.lastCall?.[0] as number;
    };

    expect(rotationAfter(-600)).toBeLessThan(0);
    expect(rotationAfter(-600)).toBeGreaterThan(-0.2);
    presentation.resetFlightPose();
    presentation.setRotation(0);
    expect(image.setRotation).toHaveBeenLastCalledWith(0);
    expect(rotationAfter(600)).toBeGreaterThan(0);
  });

  it('rejects non-finite presentation rotation', () => {
    const { scene } = createSceneFake();
    const presentation = new PrototypePlayerPresentation(scene);

    expect(() => presentation.setRotation(Number.NaN)).toThrow(RangeError);
  });

  it('destroys its Phaser object once and ignores later presentation updates', () => {
    const { graphics, scene } = createSceneFake();
    const presentation = new PrototypePlayerPresentation(scene);

    presentation.destroy();
    presentation.destroy();
    presentation.setPosition(320, 180);
    presentation.setRotation(0.5);

    expect(graphics.destroy).toHaveBeenCalledOnce();
    expect(graphics.setPosition).not.toHaveBeenCalled();
    expect(graphics.setRotation).not.toHaveBeenCalled();
  });
});
