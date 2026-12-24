import { decorHash } from './DecorHash';

/** Warm light around a lit window; relative to the middle of the ground line, y counts upwards. */
export interface BuildingLight {
  readonly radius: number;
  readonly strength: number;
  readonly x: number;
  readonly y: number;
}

/** A painted building: its frame in the scenery atlas and the ground it covers, in logical units. */
export interface BuildingKind {
  readonly frame: string;
  readonly lights: ReadonlyArray<BuildingLight>;
  /** Houses with a sign or a lopsided silhouette that must not be mirrored say no. */
  readonly mirrors: boolean;
  readonly width: number;
}

export const OLD_TOWN_BUILDINGS: ReadonlyArray<BuildingKind> = [
  {
    frame: 'house-a',
    lights: [{ radius: 40, strength: 0.5, x: 25, y: 203 }],
    mirrors: true,
    width: 167,
  },
  {
    frame: 'house-b',
    lights: [{ radius: 40, strength: 0.5, x: -80, y: 180 }],
    mirrors: true,
    width: 287,
  },
  {
    frame: 'house-c',
    lights: [
      { radius: 92, strength: 0.5, x: -56, y: 58 },
      { radius: 76, strength: 0.4, x: -56, y: 4 },
    ],
    mirrors: true,
    width: 325,
  },
  {
    frame: 'house-d',
    lights: [
      { radius: 30, strength: 0.45, x: -95, y: 38 },
      { radius: 30, strength: 0.45, x: 145, y: 67 },
    ],
    mirrors: true,
    width: 390,
  },
];

/** Street furniture in front of the houses, planned and drawn like them. */
export const OLD_TOWN_FURNITURE: ReadonlyArray<BuildingKind> = [
  {
    frame: 'lantern',
    lights: [{ radius: 66, strength: 0.5, x: 18, y: 121 }],
    mirrors: true,
    width: 63,
  },
  { frame: 'tree', lights: [], mirrors: true, width: 133 },
  { frame: 'stall', lights: [], mirrors: true, width: 193 },
  { frame: 'crates', lights: [], mirrors: true, width: 90 },
];

export interface PlannedBuilding {
  readonly flipX: boolean;
  readonly frame: string;
  readonly halfWidth: number;
  readonly lights: ReadonlyArray<BuildingLight>;
  readonly tint: number;
  /** Center on the ground line. */
  readonly x: number;
}

export interface BuildingRow {
  readonly buildings: ReadonlyArray<PlannedBuilding>;
  /** The row repeats after this length. */
  readonly length: number;
}

/** Slight shifts in color, so a returning house is not the same picture again. */
const TINTS = [0xffffff, 0xe6dcff, 0xd9e8ff, 0xffe9f2, 0xe2e2f2] as const;
const ROW_COUNT = 26;

export interface RowSpacing {
  /** Typical width of a wide gap. */
  readonly alley: number;
  /** Share of gaps that are wide. */
  readonly alleyShare: number;
  readonly narrow: number;
}
const HOUSE_SPACING: Readonly<RowSpacing> = { alley: 74, alleyShare: 0.32, narrow: 6 };
/** Furniture stands alone: most of every house stays visible. */
export const FURNITURE_SPACING: Readonly<RowSpacing> = { alley: 300, alleyShare: 1, narrow: 0 };

/**
 * Lines the houses up in an order that looks grown: no house stands next to its twin, some stand
 * wall to wall and some leave an alley open. The same seed always builds the same street.
 */
export const planBuildingRow = (
  kinds: ReadonlyArray<BuildingKind>,
  seed: number,
  spacing: Readonly<RowSpacing> = HOUSE_SPACING,
): Readonly<BuildingRow> => {
  const buildings: PlannedBuilding[] = [];
  const order: BuildingKind[] = [];
  let x = 0;
  for (let index = 0; index < ROW_COUNT; index += 1) {
    const roll = (salt: number): number => decorHash(seed * 7_919 + index * 13 + salt);
    const last = index === ROW_COUNT - 1;
    const free = kinds.filter((kind) => kind !== order[index - 1] && !(last && kind === order[0]));
    const kind = free[Math.floor(roll(1) * free.length)] ?? kinds[0];
    if (!kind) break;
    order.push(kind);
    const gap =
      roll(2) > 1 - spacing.alleyShare ? spacing.alley * (0.6 + roll(3)) : spacing.narrow * roll(3);
    buildings.push({
      flipX: kind.mirrors && roll(4) > 0.5,
      frame: kind.frame,
      halfWidth: kind.width / 2,
      lights: kind.lights,
      tint: TINTS[Math.floor(roll(5) * TINTS.length)] ?? TINTS[0],
      x: x + kind.width / 2,
    });
    x += kind.width + gap;
  }
  return { buildings, length: x };
};
