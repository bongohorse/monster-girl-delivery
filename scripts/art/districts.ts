import {
  circle,
  createRandom,
  ellipse,
  group,
  heartPath,
  line,
  Paint,
  path,
  rect,
  type Sprite,
  sprite,
  starPath,
} from './svg';

/**
 * Backdrops of the four districts. Every layer is a horizontally repeating strip. Scenery stays
 * cooler, darker and softer than hazards and coins and carries no black contour, so the play plane
 * always reads first.
 */
export const DISTRICT_NAMES = ['oldtown', 'metro', 'depot', 'rooftops'] as const;
export type DistrictName = (typeof DISTRICT_NAMES)[number];
export type DistrictLayerName = 'ceiling' | 'far' | 'floor' | 'mid' | 'near';

export interface DistrictLayer {
  readonly district: DistrictName;
  readonly height: number;
  readonly layer: DistrictLayerName;
  /** Texture pixels per logical unit; distance is allowed to be softer. */
  readonly scale: number;
  readonly svg: string;
  readonly width: number;
}

const FAR_SCALE = 1.25;
const MID_SCALE = 1.5;
const NEAR_SCALE = 2;
const PLANE_SCALE = 2.25;
/** Scenery behind the corridor, from its top edge to the street. */
const WALL_HEIGHT = 390;
const FAR_HEIGHT = 430;
const FLOOR_HEIGHT = 72;
const CEILING_HEIGHT = 44;

