import { PROTOTYPE_WAVE_TUNING } from '../config/DeliveryTuning';
import { PROTOTYPE_RUN_MOTION_DEFAULTS, type RunMotionValues } from '../config/RunMotionConfig';
import { calculateDifficulty } from '../difficulty/DifficultySystem';
import {
  BEHIND_COURIER_DISTANCE,
  PROTOTYPE_LOGICAL_FLIGHT_BOUNDS,
} from '../game/PrototypeFlightLayout';
import {
  type LogicalCollectibleSpawnInstance,
  PROTOTYPE_COLLECTIBLE_VALUE,
} from '../generation/GeneratedCollectibles';
import { stepSeededPrng } from '../generation/SeededPrng';
import { type CoinBurst, createCoinBurst, getCoinBurstLength, stepCoinBurst } from './CoinBurst';
import {
  getFirstPlayerContactSeconds,
  PROTOTYPE_COLLECTIBLE_HALF_SIZE,
} from './PrototypeCollectibles';
import type { RunMotionState } from './RunMotionSimulation';
import type { VerticalFlightBounds, VerticalFlightTrajectory } from './VerticalFlightSimulation';

/**
 * PROTOTYPE jackpot (#280), shaped after the Director's reference recording (2026-12-24). A golden
 * piggy bank flutters along ahead of the courier and draws a long thread of coins behind it. Then it
 * stays where it is until she touches it: it bursts, and its coins bounce along the street
 * (`CoinBurst`). Everything is timed in seconds at the speed of its wave, but placed in logical run
 * units, so the whole scene follows the run and pauses with it.
 */
export const PROTOTYPE_PIGGY_BANK_TUNING = Object.freeze({
  /** End of the third wave, then of every sixth: never shared with lantern, parcel or customer. */
  firstWave: 2,
  waveInterval: 6,
  /** It waits this far before the calm stretch, so a fast run is through before the next parcel. */
  beforeCalm: 1_470,
  /** Lead over the courier when it appears, beyond the right edge, and while it draws its thread. */
  farLead: 950,
  lead: 560,
  arriveSeconds: 1.1,
  threadSeconds: 3.4,
  threadCoinSpacing: 30,
  /** Height and duration of the wide wave the bank and its thread follow. */
  waveHeight: 64,
  waveSeconds: 2.8,
  /** The thread ends level, this far before the place where the bank waits. */
  levelBefore: 150,
  safeBefore: 130,
  safeAfter: 90,
  /** One of so many banks in a row is a super bank; the seed of the run decides which. */
  superInterval: 5,
});

export const PIGGY_BANK_HALF_SIZE = 26;
/** A super bank is twice as large as any other. */
export const SUPER_PIGGY_BANK_HALF_SIZE = PIGGY_BANK_HALF_SIZE * 2;
export const PIGGY_BANK_PATTERN_ID = 'piggy-bank';
export const PIGGY_BANK_THREAD_ID = 'thread';

export interface PiggyBank {
  readonly index: number;
  /** A giant with super coins inside. */
  readonly isSuper: boolean;
  /** Where it stops and waits. */
  readonly runDistance: number;
  /** Run units per second in its wave. */
  readonly speed: number;
  readonly y: number;
}

export interface PiggyBankRunState {
  /** The bank on stage, from the moment it flies in until its last coin has passed. */
  readonly bank: Readonly<PiggyBank> | null;
  /** Its coins on the street, once it has been broken. */
  readonly burst: Readonly<CoinBurst> | null;
  /** The thread of coins it draws, ordered by run distance. */
  readonly coins: ReadonlyArray<Readonly<LogicalCollectibleSpawnInstance>>;
}

export const EMPTY_PIGGY_BANK_RUN_STATE: Readonly<PiggyBankRunState> = Object.freeze({
  bank: null,
  burst: null,
  coins: Object.freeze([]),
});

const TUNING = PROTOTYPE_PIGGY_BANK_TUNING;
const FIRST_BANK_DISTANCE =
  PROTOTYPE_WAVE_TUNING.distance * TUNING.firstWave +
  PROTOTYPE_WAVE_TUNING.calmDistance -
  TUNING.beforeCalm;
const BANK_REPEAT_DISTANCE = PROTOTYPE_WAVE_TUNING.distance * TUNING.waveInterval;

const getBankDistance = (index: number): number =>
  FIRST_BANK_DISTANCE + index * BANK_REPEAT_DISTANCE;

