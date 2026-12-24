import lettering from './lettering.json';
import {
  group,
  heartPath,
  INK,
  inked,
  inkedRect,
  line,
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

const white = '#ffffff';
/** System buttons are bare white symbols, so they stay behind the game and never look like loot. */
const symbol = (name: string, body: string) =>
  sprite(name, 52, 54, () => group('translate(0 2.5)', body.split(white).join(INK)) + body);
const bar = (x: number) => inkedRect(x, -14, 9.5, 28, white, 3.5, 3.4);
const wave = (d: string, color = white, width = 3.6) =>
  line(d, INK, width + 4.6) + line(d, color, width);
const speaker = inked('M-19 -6L-11 -6L-1 -14.5L-1 14.5L-11 6L-19 6Z', white, 3.4);

const pauseButton = symbol('button-pause', bar(-12) + bar(2.5));
const playButton = symbol('button-play', inked('M-10 -15L-10 15L16 0Z', white, 3.6));
const soundButton = symbol(
  'button-sound',
  speaker + wave('M6 -7Q11 0 6 7') + wave('M12.5 -12.5Q21 0 12.5 12.5'),
);
const mutedButton = symbol('button-muted', speaker + wave('M7 -7L19 7M19 -7L7 7'));

/** Nine-slice sources: corners of 28 (panel) and 22 (action) units stay unstretched. */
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

/** Frame around the picture of a place; the game tints it. */
const placeFrame = sprite('place-frame', 98, 64, () =>
  [
    rect(-47.5, -30.5, 95, 61, 'none', 12, { stroke: INK, 'stroke-width': 3 }),
    rect(-45, -28, 90, 56, 'none', 10, { stroke: '#ffffff', 'stroke-width': 3 }),
  ].join(''),
);

export const UI_SPRITES: ReadonlyArray<Sprite> = [
  pauseButton,
  playButton,
  soundButton,
  mutedButton,
  panel,
  action,
  ribbonGold,
  flag,
  near,
  placeFrame,
];

/** Drawn large on the title only, so it ships outside the atlas. */
export const LOGO_SPRITE = logo;
/** Shown by the page itself while a phone is held upright. */
export const ROTATE_PHONE_SPRITE = phone;
