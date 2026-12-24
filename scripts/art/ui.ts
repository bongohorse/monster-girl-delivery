import lettering from './lettering.json';
import {
  circle,
  ellipse,
  group,
  heartPath,
  INK,
  inked,
  inkedCircle,
  inkedRect,
  line,
  type Paint,
  path,
  rect,
  type Sprite,
  sprite,
} from './svg';

/** Interface artwork. Text stays live in the game font; only the logo is drawn lettering. */

const LILAC = [
  [0, '#a48bff'],
  [0.5, '#7352e0'],
  [1, '#4c2fb0'],
] as const;
const ORANGE = [
  [0, '#ffd65a'],
  [0.5, '#ff9a2a'],
  [1, '#ec5a14'],
] as const;

const logo = sprite('logo', 470, 236, (paint) => {
  const top = lettering['MONSTER GIRL'];
  const bottom = lettering.DELIVERY;
  const word = (letters: ReadonlyArray<string>, fill: string, depth: number, outline: number) => {
    const d = letters.join('');
    return [
      group(
        `translate(0 ${depth})`,
        path(d, INK, { stroke: INK, 'stroke-width': outline, 'stroke-linejoin': 'round' }),
      ),
      path(d, INK, { stroke: INK, 'stroke-width': outline, 'stroke-linejoin': 'round' }),
      group(
        `translate(0 ${depth * 0.55})`,
        path(d, '#7a1f3f', { stroke: '#7a1f3f', 'stroke-width': 3, 'stroke-linejoin': 'round' }),
      ),
      path(d, fill),
    ].join('');
  };
  const shine = (letters: ReadonlyArray<string>, y: number, height: number) =>
    rect(-10, y, 430, height, '#ffffff', 0, {
      'clip-path': paint.clip(`<path d="${letters.join('')}"/>`),
      opacity: 0.35,
    });
  return group(
    'rotate(-4)',
    [
      group(
        `translate(${-top.width / 2 - 8} -22)`,
        word(
          top.letters,
          paint.linear([
            [0, '#ffffff'],
            [0.55, '#ffeef6'],
            [1, '#ffb3d2'],
          ]),
          7,
          17,
        ) + shine(top.letters, -46, 16),
      ),
      group(
        `translate(${-bottom.width / 2 + 4} 72)`,
        word(bottom.letters, paint.linear(ORANGE), 10, 26) + shine(bottom.letters, -70, 24),
      ),
      // A parcel heart hangs on the lettering like a tag.
      group(
        'translate(206 -56) rotate(14)',
        inked(
          heartPath(50),
          paint.linear([
            [0, '#ff8fb4'],
            [0.6, '#ee2f5e'],
            [1, '#b8134a'],
          ]),
          5,
        ) + path('M-15 -7Q-13 -15 -7 -15Q-12 -11 -12 -4Z', '#ffffff', { opacity: 0.85 }),
      ),
    ].join(''),
  );
});

const button = (
  name: string,
  icon: (paint: Paint) => string,
  colors: typeof LILAC | typeof ORANGE = LILAC,
) =>
  sprite(name, 52, 54, (paint) =>
    [
      rect(-23, -20, 46, 45, INK, 13),
      inkedRect(-22, -23, 44, 42, paint.linear(colors), 12, 2.8),
      rect(-18, -20, 36, 13, '#ffffff', 7, { opacity: 0.28 }),
      icon(paint),
    ].join(''),
  );

const white = '#ffffff';
const glyph = (body: string) => group('translate(0 -2)', body);
const speaker = inked('M-14 -5L-8 -5L0 -12L0 12L-8 5L-14 5Z', white, 2.4);

