import { createUniformPolylineCollectiblePath } from './CollectibleFormationGenerator';
import { CLIMAX, laser, type RoutePoint, short, zapper } from './EncounterParts';
import type { EncounterBehaviorTag } from './EncounterProfile';
import {
  createHazardPattern,
  type HazardPattern,
  type HazardPatternEntryDefinition,
} from './HazardPattern';

interface PressureSegmentDefinition {
  readonly entries: ReadonlyArray<HazardPatternEntryDefinition>;
  readonly family?: string;
  readonly id: string;
  readonly readability?: number;
  readonly route: ReadonlyArray<RoutePoint>;
  readonly routeId: string;
  readonly runLength: number;
  readonly tags: ReadonlyArray<EncounterBehaviorTag>;
}

const pressureSegment = ({
  entries,
  id,
  family = id,
  readability = 3,
  route,
  routeId,
  runLength,
  tags,
}: Readonly<PressureSegmentDefinition>): Readonly<HazardPattern> =>
  createHazardPattern({
    id: `m5-pressure-${id}`,
    runLength,
    profile: {
      behaviorTags: tags,
      difficultyTierRange: { minimumTierIndex: 2, maximumTierIndex: null },
      pacingIntensities: CLIMAX,
      pressureCost: 3,
      readabilityCost: readability,
      varietyFamilyId: `m5-pressure-${family}`,
    },
    entries,
    collectiblePaths: [
      createUniformPolylineCollectiblePath({
        id: routeId,
        intent: 'safe-guide',
        spacing: 48,
        controlPoints: route.map(([runDistance, y]) => ({ runDistance, y })),
      }),
    ],
  });

/** Two hazards that ask for a change of height. Part of the live catalog. */
export const M5_AUTHORED_PRESSURE_ENCOUNTER_SEGMENTS: ReadonlyArray<Readonly<HazardPattern>> =
  Object.freeze([
    pressureSegment({
      id: 'zapper-switch-low-to-high',
      family: 'zapper-low-high',
      runLength: 780,
      tags: ['static-barrier'],
      entries: [
        zapper('upper-horizontal-zapper', 180, 100, 0, short),
        zapper('lower-diagonal-zapper', 500, 280, 45, short),
      ],
      routeId: 'low-to-high-route',
      route: [
        [64, 235],
        [300, 235],
        [400, 120],
        [720, 120],
      ],
    }),
    pressureSegment({
      id: 'zapper-switch-high-to-low',
      family: 'zapper-high-low',
      runLength: 780,
      tags: ['static-barrier'],
      entries: [
        zapper('lower-diagonal-zapper', 180, 280, 45, short),
        zapper('upper-vertical-zapper', 500, 110, 90, short),
      ],
      routeId: 'high-to-low-route',
      route: [
        [64, 120],
        [300, 120],
        [400, 245],
        [720, 245],
      ],
    }),
    pressureSegment({
      id: 'laser-high-zapper-low',
      runLength: 760,
      tags: ['timed-pulse', 'static-barrier'],
      entries: [laser('high-laser', 96), zapper('lower-diagonal-zapper', 360, 280, 45, short)],
      routeId: 'high-laser-center-route',
      route: [
        [64, 180],
        [700, 180],
      ],
    }),
    pressureSegment({
      id: 'laser-low-zapper-high',
      runLength: 760,
      tags: ['timed-pulse', 'static-barrier'],
      entries: [laser('low-laser', 294), zapper('upper-diagonal-zapper', 360, 110, -45, short)],
      routeId: 'low-laser-center-route',
      route: [
        [64, 220],
        [700, 220],
      ],
    }),
    pressureSegment({
      id: 'zapper-rotating-switch',
      readability: 4,
      runLength: 780,
      tags: ['moving-barrier', 'static-barrier'],
      entries: [
        zapper('upper-rotating-zapper', 180, 100, 0, short, { rotation: 'slow' }),
        zapper('lower-horizontal-zapper', 500, 280, 0, short),
      ],
      routeId: 'rotating-switch-route',
      route: [
        [64, 235],
        [300, 235],
        [400, 120],
        [720, 120],
      ],
    }),
  ]);
