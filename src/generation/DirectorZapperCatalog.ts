import { long, medium, short, zapper } from './EncounterParts';
import {
  createHazardPattern,
  type HazardPattern,
  type HazardPatternEntryDefinition,
} from './HazardPattern';

export interface DirectorZapperSelection {
  readonly label: string;
  readonly pattern: Readonly<HazardPattern>;
}

const createSelection = (
  label: string,
  id: string,
  runLength: number,
  readabilityCost: number,
  entries: ReadonlyArray<HazardPatternEntryDefinition>,
): Readonly<DirectorZapperSelection> =>
  Object.freeze({
    label,
    pattern: createHazardPattern({
      id,
      runLength,
      profile: {
        minimumTierIndex: 1,
        pacingIntensities: ['low', 'medium', 'high'],
        pressureCost: 1,
        readabilityCost,
        varietyFamilyId: 'zapper',
      },
      entries,
    }),
  });

export const DIRECTOR_ZAPPER_VARIANTS: ReadonlyArray<Readonly<DirectorZapperSelection>> =
  Object.freeze([
    createSelection('H-short', 'director-zapper-h-short', 640, 2, [
      zapper('h-short', 280, 100, 0, short),
    ]),
    createSelection('H-long', 'director-zapper-h-long', 640, 2, [
      zapper('h-long', 280, 285, 0, long),
    ]),
    createSelection('V', 'director-zapper-v', 640, 2, [zapper('vertical', 280, 110, 90, short)]),
    createSelection('D↗', 'director-zapper-diagonal-up', 640, 2, [
      zapper('diagonal-up', 280, 110, -45, short),
    ]),
    createSelection('D↘', 'director-zapper-diagonal-down', 640, 2, [
      zapper('diagonal-down', 280, 280, 45, short),
    ]),
    createSelection('ROT↻', 'director-zapper-rotate-clockwise', 640, 2, [
      zapper('rotate-clockwise', 280, 110, 0, short, { rotation: 'slow' }),
    ]),
    createSelection('ROT↺', 'director-zapper-rotate-counterclockwise', 640, 2, [
      zapper('rotate-counterclockwise', 280, 280, 0, short, {
        rotation: 'slow',
        counterclockwise: true,
      }),
    ]),
    createSelection('TIMED', 'director-zapper-timed', 640, 3, [
      zapper('timed', 280, 195, 0, medium, { timed: true }),
    ]),
  ]);

export const DIRECTOR_ZAPPER_GROUPS: ReadonlyArray<Readonly<DirectorZapperSelection>> =
  Object.freeze([
    createSelection('H-pair', 'director-zapper-group-horizontal-pair', 820, 3, [
      zapper('pair-high', 280, 100, 0, medium),
      zapper('pair-low', 560, 285, 0, medium),
    ]),
    createSelection('H+D', 'director-zapper-group-horizontal-diagonal', 760, 3, [
      zapper('horizontal-high', 280, 100, 0, short),
      zapper('diagonal-low', 500, 280, -45, short),
    ]),
    createSelection('D-corridor', 'director-zapper-group-diagonal-corridor', 640, 3, [
      zapper('corridor-top', 300, 95, 45, short),
      zapper('corridor-bottom', 300, 295, -45, short),
    ]),
  ]);

export const DIRECTOR_ZAPPER_PERFORMANCE_PRESET_ID = 'zapper-heavy-v1';

export const DIRECTOR_ZAPPER_PERFORMANCE_PRESET = createSelection(
  'ZPERF',
  'director-zapper-performance-v1',
  2_320,
  4,
  [
    zapper('perf-static-top', 280, 90, 0, long),
    zapper('perf-static-bottom', 280, 300, 0, long),
    zapper('perf-rotate-slow-top', 560, 110, 0, long, { rotation: 'slow' }),
    zapper('perf-rotate-slow-bottom', 560, 280, 0, long, {
      rotation: 'slow',
      counterclockwise: true,
    }),
    zapper('perf-rotate-fast-top', 840, 125, 0, long, { rotation: 'fast' }),
    zapper('perf-rotate-fast-bottom', 840, 265, 0, long, {
      rotation: 'fast',
      counterclockwise: true,
    }),
    zapper('perf-diagonal-top', 1_120, 105, 45, medium),
    zapper('perf-diagonal-bottom', 1_120, 285, -45, medium),
    zapper('perf-rotate-medium-top', 1_400, 100, 0, long, {
      rotation: 'medium',
      counterclockwise: true,
    }),
    zapper('perf-rotate-medium-bottom', 1_400, 290, 0, long, { rotation: 'medium' }),
    zapper('perf-timed', 1_680, 195, 0, medium, { timed: true }),
    zapper('perf-vertical', 1_680, 195, 90, medium),
    zapper('perf-rotate-fast-high', 1_960, 90, 0, medium, { rotation: 'fast' }),
    zapper('perf-rotate-fast-low', 1_960, 300, 0, medium, {
      rotation: 'fast',
      counterclockwise: true,
    }),
  ],
);
