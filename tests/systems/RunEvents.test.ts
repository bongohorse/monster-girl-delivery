import { describe, expect, it } from 'vitest';
import { PROTOTYPE_GEM_VALUE } from '../../src/generation/GeneratedCollectibles';
import { createCoinBurst, PROTOTYPE_SUPER_COIN_TUNING } from '../../src/systems/CoinBurst';
import { EMPTY_DRAGON_MOUNT_RUN_STATE } from '../../src/systems/DragonMount';
import type { ParcelDeliveryRunState } from '../../src/systems/ParcelDelivery';
import { EMPTY_PROTOTYPE_COLLECTIBLE_RUN_STATE } from '../../src/systems/PrototypeCollectibles';
import { EMPTY_PROTOTYPE_GRAZE_RUN_STATE } from '../../src/systems/PrototypeGraze';
import { type PrototypeRunState, stepPrototypeRun } from '../../src/systems/PrototypeRunSimulation';
import { readRunEvents } from '../../src/systems/RunEvents';
import { createAirborneRunState } from '../support/AirborneRunState';

const delivery = (
  phase: ParcelDeliveryRunState['phase'],
  completedCount = 0,
): Readonly<ParcelDeliveryRunState> => ({ completedCount, phase, routeId: 'delivery-1' });

describe('readRunEvents', () => {
  it('reports coins, grazes and the delivery steps exactly once', () => {
    const start = {};
    const collected = {
      collectibles: {
        ...EMPTY_PROTOTYPE_COLLECTIBLE_RUN_STATE,
        collectedCount: 3,
        collectedValue: 2 + PROTOTYPE_GEM_VALUE,
      },
      delivery: delivery('carrying'),
      graze: { ...EMPTY_PROTOTYPE_GRAZE_RUN_STATE, count: 1 },
    };
    expect(readRunEvents(start, collected)).toEqual([
      { kind: 'coins', count: 3, gems: 1 },
      { kind: 'graze', count: 1 },
      { kind: 'pickup' },
    ]);
    expect(readRunEvents(collected, collected)).toEqual([]);
    expect(readRunEvents(collected, { ...collected, delivery: delivery('delivered', 4) })).toEqual([
      { kind: 'delivered', completedCount: 4 },
    ]);
  });

  it('announces the start and the end of a ride', () => {
    const ride = { mount: { ...EMPTY_DRAGON_MOUNT_RUN_STATE, riding: true } };
    const thrown = { mount: { ...ride.mount, riding: false, guardedUntilSeconds: 9 } };
    expect(readRunEvents({}, ride)).toEqual([{ kind: 'mounted' }]);
    expect(readRunEvents(ride, ride)).toEqual([]);
    expect(readRunEvents(ride, thrown)).toEqual([{ kind: 'mount-lost' }]);
  });

  it('announces a piggy bank once and its break once', () => {
    const bank = { index: 0, isSuper: false, runDistance: 9_000, speed: 400, y: 195 };
    const burst = createCoinBurst(
      0,
      { runDistance: 9_000, scrollSpeed: 400, startSeconds: 20, y: 195 },
      362,
    );
    const arrived = { piggyBank: { bank, burst: null, coins: [] } };
    const broken = { piggyBank: { ...arrived.piggyBank, burst } };
    expect(readRunEvents({}, arrived)).toEqual([{ kind: 'piggy-arrived', isSuper: false }]);
    expect(readRunEvents(arrived, broken)).toEqual([{ kind: 'piggy-broken', isSuper: false }]);
    expect(readRunEvents(broken, { ...broken, piggyBank: { ...broken.piggyBank } })).toEqual([]);
  });

  it('tells giant coins from gems and small coins', () => {
    const bank = { index: 0, isSuper: true, runDistance: 9_000, speed: 400, y: 195 };
    const burst = createCoinBurst(
      0,
      { runDistance: 9_000, scrollSpeed: 400, startSeconds: 20, y: 195 },
      362,
      true,
    );
    const supers = burst.coins.flatMap(({ kind }, index) => (kind === 'super' ? [index] : []));
    const before = {
      collectibles: EMPTY_PROTOTYPE_COLLECTIBLE_RUN_STATE,
      piggyBank: { bank, burst, coins: [] },
    };
    // The gem comes first, then a small coin, then two giants.
    const taken = [0, 1, ...supers.slice(0, 2)];
    const value = taken.reduce((sum, index) => sum + (burst.coins[index]?.value ?? 0), 0);
    const after = {
      collectibles: {
        ...EMPTY_PROTOTYPE_COLLECTIBLE_RUN_STATE,
        collectedCount: taken.length,
        collectedValue: value,
      },
      piggyBank: {
        bank,
        burst: { ...burst, collected: burst.collected.map((_, index) => taken.includes(index)) },
        coins: [],
      },
    };
    expect(readRunEvents(before, after)).toEqual([
      { kind: 'super-coins', count: 2, value: 2 * PROTOTYPE_SUPER_COIN_TUNING.value },
      { kind: 'coins', count: 2, gems: 1 },
    ]);
  });

  it('only mourns a parcel that was aboard', () => {
    expect(readRunEvents({}, { delivery: delivery('missed') })).toEqual([]);
    expect(
      readRunEvents({ delivery: delivery('carrying') }, { delivery: delivery('missed') }),
    ).toEqual([{ kind: 'missed' }]);
  });

  it.each([
    ['delivered', 100, { kind: 'delivered', completedCount: 1 }],
    ['missed', 340, { kind: 'missed' }],
  ])(
    'tells that a parcel was %s although the same frame went on to the next route',
    (phase, y, event) => {
      const bounds = { ceilingY: 28, floorY: 362 };
      const route = {
        customerIndex: 0,
        id: 'delivery-1',
        pickup: { runDistance: 100, y: 100 },
        recipient: { runDistance: 500, y: 100 },
      };
      const nextRoute = {
        customerIndex: 1,
        id: 'delivery-2',
        pickup: { runDistance: 9_000, y: 100 },
        recipient: { runDistance: 12_000, y: 100 },
      };
      const step = {
        flightBounds: bounds,
        flightTuning: { gravity: 0, thrust: 0, maxFallVelocity: 0, maxRiseVelocity: 0 },
        hazards: [],
        runMotionTuning: { baseScrollSpeed: 300 },
        thrustHeld: false,
      };
      const start: PrototypeRunState = {
        ...createAirborneRunState(bounds),
        delivery: delivery('carrying'),
        flight: { positionY: y, velocityY: 0 },
        motion: { distance: 400, simulationSeconds: 0 },
      };
      const first = stepPrototypeRun(start, 1, { ...step, deliveryRoute: route }).state;
      expect(first.delivery?.phase).toBe(phase);
      const frameEnd = stepPrototypeRun(first, 0.01, { ...step, deliveryRoute: nextRoute }).state;
      expect(readRunEvents(start, frameEnd)).toEqual([event]);
    },
  );
});
