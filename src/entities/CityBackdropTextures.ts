import { Textures } from 'phaser';

/**
 * PROTOTYPE dusk city, painted once at load into small tiling pixel textures. Everything stays
 * darker and cooler than couriers, coins and hazards, so scenery never competes with gameplay.
 */
export const BACKDROP_PIXEL_SIZE = 3;

export type BackdropLayerKey = 'mgd-city-far' | 'mgd-city-middle' | 'mgd-city-near' | 'mgd-street';
export const BACKDROP_SKY_KEY = 'mgd-sky';
export const BACKDROP_STARS_KEY = 'mgd-stars';
export const BACKDROP_MOON_KEY = 'mgd-moon';

export const BACKDROP_LAYER_SIZES: Readonly<
  Record<BackdropLayerKey, Readonly<{ height: number; width: number }>>
> = Object.freeze({
  'mgd-city-far': { width: 320, height: 86 },
  'mgd-city-middle': { width: 384, height: 72 },
  'mgd-city-near': { width: 448, height: 44 },
  'mgd-street': { width: 96, height: 10 },
});

type Context = CanvasRenderingContext2D;

/** Presentation-only repeatable numbers; the gameplay random stream is never touched. */
const createScatter = (seed: number): ((minimum: number, maximum: number) => number) => {
  let state = seed;
  return (minimum, maximum) => {
    state = (Math.imul(state, 48_271) + 12_345) & 0x7fff_ffff;
    return minimum + (state % (maximum - minimum + 1));
  };
};

const rect = (context: Context, color: string, x: number, y: number, w: number, h: number) => {
  context.fillStyle = color;
  context.fillRect(x, y, w, h);
};

const paintSpire = (context: Context, color: string, x: number, top: number, width: number) => {
  for (let step = 0; step * 2 < width; step += 1) {
    rect(context, color, x + step, top - step * 2 - 2, width - step * 2, 2);
  }
};

const paintDome = (context: Context, color: string, x: number, top: number, width: number) => {
  const radius = width / 2;
  for (let row = 0; row < radius; row += 1) {
    const half = Math.floor(Math.sqrt(radius * radius - row * row));
    rect(context, color, Math.floor(x + radius - half), top - row - 1, half * 2, 1);
  }
  rect(context, color, Math.floor(x + radius), top - Math.floor(radius) - 5, 1, 6);
};

interface CityStyle {
  readonly body: string;
  readonly edge: string;
  readonly gapMaximum: number;
  readonly heights: readonly [number, number];
  readonly litEvery: number;
  readonly roof: string;
  readonly seed: number;
  readonly widths: readonly [number, number];
  readonly window: string;
  readonly windowDark: string;
}

const paintCity = (
  context: Context,
  { width, height }: Readonly<{ height: number; width: number }>,
  style: Readonly<CityStyle>,
): void => {
  const scatter = createScatter(style.seed);
  let x = 0;
  while (x < width) {
    const buildingWidth = Math.min(width - x, scatter(...style.widths));
    const buildingHeight = scatter(...style.heights);
    const top = height - buildingHeight;
    const kind = scatter(0, 5);
    if (buildingWidth >= 8) {
      if (kind <= 1) paintSpire(context, style.roof, x, top, buildingWidth);
      else if (kind === 2) paintDome(context, style.roof, x, top, buildingWidth);
      else if (kind === 3) {
        // A slim side tower with its own hat keeps the skyline from reading as plain boxes.
        rect(context, style.body, x + 2, top - 9, 6, 9);
        paintSpire(context, style.roof, x + 1, top - 9, 8);
      } else {
        rect(context, style.roof, x, top - 2, buildingWidth, 2);
        if (kind === 5) rect(context, style.roof, x + Math.floor(buildingWidth / 2), top - 9, 1, 7);
      }
    }
    rect(context, style.body, x, top, buildingWidth, buildingHeight);
    rect(context, style.edge, x, top, 1, buildingHeight);
    for (let row = top + 4; row < height - 4; row += 6) {
      for (let column = x + 3; column < x + buildingWidth - 3; column += 5) {
        const roll = scatter(0, 99);
        if (roll < 62) {
          const lit = roll % style.litEvery === 0;
          rect(context, lit ? style.window : style.windowDark, column, row, 2, 3);
        }
      }
    }
    x += buildingWidth + scatter(0, style.gapMaximum);
  }
};

