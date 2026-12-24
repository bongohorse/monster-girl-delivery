import { PROTOTYPE_RUN_MOTION_DEFAULTS } from '../config/RunMotionConfig';
import { PROTOTYPE_LOGICAL_FLIGHT_BOUNDS } from '../game/PrototypeFlightLayout';
import type { HazardBehavior } from '../hazards/HazardArchetype';
import { createUniformPolylineCollectiblePath } from './CollectibleFormationGenerator';
import {
  type CollectiblePath,
  createHazardPattern,
  type HazardPattern,
  type HazardPatternEntry,
} from './HazardPattern';
import { stepSeededPrng } from './SeededPrng';

const MIRROR_SUM =
  PROTOTYPE_LOGICAL_FLIGHT_BOUNDS.ceilingY + PROTOTYPE_LOGICAL_FLIGHT_BOUNDS.floorY;

const mirrorBehavior = (behavior: Readonly<HazardBehavior>): Readonly<HazardBehavior> => {
  if (behavior.kind === 'zapper') {
    return {
      ...behavior,
      angleDegrees: -behavior.angleDegrees,
      ...(behavior.rotation
        ? {
            rotation: {
              ...behavior.rotation,
              direction:
                behavior.rotation.direction === 'clockwise' ? 'counterclockwise' : 'clockwise',
            },
          }
        : {}),
    };
  }
  return behavior.kind === 'vertical-patrol'
    ? { ...behavior, phaseOffset: (behavior.phaseOffset + 0.5) % 1 }
    : behavior;
};

/** The same encounter upside down. Corridor and flight bounds are symmetric, so fairness stays. */
export const mirrorHazardPattern = (pattern: Readonly<HazardPattern>): Readonly<HazardPattern> =>
  createHazardPattern({
    ...pattern,
    id: `${pattern.id}-flipped`,
    entries: pattern.entries.map((entry) => ({
      ...entry,
      behavior: mirrorBehavior(entry.behavior),
      hitbox: {
        ...entry.hitbox,
        top: MIRROR_SUM - entry.hitbox.bottom,
        bottom: MIRROR_SUM - entry.hitbox.top,
      },
    })),
    collectiblePaths: pattern.collectiblePaths?.map((path) => ({
      ...path,
      points: path.points.map(({ runDistance, y }) => ({ runDistance, y: MIRROR_SUM - y })),
    })),
  });

/**
 * PROTOTYPE share of a speed increase that also widens an encounter. At 1 every encounter would
 * leave exactly the authored time between its hazards; below 1 a fast run stays the harder one.
 */
export const PROTOTYPE_ENCOUNTER_STRETCH_EXPONENT = 0.45;

/** PROTOTYPE speed, as a multiple of the opening one, beyond which encounters stop getting wider. */
export const PROTOTYPE_ENCOUNTER_WIDEST_AT_SPEED = 2;

/**
 * PROTOTYPE width of every encounter in a fresh run compared to its authored numbers. They were
 * written for a courier who climbed and fell almost twice as hard.
 */
export const PROTOTYPE_ENCOUNTER_BASE_STRETCH = 1.2;

/** How much wider encounters are at `scrollSpeed` than they were authored. */
export const getEncounterStretch = (scrollSpeed: number): number => {
  const ratio = scrollSpeed / PROTOTYPE_RUN_MOTION_DEFAULTS.baseScrollSpeed;
  if (!Number.isFinite(ratio) || ratio <= 1) return PROTOTYPE_ENCOUNTER_BASE_STRETCH;
  const stretch =
    PROTOTYPE_ENCOUNTER_BASE_STRETCH *
    Math.min(ratio, PROTOTYPE_ENCOUNTER_WIDEST_AT_SPEED) ** PROTOTYPE_ENCOUNTER_STRETCH_EXPONENT;
  return Math.round(stretch * 100) / 100;
};

/** Hazards that overlap along the run are one obstacle and move together. */
const getObstacleShifts = (
  entries: ReadonlyArray<Readonly<HazardPatternEntry>>,
  stretch: number,
): ReadonlyMap<string, number> => {
  const shifts = new Map<string, number>();
  let obstacle: { ids: string[]; left: number; right: number } | null = null;
  const close = (): void => {
    if (!obstacle) return;
    const shift = ((obstacle.left + obstacle.right) / 2) * (stretch - 1);
    for (const id of obstacle.ids) shifts.set(id, shift);
  };
  for (const { hitbox, id } of [...entries].sort((a, b) => a.hitbox.left - b.hitbox.left)) {
    if (obstacle && hitbox.left <= obstacle.right) {
      obstacle.ids.push(id);
      obstacle.right = Math.max(obstacle.right, hitbox.right);
      continue;
    }
    close();
    obstacle = { ids: [id], left: hitbox.left, right: hitbox.right };
  }
  close();
  return shifts;
};

