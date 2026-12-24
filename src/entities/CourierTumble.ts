const LAUNCH_SPEED = 360;
const GRAVITY = 1_700;
const BOUNCE = 0.42;
const REST_SPEED = 100;
/** Share of the run's speed that is left after the hit, and after every touch of the street. */
const FORWARD_AFTER_HIT = 0.92;
const FORWARD_AFTER_BOUNCE = 0.84;
/** She rolls and slides for this long: a little longer the faster she comes down. */
const GROUND_SECONDS = { least: 0.42, perSpeed: 1 / 1_150 } as const;
/** Way per turn. A real roll would spin too fast to follow. */
const DISTANCE_PER_TURN = 215;
/** Share of the way over the ground that is a slide on her back, without turning. */
const SLIDE_SHARE = 0.55;
/** Lying on the back, the hip rests closer to the street than in a standing pose. */
const REST_DROP = 3;
const REST_ROTATION = -Math.PI * 0.54;
/** Head down, she is longer than from the hip to the soles. */
const HEAD_CLEARANCE = 9;
const FULL_TURN = Math.PI * 2;
/** Arms and legs fly about first, then she curls up. */
const TUCK_SECONDS = { from: 0.1, length: 0.2 } as const;
/** Slower than this nothing raises dust any more. */
const DUST_SPEED = 70;

const clampUnit = (value: number): number => Math.max(0, Math.min(1, value));

interface CrashHop {
  readonly distance: number;
  readonly offsetY: number;
  readonly seconds: number;
  readonly startSeconds: number;
  readonly velocityX: number;
  readonly velocityY: number;
}

/** Everything about a crash that is known in the moment of the hit. */
export interface CrashPlan {
  readonly clearance: number;
  readonly hops: ReadonlyArray<Readonly<CrashHop>>;
  /** Roll and slide along the street after the last bounce. */
  readonly ground: Readonly<{ distance: number; startSeconds: number; velocityX: number }>;
  readonly groundSeconds: number;
  readonly rotation: number;
  /** Way after which she stops turning over. */
  readonly rollDistance: number;
}

/**
 * PROTOTYPE aftermath of a hit: she is thrown up, turns over, bounces, rolls and slides on her back
 * until her speed is used up, so a fast run ends with a long slide. Presentation only, the run is
 * already decided. `clearance` is the height above the street.
 */
export const planCrash = (clearance: number, scrollSpeed: number): Readonly<CrashPlan> => {
  const hops: CrashHop[] = [];
  let distance = 0;
  let offsetY = 0;
  let startSeconds = 0;
  let velocityX = Math.max(0, scrollSpeed) * FORWARD_AFTER_HIT;
  let velocityY = -LAUNCH_SPEED;
  while (velocityY < -REST_SPEED) {
    const seconds =
      (-velocityY + Math.sqrt(velocityY ** 2 + 2 * GRAVITY * Math.max(0, clearance - offsetY))) /
      GRAVITY;
    hops.push({ distance, offsetY, seconds, startSeconds, velocityX, velocityY });
    distance += velocityX * seconds;
    startSeconds += seconds;
    offsetY = clearance;
    velocityY = -(velocityY + GRAVITY * seconds) * BOUNCE;
    velocityX *= FORWARD_AFTER_BOUNCE;
  }
  const groundSeconds = GROUND_SECONDS.least + velocityX * GROUND_SECONDS.perSpeed;
  const groundDistance = (velocityX * groundSeconds) / 2;
  const rollDistance = distance + groundDistance * (1 - SLIDE_SHARE);
  const turns = Math.max(1, Math.round(rollDistance / DISTANCE_PER_TURN));
  return {
    clearance,
    ground: { distance, startSeconds, velocityX },
    groundSeconds,
    hops,
    rollDistance,
    rotation: REST_ROTATION + turns * FULL_TURN,
  };
};

export interface TumblePose {
  /** Way she and the picture have travelled since the hit. */
  readonly distance: number;
  /** Offset of the position anchor from the place of the hit; positive is down. */
  readonly offsetY: number;
  readonly rotation: number;
  /** Grows from 0 to 1 when she stops turning and stretches out on her back. */
  readonly landed: number;
  /** How often she has hit the street so far. */
  readonly impacts: number;
  /** Seconds since she came to rest; 0 while she still moves. */
  readonly restSeconds: number;
  /** She rolls or slides along the street fast enough to raise dust. */
  readonly scraping: boolean;
  /** From 0, limbs flying about, to 1, curled up. */
  readonly tucked: number;
}

