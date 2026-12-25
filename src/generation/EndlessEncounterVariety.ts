import {
  CLIMAX,
  coinShape,
  driftingMine,
  laser,
  long,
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
import type { HazardPattern } from './HazardPattern';

type Patterns = ReadonlyArray<Readonly<HazardPattern>>;

/** The encounter and the same one upside down. */
const bothWays = (pattern: Readonly<HazardPattern>): Patterns => [
  pattern,
  mirrorHazardPattern(pattern),
];

const MINE_SEGMENTS: Patterns = [
  ...bothWays(
    segment({
      id: 'drifting-mine',
      minimumTier: 0,
      pacing: STEADY,
      pressure: 1,
      readability: 1,
      runLength: 440,
      entries: [driftingMine('mine', 220, 262, 58)],
      route: [
        [60, 190],
        [160, 128],
        [290, 128],
        [400, 180],
      ],
    }),
  ),
  ...bothWays(
    segment({
      id: 'mine-wall',
      minimumTier: 0,
      pacing: RELAXED,
      pressure: 1,
      readability: 1,
      runLength: 440,
      entries: [spike('low', 210, 342), spike('middle', 224, 288), spike('high', 210, 234)],
      route: [
        [40, 230],
        [160, 140],
        [280, 140],
        [400, 220],
      ],
    }),
  ),
  ...bothWays(
    segment({
      id: 'mine-stairs',
      minimumTier: 0,
      pacing: STEADY,
      pressure: 2,
      readability: 2,
      runLength: 500,
      entries: [spike('first', 170, 338), spike('second', 216, 288), spike('third', 262, 238)],
      route: [
        [40, 250],
        [150, 180],
        [250, 130],
        [340, 130],
        [460, 210],
      ],
      risk: [
        [340, 306],
        [440, 306],
      ],
    }),
  ),
  segment({
    id: 'mine-swing',
    minimumTier: 0,
    pacing: PRESSURE,
    pressure: 2,
    readability: 2,
    runLength: 620,
    entries: [driftingMine('low', 160, 290, 46), driftingMine('high', 440, 100, 46, 0.5)],
    route: [
      [30, 200],
      [130, 150],
      [210, 150],
      [390, 240],
      [490, 240],
      [580, 200],
    ],
  }),
  segment({
    id: 'mine-jaws',
    minimumTier: 1,
    pacing: PRESSURE,
    pressure: 2,
    readability: 2,
    runLength: 460,
    entries: [driftingMine('upper', 230, 78, 30), driftingMine('lower', 230, 312, 30, 0.5)],
    route: [
      [80, 195],
      [380, 195],
    ],
  }),
  ...bothWays(
    segment({
      id: 'mine-zigzag',
      minimumTier: 0,
      pacing: PRESSURE,
      pressure: 2,
      readability: 2,
      runLength: 700,
      entries: [
        spike('one', 110, 322),
        spike('two', 270, 84),
        spike('three', 430, 306),
        spike('four', 590, 84),
      ],
      route: [
        [30, 240],
        [110, 200],
        [270, 210],
        [430, 190],
        [590, 210],
        [670, 200],
      ],
      risk: [
        [310, 306],
        [370, 306],
      ],
    }),
  ),
  ...bothWays(
    segment({
      id: 'mine-guard',
      minimumTier: 2,
      pacing: CLIMAX,
      pressure: 3,
      readability: 3,
      runLength: 660,
      entries: [
        spike('floor', 140, 330),
        driftingMine('guard', 340, 246, 38),
        spike('ceiling', 540, 66),
      ],
      route: [
        [40, 230],
        [140, 200],
        [290, 108],
        [390, 108],
        [500, 210],
        [620, 210],
      ],
    }),
  ),
  ...bothWays(
    segment({
      id: 'mine-behind-gate',
      minimumTier: 1,
      pacing: PRESSURE,
      pressure: 2,
      readability: 2,
      runLength: 600,
      entries: [zapper('gate', 150, 306, 90, medium), spike('mine', 420, 130)],
      route: [
        [30, 200],
        [120, 140],
        [190, 140],
        [360, 240],
        [560, 240],
      ],
      risk: [
        [380, 76],
        [460, 76],
      ],
    }),
  ),
];

const ZAPPER_SEGMENTS: Patterns = [
  ...bothWays(
    segment({
      id: 'high-wall',
      minimumTier: 1,
      pacing: PRESSURE,
      pressure: 2,
      readability: 2,
      runLength: 480,
      entries: [zapper('wall', 250, 272, 90, long)],
      route: [
        [30, 230],
        [190, 100],
        [310, 100],
        [450, 210],
      ],
    }),
  ),
  ...bothWays(
    segment({
      id: 'chevron',
      minimumTier: 0,
      pacing: PRESSURE,
      pressure: 2,
      readability: 2,
      runLength: 620,
      entries: [zapper('rise', 190, 300, -50, medium), zapper('fall', 420, 300, 50, medium)],
      route: [
        [40, 230],
        [160, 160],
        [240, 130],
        [370, 130],
        [450, 160],
        [580, 230],
      ],
    }),
  ),
  segment({
    id: 'long-tunnel',
    minimumTier: 0,
    pacing: PRESSURE,
    pressure: 2,
    readability: 2,
    runLength: 520,
    entries: [zapper('roof', 250, 100, 0, long), zapper('ground', 250, 290, 0, long)],
    route: [
      [60, 195],
      [460, 195],
    ],
  }),
  ...bothWays(
    segment({
      id: 'stairs',
      minimumTier: 1,
      pacing: PRESSURE,
      pressure: 2,
      readability: 2,
      runLength: 700,
      entries: [
        zapper('top', 130, 110, 0, short),
        zapper('middle', 350, 200, 0, short),
        zapper('bottom', 570, 290, 0, short),
      ],
      route: [
        [40, 190],
        [190, 200],
        [290, 276],
        [410, 276],
        [510, 190],
        [660, 190],
      ],
      risk: [
        [300, 116],
        [400, 116],
      ],
    }),
  ),
  ...bothWays(
    segment({
      id: 'two-bars',
      minimumTier: 0,
      pacing: STEADY,
      pressure: 2,
      readability: 2,
      runLength: 640,
      entries: [zapper('first', 160, 220, 0, medium), zapper('second', 470, 170, 0, medium)],
      route: [
        [40, 150],
        [250, 150],
        [360, 246],
        [590, 246],
      ],
    }),
  ),
  ...bothWays(
    segment({
      id: 'low-ceiling',
      minimumTier: 0,
      pacing: RELAXED,
      pressure: 1,
      readability: 1,
      runLength: 460,
      entries: [zapper('bar', 230, 92, 0, long)],
      route: [
        [60, 210],
        [150, 262],
        [310, 262],
        [410, 210],
      ],
      risk: [
        [190, 314],
        [270, 314],
      ],
    }),
  ),
];

const RESTLESS_SEGMENTS: Patterns = [
  ...bothWays(
    segment({
      id: 'big-spinner',
      minimumTier: 0,
      pacing: STEADY,
      pressure: 2,
      readability: 2,
      runLength: 520,
      entries: [zapper('spinner', 260, 300, 0, medium, { rotation: 'slow' })],
      route: [
        [60, 190],
        [180, 130],
        [340, 130],
        [460, 190],
      ],
    }),
  ),
  ...bothWays(
    segment({
      id: 'blinking-gate',
      minimumTier: 0,
      pacing: STEADY,
      pressure: 1,
      readability: 2,
      runLength: 480,
      entries: [zapper('gate', 240, 250, 90, medium, { timed: true })],
      route: [
        [60, 190],
        [180, 106],
        [300, 106],
        [430, 190],
      ],
    }),
  ),
  segment({
    id: 'blinking-pair',
    minimumTier: 1,
    pacing: PRESSURE,
    pressure: 2,
    readability: 3,
    runLength: 660,
    entries: [
      zapper('low', 180, 286, 90, medium, { timed: true }),
      zapper('high', 480, 104, 90, medium, { timed: true }),
    ],
    route: [
      [40, 190],
      [130, 136],
      [230, 136],
      [430, 254],
      [530, 254],
      [620, 200],
    ],
  }),
  ...bothWays(
    segment({
      id: 'twin-spinners',
      minimumTier: 1,
      pacing: PRESSURE,
      pressure: 2,
      readability: 2,
      runLength: 680,
      entries: [
        zapper('low', 170, 292, 0, short, { rotation: 'medium' }),
        zapper('high', 500, 98, 90, short, { rotation: 'medium' }),
      ],
      route: [
        [40, 200],
        [110, 172],
        [230, 172],
        [430, 218],
        [560, 218],
        [640, 200],
      ],
    }),
  ),
  ...bothWays(
    segment({
      id: 'spinner-mine',
      minimumTier: 1,
      pacing: PRESSURE,
      pressure: 2,
      readability: 2,
      runLength: 620,
      entries: [
        zapper('spinner', 180, 100, 0, short, { rotation: 'fast' }),
        spike('mine', 470, 316),
      ],
      route: [
        [50, 220],
        [110, 236],
        [250, 236],
        [400, 200],
        [570, 200],
      ],
      risk: [
        [310, 314],
        [390, 314],
      ],
    }),
  ),
];

const LASER_SEGMENTS: Patterns = [
  segment({
    id: 'laser-low-first',
    family: 'laser-edge',
    minimumTier: 0,
    pacing: STEADY,
    pressure: 2,
    readability: 2,
    runLength: 440,
    entries: [laser('floor-laser', 328)],
    route: [
      [40, 170],
      [400, 170],
    ],
  }),
  segment({
    id: 'laser-high-first',
    family: 'laser-edge',
    minimumTier: 0,
    pacing: STEADY,
    pressure: 2,
    readability: 2,
    runLength: 440,
    entries: [laser('ceiling-laser', 62)],
    route: [
      [40, 220],
      [400, 220],
    ],
  }),
  segment({
    id: 'laser-middle',
    minimumTier: 0,
    pacing: PRESSURE,
    pressure: 2,
    readability: 3,
    runLength: 480,
    entries: [laser('middle-laser', 195)],
    route: [
      [60, 110],
      [430, 110],
    ],
    risk: [
      [200, 286],
      [300, 286],
    ],
  }),
  ...bothWays(
    segment({
      id: 'laser-climb',
      minimumTier: 1,
      pacing: PRESSURE,
      pressure: 3,
      readability: 3,
      runLength: 620,
      entries: [laser('floor-laser', 328), laser('middle-laser', 226, 0.9)],
      route: [
        [60, 200],
        [220, 120],
        [560, 120],
      ],
    }),
  ),
  ...bothWays(
    segment({
      id: 'laser-mines',
      minimumTier: 1,
      pacing: PRESSURE,
      pressure: 3,
      readability: 3,
      runLength: 700,
      entries: [laser('ceiling-laser', 62), spike('first', 320, 324), spike('second', 560, 300)],
      route: [
        [60, 210],
        [320, 200],
        [560, 180],
        [660, 200],
      ],
    }),
  ),
  // The beam takes one edge of the corridor, the restless zapper everything up to the other one.
  ...bothWays(
    segment({
      id: 'laser-spinner',
      minimumTier: 1,
      pacing: PRESSURE,
      pressure: 3,
      readability: 3,
      runLength: 640,
      entries: [
        laser('floor-laser', 336),
        zapper('spinner', 430, 96, 0, medium, { rotation: 'slow' }),
      ],
      route: [
        [60, 200],
        [310, 252],
        [540, 252],
        [610, 220],
      ],
    }),
  ),
  ...bothWays(
    segment({
      id: 'laser-blinking-gate',
      minimumTier: 1,
      pacing: CLIMAX,
      pressure: 3,
      readability: 3,
      runLength: 560,
      entries: [laser('ceiling-laser', 54), zapper('gate', 380, 290, 90, medium, { timed: true })],
      route: [
        [60, 210],
        [320, 135],
        [440, 135],
        [530, 190],
      ],
    }),
  ),
];

const MISSILE_SEGMENTS: Patterns = [
  segment({
    id: 'missile-pair',
    minimumTier: 0,
    pacing: PRESSURE,
    pressure: 2,
    readability: 3,
    runLength: 520,
    entries: [missile('first'), missile('second', 0.9)],
  }),
  ...bothWays(
    segment({
      id: 'missile-spinner',
      minimumTier: 2,
      pacing: CLIMAX,
      pressure: 3,
      readability: 3,
      runLength: 600,
      entries: [missile('missile'), zapper('spinner', 420, 296, 0, short, { rotation: 'slow' })],
      route: [
        [260, 200],
        [360, 170],
        [480, 170],
        [560, 200],
      ],
    }),
  ),
  ...bothWays(
    segment({
      id: 'missile-drifting-mine',
      minimumTier: 1,
      pacing: PRESSURE,
      pressure: 3,
      readability: 3,
      runLength: 560,
      entries: [missile('missile'), driftingMine('mine', 380, 300, 34)],
      route: [
        [240, 200],
        [330, 164],
        [430, 164],
        [520, 200],
      ],
    }),
  ),
  // The missile passes first. Where the courier dodged to decides whether the beam finds her.
  ...bothWays(
    segment({
      id: 'missile-laser',
      minimumTier: 1,
      pacing: PRESSURE,
      pressure: 3,
      readability: 3,
      runLength: 560,
      entries: [missile('missile'), laser('floor-laser', 336, 0.4)],
      route: [
        [260, 220],
        [380, 150],
        [520, 150],
      ],
    }),
  ),
  segment({
    id: 'missile-laser-middle',
    minimumTier: 1,
    pacing: CLIMAX,
    pressure: 3,
    readability: 3,
    runLength: 560,
    entries: [missile('missile'), laser('middle-laser', 195, 0.6)],
    route: [
      [260, 110],
      [520, 110],
    ],
    risk: [
      [340, 286],
      [440, 286],
    ],
  }),
];

const COIN_PICTURES: Patterns = [
  coinShape('star', spike('low', 70, 336), [
    '....##....',
    '....##....',
    '##########',
    '.########.',
    '..######..',
    '.###..###.',
    '.#......#.',
  ]),
  coinShape('crown', spike('high', 70, 66), [
    '#....##....#',
    '##..####..##',
    '############',
    '############',
    '.##########.',
  ]),
  coinShape('bolt', spike('low', 70, 336), [
    '...####',
    '..####.',
    '.####..',
    '#######',
    '...###.',
    '..###..',
    '.##....',
  ]),
  coinShape('cat', spike('high', 70, 66), [
    '##.......##',
    '###.....###',
    '###########',
    '##..###..##',
    '###########',
    '.####.####.',
    '...#####...',
  ]),
  coinShape('smile', spike('low', 70, 336), [
    '.##....##.',
    '.##....##.',
    '.##....##.',
    '##......##',
    '.##....##.',
    '..######..',
  ]),
  coinShape('rings', spike('high', 70, 66), [
    '..###.....###..',
    '.#...#...#...#.',
    '#.....#.#.....#',
    '#.....#.#.....#',
    '.#...#...#...#.',
    '..###.....###..',
  ]),
  coinShape('fish', spike('low', 70, 336), [
    '#....#####...',
    '##.########..',
    '############.',
    '##########.##',
    '############.',
    '##.########..',
    '#....#####...',
  ]),
];

/** Encounters that keep long and repeated runs fresh. The first catalog stays the backbone. */
export const VARIETY_ENCOUNTER_SEGMENTS: Patterns = Object.freeze([
  ...MINE_SEGMENTS,
  ...ZAPPER_SEGMENTS,
  ...RESTLESS_SEGMENTS,
  ...LASER_SEGMENTS,
  ...MISSILE_SEGMENTS,
  ...COIN_PICTURES,
]);
