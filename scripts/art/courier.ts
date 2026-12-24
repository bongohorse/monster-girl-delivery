import type { CourierPartName } from '../../src/entities/CourierRig';
import {
  keepLargestBlob,
  loadRaster,
  maskRaster,
  outlineRaster,
  overRaster,
  type Point,
  type Point3,
  type Raster,
  renderSvg,
  resizeRaster,
  tintRaster,
  trimRaster,
} from './raster';
import { heartPath, inked } from './svg';

/**
 * Cuts the accepted courier drawing (#487) into the parts of the in-game rig. All polygons use the
 * pixels of the 1254 × 1254 drawings. Pose A supplies the body, pose B a leg that is fully visible.
 */
const SOURCE = 'assets/source/courier';
const INK: Point3 = [26, 12, 34];
const FAR_LEG_TINT: Point3 = [0.8, 0.74, 0.84];
/** Pose B draws longer legs than the compact body of pose A. */
const LEG_SCALE = 0.86;

const HEAD: ReadonlyArray<Point> = [
  [385, 370],
  [400, 300],
  [470, 215],
  [585, 205],
  [570, 95],
  [700, 95],
  [760, 190],
  [830, 190],
  [810, 130],
  [920, 130],
  [990, 230],
  [990, 320],
  [1045, 340],
  [1045, 400],
  [1000, 420],
  [1045, 470],
  [980, 520],
  [985, 590],
  [930, 600],
  [890, 645],
  [855, 640],
  [850, 610],
  [800, 612],
  [750, 606],
  [718, 590],
  [716, 604],
  [660, 582],
  [628, 545],
  [600, 538],
  [560, 520],
  [525, 480],
  [500, 505],
  [420, 500],
  [440, 465],
  [385, 430],
];
const TAIL: ReadonlyArray<Point> = [
  [170, 440],
  [350, 440],
  [350, 620],
  [372, 688],
  [402, 700],
  [404, 760],
  [330, 755],
  [285, 660],
  [280, 615],
  [170, 600],
];
const NEAR_ARM: ReadonlyArray<Point> = [
  [596, 612],
  [630, 585],
  [672, 588],
  [692, 612],
  [696, 648],
  [690, 690],
  [664, 722],
  [612, 738],
  [588, 790],
  [588, 850],
  [470, 850],
  [470, 735],
  [520, 728],
  [548, 690],
  [543, 640],
];
const FAR_ARM: ReadonlyArray<Point> = [
  [846, 700],
  [866, 690],
  [900, 692],
  [935, 740],
  [960, 690],
  [1050, 690],
  [1050, 840],
  [940, 840],
  [900, 802],
  [868, 796],
  [846, 776],
];
const BELOW_SHORTS: ReadonlyArray<Point> = [
  [400, 860],
  [560, 838],
  [596, 824],
  [625, 806],
  [682, 808],
  [716, 828],
  [738, 868],
  [780, 873],
  [832, 852],
  [880, 850],
  [880, 1254],
  [400, 1254],
];
const FLAME: ReadonlyArray<Point> = [
  [300, 762],
  [380, 752],
  [402, 740],
  [440, 752],
  [478, 758],
  [478, 930],
  [300, 930],
];
const THIGH_B: ReadonlyArray<Point> = [
  [580, 800],
  [588, 765],
  [612, 724],
  [660, 698],
  [720, 712],
  [748, 758],
  [762, 800],
  [764, 848],
  [704, 884],
  [642, 882],
  [592, 862],
];
const SHIN_B: ReadonlyArray<Point> = [
  [560, 862],
  [600, 826],
  [752, 822],
  [756, 880],
  [740, 916],
  [710, 946],
  [660, 964],
  [622, 974],
  [604, 1004],
  [572, 1040],
  [560, 1070],
  [532, 1106],
  [492, 1114],
  [484, 1146],
  [440, 1190],
  [380, 1190],
  [335, 1150],
  [335, 1070],
  [368, 968],
  [440, 964],
  [474, 986],
  [494, 934],
  [545, 874],
];