/** Of the waiting bank above the floor. */
const WAITING_HEIGHT =
  (PROTOTYPE_LOGICAL_FLIGHT_BOUNDS.floorY - PROTOTYPE_LOGICAL_FLIGHT_BOUNDS.ceilingY) / 2;
const measures: Readonly<{ burstLength: number; speed: number }>[] = [];
/** Speed of its wave and how far its coins get. Neither ever changes, so one look per bank will do. */
const measureBank = (index: number): Readonly<{ burstLength: number; speed: number }> => {
  const known = measures[index];
  if (known) return known;
  const speed =
    PROTOTYPE_RUN_MOTION_DEFAULTS.baseScrollSpeed *
    calculateDifficulty(getBankDistance(index)).scrollSpeedMultiplier;
  const measure = { burstLength: getCoinBurstLength(speed, WAITING_HEIGHT), speed };
  measures[index] = measure;
  return measure;
};

/** Any bank of a run can be the super one, even the first; without a seed there is none. */
export const isSuperPiggyBank = (index: number, runSeed: number | undefined): boolean =>
  runSeed !== undefined && (index + stepSeededPrng(runSeed).value) % TUNING.superInterval === 0;

export const getPiggyBankHalfSize = ({ isSuper }: Readonly<PiggyBank>): number =>
  isSuper ? SUPER_PIGGY_BANK_HALF_SIZE : PIGGY_BANK_HALF_SIZE;

export const createPiggyBank = (
  index: number,
  bounds: Readonly<VerticalFlightBounds>,
  runSeed?: number,
): Readonly<PiggyBank> =>
  Object.freeze({
    index,
    isSuper: isSuperPiggyBank(index, runSeed),
    runDistance: getBankDistance(index),
    speed: measureBank(index).speed,
    y: (bounds.ceilingY + bounds.floorY) / 2,
  });

const { arriveSeconds, threadSeconds } = TUNING;
const getThreadStart = ({ runDistance, speed }: Readonly<PiggyBank>): number =>
  runDistance - threadSeconds * speed;
const getEntersAt = (bank: Readonly<PiggyBank>): number =>
  getThreadStart(bank) - TUNING.lead - arriveSeconds * bank.speed;
/** The courier has overtaken the last coin of the burst. */
const getBurstEnd = ({ index, runDistance }: Readonly<PiggyBank>): number =>
  runDistance + measureBank(index).burstLength;

const createProtectedInterval = (bank: Readonly<PiggyBank>) => ({
  start: getThreadStart(bank) - TUNING.safeBefore,
  end: getBurstEnd(bank) + TUNING.safeAfter,
});
interface PiggyBankProtectedInterval {
  readonly end: number;
  readonly repeatDistance?: number;
  readonly start: number;
}

/** One interval per bank while the run still gains speed; the last one stands for all that follow. */
const createProtectedIntervals = (): ReadonlyArray<Readonly<PiggyBankProtectedInterval>> => {
  const intervals: Readonly<PiggyBankProtectedInterval>[] = [];
  for (let index = 0; ; index += 1) {
    const bank = createPiggyBank(index, PROTOTYPE_LOGICAL_FLIGHT_BOUNDS);
    const interval = createProtectedInterval(bank);
    if (calculateDifficulty(bank.runDistance).capped) {
      intervals.push(Object.freeze({ ...interval, repeatDistance: BANK_REPEAT_DISTANCE }));
      return Object.freeze(intervals);
    }
    intervals.push(Object.freeze(interval));
  }
};

/** No hazard may reach the flight along the thread or the coins on the street. */
export const PIGGY_BANK_PROTECTED_INTERVALS = createProtectedIntervals();

/** Height of the wave at `runDistance`; it ends level where the bank waits. */
export const getPiggyBankPathY = (bank: Readonly<PiggyBank>, runDistance: number): number => {
  const beforeLevel = bank.runDistance - TUNING.levelBefore - runDistance;
  if (beforeLevel <= 0) return bank.y;
  // Swinging in gently leaves no kink where the wave begins.
  const swing = Math.min(1, beforeLevel / (0.5 * bank.speed));
  const angle = (beforeLevel / (TUNING.waveSeconds * bank.speed)) * Math.PI * 2;
  return bank.y - Math.sin(angle) * TUNING.waveHeight * swing;
};

