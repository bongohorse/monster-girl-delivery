import { describe, expect, it } from 'vitest';
import { PROTOTYPE_PATTERN_REACHABILITY_CONTEXT } from '../../src/generation/FlightReachability';
import {
  createLiveEncounterPolicyState,
  selectLiveEncounterCandidates,
} from '../../src/generation/LiveEncounterPolicy';
import { M5_AUTHORED_PRESSURE_ENCOUNTER_SEGMENTS } from '../../src/generation/M5AuthoredPressureEncounterSegments';
import { PROTOTYPE_M5_LIVE_HAZARD_PATTERN_CATALOG } from '../../src/generation/M5LiveEncounterCatalog';
import { calculatePacing } from '../../src/pacing/PacingSystem';
import { M5_PACING_CONFIG, M5_POLICY_CONFIG } from '../support/M5PolicyTuning';

const REACHABILITY = Object.freeze({
  flightState: PROTOTYPE_PATTERN_REACHABILITY_CONTEXT.flightState,
  flightTuning: PROTOTYPE_PATTERN_REACHABILITY_CONTEXT.flightTuning,
  playerExtents: PROTOTYPE_PATTERN_REACHABILITY_CONTEXT.playerExtents,
});

const candidatesAt = (runDistance: number) => {
  const state = createLiveEncounterPolicyState(runDistance, REACHABILITY, M5_POLICY_CONFIG);
  const selection = selectLiveEncounterCandidates(
    PROTOTYPE_M5_LIVE_HAZARD_PATTERN_CATALOG,
    runDistance,
    state,
    M5_POLICY_CONFIG,
  );
  return [...selection.primaryCatalog, ...selection.deferredCatalog];
};

describe('M5 mobile breathing-room pacing', () => {
  it('keeps every explicit breather window free from schedulable hazard content', () => {
    let phaseStartDistance = 0;

    for (const phase of M5_PACING_CONFIG.phases) {
      const phaseEndDistance = phaseStartDistance + phase.distanceLength;
      if (phase.intensity === 'breather') {
        for (const runDistance of [phaseStartDistance, phaseEndDistance - 0.001]) {
          expect(calculatePacing(runDistance, M5_PACING_CONFIG).intensity).toBe('breather');
          expect(candidatesAt(runDistance)).toEqual([]);
        }
      }
      phaseStartDistance = phaseEndDistance;
    }
  });

  it('spends more than half of every cycle in deliberate recovery', () => {
    const phases = M5_PACING_CONFIG.phases;
    const total = phases.reduce((sum, phase) => sum + phase.distanceLength, 0);
    const recovery = phases
      .filter((phase) => phase.intensity === 'breather')
      .reduce((sum, phase) => sum + phase.distanceLength, 0);
    expect(recovery / total).toBeGreaterThan(0.5);
    for (const [index, phase] of phases.entries()) {
      if (phase.intensity !== 'breather') {
        expect(phases[(index + 1) % phases.length]?.intensity).toBe('breather');
      }
    }
  });

  it('restricts low and medium normal play to single-hazard encounters', () => {
    const low = candidatesAt(1_700);
    const medium = candidatesAt(4_000);
    expect(calculatePacing(1_700, M5_PACING_CONFIG).intensity).toBe('low');
    expect(calculatePacing(4_000, M5_PACING_CONFIG).intensity).toBe('medium');
    expect(low.length).toBeGreaterThan(0);
    expect(medium.length).toBeGreaterThan(0);
    expect(low.every((pattern) => pattern.entries.length === 1)).toBe(true);
    expect(medium.every((pattern) => pattern.entries.length === 1)).toBe(true);
  });

  it('keeps tier-one High simple and introduces authored pressure only from tier two', () => {
    const tierOneHigh = candidatesAt(6_400);
    const tierTwoHigh = candidatesAt(7_200);
    const peak = candidatesAt(11_500);
    expect(calculatePacing(6_400, M5_PACING_CONFIG).intensity).toBe('high');
    expect(calculatePacing(7_200, M5_PACING_CONFIG).intensity).toBe('high');
    expect(calculatePacing(11_500, M5_PACING_CONFIG).intensity).toBe('peak');
    expect(tierOneHigh.length).toBeGreaterThan(0);
    for (const pattern of M5_AUTHORED_PRESSURE_ENCOUNTER_SEGMENTS) {
      expect(tierOneHigh).not.toContain(pattern);
      expect(tierTwoHigh).toContain(pattern);
      expect(peak).toContain(pattern);
    }
    expect(tierOneHigh.every((pattern) => pattern.entries.length === 1)).toBe(true);
    expect(tierTwoHigh.every((pattern) => pattern.entries.length <= 2)).toBe(true);
    expect(peak.every((pattern) => pattern.entries.length <= 2)).toBe(true);
  });
});
