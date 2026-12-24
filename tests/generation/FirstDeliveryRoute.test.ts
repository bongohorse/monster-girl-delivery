import { describe, expect, it } from 'vitest';
import { PROTOTYPE_DELIVERY_TUNING } from '../../src/config/DeliveryTuning';
import {
  createFirstDeliveryRoute,
  FIRST_DELIVERY_PROTECTED_INTERVAL,
  FIRST_DELIVERY_PROTECTED_INTERVALS,
} from '../../src/generation/FirstDeliveryRoute';

describe('spaced parcel routes', () => {
  it('keeps the first wave free of parcels and lets three waves pass between deliveries', () => {
    const bounds = { ceilingY: 28, floorY: 362 };
    const first = createFirstDeliveryRoute(bounds);
    const second = createFirstDeliveryRoute(bounds, 1);
    expect(first).toMatchObject({
      id: 'first-delivery',
      pickup: { runDistance: 7_230 },
      recipient: { runDistance: 10_530 },
    });
    expect(second.id).not.toBe(first.id);
    expect(second.pickup.runDistance).toBe(28_830);
    expect(second.recipient.runDistance).toBe(32_130);
    expect(second.recipient.runDistance - second.pickup.runDistance).toBe(3_300);
    expect(FIRST_DELIVERY_PROTECTED_INTERVAL.repeatDistance).toBe(
      second.pickup.runDistance - first.pickup.runDistance,
    );
    expect(FIRST_DELIVERY_PROTECTED_INTERVALS).toMatchObject([
      { start: 7_140, end: 7_290 },
      { start: 10_050, end: 10_690 },
    ]);
  });

  it('hands over the parcel before the next one appears', () => {
    const { firstPickupDistance, pickupToDropDistance, routeRepeatDistance } =
      PROTOTYPE_DELIVERY_TUNING;
    expect(pickupToDropDistance).toBeLessThan(routeRepeatDistance);
    expect(routeRepeatDistance - pickupToDropDistance).toBeGreaterThan(
      PROTOTYPE_DELIVERY_TUNING.dropSafeAfter + PROTOTYPE_DELIVERY_TUNING.pickupSafeBefore,
    );
    expect(firstPickupDistance).toBeGreaterThan(0);
  });
});