export const resolveTumble = (plan: Readonly<CrashPlan>, seconds: number): Readonly<TumblePose> => {
  const { clearance, ground, groundSeconds, hops, rollDistance, rotation } = plan;
  const time = Math.max(0, seconds);
  const slideSeconds = Math.min(groundSeconds, time - ground.startSeconds);
  let distance = 0;
  let offsetY = clearance;
  let impacts = hops.length;
  if (slideSeconds >= 0) {
    distance =
      ground.distance +
      ground.velocityX * slideSeconds * (1 - slideSeconds / (2 * Math.max(1e-6, groundSeconds)));
  } else {
    const index = hops.findIndex((hop) => time < hop.startSeconds + hop.seconds);
    const hop = hops[Math.max(0, index)] as Readonly<CrashHop>;
    const air = time - hop.startSeconds;
    impacts = Math.max(0, index);
    distance = hop.distance + hop.velocityX * air;
    offsetY = hop.offsetY + hop.velocityY * air + 0.5 * GRAVITY * air * air;
  }
  // A crash without speed still ends on her back.
  const rolled = rollDistance > 1 ? clampUnit(distance / rollDistance) : clampUnit(time * 3);
  const turned = 1 - (1 - rolled) ** 1.2;
  const landed = clampUnit((rolled - 0.86) / 0.14);
  const angle = rotation * turned;
  const upsideDown = (1 - Math.cos(angle)) / 2;
  const nearStreet = clampUnit(1 - (clearance - offsetY) / 40);
  return {
    distance,
    impacts,
    landed,
    offsetY: offsetY + REST_DROP * landed - HEAD_CLEARANCE * upsideDown * nearStreet * (1 - landed),
    restSeconds: Math.max(0, time - ground.startSeconds - groundSeconds),
    rotation: angle,
    scraping:
      slideSeconds >= 0 && ground.velocityX * (1 - slideSeconds / groundSeconds) > DUST_SPEED,
    tucked: clampUnit((time - TUCK_SECONDS.from) / TUCK_SECONDS.length) * (1 - landed),
  };
};

/** The falling thing knocks on her forehead this long after she came to rest. */
export const DROP_DELAY_SECONDS = 0.5;
const DROP_HOP_SECONDS = 0.42;
const DROP_HOP_DISTANCE = 58;
const DROP_HOP_HEIGHT = 34;
/** Face of the resting courier relative to her position anchor. */
export const RESTING_HEAD = { x: -32, y: 1 } as const;
const HEAD_RADIUS = 15;

export interface DropPose {
  /** Relative to the resting courier's position anchor. */
  readonly x: number;
  readonly y: number;
  readonly rotation: number;
  readonly hasHit: boolean;
}

/**
 * Comic timing: whatever she carried comes down last, knocks on her forehead and rolls off. It drops
 * from `fallHeight` above her and comes to rest `restY` below the anchor.
 */
export const resolveDrop = (
  restSeconds: number,
  fallHeight: number,
  restY: number,
): Readonly<DropPose> => {
  const headTop = RESTING_HEAD.y - HEAD_RADIUS;
  if (restSeconds < DROP_DELAY_SECONDS) {
    const share = Math.max(0, restSeconds) / DROP_DELAY_SECONDS;
    return {
      hasHit: false,
      rotation: share * FULL_TURN,
      x: RESTING_HEAD.x,
      y: headTop - fallHeight * (1 - share * share),
    };
  }
  const hop = Math.min(1, (restSeconds - DROP_DELAY_SECONDS) / DROP_HOP_SECONDS);
  return {
    hasHit: true,
    rotation: -hop * Math.PI,
    x: RESTING_HEAD.x - DROP_HOP_DISTANCE * hop,
    y: headTop + (restY - headTop) * hop - Math.sin(hop * Math.PI) * DROP_HOP_HEIGHT,
  };
};
