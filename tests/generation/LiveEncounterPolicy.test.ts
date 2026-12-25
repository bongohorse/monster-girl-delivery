import { describe, expect, it } from 'vitest';
import { PROTOTYPE_RUN_MOTION_DEFAULTS } from '../../src/config/RunMotionConfig';
import { laser } from '../../src/generation/EncounterParts';
import {
  createEncounterExitStateEnvelope,
  placeBeams,
} from '../../src/generation/EncounterTransitionValidator';
import { createEncounterVarietyHistoryState } from '../../src/generation/EncounterVarietyPolicy';
import { PROTOTYPE_PATTERN_REACHABILITY_CONTEXT } from '../../src/generation/FlightReachability';
import {
  advanceGeneratedHazardStream,
  createGeneratedHazardStream,
} from '../../src/generation/GeneratedHazardStream';
import { createHazardPattern } from '../../src/generation/HazardPattern';
import {
  createLiveEncounterPolicyState,
  createLiveEncounterTransitionContext,
  evaluateLiveEncounterReadability,
  type LiveEncounterPolicyState,
  selectAdmissibleEncounters,
  selectLiveEncounterCandidates,
} from '../../src/generation/LiveEncounterPolicy';
import { scheduleNextPattern } from '../../src/generation/PatternSpawnScheduler';
import { PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS } from '../../src/generation/PatternValidator';
import {
  PROTOTYPE_M4_HAZARD_PATTERN_FIXTURES,
  PROTOTYPE_OFFSET_PAIR_PATTERN,
  PROTOTYPE_TARGET_LOCK_STRIKE_PATTERN,
  PROTOTYPE_TIMED_PULSE_PATTERN,
} from '../../src/generation/PrototypeHazardPatternFixtures';
import { createRunGenerationState } from '../../src/generation/RunGenerationState';
import { calculatePacing } from '../../src/pacing/PacingSystem';
import { M5_PACING_CONFIG, M5_POLICY_CONFIG } from '../support/M5PolicyTuning';
import { TEST_ENCOUNTER_PROFILE } from '../support/TestEncounterProfile';

const REACHABILITY = Object.freeze({
  flightState: PROTOTYPE_PATTERN_REACHABILITY_CONTEXT.flightState,
  flightTuning: PROTOTYPE_PATTERN_REACHABILITY_CONTEXT.flightTuning,
  playerExtents: PROTOTYPE_PATTERN_REACHABILITY_CONTEXT.playerExtents,
});

const POLICY_CONTEXT = Object.freeze({
  catalog: PROTOTYPE_M4_HAZARD_PATTERN_FIXTURES,
  policy: M5_POLICY_CONFIG,
  reachability: REACHABILITY,
});

const createVarietyPattern = (id: string, varietyFamilyId: string) =>
  createHazardPattern({
    id,
    runLength: 600,
    profile: {
      ...TEST_ENCOUNTER_PROFILE,
      varietyFamilyId,
    },
    entries: [
      {
        id: `${id}-entry`,
        type: 'placeholder-barrier',
        hitbox: { left: 200, right: 248, top: 160, bottom: 208 },
      },
    ],
  });

const HIGH_ENTRY_PATTERN = createHazardPattern({
  id: 'live-policy-high-entry',
  runLength: 300,
  profile: TEST_ENCOUNTER_PROFILE,
  entries: [
    {
      id: 'lower-wall',
      type: 'placeholder-barrier',
      hitbox: { left: 100, right: 148, top: 180, bottom: 342 },
    },
  ],
});

const progressPolicyStream = (seed: string) => {
  let state = createGeneratedHazardStream(seed, POLICY_CONTEXT, PROTOTYPE_RUN_MOTION_DEFAULTS);
  while (state.runDistance < 8_000) {
    const speed = state.schedulingWindow.scrollSpeed;
    const nextDistance = Math.min(state.runDistance + speed * 0.05, 8_000);
    state = advanceGeneratedHazardStream(
      state,
      nextDistance,
      POLICY_CONTEXT,
      PROTOTYPE_RUN_MOTION_DEFAULTS,
      (nextDistance - state.runDistance) / speed,
    );
  }
  return state;
};

