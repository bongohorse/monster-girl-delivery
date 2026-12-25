import type { RunMotionValues } from '../config/RunMotionConfig';
import { type LogicalHitbox, PROTOTYPE_PLAYER_COLLISION_EXTENTS } from './HazardCollision';
import { getFirstPlayerContactSeconds } from './PrototypeCollectibles';
import type { RunMotionState } from './RunMotionSimulation';
import type { VerticalFlightTrajectory } from './VerticalFlightSimulation';

/** First-route prototype footprints; the handoff is intentionally generous. */
export const PARCEL_PICKUP_HALF_SIZE = 14;
export const PARCEL_HANDOFF_HALF_WIDTH = 52;
export const PARCEL_HANDOFF_HALF_HEIGHT = 72;

export interface ParcelDeliveryRoute {
  /** Position in the run's queue of customers; missed handoffs advance it too. */
  readonly customerIndex: number;
  readonly id: string;
  readonly pickup: Readonly<{ runDistance: number; y: number }>;
  readonly recipient: Readonly<{ runDistance: number; y: number }>;
}

export interface ParcelDeliveryRunState {
  readonly phase: 'available' | 'carrying' | 'delivered' | 'missed';
  readonly completedCount: number;
  readonly routeId: string | null;
}

const INITIAL_DELIVERY_STATE: Readonly<ParcelDeliveryRunState> = Object.freeze({
  phase: 'available',
  completedCount: 0,
  routeId: null,
});

export const createParcelDeliveryRunState = (): Readonly<ParcelDeliveryRunState> =>
  INITIAL_DELIVERY_STATE;

const makeHitbox = (
  center: Readonly<{ runDistance: number; y: number }>,
  halfWidth: number,
  halfHeight: number,
): Readonly<LogicalHitbox> => ({
  left: center.runDistance - halfWidth,
  right: center.runDistance + halfWidth,
  top: center.y - halfHeight,
  bottom: center.y + halfHeight,
});

export const getParcelPickupHitbox = (
  route: Readonly<ParcelDeliveryRoute>,
  halfSize = PARCEL_PICKUP_HALF_SIZE,
): Readonly<LogicalHitbox> => makeHitbox(route.pickup, halfSize, halfSize);

export const getParcelHandoffHitbox = (
  route: Readonly<ParcelDeliveryRoute>,
): Readonly<LogicalHitbox> =>
  makeHitbox(route.recipient, PARCEL_HANDOFF_HALF_WIDTH, PARCEL_HANDOFF_HALF_HEIGHT);

/**
 * Pure authority for one planned parcel route. The route must be supplied by a separate planner
 * which has reserved a reachable, hazard-free handoff approach. This module does not place
 * recipients in live runs and does not award coins; it only records completed deliveries.
 */
export const stepParcelDelivery = (
  state: Readonly<ParcelDeliveryRunState>,
  route: Readonly<ParcelDeliveryRoute>,
  motion: Readonly<RunMotionState>,
  flight: Readonly<VerticalFlightTrajectory>,
  elapsedSeconds: number,
  tuning: Readonly<RunMotionValues>,
  pickupHalfSize = PARCEL_PICKUP_HALF_SIZE,
): Readonly<ParcelDeliveryRunState> => {
  const activeState: Readonly<ParcelDeliveryRunState> =
    state.routeId !== route.id && (state.phase === 'delivered' || state.phase === 'missed')
      ? Object.freeze({ phase: 'available', completedCount: state.completedCount, routeId: null })
      : state;
  if (activeState.phase === 'delivered' || activeState.phase === 'missed') {
    return state;
  }
  const { completedCount } = activeState;
  const enter = (
    phase: ParcelDeliveryRunState['phase'],
    count = completedCount,
  ): Readonly<ParcelDeliveryRunState> =>
    Object.freeze({ phase, completedCount: count, routeId: route.id });
  const trailingEdge =
    motion.distance +
    tuning.baseScrollSpeed * elapsedSeconds -
    PROTOTYPE_PLAYER_COLLISION_EXTENTS.left;
  const getContactSeconds = (
    hitbox: Readonly<LogicalHitbox>,
    earliestSeconds?: number,
  ): number | null =>
    getFirstPlayerContactSeconds(
      motion.distance,
      tuning.baseScrollSpeed,
      flight,
      hitbox,
      elapsedSeconds,
      earliestSeconds,
    );

  let pickedAt = 0;
  if (activeState.phase === 'available') {
    const pickup = getParcelPickupHitbox(route, pickupHalfSize);
    const contact = getContactSeconds(pickup);
    if (contact === null) {
      return trailingEdge > pickup.right ? enter('missed') : activeState;
    }
    pickedAt = contact;
  }

  const handoff = getParcelHandoffHitbox(route);
  if (getContactSeconds(handoff, pickedAt) !== null) {
    return enter('delivered', completedCount + 1);
  }
  if (trailingEdge > handoff.right) {
    return enter('missed');
  }
  return activeState.phase === 'carrying' ? activeState : enter('carrying');
};
