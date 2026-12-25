/** All player-facing copy in one place. Gameplay rules never import this file. */

/** PROTOTYPE display conversion: ten logical run units read as one meter. */
const RUN_UNITS_PER_METER = 10;

const groupDigits = (value: number): string => String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

export const formatCount = (value: number): string => groupDigits(Math.max(0, Math.floor(value)));

export const formatMeters = (runDistance: number): string =>
  `${formatCount(runDistance / RUN_UNITS_PER_METER)} m`;

/** English, and as few words as possible: pictures and numbers come first. */
export const GAME_TEXT = Object.freeze({
  /** Label of the start button until the first run is over; it doubles as the only tutorial. */
  firstStart: 'Hold to fly!',
  /** The dragon turns the controls around, so the first ride says it once. */
  dive: 'Hold to dive!',
  music: 'Music',
  newRecord: 'New best!',
  pause: 'Pause',
  retry: 'Retry!',
  songs: { folk: 'Folk', funk: 'Funk', old: 'Old', pop: 'Pop', swing: 'Swing' },
  soundSets: { new: 'New', old: 'Old' },
  sounds: 'Sounds',
  start: 'Play!',
});