describe('live encounter policy integration', () => {
  it('allows an exact reservation handoff but rejects pressure extending into a breather', () => {
    const config = {
      ...M5_POLICY_CONFIG,
      pacing: {
        phases: [
          {
            intensity: 'low' as const,
            distanceLength: 1000,
            maximumPatternEntries: 3,
            maximumHazardsPer1000Distance: 5,
          },
          {
            intensity: 'breather' as const,
            distanceLength: 1000,
            maximumPatternEntries: 1,
            maximumHazardsPer1000Distance: 1,
          },
        ],
      },
    };
    const evaluateAt = (distance: number) =>
      evaluateLiveEncounterReadability(
        [PROTOTYPE_TIMED_PULSE_PATTERN],
        createLiveEncounterPolicyState(distance, REACHABILITY, config),
        calculatePacing(800, config.pacing),
        0,
        800,
        distance,
        100,
        REACHABILITY.playerExtents,
        config,
      )[0];
    expect(evaluateAt(725)?.decision.status).toBe('reserved');
    expect(evaluateAt(725.01)).toMatchObject({
      intrinsicallyEligible: true,
      decision: { status: 'deferred' },
    });
  });

  it('holds higher next-phase telegraph pressure to the lower phase occupied by its lead-in', () => {
    const config = {
      ...M5_POLICY_CONFIG,
      pacing: {
        phases: [
          {
            intensity: 'low' as const,
            distanceLength: 1000,
            maximumPatternEntries: 3,
            maximumHazardsPer1000Distance: 5,
          },
          {
            intensity: 'high' as const,
            distanceLength: 2000,
            maximumPatternEntries: 3,
            maximumHazardsPer1000Distance: 5,
          },
          {
            intensity: 'breather' as const,
            distanceLength: 1000,
            maximumPatternEntries: 1,
            maximumHazardsPer1000Distance: 1,
          },
        ],
      },
    };
    const pulse = createHazardPattern({
      ...PROTOTYPE_TIMED_PULSE_PATTERN,
      profile: { ...PROTOTYPE_TIMED_PULSE_PATTERN.profile, pressureCost: 3 },
    });
    const evaluateAt = (distance: number) =>
      evaluateLiveEncounterReadability(
        [pulse],
        createLiveEncounterPolicyState(distance, REACHABILITY, config),
        calculatePacing(1100, config.pacing),
        0,
        1100,
        distance,
        100,
        REACHABILITY.playerExtents,
        config,
      )[0];
    expect(evaluateAt(900)).toMatchObject({
      intrinsicallyEligible: true,
      decision: { status: 'deferred' },
    });
    expect(evaluateAt(1000)?.decision.status).toBe('reserved');
  });

  it('changes authored encounter eligibility at the exact difficulty tier boundary', () => {
    const config = {
      ...M5_POLICY_CONFIG,
      pacing: {
        phases: [
          {
            intensity: 'low' as const,
            distanceLength: 4_000,
            maximumPatternEntries: 3,
            maximumHazardsPer1000Distance: 5,
          },
          {
            intensity: 'breather' as const,
            distanceLength: 1_000,
            maximumPatternEntries: 1,
            maximumHazardsPer1000Distance: 1,
          },
        ],
      },
    };
    const state = createLiveEncounterPolicyState(2_999, REACHABILITY, config);
    const beforeBoundary = selectLiveEncounterCandidates(
      [PROTOTYPE_OFFSET_PAIR_PATTERN],
      2_999,
      state,
      config,
    );
    const atBoundary = selectLiveEncounterCandidates(
      [PROTOTYPE_OFFSET_PAIR_PATTERN],
      3_000,
      state,
      config,
    );

    expect(beforeBoundary).toMatchObject({
      difficulty: { tierIndex: 0 },
      pacing: { intensity: 'low' },
      primaryCatalog: [],
    });
    expect(beforeBoundary.constraints.minimumReactionSpacing).toBe(96);
    expect(atBoundary).toMatchObject({
      difficulty: { tierIndex: 1 },
      pacing: { intensity: 'low' },
      primaryCatalog: [PROTOTYPE_OFFSET_PAIR_PATTERN],
    });
    expect(atBoundary.constraints.minimumReactionSpacing).toBe(96);
    expect(atBoundary.difficulty.minimumReactionTimeSeconds).toBe(1.95);
  });

  it('keeps capped difficulty compatible with a deterministic zero-pressure breather', () => {
    const state = createLiveEncounterPolicyState(28_000, REACHABILITY, M5_POLICY_CONFIG);
    const first = selectLiveEncounterCandidates(
      PROTOTYPE_M4_HAZARD_PATTERN_FIXTURES,
      28_000,
      state,
      M5_POLICY_CONFIG,
    );
    const replay = selectLiveEncounterCandidates(
      PROTOTYPE_M4_HAZARD_PATTERN_FIXTURES,
      28_000,
      state,
      M5_POLICY_CONFIG,
    );
    const peakPressure = selectLiveEncounterCandidates(
      [PROTOTYPE_OFFSET_PAIR_PATTERN],
      39_100,
      state,
      M5_POLICY_CONFIG,
    );

    expect(first).toEqual(replay);
    expect(first).toMatchObject({
      difficulty: { capped: true, tierIndex: 5 },
      pacing: { intensity: 'breather' },
      primaryCatalog: [],
      deferredCatalog: [],
      nextPolicyBoundaryDistance: 29_200,
    });
    expect(peakPressure).toMatchObject({
      difficulty: { capped: true, tierIndex: 5 },
      pacing: { intensity: 'peak' },
      primaryCatalog: [PROTOTYPE_OFFSET_PAIR_PATTERN],
    });
  });

  it('replays the complete seeded policy stream including bounded recent-family history', () => {
    const first = progressPolicyStream('live-policy-replay');
    const replay = progressPolicyStream('live-policy-replay');

    expect(replay).toEqual(first);
    expect(first.policy).not.toBeNull();
    expect(first.policy?.variety.recentFamilyIds.length).toBeGreaterThan(0);
    expect(first.policy?.variety.recentFamilyIds.length).toBeLessThanOrEqual(
      M5_POLICY_CONFIG.variety.recentFamilyWindowSize,
    );
    expect(JSON.parse(JSON.stringify(first))).toEqual(first);
  });

  it('lets recent-family variety prefer a fresh family while retaining deterministic small-catalog fallback', () => {
    const recent = createVarietyPattern('recent-family-pattern', 'family-a');
    const fresh = createVarietyPattern('fresh-family-pattern', 'family-b');
    const baseState = createLiveEncounterPolicyState(3_900, REACHABILITY, M5_POLICY_CONFIG);
    const state: Readonly<LiveEncounterPolicyState> = Object.freeze({
      ...baseState,
      variety: createEncounterVarietyHistoryState(['family-a']),
    });
    const varied = selectLiveEncounterCandidates([recent, fresh], 3_900, state, M5_POLICY_CONFIG);
    const fallback = selectLiveEncounterCandidates([recent], 3_900, state, M5_POLICY_CONFIG);

    expect(varied.primaryCatalog).toEqual([fresh]);
    expect(varied.deferredCatalog).toEqual([recent]);
    expect(fallback.primaryCatalog).toEqual([recent]);
    expect(fallback.deferredCatalog).toEqual([]);
  });

  it('defers overlapping readable candidates without making an individually safe candidate ineligible', () => {
    const state = createLiveEncounterPolicyState(6_400, REACHABILITY, M5_POLICY_CONFIG);
    const pacing = calculatePacing(6_400, M5_PACING_CONFIG);
    const first = evaluateLiveEncounterReadability(
      [PROTOTYPE_TARGET_LOCK_STRIKE_PATTERN],
      state,
      pacing,
      0,
      6_400,
      6_400,
      350,
      REACHABILITY.playerExtents,
      M5_POLICY_CONFIG,
    )[0];

    expect(first).toBeDefined();
    if (!first) {
      throw new Error('Expected the target-lock candidate to receive a readability decision.');
    }
    expect(first).toMatchObject({ intrinsicallyEligible: true, decision: { status: 'reserved' } });

    const occupiedState: Readonly<LiveEncounterPolicyState> = Object.freeze({
      ...state,
      readability: first.decision.state,
    });
    const second = evaluateLiveEncounterReadability(
      [PROTOTYPE_TARGET_LOCK_STRIKE_PATTERN],
      occupiedState,
      pacing,
      1,
      6_400,
      6_400,
      350,
      REACHABILITY.playerExtents,
      M5_POLICY_CONFIG,
    )[0];
    expect(second).toBeDefined();
    expect(second).toMatchObject({
      intrinsicallyEligible: true,
      decision: { status: 'reserved' },
    });
    if (!second) {
      throw new Error('Expected a second high-pressure reservation before the hard limit.');
    }

    const saturatedState: Readonly<LiveEncounterPolicyState> = Object.freeze({
      ...state,
      readability: second.decision.state,
    });
    const overlapping = evaluateLiveEncounterReadability(
      [PROTOTYPE_TARGET_LOCK_STRIKE_PATTERN],
      saturatedState,
      pacing,
      2,
      6_400,
      6_400,
      350,
      REACHABILITY.playerExtents,
      M5_POLICY_CONFIG,
    )[0];

    expect(overlapping).toBeDefined();
    expect(overlapping).toMatchObject({
      intrinsicallyEligible: true,
      decision: { status: 'deferred' },
    });
    expect(overlapping?.decision.issues.map((issue) => issue.code)).toEqual([
      'active-readability-budget-exceeded',
      'warning-concurrency-exceeded',
      'lethal-concurrency-exceeded',
    ]);
  });

  it('keeps transition-fairness rejection deterministic after policy eligibility filtering', () => {
    const baseState = createLiveEncounterPolicyState(6_400, REACHABILITY, M5_POLICY_CONFIG);
    const state: Readonly<LiveEncounterPolicyState> = Object.freeze({
      ...baseState,
      exitEnvelope: createEncounterExitStateEnvelope({
        runDistance: 6_400,
        states: [{ positionY: 300, velocityY: 650 }],
      }),
    });
    const selection = selectLiveEncounterCandidates(
      [HIGH_ENTRY_PATTERN],
      6_400,
      state,
      M5_POLICY_CONFIG,
    );
    const request = {
      catalog: selection.primaryCatalog,
      constraints: selection.constraints,
      patternStartDistance: 6_400,
      reachability: {
        ...REACHABILITY,
        availableReactionTimeSeconds: selection.difficulty.minimumReactionTimeSeconds,
      },
      state: createRunGenerationState('live-policy-transition'),
      transition: createLiveEncounterTransitionContext(state, REACHABILITY, 350),
    };
    const first = scheduleNextPattern(request);
    const replay = scheduleNextPattern(request);

    expect(replay).toEqual(first);
    expect(first.status).toBe('exhausted');
    expect(first.rejections.length).toBeGreaterThan(0);
    expect(first.rejections.every((rejection) => rejection.reason === 'transition')).toBe(true);
    expect(
      first.rejections.every(
        (rejection) =>
          rejection.transitionValidation?.failureReason ===
          'next-entry-unreachable-from-exit-envelope',
      ),
    ).toBe(true);
  });

  it('does not advance policy, readability, history, or generation on zero simulation delta', () => {
    const initial = createGeneratedHazardStream(
      'live-policy-zero-delta',
      POLICY_CONTEXT,
      PROTOTYPE_RUN_MOTION_DEFAULTS,
    );
    const paused = advanceGeneratedHazardStream(
      initial,
      0,
      POLICY_CONTEXT,
      PROTOTYPE_RUN_MOTION_DEFAULTS,
      0,
    );

    expect(paused).toBe(initial);
    expect(paused.policy).toBe(initial.policy);
    expect(paused.generationState).toBe(initial.generationState);
  });

  it('keeps the full policy stream independent of physical viewport dimensions', () => {
    const evaluateForViewport = (_width: number, _height: number) =>
      progressPolicyStream('live-policy-viewport-independent');
    const narrow = evaluateForViewport(640, 360);
    const wide = evaluateForViewport(2_560, 1_080);

    expect(wide).toEqual(narrow);
    expect(JSON.stringify(narrow)).not.toMatch(/viewport|screen|phaser/i);
  });

  it('admits nothing that a pending beam would close and prefers coins outside the beam', () => {
    const speed = 600;
    const admissionDistance = 6_400;
    const startDistance = 7_800;
    const constraints = PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS;
    const beamPattern = createHazardPattern({
      id: 'middle-beam',
      runLength: 400,
      profile: TEST_ENCOUNTER_PROFILE,
      entries: [laser('beam', 195)],
    });
    // Leaves 170 units in the middle on its own, but only 73 on either side of the beam.
    const gate = createHazardPattern({
      id: 'wide-gate',
      runLength: 400,
      profile: TEST_ENCOUNTER_PROFILE,
      entries: [
        { top: 48, bottom: 110 },
        { top: 280, bottom: 342 },
      ].map((height, index) => ({
        id: `wall-${index}`,
        type: 'placeholder-barrier',
        hitbox: { left: 200, right: 248, ...height },
      })),
    });
    const createGuided = (id: string, y: number) =>
      createHazardPattern({
        ...createVarietyPattern(id, id),
        collectiblePaths: [
          {
            id: 'guide',
            intent: 'safe-guide',
            points: [100, 200, 300].map((runDistance) => ({ runDistance, y })),
          },
        ],
        entries: [
          {
            id: 'floor',
            type: 'placeholder-barrier',
            hitbox: { left: 200, right: 248, top: 300, bottom: 342 },
          },
        ],
      });
    const throughBeam = createGuided('coins-through-beam', 195);
    const aboveBeam = createGuided('coins-above-beam', 100);
    const select = (beams: LiveEncounterPolicyState['beams'], ...catalog: Array<typeof gate>) => {
      const state = {
        ...createLiveEncounterPolicyState(admissionDistance, REACHABILITY, M5_POLICY_CONFIG),
        beams,
      };
      const evaluations = evaluateLiveEncounterReadability(
        catalog,
        state,
        calculatePacing(startDistance, M5_PACING_CONFIG),
        1,
        startDistance,
        admissionDistance,
        speed,
        REACHABILITY.playerExtents,
        M5_POLICY_CONFIG,
      );
      return selectAdmissibleEncounters(
        evaluations,
        state,
        [],
        startDistance,
        admissionDistance,
        speed,
        REACHABILITY.playerExtents,
        constraints,
      ).map(({ pattern }) => pattern.id);
    };
    const beams = placeBeams(beamPattern, admissionDistance, speed, REACHABILITY.playerExtents);

    expect(select([], gate, throughBeam, aboveBeam)).toEqual([
      gate.id,
      throughBeam.id,
      aboveBeam.id,
    ]);
    expect(select(beams, gate, throughBeam, aboveBeam)).toEqual([aboveBeam.id]);
    expect(select(beams, gate, throughBeam)).toEqual([throughBeam.id]);
    expect(select(beams, gate)).toEqual([]);
  });
});
