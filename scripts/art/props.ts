import {
  circle,
  createRandom,
  ellipse,
  group,
  heartPath,
  INK,
  inked,
  inkedCircle,
  inkedRect,
  LINE,
  line,
  path,
  rect,
  type Sprite,
  sprite,
  starPath,
} from './svg';

/** Hazards, pickups and effects of the flight corridor. Sizes are logical units. */

const STEEL = [
  [0, '#cfd9ee'],
  [0.45, '#8793b8'],
  [1, '#3d4468'],
] as const;

const zapperNode = sprite('zapper-node', 58, 58, (paint) => {
  const bolts = [45, 135, 225, 315]
    .map((angle) =>
      group(
        `rotate(${angle})`,
        inked(
          'M-6 -17L-4.5 -26Q0 -29 4.5 -26L6 -17Z',
          paint.linear([
            [0, '#ffe08a'],
            [1, '#d9731c'],
          ]),
        ),
      ),
    )
    .join('');
  return [
    bolts,
    inkedCircle(0, 0, 19.5, paint.linear(STEEL, 0.2, 0, 0.7, 1), 2.8),
    circle(0, 0, 13.6, '#2a2447', { stroke: INK, 'stroke-width': 1.8 }),
    circle(
      0,
      0,
      11.4,
      paint.radial(
        [
          [0, '#ffffff'],
          [0.3, '#ffe9a0'],
          [0.65, '#ff8a2a'],
          [1, '#ee2f1c'],
        ],
        0.45,
        0.4,
        0.62,
      ),
    ),
    path('M-14.5 -8A16.6 16.6 0 0 1 -3 -16.4L-3 -14.6A14.8 14.8 0 0 0 -12.9 -7Z', '#ffffff', {
      opacity: 0.85,
    }),
  ].join('');
});

/** Four jagged arcs of one bolt; the game cycles them and stretches them to the beam length. */
const zapperBeams = (length: number, suffix: string): Sprite[] =>
  [0, 1, 2, 3].map((frame) =>
    sprite(`zapper-beam-${suffix}-${frame}`, length, 44, (paint) => {
      const random = createRandom(700 + frame * 31 + length);
      const bolt = (amplitude: number, steps: number): string => {
        let d = `M${-length / 2} 0`;
        for (let step = 1; step < steps; step += 1) {
          const x = -length / 2 + (length * step) / steps + random.between(-4, 4);
          const y = (step % 2 === 0 ? 1 : -1) * random.between(amplitude * 0.45, amplitude);
          d += `L${x.toFixed(1)} ${y.toFixed(1)}`;
        }
        return `${d}L${length / 2} 0`;
      };
      const steps = Math.max(5, Math.round(length / 17));
      const main = bolt(9, steps);
      const side = bolt(14, steps + 2);
      return [
        rect(-length / 2 + 6, -9, length - 12, 18, '#ff4a1c', 9, {
          opacity: 0.6,
          filter: paint.blur(6),
        }),
        line(side, '#ff5a1c', 3.2, { opacity: 0.9 }),
        line(main, INK, 13, { opacity: 0.5 }),
        line(main, '#ff5a1c', 10),
        line(main, '#ffc83d', 6.4),
        line(main, '#ffffff', 3),
      ].join('');
    }),
  );

const zapperHalo = sprite('zapper-halo', 96, 96, (paint) =>
  circle(
    0,
    0,
    48,
    paint.radial([
      [0, '#ffb04a', 0.85],
      [0.4, '#ff5a1c', 0.42],
      [1, '#ff3a10', 0],
    ]),
  ),
);

