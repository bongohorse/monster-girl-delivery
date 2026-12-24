import { PROTOTYPE_WAVE_TUNING } from '../config/DeliveryTuning';
import { PROTOTYPE_RUN_MOTION_DEFAULTS, type RunMotionValues } from '../config/RunMotionConfig';
import { calculateDifficulty } from '../difficulty/DifficultySystem';
import {
  type LogicalCollectibleSpawnInstance,
  PROTOTYPE_COLLECTIBLE_VALUE,
  PROTOTYPE_GEM_VALUE,
} from '../generation/GeneratedCollectibles';
import { getFirstPlayerContactSeconds } from './PrototypeCollectibles';
import type { RunMotionState } from './RunMotionSimulation';
import type { VerticalFlightBounds, VerticalFlightTrajectory } from './VerticalFlightSimulation';

/**
 * PROTOTYPE jackpot (#280). A golden piggy bank flutters along ahead of the courier, drops a trail
 * of coins and gets tired: the courier slowly catches up. Flying into it breaks it, and its coins
 * rain down along a path of small hops. Everything is timed in seconds at the speed of its wave, but
 * placed in logical run units, so the whole scene follows the run and pauses with it.
 */
export const PROTOTYPE_PIGGY_BANK_TUNING = Object.freeze({
  /** Calm stretch of the third wave, then of every sixth: never shared with lantern or customer. */
  firstWave: 2,
  waveInterval: 6,
  /** Lead over the courier when it appears, beyond the right edge, and while it flutters ahead. */
  farLead: 900,
  lead: 430,
  arriveSeconds: 1.7,
  flutterSeconds: 1.6,
  /** Time in which its lead melts away. */
  tireSeconds: 2.6,
  trailCoinSpacing: 52,
  /** Height and duration of the gentle wave the bank and its trail follow. */
  trailWave: 50,
  waveSeconds: 1.5,
  /** The trail ends level, this far before the place where the courier catches up. */
  levelBefore: 210,
  jackpotStart: 300,
  jackpotSeconds: 1.05,
  jackpotColumns: 14,
  jackpotRowSpacing: 34,
  safeBefore: 130,
  safeAfter: 90,
});

export const PIGGY_BANK_HALF_SIZE = 26;
export const PIGGY_BANK_PATTERN_ID = 'piggy-bank';
export const PIGGY_BANK_TRAIL_ID = 'trail';
export const PIGGY_BANK_JACKPOT_ID = 'jackpot';

export interface PiggyBank {
  readonly index: number;
  /** Where the courier would draw level with it. */
  readonly runDistance: number;
  /** Run units per second in its wave. */
  readonly speed: number;
  readonly y: number;
}

export interface PiggyBankRunState {
  /** The bank on stage, from the moment it flies in until its last coin has passed. */
  readonly bank: Readonly<PiggyBank> | null;
  /** Run distance of the hit that broke it. */
  readonly brokenAtDistance: number | null;
  /** Coins that currently belong to it, ordered by run distance. */
  readonly coins: ReadonlyArray<Readonly<LogicalCollectibleSpawnInstance>>;
}

export const EMPTY_PIGGY_BANK_RUN_STATE: Readonly<PiggyBankRunState> = Object.freeze({
  bank: null,
  brokenAtDistance: null,
  coins: Object.freeze([]),
});

const TUNING = PROTOTYPE_PIGGY_BANK_TUNING;
const FIRST_BANK_DISTANCE =
  PROTOTYPE_WAVE_TUNING.distance * TUNING.firstWave + PROTOTYPE_WAVE_TUNING.calmDistance;
const BANK_REPEAT_DISTANCE = PROTOTYPE_WAVE_TUNING.distance * TUNING.waveInterval;
/** The part of the screen behind the courier. */
const BEHIND_COURIER = 340;

export const createPiggyBank = (
  index: number,
  bounds: Readonly<VerticalFlightBounds>,
): Readonly<PiggyBank> => {
  const runDistance = FIRST_BANK_DISTANCE + index * BANK_REPEAT_DISTANCE;
  return Object.freeze({
    index,
    runDistance,
    speed:
      PROTOTYPE_RUN_MOTION_DEFAULTS.baseScrollSpeed *
      calculateDifficulty(runDistance).scrollSpeedMultiplier,
    y: (bounds.ceilingY + bounds.floorY) / 2,
  });
};

const { arriveSeconds, flutterSeconds, tireSeconds } = TUNING;
const getEntersAt = ({ runDistance, speed }: Readonly<PiggyBank>): number =>
  runDistance - (arriveSeconds + flutterSeconds + tireSeconds) * speed;
