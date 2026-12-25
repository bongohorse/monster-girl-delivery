import type { District, DistrictLayer } from './GameArt';
import type { BuildingKind, BuildingLight, RowPlan } from './StreetPlan';
import { getStreetScale, getWaterScale, PAVEMENT_BACK, WATER_HORIZON } from './StreetProjection';

/** What the courier runs on. */
export type Ground = 'street' | 'water';

/** Everything that makes a district look like itself. It is decoration and never feeds gameplay. */
export interface DistrictLook {
  /** Light on the pavement where no lamp reaches it. */
  readonly ambient: number;
  readonly buildings: RowPlan;
  /** Leaves close the view upwards, so the frame continues them above a shaken picture. */
  readonly canopy?: true;
  /** Solid extension of the picture on windows taller than the stage. */
  readonly frame: Readonly<{ ceiling: number; floor: number }>;
  /** Stands in front of the buildings, closer to the courier. */
  readonly furniture: RowPlan;
  readonly ground: Ground;
  /** Painted strips from the back to the front; what is missing leaves the view open. */
  readonly layers: ReadonlyArray<DistrictLayer>;
  /** Place of the moon: share of the width, and units below the corridor's top. */
  readonly moon?: Readonly<{ x: number; y: number }>;
  /** Run distance covered by one repeat of the pavement. */
  readonly pavementWidth: number;
}

const WARM = 0xffb45e;
/** Yellower than the lamp itself, because violet stone takes the yellow out of it. */
const WARM_STREET = 0xffd45e;
const FIREFLY = 0xcfff8e;
const SPIRIT = 0x5cffb4;
const MOONLIT = 0xbfe2ff;

const glow = (
  x: number,
  y: number,
  radius: number,
  strength: number,
  color: number = WARM,
  street?: BuildingLight['street'],
): BuildingLight => ({ color, radius, strength, x, y, ...(street ? { street } : {}) });

const falls = (height: number, intensity: number, radius: number, color: number = WARM_STREET) => ({
  color,
  height,
  intensity,
  radius,
});

/** Buildings stand at the back edge of the pavement. */
const building = (
  frame: string,
  height: number,
  width: number,
  lights: ReadonlyArray<BuildingLight> = [],
  mirrors = true,
): BuildingKind => ({ frame, height, lights, mirrors, rise: PAVEMENT_BACK, width });

const object = (
  frame: string,
  height: number,
  width: number,
  rise: number,
  lights: ReadonlyArray<BuildingLight> = [],
  mirrors = true,
): BuildingKind => ({ frame, height, lights, mirrors, rise, width });

const OLD_TOWN: DistrictLook = {
  ambient: 0xa9a4c4,
  buildings: {
    alley: { share: 0.3, width: [50, 120] },
    group: [2, 4],
    kinds: [
      building('house-a', 338, 167, [glow(25, 203, 40, 0.5)]),
      building('house-b', 352, 287, [glow(-80, 180, 40, 0.5)]),
      building('house-c', 306, 325, [
        glow(-56, 58, 92, 0.5, WARM, falls(34, 1.7, 210)),
        glow(-56, 4, 76, 0.4),
      ]),
      building('house-d', 150, 390, [glow(-95, 38, 30, 0.45), glow(145, 67, 30, 0.45)]),
    ],
    open: [420, 980],
    sizes: [0.9, 1.06],
  },
  frame: { ceiling: 0x0f1234, floor: 0x1d193d },
  furniture: {
    group: [1, 2],
    kinds: [
      object('lantern', 186, 63, 13, [glow(18, 121, 66, 0.5, WARM, falls(70, 3.4, 230))]),
      object('tree', 196, 133, 19),
      object('stall', 128, 193, 21),
      object('crates', 88, 83, 10),
    ],
    open: [240, 620],
    sizes: [0.94, 1.08],
  },
  ground: 'street',
  layers: ['far', 'mid', 'ceiling'],
  moon: { x: 0.66, y: 96 },
  pavementWidth: 360,
};

