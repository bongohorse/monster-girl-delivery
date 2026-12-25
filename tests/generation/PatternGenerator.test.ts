import { describe, expect, it } from 'vitest';
import type { HazardPattern } from '../../src/generation/HazardPattern';
import { generateNextPattern } from '../../src/generation/PatternGenerator';
import {
  createRunGenerationState,
  type RunGenerationState,
} from '../../src/generation/RunGenerationState';
import {
  PROTOTYPE_CORRIDOR_PATTERN,
  PROTOTYPE_HAZARD_PATTERN_FIXTURES,
  PROTOTYPE_LINE_PATTERN,
  PROTOTYPE_OFFSET_PAIR_PATTERN,
} from '../support/HazardPatternSamples';

interface PatternSequence {
  readonly patternIds: ReadonlyArray<string>;
  readonly state: Readonly<RunGenerationState>;
}

const collectPatternSequence = (
  initialState: Readonly<RunGenerationState>,
  catalog: ReadonlyArray<Readonly<HazardPattern>>,
  length: number,
): PatternSequence => {
  const patternIds: string[] = [];
  let state = initialState;

  for (let index = 0; index < length; index += 1) {
    const step = generateNextPattern(state, catalog);
    patternIds.push(step.pattern.id);
    state = step.state;
  }

  return { patternIds, state };
};

describe('generateNextPattern', () => {
  it('reproduces the same pattern sequence from the same seed and catalog', () => {
    const first = collectPatternSequence(
      createRunGenerationState('pattern-replay'),
      PROTOTYPE_HAZARD_PATTERN_FIXTURES,
      12,
    );
    const replay = collectPatternSequence(
      createRunGenerationState('pattern-replay'),
      PROTOTYPE_HAZARD_PATTERN_FIXTURES,
      12,
    );

    expect(replay).toEqual(first);
  });

  it('keeps a representative seeded catalog sequence stable for replay compatibility', () => {
    const sequence = collectPatternSequence(
      createRunGenerationState(60),
      PROTOTYPE_HAZARD_PATTERN_FIXTURES,
      8,
    );

    expect(sequence.patternIds).toEqual([
      'prototype-line',
      'prototype-line',
      'prototype-line',
      'prototype-corridor',
      'prototype-corridor',
      'prototype-offset-pair',
      'prototype-offset-pair',
      'prototype-offset-pair',
    ]);
  });

  it('allows representative different seeds to produce different sequences', () => {
    const first = collectPatternSequence(
      createRunGenerationState('pattern-seed-a'),
      PROTOTYPE_HAZARD_PATTERN_FIXTURES,
      12,
    );
    const second = collectPatternSequence(
      createRunGenerationState('pattern-seed-b'),
      PROTOTYPE_HAZARD_PATTERN_FIXTURES,
      12,
    );

    expect(second.patternIds).not.toEqual(first.patternIds);
  });

  it('continues deterministically from saved explicit generation state', () => {
    const initialState = createRunGenerationState(60);
    const prefix = collectPatternSequence(initialState, PROTOTYPE_HAZARD_PATTERN_FIXTURES, 5);
    const savedState = { ...prefix.state };
    const firstContinuation = collectPatternSequence(
      savedState,
      PROTOTYPE_HAZARD_PATTERN_FIXTURES,
      8,
    );
    const repeatedContinuation = collectPatternSequence(
      savedState,
      PROTOTYPE_HAZARD_PATTERN_FIXTURES,
      8,
    );

    expect(repeatedContinuation).toEqual(firstContinuation);
  });

  it('selects the only pattern while consuming exactly one PRNG step per call', () => {
    const initialState = createRunGenerationState('single-pattern');
    const first = generateNextPattern(initialState, [PROTOTYPE_LINE_PATTERN]);
    const second = generateNextPattern(first.state, [PROTOTYPE_LINE_PATTERN]);

    expect(first.pattern).toBe(PROTOTYPE_LINE_PATTERN);
    expect(second.pattern).toBe(PROTOTYPE_LINE_PATTERN);
    expect(first.state.prngState).not.toBe(initialState.prngState);
    expect(second.state.prngState).not.toBe(first.state.prngState);
  });

  it('treats catalog order as deterministic and sequence-significant', () => {
    const state = createRunGenerationState('catalog-order');
    const original = generateNextPattern(state, PROTOTYPE_HAZARD_PATTERN_FIXTURES);
    const reordered = generateNextPattern(state, [
      PROTOTYPE_CORRIDOR_PATTERN,
      PROTOTYPE_OFFSET_PAIR_PATTERN,
      PROTOTYPE_LINE_PATTERN,
    ]);

    // The same draw picks the same place in the catalog, where another pattern stands now.
    expect(original.pattern).toBe(PROTOTYPE_OFFSET_PAIR_PATTERN);
    expect(reordered.pattern).toBe(PROTOTYPE_LINE_PATTERN);
    expect(reordered.state).toEqual(original.state);
  });

  it('does not mutate the supplied state, catalog, or pattern data', () => {
    const state = createRunGenerationState('immutable-selection');
    const stateSnapshot = { ...state };
    const catalogSnapshot = JSON.stringify(PROTOTYPE_HAZARD_PATTERN_FIXTURES);
    const step = generateNextPattern(state, PROTOTYPE_HAZARD_PATTERN_FIXTURES);

    expect(state).toEqual(stateSnapshot);
    expect(JSON.stringify(PROTOTYPE_HAZARD_PATTERN_FIXTURES)).toBe(catalogSnapshot);
    expect(Object.isFrozen(step)).toBe(true);
  });

  it('rejects an empty catalog without advancing the supplied state', () => {
    const state = createRunGenerationState('empty-catalog');
    const stateSnapshot = { ...state };

    expect(() => generateNextPattern(state, [])).toThrow(RangeError);
    expect(state).toEqual(stateSnapshot);
  });

  it('rejects duplicate or empty catalog ids explicitly', () => {
    const state = createRunGenerationState('invalid-catalog');
    const duplicateId = { ...PROTOTYPE_CORRIDOR_PATTERN, id: PROTOTYPE_LINE_PATTERN.id };
    const emptyId = { ...PROTOTYPE_CORRIDOR_PATTERN, id: '   ' };

    expect(() => generateNextPattern(state, [PROTOTYPE_LINE_PATTERN, duplicateId])).toThrow(
      TypeError,
    );
    expect(() => generateNextPattern(state, [emptyId])).toThrow(TypeError);
  });
});
