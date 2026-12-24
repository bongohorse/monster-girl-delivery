import { PROTOTYPE_LOGICAL_FLIGHT_BOUNDS } from '../game/PrototypeFlightLayout';
import { createPrototypeLaserBehavior } from '../hazards/PrototypeLaserHazard';
import {
  createPrototypeZapperBehavior,
  createPrototypeZapperHitbox,
  PROTOTYPE_ZAPPER_LENGTHS,
  PROTOTYPE_ZAPPER_ROTATION_SPEEDS,
} from '../hazards/PrototypeZapperHazard';
import { PROTOTYPE_TIMED_ZAPPER_CONFIG } from '../hazards/TimedZapperLifecycle';
import type { PacingIntensity } from '../pacing/PacingSystem';
import {
  createBitmapCollectiblePaths,
  createUniformPolylineCollectiblePath,
} from './CollectibleFormationGenerator';
import type { EncounterBehaviorTag } from './EncounterProfile';
import {
  type CollectiblePathIntent,
  type CollectiblePathPoint,
  createHazardPattern,
  type HazardPattern,
  type HazardPatternEntryDefinition,
} from './HazardPattern';

/**
 * PROTOTYPE live vocabulary for the Endless run.
 *
 * Authoring rules, because the earlier catalog broke all three:
 * - the floor (player body 338–386) and the ceiling (4–52) are ordinary lanes and must be attacked;
 *   otherwise releasing the screen forever is the best strategy in the game;
 * - every segment asks for a decision, so run lengths stay close to the hazards they contain;
 * - coins trace the intended arc; the riskier line beside a hazard carries a gem in its middle;
 * - coin shapes are the breather of a wave: one easy hazard, then a picture made of coins.
 */

const COIN_SPACING = 40;
const SHAPE_CELL = 28;
const { short, medium } = PROTOTYPE_ZAPPER_LENGTHS;
const RELAXED: ReadonlyArray<PacingIntensity> = Object.freeze(['low', 'medium']);
const STEADY: ReadonlyArray<PacingIntensity> = Object.freeze(['low', 'medium', 'high']);
const PRESSURE: ReadonlyArray<PacingIntensity> = Object.freeze(['medium', 'high', 'peak']);
const CLIMAX: ReadonlyArray<PacingIntensity> = Object.freeze(['high', 'peak']);

type RoutePoint = readonly [runDistance: number, y: number];

const zapper = (
  id: string,
  centerX: number,
  centerY: number,
  angleDegrees: number,
  length: number,
  options: Readonly<{
    rotation?: keyof typeof PROTOTYPE_ZAPPER_ROTATION_SPEEDS;
    timed?: boolean;
  }> = {},
): HazardPatternEntryDefinition => {
  const behavior = Object.freeze({
    ...createPrototypeZapperBehavior(
      angleDegrees,
      length,
      options.rotation === undefined
        ? undefined
        : {
            direction: 'clockwise',
            speedDegreesPerSecond: PROTOTYPE_ZAPPER_ROTATION_SPEEDS[options.rotation],
          },
    ),
    ...(options.timed ? { timing: PROTOTYPE_TIMED_ZAPPER_CONFIG } : {}),
  });
  return {
    behavior,
    id,
    type: 'placeholder-barrier',
    hitbox: createPrototypeZapperHitbox(centerX, centerY, behavior),
  };
};

const spike = (id: string, centerX: number, centerY: number): HazardPatternEntryDefinition => ({
  behavior: { archetype: 'geometric', kind: 'static' },
  id,
  type: 'molten-spike',
  hitbox: { left: centerX - 24, right: centerX + 24, top: centerY - 24, bottom: centerY + 24 },
});

const laser = (id: string, centerY: number): HazardPatternEntryDefinition => ({
  behavior: createPrototypeLaserBehavior('horizontal', 'screen'),
  id,
  type: 'placeholder-barrier',
  hitbox: { left: 120, right: 184, top: centerY - 12, bottom: centerY + 12 },
});