const FOREST: DistrictLook = {
  ambient: 0xb4bcbc,
  buildings: {
    group: [1, 2],
    kinds: [
      building('treehouse', 326, 271, [glow(-22, 200, 36, 0.5), glow(50, 130, 32, 0.5)]),
      building('old-tree', 330, 311),
      building('ruin', 158, 333),
    ],
    open: [240, 760],
    sizes: [0.86, 1.08],
  },
  canopy: true,
  frame: { ceiling: 0x123a2c, floor: 0x1c1626 },
  furniture: {
    group: [1, 2],
    kinds: [
      object('fern', 84, 129, 16, [
        glow(13, 62, 24, 0.5, FIREFLY),
        glow(-44, 42, 24, 0.5, FIREFLY),
        glow(26, 34, 24, 0.5, FIREFLY, falls(30, 1.2, 150, FIREFLY)),
      ]),
      object('bush', 62, 70, 9),
      object('snail', 58, 124, 20),
    ],
    open: [260, 700],
    sizes: [0.9, 1.1],
  },
  ground: 'street',
  layers: ['far', 'mid', 'ceiling'],
  pavementWidth: 780,
};

const LAKE: DistrictLook = {
  ambient: 0xffffff,
  buildings: {
    group: [1, 1],
    kinds: [
      object('monster', 74, 228, 52),
      object('boat', 62, 212, 36, [glow(92, 40, 38, 0.6, MOONLIT)]),
    ],
    open: [900, 1_900],
    sizes: [0.9, 1.05],
  },
  frame: { ceiling: 0x030a3a, floor: 0x04102e },
  furniture: {
    group: [1, 3],
    kinds: [object('lotus', 34, 59, 13), object('reeds', 92, 88, 20), object('lotus', 34, 59, -30)],
    open: [380, 900],
    sizes: [0.84, 1.1],
  },
  ground: 'water',
  layers: ['far', 'mid'],
  moon: { x: 0.68, y: 150 },
  pavementWidth: 1,
};

const BRIDGE: DistrictLook = {
  ambient: 0xb2b4d4,
  buildings: { group: [1, 1], kinds: [], open: [1_000, 1_000], sizes: [1, 1] },
  frame: { ceiling: 0x07218a, floor: 0x20264f },
  furniture: {
    group: [1, 1],
    kinds: [
      object('dragon-lamp', 126, 57, 24, [glow(20, 90, 54, 0.55, WARM, falls(66, 3, 220))]),
      object('dragon-lamp', 126, 57, 24, [glow(20, 90, 54, 0.55, WARM, falls(66, 3, 220))]),
      object('troll', 86, 73, 22),
    ],
    open: [420, 760],
    sizes: [0.96, 1.04],
  },
  ground: 'street',
  layers: ['far', 'mid', 'near', 'rail'],
  pavementWidth: 780,
};

const CASTLE: DistrictLook = {
  ambient: 0xaca4c0,
  buildings: {
    group: [1, 2],
    kinds: [
      building('pillar', 366, 169),
      building('throne', 226, 311, [], false),
      building('dungeon', 236, 239),
      building('pillar', 366, 169),
    ],
    open: [300, 720],
    sizes: [0.95, 1.04],
  },
  frame: { ceiling: 0x10152a, floor: 0x1d1a2e },
  furniture: {
    group: [1, 2],
    kinds: [
      object('candles', 128, 75, 15, [
        glow(0, 112, 52, 0.55, SPIRIT, falls(60, 2.6, 220, SPIRIT)),
        glow(-27, 98, 30, 0.45, SPIRIT),
        glow(27, 98, 30, 0.45, SPIRIT),
      ]),
      object('knight', 132, 90, 20),
      object('chest', 62, 85, 10),
    ],
    open: [260, 640],
    sizes: [0.95, 1.05],
  },
  ground: 'street',
  layers: ['far', 'mid', 'ceiling'],
  pavementWidth: 1_040,
};