const laserEmitter = sprite('laser-emitter', 70, 66, (paint) =>
  [
    inked(
      'M-35 -26L-14 -26L-8 -20L-8 20L-14 26L-35 26Z',
      paint.linear([
        [0, '#7a83ad'],
        [0.5, '#4a5078'],
        [1, '#262a48'],
      ]),
      2.8,
    ),
    rect(-33, -21, 17, 4, '#ffd24a', 1),
    rect(-33, 17, 17, 4, '#ffd24a', 1),
    inked('M-10 -17L12 -13Q18 -12 18 -6L18 6Q18 12 12 13L-10 17Z', paint.linear(STEEL), 2.6),
    inked(
      'M12 -9.5L27 -6.5L27 6.5L12 9.5Z',
      paint.linear([
        [0, '#ff8d7a'],
        [0.5, '#e0243c'],
        [1, '#7d0f2c'],
      ]),
      2.4,
    ),
    circle(1, 0, 6.4, '#2a1630', { stroke: INK, 'stroke-width': 1.6 }),
    circle(
      1,
      0,
      4.4,
      paint.radial([
        [0, '#ffd2c2'],
        [0.5, '#ff4a3d'],
        [1, '#a30f2e'],
      ]),
    ),
    path('M-8 -13.4L11 -10Q14 -9.4 14.6 -7L-8 -9.6Z', '#ffffff', { opacity: 0.6 }),
  ].join(''),
);

const laserFlare = sprite('laser-flare', 96, 96, (paint) =>
  [
    circle(
      0,
      0,
      46,
      paint.radial([
        [0, '#fff3e6', 1],
        [0.18, '#ffb199', 0.95],
        [0.5, '#ff2e3f', 0.45],
        [1, '#ff1e4a', 0],
      ]),
    ),
    path(starPath(4, 44, 4), '#ffffff', { opacity: 0.85 }),
  ].join(''),
);

const beamGradient = (
  stops: ReadonlyArray<readonly [number, string, number?]>,
  name: string,
  height: number,
) => sprite(name, 32, height, (paint) => rect(-16, -height / 2, 32, height, paint.linear(stops)));

const laserBeam = beamGradient(
  [
    [0, '#ff1e4a', 0],
    [0.24, '#ff1e4a', 0.35],
    [0.33, '#ff2440', 1],
    [0.4, '#ff6a4d', 1],
    [0.46, '#fff1d6', 1],
    [0.54, '#fff1d6', 1],
    [0.6, '#ff6a4d', 1],
    [0.67, '#ff2440', 1],
    [0.76, '#ff1e4a', 0.35],
    [1, '#ff1e4a', 0],
  ],
  'laser-beam',
  72,
);
const laserAim = beamGradient(
  [
    [0, '#ff2a4d', 0],
    [0.36, '#ff2a4d', 0.28],
    [0.44, '#ff4d5e', 0.95],
    [0.56, '#ff4d5e', 0.95],
    [0.64, '#ff2a4d', 0.28],
    [1, '#ff2a4d', 0],
  ],
  'laser-aim',
  24,
);

const missileWarning = (name: string, top: string, bottom: string) =>
  sprite(name, 64, 64, (paint) =>
    [
      inked(
        'M-4.6 -25Q0 -31 4.6 -25L27 15Q30 23 21 24L-21 24Q-30 23 -27 15Z',
        paint.linear([
          [0, top],
          [1, bottom],
        ]),
        3.4,
      ),
      path('M-3 -20.5Q0 -24 3 -20.5L6 -15Q-6 -14 -14 1L-22 14Q-23 9 -21 11Z', '#ffffff', {
        opacity: 0.5,
      }),
      inked('M-4.6 -12Q0 -15 4.6 -12L3 5Q0 7 -3 5Z', '#ffffff', 2.4),
      inkedCircle(0, 13.4, 4.1, '#ffffff', 2.4),
    ].join(''),
  );

