/** All player-facing copy in one place. Gameplay rules never import this file. */

/** PROTOTYPE display conversion: ten logical run units read as one meter. */
export const RUN_UNITS_PER_METER = 10;

const groupDigits = (value: number): string => String(value).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

export const toMeters = (runDistance: number): number =>
  Math.floor(Math.max(0, runDistance) / RUN_UNITS_PER_METER);

export const formatMeters = (runDistance: number): string =>
  `${groupDigits(toMeters(runDistance))} m`;

export const formatCount = (value: number): string => groupDigits(Math.max(0, Math.floor(value)));

export const GAME_TEXT = Object.freeze({
  bestLabel: 'Rekord',
  firstShift: 'Deine erste Schicht!',
  graze: 'Knapp!',
  handoff: 'Geliefert!',
  missedHandoff: 'Verpasst!',
  newRecord: 'Neuer Rekord!',
  parcelPickup: 'Paket an Bord!',
  pause: 'Pause',
  resume: 'Tippen zum Weiterfliegen',
  resultCoins: 'Münzen',
  resultDeliveries: 'Lieferungen',
  resultGrazes: 'Knapp vorbei',
  resultTitle: 'Schicht vorbei!',
  retry: 'Tippen für die nächste Schicht',
  speedUp: 'Schneller!',
  start: 'Tippen zum Losfliegen',
  startHint: 'Halten: steigen   ·   Loslassen: sinken',
  titleBottom: 'DELIVERY',
  titleTop: 'MONSTER GIRL',
});