/** Where the bank is while the courier is at `courierDistance`. */
export const getPiggyBankPosition = (
  bank: Readonly<PiggyBank>,
  courierDistance: number,
): Readonly<{ runDistance: number; y: number }> => {
  const seconds = (courierDistance - getEntersAt(bank)) / bank.speed;
  const open = 1 - Math.max(0, Math.min(1, seconds / arriveSeconds));
  const lead = TUNING.lead + (TUNING.farLead - TUNING.lead) * open ** 1.8;
  const runDistance = Math.min(bank.runDistance, courierDistance + lead);
  return { runDistance, y: getPiggyBankPathY(bank, runDistance) };
};

const createThread = (
  bank: Readonly<PiggyBank>,
): ReadonlyArray<Readonly<LogicalCollectibleSpawnInstance>> => {
  const start = getThreadStart(bank);
  const length =
    bank.runDistance - getPiggyBankHalfSize(bank) - PROTOTYPE_COLLECTIBLE_HALF_SIZE - start;
  return Object.freeze(
    Array.from({ length: Math.floor(length / TUNING.threadCoinSpacing) }, (_, pathPointIndex) => {
      const runDistance = start + pathPointIndex * TUNING.threadCoinSpacing;
      return Object.freeze({
        intent: 'safe-guide' as const,
        pathId: PIGGY_BANK_THREAD_ID,
        pathPointIndex,
        patternId: PIGGY_BANK_PATTERN_ID,
        patternStartDistance: bank.runDistance,
        runDistance,
        value: PROTOTYPE_COLLECTIBLE_VALUE,
        y: getPiggyBankPathY(bank, runDistance),
      });
    }),
  );
};

/** Behind the last coin plus the part of the screen behind the courier. */
const getLeavesAt = (bank: Readonly<PiggyBank>): number =>
  getBurstEnd(bank) + BEHIND_COURIER_DISTANCE;

const getNextBank = (
  runDistance: number,
  bounds: Readonly<VerticalFlightBounds>,
  runSeed: number | undefined,
): Readonly<PiggyBank> => {
  const index = Math.max(0, Math.floor((runDistance - FIRST_BANK_DISTANCE) / BANK_REPEAT_DISTANCE));
  const bank = createPiggyBank(index, bounds, runSeed);
  return runDistance <= getLeavesAt(bank) ? bank : createPiggyBank(index + 1, bounds, runSeed);
};

export const stepPiggyBank = (
  state: Readonly<PiggyBankRunState>,
  motion: Readonly<RunMotionState>,
  flight: Readonly<VerticalFlightTrajectory>,
  bounds: Readonly<VerticalFlightBounds>,
  elapsedSeconds: number,
  tuning: Readonly<RunMotionValues>,
  coinReach = PROTOTYPE_COLLECTIBLE_HALF_SIZE,
  runSeed?: number,
): Readonly<PiggyBankRunState> => {
  const { baseScrollSpeed } = tuning;
  const distance = motion.distance + baseScrollSpeed * elapsedSeconds;
  if (!state.bank) {
    const bank = getNextBank(distance, bounds, runSeed);
    return distance < getEntersAt(bank)
      ? state
      : Object.freeze({ bank, burst: null, coins: createThread(bank) });
  }
  const { bank, burst } = state;
  if (distance > getLeavesAt(bank)) return EMPTY_PIGGY_BANK_RUN_STATE;
  if (burst) {
    const next = stepCoinBurst(burst, motion, flight, elapsedSeconds, baseScrollSpeed, coinReach);
    return next === burst ? state : Object.freeze({ ...state, burst: next });
  }
  const halfSize = getPiggyBankHalfSize(bank);
  const contact = getFirstPlayerContactSeconds(
    motion.distance,
    baseScrollSpeed,
    flight,
    {
      bottom: bank.y + halfSize,
      left: bank.runDistance - halfSize,
      right: bank.runDistance + halfSize,
      top: bank.y - halfSize,
    },
    elapsedSeconds,
  );
  return contact === null
    ? state
    : Object.freeze({
        ...state,
        burst: createCoinBurst(
          bank.index,
          {
            runDistance: bank.runDistance,
            scrollSpeed: bank.speed,
            startSeconds: (motion.simulationSeconds ?? 0) + contact,
            y: bank.y,
          },
          bounds.floorY,
          bank.isSuper,
        ),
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