const getTrailStart = (bank: Readonly<PiggyBank>): number =>
  getEntersAt(bank) + arriveSeconds * bank.speed + TUNING.lead;
const getJackpotEnd = ({ runDistance, speed }: Readonly<PiggyBank>): number =>
  runDistance + TUNING.jackpotStart + TUNING.jackpotSeconds * speed + TUNING.jackpotRowSpacing;
/** Lead lost per run unit while the bank gets tired. */
const getTireRate = ({ speed }: Readonly<PiggyBank>): number => TUNING.lead / (tireSeconds * speed);

const createProtectedInterval = (bank: Readonly<PiggyBank>) => ({
  start: getTrailStart(bank) - TUNING.safeBefore,
  end: getJackpotEnd(bank) + TUNING.safeAfter,
});
const ANY_BOUNDS = { ceilingY: 0, floorY: 0 };

/** No hazard may reach the flight along the trail or the shower behind the bank. */
export const PIGGY_BANK_PROTECTED_INTERVALS: ReadonlyArray<
  Readonly<{ end: number; repeatDistance?: number; start: number }>
> = Object.freeze([
  Object.freeze(createProtectedInterval(createPiggyBank(0, ANY_BOUNDS))),
  // From the second bank on the run has reached its highest speed.
  Object.freeze({
    ...createProtectedInterval(createPiggyBank(1, ANY_BOUNDS)),
    repeatDistance: BANK_REPEAT_DISTANCE,
  }),
]);

/** Height of the wave at `runDistance`; it ends level before the courier catches up. */
export const getPiggyBankPathY = (bank: Readonly<PiggyBank>, runDistance: number): number => {
  const beforeLevel = bank.runDistance - TUNING.levelBefore - runDistance;
  return beforeLevel <= 0
    ? bank.y
    : bank.y -
        Math.sin((beforeLevel / (TUNING.waveSeconds * bank.speed)) * Math.PI * 2) *
          TUNING.trailWave;
};

/** Lead of the bank over the courier in run units; negative once it has been overtaken. */
const getLead = (bank: Readonly<PiggyBank>, courierDistance: number): number => {
  const seconds = (courierDistance - getEntersAt(bank)) / bank.speed;
  if (seconds < arriveSeconds) {
    const open = 1 - Math.max(0, seconds) / arriveSeconds;
    return TUNING.lead + (TUNING.farLead - TUNING.lead) * open ** 1.8;
  }
  return Math.min(TUNING.lead, (bank.runDistance - courierDistance) * getTireRate(bank));
};

/** Where the bank is while the courier is at `courierDistance`. */
export const getPiggyBankPosition = (
  bank: Readonly<PiggyBank>,
  courierDistance: number,
): Readonly<{ runDistance: number; y: number }> => {
  const lead = getLead(bank, courierDistance);
  const runDistance = courierDistance + lead;
  // A bank that was left behind flutters away over the roofs.
  const missed = Math.max(0, -PIGGY_BANK_HALF_SIZE * 2 - lead) / 200;
  return { runDistance, y: getPiggyBankPathY(bank, runDistance) - missed ** 2 * 130 };
};

const createCoin = (
  bank: Readonly<PiggyBank>,
  pathId: string,
  pathPointIndex: number,
  runDistance: number,
  y: number,
  value: number = PROTOTYPE_COLLECTIBLE_VALUE,
): Readonly<LogicalCollectibleSpawnInstance> =>
  Object.freeze({
    intent: 'safe-guide',
    pathId,
    pathPointIndex,
    patternId: PIGGY_BANK_PATTERN_ID,
    patternStartDistance: bank.runDistance,
    runDistance,
    value,
    y,
  });

const createTrail = (bank: Readonly<PiggyBank>) => {
  const start = getTrailStart(bank);
  const length = bank.runDistance - PIGGY_BANK_HALF_SIZE * 3 - start;
  return Array.from({ length: Math.floor(length / TUNING.trailCoinSpacing) }, (_, index) => {
    const runDistance = start + index * TUNING.trailCoinSpacing;
    return createCoin(
      bank,
      PIGGY_BANK_TRAIL_ID,
      index,
      runDistance,
      getPiggyBankPathY(bank, runDistance),
    );
  });
};

