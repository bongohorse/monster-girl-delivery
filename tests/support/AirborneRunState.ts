import { PROTOTYPE_LOGICAL_FLIGHT_BOUNDS } from '../../src/game/PrototypeFlightLayout';
import {
  createPrototypeRunResultSnapshot,
  type PrototypeRunResultTotals,
} from '../../src/systems/PrototypeRunResult';
import {
  createPrototypeRunState,
  type PrototypeRunState,
} from '../../src/systems/PrototypeRunSimulation';
import type { VerticalFlightBounds } from '../../src/systems/VerticalFlightSimulation';

/** Where a run stands while its clock is still at zero. */
export const motionAt = (distance: number) => ({ distance, simulationSeconds: 0 });

/** A fresh run, except that the courier already flies at this place. */
export const createRunState = (
  distance: number,
  positionY: number,
  velocityY = 0,
): PrototypeRunState => ({
  ...createPrototypeRunState(PROTOTYPE_LOGICAL_FLIGHT_BOUNDS),
  motion: motionAt(distance),
  flight: { positionY, velocityY },
});

/** Contact tests need free flight in the middle of the corridor; real runs start on the street. */
export const createAirborneRunState = ({ ceilingY, floorY }: Readonly<VerticalFlightBounds>) =>
  createRunState(0, (ceilingY + floorY) / 2);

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
