import { describe, expect, it } from 'vitest';
import { FIRST_DELIVERY_PROTECTED_INTERVALS } from '../../src/generation/FirstDeliveryRoute';
import { getLogicalCollectibleSpawnIdentity } from '../../src/generation/GeneratedCollectibles';
import { countCollectedCoins, PROTOTYPE_SUPER_COIN_TUNING } from '../../src/systems/CoinBurst';
import { getDragonLantern } from '../../src/systems/DragonMount';
import {
  createPiggyBank,
  EMPTY_PIGGY_BANK_RUN_STATE,
  getPiggyBankPosition,
  isSuperPiggyBank,
  mergePiggyBankCoins,
  PIGGY_BANK_PROTECTED_INTERVALS,
  type PiggyBankRunState,
} from '../../src/systems/PiggyBank';
import { type PrototypeRunState, stepPrototypeRun } from '../../src/systems/PrototypeRunSimulation';
import { createAirborneRunState } from '../support/AirborneRunState';
import { type FrameSchedule, STANDARD_FRAME_SCHEDULES } from '../support/FramePartitionHarness';

const BOUNDS = Object.freeze({ ceilingY: 28, floorY: 362 });
const MIDDLE = (BOUNDS.ceilingY + BOUNDS.floorY) / 2;
const BANK = createPiggyBank(0, BOUNDS);
const BANK_DISTANCE = BANK.runDistance;
/** A run whose first bank is a super one. */
const SUPER_SEED = [...Array(50).keys()].find((seed) => isSuperPiggyBank(0, seed));
/** The stretch kept free for one bank; from the last speed-up on, one interval repeats. */
const getProtectedInterval = (index: number) => {
  const last = PIGGY_BANK_PROTECTED_INTERVALS.length - 1;
  const interval = PIGGY_BANK_PROTECTED_INTERVALS[Math.min(index, last)];
  if (!interval) throw new Error('Expected protected intervals.');
  const shift = Math.max(0, index - last) * (interval.repeatDistance ?? 0);
  return { end: interval.end + shift, start: interval.start + shift };
};
const { start, end } = getProtectedInterval(0);
/** Far enough behind the bank that nothing of it is left on the screen. */
const GONE = end + 600;

const fly = (
  positionY: number,
  untilDistance: number,
  {
    enabled = true,
    schedule = STANDARD_FRAME_SCHEDULES['60hz'] as FrameSchedule,
    from = start - 1_500,
    speed = BANK.speed,
    gravity = 0,
    runSeed = undefined as number | undefined,
  } = {},
) => {
  let state: PrototypeRunState = {
    ...createAirborneRunState(BOUNDS),
    flight: { positionY, velocityY: 0 },
    motion: { distance: from, simulationSeconds: 0 },
  };
  const seen: Readonly<PiggyBankRunState>[] = [];
  let elapsed = 0;
  for (let index = 0; state.motion.distance < untilDistance; index += 1) {
    const delta = schedule.getNextDelta(elapsed, index);
    elapsed += delta;
    ({ state } = stepPrototypeRun(state, delta, {
      flightBounds: BOUNDS,
      flightTuning: { gravity, thrust: 0, maxFallVelocity: gravity, maxRiseVelocity: 0 },
      hazards: [],
      piggyBanksEnabled: enabled,
      runMotionTuning: { baseScrollSpeed: speed },
      ...(runSeed === undefined ? {} : { runSeed }),
      thrustHeld: false,
    }));
    if (state.piggyBank) seen.push(state.piggyBank);
  }
  return { bag: state.collectibles?.collectedCount ?? 0, seen, state };
};

const getLastBurst = (seen: ReadonlyArray<Readonly<PiggyBankRunState>>) =>
  seen.reduce<PiggyBankRunState['burst']>((latest, { burst }) => burst ?? latest, null);

