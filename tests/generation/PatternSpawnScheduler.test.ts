import { describe, expect, it } from 'vitest';
import { PROTOTYPE_FLIGHT_TUNING_DEFAULTS } from '../../src/config/FlightTuningConfig';
import { PROTOTYPE_PATTERN_REACHABILITY_CONTEXT } from '../../src/generation/FlightReachability';
import { createHazardPattern, type HazardPattern } from '../../src/generation/HazardPattern';
import {
  getLogicalHazardSpawnIdentity,
  scheduleNextPattern,
} from '../../src/generation/PatternSpawnScheduler';
import {
  PROTOTYPE_CORRIDOR_PATTERN,
  PROTOTYPE_HAZARD_PATTERN_FIXTURES,
} from '../../src/generation/PrototypeHazardPatternFixtures';
import {
  createRunGenerationState,
  type RunGenerationState,
  stepRunGeneration,
} from '../../src/generation/RunGenerationState';
import { PROTOTYPE_PLAYER_COLLISION_EXTENTS } from '../../src/systems/HazardCollision';
import { TEST_ENCOUNTER_PROFILE } from '../support/TestEncounterProfile';

const INVALID_PATTERN = createHazardPattern({
  id: 'blocked-pattern',
  runLength: 300,
  profile: TEST_ENCOUNTER_PROFILE,
  entries: [
    {
      id: 'blocked-top',
      type: 'placeholder-barrier',
      hitbox: { left: 100, right: 148, top: 48, bottom: 220 },
    },
    {
      id: 'blocked-bottom',
      type: 'placeholder-barrier',
      hitbox: { left: 100, right: 148, top: 200, bottom: 342 },
    },
  ],
});

const UNSORTED_VALID_PATTERN = createHazardPattern({
  id: 'unsorted-valid',
  runLength: 500,
  profile: TEST_ENCOUNTER_PROFILE,
  entries: [
    {
      id: 'later',
      type: 'placeholder-barrier',
      hitbox: { left: 300, right: 348, top: 160, bottom: 208 },
    },
    {
      id: 'earlier',
      type: 'placeholder-barrier',
      hitbox: { left: 100, right: 148, top: 160, bottom: 208 },
    },
  ],
});

