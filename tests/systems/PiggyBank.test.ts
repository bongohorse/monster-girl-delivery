import { describe, expect, it } from 'vitest';
import { FIRST_DELIVERY_PROTECTED_INTERVALS } from '../../src/generation/FirstDeliveryRoute';
import { getLogicalCollectibleSpawnIdentity } from '../../src/generation/GeneratedCollectibles';
import { getDragonLantern } from '../../src/systems/DragonMount';
import {
  EMPTY_PIGGY_BANK_RUN_STATE,
  getPiggyBankPosition,
  mergePiggyBankCoins,
  PIGGY_BANK_JACKPOT_ID,
  PIGGY_BANK_PROTECTED_INTERVAL,
  type PiggyBankRunState,
  PROTOTYPE_PIGGY_BANK_TUNING,
} from '../../src/systems/PiggyBank';
import { type PrototypeRunState, stepPrototypeRun } from '../../src/systems/PrototypeRunSimulation';
import { createAirborneRunState } from '../support/AirborneRunState';
import { type FrameSchedule, STANDARD_FRAME_SCHEDULES } from '../support/FramePartitionHarness';

const BOUNDS = Object.freeze({ ceilingY: 28, floorY: 362 });
const MIDDLE = (BOUNDS.ceilingY + BOUNDS.floorY) / 2;
const SPEED = 450;
const { start, end, repeatDistance } = PIGGY_BANK_PROTECTED_INTERVAL;
const BANK_DISTANCE = start + PROTOTYPE_PIGGY_BANK_TUNING.safeBefore;

const fly = (
  positionY: number,
  untilDistance: number,
  {
    enabled = true,
    schedule = STANDARD_FRAME_SCHEDULES['60hz'] as FrameSchedule,
    from = start - 700,
  } = {},
) => {
  let state: PrototypeRunState = {
    ...createAirborneRunState(BOUNDS),
    flight: { positionY, velocityY: 0 },
    motion: { distance: from, simulationSeconds: 0 },
  };
  const seen: Readonly<PiggyBankRunState>[] = [];
  const collected = new Set<string>();
  let elapsed = 0;
  for (let index = 0; state.motion.distance < untilDistance; index += 1) {
    const delta = schedule.getNextDelta(elapsed, index);
    elapsed += delta;
    ({ state } = stepPrototypeRun(state, delta, {
      flightBounds: BOUNDS,
      flightTuning: { gravity: 0, thrust: 0, maxFallVelocity: 0, maxRiseVelocity: 0 },
      hazards: [],
      piggyBanksEnabled: enabled,
      runMotionTuning: { baseScrollSpeed: SPEED },
      thrustHeld: false,
    }));
    if (state.piggyBank) seen.push(state.piggyBank);
    for (const id of state.collectibles?.consumedCollectibleIds ?? []) collected.add(id);
  }
  return { collected, seen, state };
};

describe('PiggyBank', () => {
  it('breaks on contact and only then holds out its coins', () => {
    const { collected, seen, state } = fly(MIDDLE, end + 400);
    const broken = seen.filter(({ brokenAtDistance }) => brokenAtDistance !== null);
    const jackpot = (coins: PiggyBankRunState['coins']) =>
      coins.filter(({ pathId }) => pathId === PIGGY_BANK_JACKPOT_ID);
    expect(broken.length).toBeGreaterThan(0);
    for (const bank of seen) {
      expect(jackpot(bank.coins).length > 0).toBe(bank.brokenAtDistance !== null);
    }
    for (const coin of jackpot(broken[0]?.coins ?? [])) {
      expect(coin.runDistance).toBeGreaterThan(BANK_DISTANCE);
      expect(coin.runDistance).toBeLessThan(end);
      expect(coin.y).toBeGreaterThan(BOUNDS.ceilingY);
      expect(coin.y).toBeLessThanOrEqual(BOUNDS.floorY);
    }
    expect([...collected].some((id) => id.includes(`:${PIGGY_BANK_JACKPOT_ID}:`))).toBe(true);
    expect(state.piggyBank).toBe(EMPTY_PIGGY_BANK_RUN_STATE);
  });

  it('stays whole when the courier flies past it', () => {
    const { seen } = fly(BOUNDS.ceilingY, end + 400);
    expect(seen.some(({ bank }) => bank !== null)).toBe(true);
    expect(seen.every(({ brokenAtDistance }) => brokenAtDistance === null)).toBe(true);
  });

  it('never appears in a run that does not ask for it', () => {
    expect(fly(MIDDLE, end + 400, { enabled: false }).state.piggyBank).toBeUndefined();
  });

  it('breaks at the same place for every frame rate', () => {
    const places = Object.values(STANDARD_FRAME_SCHEDULES).map(
      (schedule) =>
        fly(MIDDLE, end, { schedule }).seen.find(
          ({ brokenAtDistance }) => brokenAtDistance !== null,
        )?.brokenAtDistance,
    );
    expect(places.length).toBeGreaterThan(1);
    for (const place of places) expect(place).toBeCloseTo(places[0] ?? Number.NaN, 6);
  });

  it('shares its calm stretch with no parcel and no dragon lantern', () => {
    const banks = Array.from({ length: 12 }, (_, index) => ({
      start: start + index * repeatDistance,
      end: end + index * repeatDistance,
    }));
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

  it('flies in from behind and settles before the courier can reach it', () => {
    const bank = { index: 0, runDistance: BANK_DISTANCE, y: MIDDLE };
    const enters = BANK_DISTANCE - PROTOTYPE_PIGGY_BANK_TUNING.entersBefore;
    expect(getPiggyBankPosition(bank, enters).runDistance).toBeLessThan(enters - 300);
    const settles = BANK_DISTANCE - PROTOTYPE_PIGGY_BANK_TUNING.settlesBefore;
    expect(getPiggyBankPosition(bank, settles)).toEqual({ runDistance: BANK_DISTANCE, y: MIDDLE });
  });

  it('keeps merged coins in order without rebuilding them every frame', () => {
    const { seen } = fly(MIDDLE, end - 200);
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
