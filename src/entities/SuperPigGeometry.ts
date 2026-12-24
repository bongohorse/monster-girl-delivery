import { add, cross, dot, type Point, subtract, unit } from './Points';

/**
 * The super piggy bank as a real body, modelled after the painted one: x runs towards its snout, y
 * up, z to the viewer when it flies past. Lengths are logical units around its middle.
 */

/** Points shared by triangles, in the form `World3D.createGeometry` takes them. */
export interface PigShape {
  readonly colors: number[];
  readonly indices: number[];
  readonly normals: number[];
  readonly vertices: number[];
}

export interface SuperPig {
  readonly body: PigShape;
  /** A little larger and inside out: only its rim stays visible, as the dark line of a painting. */
  readonly outline: PigShape;
}

/** Colors by how much a surface turns to the light, from the shade to the brightest spot. */
type Ramp = ReadonlyArray<readonly [light: number, color: number]>;
type Paint = Ramp | number;

const GOLD: Ramp = [
  [0, 0xa84a0c],
  [0.25, 0xd9780f],
  [0.5, 0xf6a81a],
  [0.75, 0xffd03a],
  [0.92, 0xffe77a],
  [1, 0xfff6c4],
];
const HORN: Ramp = [
  [0, 0xb59a78],
  [0.5, 0xead9b8],
  [1, 0xfffbea],
];
const EYE = { iris: 0x9a5a1c, pupil: 0x1c0d04, shine: 0xffffff, white: 0xfffdf4 } as const;
const SHINE = 0xfffdf0;
const DARK = { mouth: 0x4a1a06, nostril: 0x6a2606, slot: 0x5a2006 } as const;
/** The light of the paintings comes from the upper left, from the side of the viewer. */
const LIGHT = unit([-0.45, 0.8, 0.55]);

const BODY: Point = [58, 44, 44];
const SIDES = [-1, 1] as const;

const paintOf = (paint: Paint, normal: Point): number => {
  if (typeof paint === 'number') return paint;
  const light = 0.5 + 0.5 * dot(normal, LIGHT);
  const above = Math.max(
    1,
    paint.findIndex(([stop]) => stop >= light),
  );
  const [from, dark] = paint[above - 1] ?? [0, 0];
  const [to, bright] = paint[above] ?? [1, dark];
  const share = Math.max(0, Math.min(1, (light - from) / (to - from)));
  return [16, 8, 0].reduce((color, shift) => {
    const start = (dark >> shift) & 255;
    return color | (Math.round(start + (((bright >> shift) & 255) - start) * share) << shift);
  }, 0);
};

/** Three directions at right angles; the second one points along `axis`. */
const createAxes = (axis: Point): readonly [Point, Point, Point] => {
  const up = unit(axis);
  const side = unit(cross(up, Math.abs(up[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1]));
  return [side, up, cross(side, up)];
};
const UPRIGHT = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
] as const satisfies readonly [Point, Point, Point];

interface Surface {
  /** The point inside that the surface at `u` turns its back to. */
  readonly core: (u: number) => Point;
  /** Width of the dark line; 0 for details that lie on another surface. */
  readonly line: number;
  readonly paint: Paint;
  readonly steps: readonly [u: number, v: number];
  readonly at: (u: number, v: number) => Point;
}

const createShape = (): PigShape => ({ colors: [], indices: [], normals: [], vertices: [] });