/** Coin seen from the front, the side and back again; the heart stays embossed. */
const COIN_WIDTHS = [1, 0.86, 0.55, 0.2, 0.55, 0.86] as const;
const coins = COIN_WIDTHS.map((share, frame) =>
  sprite(`coin-${frame}`, 32, 32, (paint) => {
    const rx = 12.4 * share;
    const rim = paint.linear(
      [
        [0, '#fff3a6'],
        [0.5, '#ffc21f'],
        [1, '#c96a00'],
      ],
      0,
      0,
      0.4,
      1,
    );
    const face = paint.linear(
      [
        [0, '#ffe25e'],
        [1, '#ff9d0a'],
      ],
      0,
      0,
      0.5,
      1,
    );
    if (share < 0.3) {
      return [
        inkedRect(-3.6, -12.4, 7.2, 24.8, rim, 3.4, 2.6),
        rect(-1.4, -9, 1.8, 14, '#fff8cf', 0.9),
      ].join('');
    }
    const glint = frame < 3 ? 1 : -1;
    return [
      ellipse(0, 0, rx, 12.4, rim, { stroke: INK, 'stroke-width': 2.6 }),
      ellipse(0, 0, rx * 0.76, 9.2, face, { stroke: '#d97a00', 'stroke-width': 1.1 }),
      group(
        `scale(${share} 1)`,
        path(heartPath(10.4, 0, 0.6), '#c95b00') + path(heartPath(9.4, 0, -0.4), '#fff2a0'),
      ),
      group(
        `scale(${share * glint} 1)`,
        path('M-9.6 -4.4A10.6 10.6 0 0 1 -2 -10.3L-1.4 -8.6A8.8 8.8 0 0 0 -7.9 -3.6Z', '#ffffff', {
          opacity: 0.95,
        }),
      ),
    ].join('');
  }),
);

const gem = sprite('gem', 40, 40, (paint) =>
  [
    inked(
      'M-9 -14L9 -14L17 -4L0 16L-17 -4Z',
      paint.linear([
        [0, '#ff9ad8'],
        [0.5, '#f02a9d'],
        [1, '#8d0f78'],
      ]),
      2.8,
    ),
    path('M-9 -14L-5 -4L-17 -4Z', '#ffc4ea'),
    path('M-9 -14L9 -14L5 -4L-5 -4Z', '#ff7fcc'),
    path('M9 -14L17 -4L5 -4Z', '#e0218f'),
    path('M-17 -4L-5 -4L0 16Z', '#e0218f'),
    path('M-5 -4L5 -4L0 16Z', '#ff52b5'),
    path('M5 -4L17 -4L0 16Z', '#a01182'),
    path('M-7.6 -12L-1 -12L-3.6 -6.4L-9.6 -8.8Z', '#ffffff', { opacity: 0.9 }),
  ].join(''),
);

const parcel = sprite('parcel', 50, 50, (paint) =>
  [
    inked(
      'M-19 -11L-1 -20L20 -12L20 11L1 20L-19 12Z',
      paint.linear([
        [0, '#ffcf8a'],
        [1, '#c9743a'],
      ]),
      3,
    ),
    path('M-17.6 -10.4L-1 -18.4L18.4 -11.4L1.2 -3.4Z', '#ffe2ae'),
    path('M1.2 -2.6L18.6 -10.4L18.6 10.4L1.2 18.2Z', '#b5602f'),
    path('M-11 -14L7.6 -6.6L7.6 -1L2 1.4L2 -3.6L-16 -11Z', '#ff5a4a'),
    line('M-18.6 -10.8L1 -3L19.6 -11.6M1 -3L1 19', INK, 1.8),
    group(
      'translate(-8.6 6.6) skewY(22)',
      inked(heartPath(13), '#ff3d5a', 1.8) +
        path('M-3.6 -3.4Q-2.6 -5 -1 -4.4', 'none', {
          stroke: '#ffd0d8',
          'stroke-width': 1.5,
          'stroke-linecap': 'round',
        }),
    ),
  ].join(''),
);

const heart = sprite('heart', 40, 38, (paint) =>
  [
    inked(
      heartPath(31),
      paint.linear([
        [0, '#ff8aa0'],
        [0.45, '#ff2f55'],
        [1, '#b30f3e'],
      ]),
      3,
    ),
    path('M-10.6 -7.4Q-8 -11 -4 -9.6Q-8.6 -6.8 -9.4 -2.6Q-12 -4.4 -10.6 -7.4Z', '#ffffff', {
      opacity: 0.85,
    }),
  ].join(''),
);

