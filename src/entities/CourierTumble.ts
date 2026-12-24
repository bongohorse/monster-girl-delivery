const LAUNCH_SPEED = 360;
const GRAVITY = 1_700;
const BOUNCE = 0.42;
const REST_SPEED = 60;
const STEP_SECONDS = 1 / 120;
/** Lying on the back, the hip rests closer to the street than in a standing pose. */
const REST_DROP = 3;
const REST_ROTATION = -Math.PI * 0.54;
/** A high crash leaves time for a second turn. */
const DOUBLE_TURN_CLEARANCE = 150;
const FULL_TURN = Math.PI * 2;
const GLIDE_SECONDS = 0.42;

export interface TumblePose {
  /** Offset of the position anchor from the place of the hit; positive is down. */
  readonly offsetY: number;
  readonly rotation: number;
  /** Grows from 0 to 1 once she has touched the street. */
  readonly landed: number;
  /** How often she has hit the street so far. */
  readonly impacts: number;
  /** Seconds since she came to rest; 0 while she still moves. */
  readonly restSeconds: number;
}

/**
 * PROTOTYPE aftermath of a hit: she is thrown up, turns over, bounces and stays on her back.
 * Presentation only, the run is already decided. `clearance` is the height above the street.
 */
export const resolveTumble = (seconds: number, clearance: number): Readonly<TumblePose> => {
  let offset = 0;
  let speed = -LAUNCH_SPEED;
  let firstContact = Number.POSITIVE_INFINITY;
  let impacts = 0;
  let restTime = Number.POSITIVE_INFINITY;
  for (let time = 0; time < seconds; time += STEP_SECONDS) {
    speed += GRAVITY * STEP_SECONDS;
    offset += speed * STEP_SECONDS;
    if (offset < clearance) continue;
    offset = clearance;
    firstContact = Math.min(firstContact, time);
    impacts += 1;
    speed = -speed * BOUNCE;
    if (Math.abs(speed) < REST_SPEED) {
      restTime = time;
      break;
    }
  }
  const airSeconds =
    LAUNCH_SPEED / GRAVITY +
    Math.sqrt((2 * (clearance + LAUNCH_SPEED ** 2 / (2 * GRAVITY))) / GRAVITY);
  const turned = Math.min(1, seconds / airSeconds);
  const landed = Math.max(0, Math.min(1, (seconds - firstContact) * 6));
  const turns = clearance > DOUBLE_TURN_CLEARANCE ? 2 : 1;
  return {
    impacts,
    landed,
    offsetY: offset + REST_DROP * landed,
    restSeconds: Math.max(0, seconds - restTime),
    rotation: (REST_ROTATION - turns * FULL_TURN) * turned,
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

/** The scenery glides to a halt after the hit instead of freezing in one frame. */
export const resolveAftermathGlide = (seconds: number, scrollSpeed: number): number =>
  scrollSpeed * GLIDE_SECONDS * (1 - Math.exp(-Math.max(0, seconds) / GLIDE_SECONDS));
