import type { HazardPattern } from './HazardPattern';

export interface EncounterVarietyPolicy {
  /** Families exempt from recent-history suppression because recurrence is deliberately authored. */
  readonly repeatableFamilyIds: ReadonlyArray<string>;
  /** Number of accepted encounter families retained, at least one. */
  readonly recentFamilyWindowSize: number;
}

export interface EncounterVarietyHistoryState {
  /** The most recent family stands last. */
  readonly recentFamilyIds: ReadonlyArray<string>;
}

export interface EncounterVarietyCandidateEvaluation {
  readonly preferred: boolean;
  readonly recentlyUsed: boolean;
  readonly repeatable: boolean;
}

export interface EncounterVarietySelection {
  /** Primary catalog to pass to deterministic generation and hard fairness validation. */
  readonly candidateCatalog: ReadonlyArray<Readonly<HazardPattern>>;
  /** Recently used candidates retained for a later deterministic fallback after primary failure. */
  readonly deferredCatalog: ReadonlyArray<Readonly<HazardPattern>>;
  readonly evaluations: ReadonlyArray<Readonly<EncounterVarietyCandidateEvaluation>>;
  /** True when no preferred candidate existed and the primary catalog had to reuse recent content. */
  readonly fallbackUsed: boolean;
}

export const PROTOTYPE_ENCOUNTER_VARIETY_POLICY: Readonly<EncounterVarietyPolicy> = Object.freeze({
  recentFamilyWindowSize: 12,
  repeatableFamilyIds: Object.freeze([]),
});

export const EMPTY_ENCOUNTER_VARIETY_HISTORY: Readonly<EncounterVarietyHistoryState> =
  Object.freeze({ recentFamilyIds: Object.freeze([]) });

/**
 * Narrows only the already-eligible input catalog and consumes no randomness. Preferred candidates
 * avoid recent families unless their family is explicitly repeatable. If every candidate is recent,
 * the least-recent family tier becomes the primary deterministic fallback while newer recent content
 * remains deferred for hard-fairness recovery. When fresh content exists, all recent candidates stay
 * deferred behind it.
 */
export const selectPatternsForVariety = (
  catalog: ReadonlyArray<Readonly<HazardPattern>>,
  { recentFamilyIds }: Readonly<EncounterVarietyHistoryState>,
  policy: Readonly<EncounterVarietyPolicy> = PROTOTYPE_ENCOUNTER_VARIETY_POLICY,
): Readonly<EncounterVarietySelection> => {
  const lastUses = catalog.map(({ profile }) =>
    recentFamilyIds.lastIndexOf(profile.varietyFamilyId),
  );
  const evaluations = catalog.map(({ profile }, index) => {
    const recentlyUsed = lastUses[index] !== -1;
    const repeatable = policy.repeatableFamilyIds.includes(profile.varietyFamilyId);
    return Object.freeze({ preferred: !recentlyUsed || repeatable, recentlyUsed, repeatable });
  });
  const fallbackUsed = catalog.length > 0 && !evaluations.some(({ preferred }) => preferred);
  const oldestUse = Math.min(...lastUses);
  const isCandidate = (_pattern: Readonly<HazardPattern>, index: number): boolean =>
    fallbackUsed ? lastUses[index] === oldestUse : evaluations[index]?.preferred === true;

  return Object.freeze({
    candidateCatalog: Object.freeze(catalog.filter(isCandidate)),
    deferredCatalog: Object.freeze(
      catalog.filter((pattern, index) => !isCandidate(pattern, index)),
    ),
    evaluations: Object.freeze(evaluations),
    fallbackUsed,
  });
};

/** Records one accepted encounter only; rejected candidates must never enter recent history. */
export const recordAcceptedEncounterForVariety = (
  { recentFamilyIds }: Readonly<EncounterVarietyHistoryState>,
  pattern: Readonly<HazardPattern>,
  policy: Readonly<EncounterVarietyPolicy> = PROTOTYPE_ENCOUNTER_VARIETY_POLICY,
): Readonly<EncounterVarietyHistoryState> =>
  Object.freeze({
    recentFamilyIds: Object.freeze(
      [...recentFamilyIds, pattern.profile.varietyFamilyId].slice(-policy.recentFamilyWindowSize),
    ),
  });
