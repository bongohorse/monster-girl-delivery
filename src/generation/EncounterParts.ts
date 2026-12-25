import { PROTOTYPE_LOGICAL_FLIGHT_BOUNDS } from '../game/PrototypeFlightLayout';
import { createPrototypeLaserBehavior } from '../hazards/PrototypeLaserHazard';
import {
  createPrototypeZapperBehavior,
  createPrototypeZapperHitbox,
  PROTOTYPE_ZAPPER_LENGTHS,
  PROTOTYPE_ZAPPER_ROTATION_SPEEDS,
} from '../hazards/PrototypeZapperHazard';
import {
  createTimedLaserLifecycleConfig,
  PROTOTYPE_TIMED_LASER_CONFIG,
} from '../hazards/TimedLaserLifecycle';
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

/** Building blocks shared by the live encounters. Everything is authored for the speed of a fresh run. */

const COIN_SPACING = 40;
const SHAPE_CELL = 28;
/**
 * Coin pictures are what fits last before a pacing boundary. The small ones share one length, so a
 * short leftover is a choice between many of them and never belongs to the shortest one alone.
 */
const SHORTEST_PICTURE_LENGTH = 510;
export const { short, medium, long } = PROTOTYPE_ZAPPER_LENGTHS;
export const RELAXED: ReadonlyArray<PacingIntensity> = Object.freeze(['low', 'medium']);
export const STEADY: ReadonlyArray<PacingIntensity> = Object.freeze(['low', 'medium', 'high']);
export const PRESSURE: ReadonlyArray<PacingIntensity> = Object.freeze(['medium', 'high', 'peak']);
export const CLIMAX: ReadonlyArray<PacingIntensity> = Object.freeze(['high', 'peak']);

export type RoutePoint = readonly [runDistance: number, y: number];

export const zapper = (
  id: string,
  centerX: number,
  centerY: number,
  angleDegrees: number,
  length: number,
  options: Readonly<{
    rotation?: keyof typeof PROTOTYPE_ZAPPER_ROTATION_SPEEDS;
    /** Switches off and on again; the pause is a chance, never the only way through. */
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

export const spike = (
  id: string,
  centerX: number,
  centerY: number,
): HazardPatternEntryDefinition => ({
  behavior: { archetype: 'geometric', kind: 'static' },
  id,
  type: 'molten-spike',
  hitbox: { left: centerX - 24, right: centerX + 24, top: centerY - 24, bottom: centerY + 24 },
});

/** A mine that drifts up and down around `centerY`; the way past it stays free all the time. */
export const driftingMine = (
  id: string,
  centerX: number,
  centerY: number,
  amplitudeY: number,
  phaseOffset = 0,
  cycleDistance = 760,
): HazardPatternEntryDefinition => ({
  ...spike(id, centerX, centerY),
  behavior: {
    archetype: 'geometric',
    kind: 'vertical-patrol',
    amplitudeY,
    cycleDistance,
    phaseOffset,
  },
});

/** `delaySeconds` holds the charge of a second beam, so a pair fires one after the other. */
export const laser = (
  id: string,
  centerY: number,
  delaySeconds = 0,
): HazardPatternEntryDefinition => ({
  behavior: createPrototypeLaserBehavior('horizontal', 'screen', {
    lifecycle: createTimedLaserLifecycleConfig({
      ...PROTOTYPE_TIMED_LASER_CONFIG,
      chargeSeconds: PROTOTYPE_TIMED_LASER_CONFIG.chargeSeconds + delaySeconds,
    }),
  }),
  id,
  type: 'placeholder-barrier',
  hitbox: { left: 120, right: 184, top: centerY - 12, bottom: centerY + 12 },
});

/**
 * Aims long, flies fast, like the Director's reference recording (2026-12-24): warning plus lock give
 * 2.1 seconds, then it crosses even the widest stage in 1.4.
 * `delaySeconds` keeps a further missile of a salvo aiming until the one before it is on its way.
 */
export const missile = (id: string, delaySeconds = 0): HazardPatternEntryDefinition => ({
  behavior: {
    archetype: 'reactive',
    kind: 'target-lock-strike',
    lifecycle: {
      durations: { warningSeconds: 1.5 + delaySeconds, lockSeconds: 0.6, activeSeconds: 1.4 },
      warningGeometry: { leftOffset: -18, rightOffset: 18, topOffset: -22, bottomOffset: 22 },
    },
    minimumTargetY: PROTOTYPE_LOGICAL_FLIGHT_BOUNDS.ceilingY,
    maximumTargetY: PROTOTYPE_LOGICAL_FLIGHT_BOUNDS.floorY,
    strikeHeight: 44,
    missile: { launchSide: 'right', offscreenPadding: 48, trackingSpeed: 200, travelSpeed: 1_150 },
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

export interface SegmentDefinition {
  readonly entries: ReadonlyArray<HazardPatternEntryDefinition>;
  /** Segments of one family replace each other instead of following each other. */
  readonly family?: string;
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

export const segment = (definition: Readonly<SegmentDefinition>): Readonly<HazardPattern> =>
  createHazardPattern({
    id: `endless-${definition.id}`,
    runLength: definition.runLength,
    profile: {
      behaviorTags: definition.tags,
      difficultyTierRange: { minimumTierIndex: definition.minimumTier, maximumTierIndex: null },
      pacingIntensities: definition.pacing,
      pressureCost: definition.pressure,
      readabilityCost: definition.readability,
      varietyFamilyId: `endless-${definition.family ?? definition.id}`,
    },
    entries: definition.entries,
    collectiblePaths: [
      ...(definition.route ? [coins('route', 'safe-guide', definition.route)] : []),
      ...(definition.risk ? [coins('risk', 'risk-reward', definition.risk)] : []),
    ],
  });

/** A coin picture behind a single easy hazard. `#` is a coin; rows run from top to bottom. */
export const coinShape = (
  id: string,
  entry: HazardPatternEntryDefinition,
  bitmap: ReadonlyArray<string>,
): Readonly<HazardPattern> => {
  const originRunDistance = 190;
  const { ceilingY, floorY } = PROTOTYPE_LOGICAL_FLIGHT_BOUNDS;
  const width = ((bitmap[0]?.length ?? 1) - 1) * SHAPE_CELL;
  return createHazardPattern({
    id: `endless-coins-${id}`,
    runLength: Math.max(SHORTEST_PICTURE_LENGTH, originRunDistance + width + 40),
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
    }).map((path) => ({ ...path, rigid: true })),
  });
};