/** Falls to the street and hops twice, lower each time: a courier can fly the same line. */
const HOPS = [
  { end: 0.24, height: 150, start: -0.24 },
  { end: 0.68, height: 70, start: 0.24 },
  { end: 1.0001, height: 36, start: 0.68 },
] as const;
const getHopHeight = (share: number): number => {
  const hop = HOPS.find(({ end }) => share < end) ?? HOPS[2];
  const across = (share - hop.start) / (hop.end - hop.start);
  return 4 * across * (1 - across) * hop.height;
};

const createJackpot = (bank: Readonly<PiggyBank>, floorY: number) => {
  const length = TUNING.jackpotSeconds * bank.speed;
  const coins = Array.from({ length: TUNING.jackpotColumns * 2 }, (_, index) => {
    const share = Math.floor(index / 2) / (TUNING.jackpotColumns - 1);
    return createCoin(
      bank,
      PIGGY_BANK_JACKPOT_ID,
      index,
      bank.runDistance + TUNING.jackpotStart + share * length,
      floorY - getHopHeight(share) - (index % 2) * TUNING.jackpotRowSpacing,
    );
  });
  const gem = createCoin(
    bank,
    PIGGY_BANK_JACKPOT_ID,
    coins.length,
    getJackpotEnd(bank),
    floorY - TUNING.jackpotRowSpacing / 2,
    PROTOTYPE_GEM_VALUE,
  );
  return [...coins, gem];
};

/** Behind the last coin plus the part of the screen behind the courier. */
const getLeavesAt = (bank: Readonly<PiggyBank>): number => getJackpotEnd(bank) + BEHIND_COURIER;

const getNextBank = (
  runDistance: number,
  bounds: Readonly<VerticalFlightBounds>,
): Readonly<PiggyBank> => {
  const index = Math.max(0, Math.floor((runDistance - FIRST_BANK_DISTANCE) / BANK_REPEAT_DISTANCE));
  const bank = createPiggyBank(index, bounds);
  return runDistance <= getLeavesAt(bank) ? bank : createPiggyBank(index + 1, bounds);
};

export const stepPiggyBank = (
  state: Readonly<PiggyBankRunState>,
  motion: Readonly<RunMotionState>,
  flight: Readonly<VerticalFlightTrajectory>,
  bounds: Readonly<VerticalFlightBounds>,
  elapsedSeconds: number,
  tuning: Readonly<RunMotionValues>,
): Readonly<PiggyBankRunState> => {
  if (elapsedSeconds === 0) return state;
  const distance = motion.distance + tuning.baseScrollSpeed * elapsedSeconds;
  if (!state.bank) {
    const bank = getNextBank(distance, bounds);
    return distance < getEntersAt(bank)
      ? state
      : Object.freeze({
          bank,
          brokenAtDistance: null,
          coins: Object.freeze(createTrail(bank)),
        });
  }
  const { bank } = state;
  if (distance > getLeavesAt(bank)) return EMPTY_PIGGY_BANK_RUN_STATE;
  if (state.brokenAtDistance !== null) return state;
  // While its lead melts away the bank is a target that comes closer at a constant, slower speed.
  const tireRate = getTireRate(bank);
  const lead = (bank.runDistance - motion.distance) * tireRate;
  const contact = getFirstPlayerContactSeconds(
    0,
    tuning.baseScrollSpeed * tireRate,
    flight,
    {
      bottom: bank.y + PIGGY_BANK_HALF_SIZE,
      left: lead - PIGGY_BANK_HALF_SIZE,
      right: lead + PIGGY_BANK_HALF_SIZE,
      top: bank.y - PIGGY_BANK_HALF_SIZE,
    },
    elapsedSeconds,
  );
  return contact === null
    ? state
    : Object.freeze({
        bank,
        brokenAtDistance: motion.distance + tuning.baseScrollSpeed * contact,
        coins: Object.freeze([...state.coins, ...createJackpot(bank, bounds.floorY)]),
      });
};

type Coins = ReadonlyArray<Readonly<LogicalCollectibleSpawnInstance>>;
let latestMerge: Readonly<{ bankCoins: Coins; merged: Coins; streamCoins: Coins }> | null = null;

/** Both lists are ordered by run distance; the result stays the same object while they do. */
export const mergePiggyBankCoins = (streamCoins: Coins, bankCoins: Coins): Coins => {
  if (bankCoins.length === 0) return streamCoins;
  if (latestMerge?.streamCoins !== streamCoins || latestMerge.bankCoins !== bankCoins) {
    const merged = Object.freeze(
      [...streamCoins, ...bankCoins].sort(
        (first, second) => first.runDistance - second.runDistance,
      ),
    );
    latestMerge = { bankCoins, merged, streamCoins };
  }
  return latestMerge.merged;
};
