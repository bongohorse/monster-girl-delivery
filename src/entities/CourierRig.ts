/** Cut-out rig of the courier: which part hangs where, and the angles of every movement. */
export type CourierPartName =
  | 'body'
  | 'farArm'
  | 'farShin'
  | 'farThigh'
  | 'head'
  | 'nearArm'
  | 'nearShin'
  | 'nearThigh'
  | 'tail';

/** Drawing pixels per logical unit: the 1,046-pixel courier stands 76 units tall. */
export const COURIER_DRAWING_SCALE = 1_046 / 76;
/** Size of the shipped part images relative to the drawing. */
export const COURIER_TEXTURE_SCALE = 0.2;

/** Back to front. */
export const COURIER_PART_ORDER = [
  'tail',
  'farArm',
  'farShin',
  'farThigh',
  'nearShin',
  'nearThigh',
  'body',
  'head',
  'nearArm',
] as const satisfies ReadonlyArray<CourierPartName>;

/** Joints relative to the hip center, in drawing pixels. */
const HIP = { x: 690, y: 740 } as const;
const JOINTS = {
  farArm: { x: 858 - HIP.x, y: 726 - HIP.y },
  farHip: { x: 772 - HIP.x, y: 812 - HIP.y },
  head: { x: 745 - HIP.x, y: 596 - HIP.y },
  nearArm: { x: 644 - HIP.x, y: 622 - HIP.y },
  nearHip: { x: 668 - HIP.x, y: 806 - HIP.y },
  tail: { x: 392 - HIP.x, y: 728 - HIP.y },
} as const;
/** Hip to knee, straight down in the drawing. */
const THIGH_LENGTH = 108;

/** Angles in radians; positive turns clockwise on screen. */
export interface CourierPose {
  readonly bobY: number;
  readonly farArm: number;
  readonly farKnee: number;
  readonly farThigh: number;
  readonly head: number;
  readonly nearArm: number;
  readonly nearKnee: number;
  readonly nearThigh: number;
  readonly tail: number;
  readonly torso: number;
}

const DEGREE = Math.PI / 180;
const mix = (from: number, to: number, share: number): number => from + (to - from) * share;

export const mixCourierPose = (
  from: Readonly<CourierPose>,
  to: Readonly<CourierPose>,
  share: number,
): CourierPose => ({
  bobY: mix(from.bobY, to.bobY, share),
  farArm: mix(from.farArm, to.farArm, share),
  farKnee: mix(from.farKnee, to.farKnee, share),
  farThigh: mix(from.farThigh, to.farThigh, share),
  head: mix(from.head, to.head, share),
  nearArm: mix(from.nearArm, to.nearArm, share),
  nearKnee: mix(from.nearKnee, to.nearKnee, share),
  nearThigh: mix(from.nearThigh, to.nearThigh, share),
  tail: mix(from.tail, to.tail, share),
  torso: mix(from.torso, to.torso, share),
});

/** Swings forward (negative) and back; the knee folds while the leg travels forward. */
const strideThigh = (phase: number): number => -Math.sin(phase) * 46 * DEGREE - 6 * DEGREE;
/** 0 keeps the drawn, slightly folded knee; negative stretches the leg. */
const strideKnee = (phase: number): number =>
  (Math.max(0, Math.cos(phase)) * 72 - 46 + Math.max(0, -Math.sin(phase)) * 14) * DEGREE;

/** `stride` counts full cycles, two steps each. */
export const resolveRunPose = (stride: number): CourierPose => {
  const phase = stride * Math.PI * 2;
  return {
    bobY: -Math.abs(Math.sin(phase + 0.5)) * 34,
    farArm: Math.sin(phase) * 34 * DEGREE - 4 * DEGREE,
    farKnee: strideKnee(phase + Math.PI),
    farThigh: strideThigh(phase + Math.PI),
    head: Math.sin(phase * 2 + 0.8) * 2.4 * DEGREE - 2 * DEGREE,
    nearArm: -Math.sin(phase) * 38 * DEGREE - 14 * DEGREE,
    nearKnee: strideKnee(phase),
    nearThigh: strideThigh(phase),
    tail: Math.sin(phase * 2) * 9 * DEGREE,
    torso: 9 * DEGREE,
  };
};