/** Bends a sheet of small triangles into the shape that `at` describes. */
const addSurface = (
  { body, outline }: SuperPig,
  { at, core, line, paint, steps }: Readonly<Surface>,
): void => {
  const [columns, rows] = steps;
  const step = 1e-3;
  const inside = (value: number): number => Math.max(step, Math.min(1 - step, value));
  const points: Array<Readonly<{ normal: Point; point: Point }>> = [];
  const first = body.vertices.length / 3;
  const firstOutline = outline.vertices.length / 3;
  for (let column = 0; column <= columns; column += 1) {
    for (let row = 0; row <= rows; row += 1) {
      const u = inside(column / columns);
      const v = inside(row / rows);
      const point = at(column / columns, row / rows);
      let normal = unit(
        cross(
          subtract(at(u + step, v), at(u - step, v)),
          subtract(at(u, v + step), at(u, v - step)),
        ),
      );
      if (dot(normal, subtract(at(u, v), core(u))) < 0) {
        normal = [-normal[0], -normal[1], -normal[2]];
      }
      points.push({ normal, point });
      body.vertices.push(...point);
      body.normals.push(...normal);
      body.colors.push(paintOf(paint, normal));
      if (line > 0) {
        outline.vertices.push(...add(point, normal, line));
        outline.normals.push(...normal);
        outline.colors.push(0xffffff);
      }
    }
  }
  const addTriangle = (a: number, b: number, c: number): void => {
    const [one, two, three] = [points[a], points[b], points[c]];
    if (!one || !two || !three) return;
    const face = cross(subtract(two.point, one.point), subtract(three.point, one.point));
    // Both ends of a rounded surface close in a single point.
    if (Math.hypot(...face) < 1e-6) return;
    const [second, third] = dot(face, one.normal) < 0 ? [c, b] : [b, c];
    body.indices.push(first + a, first + second, first + third);
    if (line > 0) {
      outline.indices.push(firstOutline + a, firstOutline + third, firstOutline + second);
    }
  };
  for (let column = 0; column < columns; column += 1) {
    for (let row = 0; row < rows; row += 1) {
      const here = column * (rows + 1) + row;
      const next = here + rows + 1;
      addTriangle(here, next, next + 1);
      addTriangle(here, next + 1, here + 1);
    }
  }
};

const addBall = (
  pig: SuperPig,
  center: Point,
  size: Point,
  paint: Paint,
  line = 0,
  axes: readonly [Point, Point, Point] = UPRIGHT,
  detail = 12,
): void =>
  addSurface(pig, {
    at: (u, v) => {
      const down = u * Math.PI;
      const around = v * Math.PI * 2;
      return add(
        add(
          add(center, axes[0], Math.sin(down) * Math.cos(around) * size[0]),
          axes[1],
          Math.cos(down) * size[1],
        ),
        axes[2],
        Math.sin(down) * Math.sin(around) * size[2],
      );
    },
    core: () => center,
    line,
    paint,
    steps: [detail, detail + 6],
  });

/** A tube along `path`, as thick as `radius` says at each place. */
const addTube = (
  pig: SuperPig,
  path: (u: number) => Point,
  radius: (u: number) => number,
  paint: Paint,
  line: number,
  detail = 20,
): void =>
  addSurface(pig, {
    at: (u, v) => {
      const way = subtract(path(Math.min(1, u + 1e-3)), path(Math.max(0, u - 1e-3)));
      const [side, , front] = createAxes(way);
      const around = v * Math.PI * 2;
      return add(
        add(path(u), side, Math.cos(around) * radius(u)),
        front,
        Math.sin(around) * radius(u),
      );
    },
    core: path,
    line,
    paint,
    steps: [detail, 14],
  });

/** Full thickness up to `from`, then a rounded end. */
const roundEnd = (u: number, from: number): number =>
  u < from ? 1 : Math.sqrt(Math.max(0, 1 - ((u - from) / (1 - from)) ** 2));

