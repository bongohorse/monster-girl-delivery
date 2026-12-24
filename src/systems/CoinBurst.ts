import {
  PROTOTYPE_COLLECTIBLE_VALUE,
  PROTOTYPE_GEM_VALUE,
} from '../generation/GeneratedCollectibles';
import { stepSeededPrng } from '../generation/SeededPrng';
import {
  evaluateFlightTrajectoryPosition,
  PROTOTYPE_PLAYER_COLLISION_EXTENTS,
} from './HazardCollision';
import { PROTOTYPE_COLLECTIBLE_HALF_SIZE } from './PrototypeCollectibles';
import type { RunMotionState } from './RunMotionSimulation';
import type { VerticalFlightTrajectory } from './VerticalFlightSimulation';

/**
 * PROTOTYPE coins out of a broken piggy bank. They fly well ahead of the courier, bounce along the
 * street and come to rest, so she sees the whole shower first and then sweeps through it.
 */
export const PROTOTYPE_COIN_BURST_TUNING = Object.freeze({
  coins: 170,
  gravity: 1_150,
  /** Speed over the ground beyond the run itself: the lead is the same however fast the run is. */
  forward: Object.freeze({ least: 90, most: 480 }),
  upward: Object.freeze({ least: 40, most: 620 }),
  /** The coins start scattered around the bank by at most this much. */
  scatter: Object.freeze({ x: 24, y: 20 }),
  /** Speed kept by a bounce. Every coin has its own, so they never hop in rows. */
  bounce: Object.freeze({ least: 0.55, most: 0.73 }),
  /** The same along the street. */
  slide: 0.54,
  /** Below this upward speed a coin stays on the street. */
  restingSpeed: 90,
  /** The heap first bursts into view before the bag draws it in. */
  collectableAfterSeconds: 0.3,
  /** Center of a coin that lies on the street, below the center of a running courier. */
  streetOffset: 16,
});

/**
 * PROTOTYPE giant coins of a super piggy bank, approved by the Director (2026-12-24). They fly less
 * far than the furthest small coin, so a super bank needs no more room in the run than any other.
 */
export const PROTOTYPE_SUPER_COIN_TUNING = Object.freeze({
  coins: 14,
  forward: Object.freeze({ least: 70, most: 400 }),
  /** Half its height; it is caught that much earlier and rests that much higher than a small coin. */
  radius: 42,
  upward: Object.freeze({ least: 280, most: 620 }),
  value: 25,
});

interface CoinHop {
  readonly runDistance: number;
  readonly startSeconds: number;
  readonly velocityX: number;
  readonly velocityY: number;
  readonly y: number;
}

export type LooseCoinKind = 'coin' | 'gem' | 'super';

export interface LooseCoin {
  /** From the burst to the last bounce; the last entry is the place where it rests. */
  readonly hops: ReadonlyArray<Readonly<CoinHop>>;
  readonly kind: LooseCoinKind;
  readonly value: number;
}

export interface CoinBurst {
  readonly coins: ReadonlyArray<Readonly<LooseCoin>>;
  /** One entry per coin, true once it is in her bag. */
  readonly collected: ReadonlyArray<boolean>;
  readonly startSeconds: number;
}

const TUNING = PROTOTYPE_COIN_BURST_TUNING;
const SUPER = PROTOTYPE_SUPER_COIN_TUNING;
/** How much larger a super coin is than a small one, to every side. */
const SUPER_EXTRA_RADIUS = SUPER.radius - PROTOTYPE_COLLECTIBLE_HALF_SIZE;
const VALUES: Readonly<Record<LooseCoinKind, number>> = {
  coin: PROTOTYPE_COLLECTIBLE_VALUE,
  gem: PROTOTYPE_GEM_VALUE,
  super: SUPER.value,
};
/** Pickup is decided on a fixed clock that starts with the burst, never per rendered frame. */
const TICKS_PER_SECOND = 120;

const between = (
  { least, most }: Readonly<{ least: number; most: number }>,
  share: number,
): number => least + (most - least) * share;

const createHops = (
  runDistance: number,
  y: number,
  velocityX: number,
  velocityY: number,
  streetY: number,
  bounce: number,
): ReadonlyArray<Readonly<CoinHop>> => {
  const hops: CoinHop[] = [];
  let hop: CoinHop = { runDistance, startSeconds: 0, velocityX, velocityY, y };
  while (hop.velocityY !== 0 || hop.velocityX !== 0) {
    hops.push(hop);
    const { gravity } = TUNING;
    const airSeconds =
      (-hop.velocityY +
        Math.sqrt(hop.velocityY ** 2 + 2 * gravity * Math.max(0, streetY - hop.y))) /
      gravity;
    const rebound = (hop.velocityY + gravity * airSeconds) * bounce;
    const rests = rebound < TUNING.restingSpeed;
    hop = {
      runDistance: hop.runDistance + hop.velocityX * airSeconds,
      startSeconds: hop.startSeconds + airSeconds,
      velocityX: rests ? 0 : hop.velocityX * TUNING.slide,
      velocityY: rests ? 0 : -rebound,
      y: streetY,
    };
  }
  hops.push(hop);
  return Object.freeze(hops);
};

/**
 * Run units behind a bank `height` above the floor until the furthest possible coin is overtaken. It
 * may still be hopping then: no coin ever gets further than the place where it comes to rest.
 */
