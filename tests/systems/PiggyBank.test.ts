import { describe, expect, it } from 'vitest';
import { FIRST_DELIVERY_PROTECTED_INTERVALS } from '../../src/generation/FirstDeliveryRoute';
import { getLogicalCollectibleSpawnIdentity } from '../../src/generation/GeneratedCollectibles';
import { countCollectedCoins } from '../../src/systems/CoinBurst';
import { getDragonLantern } from '../../src/systems/DragonMount';
import {
  createPiggyBank,
  EMPTY_PIGGY_BANK_RUN_STATE,
  getPiggyBankPosition,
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
const [firstInterval, laterIntervals] = PIGGY_BANK_PROTECTED_INTERVALS;
if (!firstInterval || !laterIntervals?.repeatDistance) throw new Error('Expected both intervals.');
const { start, end } = firstInterval;
const { repeatDistance } = laterIntervals;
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
      flightTuning: { gravity: 0, thrust: 0, maxFallVelocity: 0, maxRiseVelocity: 0 },
      hazards: [],
      piggyBanksEnabled: enabled,
      runMotionTuning: { baseScrollSpeed: speed },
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
    const flights = Object.values(STANDARD_FRAME_SCHEDULES).map((schedule) =>
      fly(MIDDLE, GONE, { schedule }),
    );
    const reference = flights[0];
    if (!reference) throw new Error('Expected frame schedules.');
    const loose = countCollectedCoins(null, getLastBurst(reference.seen));
    expect(loose.count).toBeGreaterThan(10);
    expect(reference.bag).toBeGreaterThan(loose.value);
    for (const { bag, seen } of flights) {
      expect(getLastBurst(seen)?.collected).toEqual(getLastBurst(reference.seen)?.collected);
      expect(bag).toBe(reference.bag);
    }
  });

  it('shares its calm stretch with no parcel and no dragon lantern', () => {
    const banks = [
      firstInterval,
      ...Array.from({ length: 11 }, (_, index) => ({
        start: laterIntervals.start + index * repeatDistance,
        end: laterIntervals.end + index * repeatDistance,
      })),
    ];
    for (const bank of banks) {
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
      expect(change).toBeLessThan(step * 1.7);
    });
    // Fully on the screen, ahead of the courier, for more than four seconds.
    const visible = leads.filter((lead) => lead > 0 && lead < 700);
    expect(visible.length / 60).toBeGreaterThan(4);
  });

  it('keeps hazards away from the thread and from the coins on the street', () => {
    for (const index of [0, 1, 2, 5]) {
      const bank = createPiggyBank(index, BOUNDS);
      const interval =
        index === 0
          ? firstInterval
          : {
              start: laterIntervals.start + (index - 1) * repeatDistance,
              end: laterIntervals.end + (index - 1) * repeatDistance,
            };
      const { seen } = fly(MIDDLE, interval.end, {
        from: interval.start - 1_500,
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
