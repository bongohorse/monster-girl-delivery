import { describe, expect, it } from 'vitest';
import {
  getLogicalCollectibleSpawnIdentity,
  getNextGeneratedCollectiblePruneDistance,
  PROTOTYPE_COLLECTIBLE_RETAIN_BEHIND_DISTANCE,
  PROTOTYPE_GEM_VALUE,
  reconcileGeneratedCollectibles,
} from '../../src/generation/GeneratedCollectibles';
import { scheduleNextPattern } from '../../src/generation/PatternSpawnScheduler';
import {
  PROTOTYPE_CORRIDOR_PATTERN,
  PROTOTYPE_OFFSET_PAIR_PATTERN,
} from '../../src/generation/PrototypeHazardPatternFixtures';
import { createRunGenerationState } from '../../src/generation/RunGenerationState';

describe('GeneratedCollectibles', () => {
  it('materializes accepted safe-guide path points without consuming another random decision', () => {
    const initialState = createRunGenerationState('collectible-safe-guide');
    const schedule = scheduleNextPattern({
      catalog: [PROTOTYPE_CORRIDOR_PATTERN],
      patternStartDistance: 1_000,
      state: initialState,
    });

    expect(schedule.status).toBe('accepted');
    if (schedule.status !== 'accepted') {
      throw new Error('Expected corridor pattern to be accepted.');
    }

    const first = reconcileGeneratedCollectibles(
      [],
      schedule.spawns,
      [PROTOTYPE_CORRIDOR_PATTERN],
      0,
    );
    const repeated = reconcileGeneratedCollectibles(
      [],
      schedule.spawns,
      [PROTOTYPE_CORRIDOR_PATTERN],
      0,
    );

    expect(first.map((spawn) => spawn.runDistance)).toEqual([1_080, 1_140, 1_184, 1_248, 1_320]);
    expect(first.map((spawn) => spawn.y)).toEqual([195, 195, 195, 195, 195]);
    expect(first.every((spawn) => spawn.intent === 'safe-guide' && spawn.value === 1)).toBe(true);
    expect(first.map(getLogicalCollectibleSpawnIdentity)).toEqual(
      repeated.map(getLogicalCollectibleSpawnIdentity),
    );
    expect(schedule.state).not.toBe(initialState);
  });

  it('preserves accepted geometry when resize/domain reconciliation no longer rematerializes it', () => {
    const schedule = scheduleNextPattern({
      catalog: [PROTOTYPE_OFFSET_PAIR_PATTERN],
      patternStartDistance: 2_000,
      state: createRunGenerationState('collectible-risk-route'),
    });

    expect(schedule.status).toBe('accepted');
    if (schedule.status !== 'accepted') {
      throw new Error('Expected offset-pair pattern to be accepted.');
    }

    const initial = reconcileGeneratedCollectibles(
      [],
      schedule.spawns,
      [PROTOTYPE_OFFSET_PAIR_PATTERN],
      0,
    );
    const preserved = reconcileGeneratedCollectibles(initial, [], [], 2_100);

    expect(initial).toHaveLength(5);
    expect(initial.every((spawn) => spawn.intent === 'risk-reward')).toBe(true);
    expect(initial.filter((spawn) => spawn.value === PROTOTYPE_GEM_VALUE)).toHaveLength(1);
    expect(preserved).toEqual(initial);
    expect(preserved[0]).toBe(initial[0]);
  });

  it('exposes the next distance where retained collectible pruning can matter', () => {
    const first = Object.freeze({
      intent: 'safe-guide' as const,
      pathId: 'first',
      pathPointIndex: 0,
      patternId: 'pattern',
      patternStartDistance: 0,
      runDistance: 80,
      value: 1,
      y: 195,
    });
    const second = Object.freeze({ ...first, pathId: 'second', runDistance: 140 });

    expect(getNextGeneratedCollectiblePruneDistance([])).toBeNull();
    expect(getNextGeneratedCollectiblePruneDistance([first, second])).toBe(
      80 + PROTOTYPE_COLLECTIBLE_RETAIN_BEHIND_DISTANCE,
    );
    expect(getNextGeneratedCollectiblePruneDistance([first], 20)).toBe(100);
    expect(() => getNextGeneratedCollectiblePruneDistance([first], -1)).toThrow(RangeError);
  });

  it('evicts collectible instances only after the bounded behind-distance retention window', () => {
    const schedule = scheduleNextPattern({
      catalog: [PROTOTYPE_CORRIDOR_PATTERN],
      patternStartDistance: 0,
      state: createRunGenerationState('collectible-retention'),
    });

    expect(schedule.status).toBe('accepted');
    if (schedule.status !== 'accepted') {
      throw new Error('Expected corridor pattern to be accepted.');
    }

    const initial = reconcileGeneratedCollectibles(
      [],
      schedule.spawns,
      [PROTOTYPE_CORRIDOR_PATTERN],
      0,
    );
    const retained = reconcileGeneratedCollectibles(
      initial,
      [],
      [],
      80 + PROTOTYPE_COLLECTIBLE_RETAIN_BEHIND_DISTANCE,
    );
    const evicted = reconcileGeneratedCollectibles(
      initial,
      [],
      [],
      321 + PROTOTYPE_COLLECTIBLE_RETAIN_BEHIND_DISTANCE,
    );

    expect(retained.map((spawn) => spawn.runDistance)).toEqual([80, 140, 184, 248, 320]);
    expect(evicted).toEqual([]);
  });

  it('does not bring coins back from an encounter whose last hazard is still in the stream', () => {
    const schedule = scheduleNextPattern({
      catalog: [PROTOTYPE_CORRIDOR_PATTERN],
      patternStartDistance: 0,
      state: createRunGenerationState('collectible-retention'),
    });
    if (schedule.status !== 'accepted') {
      throw new Error('Expected corridor pattern to be accepted.');
    }
    const runDistance = 200 + PROTOTYPE_COLLECTIBLE_RETAIN_BEHIND_DISTANCE;
    const coins = reconcileGeneratedCollectibles(
      reconcileGeneratedCollectibles([], schedule.spawns, [PROTOTYPE_CORRIDOR_PATTERN], 0),
      schedule.spawns,
      [PROTOTYPE_CORRIDOR_PATTERN],
      runDistance,
    );

    expect(coins.map((spawn) => spawn.runDistance)).toEqual([248, 320]);
    // Otherwise the run would rebuild the same list on every frame until the hazard is gone too.
    expect(getNextGeneratedCollectiblePruneDistance(coins)).toBeGreaterThan(runDistance);
  });
});
