import type { ViewportSnapshot } from '../core/ViewportService';
import {
  getPrototypeVerticalProjection,
  PROTOTYPE_LOGICAL_PLAYABLE_HEIGHT,
  projectLogicalYToScreen,
} from './PrototypeFlightLayout';

const STREET_HEIGHT = 12;

/** Screen position of the street edge, sharing the projection of the player and every hazard. */
export const getStreetTopY = (viewport: Pick<ViewportSnapshot, 'height' | 'safeArea'>): number => {
  const height = Math.max(0, viewport.height);
  const safeTop = Math.min(height, Math.max(0, viewport.safeArea.top));
  const streetTop = projectLogicalYToScreen(
    PROTOTYPE_LOGICAL_PLAYABLE_HEIGHT - STREET_HEIGHT,
    getPrototypeVerticalProjection(viewport),
  );
  return Math.max(safeTop, Math.min(height, streetTop));
};
