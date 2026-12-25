import { describe, expect, it } from 'vitest';
import {
  type CourierMotion,
  PrototypePlayerPresentation,
  resolveStrideRate,
} from '../../src/entities/PrototypePlayerPresentation';
import { PROTOTYPE_LOGICAL_FLIGHT_BOUNDS } from '../../src/game/PrototypeFlightLayout';
import { createDisplayScene } from '../support/DisplayObjectFake';

const { ceilingY, floorY } = PROTOTYPE_LOGICAL_FLIGHT_BOUNDS;
const FRAME = 1 / 60;

const createCourier = () => {
  const display = createDisplayScene();
  const courier = new PrototypePlayerPresentation(display.scene, 120, 240);
  const container = display.objects.find(({ kind }) => kind === 'container');
  if (!container) throw new Error('The courier is one container.');
  const animate = (seconds: number, motion: Partial<CourierMotion> = {}): void => {
    for (let elapsed = 0; elapsed < seconds; elapsed += FRAME) {
      courier.animate({
        bounds: PROTOTYPE_LOGICAL_FLIGHT_BOUNDS,
        carrying: false,
        deliveries: 0,
        elapsedSeconds: FRAME,
        positionY: floorY,
        riding: false,
        scrollSpeed: 320,
        thrusting: false,
        velocityY: 0,
        ...motion,
      });
    }
    courier.setRotation(0);
  };
  const flameAlpha = () =>
    display.objects.find(({ texture }) => texture.startsWith('flame-'))?.alpha ?? Number.NaN;
  const pose = () =>
    display.objects
      .filter(({ texture }) => texture.startsWith('courier-'))
      .map(({ rotation, x, y }) => [rotation, x, y]);
  return { ...display, animate, container, courier, flameAlpha, pose };
};

describe('courier presentation', () => {
  it('follows the authoritative position and the tumble of a lost run', () => {
    const { container, courier } = createCourier();
    courier.setPosition(330, 170);
    courier.setRotation(1.2);
    expect(container).toMatchObject({ rotation: 1.2, x: 330, y: 170 });
    expect(() => courier.setRotation(Number.NaN)).toThrow(RangeError);
  });

  it('runs on the street and leaves footfalls to listen to', () => {
    const { animate, courier, pose } = createCourier();
    animate(0.1);
    const first = pose();
    animate(0.1);
    expect(pose()).not.toEqual(first);
    animate(0.8);
    expect(courier.isGrounded()).toBe(true);
    // Two footfalls per stride.
    expect(courier.getStepCount()).toBeCloseTo(resolveStrideRate(320) * 2, -1);
  });

  it('strides faster in a faster world, up to a readable limit', () => {
    expect(resolveStrideRate(600)).toBeGreaterThan(resolveStrideRate(300));
    expect(resolveStrideRate(5_000)).toBe(resolveStrideRate(9_000));
  });

  it('lights the pack only while thrust is held', () => {
    const { animate, courier, flameAlpha } = createCourier();
    animate(0.3);
    expect(flameAlpha()).toBeCloseTo(0);
    animate(0.3, { positionY: 200, thrusting: true, velocityY: -300 });
    expect(courier.isGrounded()).toBe(false);
    expect(flameAlpha()).toBeCloseTo(1);
    animate(0.8, { positionY: 200, velocityY: 200 });
    expect(flameAlpha()).toBeLessThan(0.05);
  });

  it('leans up while climbing and down while falling', () => {
    const { animate, container } = createCourier();
    animate(0.5, { positionY: 200, thrusting: true, velocityY: -450 });
    expect(container.rotation).toBeLessThan(-0.1);
    animate(0.5, { positionY: 200, velocityY: 450 });
    expect(container.rotation).toBeGreaterThan(0.1);
  });

  it('does not run along the ceiling', () => {
    const { animate, courier } = createCourier();
    animate(0.5, { positionY: ceilingY, thrusting: true });
    expect(courier.isGrounded()).toBe(false);
  });

  it('sits in the saddle, even close to the street', () => {
    const { animate, courier, pose } = createCourier();
    animate(0.5);
    const running = pose();
    animate(0.6, { riding: true });
    expect(courier.isGrounded()).toBe(false);
    expect(pose()).not.toEqual(running);
  });

  it('holds a parcel in front of her and loses it when she is hit', () => {
    const { animate, courier, shown } = createCourier();
    animate(0.3);
    expect(shown('parcel')).toHaveLength(0);

    for (const motion of [{}, { positionY: 200, velocityY: 300 }, { riding: true }]) {
      animate(0.5, { ...motion, carrying: true });
      const [parcel] = shown('parcel');
      // Ahead of her body and well above the soles, which touch the street 26 units below.
      expect(parcel?.x).toBeGreaterThan(14);
      expect(parcel?.y).toBeLessThan(12);
    }

    // The tossed parcel is drawn by the crash from here on.
    courier.animateHit(0.5);
    expect(shown('parcel')).toHaveLength(0);
    courier.reset();
    expect(shown('parcel')).toHaveLength(0);
  });

  it('gives the parcel away with the handover', () => {
    const { animate, shown } = createCourier();
    animate(0.4, { carrying: true });
    animate(FRAME, { deliveries: 1 });
    expect(shown('parcel')).toHaveLength(0);
  });

  it('freezes with the run and starts a retry from a clean pose', () => {
    const { animate, courier, pose } = createCourier();
    const start = pose();
    animate(0.4, { positionY: 200, thrusting: true, velocityY: -300 });
    const flying = pose();
    courier.animate({
      bounds: PROTOTYPE_LOGICAL_FLIGHT_BOUNDS,
      carrying: false,
      deliveries: 0,
      elapsedSeconds: 0,
      positionY: floorY,
      riding: false,
      scrollSpeed: 320,
      thrusting: false,
      velocityY: 0,
    });
    expect(pose()).toEqual(flying);
    courier.animateHit(0.3);
    expect(courier.isGrounded()).toBe(false);
    courier.reset();
    expect(courier.isGrounded()).toBe(true);
    expect(pose()).toHaveLength(start.length);
  });

  it('flickers while hits are ignored and becomes solid again', () => {
    const { animate, container, courier } = createCourier();
    const seen = new Set<number>();
    for (let frame = 0; frame < 30; frame += 1) {
      animate(FRAME);
      courier.setGuarded(true);
      seen.add(container.alpha);
    }
    expect(seen.size).toBe(2);
    courier.setGuarded(false);
    expect(container.alpha).toBe(1);
  });
});
