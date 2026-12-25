import {
  CLIMAX,
  coinShape,
  laser,
  medium,
  missile,
  PRESSURE,
  RELAXED,
  STEADY,
  segment,
  short,
  spike,
  zapper,
} from './EncounterParts';
import { mirrorHazardPattern } from './EncounterVariants';
import { VARIETY_ENCOUNTER_SEGMENTS } from './EndlessEncounterVariety';
import type { HazardPattern } from './HazardPattern';
import { WOVEN_ENCOUNTER_SEGMENTS } from './WovenEncounters';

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

const BACKBONE_SEGMENTS: ReadonlyArray<Readonly<HazardPattern>> = [
  // One clear question each: over, under, or around.
  segment({
    id: 'floor-gate',
    minimumTier: 0,
    pacing: RELAXED,
    pressure: 1,
    readability: 1,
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
    runLength: 460,
    entries: [zapper('top', 230, 76, 90, medium), zapper('bottom', 230, 346, 90, short)],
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
    runLength: 480,
    entries: [laser('ceiling-laser', 62), laser('floor-laser', 330)],
    route: [
      [40, 200],
      [440, 200],
    ],
  }),
  segment({
    id: 'missile',
    minimumTier: 0,
    pacing: STEADY,
    pressure: 2,
    readability: 2,
    runLength: 420,
    entries: [missile('missile')],
  }),
  segment({
    id: 'missile-ceiling-spike',
    minimumTier: 1,
    pacing: PRESSURE,
    pressure: 3,
    readability: 3,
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
];

/** Segments whose upside-down version asks something else and has no authored twin above. */
const FLIPPED_IDS: ReadonlySet<string> = new Set(
  [
    'center-bar',
    'spike-floor-hop',
    'spike-ceiling-floor',
    'floor-lane-ceiling-lane',
    'diagonal-ramp',
    'needle-eye',
    'spike-river',
    'laser-floor-spike',
    'missile-floor-gate',
    'triple-slalom',
    'spinner-gate',
  ].map((id) => `endless-${id}`),
);

/** Every encounter of a live run. Variants of one family stand in for each other. */
export const ENDLESS_ENCOUNTER_SEGMENTS: ReadonlyArray<Readonly<HazardPattern>> = Object.freeze([
  ...BACKBONE_SEGMENTS,
  ...BACKBONE_SEGMENTS.filter(({ id }) => FLIPPED_IDS.has(id)).map(mirrorHazardPattern),
  ...VARIETY_ENCOUNTER_SEGMENTS,
  ...WOVEN_ENCOUNTER_SEGMENTS,
]);
