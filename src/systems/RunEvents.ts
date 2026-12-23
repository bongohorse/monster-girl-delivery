import type { PrototypeRunState } from './PrototypeRunSimulation';

export type RunEvent =
  | { readonly kind: 'coins'; readonly count: number }
  | { readonly kind: 'delivered'; readonly completedCount: number }
  | { readonly kind: 'graze'; readonly count: number }
  | { readonly kind: 'missed' }
  | { readonly kind: 'pickup' };

type ObservedRunState = Pick<PrototypeRunState, 'collectibles' | 'delivery' | 'graze'>;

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
    previous.graze === next.graze
  ) {
    return NO_EVENTS;
  }

  const events: RunEvent[] = [];
  const coins =
    (next.collectibles?.collectedCount ?? 0) - (previous.collectibles?.collectedCount ?? 0);
  if (coins > 0) events.push({ kind: 'coins', count: coins });
  const grazes = (next.graze?.count ?? 0) - (previous.graze?.count ?? 0);
  if (grazes > 0) events.push({ kind: 'graze', count: grazes });

  const before = previous.delivery?.phase;
  const after = next.delivery?.phase;
  if (before !== after) {
    if (after === 'carrying') events.push({ kind: 'pickup' });
    if (after === 'delivered') {
      events.push({ kind: 'delivered', completedCount: next.delivery?.completedCount ?? 0 });
    }
    // Passing an uncollected parcel is only a lost chance; losing one that was aboard is a miss.
    if (after === 'missed' && before === 'carrying') events.push({ kind: 'missed' });
  }
  return events;
};
