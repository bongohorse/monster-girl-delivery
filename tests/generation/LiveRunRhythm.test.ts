import { describe, expect, it } from 'vitest';
import { PROTOTYPE_DELIVERY_TUNING } from '../../src/config/DeliveryTuning';
import { PROTOTYPE_FLIGHT_TUNING_DEFAULTS } from '../../src/config/FlightTuningConfig';
import { PROTOTYPE_RUN_MOTION_DEFAULTS } from '../../src/config/RunMotionConfig';
import { PROTOTYPE_DIFFICULTY_CONFIG } from '../../src/difficulty/DifficultySystem';
import { PROTOTYPE_LOGICAL_FLIGHT_BOUNDS } from '../../src/game/PrototypeFlightLayout';
import { ENDLESS_ENCOUNTER_SEGMENTS } from '../../src/generation/EndlessEncounterCatalog';
import { FIRST_DELIVERY_PROTECTED_INTERVALS } from '../../src/generation/FirstDeliveryRoute';
import { PROTOTYPE_PATTERN_REACHABILITY_CONTEXT } from '../../src/generation/FlightReachability';
import {
  advanceGeneratedHazardStream,
  createGeneratedHazardStream,
  type GeneratedHazardStreamContext,
} from '../../src/generation/GeneratedHazardStream';
import { PROTOTYPE_LIVE_ENCOUNTER_POLICY_CONFIG } from '../../src/generation/LiveEncounterPolicy';
import { PROTOTYPE_M6_TRIAL_HAZARD_PATTERN_CATALOG } from '../../src/generation/M6MoltenSpikeTrial';
import { validatePattern } from '../../src/generation/PatternValidator';
import { calculatePacing, PROTOTYPE_PACING_CONFIG } from '../../src/pacing/PacingSystem';
import { PROTOTYPE_PLAYER_COLLISION_EXTENTS } from '../../src/systems/HazardCollision';
import {
  ceilingBot,
  createSkilledBot,
  hoverBot,
  idleBot,
  PHONE_VIEWPORT,
  runLiveBot,
  TABLET_VIEWPORT,
} from '../support/LiveRunBotHarness';

const SEEDS = [1, 2, 3, 4, 5, 6];

describe('Endless encounter vocabulary', () => {
  it.each(ENDLESS_ENCOUNTER_SEGMENTS)('$id is fair under the default constraints', (pattern) => {
    expect(validatePattern(pattern)).toEqual({ valid: true, issues: [] });
  });

  it.each([
    ['floor', PROTOTYPE_LOGICAL_FLIGHT_BOUNDS.floorY],
    ['ceiling', PROTOTYPE_LOGICAL_FLIGHT_BOUNDS.ceilingY],
  ])('attacks the %s lane from the very first tier', (_name, laneY) => {
    const attackers = ENDLESS_ENCOUNTER_SEGMENTS.filter(
      ({ entries, profile }) =>
        profile.difficultyTierRange.minimumTierIndex === 0 &&
        profile.pacingIntensities.includes('low') &&
        entries.some(
          ({ hitbox }) =>
            hitbox.bottom > laneY - PROTOTYPE_PLAYER_COLLISION_EXTENTS.top &&
            hitbox.top < laneY + PROTOTYPE_PLAYER_COLLISION_EXTENTS.bottom,
        ),
    );
    expect(attackers.length).toBeGreaterThanOrEqual(3);
  });
});

