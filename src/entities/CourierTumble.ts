const LAUNCH_SPEED = 300;
const GRAVITY = 1_700;
const BOUNCE = 0.42;
const REST_SPEED = 60;
const STEP_SECONDS = 1 / 120;
/** Lying on the back, the hip rests closer to the street than in a standing pose. */
const REST_DROP = 3;
const REST_ROTATION = -Math.PI * 0.54;
const TUMBLE_TURNS = 1;
const GLIDE_SECONDS = 0.34;

export interface TumblePose {
  /** Offset of the position anchor from the place of the hit; positive is down. */
  readonly offsetY: number;
  readonly rotation: number;
}

/**
 * PROTOTYPE aftermath of a hit: she is thrown up, turns once, bounces and stays on her back.
 * Presentation only, the run is already decided. `clearance` is the height above the street.
 */
export const resolveTumble = (seconds: number, clearance: number): Readonly<TumblePose> => {
  let offset = 0;
  let speed = -LAUNCH_SPEED;
  let firstContact = Number.POSITIVE_INFINITY;
  let resting = false;
  for (let time = 0; time < seconds && !resting; time += STEP_SECONDS) {
    speed += GRAVITY * STEP_SECONDS;
    offset += speed * STEP_SECONDS;
    if (offset < clearance) continue;
    offset = clearance;
    firstContact = Math.min(firstContact, time);
    speed = -speed * BOUNCE;
    resting = Math.abs(speed) < REST_SPEED;
  }
  const airSeconds =
    LAUNCH_SPEED / GRAVITY +
    Math.sqrt((2 * (clearance + LAUNCH_SPEED ** 2 / (2 * GRAVITY))) / GRAVITY);
  const turned = Math.min(1, seconds / airSeconds);
  const landed = Math.max(0, Math.min(1, (seconds - firstContact) * 6));
  return {
    offsetY: offset + REST_DROP * landed,
    rotation: (REST_ROTATION - TUMBLE_TURNS * Math.PI * 2) * turned,
  };
};

/** The scenery glides to a halt after the hit instead of freezing in one frame. */
export const resolveAftermathGlide = (seconds: number, scrollSpeed: number): number =>
  scrollSpeed * GLIDE_SECONDS * (1 - Math.exp(-Math.max(0, seconds) / GLIDE_SECONDS));