const addBody = (pig: SuperPig): void => {
  addBall(pig, [0, 0, 0], BODY, GOLD, 3, UPRIGHT, 32);
  for (const x of [-30, 26]) {
    for (const side of SIDES) {
      addTube(
        pig,
        (u) => [x - u * 5, -30 - u * 24, side * 22],
        (u) => (9 + u * 1.6) * roundEnd(u, 0.9),
        GOLD,
        2.4,
      );
    }
  }
  // The curled tail.
  addTube(
    pig,
    (u) => {
      const turn = u * Math.PI * 3.1;
      const width = 9 * (1 - u * 0.35);
      return [-56 - u * 20, 6 + Math.sin(turn) * width, Math.cos(turn) * width - 9];
    },
    (u) => 4.6 * (1 - u * 0.55) * Math.min(1, (1 - u) * 12 + 0.02),
    GOLD,
    2.2,
    44,
  );
  addBall(pig, [-10, 43.4, 0], [17, 1.6, 3.2], DARK.slot);
  // Spots of light, lying flat on the body.
  const spots: ReadonlyArray<readonly [Point, Point]> = [
    [
      [-0.42, 0.62, 0.66],
      [13, 1.2, 6.5],
    ],
    [
      [-0.72, 0.36, 0.6],
      [4, 1, 3.2],
    ],
    [
      [0.1, 0.72, -0.68],
      [9, 1.2, 5],
    ],
  ];
  for (const [direction, size] of spots) {
    const [x, y, z] = unit(direction);
    const reach = Math.hypot(x / BODY[0], y / BODY[1], z / BODY[2]);
    const at: Point = [x / reach, y / reach, z / reach];
    const normal = unit([at[0] / BODY[0] ** 2, at[1] / BODY[1] ** 2, at[2] / BODY[2] ** 2]);
    addBall(pig, add(at, normal, 0.4), size, SHINE, 0, createAxes(normal), 14);
  }
};

const addFace = (pig: SuperPig): void => {
  addTube(
    pig,
    (u) => [50 + u * 24, -1, 0],
    (u) => (19 - u * 1.5) * roundEnd(u, 0.88),
    GOLD,
    2.4,
    26,
  );
  for (const side of SIDES) {
    addBall(pig, [73.4, 0, side * 6], [1.6, 6, 3], DARK.nostril);

    const root: Point = [22, 30, side * 24];
    const [across, up, front] = createAxes([0.05, 1, side * 0.42]);
    addSurface(pig, {
      at: (u, v) => {
        const around = v * Math.PI * 2;
        const opening = Math.sin(Math.min(1, u * 1.35) * Math.PI * 0.5 + 0.35) * (1 - u ** 2.2);
        return add(
          add(add(root, up, u * 34), across, Math.cos(around) * opening * 14.2),
          front,
          Math.sin(around) * opening * 6.3,
        );
      },
      core: (u) => add(root, up, u * 34),
      line: 2.6,
      paint: GOLD,
      steps: [16, 18],
    });
    addTube(
      pig,
      (u) => [42 + u * 10 - u * u * 9, 30 + u * 20, side * (13 + u * 5 - u * u * 4)],
      (u) => 6.4 * (1 - u) + 0.3,
      HORN,
      2.2,
      16,
    );

    const look = createAxes([0.82, 0.3, side * 0.62]);
    const eye: Point = [44, 15, side * 24];
    /** A little out of the eye, towards the middle of the face. */
    const inEye = (out: number, x: number, y: number, z: number): Point =>
      add(add(eye, look[1], out), [x, y, side * z]);
    addBall(pig, eye, [10.5, 5, 11.5], EYE.white, 2.2, look, 18);
    addBall(pig, inEye(3.2, 0.5, -1, -2), [6, 3.4, 6.4], EYE.iris, 0, look, 14);
    addBall(pig, inEye(5.4, 0.6, -1, -2), [3.6, 2.2, 3.8], EYE.pupil, 0, look, 12);
    addBall(pig, inEye(7, 0.2, 1.6, -0.2), [1.4, 0.9, 1.4], EYE.shine, 0, look, 8);
    // Its brows come down to the snout: a cheeky look.
    addTube(
      pig,
      (u) => [43.5 + (1 - u) * 5, 25.5 - (1 - u) * 5, side * (14 + u * 18)],
      (u) => 3.4 * Math.sin(Math.PI * (0.12 + u * 0.76)),
      GOLD,
      1.8,
      12,
    );
  }
  addTube(
    pig,
    (u) => {
      const angle = -0.95 + u * 1.9;
      const wide = Math.abs(angle);
      return [50 - wide ** 2 * 5, -20 + wide ** 2.2 * 8, Math.sin(angle) * 27];
    },
    (u) => 1.3 * Math.sin(Math.PI * (0.05 + u * 0.9)),
    DARK.mouth,
    0,
  );
};

export const createSuperPig = (): Readonly<SuperPig> => {
  const pig: SuperPig = { body: createShape(), outline: createShape() };
  addBody(pig);
  addFace(pig);
  return pig;
};