describe('PiggyBank', () => {
  it('waits in its place and bursts when she touches it', () => {
    const { seen, state } = fly(MIDDLE, GONE);
    const whole = seen.filter(({ bank, burst }) => bank !== null && burst === null);
    const broken = seen.filter(({ burst }) => burst !== null);
    expect(whole.length).toBeGreaterThan(0);
    expect(broken.length).toBeGreaterThan(0);
    // It has stopped long before she arrives.
    expect(getPiggyBankPosition(BANK, BANK_DISTANCE - 400)).toEqual({
      runDistance: BANK_DISTANCE,
      y: BANK.y,
    });
    expect(state.piggyBank).toBe(EMPTY_PIGGY_BANK_RUN_STATE);
  });

  it('stays whole when the courier flies past it', () => {
    const { seen } = fly(BOUNDS.ceilingY, GONE);
    expect(seen.some(({ bank }) => bank !== null)).toBe(true);
    expect(seen.every(({ burst }) => burst === null)).toBe(true);
  });

  it('never appears in a run that does not ask for it', () => {
    expect(fly(MIDDLE, end, { enabled: false }).state.piggyBank).toBeUndefined();
  });

  it('puts the coins of the burst into the bag, the same ones at every frame rate', () => {
    // She comes down on the bank and runs on through the coins it has scattered along the street.
    const seconds = 1.2;
    const from = BANK_DISTANCE - seconds * BANK.speed;
    const gravity = (2 * (MIDDLE - BOUNDS.ceilingY)) / seconds ** 2;
    const flights = Object.values(STANDARD_FRAME_SCHEDULES).map((schedule) =>
      fly(BOUNDS.ceilingY, GONE, { from, gravity, schedule }),
    );
    const reference = flights[0];
    if (!reference) throw new Error('Expected frame schedules.');
    const loose = countCollectedCoins(null, getLastBurst(reference.seen));
    expect(loose.count).toBeGreaterThan(10);
    expect(reference.bag).toBeGreaterThanOrEqual(loose.count);
    // Before that, its thread fills the bag of a courier who follows it.
    expect(fly(MIDDLE, BANK_DISTANCE - 100).bag).toBeGreaterThanOrEqual(20);
    for (const { bag, seen } of flights) {
      expect(getLastBurst(seen)?.collected).toEqual(getLastBurst(reference.seen)?.collected);
      expect(bag).toBe(reference.bag);
    }
  });

  it('makes exactly every fifth bank a super one, and the seed decides which', () => {
    const firsts = new Set<number>();
    for (let seed = 0; seed < 200; seed += 1) {
      const supers = [...Array(20).keys()].filter((index) => isSuperPiggyBank(index, seed));
      expect(supers).toHaveLength(4);
      for (const [at, index] of supers.slice(1).entries())
        expect(index - (supers[at] ?? 0)).toBe(5);
      firsts.add(supers[0] ?? -1);
    }
    expect([...firsts].sort()).toEqual([0, 1, 2, 3, 4]);
    expect(isSuperPiggyBank(0, undefined)).toBe(false);
  });

  it('is caught from further away when it is a super bank, and pays out giant coins', () => {
    // This height misses a bank of the usual size and still touches the giant one.
    const beside = MIDDLE - 65;
    expect(getLastBurst(fly(beside, GONE).seen)).toBeNull();
    const seconds = 1.2;
    const from = BANK_DISTANCE - seconds * BANK.speed;
    const gravity = (2 * (MIDDLE - BOUNDS.ceilingY)) / seconds ** 2;
    expect(getLastBurst(fly(beside, GONE, { runSeed: SUPER_SEED }).seen)).not.toBeNull();
    const flights = Object.values(STANDARD_FRAME_SCHEDULES).map((schedule) =>
      fly(BOUNDS.ceilingY, GONE, { from, gravity, runSeed: SUPER_SEED, schedule }),
    );
    const { superCount, value } = countCollectedCoins(null, getLastBurst(flights[0]?.seen ?? []));
    // Running through the heap brings most of them.
    expect(superCount).toBeGreaterThan(PROTOTYPE_SUPER_COIN_TUNING.coins / 2);
    expect(value).toBeGreaterThan(superCount * PROTOTYPE_SUPER_COIN_TUNING.value);
    for (const { bag, state } of flights) {
      expect(bag).toBe(flights[0]?.bag);
      expect(state.collectibles?.collectedValue).toBe(
        flights[0]?.state.collectibles?.collectedValue,
      );
    }
  });

  it('shares its calm stretch with no parcel and no dragon lantern', () => {
    for (const bank of Array.from({ length: 16 }, (_, index) => getProtectedInterval(index))) {
      expect(getDragonLantern(bank.start - 600, BOUNDS).runDistance).toBeGreaterThan(
        bank.end + 600,
      );
      for (let index = 0; index < 40; index += 1) {
        for (const interval of FIRST_DELIVERY_PROTECTED_INTERVALS) {
          const shift = index * (interval.repeatDistance ?? 0);
          expect(interval.start + shift < bank.end && interval.end + shift > bank.start).toBe(
            false,
          );
        }
      }
    }
  });

  it('gives time to see it, follow its thread and catch it', () => {
    const leads: number[] = [];
    const step = BANK.speed / 60;
    for (let courier = BANK_DISTANCE - 6.5 * BANK.speed; courier < end; courier += step) {
      leads.push(getPiggyBankPosition(BANK, courier).runDistance - courier);
    }
    // It enters beyond the right edge of the widest phone and never jumps.
    expect(leads[0]).toBeGreaterThanOrEqual(900);
    leads.slice(1).forEach((lead, index) => {
      const change = (leads[index] ?? 0) - lead;
      expect(change).toBeGreaterThanOrEqual(-1e-6);
      expect(change).toBeLessThan(step * 1.8);
    });
    // Fully on the screen, ahead of the courier, for more than four seconds.
    const visible = leads.filter((lead) => lead > 0 && lead < 700);
    expect(visible.length / 60).toBeGreaterThan(4);
  });

  it('keeps hazards away from the thread and from the coins on the street', () => {
    for (const index of [0, 1, 2, 4, 5, 8]) {
      const bank = createPiggyBank(index, BOUNDS);
      const interval = getProtectedInterval(index);
      const superSeed = [...Array(50).keys()].find((seed) => isSuperPiggyBank(index, seed));
      const { seen } = fly(MIDDLE, interval.end, {
        from: interval.start - 1_500,
        runSeed: superSeed,
        speed: bank.speed,
      });
      const burst = getLastBurst(seen);
      const places = [
        ...seen.flatMap((state) => state.coins.map(({ runDistance }) => runDistance)),
        ...(burst?.coins ?? []).flatMap(({ hops }) => hops.map(({ runDistance }) => runDistance)),
      ];
      expect(burst).not.toBeNull();
      expect(Math.min(...places)).toBeGreaterThan(interval.start);
      expect(Math.max(...places)).toBeLessThan(interval.end);
    }
  });

  it('keeps merged coins in order without rebuilding them every frame', () => {
    const { seen } = fly(MIDDLE, BANK_DISTANCE - 200);
    const coins = seen[seen.length - 1]?.coins ?? [];
    const stream = [100, BANK_DISTANCE, end + 500].map((runDistance) => ({
      ...(coins[0] as (typeof coins)[number]),
      patternId: 'stream',
      runDistance,
    }));
    const merged = mergePiggyBankCoins(stream, coins);
    const distances = merged.map(({ runDistance }) => runDistance);
    expect(distances).toEqual([...distances].sort((first, second) => first - second));
    expect(new Set(merged.map(getLogicalCollectibleSpawnIdentity)).size).toBe(coins.length + 1);
    expect(mergePiggyBankCoins(stream, coins)).toBe(merged);
    expect(mergePiggyBankCoins(stream, [])).toBe(stream);
  });
});