/** `climb` runs from -1 (falling at full speed) to 1 (climbing at full speed). */
export const resolveFlightPose = (climb: number, seconds: number): CourierPose => {
  const sway = Math.sin(seconds * 5.2);
  const drift = Math.sin(seconds * 3.1 + 1);
  const rise = (climb + 1) / 2;
  return {
    bobY: 0,
    farArm: (climb > 0 ? -climb * 40 : climb * 22) * DEGREE + drift * 4 * DEGREE,
    farKnee: (mix(46, -14, rise) + drift * 7) * DEGREE,
    farThigh: (mix(-66, 4, rise) - sway * 5) * DEGREE,
    head: (-climb * 7 + drift * 1.4) * DEGREE,
    nearArm: (climb > 0 ? climb * 12 : -climb * 44) * DEGREE + sway * 4 * DEGREE,
    nearKnee: (mix(40, 0, rise) + sway * 7) * DEGREE,
    nearThigh: (mix(-44, 24, rise) + sway * 5) * DEGREE,
    tail: (climb * 16 + sway * 8) * DEGREE,
    torso: (climb > 0 ? climb * 6 : climb * 4) * DEGREE,
  };
};

/** In the saddle: thighs forward, shins down, both hands at the neck of the mount. */
export const resolveRidePose = (climb: number, seconds: number): CourierPose => {
  const sway = Math.sin(seconds * 7);
  return {
    bobY: -4 + sway * 5,
    farArm: (-46 - climb * 10 + sway * 3) * DEGREE,
    farKnee: (74 + sway * 4) * DEGREE,
    farThigh: -74 * DEGREE,
    head: (-climb * 6 + sway * 1.5) * DEGREE,
    nearArm: (-38 - climb * 12 - sway * 3) * DEGREE,
    nearKnee: (66 - sway * 4) * DEGREE,
    nearThigh: -62 * DEGREE,
    tail: (climb * 18 + sway * 8) * DEGREE,
    torso: (6 + climb * 5) * DEGREE,
  };
};

/** Knocked out: everything trails behind the tumbling body. */
export const resolveHitPose = (seconds: number): CourierPose => {
  const shake = Math.sin(seconds * 26) * Math.max(0, 1 - seconds * 1.4);
  return {
    bobY: 0,
    farArm: -62 * DEGREE + shake * 0.2,
    farKnee: -20 * DEGREE,
    farThigh: -72 * DEGREE - shake * 0.2,
    head: 12 * DEGREE + shake * 0.12,
    nearArm: 74 * DEGREE - shake * 0.2,
    nearKnee: 20 * DEGREE,
    nearThigh: -40 * DEGREE + shake * 0.2,
    tail: -24 * DEGREE,
    torso: 0,
  };
};

export interface CourierPartTransform {
  readonly name: CourierPartName;
  readonly rotation: number;
  /** Joint position relative to the hip center, in drawing pixels. */
  readonly x: number;
  readonly y: number;
}

const kneeOf = (hip: Readonly<{ x: number; y: number }>, thigh: number) => ({
  x: hip.x - Math.sin(thigh) * THIGH_LENGTH,
  y: hip.y + Math.cos(thigh) * THIGH_LENGTH,
});

/** Forward kinematics, listed back to front. The torso leans around the hip; legs stay under it. */
export const layoutCourierRig = (
  pose: Readonly<CourierPose>,
): ReadonlyArray<CourierPartTransform> => {
  const cos = Math.cos(pose.torso);
  const sin = Math.sin(pose.torso);
  const attach = (
    name: CourierPartName,
    joint: Readonly<{ x: number; y: number }>,
    rotation: number,
  ): CourierPartTransform => ({
    name,
    rotation: pose.torso + rotation,
    x: joint.x * cos - joint.y * sin,
    y: joint.x * sin + joint.y * cos + pose.bobY,
  });
  const nearHip = { x: JOINTS.nearHip.x, y: JOINTS.nearHip.y + pose.bobY };
  const farHip = { x: JOINTS.farHip.x, y: JOINTS.farHip.y + pose.bobY };
  return [
    attach('tail', JOINTS.tail, pose.tail),
    attach('farArm', JOINTS.farArm, pose.farArm),
    { name: 'farShin', rotation: pose.farThigh + pose.farKnee, ...kneeOf(farHip, pose.farThigh) },
    { name: 'farThigh', rotation: pose.farThigh, ...farHip },
    {
      name: 'nearShin',
      rotation: pose.nearThigh + pose.nearKnee,
      ...kneeOf(nearHip, pose.nearThigh),
    },
    { name: 'nearThigh', rotation: pose.nearThigh, ...nearHip },
    attach('body', { x: 0, y: 0 }, 0),
    attach('head', JOINTS.head, pose.head),
    attach('nearArm', JOINTS.nearArm, pose.nearArm),
  ];
};
