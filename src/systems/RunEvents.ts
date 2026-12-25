import {
  PROTOTYPE_COLLECTIBLE_VALUE,
  PROTOTYPE_GEM_VALUE,
} from '../generation/GeneratedCollectibles';
import { countCollectedCoins, PROTOTYPE_SUPER_COIN_TUNING } from './CoinBurst';
import type { PrototypeRunState } from './PrototypeRunSimulation';

export type RunEvent =
  /** `gems` counts the pickups worth more than one coin. */
  | { readonly kind: 'coins'; readonly count: number; readonly gems: number }
  | { readonly kind: 'delivered'; readonly completedCount: number }
  | { readonly kind: 'graze'; readonly count: number }
  | { readonly kind: 'missed' }
  | { readonly kind: 'mounted' }
  | { readonly kind: 'mount-lost' }
  | { readonly kind: 'pickup' }
  | { readonly kind: 'piggy-arrived'; readonly isSuper: boolean }
  | { readonly kind: 'piggy-broken'; readonly isSuper: boolean }
  | { readonly kind: 'super-coins'; readonly count: number; readonly value: number };

type ObservedRunState = Pick<
  PrototypeRunState,
  'collectibles' | 'delivery' | 'graze' | 'mount' | 'piggyBank'
>;

const NO_EVENTS: ReadonlyArray<RunEvent> = Object.freeze([]);

/**
 * Derives what just happened from two authoritative snapshots. Feedback reads these events, so
 * effects and sound can never count, award or change anything themselves.
 */
export const readRunEvents = (
  previous: Readonly<ObservedRunState>,
  next: Readonly<ObservedRunState>,
): ReadonlyArray<RunEvent> => {
  if (
    previous.collectibles === next.collectibles &&
    previous.delivery === next.delivery &&
    previous.graze === next.graze &&
    previous.mount === next.mount &&
    previous.piggyBank === next.piggyBank
  ) {
    return NO_EVENTS;
  }

  const events: RunEvent[] = [];
  const { superCount } = countCollectedCoins(previous.piggyBank?.burst, next.piggyBank?.burst);
  const superValue = superCount * PROTOTYPE_SUPER_COIN_TUNING.value;
  if (superCount > 0) events.push({ kind: 'super-coins', count: superCount, value: superValue });
  const coins =
    (next.collectibles?.collectedCount ?? 0) -
    (previous.collectibles?.collectedCount ?? 0) -
    superCount;
  if (coins > 0) {
    const value =
      (next.collectibles?.collectedValue ?? 0) -
      (previous.collectibles?.collectedValue ?? 0) -
      superValue;
    const surplus = value - coins * PROTOTYPE_COLLECTIBLE_VALUE;
    const gems = Math.round(surplus / (PROTOTYPE_GEM_VALUE - PROTOTYPE_COLLECTIBLE_VALUE));
    events.push({ kind: 'coins', count: coins, gems });
  }
  const grazes = (next.graze?.count ?? 0) - (previous.graze?.count ?? 0);
  if (grazes > 0) events.push({ kind: 'graze', count: grazes });

  const rode = previous.mount?.riding ?? false;
  const rides = next.mount?.riding ?? false;
  if (rides !== rode) events.push({ kind: rides ? 'mounted' : 'mount-lost' });

  if (next.piggyBank?.bank) {
    const { isSuper } = next.piggyBank.bank;
    if (!previous.piggyBank?.bank) events.push({ kind: 'piggy-arrived', isSuper });
    if (next.piggyBank.burst && !previous.piggyBank?.burst) {
      events.push({ kind: 'piggy-broken', isSuper });
    }
  }

  const carried = previous.delivery?.phase === 'carrying';
  const carries = next.delivery?.phase === 'carrying';
  const completedCount = next.delivery?.completedCount ?? 0;
  if (carries && !carried) events.push({ kind: 'pickup' });
  // The same frame may already wait for the next parcel, so the phase alone does not tell the end.
  if (completedCount > (previous.delivery?.completedCount ?? 0)) {
    events.push({ kind: 'delivered', completedCount });
  } else if (carried && !carries) {
    // Passing an uncollected parcel is only a lost chance; losing one that was aboard is a miss.
    events.push({ kind: 'missed' });
  }
  return events;
};