const pauseButton = button('button-pause', () =>
  glyph(inkedRect(-10, -11, 8, 22, white, 2.5, 2.4) + inkedRect(2, -11, 8, 22, white, 2.5, 2.4)),
);
const playButton = button(
  'button-play',
  () => glyph(inked('M-8 -12L-8 12L13 0Z', white, 2.8)),
  ORANGE,
);
const soundButton = button('button-sound', () =>
  glyph(
    speaker +
      line('M5 -6Q9 0 5 6', INK, 6) +
      line('M10 -10Q17 0 10 10', INK, 6) +
      line('M5 -6Q9 0 5 6', white, 2.8) +
      line('M10 -10Q17 0 10 10', white, 2.8),
  ),
);
const mutedButton = button('button-muted', () =>
  glyph(
    speaker + line('M6 -6L16 6M16 -6L6 6', INK, 7) + line('M6 -6L16 6M16 -6L6 6', '#ff7a96', 3.4),
  ),
);

/** Nine-slice sources: corners of 28 (panel), 22 (action) and 15 (pill) units stay unstretched. */
const panel = sprite('panel', 100, 100, (paint) =>
  [
    rect(-48, -44, 96, 93, INK, 26),
    inkedRect(
      -48,
      -48,
      96,
      92,
      paint.linear([
        [0, '#3a2a72'],
        [1, '#1f1646'],
      ]),
      25,
      3.4,
    ),
    rect(-43.5, -43.5, 87, 83, 'none', 21, { stroke: '#8f77e8', 'stroke-width': 2.4 }),
  ].join(''),
);
const action = sprite('action', 80, 58, (paint) =>
  [
    rect(-38, -24, 76, 51, INK, 20),
    inkedRect(-37, -27, 74, 47, paint.linear(ORANGE), 19, 3.2),
    rect(-31, -23.5, 62, 14, white, 8, { opacity: 0.34 }),
  ].join(''),
);
const pill = sprite('pill', 60, 36, () => rect(-29, -17, 58, 34, INK, 15, { opacity: 0.62 }));

const ribbon = (name: string, face: ReadonlyArray<readonly [number, string]>, fold: string) =>
  sprite(name, 330, 74, (paint) =>
    [
      inked('M-162 -16L-112 -16L-112 32L-162 32L-146 8Z', fold, 3.2),
      inked('M162 -16L112 -16L112 32L162 32L146 8Z', fold, 3.2),
      path('M-128 20L-112 32L-112 20Z', INK),
      path('M128 20L112 32L112 20Z', INK),
      inked('M-130 -30Q0 -38 130 -30L130 20Q0 12 -130 20Z', paint.linear(face), 3.2),
      path('M-124 -25.5Q0 -33 124 -25.5L124 -17Q0 -24 -124 -17Z', white, { opacity: 0.32 }),
    ].join(''),
  );
const ribbonRed = ribbon(
  'ribbon',
  [
    [0, '#ff6f8f'],
    [0.6, '#e8305c'],
    [1, '#b4164a'],
  ],
  '#8f1240',
);
const ribbonGold = ribbon(
  'ribbon-gold',
  [
    [0, '#ffe88a'],
    [0.55, '#ffbe2e'],
    [1, '#ef8a14'],
  ],
  '#b85a0c',
);

const flag = sprite('icon-record', 34, 34, (paint) =>
  [
    inked('M-9 -12L9 -12L8 -1Q6 6 0 7Q-6 6 -8 -1Z', paint.linear(ORANGE), 2.4),
    line('M-9 -9Q-15 -9 -14 -4Q-13 0 -8 0M9 -9Q15 -9 14 -4Q13 0 8 0', INK, 4.6),
    line('M-9 -9Q-15 -9 -14 -4Q-13 0 -8 0M9 -9Q15 -9 14 -4Q13 0 8 0', '#ffb52e', 2),
    inked('M-2 7L2 7L3 11L7 11L7 14L-7 14L-7 11L-3 11Z', '#e07a16', 2.2),
    path('M-6 -9.5L-3 -9.5L-4 1Q-6 -2 -6 -9.5Z', white, { opacity: 0.8 }),
  ].join(''),
);
const near = sprite('icon-graze', 34, 34, (paint) =>
  inked(
    'M2 -15L-10 2L-2 2L-4 15L10 -3L2 -3Z',
    paint.linear([
      [0, '#d8fbff'],
      [0.5, '#5fdcff'],
      [1, '#2196e8'],
    ]),
    2.4,
  ),
);

