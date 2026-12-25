import { describe, expect, it } from 'vitest';
import { PROTOTYPE_DELIVERY_TUNING, PROTOTYPE_WAVE_TUNING } from '../../src/config/DeliveryTuning';
import { PROTOTYPE_FLIGHT_TUNING_DEFAULTS } from '../../src/config/FlightTuningConfig';
import { PROTOTYPE_RUN_MOTION_DEFAULTS } from '../../src/config/RunMotionConfig';
import {
  calculateDifficulty,
  createDifficultyPatternValidationConstraints,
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
  getEncounterRestSeconds,
  PROTOTYPE_LIVE_ENCOUNTER_POLICY_CONFIG,
} from '../../src/generation/LiveEncounterPolicy';
import { PROTOTYPE_M6_TRIAL_HAZARD_PATTERN_CATALOG } from '../../src/generation/M6MoltenSpikeTrial';
import { getLogicalHazardSpawnIdentity } from '../../src/generation/PatternSpawnScheduler';
import {
  PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS,
  validatePattern,
} from '../../src/generation/PatternValidator';
import { combinesWaveIngredients, getWaveIngredients } from '../../src/generation/WaveIngredients';
import { calculatePacing, PROTOTYPE_PACING_CONFIG } from '../../src/pacing/PacingSystem';
import { PROTOTYPE_PLAYER_COLLISION_EXTENTS } from '../../src/systems/HazardCollision';
import { PROTOTYPE_PIGGY_BANK_TUNING } from '../../src/systems/PiggyBank';
import { LIVE_STREAM_CONTEXT } from '../support/LiveCourseHarness';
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

const WAVE_STEP = 60;
/** Far behind the start of the last tier. */
const LONG_FLIGHT = 170_000;

const TIERS = PROTOTYPE_DIFFICULTY_CONFIG.tiers.map(({ scrollSpeedMultiplier, startDistance }) => {
  const difficulty = calculateDifficulty(startDistance);
  return {
    difficulty,
    flightTuning: scaleFlightTuningForDifficulty(PROTOTYPE_FLIGHT_TUNING_DEFAULTS, difficulty),
    speed: PROTOTYPE_RUN_MOTION_DEFAULTS.baseScrollSpeed * scrollSpeedMultiplier,
  };
});

interface Admission {
  readonly end: number;
  /** The run it was admitted into; nothing for one the run began with. */
  readonly into: Readonly<GeneratedHazardStreamState> | undefined;
  readonly patternId: string;
  readonly start: number;
}
interface Flight {
  readonly admissions: Admission[];
  readonly context: GeneratedHazardStreamContext;
  readonly states: Array<Readonly<GeneratedHazardStreamState>>;
}
const flights = new Map<number, Flight>();

const startFlight = (seed: number): Flight => {
  const admissions: Admission[] = [];
  const states: Array<Readonly<GeneratedHazardStreamState>> = [];
  const context: GeneratedHazardStreamContext = {
    ...LIVE_STREAM_CONTEXT,
    observeEncounter: ({ kind, patternStartDistance: start, schedule }) => {
      if (kind !== 'accepted' || schedule?.status !== 'accepted') return;
      const { nextPatternStartDistance: end, patternId } = schedule;
      admissions.push({ end, into: states[states.length - 1], patternId, start });
    },
  };
  states.push(createGeneratedHazardStream(seed, context, PROTOTYPE_RUN_MOTION_DEFAULTS));
  return { admissions, context, states };
};

/**
 * The undisturbed run of a seed up to `distance`: every state it passes and every encounter it
 * admits. All questions about a seed share its one flight, which goes on where the last one ended.
 */
