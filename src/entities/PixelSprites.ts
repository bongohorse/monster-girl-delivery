import type { Textures } from 'phaser';

/**
 * PROTOTYPE pixel art authored as text, one character per pixel. It gives the run readable
 * customers, parcels and coins until produced artwork replaces the texture keys.
 */
const PALETTE: Readonly<Record<string, string>> = {
  '#': '#1a1230',
  A: '#8fe3c4',
  a: '#4fae97',
  B: '#f4e9ff',
  b: '#c3b2e6',
  C: '#ff9d5c',
  c: '#c65f3d',
  E: '#2a1b3d',
  F: '#ffd9b8',
  f: '#e2a583',
  G: '#ffd24a',
  g: '#d98e26',
  H: '#7a4fd0',
  h: '#53339a',
  K: '#ff8fa8',
  M: '#fff3b0',
  N: '#3f6fc4',
  n: '#2a4a8f',
  O: '#c98a52',
  o: '#96602f',
  P: '#e2484f',
  p: '#a32a3c',
  S: '#9fd0ff',
  s: '#6a9adf',
  T: '#3a3357',
  W: '#ffffff',
};

const SPRITES = {
  // Slime, ghost, cat and oni customers share one 18 × 20 grid so the handoff stays readable.
  'mgd-customer-0': [
    '......######......',
    '....##AAAAAA##....',
    '...#AAWWAAAAAA#...',
    '..#AAWAAAAAAAAA#..',
    '..#AAAAAAAAAAAA#..',
    '.#AAAAAAAAAAAAAA#.',
    '.#AAEEAAAAAAEEAA#.',
    '.#AAEWAAAAAAEWAA#.',
    '.#AAEEAAAAAAEEAA#.',
    '.#AKKAAAAAAAAKKA#.',
    '.#AAAAEAAAAEAAAA#.',
    '.#aAAAAEEEEAAAAa#.',
    '..#aAAAAAAAAAAa#..',
    '..#GGGGGGGGGGGG#..',
    '.#AAAaGGggGGaAAA#.',
    '#AAAAAaAAAAaAAAAA#',
    '#AaAAAAAAAAAAAAaA#',
    '#aaAAAaaAAaaAAAaa#',
    '.#aaaaaaaaaaaaaa#.',
    '..##############..',
  ],
  'mgd-customer-1': [
    '.....########.....',
    '...##BBBBBBBB##...',
    '..#BBWWBBBBBBBB#..',
    '.#BBWBBBBBBBBBBB#.',
    '.#BBBBBBBBBBBBBB#.',
    '.#BBEEBBBBBBEEBB#.',
    '.#BBEWBBBBBBEWBB#.',
    '.#BBEEBBBBBBEEBB#.',
    '.#BKKBBBBBBBBKKB#.',
    '.#BBBBEBBBBEBBBB#.',
    '##BBBBBEEEEBBBBB##',
    '#BbBBBBBBBBBBBBbB#',
    '#BBbBBNNNNNNBBbBB#',
    '.##BBBBNNNNBBBB##.',
    '..#BBBBBnnBBBBB#..',
    '..#bBBBBBBBBBBb#..',
    '..#bBBbBBBBbBBb#..',
    '..#bBb#bBBb#bBb#..',
    '...#b#.#bb#.#b#...',
    '....#...##...#....',
  ],
  'mgd-customer-2': [
    '..#............#..',
    '.#C#..........#C#.',
    '.#CK#.######.#KC#.',
    '.#CKC#CCCCCC#CKC#.',
    '.#CCCCCCCCCCCCCC#.',
    '#CCCCCcCCCCcCCCCC#',
    '#CCcFFcCCCCcFFcCC#',
    '#CcFFFFFFFFFFFFcC#',
    '#CcFEEFFFFFFEEFcC#',
    '#CcFEWFFFFFFEWFcC#',
    '#CcFFFFFFFFFFFFcC#',
    '#CC#KFEFEEFEFK#CC#',
    '#CC.#FFEFFEFF#.CC#',
    '.#C..#ffffff#..C#.',
    '....#NNNNNNNN#....',
    '...#NNNWNNWNNN#...',
    '..#FNNNNNNNNNNF#..',
    '..#F#NNNNNNNN#F#..',
    '...##nnnnnnnn##...',
    '.....########.....',
  ],
  'mgd-customer-3': [
    '....#........#....',
    '...#M#......#M#...',
    '...#Mg######gM#...',
    '..##gHHHHHHHHg##..',
    '.#HHHHHHHHHHHHHH#.',
    '.#HHHhHHHHHHhHHH#.',
    '#HHhPPhHHHHhPPhHH#',
    '#HhPPPPPPPPPPPPhH#',
    '#HhPEEPPPPPPEEPhH#',
    '#HhPEWPPPPPPEWPhH#',
    '#HhPPPPPPPPPPPPhH#',
    '#HH#PPPEWWEPPP#HH#',
    '#HH.#PPPEEPPP#.HH#',
    '#HH..#pppppp#..HH#',
    '.#H.#MMMMMMMM#.H#.',
    '..##MMMgMMgMMM##..',
    '..#PMMMMMMMMMMP#..',
    '..#P#MMMMMMMM#P#..',
    '...##gggggggg##...',
    '.....########.....',
  ],
  'mgd-parcel': [
    '.############.',
    '#OOOOOWWOOOOO#',
    '#OOOOOWWOOOOO#',
    '#ooooobbooooo#',
    '#OOOOOWWOOOOO#',
    '#OOPPOWWOOOOO#',
    '#OOPPOWWOOOOO#',
    '#OOOOOWWOOOOO#',
    '#OOOOOWWOOOOO#',
    '#OOOOOWWOOOOO#',
    '#ooooobbooooo#',
    '.############.',
  ],
  'mgd-heart': [
    '.##...##.',
    '#PP#.#PP#',
    '#PWP#PPP#',
    '#PPPPPPP#',
    '.#PPPPP#.',
    '..#PPP#..',
    '...#P#...',
    '....#....',
  ],
  'mgd-coin-0': [
    '...####...',
    '..#GGGG#..',
    '.#GMMGGG#.',
    '#GMGggGGG#',
    '#GMGgGGgG#',
    '#GGGgGGgG#',
    '#GGGggGGg#',
    '.#GGGGgg#.',
    '..#gggg#..',
    '...####...',
  ],
  'mgd-coin-1': [
    '...####...',
    '..#GGG#...',
    '..#MGGG#..',
    '.#GMgGGg#.',
    '.#GMgGgg#.',
    '.#GGgGgg#.',
    '.#GGgGgg#.',
    '..#GGgg#..',
    '...#gg#...',
    '...####...',
  ],
  'mgd-coin-2': [
    '....##....',
    '...#MG#...',
    '...#MG#...',
    '...#MG#...',
    '...#GG#...',
    '...#GG#...',
    '...#Gg#...',
    '...#Gg#...',
    '...#gg#...',
    '....##....',
  ],
  'mgd-pixel': ['W'],
} as const;

