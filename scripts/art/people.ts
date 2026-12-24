import {
  circle,
  ellipse,
  group,
  INK,
  inked,
  inkedCircle,
  line,
  type Paint,
  path,
  type Sprite,
  sprite,
} from './svg';

/** Chibi monster residents: customers up close, smaller and darker as passers-by in the street. */
export const RESIDENTS = ['slime', 'harpy', 'neko', 'mushroom', 'ghost', 'gorgon'] as const;
export type Resident = (typeof RESIDENTS)[number];
export const RESIDENT_MOODS = ['wave', 'happy', 'walk'] as const;
type Mood = (typeof RESIDENT_MOODS)[number];

interface Look {
  readonly back: (paint: Paint, mood: Mood) => string;
  readonly dress: readonly [string, string];
  readonly eye: string;
  readonly front: (paint: Paint) => string;
  readonly hair: readonly [string, string];
  /** Drawn instead of the usual legs. */
  readonly lower?: (paint: Paint) => string;
  readonly skin: readonly [string, string];
  readonly sleeve: string;
  readonly wings?: string;
}

const WIDTH = 96;
const HEIGHT = 128;

const limb = (d: string, color: string, width: number): string =>
  line(d, INK, width + 4.6) + line(d, color, width);

const eyes = (color: string, mood: Mood): string => {
  if (mood === 'happy') {
    return line('M-13.5 -16Q-9 -22 -4.5 -16M4.5 -16Q9 -22 13.5 -16', INK, 3);
  }
  const one = (x: number): string =>
    [
      ellipse(x, -17, 4.8, 6.6, '#ffffff', { stroke: INK, 'stroke-width': 2 }),
      ellipse(x + 0.8, -16.2, 3.5, 5, color),
      ellipse(x + 0.9, -15.4, 1.9, 3.2, INK),
      circle(x - 0.6, -19, 1.7, '#ffffff'),
    ].join('');
  return one(-8.6) + one(8.6);
};

const resident = (name: Resident, look: Look, mood: Mood): Sprite =>
  sprite(`resident-${name}-${mood}`, WIDTH, HEIGHT, (paint) => {
    const skin = paint.linear([
      [0, look.skin[0]],
      [1, look.skin[1]],
    ]);
    const hair = paint.linear([
      [0, look.hair[0]],
      [1, look.hair[1]],
    ]);
    const dress = paint.linear([
      [0, look.dress[0]],
      [1, look.dress[1]],
    ]);
    const leftArm =
      mood === 'happy'
        ? 'M-11 9Q-23 2 -25 -16'
        : mood === 'walk'
          ? 'M-11 10Q-19 17 -17 25'
          : 'M-11 9Q-21 13 -20 23';
    const rightArm =
      mood === 'happy'
        ? 'M11 9Q23 2 25 -16'
        : mood === 'walk'
          ? 'M11 10Q18 17 20 23'
          : 'M11 9Q25 4 30 -12';
    const arm = (d: string): string => {
      const [x, y] = d.split(/[ Q]/).slice(-2).map(Number);
      return limb(d, look.sleeve, 6.4) + inkedCircle(x ?? 0, y ?? 0, 4.6, skin, 2.2);
    };
    const wing = (side: 1 | -1, lift: number): string =>
      group(
        `translate(${side * 10} 10) scale(${side} 1) rotate(${lift})`,
        inked(
          'M0 -5Q18 -12 36 -8Q31 -2 32 2Q26 2 26 8Q19 6 18 12Q8 12 0 6Z',
          look.wings ?? '#fff',
          2.4,
        ) + line('M8 0Q18 -4 28 -4M8 5Q14 4 20 4', INK, 1.4, { opacity: 0.5 }),
      );
    const legs =
      mood === 'walk'
        ? limb('M-5 32L-11 42', look.skin[1], 5) +
          limb('M5 32L10 43', look.skin[1], 5) +
          inked('M-17 41L-7 41L-7 48L-18 48Q-20 43 -17 41Z', look.sleeve, 2.2) +
          inked('M6 41L15 41Q20 43 18 48L6 48Z', look.sleeve, 2.2)
        : limb('M-6 32L-6 42', look.skin[1], 5) +
          limb('M6 32L6 42', look.skin[1], 5) +
          inked('M-13 41L-2 41L-2 48L-14 48Q-16 43 -13 41Z', look.sleeve, 2.2) +
          inked('M2 41L11 41Q16 43 14 48L2 48Z', look.sleeve, 2.2);
    return [
      look.back(paint, mood),
      look.lower ? look.lower(paint) : legs,
      look.wings
        ? mood === 'happy'
          ? wing(-1, -52) + wing(1, -52)
          : wing(-1, 34) + wing(1, mood === 'wave' ? -48 : 34)
        : arm(leftArm),
      inked('M-9 4L9 4Q13 16 17 33Q0 39 -17 33Q-13 16 -9 4Z', dress),
      path('M-13.6 24Q0 30 13.6 24L16 32.4Q0 38 -16 32.4Z', '#ffffff', { opacity: 0.28 }),
      look.wings ? '' : arm(rightArm),
      inked('M-22 -20Q-22 -38 0 -38Q22 -38 22 -20Q22 -3 0 -2Q-22 -3 -22 -20Z', skin),
      ellipse(-14.4, -9.4, 3.6, 2.2, '#ff6f7d', { opacity: 0.6 }),
      ellipse(14.4, -9.4, 3.6, 2.2, '#ff6f7d', { opacity: 0.6 }),
      eyes(look.eye, mood),
      mood === 'walk'
        ? line('M-3 -8.4Q0 -6 3 -8.4', INK, 2)
        : inked('M-4.6 -10Q0 -8.6 4.6 -10Q4 -3.6 0 -3.6Q-4 -3.6 -4.6 -10Z', '#c42a4c', 1.8),
      inked(
        'M-24 -14Q-28 -42 0 -43Q28 -42 24 -14Q21 -20 19.4 -26Q14 -25 9 -31Q3 -24 -8 -25Q-13 -25 -15 -30Q-19 -24 -24 -14Z',
        hair,
      ),
      path('M-17 -33Q-10 -40 2 -39.6Q-8 -36 -13 -30Z', '#ffffff', { opacity: 0.45 }),
      look.front(paint),
    ].join('');
  });