const flyWaves = (seed: number, distance: number): Readonly<Omit<Flight, 'context'>> => {
  const flight = flights.get(seed) ?? startFlight(seed);
  flights.set(seed, flight);
  const { admissions, context, states } = flight;
  for (let last = states[states.length - 1]; last && last.runDistance < distance; ) {
    last = advanceGeneratedHazardStream(
      last,
      last.runDistance + WAVE_STEP,
      context,
      PROTOTYPE_RUN_MOTION_DEFAULTS,
      WAVE_STEP / last.schedulingWindow.scrollSpeed,
    );
    states.push(last);
  }
  return {
    admissions: admissions.filter(({ into }) => !into || into.runDistance < distance),
    states: states.slice(0, states.findIndex(({ runDistance }) => runDistance >= distance) + 1),
  };
};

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

  // Regression: some of these beams passed a few units beside a courier who never left the edge.
  it('aims no laser past a courier who rests on the street or at the ceiling', () => {
    const { bottom, top } = PROTOTYPE_PLAYER_COLLISION_EXTENTS;
    const { ceilingY, floorY } = PROTOTYPE_LOGICAL_FLIGHT_BOUNDS;
    const nearMisses = PROTOTYPE_M6_TRIAL_HAZARD_PATTERN_CATALOG.flatMap(({ entries, id }) =>
      entries
        .filter(({ behavior }) => behavior.kind === 'laser')
        .filter(({ hitbox }) =>
          [floorY - top - hitbox.bottom, hitbox.top - (ceilingY + bottom)].some(
            (gap) => gap >= 0 && gap < top,
          ),
        )
        .map((entry) => `${id}/${entry.id}`),
    );
    expect(nearMisses).toEqual([]);
  });

  // Regression: the shortest coin picture was the only encounter that fitted into a short leftover
  // before a calm stretch, so four of ten pictures were the same one.
  it('offers many coin pictures for the shortest gap that takes one', () => {
    for (const { speed } of TIERS) {
      const lengths = stretchEncounterCatalog(
        ENDLESS_ENCOUNTER_SEGMENTS,
        getEncounterStretch(speed),
      )
        .filter(({ collectiblePaths }) => collectiblePaths?.some(({ rigid }) => rigid))
        .map(({ runLength }) => runLength);
      const shortest = Math.min(...lengths);
      expect(lengths.filter((length) => length === shortest).length).toBeGreaterThanOrEqual(6);
    }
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

  it('leaves free flight behind every single encounter, however fast the run is', {
    timeout: 30_000,
  }, () => {
    const { restSeconds } = PROTOTYPE_LIVE_ENCOUNTER_POLICY_CONFIG;
    // On top of the free stretch every encounter already ends with.
    expect(restSeconds).toBeGreaterThanOrEqual(0.3);
    for (const seed of SEEDS) {
      let freeFrom = 0;
      for (const { end, into, start } of flyWaves(seed, LONG_FLIGHT).admissions) {
        expect(start).toBeGreaterThanOrEqual(freeFrom - 1e-6);
        expect(end).toBeGreaterThan(start);
        const rest = into?.policy
          ? getEncounterRestSeconds(PROTOTYPE_LIVE_ENCOUNTER_POLICY_CONFIG, into.policy.difficulty)
          : restSeconds;
        const speed =
          into?.schedulingWindow.scrollSpeed ?? PROTOTYPE_RUN_MOTION_DEFAULTS.baseScrollSpeed;
        freeFrom = end + rest * speed;
      }
    }
  });

  it('gets denser as well as faster late in a run, but always leaves some rest', () => {
    const rests = PROTOTYPE_DIFFICULTY_CONFIG.tiers.map(({ startDistance }) =>
      getEncounterRestSeconds(
        PROTOTYPE_LIVE_ENCOUNTER_POLICY_CONFIG,
        calculateDifficulty(startDistance),
      ),
    );
    expect(rests[0]).toBe(PROTOTYPE_LIVE_ENCOUNTER_POLICY_CONFIG.restSeconds);
    expect(rests).toEqual([...rests].sort((first, second) => second - first));
    expect(rests[rests.length - 1]).toBeLessThan((rests[0] ?? 0) / 2);
    expect(rests[rests.length - 1]).toBeGreaterThan(0.1);
  });

  it('speeds up only while the screen is calm', { timeout: 30_000 }, () => {
    for (const seed of SEEDS) {
      const { states } = flyWaves(seed, LONG_FLIGHT);
      expect(states[states.length - 1]?.policy?.difficulty.nextTierStartDistance).toBeNull();
      states.slice(1).forEach(({ runDistance, schedulingWindow, spawns }, index) => {
        if (schedulingWindow.scrollSpeed === states[index]?.schedulingWindow.scrollSpeed) return;
        const ahead = spawns.filter(({ hitbox }) => hitbox.right > runDistance);
        const nearest = Math.min(...ahead.map(({ hitbox }) => hitbox.left));
        expect(nearest - runDistance).toBeGreaterThanOrEqual(PROTOTYPE_MINIMUM_ADMISSION_DISTANCE);
      });
    }
  });

  it('admits every encounter beyond the right edge of the widest phone', () => {
    // 2.4:1 is wider than any current phone; the courier stands at `getPrototypePlayerX`.
    const stage = resolveStageSize(1_152, 480);
    const safeArea = { bottom: 0, left: 0, right: 0, top: 0 };
    const visibleAhead = stage.width - getPrototypePlayerX({ safeArea, width: stage.width });
    for (const seed of SEEDS) {
      const known = new Set<string>();
      for (const { runDistance, spawns } of flyWaves(seed, 20_000).states) {
        for (const spawn of spawns) {
          const identity = getLogicalHazardSpawnIdentity(spawn);
          if (known.has(identity)) continue;
          known.add(identity);
          // The run begins with the first encounters already in place.
          if (runDistance > 0) {
            expect(spawn.hitbox.left - runDistance).toBeGreaterThan(visibleAhead);
          }
        }
      }
      expect(known.size).toBeGreaterThan(20);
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
    const { firstWave, waveInterval } = PROTOTYPE_PIGGY_BANK_TUNING;
    const used = new Set<string>();
    // The first run goes on into the last tier.
    const lastTier =
      PROTOTYPE_DIFFICULTY_CONFIG.tiers[PROTOTYPE_DIFFICULTY_CONFIG.tiers.length - 1];
    const allWaves = Math.ceil((lastTier?.startDistance ?? 0) / PROTOTYPE_WAVE_TUNING.distance) + 2;
    for (const seed of [...SEEDS, 7, 8, 9, 10]) {
      const waves = seed === 1 ? allWaves : 12;
      const { admissions, states } = flyWaves(seed, waves * PROTOTYPE_WAVE_TUNING.distance);
      const countAt = (distance: number): number =>
        states.find(({ runDistance }) => runDistance >= distance)?.scheduledPatternCount ?? 0;
      for (let wave = 1; wave <= waves; wave += 1) {
        const end = wave * PROTOTYPE_WAVE_TUNING.distance;
        const scheduled = countAt(end) - countAt(end - PROTOTYPE_WAVE_TUNING.distance);
        // Long segments fill a wave alone; the play styles below bound the quiet time itself.
        // At high speed the whole scene of the piggy bank takes up its wave.
        const isJackpot = (wave - 1) % waveInterval === firstWave;
        expect(scheduled).toBeGreaterThanOrEqual(isJackpot ? 0 : 1);
      }
      const last = states[states.length - 1];
      expect(last?.scheduledPatternCount).toBeGreaterThanOrEqual(40);
      if (seed === 1) expect(last?.policy?.difficulty.nextTierStartDistance).toBeNull();
      const run = admissions.map(({ patternId }) => families.get(patternId) ?? '');
      const soonRepeated = run.filter((family, index) =>
        run.slice(Math.max(0, index - 8), index).includes(family),
      );
      expect(soonRepeated.length).toBeLessThanOrEqual(Math.ceil(run.length * 0.1));
      expect(new Set(run).size).toBeGreaterThanOrEqual(25);
      for (const family of run) used.add(family);
    }
    expect(used.size).toBeGreaterThanOrEqual(new Set(families.values()).size * 0.9);
  });

  // Regression: both encounters that combine lasers with zappers cost so much attention that they
  // fitted beside next to nothing, and most of their waves never brought the two together.
  it('brings both dangers of a wave together at nearly every peak, whatever its theme', {
    timeout: 30_000,
  }, () => {
    const encounters = new Map(
      PROTOTYPE_M6_TRIAL_HAZARD_PATTERN_CATALOG.map((pattern) => [pattern.id, pattern]),
    );
    const { distance } = PROTOTYPE_WAVE_TUNING;
    const peaks = new Map<string, boolean[]>();
    for (let seed = 1; seed <= 24; seed += 1) {
      const combined = new Map<number, boolean>();
      for (const { patternId, start } of flyWaves(seed, 10 * distance).admissions) {
        const pattern = encounters.get(patternId);
        // The first peak comes before some themes have an encounter that combines them.
        if (!pattern || start < 2 * distance) continue;
        if (calculatePacing(start).intensity !== 'high') continue;
        const wave = Math.floor(start / distance);
        const pair = getWaveIngredients(seed, start);
        combined.set(wave, (combined.get(wave) ?? false) || combinesWaveIngredients(pattern, pair));
      }
      for (const [wave, found] of combined) {
        const theme = getWaveIngredients(seed, (wave + 0.5) * distance).join('+');
        peaks.set(theme, [...(peaks.get(theme) ?? []), found]);
      }
    }
    expect(peaks.size).toBe(10);
    for (const [theme, found] of peaks) {
      expect(found.length, theme).toBeGreaterThanOrEqual(4);
      expect(found.filter(Boolean).length / found.length, theme).toBeGreaterThanOrEqual(0.7);
    }
  });

  it('knows a way through and out of every encounter at every speed', () => {
    const { flightState, playerExtents } = PROTOTYPE_PATTERN_REACHABILITY_CONTEXT;
    const constraints = PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS;
    for (const { flightTuning, speed } of TIERS) {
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

  // The authored box of a laser is short, but its beam crosses the whole screen, and at which hazard
  // of the encounter it lights up depends on the speed.
  it('leaves a way past every hazard while a beam of the same encounter is lit', () => {
    for (const { difficulty, flightTuning, speed } of TIERS) {
      const blocked = stretchEncounterCatalog(
        PROTOTYPE_M6_TRIAL_HAZARD_PATTERN_CATALOG,
        getEncounterStretch(speed),
      )
        .filter(
          ({ entries, profile }) =>
            profile.difficultyTierRange.minimumTierIndex <= difficulty.tierIndex &&
            entries.some(({ behavior }) => behavior.kind === 'laser'),
        )
        .filter(({ collectiblePaths: _coins, ...pattern }) => {
          const entries = pattern.entries.map((entry) =>
            entry.behavior.kind === 'laser'
              ? { ...entry, hitbox: { ...entry.hitbox, left: 0, right: pattern.runLength } }
              : entry,
          );
          return !validatePattern(
            { ...pattern, entries },
            createDifficultyPatternValidationConstraints(difficulty),
            {
              ...PROTOTYPE_PATTERN_REACHABILITY_CONTEXT,
              availableReactionTimeSeconds: difficulty.minimumReactionTimeSeconds,
              flightTuning,
            },
          ).valid;
        });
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
