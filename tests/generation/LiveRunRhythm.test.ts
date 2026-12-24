import { describe, expect, it } from 'vitest';
import { PROTOTYPE_DELIVERY_TUNING, PROTOTYPE_WAVE_TUNING } from '../../src/config/DeliveryTuning';
import { PROTOTYPE_FLIGHT_TUNING_DEFAULTS } from '../../src/config/FlightTuningConfig';
import { PROTOTYPE_RUN_MOTION_DEFAULTS } from '../../src/config/RunMotionConfig';
import {
  calculateDifficulty,
  PROTOTYPE_DIFFICULTY_CONFIG,
  scaleFlightTuningForDifficulty,
} from '../../src/difficulty/DifficultySystem';
import {
  getPrototypePlayerX,
  PROTOTYPE_LOGICAL_FLIGHT_BOUNDS,
} from '../../src/game/PrototypeFlightLayout';
import { resolveStageSize } from '../../src/game/Stage';
import {
  getEncounterStretch,
  stretchEncounterCatalog,
} from '../../src/generation/EncounterVariants';
import { ENDLESS_ENCOUNTER_SEGMENTS } from '../../src/generation/EndlessEncounterCatalog';
import { PROTOTYPE_PATTERN_REACHABILITY_CONTEXT } from '../../src/generation/FlightReachability';
import {
  advanceGeneratedHazardStream,
  createGeneratedHazardStream,
  type GeneratedHazardStreamContext,
  type GeneratedHazardStreamState,
  PROTOTYPE_MINIMUM_ADMISSION_DISTANCE,
} from '../../src/generation/GeneratedHazardStream';
import {
  createLiveEncounterReadabilityReservation,
  deriveLiveEncounterExitEnvelope,
  PROTOTYPE_LIVE_ENCOUNTER_POLICY_CONFIG,
} from '../../src/generation/LiveEncounterPolicy';
import { LIVE_PROTECTED_INTERVALS } from '../../src/generation/LiveProtectedIntervals';
import { PROTOTYPE_M6_TRIAL_HAZARD_PATTERN_CATALOG } from '../../src/generation/M6MoltenSpikeTrial';
import { getLogicalHazardSpawnIdentity } from '../../src/generation/PatternSpawnScheduler';
import {
  PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS,
  validatePattern,
} from '../../src/generation/PatternValidator';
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

const createWaveContext = (
  onAccepted: (patternId: string) => void = () => {},
): GeneratedHazardStreamContext => ({
  baseFlightTuning: PROTOTYPE_FLIGHT_TUNING_DEFAULTS,
  catalog: PROTOTYPE_M6_TRIAL_HAZARD_PATTERN_CATALOG,
  policy: PROTOTYPE_LIVE_ENCOUNTER_POLICY_CONFIG,
  protectedIntervals: LIVE_PROTECTED_INTERVALS,
  observeEncounter: ({ kind, schedule }) => {
    if (kind === 'accepted' && schedule?.status === 'accepted') onAccepted(schedule.patternId);
  },
  reachability: PROTOTYPE_PATTERN_REACHABILITY_CONTEXT,
});

const WAVE_STEP = 60;

