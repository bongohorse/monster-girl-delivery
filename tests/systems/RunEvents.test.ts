import { describe, expect, it } from 'vitest';
import { PROTOTYPE_GEM_VALUE } from '../../src/generation/GeneratedCollectibles';
import { EMPTY_DRAGON_MOUNT_RUN_STATE } from '../../src/systems/DragonMount';
import type { ParcelDeliveryRunState } from '../../src/systems/ParcelDelivery';
import { EMPTY_PROTOTYPE_COLLECTIBLE_RUN_STATE } from '../../src/systems/PrototypeCollectibles';
import { EMPTY_PROTOTYPE_GRAZE_RUN_STATE } from '../../src/systems/PrototypeGraze';
import { readRunEvents } from '../../src/systems/RunEvents';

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

  it('only mourns a parcel that was aboard', () => {
    expect(readRunEvents({}, { delivery: delivery('missed') })).toEqual([]);
    expect(
      readRunEvents({ delivery: delivery('carrying') }, { delivery: delivery('missed') }),
    ).toEqual([{ kind: 'missed' }]);
  });
});
