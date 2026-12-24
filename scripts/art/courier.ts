import type { CourierPartName } from '../../src/entities/CourierRig';
import {
  keepLargestBlob,
  loadRaster,
  maskRaster,
  outlineRaster,
  overRaster,
  type Point,
  type Point3,
  placeRasters,
  type Raster,
  renderSvg,
  resizeRaster,
  tintRaster,
  trimRaster,
  turnRasterLeft,
} from './raster';
import { heartPath, inked } from './svg';

/**
 * Cuts the painted courier into the parts of the in-game rig. All polygons use the pixels of the
 * 1254 × 1254 painting. She flies with folded legs there: the far leg supplies the thigh, the near
 * one the shin, and both legs of the rig share them.
 */
const SOURCE = 'assets/source/painted/courier';
const INK: Point3 = [10, 6, 14];
const FAR_LEG_TINT: Point3 = [0.78, 0.72, 0.84];
const THIGH_SCALE = 1.02;
const SHIN_SCALE = 0.86;

const HEAD: ReadonlyArray<Point> = [
  [330, 200],
  [400, 100],
  [540, 0],
  [1010, 0],
  [1080, 260],
  [1080, 560],
  [940, 620],
  [886, 616],
  [864, 592],
  [838, 591],
  [812, 583],
  [778, 576],
  [772, 562],
  [752, 556],
  [722, 546],
  [698, 548],
  [673, 547],
  [648, 545],
  [607, 534],
  [590, 524],
  [557, 517],
  [546, 503],
  [534, 484],
  [507, 470],
  [465, 463],
  [440, 468],
  [402, 462],
  [330, 440],
];
const TAIL: ReadonlyArray<Point> = [
  [120, 400],
  [309, 400],
  [309, 622],
  [320, 652],
  [342, 680],
  [362, 692],
  [362, 728],
  [300, 740],
  [120, 740],
];
const NEAR_ARM: ReadonlyArray<Point> = [
  [631, 551],
  [655, 547],
  [676, 552],
  [689, 566],
  [694, 588],
  [690, 613],
  [680, 634],
  [667, 652],
  [650, 667],
  [650, 688],
  [637, 713],
  [619, 727],
  [604, 727],
  [591, 743],
  [567, 752],
  [566, 792],
  [555, 814],
  [519, 834],
  [500, 822],
  [478, 849],
  [459, 856],
  [434, 854],
  [390, 832],
  [390, 788],
  [423, 761],
  [494, 724],
  [515, 711],
  [527, 688],
  [521, 672],
  [524, 650],
  [540, 625],
  [580, 610],
  [585, 600],
  [598, 589],
  [614, 563],
];
const FAR_ARM: ReadonlyArray<Point> = [
  [868, 672],
  [884, 655],
  [1130, 655],
  [1130, 840],
  [900, 840],
  [868, 792],
  [850, 762],
  [868, 744],
];
const BELOW_SHORTS: ReadonlyArray<Point> = [
  [340, 780],
  [594, 780],
  [616, 794],
  [650, 798],
  [686, 812],
  [712, 834],
  [738, 844],
  [764, 838],
  [790, 818],
  [826, 806],
  [880, 800],
  [880, 1254],
  [340, 1254],
];
/** The leg of the shorts moves with the thigh, so the hip never opens a gap. */
const THIGH: ReadonlyArray<Point> = [
  [740, 873],
  [762, 850],
  [778, 806],
  [798, 778],
  [824, 772],
  [842, 792],
  [856, 836],
  [861, 862],
  [868, 884],
  [872, 916],
  [863, 960],
  [861, 990],
  [843, 1028],
  [806, 1057],
  [771, 1059],
  [749, 1049],
  [738, 1030],
  [757, 1000],
  [762, 975],
  [762, 948],
  [750, 916],
];
const SHIN: ReadonlyArray<Point> = [
  [547, 917],
  [589, 918],
  [597, 931],
  [612, 942],
  [631, 954],
  [643, 933],
  [664, 916],
  [692, 901],
  [717, 901],
  [740, 907],
  [752, 923],
  [761, 958],
  [757, 988],
  [739, 1016],
  [714, 1026],
  [674, 1030],
  [639, 1025],
  [606, 1018],
  [589, 1022],
  [561, 1027],
  [555, 1042],
  [530, 1056],
  [505, 1072],
  [482, 1094],
  [455, 1114],
  [435, 1118],
  [400, 1108],
  [374, 1080],
  [362, 1044],
  [366, 1010],
  [385, 980],
  [416, 948],
  [418, 918],
  [440, 888],
  [470, 872],
  [505, 870],
  [535, 888],
];

/** Pack side and strap that the near arm hides until it swings away. */
const BEHIND_ARM = `<svg xmlns="http://www.w3.org/2000/svg" width="1254" height="1254">
  <path d="M540 540L640 548L690 600L668 700L650 748L604 744L520 716Z" fill="#a80a1c" stroke="#0a060e" stroke-width="12"/>
  <path d="M520 716L548 640L600 672L662 690L650 748L604 744Z" fill="#5c0616"/>
</svg>`;