/**
 * Shorter than the Director baseline so one missile fits inside a delivery wave. Warning plus lock
 * still give 1.7 seconds, and flight covers wide tablets before the next handoff approach.
 */
const missile = (id: string): HazardPatternEntryDefinition => ({
  behavior: {
    archetype: 'reactive',
    kind: 'target-lock-strike',
    lifecycle: {
      durations: { warningSeconds: 1.2, lockSeconds: 0.5, activeSeconds: 1.9 },
      warningGeometry: { leftOffset: -18, rightOffset: 18, topOffset: -22, bottomOffset: 22 },
    },
    minimumTargetY: PROTOTYPE_LOGICAL_FLIGHT_BOUNDS.ceilingY,
    maximumTargetY: PROTOTYPE_LOGICAL_FLIGHT_BOUNDS.floorY,
    strikeHeight: 44,
    missile: { launchSide: 'right', offscreenPadding: 48, trackingSpeed: 190, travelSpeed: 780 },
  },
  id,
  type: 'placeholder-barrier',
  hitbox: { left: 120, right: 184, top: 173, bottom: 217 },
});

const coins = (id: string, intent: CollectiblePathIntent, route: ReadonlyArray<RoutePoint>) =>
  createUniformPolylineCollectiblePath({
    id,
    intent,
    spacing: COIN_SPACING,
    controlPoints: route.map(
      ([runDistance, y]): Readonly<CollectiblePathPoint> => Object.freeze({ runDistance, y }),
    ),
  });

interface SegmentDefinition {
  readonly entries: ReadonlyArray<HazardPatternEntryDefinition>;
  readonly id: string;
  readonly minimumTier: number;
  readonly pacing: ReadonlyArray<PacingIntensity>;
  readonly pressure: number;
  readonly readability: number;
  readonly risk?: ReadonlyArray<RoutePoint>;
  readonly route?: ReadonlyArray<RoutePoint>;
  readonly runLength: number;
  readonly tags: ReadonlyArray<EncounterBehaviorTag>;
}

const segment = (definition: Readonly<SegmentDefinition>): Readonly<HazardPattern> =>
  createHazardPattern({
    id: `endless-${definition.id}`,
    runLength: definition.runLength,
    profile: {
      behaviorTags: definition.tags,
      difficultyTierRange: { minimumTierIndex: definition.minimumTier, maximumTierIndex: null },
      pacingIntensities: definition.pacing,
      pressureCost: definition.pressure,
      readabilityCost: definition.readability,
      varietyFamilyId: `endless-${definition.id}`,
    },
    entries: definition.entries,
    collectiblePaths: [
      ...(definition.route ? [coins('route', 'safe-guide', definition.route)] : []),
      ...(definition.risk ? [coins('risk', 'risk-reward', definition.risk)] : []),
    ],
  });

/** A coin picture behind a single easy hazard. `#` is a coin; rows run from top to bottom. */
const coinShape = (
  id: string,
  entry: HazardPatternEntryDefinition,
  bitmap: ReadonlyArray<string>,
): Readonly<HazardPattern> => {
  const originRunDistance = 190;
  const { ceilingY, floorY } = PROTOTYPE_LOGICAL_FLIGHT_BOUNDS;
  const width = ((bitmap[0]?.length ?? 1) - 1) * SHAPE_CELL;
  return createHazardPattern({
    id: `endless-coins-${id}`,
    runLength: originRunDistance + width + 40,
    profile: {
      behaviorTags: ['static-barrier'],
      difficultyTierRange: { minimumTierIndex: 0, maximumTierIndex: null },
      pacingIntensities: RELAXED,
      pressureCost: 1,
      readabilityCost: 1,
      varietyFamilyId: 'endless-coins',
    },
    entries: [entry],
    collectiblePaths: createBitmapCollectiblePaths({
      id,
      intent: 'safe-guide',
      bitmap,
      cellSpacingX: SHAPE_CELL,
      cellSpacingY: SHAPE_CELL,
      originRunDistance,
      originY: (ceilingY + floorY - (bitmap.length - 1) * SHAPE_CELL) / 2,
    }),
  });
};