describe('Endless delivery waves', () => {
  it('lands every handoff inside a hazard-free breather', () => {
    const { firstPickupDistance, pickupToDropDistance, routeRepeatDistance } =
      PROTOTYPE_DELIVERY_TUNING;
    for (let route = 0; route < 40; route += 1) {
      const drop = firstPickupDistance + pickupToDropDistance + route * routeRepeatDistance;
      const pacing = calculatePacing(drop);
      expect(pacing.intensity).toBe('breather');
      expect(drop - pacing.phaseStartDistance).toBeGreaterThanOrEqual(400);
    }
  });

  it('spends most of the run asking for decisions and speeds up only while the screen is calm', () => {
    const total = PROTOTYPE_PACING_CONFIG.phases.reduce((sum, p) => sum + p.distanceLength, 0);
    const recovery = PROTOTYPE_PACING_CONFIG.phases
      .filter((phase) => phase.intensity === 'breather')
      .reduce((sum, phase) => sum + phase.distanceLength, 0);
    expect(total).toBe(PROTOTYPE_DELIVERY_TUNING.routeRepeatDistance * 2);
    expect(recovery / total).toBeLessThan(0.2);
    for (const tier of PROTOTYPE_DIFFICULTY_CONFIG.tiers.slice(1)) {
      expect(calculatePacing(tier.startDistance).intensity).toBe('breather');
    }
  });

  // Regressions: a tuning comparison once withheld every encounter after the first speed-up, and a
  // transition check that read a missile's target range as a wall once kept missiles out for good.
  it('fills every wave up to the last tier and uses the whole vocabulary', {
    timeout: 30_000,
  }, () => {
    const used = new Set<string>();
    const context: GeneratedHazardStreamContext = {
      baseFlightTuning: PROTOTYPE_FLIGHT_TUNING_DEFAULTS,
      catalog: PROTOTYPE_M6_TRIAL_HAZARD_PATTERN_CATALOG,
      policy: PROTOTYPE_LIVE_ENCOUNTER_POLICY_CONFIG,
      protectedIntervals: FIRST_DELIVERY_PROTECTED_INTERVALS,
      observeEncounter: ({ kind, schedule }) => {
        if (kind === 'accepted' && schedule?.status === 'accepted') used.add(schedule.patternId);
      },
      reachability: PROTOTYPE_PATTERN_REACHABILITY_CONTEXT,
    };
    const step = 60;
    const waveLength = PROTOTYPE_DELIVERY_TUNING.routeRepeatDistance;
    for (const seed of SEEDS) {
      let stream = createGeneratedHazardStream(seed, context, PROTOTYPE_RUN_MOTION_DEFAULTS);
      for (let wave = 1; wave <= 12; wave += 1) {
        const before = stream.scheduledPatternCount;
        while (stream.runDistance < wave * waveLength) {
          stream = advanceGeneratedHazardStream(
            stream,
            stream.runDistance + step,
            context,
            PROTOTYPE_RUN_MOTION_DEFAULTS,
            step / stream.schedulingWindow.scrollSpeed,
          );
        }
        // The top speeds cross a wave in about seven seconds, so three encounters fill it.
        const expected = (stream.policy?.difficulty.scrollSpeedMultiplier ?? 1) < 1.9 ? 4 : 3;
        expect(stream.scheduledPatternCount - before).toBeGreaterThanOrEqual(expected);
      }
      expect(stream.policy?.difficulty.tierIndex).toBe(
        PROTOTYPE_DIFFICULTY_CONFIG.tiers.length - 1,
      );
    }
    expect(ENDLESS_ENCOUNTER_SEGMENTS.map(({ id }) => id).filter((id) => !used.has(id))).toEqual(
      [],
    );
  });
});

describe('Endless play styles', () => {
  it.each([
    ['never touching the screen', idleBot],
    ['always holding the screen', ceilingBot],
    ['hovering in the middle', hoverBot],
  ])('punishes %s within the first wave and a half', (_name, policy) => {
    for (const seed of SEEDS) {
      const report = runLiveBot(seed, policy, 25);
      expect(report.died).toBe(true);
    }
  });

  it('does not leave a safe middle on tall screens', { timeout: 30_000 }, () => {
    const reports = SEEDS.map((seed) => runLiveBot(seed, hoverBot, 60, TABLET_VIEWPORT));
    expect(reports.filter((report) => report.died).length).toBeGreaterThanOrEqual(5);
  });

  // Six simulated runs of the real loop take seconds, so slow runners get explicit headroom.
  it.each([
    ['a phone', PHONE_VIEWPORT],
    ['a tablet', TABLET_VIEWPORT],
  ])(
    'lets attentive play on %s survive, deliver and stay busy',
    { timeout: 30_000 },
    (_name, viewport) => {
      const reports = SEEDS.map((seed) => runLiveBot(seed, createSkilledBot(seed), 40, viewport));
      const survivors = reports.filter((report) => !report.died);
      expect(survivors.length).toBeGreaterThanOrEqual(4);
      for (const report of survivors) {
        expect(report.deliveries).toBeGreaterThanOrEqual(1);
        expect(report.encounterCount).toBeGreaterThanOrEqual(18);
        expect(report.longestQuietSeconds).toBeLessThan(7);
      }
    },
  );
});
