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

/** Painting pixels per logical unit: the 1,240-pixel courier stands 68 units tall. */
export const COURIER_DRAWING_SCALE = 1_240 / 68;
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

/** Joints relative to the hip center, in painting pixels. */
const HIP = { x: 700, y: 790 } as const;
const JOINTS = {
  farArm: { x: 884 - HIP.x, y: 716 - HIP.y },
  farHip: { x: 794 - HIP.x, y: 796 - HIP.y },
  head: { x: 742 - HIP.x, y: 560 - HIP.y },
  nearArm: { x: 655 - HIP.x, y: 584 - HIP.y },
  nearHip: { x: 650 - HIP.x, y: 788 - HIP.y },
  tail: { x: 352 - HIP.x, y: 706 - HIP.y },
} as const;
/** Center of a parcel held in both hands: in front of the chest, clear of face and legs. */
const CARGO = { x: 1_000 - HIP.x, y: 690 - HIP.y } as const;
/** Hip to knee, straight down in the painting. */
const THIGH_LENGTH = 187;
/** Knee to sole. */
const SHIN_LENGTH = 285;
const TOE_LENGTH = 84;
const HEEL_LENGTH = 36;
/** Hip center above the soles on straight legs, in painting pixels. */
export const COURIER_LEG_LENGTH = THIGH_LENGTH + SHIN_LENGTH;
/**
 * How much lower than in flight the hip hangs while she runs, in painting pixels: until the soles
 * touch the street, and a little further because she runs on its surface, not on its rear edge.
 */
const STREET_CONTACT = 165;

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

/** Swings forward (negative) and back. */
const strideThigh = (phase: number): number => (-Math.sin(phase) * 40 - 8) * DEGREE;
/** The knee only folds backwards: deep while the leg travels forward, barely while it carries. */
const strideKnee = (phase: number): number =>
  (12 + Math.max(0, Math.cos(phase)) * 84 + Math.max(0, -Math.sin(phase)) * 16) * DEGREE;

/** How far heel or toe, whichever is lower, reaches below the hip. */
const legReach = (thigh: number, knee: number): number => {
  const shin = thigh + knee;
  const tip = Math.max(Math.sin(shin) * TOE_LENGTH, -Math.sin(shin) * HEEL_LENGTH);
  return Math.cos(thigh) * THIGH_LENGTH + Math.cos(shin) * SHIN_LENGTH + tip;
};

/** `stride` counts full cycles, two steps each. */
export const resolveRunPose = (stride: number): CourierPose => {
  const phase = stride * Math.PI * 2;
  const legs = {
    farKnee: strideKnee(phase + Math.PI),
    farThigh: strideThigh(phase + Math.PI),
    nearKnee: strideKnee(phase),
    nearThigh: strideThigh(phase),
  };
  const reach = Math.max(
    legReach(legs.nearThigh, legs.nearKnee),
    legReach(legs.farThigh, legs.farKnee),
  );
  // The body sinks until the lower foot meets the street, then a small hop carries each step.
  const hop = Math.max(0, Math.sin(phase * 2 + 2.2)) * 20;
  return {
    ...legs,
    bobY: STREET_CONTACT + COURIER_LEG_LENGTH - reach - hop,
    farArm: Math.sin(phase) * 34 * DEGREE - 4 * DEGREE,
    head: Math.sin(phase * 2 + 0.8) * 2.4 * DEGREE - 2 * DEGREE,
    nearArm: -Math.sin(phase) * 40 * DEGREE - 12 * DEGREE,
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
    farKnee: (mix(84, 46, rise) + drift * 7) * DEGREE,
    farThigh: (mix(-72, -4, rise) - sway * 5) * DEGREE,
    head: (-climb * 7 + drift * 1.4) * DEGREE,
    nearArm: (climb > 0 ? climb * 12 : -climb * 44) * DEGREE + sway * 4 * DEGREE,
    nearKnee: (mix(92, 62, rise) + sway * 7) * DEGREE,
    nearThigh: (mix(-50, 14, rise) + sway * 5) * DEGREE,
    tail: (climb * 16 + sway * 8) * DEGREE,
    torso: (climb > 0 ? climb * 6 : climb * 4) * DEGREE,
  };
};

/** Both arms reach around a parcel in front of the chest; legs, head and tail keep moving. */
export const carryParcel = (pose: Readonly<CourierPose>, share: number): CourierPose => ({
  ...pose,
  // The loose swing of the arms becomes a slight give of the load.
  farArm: mix(pose.farArm, -6 * DEGREE + pose.farArm * 0.08, share),
  nearArm: mix(pose.nearArm, -88 * DEGREE + pose.nearArm * 0.08, share),
});

