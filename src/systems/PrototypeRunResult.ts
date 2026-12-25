import { assertNonNegativeFinite } from '../config/NumberChecks';

export interface PrototypeRunResultTotals {
  /** Coin pickups before the delivery bonus is applied at run end. */
  readonly earnedReward: number;
  readonly grazeCount: number;
  readonly deliveryCount: number;
}

export interface PrototypeRunResultSnapshot extends PrototypeRunResultTotals {
  readonly deliveryReward: number;
  readonly finalDistance: number;
}

const assertNonNegativeInteger = (value: number, name: string): void => {
  assertNonNegativeFinite(value, name);
  if (!Number.isInteger(value)) {
    throw new RangeError(`${name} must be an integer.`);
  }
};

const DELIVERY_BONUS_STEPS = Object.freeze([100, 150, 225, 338]);
const DELIVERY_BONUS_CAP = 400;

/** Hand-countable prototype sequence: 100, 150, 225, 338, then 400 per delivery. */
export const calculateDeliveryBonus = (deliveryIndex: number): number => {
  assertNonNegativeInteger(deliveryIndex, 'deliveryIndex');
  return DELIVERY_BONUS_STEPS[deliveryIndex] ?? DELIVERY_BONUS_CAP;
};

export const calculateDeliveryReward = (completedCount: number): number => {
  assertNonNegativeInteger(completedCount, 'completedCount');
  let total = 0;
  for (let index = 0; index < Math.min(completedCount, DELIVERY_BONUS_STEPS.length); index++) {
    total += calculateDeliveryBonus(index);
  }
  total += Math.max(0, completedCount - DELIVERY_BONUS_STEPS.length) * DELIVERY_BONUS_CAP;
  if (!Number.isSafeInteger(total)) {
    throw new RangeError('Delivery reward exceeds the supported integer range.');
  }
  return total;
};

/** Creates the flat immutable value consumed by later fail/results presentation. */
export const createPrototypeRunResultSnapshot = (
  finalDistance: number,
  { deliveryCount, earnedReward: coinReward, grazeCount }: Readonly<PrototypeRunResultTotals>,
): Readonly<PrototypeRunResultSnapshot> => {
  assertNonNegativeFinite(finalDistance, 'finalDistance');
  assertNonNegativeFinite(coinReward, 'earnedReward');
  assertNonNegativeInteger(grazeCount, 'grazeCount');
  const deliveryReward = calculateDeliveryReward(deliveryCount);
  const earnedReward = coinReward + deliveryReward;
  assertNonNegativeFinite(earnedReward, 'total earnedReward');

  return Object.freeze({
    finalDistance,
    deliveryCount,
    deliveryReward,
    earnedReward,
    grazeCount,
  });
};