const arrow = sprite('arrow-down', 38, 34, (paint) =>
  inked(
    'M-7 -13L7 -13L7 -2L15 -2L0 14L-15 -2L-7 -2Z',
    paint.linear([
      [0, '#fff3a6'],
      [1, '#ffab1a'],
    ]),
    3,
  ),
);

/** Soft light, reused for halos, lamps and muzzle light. White, so the game can tint it. */
const glow = sprite('glow', 128, 128, (paint) =>
  circle(
    0,
    0,
    64,
    paint.radial([
      [0, '#ffffff', 1],
      [0.25, '#ffffff', 0.55],
      [0.6, '#ffffff', 0.14],
      [1, '#ffffff', 0],
    ]),
  ),
);
const spark = sprite('spark', 20, 8, (paint) =>
  path(
    'M-10 0Q0 -4 10 0Q0 4 -10 0Z',
    paint.linear(
      [
        [0, '#ffffff', 0],
        [0.6, '#ffffff'],
        [1, '#ffffff'],
      ],
      0,
      0,
      1,
      0,
    ),
  ),
);
const twinkle = sprite('twinkle', 26, 26, () => path(starPath(4, 12, 2.6), '#ffffff'));
const puff = sprite('puff', 40, 40, (paint) =>
  [
    circle(
      0,
      0,
      18,
      paint.radial(
        [
          [0, '#ffffff', 0.95],
          [0.6, '#ffffff', 0.8],
          [0.92, '#ffffff', 0.35],
          [1, '#ffffff', 0],
        ],
        0.42,
        0.38,
        0.6,
      ),
    ),
  ].join(''),
);
const ring = sprite('ring', 96, 96, () =>
  circle(0, 0, 42, 'none', { stroke: '#ffffff', 'stroke-width': 7 }),
);
const shard = sprite('shard', 16, 16, () => path('M-7 -4L3 -7L7 3L-3 7Z', '#ffffff'));
const streak = sprite('streak', 160, 6, (paint) =>
  rect(
    -80,
    -1.6,
    160,
    3.2,
    paint.linear(
      [
        [0, '#ffffff', 0],
        [0.5, '#ffffff', 0.9],
        [1, '#ffffff', 0],
      ],
      0,
      0,
      1,
      0,
    ),
    1.6,
  ),
);
const shadow = sprite('shadow', 80, 20, (paint) =>
  ellipse(
    0,
    0,
    40,
    10,
    paint.radial([
      [0, '#05030c', 0.6],
      [0.6, '#05030c', 0.35],
      [1, '#05030c', 0],
    ]),
  ),
);

const flames = [0, 1, 2, 3].map((frame) =>
  sprite(`flame-${frame}`, 34, 62, (paint) => {
    const random = createRandom(90 + frame * 7);
    const tongue = (width: number, length: number): string => {
      const bend = random.between(-3, 3);
      return `M${-width} -28Q${-width * 1.25} ${-28 + length * 0.45} ${bend} ${-28 + length}Q${width * 1.25} ${-28 + length * 0.45} ${width} -28Q0 -33 ${-width} -28Z`;
    };
    return [
      path(tongue(11, 56 + frame * 1.2 - (frame % 2) * 6), '#ff5a14', { opacity: 0.95 }),
      path(tongue(8.4, 43 + (frame % 2) * 7), '#ff9d1c'),
      path(tongue(5.6, 30 + (frame % 3) * 4), '#ffe25e'),
      path(
        tongue(3, 17 + (frame % 2) * 4),
        paint.linear([
          [0, '#ffffff'],
          [1, '#fff6bd'],
        ]),
      ),
    ].join('');
  }),
);