/** Jacket and pack seen behind the near arm once it swings away. */
const BEHIND_ARM = `<svg xmlns="http://www.w3.org/2000/svg" width="1254" height="1254">
  <path d="M560 560 L640 590 L700 640 L690 740 L640 772 L590 800 L556 742 L540 700Z" fill="#8f0f30" stroke="#1a0c22" stroke-width="12"/>
  <path d="M560 690 L640 720 L690 700 L684 744 L640 772 L590 800Z" fill="#5e0a26"/>
</svg>`;

/** One readable heart replaces the abstract squiggles the drawing carries on pack, cap and shirt. */
const EMBLEMS = `<svg xmlns="http://www.w3.org/2000/svg" width="1254" height="1254">
  <path d="M441 562L541 592L513 696L410 665Z" fill="#fff3e2"/>
  <g transform="translate(476 632) rotate(16)">${inked(heartPath(70), '#ff6a1f', 7)}</g>
  <path d="M776 250Q812 236 858 246L856 292Q812 284 780 298Z" fill="#c3163f"/>
  <g transform="translate(817 268) rotate(-4)">${inked(heartPath(46), '#ffc23a', 6)}</g>
  <ellipse cx="788" cy="690" rx="27" ry="21" fill="#fff6ec"/>
  <g transform="translate(788 691)">${inked(heartPath(32), '#ff6a1f', 5)}</g>
</svg>`;

export interface CourierPart {
  readonly name: CourierPartName;
  /** Joint inside the part image, in drawing pixels. */
  readonly pivot: Point;
  readonly raster: Raster;
}

const RASTER_JOINTS: Readonly<Record<CourierPartName, Point>> = {
  body: [690, 740],
  farArm: [858, 726],
  farShin: [668, 868],
  farThigh: [668, 742],
  head: [745, 596],
  nearArm: [644, 622],
  nearShin: [668, 868],
  nearThigh: [668, 742],
  tail: [392, 728],
};

const createPart = (name: CourierPartName, cut: Raster, outline: number): CourierPart => {
  const raster = keepLargestBlob(cut);
  const trimmed = trimRaster(outline > 0 ? outlineRaster(raster, outline, INK) : raster, 4);
  const [x, y] = RASTER_JOINTS[name];
  return { name, pivot: [x - trimmed.x, y - trimmed.y], raster: trimmed };
};

export const createCourierParts = async (scale: number): Promise<ReadonlyArray<CourierPart>> => {
  const poseA = overRaster(await loadRaster(`${SOURCE}/pose-a.png`), await renderSvg(EMBLEMS));
  const poseB = await loadRaster(`${SOURCE}/pose-b.png`);
  const thigh = maskRaster(poseB, [THIGH_B]);
  const shin = maskRaster(poseB, [SHIN_B]);
  const trunk = maskRaster(poseA, [HEAD, TAIL, NEAR_ARM, FAR_ARM, BELOW_SHORTS, FLAME], true);
  // The face stays under the moving head, so a nod never opens a gap at the neck.
  const neck = maskRaster(poseA, [
    [
      [690, 520],
      [850, 520],
      [845, 640],
      [700, 640],
    ],
  ]);
  const body = overRaster(overRaster(await renderSvg(BEHIND_ARM), neck), trunk);
  const parts = [
    createPart('tail', maskRaster(poseA, [TAIL]), 0),
    createPart('farArm', maskRaster(poseA, [FAR_ARM]), 5),
    createPart('farThigh', tintRaster(thigh, FAR_LEG_TINT), 9),
    createPart('farShin', tintRaster(shin, FAR_LEG_TINT), 7),
    createPart('nearThigh', thigh, 9),
    createPart('nearShin', shin, 7),
    createPart('body', body, 5),
    createPart('head', maskRaster(poseA, [HEAD]), 3),
    createPart('nearArm', maskRaster(poseA, [NEAR_ARM]), 6),
  ];
  return Promise.all(
    parts.map(async ({ name, pivot, raster }) => {
      const size = scale * (/Shin|Thigh/.test(name) ? LEG_SCALE : 1);
      return {
        name,
        pivot: [pivot[0] * size, pivot[1] * size] as const,
        raster: await resizeRaster(raster, size),
      };
    }),
  );
};