const phone = sprite('rotate-phone', 180, 150, (paint) =>
  [
    group(
      'translate(-42 0)',
      inkedRect(-25, -45, 50, 90, '#6d5aa8', 9, 3.4) + rect(-19, -36, 38, 70, '#2a1f52', 3),
    ),
    group(
      'translate(28 18)',
      inkedRect(-50, -28, 100, 56, paint.linear(LILAC), 10, 3.4) +
        rect(-40, -22, 80, 44, '#ffb03b', 4) +
        inked(heartPath(24), '#ee2f5e', 2.6),
    ),
    line('M-12 -52Q26 -62 44 -26', INK, 11),
    line('M-12 -52Q26 -62 44 -26', white, 5),
    inked('M31 -30L58 -34L48 -10Z', white, 3),
  ].join(''),
);

/** The lantern dragon: a borrowed festival mount, made of overlapping segments. */
const SCALE = [
  [0, '#7cf0b8'],
  [0.45, '#1fb98a'],
  [1, '#0a6a68'],
] as const;
const BELLY = [
  [0, '#fff0b0'],
  [1, '#f2a93a'],
] as const;

const dragonBody = sprite('dragon-body', 74, 72, (paint) =>
  [
    inked(
      'M-12 -25Q0 -42 14 -26Z',
      paint.linear([
        [0, '#ff8a5a'],
        [1, '#d92f4a'],
      ]),
      2.6,
    ),
    inked('M-33 0Q-32 -28 0 -28Q32 -28 33 0Q32 28 0 28Q-32 28 -33 0Z', paint.linear(SCALE), 2.8),
    path('M-29 8Q-18 14 0 14Q18 14 29 8Q26 25.5 0 25.5Q-26 25.5 -29 8Z', paint.linear(BELLY)),
    line('M-14 14L-13 25M1 14.5L1 26M15 13.5L14 25', '#c9741c', 1.8),
    line('M-20 -9Q-13 -1 -6 -9M-4 -9Q3 -1 10 -9M12 -9Q18 -2 24 -9', '#0c7a72', 2.2),
    path('M-25 -10Q-20 -23 0 -24Q-12 -20 -18 -8Z', white, { opacity: 0.55 }),
  ].join(''),
);
const dragonTail = sprite('dragon-tail', 94, 60, (paint) =>
  [
    inked(
      'M-14 0Q-34 -24 -41 -10Q-30 -8 -31 0Q-30 8 -41 14Q-32 26 -14 6Z',
      paint.linear([
        [0, '#ff8a5a'],
        [1, '#d92f4a'],
      ]),
      2.6,
    ),
    inked('M41 -18Q10 -20 -20 -2Q-22 1 -20 4Q10 22 41 18Q46 0 41 -18Z', paint.linear(SCALE), 2.8),
    path('M39 8Q10 14 -14 3Q12 19 39 15Z', paint.linear(BELLY)),
    path('M34 -13Q12 -14 -4 -5Q14 -9 34 -8Z', white, { opacity: 0.5 }),
  ].join(''),
);
const dragonHead = sprite('dragon-head', 132, 116, (paint) =>
  [
    // Mane, horns and ear sit behind the skull.
    inked(
      'M-14 -30Q-52 -44 -58 -22Q-46 -20 -46 -14Q-62 -10 -58 6Q-46 4 -42 10Q-52 20 -42 32Q-22 34 -8 18Z',
      paint.linear([
        [0, '#ff8a5a'],
        [1, '#d92f4a'],
      ]),
      2.8,
    ),
    inked(
      'M-12 -28Q-26 -48 -44 -50Q-36 -54 -20 -50Q2 -44 6 -28Z',
      paint.linear([
        [0, '#fff2c0'],
        [1, '#e8a23a'],
      ]),
      2.6,
    ),
    inked(
      'M4 -32Q-2 -48 -14 -55Q4 -54 14 -46Q22 -40 20 -30Z',
      paint.linear([
        [0, '#fff2c0'],
        [1, '#e8a23a'],
      ]),
      2.6,
    ),
    // Skull and snout.
    inked(
      'M-34 -4Q-34 -36 0 -37Q22 -37 30 -20Q52 -22 60 -8Q64 6 52 12Q44 30 14 31Q-34 32 -34 -4Z',
      paint.linear(SCALE),
      3,
    ),
    path('M52 12Q44 28 14 28Q-14 28 -26 14Q-6 20 14 18Q36 16 52 12Z', paint.linear(BELLY)),
    line('M58 8Q38 18 14 13', INK, 3),
    inked('M36 13L39 22L44 11Z', white, 1.8),
    ellipse(50, -9, 3, 2.2, INK),
    // Eye.
    ellipse(15, -10, 10, 11.5, white, { stroke: INK, 'stroke-width': 2.6 }),
    ellipse(
      18,
      -9,
      6,
      8,
      paint.linear([
        [0, '#ffb52e'],
        [1, '#d9481c'],
      ]),
    ),
    ellipse(19, -9, 2.8, 5.4, INK),
    circle(16, -13, 2.4, white),
    line('M2 -24Q14 -28 26 -20', INK, 3.4),
    ellipse(2, 6, 6, 3.6, '#ff8f8f', { opacity: 0.75 }),
    path('M-28 -8Q-24 -30 0 -32Q-16 -26 -20 -8Z', white, { opacity: 0.55 }),
    // Whisker with the little lantern light it follows.
    line('M54 2Q66 14 58 28', INK, 5),
    line('M54 2Q66 14 58 28', '#ffd65a', 2.2),
  ].join(''),
);
const lantern = sprite('dragon-lantern', 76, 92, (paint) =>
  [
    circle(
      0,
      2,
      38,
      paint.radial([
        [0, '#ffe08a', 0.75],
        [0.6, '#ff9a2a', 0.3],
        [1, '#ff7a1a', 0],
      ]),
    ),
    line('M0 -42L0 -28', INK, 5),
    line('M0 -42L0 -28', '#ffd65a', 2),
    inked(
      'M-22 0Q-22 -24 0 -24Q22 -24 22 0Q22 26 0 26Q-22 26 -22 0Z',
      paint.linear([
        [0, '#ff8f6a'],
        [0.5, '#f0344e'],
        [1, '#a81248'],
      ]),
      3,
    ),
    line('M-9 -22Q-14 0 -9 24M9 -22Q14 0 9 24', '#8f1240', 1.8, { opacity: 0.7 }),
    inkedRect(-12, -29, 24, 7, '#ffcf4a', 2.5, 2.4),
    inkedRect(-12, 23, 24, 7, '#ffcf4a', 2.5, 2.4),
    line('M-6 31L-6 42M0 31L0 45M6 31L6 42', '#ffcf4a', 2.6),
    // Dragon emblem: head curl in gold.
    path(
      'M-9 7Q-13 -9 2 -11Q12 -11 12 -3Q12 3 5 3Q8 -1 4 -4Q-3 -5 -2 5Q-1 11 8 10Q-3 17 -9 7Z',
      '#ffe08a',
      { stroke: '#8f1240', 'stroke-width': 1.4 },
    ),
    path('M-17 -6Q-15 -19 -5 -20Q-12 -14 -12 -3Z', white, { opacity: 0.6 }),
  ].join(''),
);
const shield = sprite('mount-ring', 120, 120, (paint) =>
  circle(
    0,
    0,
    58,
    paint.radial([
      [0, '#ffe08a', 0],
      [0.74, '#ffe08a', 0.05],
      [0.92, '#ffd65a', 0.6],
      [1, '#ffffff', 0],
    ]),
  ),
);

export const UI_SPRITES: ReadonlyArray<Sprite> = [
  pauseButton,
  playButton,
  soundButton,
  mutedButton,
  panel,
  action,
  pill,
  ribbonRed,
  ribbonGold,
  flag,
  near,
  dragonBody,
  dragonTail,
  dragonHead,
  lantern,
  shield,
  sprite('dot', 12, 12, () => inkedCircle(0, 0, 4, white, 1.6)),
];

/** Drawn large on the title only, so it ships outside the atlas. */
export const LOGO_SPRITE = logo;
/** Shown by the page itself while a phone is held upright. */
export const ROTATE_PHONE_SPRITE = phone;
