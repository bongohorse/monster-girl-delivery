/** PROTOTYPE value for checks outside a run; a run takes its reaction time from the difficulty. */
export const PROTOTYPE_MINIMUM_REACTION_TIME_SECONDS = 2;

/** Applied speed and the reaction time it has to leave. */
export interface HazardReactionWindow {
  readonly minimumReactionDistance: number;
  readonly minimumReactionTimeSeconds: number;
  readonly scrollSpeed: number;
}

export interface HazardApproachTiming {
  readonly meetsMinimumReactionTime: boolean;
  readonly minimumReactionTimeSeconds: number;
  readonly observedAtRunDistance: number;
  readonly scrollSpeed: number;
  readonly targetRunDistance: number;
  readonly timeToImpactSeconds: number;
}

export const createHazardReactionWindow = (
  scrollSpeed: number,
  minimumReactionTimeSeconds: number,
): Readonly<HazardReactionWindow> =>
  Object.freeze({
    minimumReactionDistance: scrollSpeed * minimumReactionTimeSeconds,
    minimumReactionTimeSeconds,
    scrollSpeed,
  });

/**
 * Produces viewport-independent timing data for one logical impact target.
 *
 * Callers can re-evaluate an immutable scheduled target with the current run distance and speed.
 * This makes a later speed increase observable without moving an already-scheduled hazard.
 */
export const evaluateHazardApproachTiming = (
  targetRunDistance: number,
  observedAtRunDistance: number,
  { minimumReactionTimeSeconds, scrollSpeed }: Readonly<HazardReactionWindow>,
): Readonly<HazardApproachTiming> => {
  const timeToImpactSeconds = Math.max(0, targetRunDistance - observedAtRunDistance) / scrollSpeed;

  return Object.freeze({
    meetsMinimumReactionTime: timeToImpactSeconds >= minimumReactionTimeSeconds,
    minimumReactionTimeSeconds,
    observedAtRunDistance,
    scrollSpeed,
    targetRunDistance,
    timeToImpactSeconds,
  });
};

/**
 * A frame ends a little after the distance at which an encounter was admitted. The clock of a hazard
 * starts at the admission, so it does the same at the same place of the run at every frame rate.
 * Hand-placed hazards have no timing and start where the frame ends.
 */
export const getSecondsSinceAdmission = (
  timing: Readonly<HazardApproachTiming> | undefined,
  runDistance: number,
): number =>
  timing === undefined
    ? 0
    : Math.max(0, runDistance - timing.observedAtRunDistance) / timing.scrollSpeed;