const stretchBehavior = (
  behavior: Readonly<HazardBehavior>,
  stretch: number,
): Readonly<HazardBehavior> =>
  behavior.kind === 'vertical-patrol'
    ? { ...behavior, cycleDistance: behavior.cycleDistance * stretch }
    : behavior;

const getPathSpacing = ({ points }: Readonly<CollectiblePath>): number => {
  const first = points[0];
  const second = points[1];
  return first && second
    ? Math.hypot(second.runDistance - first.runDistance, second.y - first.y)
    : 1;
};

/**
 * Moves the hazards of an encounter apart without changing their size, so a faster run does not cut
 * the time between two decisions. Coin lines follow with even spacing; coin pictures keep their shape.
 */
const stretchHazardPattern = (
  pattern: Readonly<HazardPattern>,
  stretch: number,
): Readonly<HazardPattern> => {
  const paths = pattern.collectiblePaths ?? [];
  const pictureStart = Math.min(
    ...paths.filter(({ rigid }) => rigid).map(({ points }) => points[0]?.runDistance ?? 0),
  );
  const pictureShift = Number.isFinite(pictureStart) ? pictureStart * (stretch - 1) : null;
  const shifts = getObstacleShifts(pattern.entries, stretch);
  return createHazardPattern({
    ...pattern,
    runLength:
      pictureShift === null ? pattern.runLength * stretch : pattern.runLength + pictureShift,
    entries: pattern.entries.map((entry) => {
      const shift = shifts.get(entry.id) ?? 0;
      const { hitbox } = entry;
      return {
        ...entry,
        behavior: stretchBehavior(entry.behavior, stretch),
        hitbox: { ...hitbox, left: hitbox.left + shift, right: hitbox.right + shift },
      };
    }),
    collectiblePaths: pattern.collectiblePaths?.map((path) =>
      path.rigid
        ? {
            ...path,
            points: path.points.map(({ runDistance, y }) => ({
              runDistance: runDistance + (pictureShift ?? 0),
              y,
            })),
          }
        : createUniformPolylineCollectiblePath({
            id: path.id,
            intent: path.intent,
            spacing: getPathSpacing(path),
            controlPoints: path.points.map(({ runDistance, y }) => ({
              runDistance: runDistance * stretch,
              y,
            })),
          }),
    ),
  });
};

type Catalog = ReadonlyArray<Readonly<HazardPattern>>;

const stretchedCatalogs = new WeakMap<Catalog, Map<number, Catalog>>();

/** Encounters widen about ten times in a run, always during a calm stretch; each result is kept. */
export const stretchEncounterCatalog = (catalog: Catalog, stretch: number): Catalog => {
  if (stretch === 1) return catalog;
  let results = stretchedCatalogs.get(catalog);
  if (!results) {
    results = new Map();
    stretchedCatalogs.set(catalog, results);
  }
  let result = results.get(stretch);
  if (!result) {
    result = Object.freeze(catalog.map((pattern) => stretchHazardPattern(pattern, stretch)));
    results.set(stretch, result);
  }
  return result;
};

const FAMILY_STRIDE = 0x9e37_79b9;

/**
 * Realizes one variant of every family for the next encounter, so a family with many variants is
 * not chosen more often than one with a single variant. Observes the PRNG state, never advances it.
 */
export const selectEncounterVariants = (
  catalog: Catalog,
  prngState: number,
  isEligible: (pattern: Readonly<HazardPattern>) => boolean = () => true,
): Catalog => {
  const families = new Map<string, Array<Readonly<HazardPattern>>>();
  for (const pattern of catalog) {
    if (!isEligible(pattern)) continue;
    const family = families.get(pattern.profile.varietyFamilyId);
    if (family) family.push(pattern);
    else families.set(pattern.profile.varietyFamilyId, [pattern]);
  }
  let familyState = prngState;
  const selected: Array<Readonly<HazardPattern>> = [];
  for (const variants of families.values()) {
    familyState = (familyState + FAMILY_STRIDE) >>> 0;
    const { value } = stepSeededPrng(familyState);
    const variant = variants[Math.floor((value / 0x1_0000_0000) * variants.length)];
    if (variant) selected.push(variant);
  }
  return Object.freeze(selected);
};