const createLayer = (
  district: DistrictName,
  layer: DistrictLayerName,
  width: number,
  height: number,
  scale: number,
  draw: (paint: Paint) => Readonly<{ backdrop?: string; tiled: string }>,
): DistrictLayer => {
  const paint = new Paint();
  const { backdrop = '', tiled } = draw(paint);
  const wrapped = [-width, 0, width].map((x) => group(`translate(${x} 0)`, tiled)).join('');
  return {
    district,
    height,
    layer,
    scale,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${paint.render()}${backdrop}${wrapped}</svg>`,
    width,
  };
};

const cloud = (x: number, y: number, size: number, fill: string, opacity: number): string =>
  group(
    `translate(${x} ${y}) scale(${size})`,
    path(
      'M-60 12Q-64 -4 -44 -6Q-40 -24 -20 -20Q-8 -38 14 -26Q32 -30 36 -12Q58 -12 58 6Q58 12 50 12Z',
      fill,
      { opacity },
    ),
  );

const softGlow = (
  paint: Paint,
  x: number,
  y: number,
  radius: number,
  color: string,
  opacity: number,
): string =>
  circle(
    x,
    y,
    radius,
    paint.radial([
      [0, color, opacity],
      [0.5, color, opacity * 0.35],
      [1, color, 0],
    ]),
  );

/* ------------------------------------------------------------------ old town at night */

const oldTownHouse = (
  paint: Paint,
  random: ReturnType<typeof createRandom>,
  x: number,
  width: number,
  height: number,
  colors: Readonly<{
    beam: string;
    lit: string;
    roof: string;
    roofEdge: string;
    shade: string;
    wall: string;
    window: string;
  }>,
  base: number,
): string => {
  const top = base - height;
  const roof = width * random.between(0.42, 0.62);
  const wall = paint.linear([
    [0, colors.wall],
    [1, colors.shade],
  ]);
  const parts = [
    rect(x, top, width, height, wall),
    // Overhanging gable with a lit attic.
    path(
      `M${x - 9} ${top + 4}L${x + width / 2} ${top - roof}L${x + width + 9} ${top + 4}Z`,
      paint.linear([
        [0, colors.roofEdge],
        [1, colors.roof],
      ]),
    ),
    path(
      `M${x + 6} ${top + 4}L${x + width / 2} ${top - roof + 17}L${x + width - 6} ${top + 4}Z`,
      colors.wall,
    ),
    line(
      `M${x + width / 2} ${top - roof + 22}L${x + width / 2} ${top + 2}M${x + width * 0.24} ${top + 2}L${x + width * 0.76} ${top - roof * 0.42}M${x + width * 0.76} ${top + 2}L${x + width * 0.24} ${top - roof * 0.42}`,
      colors.beam,
      3.4,
    ),
    rect(x - 4, top + 1, width + 8, 6, colors.beam),
  ];
  const columns = Math.max(2, Math.round(width / 38));
  const rows = Math.floor((height - 20) / 58);
  const cell = width / columns;
  for (let row = 0; row < rows; row += 1) {
    const y = top + 18 + row * 58;
    parts.push(rect(x, y + 44, width, 4.4, colors.beam));
    for (let column = 0; column < columns; column += 1) {
      const wx = x + cell * (column + 0.5);
      const lit = random.chance(0.42);
      const w = Math.min(20, cell * 0.52);
      if (lit) parts.push(softGlow(paint, wx, y + 18, 30, colors.lit, 0.3));
      parts.push(
        rect(wx - w / 2 - 2.6, y + 2, w + 5.2, 33, colors.beam, 2),
        rect(
          wx - w / 2,
          y + 4.6,
          w,
          28,
          lit
            ? paint.linear([
                [0, '#ffe3a0'],
                [1, colors.lit],
              ])
            : colors.window,
          1,
        ),
        line(
          `M${wx} ${y + 5}L${wx} ${y + 32}M${wx - w / 2} ${y + 17}L${wx + w / 2} ${y + 17}`,
          colors.beam,
          2,
        ),
      );
      if (random.chance(0.5)) {
        parts.push(rect(wx - w / 2 - 4, y + 34, w + 8, 5, colors.beam, 2));
        for (let flower = 0; flower < 4; flower += 1) {
          parts.push(
            circle(
              wx - w / 2 + 1 + flower * (w / 3.2),
              y + 33,
              2.7,
              random.pick(['#c0587c', '#7f6ad1', '#5b8f8d']),
            ),
          );
        }
      }
    }
    for (let column = 0; column <= columns; column += 1) {
      parts.push(
        rect(
          x + column * cell - 1.8 - (column === columns ? 1.8 : 0) + (column === 0 ? 1.8 : 0),
          y - 14,
          3.6,
          60,
          colors.beam,
        ),
      );
    }
  }
  return parts.join('');
};

const streetLamp = (paint: Paint, x: number, base: number, metal: string, light: string): string =>
  [
    softGlow(paint, x, base - 170, 92, light, 0.5),
    rect(x - 2.6, base - 160, 5.2, 160, metal, 2),
    path(`M${x - 9} ${base}L${x - 5} ${base - 26}L${x + 5} ${base - 26}L${x + 9} ${base}Z`, metal),
    line(`M${x - 15} ${base - 150}Q${x} ${base - 138} ${x + 15} ${base - 150}`, metal, 3),
    path(
      `M${x - 10} ${base - 158}L${x - 13} ${base - 182}L${x + 13} ${base - 182}L${x + 10} ${base - 158}Z`,
      light,
    ),
    path(`M${x - 17} ${base - 181}L${x} ${base - 197}L${x + 17} ${base - 181}Z`, metal),
    rect(x - 1.6, base - 182, 3.2, 25, metal),
  ].join('');

const oldTown = (): ReadonlyArray<DistrictLayer> => [
  createLayer('oldtown', 'far', 1_200, FAR_HEIGHT, FAR_SCALE, (paint) => {
    const random = createRandom(11);
    const stars = Array.from({ length: 90 }, () =>
      circle(
        random.between(0, 1_200),
        random.between(0, 210),
        random.between(0.6, 1.7),
        '#dfe6ff',
        { opacity: random.between(0.35, 0.95).toFixed(2) },
      ),
    ).join('');
    const skyline = (base: number, color: string, low: number, high: number): string => {
      let x = 0;
      let d = `M-40 ${FAR_HEIGHT}`;
      while (x < 1_200) {
        const w = Math.min(random.between(44, 92), 1_200 - x < 44 ? 1_200 - x : 92);
        const h = random.between(low, high);
        d += `L${x} ${base - h}L${x + w / 2} ${base - h - random.between(18, 46)}L${x + w} ${base - h}`;
        x += w;
      }
      return path(`${d}L1240 ${FAR_HEIGHT}Z`, color);
    };
    const castle = group(
      'translate(560 0)',
      [
        path(
          'M-150 400L-150 250L-132 250L-132 200L-141 200L-120 150L-99 200L-108 200L-108 238L-60 238L-60 160L-70 160L-42 92L-14 160L-24 160L-24 222L20 222L20 128L10 128L40 56L70 128L60 128L60 222L104 222L104 180L94 180L116 132L138 180L128 180L128 400Z',
          '#3b3a78',
        ),
        ...[
          [-120, 214],
          [-42, 176],
          [-42, 200],
          [40, 150],
          [40, 178],
          [116, 196],
          [-8, 250],
          [70, 250],
        ].map(([x, y]) => rect((x ?? 0) - 3, y ?? 0, 6, 11, '#f2c987', 3)),
      ].join(''),
    );
    return {
      backdrop:
        rect(
          0,
          0,
          1_200,
          FAR_HEIGHT,
          paint.linear([
            [0, '#121238'],
            [0.4, '#2a2a68'],
            [0.75, '#59478f'],
            [1, '#8a5f9c'],
          ]),
        ) + stars,
      tiled: [
        softGlow(paint, 930, 120, 190, '#bcd0ff', 0.42),
        circle(930, 120, 52, '#e4ebff'),
        circle(914, 106, 9, '#c4d0f2') +
          circle(944, 132, 13, '#c9d4f5') +
          circle(948, 98, 5.5, '#c4d0f2') +
          circle(910, 138, 6, '#c9d4f5'),
        cloud(760, 170, 1.6, '#7a74b8', 0.4),
        cloud(1_080, 214, 2.1, '#8a78b8', 0.36),
        cloud(230, 130, 1.9, '#6c69ad', 0.36),
        castle,
        skyline(400, '#4a4488', 60, 110),
        skyline(424, '#3a3672', 30, 74),
      ].join(''),
    };
  }),
  createLayer('oldtown', 'mid', 1_180, WALL_HEIGHT, MID_SCALE, (paint) => {
    const random = createRandom(27);
    const walls = ['#5a5796', '#4f5a9c', '#64548f', '#4c5f94'];
    let x = 0;
    const houses: string[] = [];
    while (x < 1_170) {
      const width = Math.min(random.between(104, 158), 1_180 - x);
      if (width < 70) break;
      houses.push(
        oldTownHouse(
          paint,
          random,
          x,
          width - 2,
          random.between(196, 262),
          {
            beam: '#2f2b62',
            lit: '#f0a560',
            roof: '#38306b',
            roofEdge: '#574a93',
            shade: '#3b3a78',
            wall: random.pick(walls),
            window: '#2c3570',
          },
          WALL_HEIGHT,
        ),
      );
      x += width;
    }
    return { tiled: houses.join('') };
  }),
  createLayer('oldtown', 'near', 1_400, WALL_HEIGHT, NEAR_SCALE, (paint) => {
    const shop = (x: number, width: number, stripe: string, sign: string): string => {
      const top = WALL_HEIGHT - 122;
      const stripes = Array.from({ length: Math.round(width / 18) }, (_, index) =>
        path(
          `M${x + index * 18} ${top + 34}L${x + index * 18 + 18} ${top + 34}L${x + index * 18 + 18} ${top + 52}Q${x + index * 18 + 9} ${top + 64} ${x + index * 18} ${top + 52}Z`,
          index % 2 === 0 ? stripe : '#a9a4d6',
        ),
      ).join('');
      return [
        rect(x, top, width, 122, '#2b2a5e'),
        rect(x, top, width, 26, '#23224f'),
        rect(x + 12, top + 5, width - 24, 16, '#1b1b42', 4),
        sign,
        rect(
          x + 14,
          top + 58,
          width - 62,
          48,
          paint.linear([
            [0, '#ffd89a'],
            [1, '#d98a5a'],
          ]),
          3,
          { opacity: 0.8 },
        ),
        rect(x + width - 40, top + 58, 28, 64, '#1f1f4b', 3),
        rect(x + width - 36, top + 63, 20, 26, '#d99a68', 2, { opacity: 0.7 }),
        circle(x + 34, top + 94, 9, '#6a4a7a') +
          circle(x + 56, top + 96, 7, '#5a4a8a') +
          rect(x + 70, top + 86, 16, 18, '#7a5470', 2),
        softGlow(paint, x + width / 2, top + 84, 90, '#ffb870', 0.22),
        stripes,
        rect(x - 4, top + 30, width + 8, 6, '#1b1b42', 2),
      ].join('');
    };
    const tree = (x: number): string =>
      [
        rect(x - 6, WALL_HEIGHT - 92, 12, 92, '#26234f', 3),
        circle(x, WALL_HEIGHT - 128, 44, '#2a4a70') +
          circle(x - 30, WALL_HEIGHT - 104, 32, '#274468') +
          circle(x + 32, WALL_HEIGHT - 106, 34, '#2a4a70') +
          circle(x - 10, WALL_HEIGHT - 146, 26, '#33587f') +
          circle(x + 20, WALL_HEIGHT - 130, 20, '#33587f'),
      ].join('');
    return {
      tiled: [
        shop(
          60,
          200,
          '#8a4f86',
          path(heartPath(12, 160, WALL_HEIGHT - 109), '#d9688a') +
            rect(94, WALL_HEIGHT - 112, 52, 6, '#8f8ac8', 3) +
            rect(174, WALL_HEIGHT - 112, 52, 6, '#8f8ac8', 3),
        ),
        tree(372),
        streetLamp(paint, 470, WALL_HEIGHT, '#1c1c44', '#ffd99a'),
        shop(
          620,
          236,
          '#4f6fae',
          path(starPath(5, 8, 3.6), '#ffd27a', {
            transform: `translate(738 ${WALL_HEIGHT - 109})`,
          }) +
            rect(650, WALL_HEIGHT - 112, 68, 6, '#8f8ac8', 3) +
            rect(758, WALL_HEIGHT - 112, 68, 6, '#8f8ac8', 3),
        ),
        tree(946),
        streetLamp(paint, 1_064, WALL_HEIGHT, '#1c1c44', '#ffd99a'),
        // Market stall with crates.
        rect(1_140, WALL_HEIGHT - 86, 6, 86, '#232250') +
          rect(1_286, WALL_HEIGHT - 86, 6, 86, '#232250') +
          path(
            `M1126 ${WALL_HEIGHT - 82}L1146 ${WALL_HEIGHT - 116}L1286 ${WALL_HEIGHT - 116}L1306 ${WALL_HEIGHT - 82}Z`,
            '#5b5a9e',
          ) +
          [0, 1, 2, 3, 4]
            .map((i) => path(`M${1_126 + i * 36} ${WALL_HEIGHT - 82}h18v8q-9 9 -18 0Z`, '#8a86c6'))
            .join('') +
          rect(1_152, WALL_HEIGHT - 40, 128, 40, '#30305f', 3) +
          [0, 1, 2, 3, 4, 5]
            .map((i) =>
              circle(1_166 + i * 20, WALL_HEIGHT - 44, 8, i % 2 === 0 ? '#8a5a86' : '#5f7a9a'),
            )
            .join(''),
      ].join(''),
    };
  }),
  createLayer('oldtown', 'floor', 640, FLOOR_HEIGHT, PLANE_SCALE, (paint) => {
    const random = createRandom(5);
    const stones: string[] = [];
    for (let row = 0; row < 3; row += 1) {
      const height = 15 + row * 4;
      const y = 17 + row * 17;
      const width = 40 + row * 0;
      for (let index = 0; index < 16; index += 1) {
        stones.push(
          rect(
            index * width + (row % 2) * 20 + 1.6,
            y,
            width - 3.2,
            height - 3,
            random.pick(['#4b4a86', '#454480', '#535291']),
            5,
          ),
        );
      }
    }
    return {
      backdrop: rect(0, 0, 640, FLOOR_HEIGHT, '#2a2858'),
      tiled: [
        stones.join(''),
        rect(
          0,
          50,
          640,
          22,
          paint.linear([
            [0, '#1a1838', 0],
            [1, '#1a1838', 0.9],
          ]),
        ),
        rect(
          0,
          0,
          640,
          13,
          paint.linear([
            [0, '#a8a6e0'],
            [1, '#6f6db4'],
          ]),
        ),
        rect(0, 11, 640, 4.4, '#201d48'),
        ...Array.from({ length: 8 }, (_, index) => rect(index * 80 + 38, 1.4, 2.4, 9.6, '#57559a')),
      ].join(''),
    };
  }),
  createLayer('oldtown', 'ceiling', 720, CEILING_HEIGHT, PLANE_SCALE, (paint) => {
    const bulbs = Array.from({ length: 12 }, (_, index) => {
      const t = (index % 6) / 6 + 1 / 12;
      const x = Math.floor(index / 6) * 360 + t * 360;
      const y = 15 + Math.sin(t * Math.PI) * 15;
      const color = ['#ffd27a', '#ff9f8a', '#9fd8ff'][index % 3] ?? '#ffd27a';
      return (
        softGlow(paint, x, Math.min(y + 5, 31), 12, color, 0.75) +
        rect(x - 1.8, y - 1, 3.6, 4, '#1c1c44') +
        ellipse(x, y + 6, 3.6, 4.6, color)
      );
    }).join('');
    return {
      tiled: [
        rect(0, 0, 720, 9, '#1d1b45'),
        ...Array.from({ length: 24 }, (_, index) =>
          path(`M${index * 30} 7h28v4q-14 9 -28 0Z`, index % 2 === 0 ? '#3a3778' : '#423f85'),
        ),
        rect(0, 5, 720, 3, '#57549e'),
        line('M0 13Q180 46 360 13Q540 46 720 13', '#1c1c44', 2),
        bulbs,
      ].join(''),
    };
  }),
];

/* ------------------------------------------------------------------ metro */

const metro = (): ReadonlyArray<DistrictLayer> => [
  createLayer('metro', 'far', 1_200, FAR_HEIGHT, FAR_SCALE, (paint) => {
    const cars = Array.from({ length: 3 }, (_, car) => {
      const x = 60 + car * 372;
      return [
        rect(
          x,
          236,
          356,
          118,
          paint.linear([
            [0, '#4c7fa0'],
            [0.5, '#35607f'],
            [1, '#234560'],
          ]),
          16,
        ),
        rect(x, 316, 356, 9, '#d07a72'),
        ...Array.from(
          { length: 6 },
          (_, w) =>
            rect(
              x + 18 + w * 56,
              254,
              42,
              44,
              paint.linear([
                [0, '#e8f3d2'],
                [1, '#b7cf9a'],
              ]),
              7,
              { opacity: 0.85 },
            ) +
            (w % 2 === 0
              ? circle(x + 39 + w * 56, 282, 8, '#31566e') +
                rect(x + 30 + w * 56, 288, 18, 10, '#31566e', 4)
              : ''),
        ),
        rect(x + 356, 262, 16, 72, '#17304a'),
      ].join('');
    }).join('');
    return {
      backdrop: rect(
        0,
        0,
        1_200,
        FAR_HEIGHT,
        paint.linear([
          [0, '#0f2438'],
          [0.55, '#17384f'],
          [1, '#0d2032'],
        ]),
      ),
      tiled: [
        ...Array.from({ length: 6 }, (_, i) => path(`M${i * 200} 0h26v430h-26Z`, '#1d435c')),
        ...Array.from(
          { length: 6 },
          (_, i) =>
            softGlow(paint, i * 200 + 113, 120, 90, '#9fe0d0', 0.28) +
            rect(i * 200 + 86, 116, 54, 7, '#c9f5e4', 3),
        ),
        line('M0 60H1200M0 72H1200', '#24506a', 4),
        cars,
        rect(0, 356, 1_200, 74, '#0b1a2a'),
        rect(0, 372, 1_200, 5, '#4a6a80'),
      ].join(''),
    };
  }),
  createLayer('metro', 'mid', 1_200, WALL_HEIGHT, MID_SCALE, (paint) => {
    const tile = (x: number, y: number, w: number, h: number): string => {
      const rows: string[] = [];
      for (let ty = 0; ty < h; ty += 14) rows.push(`M${x} ${y + ty}H${x + w}`);
      for (let tx = 0; tx < w; tx += 28) rows.push(`M${x + tx} ${y}V${y + h}`);
      return line(rows.join(''), '#1e5562', 1.1, { opacity: 0.75 });
    };
    const poster = (x: number, art: string, frame: string): string =>
      rect(x - 34, 186, 68, 92, '#153842', 4) +
      rect(x - 30, 190, 60, 84, frame, 2) +
      group(`translate(${x} 228)`, art) +
      path(`M${x - 30} 190L${x - 4} 190L${x - 30} 226Z`, '#ffffff', { opacity: 0.14 });
    const heartPoster =
      path(heartPath(38, 0, -4), '#c9607a') +
      rect(-20, 24, 40, 5, '#e7e2c9', 2) +
      rect(-14, 33, 28, 4, '#e7e2c9', 2);
    const cityPoster =
      path('M-28 26V0L-16 -12L-4 0V-20L8 -34L20 -20V26Z', '#3f6d92') +
      circle(16, -26, 8, '#f0d58a') +
      rect(-20, 32, 40, 5, '#e7e2c9', 2);
    const bay = (x: number): string =>
      [
        // Wall with an arched opening towards the tracks.
        path(
          `M${x} 0H${x + 400}V390H${x + 372}V176Q${x + 372} 84 ${x + 286} 84Q${x + 200} 84 ${x + 200} 176V390H${x}Z`,
          paint.linear([
            [0, '#2b6a74'],
            [0.6, '#2a5f6c'],
            [1, '#1d4552'],
          ]),
        ),
        group('', tile(x, 0, 400, 390), {
          'clip-path': paint.clip(
            `<path d="M${x} 0H${x + 400}V390H${x + 372}V176Q${x + 372} 84 ${x + 286} 84Q${x + 200} 84 ${x + 200} 176V390H${x}Z"/>`,
          ),
        }),
        line(
          `M${x + 372} 390V176Q${x + 372} 84 ${x + 286} 84Q${x + 200} 84 ${x + 200} 176V390`,
          '#8fc7bd',
          6,
        ),
        rect(x, 292, 200, 12, '#c0705f') + rect(x + 372, 292, 28, 12, '#c0705f'),
      ].join('');
    const sign = (x: number): string =>
      line(`M${x - 50} 0V44M${x + 50} 0V44`, '#123039', 4) +
      rect(x - 76, 42, 152, 34, '#14323e', 7) +
      circle(x - 54, 59, 11, '#f0c95a') +
      path('M-6 5V-5L0 1L6 -5V5', 'none', {
        stroke: '#14323e',
        'stroke-width': 3,
        transform: `translate(${x - 54} 59)`,
      }) +
      rect(x - 34, 52, 88, 6, '#d6efe4', 3) +
      rect(x - 34, 63, 58, 5, '#8fc7bd', 2);
    const bench = (x: number): string =>
      rect(x - 48, 344, 96, 9, '#b87a55', 4) +
      rect(x - 48, 322, 96, 8, '#b87a55', 4) +
      rect(x - 40, 326, 6, 64, '#123039') +
      rect(x + 34, 326, 6, 64, '#123039');
    return {
      tiled: [
        bay(0),
        bay(400),
        bay(800),
        poster(60, heartPoster, '#e9c7b0'),
        poster(142, cityPoster, '#c7d6b0'),
        poster(462, cityPoster, '#d3c3e2'),
        poster(542, heartPoster, '#b0d2d8'),
        poster(880, heartPoster, '#d8d0a8'),
        sign(286),
        sign(1_086),
        bench(500),
        bench(906),
      ].join(''),
    };
  }),
  createLayer('metro', 'near', 1_300, WALL_HEIGHT, NEAR_SCALE, (paint) => {
    const pillar = (x: number): string =>
      [
        rect(
          x - 24,
          0,
          48,
          390,
          paint.linear(
            [
              [0, '#1d4650'],
              [0.35, '#3a7f86'],
              [0.6, '#2d6871'],
              [1, '#143640'],
            ],
            0,
            0,
            1,
            0,
          ),
        ),
        rect(x - 32, 360, 64, 30, '#163a44', 4) + rect(x - 32, 0, 64, 26, '#163a44', 4),
        rect(x - 24, 196, 48, 34, '#d9b45a') +
          path('M-9 8V-8L0 1L9 -8V8', 'none', {
            stroke: '#163a44',
            'stroke-width': 4.6,
            'stroke-linejoin': 'round',
            transform: `translate(${x} 213)`,
          }),
        rect(x - 24, 230, 48, 5, '#163a44') + rect(x - 24, 191, 48, 5, '#163a44'),
      ].join('');
    const machine = (x: number): string =>
      rect(x, 256, 78, 134, '#1b4a5c', 6) +
      rect(x + 6, 262, 66, 26, '#c9607a', 4) +
      path(heartPath(17, x + 39, 275), '#ffe3e3') +
      rect(x + 9, 294, 42, 74, '#0e2c38', 3) +
      [0, 1, 2]
        .map((r) =>
          [0, 1, 2]
            .map((c) =>
              rect(
                x + 13 + c * 13,
                299 + r * 23,
                9,
                15,
                ['#7fb8c9', '#d59a6a', '#a98ac9'][(r + c) % 3] ?? '#fff',
                2,
              ),
            )
            .join(''),
        )
        .join('') +
      rect(x + 56, 300, 12, 26, '#8fc7bd', 2) +
      softGlow(paint, x + 30, 330, 60, '#9fe0d0', 0.2);
    return {
      tiled: [
        pillar(120),
        machine(330),
        pillar(660),
        machine(860),
        rect(1_010, 326, 34, 64, '#1b4a5c', 5) + rect(1_006, 318, 42, 12, '#163a44', 5),
        pillar(1_180),
      ].join(''),
    };
  }),
  createLayer('metro', 'floor', 600, FLOOR_HEIGHT, PLANE_SCALE, (paint) => ({
    backdrop: rect(0, 0, 600, FLOOR_HEIGHT, '#1b3f4d'),
    tiled: [
      ...Array.from({ length: 10 }, (_, i) =>
        rect(i * 60 + 1.4, 20, 57.2, 24, i % 2 === 0 ? '#2d6271' : '#285a69', 2),
      ),
      ...Array.from({ length: 10 }, (_, i) =>
        rect(i * 60 + 31.4, 46, 57.2, 26, i % 2 === 0 ? '#24525f' : '#214b58', 2),
      ),
      rect(
        0,
        48,
        600,
        24,
        paint.linear([
          [0, '#0b1a2a', 0],
          [1, '#0b1a2a', 0.85],
        ]),
      ),
      rect(
        0,
        0,
        600,
        13,
        paint.linear([
          [0, '#f0d27a'],
          [1, '#c79a45'],
        ]),
      ),
      ...Array.from({ length: 30 }, (_, i) => circle(i * 20 + 10, 6, 2.6, '#a57d34')),
      rect(0, 12, 600, 4.4, '#0e2731'),
    ].join(''),
  })),
  createLayer('metro', 'ceiling', 600, CEILING_HEIGHT, PLANE_SCALE, (paint) => ({
    tiled: [
      rect(0, 0, 600, 14, '#123039') + rect(0, 12, 600, 4, '#2d6871'),
      ...[0, 1].map(
        (i) =>
          softGlow(paint, i * 300 + 150, 24, 60, '#c9f5e4', 0.4) +
          rect(i * 300 + 92, 14, 116, 7, '#1a4450', 3) +
          rect(i * 300 + 98, 19, 104, 6, '#e2fff3', 3),
      ),
      line('M0 22H84M216 22H384M516 22H600', '#2d6871', 5) + line('M0 30H600', '#1d4a57', 3),
      ...Array.from({ length: 6 }, (_, i) => rect(i * 100 + 20, 14, 7, 18, '#1a4450')),
    ].join(''),
  })),
];

/* ------------------------------------------------------------------ parcel depot */

const depot = (): ReadonlyArray<DistrictLayer> => [
  createLayer('depot', 'far', 1_200, FAR_HEIGHT, FAR_SCALE, (paint) => ({
    backdrop: rect(
      0,
      0,
      1_200,
      FAR_HEIGHT,
      paint.linear([
        [0, '#1b2547'],
        [0.5, '#2c3a68'],
        [1, '#1c2648'],
      ]),
    ),
    tiled: [
      ...Array.from(
        { length: 6 },
        (_, i) =>
          path(
            `M${i * 200} 60L${i * 200 + 100} 20L${i * 200 + 200} 60V72L${i * 200 + 100} 32L${i * 200} 72Z`,
            '#3a4a7d',
          ) + rect(i * 200 - 6, 60, 12, 340, '#34447a'),
      ),
      ...Array.from(
        { length: 6 },
        (_, i) =>
          softGlow(paint, i * 200 + 100, 150, 110, '#a9c4ff', 0.24) +
          rect(
            i * 200 + 46,
            96,
            108,
            92,
            paint.linear([
              [0, '#a9c4f5'],
              [1, '#7f98d8'],
            ]),
            6,
            { opacity: 0.75 },
          ) +
          line(
            `M${i * 200 + 82} 96V188M${i * 200 + 118} 96V188M${i * 200 + 46} 142H${i * 200 + 154}`,
            '#34447a',
            5,
          ),
      ),
      ...Array.from(
        { length: 12 },
        (_, i) =>
          rect(i * 100 + 8, 250 + (i % 3) * 10, 84, 160, '#26335f', 3) +
          rect(i * 100 + 8, 250 + (i % 3) * 10, 84, 7, '#3d4e86', 3),
      ),
      rect(0, 392, 1_200, 40, '#18203f'),
    ].join(''),
  })),
  createLayer('depot', 'mid', 1_200, WALL_HEIGHT, MID_SCALE, (paint) => {
    const random = createRandom(64);
    const colors = ['#7a6a86', '#86708a', '#6d6d94', '#8b7a80', '#5f6f98'];
    const box = (x: number, base: number, w: number, h: number): string => {
      const color = random.pick(colors);
      return (
        rect(
          x,
          base - h,
          w,
          h,
          paint.linear([
            [0, color],
            [1, '#4d4a74'],
          ]),
          2,
        ) +
        rect(x + w * 0.42, base - h, w * 0.16, h, '#b9a08e', 0, { opacity: 0.5 }) +
        rect(x + 3, base - h * 0.42, w * 0.3, h * 0.24, '#d8d3dc', 1, { opacity: 0.6 }) +
        (random.chance(0.4) ? path(heartPath(7, x + w * 0.78, base - h * 0.3), '#c0587c') : '')
      );
    };
    const shelf = (x: number, w: number): string => {
      const parts = [rect(x, 40, 8, 350, '#4d64a8'), rect(x + w - 8, 40, 8, 350, '#4d64a8')];
      for (const y of [128, 216, 304, 388]) {
        let bx = x + 12;
        while (bx < x + w - 40) {
          const bw = random.between(26, 52);
          if (bx + bw > x + w - 10) break;
          if (random.chance(0.84)) parts.push(box(bx, y, bw, random.between(28, 58)));
          bx += bw + random.between(3, 9);
        }
        parts.push(rect(x - 3, y, w + 6, 8, '#5e78c0', 2), rect(x - 3, y + 6, w + 6, 3, '#38488a'));
        parts.push(rect(x + 20, y + 1.6, 26, 5, '#e2c66a', 1));
      }
      parts.push(
        line(`M${x + 4} 60L${x + w - 4} 120M${x + w - 4} 60L${x + 4} 120`, '#3d519a', 2.4, {
          opacity: 0.6,
        }),
      );
      return parts.join('');
    };
    return { tiled: [shelf(20, 250), shelf(310, 250), shelf(640, 230), shelf(910, 250)].join('') };
  }),
  createLayer('depot', 'near', 1_300, WALL_HEIGHT, NEAR_SCALE, (paint) => {
    const conveyor = (x: number, w: number): string =>
      [
        ...Array.from({ length: Math.floor(w / 74) }, (_, i) => {
          const bx = x + 18 + i * 74;
          const h = 34 + ((i * 17) % 22);
          return (
            rect(
              bx,
              326 - h,
              48,
              h,
              paint.linear([
                [0, i % 2 ? '#8d7488' : '#74779f'],
                [1, '#54507c'],
              ]),
              3,
            ) +
            rect(bx + 20, 326 - h, 8, h, '#c5ac96', 0, { opacity: 0.6 }) +
            path(heartPath(10, bx + 37, 326 - h * 0.4), '#c9607a')
          );
        }),
        rect(x, 326, w, 15, '#26315f', 7) + rect(x + 4, 328, w - 8, 4, '#5e78c0', 2),
        ...Array.from({ length: Math.floor(w / 34) }, (_, i) =>
          circle(x + 16 + i * 34, 334, 5, '#5e78c0'),
        ),
        ...Array.from({ length: Math.floor(w / 120) + 1 }, (_, i) =>
          path(`M${x + 16 + i * 112} 341h12l5 49h-22Z`, '#26315f'),
        ),
      ].join('');
    const crane = (x: number): string =>
      line(`M${x} 0V96`, '#1b2547', 5) +
      rect(x - 24, 88, 48, 18, '#d9a94a', 4) +
      path(
        `M${x - 18} 90l8 0l-8 14l-6 0ZM${x + 2} 90l8 0l-8 14l-8 0ZM${x + 20} 90l3 0v6l-5 8l-8 0Z`,
        '#26315f',
      ) +
      line(
        `M${x - 14} 106Q${x - 24} 124 ${x - 10} 134M${x + 14} 106Q${x + 24} 124 ${x + 10} 134`,
        '#26315f',
        5,
      );
    const forklift = (x: number): string =>
      rect(x, 330, 84, 40, '#b98a45', 8) +
      path(`M${x + 14} 332V282H${x + 58}L${x + 72} 332Z`, '#26315f') +
      path(`M${x + 21} 328V289H${x + 53}L${x + 62} 328Z`, '#7f98d8') +
      rect(x + 90, 268, 7, 112, '#26315f') +
      rect(x + 94, 372, 42, 6, '#26315f') +
      circle(x + 20, 374, 16, '#161d3c') +
      circle(x + 66, 374, 16, '#161d3c') +
      circle(x + 20, 374, 7, '#5e78c0') +
      circle(x + 66, 374, 7, '#5e78c0');
    return {
      tiled: [conveyor(40, 430), crane(560), forklift(640), conveyor(860, 380), crane(1_080)].join(
        '',
      ),
    };
  }),
  createLayer('depot', 'floor', 600, FLOOR_HEIGHT, PLANE_SCALE, (paint) => ({
    backdrop: rect(0, 0, 600, FLOOR_HEIGHT, '#232d58'),
    tiled: [
      ...Array.from({ length: 4 }, (_, i) =>
        rect(i * 150 + 1.5, 18, 147, 54, i % 2 === 0 ? '#2f3c70' : '#2b3768', 2),
      ),
      ...Array.from(
        { length: 4 },
        (_, i) =>
          circle(i * 150 + 10, 27, 2.6, '#54659f') + circle(i * 150 + 140, 27, 2.6, '#54659f'),
      ),
      rect(
        0,
        48,
        600,
        24,
        paint.linear([
          [0, '#10163a', 0],
          [1, '#10163a', 0.85],
        ]),
      ),
      rect(0, 0, 600, 13, '#dfb04e'),
      ...Array.from({ length: 20 }, (_, i) =>
        path(`M${i * 30} 13L${i * 30 + 13} 0H${i * 30 + 28}L${i * 30 + 15} 13Z`, '#2a2f58'),
      ),
      rect(0, 0, 600, 2.4, '#fff0c0', 0, { opacity: 0.5 }),
      rect(0, 12, 600, 4.4, '#141a3c'),
    ].join(''),
  })),
  createLayer('depot', 'ceiling', 600, CEILING_HEIGHT, PLANE_SCALE, (paint) => ({
    tiled: [
      rect(0, 0, 600, 12, '#1b2547') +
        rect(0, 24, 600, 6, '#5e78c0', 1) +
        rect(0, 10, 600, 5, '#4d64a8'),
      ...Array.from({ length: 12 }, (_, i) =>
        line(`M${i * 50} 15L${i * 50 + 25} 25L${i * 50 + 50} 15`, '#4d64a8', 4),
      ),
      ...[90, 390].map(
        (x) =>
          softGlow(paint, x, 42, 56, '#ffe6b0', 0.45) +
          path(`M${x - 22} 40L${x - 11} 28H${x + 11}L${x + 22} 40Z`, '#26315f') +
          ellipse(x, 40, 17, 3.4, '#fff2cf'),
      ),
    ].join(''),
  })),
];

/* ------------------------------------------------------------------ rooftops at dawn */

const rooftops = (): ReadonlyArray<DistrictLayer> => [
  createLayer('rooftops', 'far', 1_200, FAR_HEIGHT, FAR_SCALE, (paint) => {
    const random = createRandom(9);
    const towers = (
      base: number,
      color: string,
      low: number,
      high: number,
      lit: string,
    ): string => {
      let x = 0;
      const parts: string[] = [];
      while (x < 1_190) {
        const w = Math.min(random.between(40, 84), 1_200 - x);
        const h = random.between(low, high);
        parts.push(rect(x, base - h, w + 0.6, h + 60, color));
        if (random.chance(0.4)) parts.push(rect(x + w / 2 - 1.5, base - h - 24, 3, 24, color));
        for (let wy = base - h + 10; wy < base - 8; wy += 15) {
          for (let wx = x + 8; wx < x + w - 8; wx += 12)
            if (random.chance(0.22)) parts.push(rect(wx, wy, 5, 7, lit, 1, { opacity: 0.7 }));
        }
        x += w;
      }
      return parts.join('');
    };
    const airship = (x: number, y: number, s: number): string =>
      group(
        `translate(${x} ${y}) scale(${s})`,
        ellipse(
          0,
          0,
          74,
          25,
          paint.linear([
            [0, '#c9a7cf'],
            [1, '#7a6aa6'],
          ]),
        ) +
          path('M-66 -10L-92 -24L-86 0L-92 24L-66 10Z', '#7a6aa6') +
          path(heartPath(26), '#c9607a') +
          rect(-22, 26, 44, 11, '#574c82', 5),
      );
    return {
      backdrop: rect(
        0,
        0,
        1_200,
        FAR_HEIGHT,
        paint.linear([
          [0, '#3a4585'],
          [0.4, '#6a68a8'],
          [0.72, '#b48bb4'],
          [1, '#e0aaa6'],
        ]),
      ),
      tiled: [
        softGlow(paint, 420, 330, 260, '#ffd9b0', 0.7),
        circle(420, 330, 46, '#ffe9c9', { opacity: 0.9 }),
        cloud(180, 110, 2, '#a59ad0', 0.5),
        cloud(640, 150, 2.6, '#c7a5c9', 0.45),
        cloud(980, 90, 2.2, '#9c97cf', 0.5),
        cloud(860, 236, 2, '#e0b7c0', 0.45),
        cloud(330, 220, 1.6, '#d9b0c4', 0.45),
        airship(820, 158, 1),
        airship(120, 196, 0.62),
        towers(400, '#8f82b4', 60, 130, '#ffd9a8'),
        towers(430, '#6f689f', 40, 90, '#ffce94'),
      ].join(''),
    };
  }),
  createLayer('rooftops', 'mid', 1_200, WALL_HEIGHT, MID_SCALE, (paint) => {
    const roof = (x: number, w: number, y: number, wall: string, cap: string): string => {
      const parts = [
        rect(
          x,
          y,
          w,
          390 - y,
          paint.linear([
            [0, wall],
            [1, '#3d3f75'],
          ]),
        ),
        rect(x - 6, y - 8, w + 12, 12, cap, 3),
      ];
      for (let wy = y + 24; wy < 370; wy += 46)
        for (let wx = x + 18; wx < x + w - 24; wx += 38)
          parts.push(rect(wx, wy, 20, 28, (wx * 7 + wy) % 5 < 1.4 ? '#e6b98f' : '#464a86', 2));
      return parts.join('');
    };
    const tank = (x: number, y: number): string =>
      line(
        `M${x - 18} ${y}L${x - 12} ${y - 34}M${x + 18} ${y}L${x + 12} ${y - 34}M${x - 16} ${y - 12}H${x + 16}`,
        '#454480',
        5,
      ) +
      rect(
        x - 24,
        y - 84,
        48,
        52,
        paint.linear(
          [
            [0, '#6f6cae'],
            [0.5, '#8783c2'],
            [1, '#5a578f'],
          ],
          0,
          0,
          1,
          0,
        ),
        3,
      ) +
      path(`M${x - 29} ${y - 82}L${x} ${y - 108}L${x + 29} ${y - 82}Z`, '#4c4a88') +
      line(`M${x - 24} ${y - 66}H${x + 24}M${x - 24} ${y - 48}H${x + 24}`, '#4c4a88', 2.4);
    const antenna = (x: number, y: number): string =>
      line(
        `M${x} ${y}V${y - 70}M${x - 16} ${y - 62}H${x + 16}M${x - 11} ${y - 50}H${x + 11}`,
        '#454480',
        3.4,
      );
    return {
      tiled: [
        roof(0, 210, 226, '#6864a4', '#8580bf'),
        roof(222, 150, 176, '#5b5c9c', '#7a78b8'),
        roof(390, 240, 246, '#655f9f', '#8580bf'),
        roof(646, 170, 192, '#5f619f', '#7d7cbc'),
        roof(832, 200, 236, '#6a63a2', '#8883c2'),
        roof(1_046, 142, 200, '#5b5c9c', '#7a78b8'),
        tank(70, 218),
        antenna(170, 218),
        tank(740, 184),
        antenna(320, 168),
        antenna(960, 228),
        tank(1_116, 192),
        rect(440, 206, 60, 34, '#54549a', 3) +
          circle(470, 223, 12, '#40407e') +
          path(starPath(4, 10, 3), '#7a78b8', { transform: 'translate(470 223)' }),
      ].join(''),
    };
  }),
  createLayer('rooftops', 'near', 1_400, WALL_HEIGHT, NEAR_SCALE, (paint) => {
    const chimney = (x: number, h: number): string =>
      rect(
        x - 17,
        390 - h,
        34,
        h,
        paint.linear(
          [
            [0, '#4a4a8a'],
            [0.4, '#5f5ea6'],
            [1, '#383870'],
          ],
          0,
          0,
          1,
          0,
        ),
      ) +
      rect(x - 23, 390 - h - 9, 46, 13, '#33336a', 3) +
      line(
        `M${x - 17} ${390 - h + 24}H${x + 17}M${x - 17} ${390 - h + 44}H${x + 17}`,
        '#383870',
        2.4,
      );
    const laundry = (x: number, w: number): string =>
      line(`M${x} 262Q${x + w / 2} 292 ${x + w} 262`, '#33336a', 2.4) +
      rect(x - 3, 252, 6, 138, '#33336a') +
      rect(x + w - 3, 252, 6, 138, '#33336a') +
      path(`M${x + 34} 273l36 4l-2 44l-34 -3Z`, '#9f8fc9') +
      path(`M${x + 86} 279l12 6l8 -5l12 -1l-4 14l-7 -2l-1 34l-20 0l-1 -34l-6 3Z`, '#7fa3c9') +
      path(`M${x + 140} 278l30 -4l3 40l-31 4Z`, '#c792a8');
    const dome = (x: number): string =>
      rect(x - 52, 330, 104, 60, '#3f3f7c', 3) +
      path(
        `M${x - 46} 330Q${x - 46} 280 ${x} 278Q${x + 46} 280 ${x + 46} 330Z`,
        paint.linear([
          [0, '#8fa9d8'],
          [1, '#55629f'],
        ]),
      ) +
      line(
        `M${x} 278V330M${x - 24} 288Q${x - 30} 306 ${x - 28} 330M${x + 24} 288Q${x + 30} 306 ${x + 28} 330M${x - 44} 312H${x + 44}`,
        '#3f3f7c',
        3,
      );
    const planter = (x: number): string =>
      rect(x - 40, 360, 80, 30, '#3f3f7c', 4) +
      [0, 1, 2, 3, 4]
        .map((i) => circle(x - 30 + i * 15, 354 - (i % 2) * 7, 13, i % 2 ? '#4f7f92' : '#456f88'))
        .join('') +
      [0, 1, 2].map((i) => circle(x - 22 + i * 22, 346 + (i % 2) * 6, 4, '#c792a8')).join('');
    return {
      tiled: [
        chimney(90, 130),
        laundry(190, 200),
        dome(520),
        chimney(680, 170),
        chimney(726, 118),
        planter(850),
        laundry(960, 200),
        dome(1_270),
      ].join(''),
    };
  }),
  createLayer('rooftops', 'floor', 640, FLOOR_HEIGHT, PLANE_SCALE, (paint) => ({
    backdrop: rect(0, 0, 640, FLOOR_HEIGHT, '#3a3870'),
    tiled: [
      ...Array.from({ length: 3 }, (_, row) =>
        Array.from({ length: 16 }, (_, i) =>
          path(
            `M${i * 40 + (row % 2) * 20} ${17 + row * 17}h38v9q-19 17 -38 0Z`,
            ['#6a5c9c', '#61548f', '#73639f'][(i * 5 + row) % 3] ?? '#6a5c9c',
          ),
        ).join(''),
      ),
      rect(
        0,
        48,
        640,
        24,
        paint.linear([
          [0, '#1f1c46', 0],
          [1, '#1f1c46', 0.85],
        ]),
      ),
      rect(
        0,
        0,
        640,
        13,
        paint.linear([
          [0, '#cbb8e2'],
          [1, '#9586c4'],
        ]),
      ),
      ...Array.from({ length: 8 }, (_, i) => rect(i * 80 + 78, 1.4, 2.4, 10, '#7a6cae')),
      rect(0, 12, 640, 4.4, '#272350'),
    ].join(''),
  })),
  createLayer('rooftops', 'ceiling', 720, CEILING_HEIGHT, PLANE_SCALE, () => ({
    tiled: [
      rect(0, 0, 720, 6, '#33336a'),
      line('M0 6Q180 34 360 6Q540 34 720 6', '#33336a', 2),
      ...Array.from({ length: 16 }, (_, index) => {
        const t = (index % 8) / 8 + 1 / 16;
        const x = Math.floor(index / 8) * 360 + t * 360;
        const y = 6 + Math.sin(t * Math.PI) * 13.6;
        return path(
          `M${x - 13} ${y - 1}h26l-13 20Z`,
          ['#c9708c', '#7f9fd4', '#d9b06a', '#8a7fc9'][index % 4] ?? '#fff',
        );
      }),
    ].join(''),
  })),
];

export const createDistrictLayers = (): ReadonlyArray<DistrictLayer> => [
  ...oldTown(),
  ...metro(),
  ...depot(),
  ...rooftops(),
];

/**
 * Portal between two districts. It spans street and ceiling frame, hides the seam between their
 * backdrops and passes at world speed.
 */
export const GATE: Sprite = sprite('gate', 128, 480, (paint) => {
  const steel = paint.linear(
    [
      [0, '#3b3468'],
      [0.3, '#5d549c'],
      [0.55, '#433b78'],
      [1, '#231d49'],
    ],
    0,
    0,
    1,
    0,
  );
  const stripes = Array.from({ length: 10 }, (_, index) =>
    path(`M-30 ${-200 + index * 44}l60 -30l0 22l-60 30Z`, '#ffb52e', { opacity: 0.9 }),
  ).join('');
  const band = paint.clip(
    '<rect x="-30" y="-196" width="60" height="26"/><rect x="-30" y="150" width="60" height="26"/>',
  );
  return [
    rect(
      -64,
      -240,
      128,
      480,
      paint.linear(
        [
          [0, '#0c0820', 0],
          [0.5, '#0c0820', 0.55],
          [1, '#0c0820', 0],
        ],
        0,
        0,
        1,
        0,
      ),
    ),
    rect(-34, -240, 68, 480, '#171133'),
    rect(-30, -240, 60, 480, steel),
    rect(-22, -168, 5, 316, '#8a80c9', 2.5, { opacity: 0.6 }),
    group('', stripes, { 'clip-path': band }),
    rect(-44, -232, 88, 34, '#171133', 8),
    rect(-40, -230, 80, 28, '#4d4590', 7),
    rect(-44, 178, 88, 62, '#171133', 8),
    rect(-40, 181, 80, 58, '#4d4590', 7),
    ...[-90, 0, 90].map((y) =>
      [
        circle(
          0,
          y,
          34,
          paint.radial([
            [0, '#ff9a4a', 0.55],
            [1, '#ff9a4a', 0],
          ]),
        ),
        circle(0, y, 17, '#171133'),
        circle(0, y, 13.5, '#ffb04a'),
        path(heartPath(15, 0, y + 0.6), '#b8324a'),
      ].join(''),
    ),
  ].join('');
});