const COIN_SHAPE_SEGMENTS: ReadonlyArray<Readonly<HazardPattern>> = [
  coinShape('heart', spike('high', 70, 66), [
    '.##...##.',
    '####.####',
    '#########',
    '#########',
    '.#######.',
    '..#####..',
    '...###...',
  ]),
  coinShape('arrow', spike('low', 70, 336), [
    '......##...',
    '......###..',
    '##########.',
    '###########',
    '##########.',
    '......###..',
    '......##...',
  ]),
  coinShape('paw', spike('high', 70, 66), [
    '...##.##...',
    '...##.##...',
    '##.......##',
    '##.#####.##',
    '..#######..',
    '..#######..',
    '...##.##...',
  ]),
  coinShape('initials', spike('low', 70, 336), [
    '##...##..####..####.',
    '###.###.##.....##.##',
    '#######.##.###.##.##',
    '##.#.##.##..##.##.##',
    '##...##..####..####.',
  ]),
  coinShape('waves', spike('high', 70, 66), [
    '.##.....##.....',
    '####...####...#',
    '##.##.##.##.###',
    '#...###...####.',
    '....##.....##..',
  ]),
];

export const ENDLESS_ENCOUNTER_SEGMENTS: ReadonlyArray<Readonly<HazardPattern>> = Object.freeze([
  // One clear question each: over, under, or around.
  segment({
    id: 'floor-gate',
    minimumTier: 0,
    pacing: RELAXED,
    pressure: 1,
    readability: 1,
    tags: ['static-barrier'],
    runLength: 440,
    entries: [zapper('floor', 230, 292, 90, medium)],
    route: [
      [40, 250],
      [170, 130],
      [290, 130],
      [410, 230],
    ],
  }),
  segment({
    id: 'ceiling-gate',
    minimumTier: 0,
    pacing: RELAXED,
    pressure: 1,
    readability: 1,
    tags: ['static-barrier'],
    runLength: 440,
    entries: [zapper('ceiling', 230, 98, 90, medium)],
    route: [
      [40, 160],
      [170, 270],
      [290, 270],
      [410, 180],
    ],
  }),
  segment({
    id: 'center-bar',
    minimumTier: 0,
    pacing: RELAXED,
    pressure: 1,
    readability: 1,
    tags: ['static-barrier'],
    runLength: 460,
    entries: [zapper('center', 230, 205, 0, medium)],
    route: [
      [60, 130],
      [400, 130],
    ],
    risk: [
      [150, 282],
      [310, 282],
    ],
  }),
  segment({
    id: 'spike-floor-hop',
    minimumTier: 0,
    pacing: STEADY,
    pressure: 1,
    readability: 1,
    tags: ['static-barrier'],
    runLength: 520,
    entries: [spike('first', 150, 340), spike('second', 390, 336)],
    route: [
      [40, 270],
      [150, 220],
      [270, 270],
      [390, 220],
      [490, 260],
    ],
    risk: [
      [230, 314],
      [310, 314],
    ],
  }),
  segment({
    id: 'spike-ceiling-floor',
    minimumTier: 0,
    pacing: STEADY,
    pressure: 1,
    readability: 1,
    tags: ['static-barrier'],
    runLength: 520,
    entries: [spike('high', 150, 66), spike('low', 390, 332)],
    route: [
      [40, 210],
      [150, 210],
      [390, 170],
      [490, 170],
    ],
    risk: [
      [230, 76],
      [310, 76],
    ],
  }),

  // Two linked decisions: the flight arc matters, not only the lane.
  segment({
    id: 'slalom-over-under',
    minimumTier: 0,
    pacing: STEADY,
    pressure: 2,
    readability: 2,
    tags: ['static-barrier'],
    runLength: 620,
    entries: [zapper('floor', 150, 306, 90, medium), zapper('ceiling', 450, 84, 90, medium)],
    route: [
      [30, 200],
      [130, 130],
      [190, 130],
      [390, 270],
      [510, 270],
      [590, 220],
    ],
    risk: [
      [260, 76],
      [340, 76],
    ],
  }),
  segment({
    id: 'slalom-under-over',
    minimumTier: 0,
    pacing: STEADY,
    pressure: 2,
    readability: 2,
    tags: ['static-barrier'],
    runLength: 620,
    entries: [zapper('ceiling', 150, 84, 90, medium), zapper('floor', 450, 306, 90, medium)],
    route: [
      [30, 200],
      [110, 260],
      [190, 260],
      [390, 130],
      [510, 130],
      [590, 180],
    ],
    risk: [
      [260, 314],
      [340, 314],
    ],
  }),
  segment({
    id: 'twin-gate',
    minimumTier: 0,
    pacing: PRESSURE,
    pressure: 2,
    readability: 2,
    tags: ['static-barrier'],
    runLength: 440,
    entries: [zapper('top', 230, 50, 90, short), zapper('bottom', 230, 332, 90, short)],
    route: [
      [70, 190],
      [390, 190],
    ],
  }),
  segment({
    id: 'floor-lane-ceiling-lane',
    minimumTier: 0,
    pacing: PRESSURE,
    pressure: 2,
    readability: 2,
    tags: ['static-barrier'],
    runLength: 600,
    entries: [zapper('floor-bar', 160, 342, 0, medium), zapper('ceiling-bar', 440, 58, 0, medium)],
    route: [
      [40, 270],
      [250, 270],
      [360, 140],
      [560, 140],
    ],
  }),
  segment({
    id: 'diagonal-ramp',
    minimumTier: 0,
    pacing: PRESSURE,
    pressure: 2,
    readability: 2,
    tags: ['static-barrier'],
    runLength: 520,
    entries: [zapper('ramp', 240, 296, -45, medium)],
    route: [
      [40, 240],
      [160, 160],
      [330, 150],
      [480, 230],
    ],
    risk: [
      [390, 314],
      [470, 314],
    ],
  }),
  segment({
    id: 'spinner-low',
    minimumTier: 0,
    pacing: PRESSURE,
    pressure: 2,
    readability: 2,
    tags: ['moving-barrier'],
    runLength: 480,
    entries: [zapper('spinner', 240, 290, 0, short, { rotation: 'medium' })],
    route: [
      [70, 170],
      [410, 170],
    ],
  }),
  segment({
    id: 'spinner-high',
    minimumTier: 0,
    pacing: PRESSURE,
    pressure: 2,
    readability: 2,
    tags: ['moving-barrier'],
    runLength: 480,
    entries: [zapper('spinner', 240, 100, 0, short, { rotation: 'medium' })],
    route: [
      [70, 235],
      [410, 235],
    ],
    risk: [
      [200, 314],
      [280, 314],
    ],
  }),

  // Wave climax: combinations, telegraphs and pursuit.
  segment({
    id: 'needle-eye',
    minimumTier: 1,
    pacing: CLIMAX,
    pressure: 3,
    readability: 3,
    tags: ['static-barrier'],
    runLength: 460,
    entries: [zapper('top', 230, 82, 90, medium), zapper('bottom', 230, 336, 90, short)],
    route: [
      [70, 224],
      [390, 224],
    ],
  }),
  segment({
    id: 'spike-river',
    minimumTier: 1,
    pacing: CLIMAX,
    pressure: 3,
    readability: 3,
    tags: ['static-barrier'],
    runLength: 660,
    entries: [spike('low', 120, 334), spike('middle', 320, 230), spike('high', 520, 70)],
    route: [
      [40, 220],
      [120, 210],
      [250, 130],
      [390, 130],
      [470, 200],
      [620, 220],
    ],
  }),
  segment({
    id: 'laser-floor',
    minimumTier: 1,
    pacing: PRESSURE,
    pressure: 2,
    readability: 3,
    tags: ['timed-pulse'],
    runLength: 480,
    entries: [laser('floor-laser', 336)],
    route: [
      [40, 180],
      [440, 180],
    ],
  }),
  segment({
    id: 'laser-ceiling',
    minimumTier: 1,
    pacing: PRESSURE,
    pressure: 2,
    readability: 3,
    tags: ['timed-pulse'],
    runLength: 480,
    entries: [laser('ceiling-laser', 58)],
    route: [
      [40, 230],
      [440, 230],
    ],
  }),
  segment({
    id: 'laser-floor-spike',
    minimumTier: 2,
    pacing: CLIMAX,
    pressure: 3,
    readability: 3,
    tags: ['timed-pulse', 'static-barrier'],
    runLength: 600,
    entries: [laser('floor-laser', 336), spike('spike', 460, 150)],
    route: [
      [280, 240],
      [560, 250],
    ],
  }),
  segment({
    id: 'laser-frame',
    minimumTier: 2,
    pacing: PRESSURE,
    pressure: 3,
    readability: 3,
    tags: ['timed-pulse'],
    runLength: 480,
    entries: [laser('ceiling-laser', 70), laser('floor-laser', 330)],
    route: [
      [40, 200],
      [440, 200],
    ],
  }),
  segment({
    id: 'missile',
    minimumTier: 1,
    pacing: STEADY,
    pressure: 2,
    readability: 2,
    tags: ['target-lock-strike'],
    runLength: 420,
    entries: [missile('missile')],
  }),
  segment({
    id: 'missile-ceiling-spike',
    minimumTier: 1,
    pacing: PRESSURE,
    pressure: 3,
    readability: 3,
    tags: ['target-lock-strike', 'static-barrier'],
    runLength: 500,
    entries: [missile('missile'), spike('ceiling', 340, 72)],
    route: [
      [240, 200],
      [340, 240],
      [460, 200],
    ],
  }),
  segment({
    id: 'missile-floor-spike',
    minimumTier: 1,
    pacing: PRESSURE,
    pressure: 3,
    readability: 3,
    tags: ['target-lock-strike', 'static-barrier'],
    runLength: 500,
    entries: [missile('missile'), spike('floor', 340, 318)],
    route: [
      [240, 190],
      [340, 150],
      [460, 190],
    ],
  }),
  segment({
    id: 'missile-floor-gate',
    minimumTier: 2,
    pacing: PRESSURE,
    pressure: 3,
    readability: 3,
    tags: ['target-lock-strike', 'static-barrier'],
    runLength: 560,
    entries: [missile('missile'), zapper('floor', 400, 318, 90, short)],
    route: [
      [260, 220],
      [360, 150],
      [440, 150],
      [530, 210],
    ],
  }),
  segment({
    id: 'triple-slalom',
    minimumTier: 3,
    pacing: CLIMAX,
    pressure: 3,
    readability: 3,
    tags: ['static-barrier'],
    runLength: 700,
    entries: [
      zapper('first', 130, 318, 90, short),
      zapper('second', 350, 72, 90, short),
      zapper('third', 570, 318, 90, short),
    ],
    route: [
      [40, 210],
      [130, 170],
      [350, 230],
      [570, 170],
      [670, 200],
    ],
    risk: [
      [420, 76],
      [500, 76],
    ],
  }),
  segment({
    id: 'spinner-gate',
    minimumTier: 3,
    pacing: CLIMAX,
    pressure: 3,
    readability: 3,
    tags: ['moving-barrier', 'static-barrier'],
    runLength: 660,
    entries: [
      zapper('spinner', 180, 290, 0, short, { rotation: 'fast' }),
      zapper('ceiling', 500, 84, 90, medium),
    ],
    route: [
      [40, 170],
      [280, 170],
      [440, 260],
      [610, 260],
    ],
  }),
  ...COIN_SHAPE_SEGMENTS,
]);