/** Grumpy drifting mine: round body for the collision box, spikes only as a warning around it. */
const spike = sprite('spike-mine', 84, 84, (paint) => {
  const shell = paint.linear(
    [
      [0, '#6a4a86'],
      [0.5, '#3a2352'],
      [1, '#1d0f33'],
    ],
    0.2,
    0,
    0.7,
    1,
  );
  const tip = paint.linear([
    [0, '#fff0a0'],
    [0.4, '#ff9a2a'],
    [1, '#e8321c'],
  ]);
  const spikes = Array.from({ length: 10 }, (_, index) =>
    group(`rotate(${index * 36 + 18})`, inked('M-8 -22L0 -39.5L8 -22Z', tip, 2.6)),
  ).join('');
  return [
    spikes,
    inkedCircle(0, 0, 26, shell, 3),
    path('M-20 -9A22 22 0 0 1 -5 -21.6L-4 -17.6A18 18 0 0 0 -16.4 -7.4Z', '#ffffff', {
      opacity: 0.7,
    }),
    // Glowing seams, angry eyes and a toothy mouth.
    line('M14 -20Q20 -14 22 -6M-22 8Q-20 16 -13 21', '#ff7a2a', 2.4),
    ellipse(-9, -2, 6.4, 6, '#fff0a0', { stroke: INK, 'stroke-width': 2.2 }),
    ellipse(9, -2, 6.4, 6, '#fff0a0', { stroke: INK, 'stroke-width': 2.2 }),
    ellipse(-7.6, -1, 2.6, 3.4, '#d9200f'),
    ellipse(7.6, -1, 2.6, 3.4, '#d9200f'),
    line('M-17 -11L-3.6 -5.4M17 -11L3.6 -5.4', INK, 4.4),
    inked('M-13 10Q0 5 13 10Q8 19 0 19Q-8 19 -13 10Z', '#4a0b1c', 2.2),
    path('M-10 9.4L-7 14L-4 8.2ZM-2.8 8L0 13L2.8 8ZM4 8.2L7 14L10 9.4Z', '#ffffff'),
  ].join('');
});

/** Hovering doorstep, so customers read as people waiting for the courier instead of obstacles. */
const doorstep = sprite('doorstep', 104, 52, (paint) =>
  [
    path(
      'M-24 6L24 6L10 26L-10 26Z',
      paint.linear([
        [0, '#7fe9ff', 0.75],
        [1, '#7fe9ff', 0],
      ]),
    ),
    inked(
      'M-34 -4L34 -4L24 10L-24 10Z',
      paint.linear([
        [0, '#5d4aa8'],
        [1, '#2c2160'],
      ]),
      2.8,
    ),
    inkedRect(
      -46,
      -14,
      92,
      12,
      paint.linear([
        [0, '#ffc46a'],
        [1, '#d9731c'],
      ]),
      5,
      2.8,
    ),
    rect(-42, -12, 84, 3.4, '#ffffff', 1.7, { opacity: 0.55 }),
    circle(-14, 3, 2.6, '#7fe9ff'),
    circle(0, 3, 2.6, '#7fe9ff'),
    circle(14, 3, 2.6, '#7fe9ff'),
  ].join(''),
);
const bubble = sprite('bubble', 64, 66, () =>
  inked('M0 -28Q27 -28 27 -5Q27 16 6 18L-4 29L-6 18Q-27 15 -27 -5Q-27 -28 0 -28Z', '#ffffff', 3),
);
/** One corner of the handoff frame; the game places four of them. */
const zoneCorner = sprite(
  'zone-corner',
  26,
  26,
  () => line('M-9 9L-9 -9L9 -9', INK, 8) + line('M-9 9L-9 -9L9 -9', '#ffe25e', 4),
);

export const PROP_SPRITES: ReadonlyArray<Sprite> = [
  spike,
  doorstep,
  bubble,
  zoneCorner,
  zapperNode,
  zapperHalo,
  ...zapperBeams(104, 'short'),
  ...zapperBeams(208, 'long'),
  laserEmitter,
  laserFlare,
  laserBeam,
  laserAim,
  missileWarning('missile-warning', '#ff9a4d', '#e0243c'),
  missileWarning('missile-lock', '#ffe25e', '#ff5a14'),
  ...coins,
  gem,
  parcel,
  heart,
  arrow,
  glow,
  spark,
  twinkle,
  puff,
  ring,
  shard,
  streak,
  shadow,
  ...flames,
];
export { LINE };
