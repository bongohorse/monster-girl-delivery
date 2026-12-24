/** Bent down below a courier who sweeps over her head; 1 stands upright. */
const DUCKED = 0.62;
const DUCK_REACH = 96;
/** Courier height above the street from which nobody ducks any more. */
const DUCK_HEIGHT = 185;
/** A courier on the pavement would hide someone who ducks, so she leaps over her instead. */
const LEAP_HEIGHT = 88;
/** Courier heights between which leaping turns into ducking, without a jump in the picture. */
const LEAP_BELOW = 60;
const DUCK_ABOVE = 110;
const CHEER_DISTANCE = 120;

/** After a crash: a jump of fright first, then she hurries over and stops beside the courier. */
const STARTLED_SECONDS = 0.45;
const HURRIES_AFTER = 0.8;
const HURRY_SPEED = 210;
const KEEPS_AWAY = 104;

export interface ResidentReaction {
  readonly hurrying: boolean;
  /** Upwards, in logical units. */
  readonly jump: number;
  readonly mood: 'cheers' | 'ducks' | 'leaps' | 'stands' | 'worried';
  /** Moves her along the street. */
  readonly offsetX: number;
  readonly squash: number;
}

export interface CourierInTheStreet {
  /** Seconds since the crash, or null while she flies. */
  readonly crashSeconds: number | null;
  /** Height of the courier above the street. */
  readonly height: number;
}

/** What a resident standing `ahead` units in front of the courier does about her. */
export const resolveResidentReaction = (
  ahead: number,
  { crashSeconds, height }: Readonly<CourierInTheStreet>,
  beat: number,
): Readonly<ResidentReaction> => {
  if (crashSeconds !== null) {
    const startled = Math.min(1, crashSeconds / STARTLED_SECONDS);
    const wanted = Math.max(0, Math.abs(ahead) - KEEPS_AWAY);
    const walked = Math.min(wanted, Math.max(0, crashSeconds - HURRIES_AFTER) * HURRY_SPEED);
    return {
      hurrying: walked > 0 && walked < wanted,
      jump: 4 * startled * (1 - startled) * 30,
      mood: 'worried',
      offsetX: -Math.sign(ahead) * walked,
      squash: 1,
    };
  }
  const distance = Math.abs(ahead);
  if (height < DUCK_HEIGHT && distance < DUCK_REACH) {
    const leap = Math.max(0, Math.min(1, (DUCK_ABOVE - height) / (DUCK_ABOVE - LEAP_BELOW)));
    // Down quickly, up again as she leaves; flying higher asks for less.
    const near = Math.min(1, (1 - distance / DUCK_REACH) * 2);
    const low = Math.min(1, (1 - height / DUCK_HEIGHT) * 2.5);
    return {
      hurrying: false,
      jump: leap * LEAP_HEIGHT * (1 - (distance / DUCK_REACH) ** 2),
      mood: leap > 0.5 ? 'leaps' : 'ducks',
      offsetX: 0,
      squash: 1 - (1 - DUCKED) * near * low * (1 - leap),
    };
  }
  const cheers = distance < CHEER_DISTANCE;
  return {
    hurrying: false,
    jump: cheers ? Math.abs(Math.sin(beat)) * 9 : 0,
    mood: cheers ? 'cheers' : 'stands',
    offsetX: 0,
    squash: 1,
  };
};