const paintStreet = (context: Context, width: number, height: number): void => {
  rect(context, '#6f6a9e', 0, 0, width, 1);
  rect(context, '#4b4678', 0, 1, width, 2);
  rect(context, '#322e58', 0, 3, width, height - 3);
  for (let x = 0; x < width; x += 24) {
    rect(context, '#272347', x, 1, 1, height - 1);
    rect(context, '#5c578c', x + 6, 5, 12, 1);
  }
};

const paintSky = (context: Context, height: number): void => {
  const bands = [
    '#17163a',
    '#1c1a44',
    '#231f50',
    '#2b255b',
    '#352c66',
    '#41336f',
    '#4e3b76',
    '#5c437a',
    '#6a4c7d',
  ];
  const bandHeight = height / bands.length;
  bands.forEach((color, index) => {
    rect(context, color, 0, Math.floor(index * bandHeight), 2, Math.ceil(bandHeight) + 1);
  });
};

const paintStars = (context: Context, width: number, height: number): void => {
  const scatter = createScatter(4_211);
  for (let index = 0; index < 90; index += 1) {
    const x = scatter(0, width - 1);
    const y = scatter(0, height - 1);
    rect(context, index % 6 === 0 ? '#cfd4ff' : '#7f7fb8', x, y, 1, 1);
  }
};

const paintMoon = (context: Context, size: number): void => {
  const radius = size / 2;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const distance = Math.hypot(x + 0.5 - radius, y + 0.5 - radius);
      if (distance > radius) continue;
      const shade = Math.hypot(x + 0.5 - radius * 1.25, y + 0.5 - radius * 0.8);
      rect(context, shade > radius ? '#a79bcb' : '#d9cfe8', x, y, 1, 1);
    }
  }
  rect(context, '#b8acd6', 9, 8, 3, 2);
  rect(context, '#b8acd6', 15, 14, 4, 3);
  rect(context, '#b8acd6', 8, 17, 2, 2);
};

export const createCityBackdropTextures = (textures: Textures.TextureManager): void => {
  const paint = (
    key: string,
    width: number,
    height: number,
    draw: (context: Context) => void,
  ): void => {
    if (textures.exists(key)) return;
    const texture = textures.createCanvas(key, width, height);
    if (!texture) return;
    draw(texture.getContext());
    texture.refresh();
    texture.setFilter(Textures.FilterMode.NEAREST);
  };

  paint(BACKDROP_SKY_KEY, 2, 180, (context) => paintSky(context, 180));
  paint(BACKDROP_STARS_KEY, 256, 110, (context) => paintStars(context, 256, 110));
  paint(BACKDROP_MOON_KEY, 26, 26, (context) => paintMoon(context, 26));

  const far = BACKDROP_LAYER_SIZES['mgd-city-far'];
  paint('mgd-city-far', far.width, far.height, (context) =>
    paintCity(context, far, {
      body: '#3f3769',
      edge: '#4a4176',
      gapMaximum: 3,
      heights: [28, 62],
      litEvery: 9,
      roof: '#383161',
      seed: 91,
      widths: [14, 28],
      window: '#8d739c',
      windowDark: '#352e5c',
    }),
  );
  const middle = BACKDROP_LAYER_SIZES['mgd-city-middle'];
  paint('mgd-city-middle', middle.width, middle.height, (context) =>
    paintCity(context, middle, {
      body: '#2c2852',
      edge: '#38335f',
      gapMaximum: 12,
      heights: [20, 48],
      litEvery: 5,
      roof: '#24214a',
      seed: 733,
      widths: [18, 36],
      window: '#b98a6d',
      windowDark: '#231f44',
    }),
  );
  const near = BACKDROP_LAYER_SIZES['mgd-city-near'];
  paint('mgd-city-near', near.width, near.height, (context) =>
    paintCity(context, near, {
      body: '#1d1a3c',
      edge: '#2a2650',
      gapMaximum: 40,
      heights: [9, 24],
      litEvery: 7,
      roof: '#181533',
      seed: 5_501,
      widths: [26, 52],
      window: '#8c6a5c',
      windowDark: '#16132f',
    }),
  );
  const street = BACKDROP_LAYER_SIZES['mgd-street'];
  paint('mgd-street', street.width, street.height, (context) =>
    paintStreet(context, street.width, street.height),
  );
};
