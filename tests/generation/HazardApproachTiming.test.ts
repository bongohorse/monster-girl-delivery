import { describe, expect, it } from 'vitest';
import {
  createHazardReactionWindow,
  evaluateHazardApproachTiming,
  getSecondsSinceAdmission,
} from '../../src/generation/HazardApproachTiming';

describe('hazard approach timing', () => {
  it('converts authoritative speed and reaction seconds into logical distance', () => {
    expect(createHazardReactionWindow(350, 2.25)).toEqual({
      minimumReactionDistance: 787.5,
      minimumReactionTimeSeconds: 2.25,
      scrollSpeed: 350,
    });
    expect(createHazardReactionWindow(175, 2).minimumReactionDistance).toBe(350);
    expect(createHazardReactionWindow(700, 2).minimumReactionDistance).toBe(1_400);
  });

  it('evaluates structured time-to-impact without viewport input', () => {
    const timing = evaluateHazardApproachTiming(900, 200, createHazardReactionWindow(350, 2));

    expect(timing).toEqual({
      meetsMinimumReactionTime: true,
      minimumReactionTimeSeconds: 2,
      observedAtRunDistance: 200,
      scrollSpeed: 350,
      targetRunDistance: 900,
      timeToImpactSeconds: 2,
    });
    expect(Object.isFrozen(timing)).toBe(true);
    expect(JSON.stringify(timing)).not.toMatch(/viewport|screen|width|phaser/i);
  });

  it('sees that a faster run leaves too little time, and a passed target none', () => {
    const faster = createHazardReactionWindow(400, 2);

    expect(evaluateHazardApproachTiming(900, 200, faster)).toMatchObject({
      meetsMinimumReactionTime: false,
      timeToImpactSeconds: 1.75,
    });
    expect(evaluateHazardApproachTiming(900, 1_000, faster).timeToImpactSeconds).toBe(0);
  });

  it('counts the clock of a hazard from its admission', () => {
    const timing = evaluateHazardApproachTiming(900, 200, createHazardReactionWindow(350, 2));

    expect(getSecondsSinceAdmission(timing, 375)).toBe(0.5);
    expect(getSecondsSinceAdmission(timing, 100)).toBe(0);
    expect(getSecondsSinceAdmission(undefined, 375)).toBe(0);
  });
});
