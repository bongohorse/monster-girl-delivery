import type { HazardPattern } from './HazardPattern';

/** Number of accepted encounter families that are remembered: three waves. */
export const RECENT_FAMILY_WINDOW_SIZE = 12;

export interface EncounterVarietyHistoryState {
  /** The most recent family stands last. */
  readonly recentFamilyIds: ReadonlyArray<string>;
}

export interface EncounterVarietySelection {
  /** Primary catalog to pass to deterministic generation and hard fairness validation. */
  readonly candidateCatalog: ReadonlyArray<Readonly<HazardPattern>>;
  /** Recently used candidates retained for a later deterministic fallback after primary failure. */
  readonly deferredCatalog: ReadonlyArray<Readonly<HazardPattern>>;
  /** True when no preferred candidate existed and the primary catalog had to reuse recent content. */
  readonly fallbackUsed: boolean;
  /** How many patterns of the catalog belong to a recent family. */
  readonly recentlyUsedCount: number;
}

export const EMPTY_ENCOUNTER_VARIETY_HISTORY: Readonly<EncounterVarietyHistoryState> =
  Object.freeze({ recentFamilyIds: Object.freeze([]) });

/**
 * Narrows only the already-eligible input catalog and consumes no randomness. Candidates of recent
 * families stand behind the fresh ones. If every candidate is recent, the least-recent family
 * becomes the primary deterministic fallback, while newer recent content remains deferred for
 * hard-fairness recovery.
 */
export const selectPatternsForVariety = (
  catalog: ReadonlyArray<Readonly<HazardPattern>>,
  { recentFamilyIds }: Readonly<EncounterVarietyHistoryState>,
): Readonly<EncounterVarietySelection> => {
  const lastUses = catalog.map(({ profile }) =>
    recentFamilyIds.lastIndexOf(profile.varietyFamilyId),
  );
  // Fresh families stand at -1, so the oldest use is also the best choice.
  const oldestUse = Math.min(...lastUses);

  return Object.freeze({
    candidateCatalog: Object.freeze(catalog.filter((_, index) => lastUses[index] === oldestUse)),
    deferredCatalog: Object.freeze(catalog.filter((_, index) => lastUses[index] !== oldestUse)),
    fallbackUsed: catalog.length > 0 && oldestUse !== -1,
    recentlyUsedCount: lastUses.filter((lastUse) => lastUse !== -1).length,
  });
};

/** Records one accepted encounter only; rejected candidates must never enter recent history. */
export const recordAcceptedEncounterForVariety = (
  { recentFamilyIds }: Readonly<EncounterVarietyHistoryState>,
  pattern: Readonly<HazardPattern>,
): Readonly<EncounterVarietyHistoryState> =>
  Object.freeze({
    recentFamilyIds: Object.freeze(
      [...recentFamilyIds, pattern.profile.varietyFamilyId].slice(-RECENT_FAMILY_WINDOW_SIZE),
    ),
  });