/** In the saddle: thighs forward, shins down, both hands at the neck of the mount. */
export const resolveRidePose = (climb: number, seconds: number): CourierPose => {
  const sway = Math.sin(seconds * 7);
  return {
    bobY: -4 + sway * 5,
    farArm: (-46 - climb * 10 + sway * 3) * DEGREE,
    farKnee: (98 + sway * 4) * DEGREE,
    farThigh: -74 * DEGREE,
    head: (-climb * 6 + sway * 1.5) * DEGREE,
    nearArm: (-38 - climb * 12 - sway * 3) * DEGREE,
    nearKnee: (92 - sway * 4) * DEGREE,
    nearThigh: -62 * DEGREE,
    tail: (climb * 18 + sway * 8) * DEGREE,
    torso: (6 + climb * 5) * DEGREE,
  };
};

/** How far she has come after a hit; see `TumblePose`. */
export interface HitState {
  readonly landed: number;
  readonly restSeconds: number;
  readonly tucked: number;
}

/** After the knock on her head she waves once in a while: still alive, thanks for asking. */
const WAVE = { every: 3.4, first: 1.5, length: 1.5 } as const;
const waveShare = (restSeconds: number): number => {
  const time = restSeconds - WAVE.first;
  if (time < 0) return 0;
  const phase = (time % WAVE.every) / WAVE.length;
  return phase >= 1 ? 0 : Math.min(1, Math.sin(phase * Math.PI) * 2.2);
};

/** Curled up for a roll: knees at the chest, hands around the shins, tail along the back. */
const TUCKED_POSE: Readonly<CourierPose> = Object.freeze({
  bobY: 0,
  farArm: -58 * DEGREE,
  farKnee: 122 * DEGREE,
  farThigh: -108 * DEGREE,
  head: 24 * DEGREE,
  nearArm: -66 * DEGREE,
  nearKnee: 128 * DEGREE,
  nearThigh: -100 * DEGREE,
  tail: -52 * DEGREE,
  torso: 16 * DEGREE,
});

/**
 * Knocked out: limbs trail behind the tumbling body, curl up for the roll (`tucked`) and settle once
 * she lies on the street with her back and pack down. `landed` runs from 0 to 1, `restSeconds` counts
 * from the moment she lies still and `knockSeconds` from the thing that lands on her head (negative
 * before).
 */
export const resolveHitPose = (
  seconds: number,
  { landed = 0, restSeconds = 0, tucked = 0 }: Readonly<Partial<HitState>> = {},
  knockSeconds = -1,
): CourierPose => {
  const knock = knockSeconds < 0 ? 0 : Math.max(0, 1 - knockSeconds * 2.6);
  const shake =
    Math.sin(seconds * 26) * Math.max(0, 1 - seconds * 1.4) + Math.sin(knockSeconds * 34) * knock;
  // Lying down, 97° point at the street, 180° past her head and 277° at the sky.
  const nearArm = mix(
    74,
    mix(168, 272 + Math.sin(restSeconds * 13) * 22, waveShare(restSeconds)),
    landed,
  );
  const pose = {
    bobY: 0,
    farArm: mix(-62, -14, landed) * DEGREE + shake * 0.2,
    farKnee: (40 + landed * 34) * DEGREE,
    farThigh: -72 * DEGREE - shake * 0.2,
    head: 12 * DEGREE + shake * 0.12,
    nearArm: nearArm * DEGREE - shake * 0.2,
    nearKnee: (74 - knock * 52) * DEGREE,
    nearThigh: (-40 - knock * 34) * DEGREE + shake * 0.2,
    tail: (mix(-24, -124, landed) + Math.sin(restSeconds * 3.1) * 7 * landed) * DEGREE,
    torso: 0,
  };
  return tucked > 0 ? mixCourierPose(pose, TUCKED_POSE, tucked) : pose;
};

export interface CourierPartTransform {
  readonly name: CourierPartName;
  readonly rotation: number;
  /** Joint position relative to the hip center, in drawing pixels. */
  readonly x: number;
  readonly y: number;
}

/** Turns a point of the upper body around the hip together with the torso. */
const leanWithTorso = (joint: Readonly<{ x: number; y: number }>, pose: Readonly<CourierPose>) => {
  const cos = Math.cos(pose.torso);
  const sin = Math.sin(pose.torso);
  return {
    x: joint.x * cos - joint.y * sin,
    y: joint.x * sin + joint.y * cos + pose.bobY,
  };
};

/** Where the carried parcel sits, relative to the hip center in painting pixels. */
export const layoutCourierCargo = (pose: Readonly<CourierPose>) => ({
  rotation: pose.torso,
  ...leanWithTorso(CARGO, pose),
});

const kneeOf = (hip: Readonly<{ x: number; y: number }>, thigh: number) => ({
  x: hip.x - Math.sin(thigh) * THIGH_LENGTH,
  y: hip.y + Math.cos(thigh) * THIGH_LENGTH,
});

/** Forward kinematics, listed back to front. The torso leans around the hip; legs stay under it. */
export const layoutCourierRig = (
  pose: Readonly<CourierPose>,
): ReadonlyArray<CourierPartTransform> => {
  const attach = (
    name: CourierPartName,
    joint: Readonly<{ x: number; y: number }>,
    rotation: number,
  ): CourierPartTransform => ({
    name,
    rotation: pose.torso + rotation,
    ...leanWithTorso(joint, pose),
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