const ROOFTOPS: DistrictLook = {
  ambient: 0xf0e4ee,
  buildings: {
    group: [1, 2],
    kinds: [
      building('tank', 316, 207),
      building('greenhouse', 186, 380),
      building('birdhouse', 290, 159),
    ],
    open: [340, 900],
    sizes: [0.9, 1.05],
  },
  frame: { ceiling: 0xb28ee0, floor: 0x7d64a4 },
  furniture: {
    group: [1, 2],
    kinds: [
      object('laundry', 92, 224, 22),
      object('chimneys', 104, 127, 19),
      object('telescope', 74, 68, 10),
    ],
    open: [300, 760],
    sizes: [0.94, 1.06],
  },
  ground: 'street',
  layers: ['far', 'mid', 'ceiling'],
  pavementWidth: 780,
};

const WINTER: DistrictLook = {
  ambient: 0xe2e6fa,
  buildings: {
    group: [1, 3],
    kinds: [
      building('hut', 318, 163, [glow(-2, 194, 34, 0.45)]),
      building('ice-palace', 214, 386),
      building('dragon-house', 178, 418, [glow(-46, 58, 38, 0.5), glow(98, 58, 38, 0.5)], false),
    ],
    open: [320, 860],
    sizes: [0.9, 1.05],
  },
  frame: { ceiling: 0x0d57c8, floor: 0x4a5aa8 },
  furniture: {
    group: [1, 2],
    kinds: [
      object('fir', 168, 145, 21),
      object('snowman', 72, 65, 11),
      object('sled', 54, 115, 14),
    ],
    open: [260, 700],
    sizes: [0.88, 1.1],
  },
  ground: 'street',
  layers: ['far', 'mid', 'ceiling'],
  pavementWidth: 780,
};

const CAVE: DistrictLook = {
  ambient: 0xa8b8b2,
  buildings: {
    group: [1, 2],
    kinds: [
      building(
        'train',
        142,
        427,
        [
          glow(-85, 68, 52, 0.4, WARM, falls(50, 1.4, 190)),
          glow(0, 68, 52, 0.4),
          glow(98, 68, 52, 0.4, WARM, falls(50, 1.4, 190)),
        ],
        false,
      ),
      building('mushroom-house', 280, 254, [glow(-39, 127, 40, 0.5), glow(-53, 59, 34, 0.45)]),
      building('station', 232, 247, [glow(0, 188, 50, 0.4, SPIRIT)], false),
    ],
    open: [300, 780],
    sizes: [0.92, 1.05],
  },
  frame: { ceiling: 0x0d2b2e, floor: 0x0c2a30 },
  furniture: {
    group: [1, 2],
    kinds: [
      object('fungi', 88, 91, 16, [glow(0, 60, 50, 0.45, SPIRIT, falls(44, 2, 190, SPIRIT))]),
      object('kiosk', 98, 90, 22),
      object('suitcases', 58, 66, 10),
    ],
    open: [260, 680],
    sizes: [0.92, 1.08],
  },
  ground: 'street',
  layers: ['far', 'mid', 'ceiling'],
  pavementWidth: 1_040,
};

export const DISTRICT_LOOKS: Readonly<Record<District, DistrictLook>> = {
  bridge: BRIDGE,
  castle: CASTLE,
  cave: CAVE,
  forest: FOREST,
  lake: LAKE,
  oldtown: OLD_TOWN,
  rooftops: ROOFTOPS,
  winter: WINTER,
};

/** Size, and speed, of what stands at `rise` on this ground. */
export const getGroundScale = (ground: Ground, rise: number): number =>
  ground === 'water' ? getWaterScale(rise) : getStreetScale(rise);

/** Where the distant strips end: behind the pavement, or at the far shore. */
export const getSceneryRise = (ground: Ground): number =>
  ground === 'water' ? WATER_HORIZON : PAVEMENT_BACK;
