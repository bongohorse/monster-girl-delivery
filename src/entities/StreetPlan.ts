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
    lights: [
      { radius: 40, strength: 0.5, x: -76, y: 178 },
      { radius: 36, strength: 0.45, x: -6, y: 152 },
    ],
    mirrors: true,
    width: 287,
  },
  {
    frame: 'house-c',
    lights: [
      { radius: 92, strength: 0.5, x: -52, y: 54 },
      { radius: 76, strength: 0.4, x: -52, y: 2 },
    ],
    mirrors: false,
    width: 320,
  },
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
const NARROW_GAP = 6;
const ALLEY_GAP = 74;

/**
 * Lines the houses up in an order that looks grown: no house stands next to its twin, some stand
 * wall to wall and some leave an alley open. The same seed always builds the same street.
 */
export const planBuildingRow = (
  kinds: ReadonlyArray<BuildingKind>,
  seed: number,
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
    const gap = roll(2) > 0.68 ? ALLEY_GAP * (0.6 + roll(3)) : NARROW_GAP * roll(3);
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