export const getCoinBurstLength = (scrollSpeed: number, height: number): number => {
  const { bounce, forward, scatter, streetOffset, upward } = TUNING;
  const hops = createHops(
    scatter.x,
    -height - scatter.y,
    scrollSpeed + forward.most,
    -upward.most,
    streetOffset,
    bounce.most,
  );
  return (hops[hops.length - 1] as Readonly<CoinHop>).runDistance;
};

/** The same bank always bursts the same way; the coins of a super bank come on top. */
export const createCoinBurst = (
  seed: number,
  source: Readonly<{ runDistance: number; scrollSpeed: number; startSeconds: number; y: number }>,
  floorY: number,
  isSuper = false,
): Readonly<CoinBurst> => {
  let state = (seed + 1) >>> 0;
  const draw = (): number => {
    const step = stepSeededPrng(state);
    state = step.state;
    return step.value / 0x1_0000_0000;
  };
  const streetY = floorY + TUNING.streetOffset;
  const createCoin = (kind: LooseCoinKind): Readonly<LooseCoin> => {
    const { bounce, scatter } = TUNING;
    const { forward, upward } = kind === 'super' ? SUPER : TUNING;
    const velocityX = source.scrollSpeed + between(forward, draw());
    const velocityY = -between(upward, draw());
    return Object.freeze({
      hops: createHops(
        source.runDistance + (draw() * 2 - 1) * scatter.x,
        source.y + (draw() * 2 - 1) * scatter.y,
        velocityX,
        velocityY,
        kind === 'super' ? streetY - SUPER_EXTRA_RADIUS : streetY,
        between(bounce, draw()),
      ),
      kind,
      value: VALUES[kind],
    });
  };
  const coins = [
    ...Array.from({ length: TUNING.coins }, (_, index) => createCoin(index === 0 ? 'gem' : 'coin')),
    ...Array.from({ length: isSuper ? SUPER.coins : 0 }, () => createCoin('super')),
  ];
  return Object.freeze({
    coins: Object.freeze(coins),
    collected: Object.freeze(coins.map(() => false)),
    startSeconds: source.startSeconds,
  });
};

export interface LooseCoinPlace {
  readonly moving: boolean;
  readonly runDistance: number;
  readonly y: number;
}

export const getLooseCoinPlace = (
  { hops }: Readonly<LooseCoin>,
  burstSeconds: number,
): Readonly<LooseCoinPlace> => {
  let index = hops.length - 1;
  while (index > 0 && (hops[index]?.startSeconds ?? 0) > burstSeconds) index -= 1;
  const hop = hops[index] as Readonly<CoinHop>;
  const seconds = Math.max(0, burstSeconds - hop.startSeconds);
  const moving = index < hops.length - 1;
  return {
    moving,
    runDistance: hop.runDistance + hop.velocityX * seconds,
    y: hop.y + (moving ? hop.velocityY * seconds + 0.5 * TUNING.gravity * seconds * seconds : 0),
  };
};

/** Sweeps up every coin the courier comes close to; `reach` is the one of her coin magnet. */
export const stepCoinBurst = (
  burst: Readonly<CoinBurst>,
  motion: Readonly<RunMotionState>,
  flight: Readonly<VerticalFlightTrajectory>,
  elapsedSeconds: number,
  scrollSpeed: number,
  reach: number,
): Readonly<CoinBurst> => {
  const from = (motion.simulationSeconds ?? 0) - burst.startSeconds;
  const firstTick = Math.max(
    Math.floor(from * TICKS_PER_SECOND) + 1,
    Math.ceil(TUNING.collectableAfterSeconds * TICKS_PER_SECOND),
  );
  const lastTick = Math.floor((from + elapsedSeconds) * TICKS_PER_SECOND);
  const reachX = reach + PROTOTYPE_PLAYER_COLLISION_EXTENTS.right;
  const reachY = reach + PROTOTYPE_PLAYER_COLLISION_EXTENTS.bottom;
  let collected: boolean[] | null = null;
  for (let tick = firstTick; tick <= lastTick; tick += 1) {
    const burstSeconds = tick / TICKS_PER_SECOND;
    const seconds = Math.min(elapsedSeconds, Math.max(0, burstSeconds - from));
    const courierDistance = motion.distance + scrollSpeed * seconds;
    const courierY = evaluateFlightTrajectoryPosition(flight, seconds);
    burst.coins.forEach((coin, index) => {
      if ((collected ?? burst.collected)[index]) return;
      const { runDistance, y } = getLooseCoinPlace(coin, burstSeconds);
      const extra = coin.kind === 'super' ? SUPER_EXTRA_RADIUS : 0;
      if (
        Math.abs(runDistance - courierDistance) >= reachX + extra ||
        Math.abs(y - courierY) >= reachY + extra
      ) {
        return;
      }
      collected ??= [...burst.collected];
      collected[index] = true;
    });
  }
  return collected === null
    ? burst
    : Object.freeze({ ...burst, collected: Object.freeze(collected) });
};

/** What the bag gained between two states of the same burst. */
export const countCollectedCoins = (
  previous: Readonly<CoinBurst> | null | undefined,
  next: Readonly<CoinBurst> | null | undefined,
): Readonly<{ count: number; superCount: number; value: number }> => {
  let count = 0;
  let superCount = 0;
  let value = 0;
  if (next && previous !== next) {
    next.coins.forEach((coin, index) => {
      if (!next.collected[index] || previous?.collected[index]) return;
      count += 1;
      if (coin.kind === 'super') superCount += 1;
      value += coin.value;
    });
  }
  return { count, superCount, value };
};
