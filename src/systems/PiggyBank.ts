import { PROTOTYPE_WAVE_TUNING } from '../config/DeliveryTuning';
import type { RunMotionValues } from '../config/RunMotionConfig';
import {
  type LogicalCollectibleSpawnInstance,
  PROTOTYPE_COLLECTIBLE_VALUE,
  PROTOTYPE_GEM_VALUE,
} from '../generation/GeneratedCollectibles';
import { PROTOTYPE_PLAYER_COLLISION_EXTENTS } from './HazardCollision';
import { getFirstPlayerContactSeconds } from './PrototypeCollectibles';
import type { RunMotionState } from './RunMotionSimulation';
import type { VerticalFlightBounds, VerticalFlightTrajectory } from './VerticalFlightSimulation';

/**
 * PROTOTYPE jackpot (#280). A winged piggy bank overtakes the courier, leaves a trail of coins and
 * waits at its end. Flying into it breaks it, and its coins rain down along a path of small hops.
 * All distances are logical run units, so the whole scene follows the run and pauses with it.
 */
export const PROTOTYPE_PIGGY_BANK_TUNING = Object.freeze({
  /** Calm stretch of the third wave, then of every sixth: never shared with lantern or customer. */
  firstWave: 2,
  waveInterval: 6,
  /** Run distance before the bank's place at which it flies in, and at which it has settled. */
  entersBefore: 1_050,
  settlesBefore: 470,
  trailLength: 560,
  trailCoins: 11,
  /** Height of the gentle wave the bank and its trail follow. */
  trailWave: 52,
  jackpotStart: 300,
  jackpotLength: 470,
  jackpotColumns: 14,
  jackpotRowSpacing: 34,
  safeBefore: 640,
  safeAfter: 850,
});

export const PIGGY_BANK_HALF_SIZE = 34;
export const PIGGY_BANK_PATTERN_ID = 'piggy-bank';
export const PIGGY_BANK_TRAIL_ID = 'trail';
export const PIGGY_BANK_JACKPOT_ID = 'jackpot';

export interface PiggyBank {
  readonly index: number;
  readonly runDistance: number;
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
/** Behind the last coin plus the part of the screen behind the courier. */
const LEAVES_AFTER = TUNING.jackpotStart + TUNING.jackpotLength + 340;

/** No hazard may reach the flight along the trail or the shower behind the bank. */
export const PIGGY_BANK_PROTECTED_INTERVAL = Object.freeze({
  start: FIRST_BANK_DISTANCE - TUNING.safeBefore,
  end: FIRST_BANK_DISTANCE + TUNING.safeAfter,
  repeatDistance: BANK_REPEAT_DISTANCE,
});

/** Height of the wave at `runDistance`; it ends level at the bank's own place. */
export const getPiggyBankPathY = (bank: Readonly<PiggyBank>, runDistance: number): number =>
  bank.y -
  Math.sin(((bank.runDistance - runDistance) / TUNING.trailLength) * Math.PI * 2) *
    TUNING.trailWave;

/** Where the bank is while the courier is at `courierDistance`. */
export const getPiggyBankPosition = (
  bank: Readonly<PiggyBank>,
  courierDistance: number,
): Readonly<{ runDistance: number; y: number }> => {
  const enters = bank.runDistance - TUNING.entersBefore;
  const share = Math.max(
    0,
    Math.min(1, (courierDistance - enters) / (TUNING.entersBefore - TUNING.settlesBefore)),
  );
  // It flies in from behind the left edge and slows down towards its place.
  const start = enters - 340;
  const eased = 1 - (1 - share) ** 1.6;
  const runDistance = start + (bank.runDistance - start) * eased;
  return { runDistance, y: getPiggyBankPathY(bank, runDistance) };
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

const createTrail = (bank: Readonly<PiggyBank>) =>
  Array.from({ length: TUNING.trailCoins }, (_, index) => {
    const runDistance =
      bank.runDistance -
      TUNING.trailLength +
      (index * TUNING.trailLength) / (TUNING.trailCoins + 1);
    return createCoin(
      bank,
      PIGGY_BANK_TRAIL_ID,
      index,
      runDistance,
      getPiggyBankPathY(bank, runDistance),
    );
  });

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
  const coins = Array.from({ length: TUNING.jackpotColumns * 2 }, (_, index) => {
    const share = Math.floor(index / 2) / (TUNING.jackpotColumns - 1);
    return createCoin(
      bank,
      PIGGY_BANK_JACKPOT_ID,
      index,
      bank.runDistance + TUNING.jackpotStart + share * TUNING.jackpotLength,
      floorY - getHopHeight(share) - (index % 2) * TUNING.jackpotRowSpacing,
    );
  });
  const gem = createCoin(
    bank,
    PIGGY_BANK_JACKPOT_ID,
    coins.length,
    bank.runDistance + TUNING.jackpotStart + TUNING.jackpotLength + TUNING.jackpotRowSpacing,
    floorY - TUNING.jackpotRowSpacing / 2,
    PROTOTYPE_GEM_VALUE,
  );
  return [...coins, gem];
};

const getNextBank = (
  runDistance: number,
  bounds: Readonly<VerticalFlightBounds>,
): Readonly<PiggyBank> => {
  const index = Math.max(
    0,
    Math.ceil((runDistance - LEAVES_AFTER - FIRST_BANK_DISTANCE) / BANK_REPEAT_DISTANCE),
  );
  return Object.freeze({
    index,
    runDistance: FIRST_BANK_DISTANCE + index * BANK_REPEAT_DISTANCE,
    y: (bounds.ceilingY + bounds.floorY) / 2,
  });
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
    return distance < bank.runDistance - TUNING.entersBefore
      ? state
      : Object.freeze({
          bank,
          brokenAtDistance: null,
          coins: Object.freeze(createTrail(bank)),
        });
  }
  const { bank } = state;
  if (distance > bank.runDistance + LEAVES_AFTER) return EMPTY_PIGGY_BANK_RUN_STATE;
  if (
    state.brokenAtDistance !== null ||
    distance + PROTOTYPE_PLAYER_COLLISION_EXTENTS.right < bank.runDistance - PIGGY_BANK_HALF_SIZE
  ) {
    return state;
  }
  const contact = getFirstPlayerContactSeconds(
    motion.distance,
    tuning.baseScrollSpeed,
    flight,
    {
      bottom: bank.y + PIGGY_BANK_HALF_SIZE,
      left: bank.runDistance - PIGGY_BANK_HALF_SIZE,
      right: bank.runDistance + PIGGY_BANK_HALF_SIZE,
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
