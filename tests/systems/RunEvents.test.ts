import { describe, expect, it } from 'vitest';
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
      collectibles: { ...EMPTY_PROTOTYPE_COLLECTIBLE_RUN_STATE, collectedCount: 3 },
      delivery: delivery('carrying'),
      graze: { ...EMPTY_PROTOTYPE_GRAZE_RUN_STATE, count: 1 },
    };
    expect(readRunEvents(start, collected)).toEqual([
      { kind: 'coins', count: 3 },
      { kind: 'graze', count: 1 },
      { kind: 'pickup' },
    ]);
    expect(readRunEvents(collected, collected)).toEqual([]);
    expect(readRunEvents(collected, { ...collected, delivery: delivery('delivered', 4) })).toEqual([
      { kind: 'delivered', completedCount: 4 },
    ]);
  });

  it('only mourns a parcel that was aboard', () => {
    expect(readRunEvents({}, { delivery: delivery('missed') })).toEqual([]);
    expect(
      readRunEvents({ delivery: delivery('carrying') }, { delivery: delivery('missed') }),
    ).toEqual([{ kind: 'missed' }]);
  });
});
