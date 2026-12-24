import { describe, expect, it } from 'vitest';
import { PROTOTYPE_DELIVERY_TUNING } from '../../src/config/DeliveryTuning';
import {
  createFirstDeliveryRoute,
  FIRST_DELIVERY_PROTECTED_INTERVAL,
  FIRST_DELIVERY_PROTECTED_INTERVALS,
} from '../../src/generation/FirstDeliveryRoute';

describe('spaced parcel routes', () => {
  it('keeps the first handoff and spaces later pickups by a full route interval', () => {
    const bounds = { ceilingY: 28, floorY: 362 };
    const first = createFirstDeliveryRoute(bounds);
    const second = createFirstDeliveryRoute(bounds, 1);
    expect(first).toMatchObject({
      id: 'first-delivery',
      pickup: { runDistance: 1_500 },
      recipient: { runDistance: 4_800 },
    });
    expect(second.id).not.toBe(first.id);
    expect(second.pickup.runDistance).toBe(6_900);
    expect(second.recipient.runDistance).toBe(10_200);
    expect(second.recipient.runDistance - second.pickup.runDistance).toBe(3_300);
    expect(FIRST_DELIVERY_PROTECTED_INTERVAL.repeatDistance).toBe(
      second.pickup.runDistance - first.pickup.runDistance,
    );
    expect(FIRST_DELIVERY_PROTECTED_INTERVALS).toMatchObject([
      { start: 1_410, end: 1_560 },
      { start: 4_320, end: 4_960 },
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
