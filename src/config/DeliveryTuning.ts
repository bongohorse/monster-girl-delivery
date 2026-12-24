/**
 * Prototype distances in logical run units for the Endless delivery wave.
 *
 * One route interval is one wave: pressure, pickup, more pressure, then a calm handoff. The pacing
 * cycle in `PacingSystem` is authored against the same interval, so the breather always lands on
 * the handoff approach instead of drifting across the run. Change both together.
 */
export const PROTOTYPE_DELIVERY_TUNING = Object.freeze({
  firstPickupDistance: 1_500,
  pickupToDropDistance: 3_300,
  routeRepeatDistance: 5_400,
  dropCueLeadDistance: 900,
  pickupSafeBefore: 90,
  pickupSafeAfter: 60,
  dropSafeBefore: 480,
  dropSafeAfter: 120,
});
