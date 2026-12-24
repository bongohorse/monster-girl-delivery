import { describe, expect, it } from 'vitest';
import {
  getPrototypePlayerX,
  getPrototypeVerticalProjection,
  PROTOTYPE_LOGICAL_FLIGHT_BOUNDS,
  projectLogicalYToScreen,
  resolveVerticalProjection,
} from '../../src/game/PrototypeFlightLayout';
import {
  CORRIDOR_HEIGHT,
  getCorridorTop,
  getStreetTop,
  resolveStageSize,
  STAGE_HEIGHT,
  STAGE_MINIMUM_WIDTH,
} from '../../src/game/Stage';

const SCREENS = [
  { name: 'current phone', width: 932, height: 430 },
  { name: 'small phone', width: 667, height: 375 },
  { name: 'desktop 16:9', width: 1_920, height: 1_080 },
  { name: 'tablet', width: 1_024, height: 768 },
  { name: 'foldable', width: 720, height: 700 },
];

describe('stage', () => {
  it('fills a wide phone with exactly one stage height', () => {
    const stage = resolveStageSize(932, 430);

    expect(stage.height).toBeCloseTo(STAGE_HEIGHT, 9);
    expect(stage.width).toBeCloseTo((932 / 430) * STAGE_HEIGHT, 9);
    expect(stage.cssScale).toBeCloseTo(430 / STAGE_HEIGHT, 9);
  });

  it.each(SCREENS)('shows the whole flight corridor and enough road on a $name', (screen) => {
    const stage = resolveStageSize(screen.width, screen.height);
    const projection = getPrototypeVerticalProjection(stage);

    expect(stage.width).toBeGreaterThanOrEqual(STAGE_MINIMUM_WIDTH - 1e-6);
    expect(stage.width / stage.height).toBeCloseTo(screen.width / screen.height, 9);
    expect(projection.scaleY).toBe(1);
    expect(projectLogicalYToScreen(0, projection)).toBe(getCorridorTop(stage.height));
    expect(projectLogicalYToScreen(CORRIDOR_HEIGHT, projection)).toBe(getStreetTop(stage.height));
    expect(getCorridorTop(stage.height)).toBeGreaterThan(0);
    expect(getStreetTop(stage.height)).toBeLessThan(stage.height);
  });

  it('gives a tall window scenery, never more flight room', () => {
    const tall = resolveStageSize(720, 700);

    expect(getStreetTop(tall.height) - getCorridorTop(tall.height)).toBeCloseTo(CORRIDOR_HEIGHT, 9);
    expect(getCorridorTop(tall.height)).toBeGreaterThan(getCorridorTop(STAGE_HEIGHT));
    expect(PROTOTYPE_LOGICAL_FLIGHT_BOUNDS).toEqual({ ceilingY: 28, floorY: 362 });
  });

  it.each([0, -5, Number.NaN])('stays finite for a degenerate window of %s', (size) => {
    const stage = resolveStageSize(size, size);

    expect(Number.isFinite(stage.cssScale) && stage.cssScale > 0).toBe(true);
    expect(Number.isFinite(stage.width) && Number.isFinite(stage.height)).toBe(true);
  });
});

describe('flight layout', () => {
  it('keeps the courier inside asymmetric horizontal safe areas', () => {
    const safeArea = { top: 0, right: 44, bottom: 21, left: 44 };

    expect(getPrototypePlayerX({ width: 844, safeArea })).toBeCloseTo(202.76);
  });

  it('validates projection inputs', () => {
    const projection = { offsetY: 20, scaleY: 0.5 };

    expect(projectLogicalYToScreen(100, projection)).toBe(70);
    expect(projectLogicalYToScreen(100, 15)).toBe(115);
    expect(() => projectLogicalYToScreen(Number.NaN, projection)).toThrow(RangeError);
    expect(() => projectLogicalYToScreen(100, Number.NaN)).toThrow(RangeError);
    expect(() => resolveVerticalProjection({ offsetY: 0, scaleY: 0 })).toThrow(RangeError);
  });
});
