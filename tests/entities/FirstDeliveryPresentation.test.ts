import { describe, expect, it } from 'vitest';
import { PROTOTYPE_DELIVERY_TUNING } from '../../src/config/DeliveryTuning';
import { FirstDeliveryPresentation } from '../../src/entities/FirstDeliveryPresentation';
import { residentFrame } from '../../src/entities/GameArt';
import { createFirstDeliveryRoute } from '../../src/generation/FirstDeliveryRoute';
import {
  createParcelDeliveryRunState,
  type ParcelDeliveryRoute,
  type ParcelDeliveryRunState,
} from '../../src/systems/ParcelDelivery';
import { createDisplayScene } from '../support/DisplayObjectFake';

const route: Readonly<ParcelDeliveryRoute> = createFirstDeliveryRoute({
  ceilingY: 28,
  floorY: 362,
});

const PICKUP = route.pickup.runDistance;
const DROP = route.recipient.runDistance;
const LEAD = PROTOTYPE_DELIVERY_TUNING.dropCueLeadDistance;

const carrying: Readonly<ParcelDeliveryRunState> = {
  phase: 'carrying',
  completedCount: 0,
  routeId: route.id,
};

const nextRoute: Readonly<ParcelDeliveryRoute> = {
  ...route,
  customerIndex: 1,
  id: 'delivery-2',
  pickup: { ...route.pickup, runDistance: DROP + 2_000 },
  recipient: { ...route.recipient, runDistance: DROP + 5_000 },
};
const PLAYER_X = 160;
const WIDTH = 640;

const createPresentation = () => {
  const display = createDisplayScene();
  const presentation = new FirstDeliveryPresentation(display.scene);
  const render = (
    activeRoute: Readonly<ParcelDeliveryRoute>,
    delivery: Readonly<ParcelDeliveryRunState>,
    runDistance: number,
  ) => presentation.render(activeRoute, delivery, runDistance, PLAYER_X, WIDTH, 0);
  return { ...display, presentation, render };
};

describe('delivery presentation', () => {
  it('sends the next customer in the queue after a missed handoff', () => {
    const { render, shown } = createPresentation();
    render(route, carrying, DROP - 20);
    render(nextRoute, { ...carrying, phase: 'missed' }, DROP + 80);
    render(
      nextRoute,
      { ...carrying, routeId: nextRoute.id },
      nextRoute.recipient.runDistance - 300,
    );
    expect(shown(residentFrame(1, 'wave'))).toHaveLength(1);
  });

  it('shows the waiting parcel at its contact point and removes it once aboard', () => {
    const { render, shown } = createPresentation();
    render(route, createParcelDeliveryRunState(), PICKUP - 200);
    const parcel = shown('parcel')[0];
    expect(parcel?.x).toBeCloseTo(PLAYER_X + 200);
    expect(Math.abs((parcel?.y ?? 0) - route.pickup.y)).toBeLessThanOrEqual(4);

    // From here on the courier holds it herself.
    render(route, carrying, PICKUP);
    expect(shown('parcel')).toHaveLength(0);
  });

  it('announces the customer at the screen edge only within the cue lead distance', () => {
    const { render, shown } = createPresentation();
    const customer = residentFrame(0, 'wave');
    render(route, carrying, DROP - LEAD - 1);
    expect(shown(customer)).toHaveLength(0);

    render(route, carrying, DROP - LEAD);
    expect(shown(customer)).toHaveLength(1);
    expect(shown(customer)[0]?.x).toBeLessThan(WIDTH);
    expect(shown(customer)[0]?.y).toBe(route.recipient.y);
  });

  it('shows the waiting customer at the drop and replaces the edge cue', () => {
    const { render, shown } = createPresentation();
    render(route, carrying, DROP - 300);
    const customers = shown(residentFrame(0, 'wave'));
    expect(customers).toHaveLength(1);
    expect(customers[0]?.x).toBeCloseTo(PLAYER_X + 300);
  });

  it('keeps a happy customer on stage after the next route is planned', () => {
    const { render, shown } = createPresentation();
    render(route, carrying, DROP - 20);
    render(nextRoute, { ...carrying, phase: 'delivered', completedCount: 1 }, DROP + 10);

    expect(shown(residentFrame(0, 'happy'))).toHaveLength(1);
    expect(shown('heart')).toHaveLength(1);
    expect(shown('parcel')).toHaveLength(0);
  });

  it('keeps the customer happy when the same frame already waits for the next parcel', () => {
    const { render, shown } = createPresentation();
    render(route, carrying, DROP - 20);
    render(nextRoute, { phase: 'available', completedCount: 1, routeId: null }, DROP + 10);

    expect(shown(residentFrame(0, 'happy'))).toHaveLength(1);
    expect(shown(residentFrame(0, 'sad'))).toHaveLength(0);
  });

  it('shows no heart when the parcel was not handed over', () => {
    const { render, shown } = createPresentation();
    render(route, carrying, DROP - 20);
    render(nextRoute, { ...carrying, phase: 'missed' }, DROP + 80);

    expect(shown(residentFrame(0, 'sad'))).toHaveLength(1);
    expect(shown('heart')).toHaveLength(0);
  });

  it('starts again with the first customer after a retry', () => {
    const { render, shown } = createPresentation();
    render(route, carrying, DROP - 20);
    render(nextRoute, { ...carrying, phase: 'delivered', completedCount: 1 }, DROP + 10);
    render(route, createParcelDeliveryRunState(), 0);
    expect(shown(residentFrame(0, 'wave'))).toHaveLength(0);
    render(route, carrying, DROP - 300);
    expect(shown(residentFrame(0, 'wave'))).toHaveLength(1);
  });
});