const UNREACHABLE_UPWARD_PATTERN = createHazardPattern({
  id: 'unreachable-upward',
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

interface SpawnSequence {
  readonly patternIds: ReadonlyArray<string>;
  readonly runDistances: ReadonlyArray<number>;
  readonly state: Readonly<RunGenerationState>;
}

const advanceGenerationState = (
  initialState: Readonly<RunGenerationState>,
  steps: number,
): Readonly<RunGenerationState> => {
  let state = initialState;

  for (let index = 0; index < steps; index += 1) {
    state = stepRunGeneration(state).state;
  }

  return state;
};

const collectAcceptedSequence = (
  initialState: Readonly<RunGenerationState>,
  catalog: ReadonlyArray<Readonly<HazardPattern>>,
  patternCount: number,
): SpawnSequence => {
  const patternIds: string[] = [];
  const runDistances: number[] = [];
  let patternStartDistance = 1_000;
  let state = initialState;

  for (let index = 0; index < patternCount; index += 1) {
    const schedule = scheduleNextPattern({ catalog, patternStartDistance, state });

    if (schedule.status !== 'accepted') {
      throw new Error('Expected the prototype catalog to produce an accepted schedule.');
    }

    patternIds.push(schedule.patternId);
    runDistances.push(...schedule.spawns.map((spawn) => spawn.runDistance));
    patternStartDistance = schedule.nextPatternStartDistance;
    state = schedule.state;
  }

  return { patternIds, runDistances, state };
};

describe('scheduleNextPattern', () => {
  it('caches composite identity for immutable data carriers without changing serialized identity', () => {
    let fieldReads = 0;
    const target = Object.freeze({
      entryId: 'cached-entry',
      patternEntryIndex: 2,
      patternId: 'cached-pattern',
      runDistance: 1_234,
    });
    const spawn = new Proxy(target, {
      get(current, property, receiver) {
        if (
          property === 'entryId' ||
          property === 'patternEntryIndex' ||
          property === 'patternId' ||
          property === 'runDistance'
        ) {
          fieldReads += 1;
        }
        return Reflect.get(current, property, receiver);
      },
    });

    const first = getLogicalHazardSpawnIdentity(spawn);
    const readsAfterFirst = fieldReads;
    const second = getLogicalHazardSpawnIdentity(spawn);
    const third = getLogicalHazardSpawnIdentity(spawn);

    expect(first).toBe('cached-pattern:2:cached-entry:1234');
    expect(second).toBe(first);
    expect(third).toBe(first);
    expect(readsAfterFirst).toBe(4);
    expect(fieldReads).toBe(readsAfterFirst);
    expect(JSON.stringify(spawn)).not.toContain(first);
  });

  it('does not cache mutable or accessor-backed identity carriers', () => {
    const mutable = {
      entryId: 'mutable-entry',
      patternEntryIndex: 0,
      patternId: 'mutable-pattern',
      runDistance: 100,
    };

    expect(getLogicalHazardSpawnIdentity(mutable)).toBe('mutable-pattern:0:mutable-entry:100');
    mutable.runDistance = 200;
    expect(getLogicalHazardSpawnIdentity(mutable)).toBe('mutable-pattern:0:mutable-entry:200');

    let accessorDistance = 300;
    const accessorBacked = Object.freeze({
      entryId: 'accessor-entry',
      patternEntryIndex: 1,
      patternId: 'accessor-pattern',
      get runDistance(): number {
        return accessorDistance;
      },
    });
    expect(getLogicalHazardSpawnIdentity(accessorBacked)).toBe(
      'accessor-pattern:1:accessor-entry:300',
    );
    accessorDistance = 400;
    expect(getLogicalHazardSpawnIdentity(accessorBacked)).toBe(
      'accessor-pattern:1:accessor-entry:400',
    );
  });

  it('produces the same accepted spawn sequence from the same explicit inputs', () => {
    const first = collectAcceptedSequence(
      createRunGenerationState('spawn-replay'),
      PROTOTYPE_HAZARD_PATTERN_FIXTURES,
      6,
    );
    const replay = collectAcceptedSequence(
      createRunGenerationState('spawn-replay'),
      PROTOTYPE_HAZARD_PATTERN_FIXTURES,
      6,
    );

    expect(replay).toEqual(first);
    expect(first.runDistances).toEqual(
      [...first.runDistances].sort((first, second) => first - second),
    );
  });

  it('rejects candidates deterministically before mapping the first accepted pattern', () => {
    const initialState = createRunGenerationState(60);
    const schedule = scheduleNextPattern({
      catalog: [INVALID_PATTERN, PROTOTYPE_CORRIDOR_PATTERN],
      maxCandidateAttempts: 4,
      patternStartDistance: 2_000,
      state: initialState,
    });

    if (schedule.status !== 'accepted') {
      throw new Error('Expected the fourth candidate to be accepted.');
    }

    expect(schedule.attempts).toBe(4);
    expect(schedule.rejections.map(({ attempt, patternId }) => ({ attempt, patternId }))).toEqual([
      { attempt: 1, patternId: 'blocked-pattern' },
      { attempt: 2, patternId: 'blocked-pattern' },
      { attempt: 3, patternId: 'blocked-pattern' },
    ]);

    expect(schedule.patternId).toBe('prototype-corridor');
    expect(schedule.spawns.map((spawn) => spawn.patternId)).toEqual([
      'prototype-corridor',
      'prototype-corridor',
    ]);
    expect(schedule.spawns.map((spawn) => spawn.entryId)).not.toContain('blocked-top');
    expect(schedule.state).toEqual(advanceGenerationState(initialState, 4));
  });

  it('returns explicit bounded exhaustion when no candidate can pass', () => {
    const initialState = createRunGenerationState('never-valid');
    const schedule = scheduleNextPattern({
      catalog: [INVALID_PATTERN],
      maxCandidateAttempts: 3,
      patternStartDistance: 0,
      state: initialState,
    });

    expect(schedule).toMatchObject({
      status: 'exhausted',
      attempts: 3,
      patternStartDistance: 0,
    });
    expect(schedule.rejections).toHaveLength(3);
    expect(schedule.rejections.every((rejection) => rejection.issues.length > 0)).toBe(true);
    expect(schedule.state).toEqual(advanceGenerationState(initialState, 3));
    expect('spawns' in schedule).toBe(false);
  });

  it('keeps a geometrically open but unreachable candidate out of the spawn stream', () => {
    const initialState = createRunGenerationState('unreachable-physics');
    const schedule = scheduleNextPattern({
      catalog: [UNREACHABLE_UPWARD_PATTERN],
      maxCandidateAttempts: 1,
      patternStartDistance: 1_000,
      reachability: {
        ...PROTOTYPE_PATTERN_REACHABILITY_CONTEXT,
        availableReactionTimeSeconds: 0.1,
        flightState: { positionY: 200, velocityY: 650 },
      },
      state: initialState,
    });

    expect(schedule).toMatchObject({
      attempts: 1,
      rejections: [
        {
          attempt: 1,
          issues: [
            {
              code: 'vertical-corridor-unreachable',
              reachability: {
                failureReason: 'safe-corridor-above-reachable-envelope',
                reachable: false,
              },
            },
          ],
          patternId: 'unreachable-upward',
          reason: 'pattern',
          transitionValidation: null,
        },
      ],
      status: 'exhausted',
    });
    expect('spawns' in schedule).toBe(false);
    expect(schedule.state).toEqual(advanceGenerationState(initialState, 1));
  });

  it('distinguishes transition rejection and consumes one generator step per rejected candidate', () => {
    const initialState = createRunGenerationState('unreachable-transition');
    const schedule = scheduleNextPattern({
      catalog: [UNREACHABLE_UPWARD_PATTERN],
      maxCandidateAttempts: 3,
      patternStartDistance: 1_000,
      state: initialState,
      transition: {
        exitEnvelope: {
          runDistance: 1_000,
          states: [{ positionY: 300, velocityY: 650 }],
        },
        flightTuning: PROTOTYPE_FLIGHT_TUNING_DEFAULTS,
        playerExtents: PROTOTYPE_PLAYER_COLLISION_EXTENTS,
        scrollSpeed: 350,
      },
    });

    expect(schedule).toMatchObject({
      attempts: 3,
      rejections: [
        {
          attempt: 1,
          issues: [],
          patternId: 'unreachable-upward',
          reason: 'transition',
          transitionValidation: {
            failureReason: 'next-entry-unreachable-from-exit-envelope',
            valid: false,
          },
        },
        { attempt: 2, issues: [], reason: 'transition' },
        { attempt: 3, issues: [], reason: 'transition' },
      ],
      status: 'exhausted',
    });
    expect('spawns' in schedule).toBe(false);
    expect(schedule.state).toEqual(advanceGenerationState(initialState, 3));
    expect(schedule.rejections[1]?.transitionValidation).toEqual(
      schedule.rejections[0]?.transitionValidation,
    );
  });

  it('maps local hitboxes to monotonically ordered absolute run distances', () => {
    const schedule = scheduleNextPattern({
      catalog: [UNSORTED_VALID_PATTERN],
      patternStartDistance: 5_000,
      state: createRunGenerationState('absolute-mapping'),
    });

    if (schedule.status !== 'accepted') {
      throw new Error('Expected the valid pattern to be accepted.');
    }

    expect(schedule.nextPatternStartDistance).toBe(5_500);
    expect(schedule.spawns).toEqual([
      {
        behavior: { archetype: 'geometric', kind: 'static' },
        entryId: 'earlier',
        hitbox: { left: 5_100, right: 5_148, top: 160, bottom: 208 },
        pattern: UNSORTED_VALID_PATTERN,
        patternEntryIndex: 1,
        patternId: 'unsorted-valid',
        patternStartDistance: 5_000,
        runDistance: 5_100,
        type: 'placeholder-barrier',
      },
      {
        behavior: { archetype: 'geometric', kind: 'static' },
        entryId: 'later',
        hitbox: { left: 5_300, right: 5_348, top: 160, bottom: 208 },
        pattern: UNSORTED_VALID_PATTERN,
        patternEntryIndex: 0,
        patternId: 'unsorted-valid',
        patternStartDistance: 5_000,
        runDistance: 5_300,
        type: 'placeholder-barrier',
      },
    ]);
  });

  it('continues exactly from the returned generation state and distance cursor', () => {
    const initialState = createRunGenerationState(62);
    const first = scheduleNextPattern({
      catalog: PROTOTYPE_HAZARD_PATTERN_FIXTURES,
      patternStartDistance: 800,
      state: initialState,
    });
    if (first.status !== 'accepted') {
      throw new Error('Expected the first prototype schedule to be accepted.');
    }

    const continued = scheduleNextPattern({
      catalog: PROTOTYPE_HAZARD_PATTERN_FIXTURES,
      patternStartDistance: first.nextPatternStartDistance,
      state: first.state,
    });
    const repeated = scheduleNextPattern({
      catalog: PROTOTYPE_HAZARD_PATTERN_FIXTURES,
      patternStartDistance: first.nextPatternStartDistance,
      state: first.state,
    });

    expect(continued).toEqual(repeated);
    expect(continued.patternStartDistance).toBe(first.nextPatternStartDistance);
    expect(continued.state).not.toEqual(first.state);
  });

  it('rejects invalid catalogs, retry policies, constraints, and distance cursors safely', () => {
    const state = createRunGenerationState('invalid-scheduler-input');
    const stateSnapshot = { ...state };

    expect(() => scheduleNextPattern({ catalog: [], patternStartDistance: 0, state })).toThrow(
      RangeError,
    );
    expect(() =>
      scheduleNextPattern({
        catalog: [PROTOTYPE_CORRIDOR_PATTERN],
        maxCandidateAttempts: 0,
        patternStartDistance: 0,
        state,
      }),
    ).toThrow(RangeError);
    expect(() =>
      scheduleNextPattern({
        catalog: [PROTOTYPE_CORRIDOR_PATTERN],
        maxCandidateAttempts: 1_025,
        patternStartDistance: 0,
        state,
      }),
    ).toThrow(RangeError);
    expect(() =>
      scheduleNextPattern({
        catalog: [PROTOTYPE_CORRIDOR_PATTERN],
        constraints: {
          playableTop: 48,
          playableBottom: 342,
          minimumVerticalCorridor: 400,
          minimumReactionSpacing: 96,
        },
        patternStartDistance: 0,
        state,
      }),
    ).toThrow(RangeError);
    expect(() =>
      scheduleNextPattern({
        catalog: [PROTOTYPE_CORRIDOR_PATTERN],
        patternStartDistance: Number.POSITIVE_INFINITY,
        state,
      }),
    ).toThrow(RangeError);

    expect(state).toEqual(stateSnapshot);
  });

  it('returns immutable schedules without mutating state, catalog, or patterns', () => {
    const state = createRunGenerationState('immutable-schedule');
    const stateSnapshot = { ...state };
    const catalogSnapshot = JSON.stringify(PROTOTYPE_HAZARD_PATTERN_FIXTURES);
    const schedule = scheduleNextPattern({
      catalog: PROTOTYPE_HAZARD_PATTERN_FIXTURES,
      patternStartDistance: 1_200,
      state,
    });

    expect(state).toEqual(stateSnapshot);
    expect(JSON.stringify(PROTOTYPE_HAZARD_PATTERN_FIXTURES)).toBe(catalogSnapshot);
    expect(Object.isFrozen(schedule)).toBe(true);
    expect(Object.isFrozen(schedule.rejections)).toBe(true);

    if (schedule.status === 'accepted') {
      expect(Object.isFrozen(schedule.spawns)).toBe(true);
      expect(Object.isFrozen(schedule.spawns[0])).toBe(true);
      expect(Object.isFrozen(schedule.spawns[0]?.hitbox)).toBe(true);
    }
  });

  it('keeps scheduling output independent of viewport or presentation state', () => {
    const schedule = scheduleNextPattern({
      catalog: [PROTOTYPE_CORRIDOR_PATTERN],
      patternStartDistance: 3_000,
      state: createRunGenerationState('logical-only'),
    });

    expect(JSON.stringify(schedule)).not.toMatch(/viewport|screen|phaser/i);
  });
});
