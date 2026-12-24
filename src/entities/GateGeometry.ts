/**
 * A gate of cut stones across the street, seen by a real camera. Lengths are logical units: x runs
 * with the street, y counts up from it, z points to the viewer with the feet line at 0.
 */

type Point = readonly [x: number, y: number, z: number];

/** Triangles in the form `World3D.createGeometry` takes them. */
export interface GateShape {
  readonly colors: number[];
  readonly normals: number[];
  readonly uvs: number[];
  readonly vertices: number[];
}

export interface GateHalf {
  /** Snow, moss or tiles on everything that faces up. */
  readonly caps: GateShape;
  readonly lamps: GateShape;
  /** The dark line around every stone, which keeps the painted look. */
  readonly outlines: GateShape;
  readonly stones: GateShape;
}

/** Where the lamps hang, for light and glow. */
export const GATE_LAMPS = { back: [0, 184, -42], front: [0, 184, 92] } as const;

/** Half the way between the pillars. The pavement lies between them. */
const OPENING = 54;
const PILLAR = { depth: 26, width: 32 } as const;
/** The middle of the back pillar. */
export const GATE_BACK = -(OPENING + PILLAR.depth / 2);
/** Space both halves need: along the street to either side, and in depth from far to near. */
export const GATE_HALF_WIDTH = 27;
export const GATE_REACH = { back: [-88, 20], front: [-4, 106] } as const;
/** The front pillar starts below the screen, because it stands in front of the pavement. */
const PILLAR_FOOT = { back: 0, front: -74 } as const;
const SPRING = 326;
const RING = 26;
const RING_STONES = 9;
const COURSE = 37;
const GAP = 1.2;
const BEVEL = 3.2;
const OUTLINE = 1.5;
/** One face shows at most this much of the painted stone. */
const STONE_TEXTURE = 50;

const FACES = [
  [0, 1, 3, 2],
  [4, 5, 7, 6],
  [0, 1, 5, 4],
  [2, 3, 7, 6],
  [0, 2, 6, 4],
  [1, 3, 7, 5],
] as const;

const add = (a: Point, b: Point, share = 1): Point => [
  a[0] + b[0] * share,
  a[1] + b[1] * share,
  a[2] + b[2] * share,
];
const subtract = (a: Point, b: Point): Point => add(a, b, -1);
const dot = (a: Point, b: Point): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Point, b: Point): Point => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (a: Point): Point => {
  const length = Math.hypot(...a) || 1;
  return [a[0] / length, a[1] / length, a[2] / length];
};
const middleOf = (points: ReadonlyArray<Point>): Point =>
  points.reduce<Point>((sum, point) => add(sum, point, 1 / points.length), [0, 0, 0]);

/** Always the same scatter, so every gate is built from the same stones. */
const scatter = (seed: number): number => {
  const value = Math.sin(seed * 127.1) * 43_758.545;
  return value - Math.floor(value);
};
const grey = (share: number): number => {
  const channel = Math.round(255 * share);
  return (channel << 16) | (channel << 8) | channel;
};

const createShape = (): GateShape => ({ colors: [], normals: [], uvs: [], vertices: [] });

/** Adds a flat polygon that faces away from `inside`, or towards it for outlines. */
const addPolygon = (
  shape: GateShape,
  points: ReadonlyArray<Point>,
  inside: Point,
  color: number,
  inward = false,
): void => {
  const [first, second, third] = points;
  if (!first || !second || !third) return;
  let normal = unit(cross(subtract(second, first), subtract(third, first)));
  const away = dot(normal, subtract(middleOf(points), inside)) > 0;
  const ordered = away === inward ? [...points].reverse() : points;
  if (away === inward) normal = [-normal[0], -normal[1], -normal[2]];
  const steep = Math.abs(normal[1]) > 0.8;
  const sideways = !steep && Math.abs(normal[0]) > 0.7;
  for (let index = 1; index + 1 < ordered.length; index += 1) {
    for (const point of [ordered[0], ordered[index], ordered[index + 1]]) {
      if (!point) continue;
      const [x, y, z] = subtract(point, inside);
      const across = (sideways ? z : x) / STONE_TEXTURE + 0.5;
      const down = 0.5 - (steep ? -z : y) / STONE_TEXTURE;
      shape.vertices.push(...point);
      shape.normals.push(...normal);
      shape.uvs.push(Math.min(1, Math.max(0, across)), Math.min(1, Math.max(0, down)));
      shape.colors.push(color);
    }
  }
};

