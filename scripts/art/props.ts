import {
  circle,
  createRandom,
  ellipse,
  heartPath,
  INK,
  inked,
  line,
  path,
  rect,
  type Sprite,
  sprite,
  starPath,
} from './svg';

/** Beams, effects and small signs of the flight corridor. Sizes are logical units. */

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
  bubble,
  zoneCorner,
  zapperHalo,
  ...zapperBeams(104, 'short'),
  ...zapperBeams(208, 'long'),
  laserFlare,
  laserBeam,
  laserAim,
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
