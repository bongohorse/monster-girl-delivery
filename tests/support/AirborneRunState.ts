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