export type PixelSpriteKey = keyof typeof SPRITES;

export const PIXEL_SPRITE_KEYS = Object.freeze(
  Object.keys(SPRITES),
) as ReadonlyArray<PixelSpriteKey>;
export const CUSTOMER_VARIANTS = 4;
export const COIN_FRAMES: ReadonlyArray<PixelSpriteKey> = Object.freeze([
  'mgd-coin-0',
  'mgd-coin-1',
  'mgd-coin-2',
  'mgd-coin-1',
]);

export const customerTextureKey = (deliveryIndex: number): PixelSpriteKey =>
  `mgd-customer-${deliveryIndex % CUSTOMER_VARIANTS}` as PixelSpriteKey;

export const readPixelSprite = (key: PixelSpriteKey): ReadonlyArray<string> => SPRITES[key];

export const getPixelSpriteColor = (symbol: string): string | null =>
  symbol === '.' ? null : (PALETTE[symbol] ?? null);

/**
 * Doubles a sprite with the Scale2x rule: diagonal steps become smooth curves without inventing
 * colors. Two passes bring the coarse authored grid closer to the courier's finer pixels.
 */
export const scalePixelRowsTwice = (rows: ReadonlyArray<string>): ReadonlyArray<string> => {
  const at = (x: number, y: number): string => rows[y]?.charAt(x) || '.';
  return rows.flatMap((row, y) => {
    let top = '';
    let bottom = '';
    for (let x = 0; x < row.length; x += 1) {
      const center = at(x, y);
      const up = at(x, y - 1);
      const down = at(x, y + 1);
      const left = at(x - 1, y);
      const right = at(x + 1, y);
      const curved = up !== down && left !== right;
      top += (curved && left === up ? left : center) + (curved && up === right ? right : center);
      bottom +=
        (curved && left === down ? left : center) + (curved && down === right ? right : center);
    }
    return [top, bottom];
  });
};

export const PIXEL_SPRITE_TEXELS = 4;

export const createPixelSpriteTextures = (textures: Textures.TextureManager): void => {
  for (const key of PIXEL_SPRITE_KEYS) {
    if (textures.exists(key)) continue;
    const rows = scalePixelRowsTwice(scalePixelRowsTwice(readPixelSprite(key)));
    const texture = textures.createCanvas(key, rows[0]?.length ?? 1, rows.length);
    if (!texture) continue;
    const context = texture.getContext();
    rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x += 1) {
        const color = getPixelSpriteColor(row.charAt(x));
        if (!color) continue;
        context.fillStyle = color;
        context.fillRect(x, y, 1, 1);
      }
    });
    texture.refresh();
  }
};