/**
 * A stone between eight corners with all edges cut off. Corner numbers are bits: 1 for the far end
 * in x, 2 for the upper one, 4 for the one closer to the viewer.
 */
const addStone = (
  shape: GateShape,
  corners: ReadonlyArray<Point>,
  color: number,
  bevel: number,
): void => {
  const inside = middleOf(corners);
  /** Each corner as every one of its three faces has it, moved in from both edges. */
  const cut = new Map<string, Point>();
  FACES.forEach((face, faceIndex) => {
    const points = face.map((corner, at) => {
      const here = corners[corner] ?? inside;
      const before = corners[face[(at + 3) % 4] ?? 0] ?? inside;
      const after = corners[face[(at + 1) % 4] ?? 0] ?? inside;
      const moved = add(
        add(here, unit(subtract(before, here)), bevel),
        unit(subtract(after, here)),
        bevel,
      );
      cut.set(`${faceIndex}:${corner}`, moved);
      return moved;
    });
    addPolygon(shape, points, inside, color);
  });
  const facesOf = (...wanted: number[]): number[] =>
    FACES.flatMap((face, index) =>
      wanted.every((corner) => (face as ReadonlyArray<number>).includes(corner)) ? [index] : [],
    );
  const at = (face: number | undefined, corner: number): Point =>
    cut.get(`${face}:${corner}`) ?? inside;
  for (let corner = 0; corner < 8; corner += 1) {
    addPolygon(
      shape,
      facesOf(corner).map((face) => at(face, corner)),
      inside,
      color,
    );
    for (const bit of [1, 2, 4]) {
      const other = corner | bit;
      if (other === corner) continue;
      const [first, second] = facesOf(corner, other);
      addPolygon(
        shape,
        [at(first, corner), at(first, other), at(second, other), at(second, corner)],
        inside,
        color,
      );
    }
  }
};

/** The same stone a little larger and inside out: only its rim stays visible. */
const addOutline = (shape: GateShape, corners: ReadonlyArray<Point>): void => {
  const inside = middleOf(corners);
  const grown = corners.map((corner) =>
    add(corner, unit(subtract(corner, inside)), OUTLINE * Math.sqrt(3)),
  );
  for (const face of FACES) {
    addPolygon(
      shape,
      face.map((corner) => grown[corner] ?? inside),
      inside,
      0xffffff,
      true,
    );
  }
};

const box = (
  center: Point,
  width: number,
  height: number,
  depth: number,
  top: Readonly<{ depth: number; width: number }> = { depth: 1, width: 1 },
): Point[] =>
  Array.from({ length: 8 }, (_, corner): Point => {
    const upper = (corner & 2) !== 0;
    const x = ((corner & 1 ? 1 : -1) * width * (upper ? top.width : 1)) / 2;
    const z = ((corner & 4 ? 1 : -1) * depth * (upper ? top.depth : 1)) / 2;
    return add(center, [x, upper ? height / 2 : -height / 2, z]);
  });

/** `angle` counts from straight up towards the viewer. */
const wedge = (width: number, inner: number, outer: number, from: number, to: number): Point[] =>
  Array.from({ length: 8 }, (_, corner): Point => {
    const radius = corner & 2 ? outer : inner;
    const edge = (corner & 4 ? -GAP : GAP) / 2 / radius;
    const angle = (corner & 4 ? to : from) + edge;
    return [
      ((corner & 1 ? 1 : -1) * width) / 2,
      SPRING + Math.cos(angle) * radius,
      Math.sin(angle) * radius,
    ];
  });