const advanceWave = (
  stream: Readonly<GeneratedHazardStreamState>,
  context: Readonly<GeneratedHazardStreamContext>,
): Readonly<GeneratedHazardStreamState> =>
  advanceGeneratedHazardStream(
    stream,
    stream.runDistance + WAVE_STEP,
    context,
    PROTOTYPE_RUN_MOTION_DEFAULTS,
    WAVE_STEP / stream.schedulingWindow.scrollSpeed,
  );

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

  it('repeats the same rhythm in every wave and spends most of it asking for decisions', () => {
    const total = PROTOTYPE_PACING_CONFIG.phases.reduce((sum, p) => sum + p.distanceLength, 0);
    const recovery = PROTOTYPE_PACING_CONFIG.phases
      .filter((phase) => phase.intensity === 'breather')
      .reduce((sum, phase) => sum + phase.distanceLength, 0);
    expect(total).toBe(PROTOTYPE_WAVE_TUNING.distance * 2);
    expect(PROTOTYPE_DELIVERY_TUNING.routeRepeatDistance % PROTOTYPE_WAVE_TUNING.distance).toBe(0);
    expect(recovery / total).toBeLessThan(0.2);
  });

  it('leaves free flight behind every single encounter, however fast the run is', () => {
    const { restSeconds } = PROTOTYPE_LIVE_ENCOUNTER_POLICY_CONFIG;
    // On top of the free stretch every encounter already ends with.
    expect(restSeconds).toBeGreaterThanOrEqual(0.3);
    for (const seed of SEEDS) {
      let freeFrom = 0;
      let speed = PROTOTYPE_RUN_MOTION_DEFAULTS.baseScrollSpeed;
      const context: GeneratedHazardStreamContext = {
        ...createWaveContext(),
        observeEncounter: ({ kind, patternStartDistance, schedule }) => {
          if (kind !== 'accepted' || schedule?.status !== 'accepted') return;
          expect(patternStartDistance).toBeGreaterThanOrEqual(freeFrom - 1e-6);
          expect(schedule.nextPatternStartDistance).toBeGreaterThan(patternStartDistance);
          freeFrom = schedule.nextPatternStartDistance + restSeconds * speed;
        },
      };
      let stream = createGeneratedHazardStream(seed, context, PROTOTYPE_RUN_MOTION_DEFAULTS);
      while (stream.runDistance < 45_000) {
        speed = stream.schedulingWindow.scrollSpeed;
        stream = advanceWave(stream, context);
      }
    }
  });

  it('speeds up only while the screen is calm', () => {
    const context = createWaveContext();
    for (const seed of SEEDS) {
      let stream = createGeneratedHazardStream(seed, context, PROTOTYPE_RUN_MOTION_DEFAULTS);
      while (stream.policy?.difficulty.nextTierStartDistance !== null) {
        const { scrollSpeed } = stream.schedulingWindow;
        stream = advanceWave(stream, context);
        if (stream.schedulingWindow.scrollSpeed === scrollSpeed) continue;
        const ahead = stream.spawns.filter(({ hitbox }) => hitbox.right > stream.runDistance);
        const nearest = Math.min(...ahead.map(({ hitbox }) => hitbox.left));
        expect(nearest - stream.runDistance).toBeGreaterThanOrEqual(
          PROTOTYPE_MINIMUM_ADMISSION_DISTANCE,
        );
      }
    }
  });

  it('admits every encounter beyond the right edge of the widest phone', () => {
    const context = createWaveContext();
    // 2.4:1 is wider than any current phone; the courier stands at `getPrototypePlayerX`.
    const stage = resolveStageSize(1_152, 480);
    const safeArea = { bottom: 0, left: 0, right: 0, top: 0 };
    const visibleAhead = stage.width - getPrototypePlayerX({ safeArea, width: stage.width });
    for (const seed of SEEDS) {
      let stream = createGeneratedHazardStream(seed, context, PROTOTYPE_RUN_MOTION_DEFAULTS);
      let known = stream.spawns.length;
      while (stream.runDistance < 20_000) {
        const before = new Set(stream.spawns.map(getLogicalHazardSpawnIdentity));
        stream = advanceWave(stream, context);
        for (const spawn of stream.spawns) {
          if (before.has(getLogicalHazardSpawnIdentity(spawn))) continue;
          known += 1;
          expect(spawn.hitbox.left - stream.runDistance).toBeGreaterThan(visibleAhead);
        }
      }
      expect(known).toBeGreaterThan(20);
    }
  });

  // Regressions: a tuning comparison once withheld every encounter after the first speed-up, and
  // two fairness checks once kept missiles and whole mine formations out for good.
  it('fills every wave up to the last tier and brings something new most of the time', {
    timeout: 30_000,
  }, () => {
    const families = new Map(
      PROTOTYPE_M6_TRIAL_HAZARD_PATTERN_CATALOG.map(({ id, profile }) => [
        id,
        profile.varietyFamilyId,
      ]),
    );
    const used = new Set<string>();
    let run: string[] = [];
    const context = createWaveContext((patternId) => run.push(families.get(patternId) ?? ''));
    for (const seed of [...SEEDS, 7, 8, 9, 10]) {
      run = [];
      let stream = createGeneratedHazardStream(seed, context, PROTOTYPE_RUN_MOTION_DEFAULTS);
      for (let wave = 1; wave <= 12; wave += 1) {
        const before = stream.scheduledPatternCount;
        while (stream.runDistance < wave * PROTOTYPE_WAVE_TUNING.distance) {
          stream = advanceWave(stream, context);
        }
        // Long segments fill a wave alone; the play styles below bound the quiet time itself.
        expect(stream.scheduledPatternCount - before).toBeGreaterThanOrEqual(1);
      }
      expect(stream.scheduledPatternCount).toBeGreaterThanOrEqual(40);
      expect(stream.policy?.difficulty.tierIndex).toBe(
        PROTOTYPE_DIFFICULTY_CONFIG.tiers.length - 1,
      );
      const soonRepeated = run.filter((family, index) =>
        run.slice(Math.max(0, index - 8), index).includes(family),
      );
      expect(soonRepeated.length).toBeLessThanOrEqual(Math.ceil(run.length * 0.1));
      expect(new Set(run).size).toBeGreaterThanOrEqual(25);
      for (const family of run) used.add(family);
    }
    expect(used.size).toBeGreaterThanOrEqual(new Set(families.values()).size * 0.9);
  });

  it('knows a way through and out of every encounter at every speed', () => {
    const { flightState, playerExtents } = PROTOTYPE_PATTERN_REACHABILITY_CONTEXT;
    const constraints = PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS;
    for (const tier of PROTOTYPE_DIFFICULTY_CONFIG.tiers) {
      const difficulty = calculateDifficulty(tier.startDistance);
      const flightTuning = scaleFlightTuningForDifficulty(
        PROTOTYPE_FLIGHT_TUNING_DEFAULTS,
        difficulty,
      );
      const speed = PROTOTYPE_RUN_MOTION_DEFAULTS.baseScrollSpeed * tier.scrollSpeedMultiplier;
      const start = 0.6 * speed;
      const blocked = stretchEncounterCatalog(
        PROTOTYPE_M6_TRIAL_HAZARD_PATTERN_CATALOG,
        getEncounterStretch(speed),
      ).filter(
        (pattern) =>
          deriveLiveEncounterExitEnvelope(
            { runDistance: 0, states: [flightState] },
            pattern,
            start,
            speed,
            { flightState, flightTuning, playerExtents },
            constraints,
          ) === null,
      );
      expect(blocked.map(({ id }) => id)).toEqual([]);
    }
  });

  it('counts no encounter as more simultaneous danger than its own pacing allows', () => {
    const { playerExtents } = PROTOTYPE_PATTERN_REACHABILITY_CONTEXT;
    const { hardLimits } = PROTOTYPE_LIVE_ENCOUNTER_POLICY_CONFIG.readability;
    for (const pattern of PROTOTYPE_M6_TRIAL_HAZARD_PATTERN_CATALOG) {
      const { lethalWindows } = createLiveEncounterReadabilityReservation(
        pattern,
        pattern.id,
        1_000,
        0,
        PROTOTYPE_RUN_MOTION_DEFAULTS.baseScrollSpeed,
        playerExtents,
      );
      const busiest = Math.max(
        ...lethalWindows.map(
          ({ startSeconds }) =>
            lethalWindows.filter(
              (window) => window.startSeconds <= startSeconds && window.endSeconds > startSeconds,
            ).length,
        ),
      );
      const calmOnly = pattern.profile.pacingIntensities.every((intensity) => intensity === 'low');
      expect(busiest).toBeLessThanOrEqual(calmOnly ? 1 : hardLimits.maximumConcurrentLethalWindows);
    }
  });
});

describe('Endless play styles', () => {
  it.each([
    ['never touching the screen', idleBot],
    ['always holding the screen', ceilingBot],
    ['hovering in the middle', hoverBot],
  ])('punishes %s within the first two waves', (_name, policy) => {
    for (const seed of SEEDS) {
      const report = runLiveBot(seed, policy, 32);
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
      const deliveries = survivors.reduce((sum, report) => sum + report.deliveries, 0);
      expect(deliveries).toBeGreaterThanOrEqual(survivors.length - 1);
      for (const report of survivors) {
        expect(report.encounterCount).toBeGreaterThanOrEqual(15);
        // The calm stretch at the end of a wave, and what the arriving dragon blows away behind it.
        expect(report.longestQuietSeconds).toBeLessThan(7.5);
      }
    },
  );
});
