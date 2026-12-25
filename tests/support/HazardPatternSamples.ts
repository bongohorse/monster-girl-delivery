import { createHazardPattern } from '../../src/generation/HazardPattern';
import { createPrototypeLaserBehavior } from '../../src/hazards/PrototypeLaserHazard';
import {
  createPrototypeZapperBehavior,
  createPrototypeZapperHitbox,
  PROTOTYPE_ZAPPER_LENGTHS,
  PROTOTYPE_ZAPPER_ROTATION_SPEEDS,
} from '../../src/hazards/PrototypeZapperHazard';
import { PROTOTYPE_TIMED_ZAPPER_CONFIG } from '../../src/hazards/TimedZapperLifecycle';

/** Small encounters for tests of the rules. The game never plays them. */

const LATER_TIERS = { minimumTierIndex: 1, maximumTierIndex: null };

const barrier = (id: string, left: number, right: number, top: number, bottom: number) =>
  ({ id, type: 'placeholder-barrier', hitbox: { left, right, top, bottom } }) as const;

/** Three barriers in a row. */
export const PROTOTYPE_LINE_PATTERN = createHazardPattern({
  id: 'prototype-line',
  runLength: 600,
  profile: {
    behaviorTags: ['static-barrier'],
    difficultyTierRange: { minimumTierIndex: 0, maximumTierIndex: null },
    pacingIntensities: ['medium', 'high', 'peak'],
    pressureCost: 3,
    readabilityCost: 2,
    varietyFamilyId: 'static-sequence',
  },
  entries: [
    barrier('line-1', 120, 168, 160, 208),
    barrier('line-2', 276, 324, 160, 208),
    barrier('line-3', 432, 480, 160, 208),
  ],
});

/** A gap between two barriers, with a safe coin line through it. */
export const PROTOTYPE_CORRIDOR_PATTERN = createHazardPattern({
  id: 'prototype-corridor',
  runLength: 400,
  profile: {
    behaviorTags: ['static-barrier'],
    difficultyTierRange: LATER_TIERS,
    pacingIntensities: ['medium', 'high', 'peak'],
    pressureCost: 2,
    readabilityCost: 2,
    varietyFamilyId: 'static-corridor',
  },
  entries: [
    barrier('corridor-top', 160, 208, 48, 132),
    barrier('corridor-bottom', 160, 208, 258, 342),
  ],
  collectiblePaths: [
    {
      id: 'corridor-safe-guide',
      intent: 'safe-guide',
      points: [80, 140, 184, 248, 320].map((runDistance) => ({ runDistance, y: 195 })),
    },
  ],
});

/** One barrier high, one low, with a risky coin line past both. */
export const PROTOTYPE_OFFSET_PAIR_PATTERN = createHazardPattern({
  id: 'prototype-offset-pair',
  runLength: 520,
  profile: {
    behaviorTags: ['static-barrier'],
    difficultyTierRange: LATER_TIERS,
    pacingIntensities: ['low', 'medium', 'high', 'peak'],
    pressureCost: 2,
    readabilityCost: 2,
    varietyFamilyId: 'static-sequence',
  },
  entries: [barrier('offset-high', 120, 168, 95, 167), barrier('offset-low', 330, 378, 220, 292)],
  collectiblePaths: [
    {
      id: 'offset-graze-route',
      intent: 'risk-reward',
      points: [64, 144, 250, 354, 456].map((runDistance) => ({ runDistance, y: 195 })),
    },
  ],
});

/** A barrier that drifts up and down. */
export const PROTOTYPE_VERTICAL_PATROL_PATTERN = createHazardPattern({
  id: 'prototype-vertical-patrol',
  runLength: 640,
  profile: {
    behaviorTags: ['moving-barrier'],
    difficultyTierRange: LATER_TIERS,
    pacingIntensities: ['low', 'medium', 'high', 'peak'],
    pressureCost: 1,
    readabilityCost: 2,
    varietyFamilyId: 'moving-patrol',
  },
  entries: [
    {
      ...barrier('vertical-patrol-1', 280, 328, 147, 195),
      behavior: {
        amplitudeY: 48,
        archetype: 'geometric',
        cycleDistance: 700,
        kind: 'vertical-patrol',
        phaseOffset: 0,
      },
    },
  ],
});

/** A one-shot pulse with a warning. */
export const PROTOTYPE_TIMED_PULSE_PATTERN = createHazardPattern({
  id: 'prototype-timed-pulse',
  runLength: 600,
  profile: {
    behaviorTags: ['timed-pulse'],
    difficultyTierRange: LATER_TIERS,
    pacingIntensities: ['low', 'medium', 'high', 'peak'],
    pressureCost: 1,
    readabilityCost: 3,
    varietyFamilyId: 'timed-pulse',
  },
  entries: [
    {
      ...barrier('timed-pulse-1', 120, 184, 155, 219),
      behavior: {
        archetype: 'timed',
        kind: 'pulse',
        lifecycle: {
          durations: { warningSeconds: 1.6, lockSeconds: 0.25, activeSeconds: 0.9 },
          warningGeometry: { leftOffset: -42, rightOffset: 42, topOffset: -42, bottomOffset: 42 },
        },
      },
    },
  ],
});

