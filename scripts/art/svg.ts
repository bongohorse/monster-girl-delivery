/** Shared drawing style: thick dark contour, saturated fill, one glossy light from the upper left. */
export const INK = '#1a0c22';
/** Contour width in logical units. */
export const LINE = 2.4;

export interface Sprite {
  readonly height: number;
  readonly name: string;
  readonly svg: string;
  readonly width: number;
}

let gradientSerial = 0;

export type Stops = ReadonlyArray<readonly [offset: number, color: string, opacity?: number]>;

const renderStops = (stops: Stops): string =>
  stops
    .map(
      ([offset, color, opacity]) =>
        `<stop offset="${offset}" stop-color="${color}"${opacity === undefined ? '' : ` stop-opacity="${opacity}"`}/>`,
    )
    .join('');

/** Collects gradients while a drawing is written, so shapes can name their paint inline. */
export class Paint {
  private readonly defs: string[] = [];

  linear(stops: Stops, x1 = 0, y1 = 0, x2 = 0, y2 = 1): string {
    gradientSerial += 1;
    this.defs.push(
      `<linearGradient id="g${gradientSerial}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${renderStops(stops)}</linearGradient>`,
    );
    return `url(#g${gradientSerial})`;
  }

  radial(stops: Stops, cx = 0.5, cy = 0.5, r = 0.5): string {
    gradientSerial += 1;
    this.defs.push(
      `<radialGradient id="g${gradientSerial}" cx="${cx}" cy="${cy}" r="${r}">${renderStops(stops)}</radialGradient>`,
    );
    return `url(#g${gradientSerial})`;
  }

  blur(deviation: number): string {
    gradientSerial += 1;
    this.defs.push(
      `<filter id="g${gradientSerial}" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="${deviation}"/></filter>`,
    );
    return `url(#g${gradientSerial})`;
  }

  /** Clip region from raw shapes; use it as `clip-path="${…}"`. */
  clip(shapes: string): string {
    gradientSerial += 1;
    this.defs.push(`<clipPath id="g${gradientSerial}">${shapes}</clipPath>`);
    return `url(#g${gradientSerial})`;
  }

  render(): string {
    return `<defs>${this.defs.join('')}</defs>`;
  }
}

/** A sprite drawn around its center. */
export const sprite = (
  name: string,
  width: number,
  height: number,
  draw: (paint: Paint) => string,
): Sprite => {
  const paint = new Paint();
  const body = draw(paint);
  return {
    height,
    name,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${-width / 2} ${-height / 2} ${width} ${height}">${paint.render()}${body}</svg>`,
    width,
  };
};

type Attributes = Readonly<Record<string, number | string>>;

const attributes = (values: Attributes): string =>
  Object.entries(values)
    .map(([key, value]) => ` ${key}="${value}"`)
    .join('');

export const path = (d: string, fill: string, extra: Attributes = {}): string =>
  `<path d="${d}" fill="${fill}"${attributes(extra)}/>`;

/** Filled shape with the common contour. */
export const inked = (d: string, fill: string, width = LINE): string =>
  `<path d="${d}" fill="${fill}" stroke="${INK}" stroke-width="${width}" stroke-linejoin="round" stroke-linecap="round"/>`;

export const circle = (x: number, y: number, r: number, fill: string, extra: Attributes = {}) =>
  `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"${attributes(extra)}/>`;

export const inkedCircle = (x: number, y: number, r: number, fill: string, width = LINE) =>
  circle(x, y, r, fill, { stroke: INK, 'stroke-width': width });

export const ellipse = (
  x: number,
  y: number,
  rx: number,
  ry: number,
  fill: string,
  extra: Attributes = {},
) => `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}"${attributes(extra)}/>`;

export const rect = (
  x: number,
  y: number,
  width: number,
  height: number,
  fill: string,
  radius = 0,
  extra: Attributes = {},
) =>
  `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${radius}" fill="${fill}"${attributes(extra)}/>`;

export const inkedRect = (
  x: number,
  y: number,
  width: number,
  height: number,
  fill: string,
  radius = 0,
  line = LINE,
) => rect(x, y, width, height, fill, radius, { stroke: INK, 'stroke-width': line });

export const line = (d: string, color: string, width: number, extra: Attributes = {}): string =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"${attributes(extra)}/>`;

export const group = (transform: string, body: string, extra: Attributes = {}): string =>
  `<g transform="${transform}"${attributes(extra)}>${body}</g>`;

/** Heart centered on the origin; `size` is its full width. */
export const heartPath = (size: number, x = 0, y = 0): string => {
  const s = size / 20;
  return `M${x} ${y + 9 * s}C${x - 13 * s} ${y + 1 * s} ${x - 11 * s} ${y - 9 * s} ${x - 5 * s} ${y - 9 * s}C${x - 2 * s} ${y - 9 * s} ${x} ${y - 7 * s} ${x} ${y - 4.5 * s}C${x} ${y - 7 * s} ${x + 2 * s} ${y - 9 * s} ${x + 5 * s} ${y - 9 * s}C${x + 11 * s} ${y - 9 * s} ${x + 13 * s} ${y + 1 * s} ${x} ${y + 9 * s}Z`;
};

/** Regular star or spiked wheel around the origin. */
export const starPath = (
  points: number,
  outer: number,
  inner: number,
  rotation = -Math.PI / 2,
): string => {
  const steps: string[] = [];
  for (let index = 0; index < points * 2; index += 1) {
    const radius = index % 2 === 0 ? outer : inner;
    const angle = rotation + (index * Math.PI) / points;
    steps.push(`${(Math.cos(angle) * radius).toFixed(2)} ${(Math.sin(angle) * radius).toFixed(2)}`);
  }
  return `M${steps.join('L')}Z`;
};

/** Small deterministic generator for decorative variation; the art never touches gameplay seeds. */
export const createRandom = (seed: number) => {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  return {
    between: (from: number, to: number): number => from + (to - from) * next(),
    chance: (share: number): boolean => next() < share,
    next,
    pick: <T>(items: ReadonlyArray<T>): T => items[Math.floor(next() * items.length)] as T,
  };
};
