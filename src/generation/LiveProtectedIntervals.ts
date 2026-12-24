import { PIGGY_BANK_PROTECTED_INTERVALS } from '../systems/PiggyBank';
import { FIRST_DELIVERY_PROTECTED_INTERVALS } from './FirstDeliveryRoute';

/** Every stretch of a live run that generated hazards have to leave free. */
export const LIVE_PROTECTED_INTERVALS = Object.freeze([
  ...FIRST_DELIVERY_PROTECTED_INTERVALS,
  ...PIGGY_BANK_PROTECTED_INTERVALS,
]);
