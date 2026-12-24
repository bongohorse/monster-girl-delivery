import { describe, expect, it } from 'vitest';
import { PROTOTYPE_DELIVERY_TUNING } from '../../src/config/DeliveryTuning';
import { FirstDeliveryPresentation } from '../../src/entities/FirstDeliveryPresentation';
import { customerTextureKey } from '../../src/entities/PixelSprites';
import { createFirstDeliveryRoute } from '../../src/generation/FirstDeliveryRoute';
import type { ParcelDeliveryRoute, ParcelDeliveryRunState } from '../../src/systems/ParcelDelivery';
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
    delivery: Readonly<ParcelDeliveryRunState> | undefined,
    runDistance: number,
    courierScreenY?: number,
  ) =>
    presentation.render(
      activeRoute,
      delivery,
      runDistance,
      PLAYER_X,
      WIDTH,
      { offsetY: 0, scaleY: 1 },
      courierScreenY,
    );
  return { ...display, presentation, render };
};

describe('delivery presentation', () => {
  it('sends the next customer in the queue after a missed handoff', () => {
    const { render, shown } = createPresentation();
    render(route, carrying, DROP - 20, 200);
    render(nextRoute, { ...carrying, phase: 'missed' }, DROP + 80, 200);
    render(
      nextRoute,
      { ...carrying, routeId: nextRoute.id },
      nextRoute.recipient.runDistance - 300,
    );
    expect(shown(customerTextureKey(1))).toHaveLength(1);
  });

  it('shows the waiting parcel at its contact point and removes it once aboard', () => {
    const { render, shown } = createPresentation();
    render(route, undefined, PICKUP - 200);
    const parcel = shown('mgd-parcel')[0];
    expect(parcel?.x).toBeCloseTo(PLAYER_X + 200);
    expect(Math.abs((parcel?.y ?? 0) - route.pickup.y)).toBeLessThanOrEqual(3);

    render(route, carrying, PICKUP, 210);
    // The one remaining parcel now hangs below the courier.
    expect(shown('mgd-parcel')).toHaveLength(1);
    expect(shown('mgd-parcel')[0]?.y).toBeGreaterThan(210);
    expect(shown('mgd-parcel')[0]?.x).toBeLessThan(PLAYER_X);
  });

  it('announces the customer at the screen edge only within the cue lead distance', () => {
    const { render, shown } = createPresentation();
    const customer = customerTextureKey(0);
    render(route, carrying, DROP - LEAD - 1, 200);
    expect(shown(customer)).toHaveLength(0);

    render(route, carrying, DROP - LEAD, 200);
    expect(shown(customer)).toHaveLength(1);
    expect(shown(customer)[0]?.x).toBeLessThan(WIDTH);
    expect(shown(customer)[0]?.y).toBe(route.recipient.y);
  });

  it('shows the waiting customer at the drop and replaces the edge cue', () => {
    const { render, shown } = createPresentation();
    render(route, carrying, DROP - 300, 200);
    const customers = shown(customerTextureKey(0));
    expect(customers).toHaveLength(1);
    expect(customers[0]?.x).toBeCloseTo(PLAYER_X + 300);
  });

  it('keeps a happy customer on stage after the next route is planned', () => {
    const { render, shown } = createPresentation();
    render(route, carrying, DROP - 20, 200);
    render(nextRoute, { ...carrying, phase: 'delivered', completedCount: 1 }, DROP + 10, 200);

    expect(shown(customerTextureKey(0))).toHaveLength(1);
    expect(shown('mgd-heart')).toHaveLength(1);
    expect(shown('mgd-parcel')).toHaveLength(0);
  });

  it('shows no heart when the parcel was not handed over', () => {
    const { render, shown } = createPresentation();
    render(route, carrying, DROP - 20, 200);
    render(nextRoute, { ...carrying, phase: 'missed' }, DROP + 80, 200);

    const [customer] = shown(customerTextureKey(0));
    expect(customer?.alpha).toBeLessThan(1);
    expect(shown('mgd-heart')).toHaveLength(0);
  });

  it('starts again with the first customer after a retry', () => {
    const { render, shown } = createPresentation();
    render(route, carrying, DROP - 20, 200);
    render(nextRoute, { ...carrying, phase: 'delivered', completedCount: 1 }, DROP + 10, 200);
    render(route, undefined, 0);
    expect(shown(customerTextureKey(0))).toHaveLength(0);
    render(route, carrying, DROP - 300, 200);
    expect(shown(customerTextureKey(0))).toHaveLength(1);
  });
});
