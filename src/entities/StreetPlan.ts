import { decorHash } from './DecorHash';

/** Light around a lamp or window; relative to the middle of the ground line, y counts upwards. */
export interface BuildingLight {
  readonly color: number;
  readonly radius: number;
  /** What of it falls on the pavement; a window high up lights nothing there. */
  readonly street?: Readonly<{ color: number; height: number; intensity: number; radius: number }>;
  readonly strength: number;
  readonly x: number;
  readonly y: number;
}

/** Something painted that stands on the ground, in logical units at the size the screen shows. */
export interface BuildingKind {
  /** Name in the atlas of its district. */
  readonly frame: string;
  readonly height: number;
  readonly lights: ReadonlyArray<BuildingLight>;
  /** Houses with a sign or a lopsided silhouette that must not be mirrored say no. */
  readonly mirrors: boolean;
  /** How far behind the feet line it stands. What stands closer passes faster. */
  readonly rise: number;
  readonly width: number;
}

type Range = readonly [from: number, to: number];

/** How a row grows: groups of neighbours with open country between them. */
export interface RowPlan {
  /** Some neighbours leave a passage; the others stand wall to wall. */
  readonly alley?: Readonly<{ share: number; width: Range }>;
  readonly group: Range;
  readonly kinds: ReadonlyArray<BuildingKind>;
  readonly open: Range;
  readonly sizes: Range;
}

interface PlannedBuilding {
  readonly flipX: boolean;
  readonly kind: BuildingKind;
  /** Speed of its place on the ground: things further back pass more slowly. */
  readonly scale: number;
  readonly size: number;
  readonly tint: number;
  /** Run distance of its middle, counted from the start of the row. */
  readonly x: number;
}

export interface BuildingRow {
  readonly buildings: ReadonlyArray<PlannedBuilding>;
  /** The row repeats after this run distance. */
  readonly length: number;
}

/** Slight shifts in color, so a returning house is not the same picture again. */
const TINTS = [0xffffff, 0xe6dcff, 0xd9e8ff, 0xffe9f2, 0xe2e2f2] as const;
/** Neighbours that stand wall to wall still keep this much air. */
const WALL_GAP: Range = [0, 8];

/**
 * Lines things up in an order that looks grown: nothing stands next to its twin, groups differ in
 * size, and between them the view is open. The same seed always builds the same street.
 */
export const planBuildingRow = (
  { alley, group, kinds, open, sizes }: Readonly<RowPlan>,
  seed: number,
  length: number,
  scaleAt: (rise: number) => number,
): Readonly<BuildingRow> => {
  if (kinds.length === 0) return { buildings: [], length };
  const buildings: PlannedBuilding[] = [];
  let x = 0;
  let left = 0;
  for (let index = 0; ; index += 1) {
    const roll = (salt: number, [from, to]: Range = [0, 1]): number =>
      from + (to - from) * decorHash(seed * 7_919 + index * 13 + salt);
    const before = buildings[index - 1]?.kind;
    // A kind may be listed twice to appear more often, but never as its own neighbour.
    const free = kinds.filter(({ frame }) => frame !== before?.frame);
    const choice = free.length > 0 ? free : kinds;
    const kind = choice[Math.floor(roll(1) * choice.length)] ?? kinds[0];
    if (!kind) break;
    if (left === 0) {
      left = Math.round(roll(6, [group[0] - 0.49, group[1] + 0.49]));
      x += roll(7, open) / (index === 0 ? 2 : 1);
    } else {
      const passage = alley && roll(2) < alley.share ? alley.width : WALL_GAP;
      x += roll(3, passage);
    }
    left -= 1;
    const size = roll(8, sizes);
    const scale = scaleAt(kind.rise);
    // Distant things pass more slowly, so the same picture covers more of the run.
    const half = (kind.width * size) / scale / 2;
    if (x + half * 2 > length) break;
    buildings.push({
      flipX: kind.mirrors && roll(4) > 0.5,
      kind,
      scale,
      size,
      tint: TINTS[Math.floor(roll(5) * TINTS.length)] ?? TINTS[0],
      x: x + half,
    });
    x += half * 2;
  }
  return { buildings, length };
};