/** The painting leaves the label of the pack blank for the emblem of the delivery service. */
const EMBLEM = `<svg xmlns="http://www.w3.org/2000/svg" width="1254" height="1254">
  <g transform="translate(443 588) rotate(15)">${inked(heartPath(104), '#ff2e4d', 9)}</g>
</svg>`;

/** Knocked out: the open eyes and the laugh disappear under a squeezed face. */
const HIT_FACE = `<svg xmlns="http://www.w3.org/2000/svg" width="1254" height="1254">
  <g fill="#ffbf8e">
    <ellipse cx="752" cy="428" rx="60" ry="56"/>
    <ellipse cx="882" cy="438" rx="36" ry="50"/>
    <ellipse cx="812" cy="508" rx="42" ry="38"/>
  </g>
  <g fill="none" stroke="#0a060e" stroke-width="15" stroke-linecap="round" stroke-linejoin="round">
    <path d="M714 396L786 432L712 464"/>
    <path d="M908 400L852 434L910 466"/>
  </g>
  <path d="M770 500Q790 482 810 498Q830 482 852 496Q862 530 838 536Q812 520 786 540Q764 532 770 500Z" fill="#fff" stroke="#0a060e" stroke-width="8" stroke-linejoin="round"/>
  <path d="M768 516Q812 502 856 514M797 494L799 532M826 491L828 526" fill="none" stroke="#0a060e" stroke-width="5"/>
</svg>`;

/** The rig swaps the head to change the expression. */
export type CourierSpriteName = CourierPartName | 'headHit' | 'headWink';

export interface CourierPart {
  readonly name: CourierSpriteName;
  /** Joint inside the part image, in drawing pixels. */
  readonly pivot: Point;
  readonly raster: Raster;
}

const WINK_AT = { x: 330, y: 0 } as const;
const JOINTS = {
  body: [700, 790],
  farArm: [884, 716],
  head: [742, 560],
  nearArm: [655, 584],
  shin: [702, 965],
  tail: [352, 706],
  thigh: [806, 818],
} as const satisfies Record<string, Point>;

const createPart = (
  name: CourierSpriteName,
  cut: Raster,
  [x, y]: Point,
  outline: number,
): CourierPart => {
  const raster = keepLargestBlob(cut);
  const trimmed = trimRaster(outline > 0 ? outlineRaster(raster, outline, INK) : raster, 4);
  return { name, pivot: [x - trimmed.x, y - trimmed.y], raster: trimmed };
};

const partScale = (name: CourierSpriteName): number =>
  /Shin/.test(name) ? SHIN_SCALE : /Thigh/.test(name) ? THIGH_SCALE : 1;

export const loadCourierPainting = async (): Promise<Raster> =>
  overRaster(await loadRaster(`${SOURCE}/flight.webp`), await renderSvg(EMBLEM));

export const createCourierParts = async (scale: number): Promise<ReadonlyArray<CourierPart>> => {
  const painting = await loadCourierPainting();
  const thigh = maskRaster(painting, [THIGH]);
  const shin = turnRasterLeft(maskRaster(painting, [SHIN]));
  // A quarter turn to the left maps (x, y) to (y, width - x).
  const knee: Point = [JOINTS.shin[1], painting.width - JOINTS.shin[0]];
  const trunk = maskRaster(painting, [HEAD, TAIL, NEAR_ARM, FAR_ARM, BELOW_SHORTS], true);
  // The face stays under the moving head, so a nod never opens a gap at the neck.
  const neck = maskRaster(painting, [
    [
      [690, 470],
      [850, 470],
      [845, 600],
      [712, 600],
    ],
  ]);
  const body = overRaster(overRaster(await renderSvg(BEHIND_ARM), neck), trunk);
  // The winking head was painted on the same canvas; only its part of it is stored.
  const wink = await loadRaster(`${SOURCE}/head-wink.webp`);
  const winkCanvas = placeRasters(painting.width, painting.height, [{ raster: wink, ...WINK_AT }]);
  const hitFace = overRaster(painting, await renderSvg(HIT_FACE));
  const parts = [
    createPart('headHit', maskRaster(hitFace, [HEAD]), JOINTS.head, 4),
    createPart('headWink', maskRaster(winkCanvas, [HEAD]), JOINTS.head, 4),
    createPart('tail', maskRaster(painting, [TAIL]), JOINTS.tail, 4),
    createPart('farArm', maskRaster(painting, [FAR_ARM]), JOINTS.farArm, 6),
    createPart('farThigh', tintRaster(thigh, FAR_LEG_TINT), JOINTS.thigh, 9),
    createPart('farShin', tintRaster(shin, FAR_LEG_TINT), knee, 7),
    createPart('nearThigh', thigh, JOINTS.thigh, 9),
    createPart('nearShin', shin, knee, 7),
    createPart('body', body, JOINTS.body, 6),
    createPart('head', maskRaster(painting, [HEAD]), JOINTS.head, 4),
    createPart('nearArm', maskRaster(painting, [NEAR_ARM]), JOINTS.nearArm, 7),
  ];
  return Promise.all(
    parts.map(async ({ name, pivot, raster }) => {
      const size = scale * partScale(name);
      return {
        name,
        pivot: [pivot[0] * size, pivot[1] * size] as const,
        raster: await resizeRaster(raster, size),
      };
    }),
  );
};
