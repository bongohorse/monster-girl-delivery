/**
 * PROTOTYPE rhythm of the Endless run. A wave builds pressure and ends in a calm stretch; the
 * pacing cycle in `PacingSystem` is authored against the same length, so change both together.
 */
export const PROTOTYPE_WAVE_TUNING = Object.freeze({
  distance: 5_400,
  /** Point inside the calm stretch of every wave where a customer or a dragon lantern can wait. */
  calmDistance: 5_130,
});

const { calmDistance, distance: waveDistance } = PROTOTYPE_WAVE_TUNING;
const PICKUP_TO_DROP_DISTANCE = 3_300;

/**
 * PROTOTYPE distances in logical run units for parcels. A delivery is a rare event: the first one
 * takes up the second wave, then three waves pass without any parcel.
 */
export const PROTOTYPE_DELIVERY_TUNING = Object.freeze({
  firstPickupDistance: waveDistance + calmDistance - PICKUP_TO_DROP_DISTANCE,
  pickupToDropDistance: PICKUP_TO_DROP_DISTANCE,
  routeRepeatDistance: waveDistance * 4,
  /** The run stays free of parcel hints until one is this close. */
  pickupCueLeadDistance: 1_500,
  dropCueLeadDistance: 900,
  pickupSafeBefore: 90,
  pickupSafeAfter: 60,
  dropSafeBefore: 480,
  dropSafeAfter: 160,
});
