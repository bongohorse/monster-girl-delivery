import {
  createPrototypeRunResultSnapshot,
  type PrototypeRunResultTotals,
} from '../../src/systems/PrototypeRunResult';
import {
  createPrototypeRunState,
  type PrototypeRunState,
} from '../../src/systems/PrototypeRunSimulation';
import type { VerticalFlightBounds } from '../../src/systems/VerticalFlightSimulation';

/** Contact tests need free flight in the middle of the corridor; real runs start on the street. */
export const createAirborneRunState = (
  bounds: Readonly<VerticalFlightBounds>,
): PrototypeRunState => ({
  ...createPrototypeRunState(bounds),
  flight: { positionY: (bounds.ceilingY + bounds.floorY) / 2, velocityY: 0 },
});

export const createRunResult = (
  finalDistance: number,
  totals: Partial<PrototypeRunResultTotals> = {},
) =>
  createPrototypeRunResultSnapshot(finalDistance, {
    deliveryCount: 0,
    earnedReward: 0,
    grazeCount: 0,
    ...totals,
  });
