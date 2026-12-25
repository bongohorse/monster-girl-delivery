import { PROTOTYPE_LOGICAL_FLIGHT_BOUNDS } from '../game/PrototypeFlightLayout';
import { createHazardPattern } from './HazardPattern';

/** The Missile of the Director button. It aims and flies longer than those of a run. */
export const PROTOTYPE_MISSILE_PATTERN = createHazardPattern({
  id: 'prototype-target-lock-strike',
  runLength: 600,
  profile: {
    behaviorTags: ['target-lock-strike'],
    difficultyTierRange: { minimumTierIndex: 1, maximumTierIndex: null },
    pacingIntensities: ['low', 'medium', 'high', 'peak'],
    pressureCost: 2,
    readabilityCost: 3,
    varietyFamilyId: 'target-lock-strike',
  },
  entries: [
    {
      behavior: {
        archetype: 'reactive',
        kind: 'target-lock-strike',
        lifecycle: {
          durations: {
            warningSeconds: 2.2,
            lockSeconds: 0.8,
            activeSeconds: 3.2,
          },
          warningGeometry: {
            leftOffset: -18,
            rightOffset: 18,
            topOffset: -22,
            bottomOffset: 22,
          },
        },
        minimumTargetY: PROTOTYPE_LOGICAL_FLIGHT_BOUNDS.ceilingY,
        maximumTargetY: PROTOTYPE_LOGICAL_FLIGHT_BOUNDS.floorY,
        strikeHeight: 48,
        missile: {
          launchSide: 'right',
          offscreenPadding: 48,
          trackingSpeed: 120,
          travelSpeed: 700,
        },
      },
      id: 'target-lock-strike-1',
      type: 'placeholder-barrier',
      hitbox: { left: 120, right: 184, top: 171, bottom: 219 },
    },
  ],
});