/** One pillar with its half of the arch. The keystone belongs to the back. */
export const createGateHalf = (side: 'back' | 'front'): Readonly<GateHalf> => {
  const half: GateHalf = {
    caps: createShape(),
    lamps: createShape(),
    outlines: createShape(),
    stones: createShape(),
  };
  const sign = side === 'front' ? 1 : -1;
  const middle = sign * (OPENING + PILLAR.depth / 2);
  let count = side === 'front' ? 40 : 0;
  const lay = (corners: ReadonlyArray<Point>, bevel = BEVEL): void => {
    count += 1;
    addStone(half.stones, corners, grey(0.8 + scatter(count) * 0.2), bevel);
    addOutline(half.outlines, corners);
  };
  const cap = (corners: ReadonlyArray<Point>): void => {
    addStone(half.caps, corners, 0xffffff, 2);
    addOutline(half.outlines, corners);
  };

  let foot: number = PILLAR_FOOT[side];
  const plinth = foot + (side === 'front' ? 88 : 26);
  while (foot < plinth - 1) {
    const height = Math.min(26, plinth - foot);
    lay(box([0, foot + height / 2, middle], PILLAR.width + 14, height - GAP, PILLAR.depth + 8));
    foot += height;
  }
  const courses = Math.round((SPRING - 14 - foot) / COURSE);
  const height = (SPRING - 14 - foot) / courses;
  for (let course = 0; course < courses; course += 1) {
    const wide = scatter(count + 7) * 3 - 1.5;
    lay(
      box(
        [0, foot + height * (course + 0.5), middle],
        PILLAR.width + wide,
        height - GAP,
        PILLAR.depth + wide / 2,
      ),
    );
  }
  lay(
    box([0, SPRING - 7, middle], PILLAR.width + 4, 14 - GAP, PILLAR.depth + 2, {
      depth: 1.3,
      width: 1.3,
    }),
  );
  for (let index = 0; index < RING_STONES; index += 1) {
    const step = Math.PI / RING_STONES;
    const from = -Math.PI / 2 + index * step;
    const keystone = index === (RING_STONES - 1) / 2;
    if (keystone ? side === 'front' : Math.sign(from + step / 2) !== sign) continue;
    const width = PILLAR.width + (keystone ? 8 : index % 2 ? 0 : -4);
    const outer = OPENING + RING + (keystone ? 9 : 0);
    lay(wedge(width, OPENING - (keystone ? 5 : 0), outer, from, from + step));
    if (index > 1 && index < RING_STONES - 2) {
      cap(wedge(width + 4, outer + 0.5, outer + 7, from - 0.01, from + step + 0.01));
    }
  }
  cap(
    box([0, plinth + 2, middle + sign * -PILLAR.depth * 0.5], PILLAR.width + 15, 5, 12, {
      depth: 0.6,
      width: 0.95,
    }),
  );

  const [x, y, z] = GATE_LAMPS[side];
  const gap = z - (middle + PILLAR.depth / 2);
  addStone(half.lamps, box([x, y, z], 9, 15, 8, { depth: 1.25, width: 1.25 }), 0xffffff, 1.5);
  addOutline(half.outlines, box([x, y, z], 10, 16, 9, { depth: 1.25, width: 1.25 }));
  const iron = 0x8a86a8;
  const roof = box([x, y + 12, z], 18, 9, 16, { depth: 0.2, width: 0.2 });
  const floor = box([x, y - 9.5, z], 12, 4, 11);
  const arm = box([x, y + 20, z - gap / 2], 5, 5, gap + 6);
  for (const piece of [roof, floor, arm]) {
    addStone(half.stones, piece, iron, 0.8);
    addOutline(half.outlines, piece);
  }
  return half;
};