const LOOKS: Readonly<Record<Resident, Look>> = {
  slime: {
    back: (paint) =>
      inked(
        'M-24 -22Q-34 0 -27 22Q-22 27 -19 18Q-15 28 -10 20L10 20Q15 30 19 19Q24 26 27 18Q34 0 24 -22Z',
        paint.linear([
          [0, '#4be0c8'],
          [1, '#128a97'],
        ]),
      ),
    dress: ['#8df3e2', '#2fb9b6'],
    eye: '#0c6f7c',
    front: () =>
      circle(-8, -47, 4.4, '#b8fff2', { stroke: INK, 'stroke-width': 2 }) +
      circle(3, -51, 2.6, '#b8fff2', { stroke: INK, 'stroke-width': 1.6 }),
    hair: ['#6ff2dc', '#1fa3a8'],
    lower: (paint) =>
      inked(
        'M-15 28Q-34 34 -36 44Q-34 50 -20 49L22 49Q36 50 36 43Q32 34 15 28Z',
        paint.linear([
          [0, '#5fe6d2'],
          [1, '#138a98'],
        ]),
      ) + ellipse(-16, 42, 7, 2.4, '#ffffff', { opacity: 0.5 }),
    skin: ['#c8fff2', '#7fe6d6'],
    sleeve: '#63e0cf',
  },
  harpy: {
    back: (paint) =>
      inked(
        'M-22 -26Q-36 -20 -34 -4Q-28 -8 -26 -2Q-22 -8 -18 -4L18 -4Q22 -8 26 -2Q28 -8 34 -4Q36 -20 22 -26Z',
        paint.linear([
          [0, '#4f8dff'],
          [1, '#2b49b8'],
        ]),
      ),
    dress: ['#fff0b8', '#f2b33d'],
    eye: '#c96a00',
    front: () =>
      inked('M-3 -42Q-12 -56 -4 -57Q0 -52 2 -44Q4 -58 11 -55Q12 -48 6 -41Z', '#ffd24a', 2.2),
    hair: ['#7db4ff', '#3a62d8'],
    skin: ['#ffe3c8', '#f7b98d'],
    sleeve: '#f2a53d',
    wings: '#6aa2ff',
  },
  neko: {
    back: (paint) =>
      line('M12 26Q36 28 34 6Q33 -4 40 -8', INK, 11) +
      line('M12 26Q36 28 34 6Q33 -4 40 -8', '#ff9a3d', 6.6) +
      inked(
        'M-24 -22Q-32 2 -24 12L24 12Q32 2 24 -22Z',
        paint.linear([
          [0, '#ff9a3d'],
          [1, '#c4511c'],
        ]),
      ),
    dress: ['#ff6f8e', '#b8285e'],
    eye: '#2f9e44',
    front: () =>
      inked('M-22 -32L-25 -53L-8 -41Z', '#ff9a3d') +
      path('M-20.4 -36L-22 -47L-13 -40.6Z', '#ffd0d8') +
      inked('M22 -32L25 -53L8 -41Z', '#ff9a3d') +
      path('M20.4 -36L22 -47L13 -40.6Z', '#ffd0d8') +
      line('M-20 -12L-29 -13M-20 -9L-28 -7M20 -12L29 -13M20 -9L28 -7', INK, 1.4),
    hair: ['#ffb25e', '#e8691f'],
    skin: ['#ffe6d0', '#f9bd92'],
    sleeve: '#d63a6c',
  },
  mushroom: {
    back: (paint) =>
      inked(
        'M-22 -18Q-28 6 -21 16L21 16Q28 6 22 -18Z',
        paint.linear([
          [0, '#f4dcc0'],
          [1, '#b98a6a'],
        ]),
      ),
    dress: ['#f7ecd8', '#cda87c'],
    eye: '#8a3d1c',
    front: (paint) =>
      inked(
        'M-36 -26Q-37 -57 0 -58Q37 -57 36 -26Q18 -33 0 -32Q-18 -33 -36 -26Z',
        paint.linear([
          [0, '#ff6a52'],
          [1, '#b81836'],
        ]),
      ) +
      ellipse(-19, -41, 6.4, 5.2, '#fff4e0') +
      ellipse(6, -48, 7, 4.8, '#fff4e0') +
      ellipse(25, -37, 4.4, 4.2, '#fff4e0') +
      ellipse(-4, -36.6, 3.4, 2.4, '#fff4e0') +
      path('M-31 -36Q-28 -50 -12 -54Q-24 -46 -27 -34Z', '#ffffff', { opacity: 0.4 }),
    hair: ['#ffeed8', '#d8b08c'],
    skin: ['#ffeedd', '#f3c6a0'],
    sleeve: '#c4362f',
  },
  ghost: {
    back: (paint) =>
      inked(
        'M-24 -20Q-34 6 -28 28Q-24 22 -20 30Q-16 22 -12 28L12 28Q16 22 20 30Q24 22 28 28Q34 6 24 -20Z',
        paint.linear([
          [0, '#d9ccff'],
          [1, '#7d63d6'],
        ]),
      ),
    dress: ['#ffffff', '#b9a6f5'],
    eye: '#7a3df0',
    front: () =>
      inked('M13 -41Q17 -50 25 -47Q24 -40 17 -38Z', '#ff8ad0', 2) +
      inked('M13 -41Q8 -50 2 -46Q4 -39 11 -38Z', '#ff8ad0', 2) +
      inkedCircle(13, -41, 2.8, '#ffd24a', 1.8),
    hair: ['#f3edff', '#a48df0'],
    lower: (paint) =>
      inked(
        'M-15 28Q-20 44 -8 47Q-2 42 4 47Q12 50 20 41Q13 42 14 28Z',
        paint.linear([
          [0, '#efe8ff'],
          [1, '#a48df0'],
        ]),
      ),
    skin: ['#f7f1ff', '#d4c6ff'],
    sleeve: '#d9ccff',
  },
  gorgon: {
    back: (paint) => {
      const snake = (d: string, x: number, y: number, side: number): string =>
        line(d, INK, 11) +
        line(d, '#3fbf5a', 6.4) +
        inked(
          `M${x - 6} ${y}Q${x - 6} ${y - 7} ${x} ${y - 7}Q${x + 6} ${y - 7} ${x + 6} ${y}Q${x} ${y + 5} ${x - 6} ${y}Z`,
          '#6fe07e',
          2,
        ) +
        circle(x + side * 2.4, y - 2.4, 1.4, INK);
      return [
        inked(
          'M-22 -24Q-30 0 -20 8L20 8Q30 0 22 -24Z',
          paint.linear([
            [0, '#2f9e52'],
            [1, '#166b44'],
          ]),
        ),
        snake('M-16 -24Q-36 -26 -34 -8', -34, -4, -1),
        snake('M16 -24Q36 -26 35 -10', 35, -6, 1),
        snake('M-12 -34Q-26 -48 -30 -36', -31, -33, -1),
        snake('M12 -34Q24 -50 30 -40', 31, -37, 1),
      ].join('');
    },
    dress: ['#b58bff', '#6236c9'],
    eye: '#d9a400',
    front: () =>
      line('M-19 -28Q0 -35 19 -28', INK, 6) +
      line('M-19 -28Q0 -35 19 -28', '#ffd24a', 2.8) +
      inkedCircle(0, -32, 3.6, '#ff4a6a', 1.8),
    hair: ['#6fe07e', '#24924d'],
    skin: ['#ffe8cf', '#e9b583'],
    sleeve: '#7d4fe0',
  },
};

export const PEOPLE_SPRITES: ReadonlyArray<Sprite> = RESIDENTS.flatMap((name) =>
  RESIDENT_MOODS.map((mood) => resident(name, LOOKS[name], mood)),
);