/** One beam across the whole screen. */
export const PROTOTYPE_LASER_PATTERN = createHazardPattern({
  ...PROTOTYPE_TIMED_PULSE_PATTERN,
  entries: [
    {
      ...barrier('timed-pulse-1', 120, 184, 183, 207),
      behavior: createPrototypeLaserBehavior('horizontal', 'screen'),
    },
  ],
});

/** A strike at the height where the courier was when it locked, without a flying missile. */
export const PROTOTYPE_TARGET_LOCK_STRIKE_PATTERN = createHazardPattern({
  id: 'prototype-target-lock-strike',
  runLength: 600,
  profile: {
    behaviorTags: ['target-lock-strike'],
    difficultyTierRange: LATER_TIERS,
    pacingIntensities: ['low', 'medium', 'high', 'peak'],
    pressureCost: 2,
    readabilityCost: 3,
    varietyFamilyId: 'target-lock-strike',
  },
  entries: [
    {
      ...barrier('target-lock-strike-1', 120, 184, 171, 219),
      behavior: {
        archetype: 'reactive',
        kind: 'target-lock-strike',
        lifecycle: {
          durations: { warningSeconds: 1.4, lockSeconds: 0.4, activeSeconds: 1 },
          warningGeometry: { leftOffset: -44, rightOffset: 44, topOffset: -34, bottomOffset: 34 },
        },
        minimumTargetY: 72,
        maximumTargetY: 222,
        strikeHeight: 48,
      },
    },
  ],
});

const ROTATING_ZAPPER = createPrototypeZapperBehavior(45, PROTOTYPE_ZAPPER_LENGTHS.short, {
  direction: 'clockwise',
  speedDegreesPerSecond: PROTOTYPE_ZAPPER_ROTATION_SPEEDS.slow,
});

/** A short Zapper that turns slowly. */
export const PROTOTYPE_ZAPPER_PATTERN = createHazardPattern({
  id: 'prototype-vertical-patrol',
  runLength: 640,
  profile: {
    behaviorTags: ['moving-barrier'],
    difficultyTierRange: { minimumTierIndex: 0, maximumTierIndex: null },
    pacingIntensities: ['low', 'medium', 'high', 'peak'],
    pressureCost: 1,
    readabilityCost: 2,
    varietyFamilyId: 'zapper',
  },
  entries: [
    {
      behavior: ROTATING_ZAPPER,
      id: 'zapper-rotating-1',
      type: 'placeholder-barrier',
      hitbox: createPrototypeZapperHitbox(280, 120, ROTATING_ZAPPER),
    },
  ],
});

const TIMED_ZAPPER = Object.freeze({
  ...createPrototypeZapperBehavior(0, PROTOTYPE_ZAPPER_LENGTHS.medium),
  timing: PROTOTYPE_TIMED_ZAPPER_CONFIG,
});

/** A Zapper that switches off and on again. */
export const PROTOTYPE_TIMED_ZAPPER_PATTERN = createHazardPattern({
  id: 'prototype-zapper-timed',
  runLength: 640,
  profile: {
    behaviorTags: ['timed-pulse'],
    difficultyTierRange: LATER_TIERS,
    pacingIntensities: ['low', 'medium', 'high', 'peak'],
    pressureCost: 1,
    readabilityCost: 3,
    varietyFamilyId: 'zapper',
  },
  entries: [
    {
      behavior: TIMED_ZAPPER,
      id: 'zapper-timed-1',
      type: 'placeholder-barrier',
      hitbox: createPrototypeZapperHitbox(280, 195, TIMED_ZAPPER),
    },
  ],
});

export const PROTOTYPE_HAZARD_PATTERN_FIXTURES = Object.freeze([
  PROTOTYPE_LINE_PATTERN,
  PROTOTYPE_CORRIDOR_PATTERN,
  PROTOTYPE_OFFSET_PAIR_PATTERN,
]);

/** The static three plus one of each other kind of hazard. */
export const PROTOTYPE_M4_HAZARD_PATTERN_FIXTURES = Object.freeze([
  ...PROTOTYPE_HAZARD_PATTERN_FIXTURES,
  PROTOTYPE_VERTICAL_PATROL_PATTERN,
  PROTOTYPE_TIMED_PULSE_PATTERN,
  PROTOTYPE_TARGET_LOCK_STRIKE_PATTERN,
]);
