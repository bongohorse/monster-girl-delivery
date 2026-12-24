import { describe, expect, it } from 'vitest';
import { PROTOTYPE_RUN_MOTION_DEFAULTS } from '../../src/config/RunMotionConfig';
import { PROTOTYPE_DIFFICULTY_CONFIG } from '../../src/difficulty/DifficultySystem';
import {
  getEncounterStretch,
  mirrorHazardPattern,
  PROTOTYPE_ENCOUNTER_BASE_STRETCH,
  PROTOTYPE_ENCOUNTER_WIDEST_AT_SPEED,
  selectEncounterVariants,
  stretchEncounterCatalog,
} from '../../src/generation/EncounterVariants';
import { ENDLESS_ENCOUNTER_SEGMENTS } from '../../src/generation/EndlessEncounterCatalog';
import type { HazardPattern } from '../../src/generation/HazardPattern';
import { validatePattern } from '../../src/generation/PatternValidator';

const BASE_SPEED = PROTOTYPE_RUN_MOTION_DEFAULTS.baseScrollSpeed;
const stretches = PROTOTYPE_DIFFICULTY_CONFIG.tiers.map(({ scrollSpeedMultiplier }) =>
  getEncounterStretch(BASE_SPEED * scrollSpeedMultiplier),
);
const getPattern = (
  id: string,
  catalog: ReadonlyArray<Readonly<HazardPattern>> = ENDLESS_ENCOUNTER_SEGMENTS,
): Readonly<HazardPattern> => {
  const pattern = catalog.find((candidate) => candidate.id === id);
  if (!pattern) throw new Error(`Missing encounter ${id}.`);
  return pattern;
};

describe('mirrored encounters', () => {
  it.each(['endless-mine-stairs', 'endless-stairs', 'endless-drifting-mine'])(
    'turns %s upside down and back again',
    (id) => {
      const pattern = getPattern(id);
      const mirrored = mirrorHazardPattern(pattern);
      expect(mirrored.profile.varietyFamilyId).toBe(pattern.profile.varietyFamilyId);
      expect(mirrored.entries.map(({ hitbox }) => hitbox.top)).not.toEqual(
        pattern.entries.map(({ hitbox }) => hitbox.top),
      );
      expect({ ...mirrorHazardPattern(mirrored), id }).toEqual(pattern);
    },
  );
});

describe('stretched encounters', () => {
  it('opens with its base width and grows less than the speed, late in a run no more', () => {
    expect(stretches[0]).toBe(PROTOTYPE_ENCOUNTER_BASE_STRETCH);
    stretches.slice(1).forEach((stretch, index) => {
      const speed = PROTOTYPE_DIFFICULTY_CONFIG.tiers[index + 1]?.scrollSpeedMultiplier ?? 0;
      if (speed <= PROTOTYPE_ENCOUNTER_WIDEST_AT_SPEED) {
        expect(stretch).toBeGreaterThan(stretches[index] ?? 0);
      } else {
        expect(stretch).toBe(stretches[index]);
      }
      expect(stretch).toBeLessThan(PROTOTYPE_ENCOUNTER_BASE_STRETCH * speed);
    });
  });

  it('keeps every encounter fair at every speed of a run', () => {
    for (const stretch of new Set(stretches)) {
      const unfair = stretchEncounterCatalog(ENDLESS_ENCOUNTER_SEGMENTS, stretch).filter(
        (pattern) => !validatePattern(pattern).valid,
      );
      expect(unfair.map(({ id }) => id)).toEqual([]);
    }
  });

  it('widens the gaps between obstacles without changing the obstacles themselves', () => {
    const stretched = stretchEncounterCatalog(ENDLESS_ENCOUNTER_SEGMENTS, 1.5);
    const gate = getPattern('endless-stairs');
    const wide = getPattern('endless-stairs', stretched);
    const centers = ({ entries }: Readonly<HazardPattern>) =>
      entries.map(({ hitbox }) => (hitbox.left + hitbox.right) / 2);
    const [first = 0, second = 0] = centers(gate);
    const [wideFirst = 0, wideSecond = 0] = centers(wide);
    expect(wideSecond - wideFirst).toBeCloseTo((second - first) * 1.5, 6);
    expect(wide.entries.map(({ hitbox }) => hitbox.right - hitbox.left)).toEqual(
      gate.entries.map(({ hitbox }) => expect.closeTo(hitbox.right - hitbox.left, 6)),
    );

    // Mines that form one wall stay one wall.
    const wall = centers(getPattern('endless-mine-wall'));
    const wideWall = centers(getPattern('endless-mine-wall', stretched));
    wall.forEach((center, index) => {
      expect((wideWall[index] ?? 0) - (wideWall[0] ?? 0)).toBeCloseTo(center - (wall[0] ?? 0), 6);
    });
  });

  it('never distorts a coin picture', () => {
    const star = getPattern('endless-coins-star');
    const wide = getPattern(
      'endless-coins-star',
      stretchEncounterCatalog(ENDLESS_ENCOUNTER_SEGMENTS, 1.5),
    );
    const outline = ({ collectiblePaths = [] }: Readonly<HazardPattern>) => {
      const points = collectiblePaths.flatMap((path) => path.points);
      const left = Math.min(...points.map(({ runDistance }) => runDistance));
      return points.map(({ runDistance, y }) => ({
        x: expect.closeTo(runDistance - left, 6),
        y,
      }));
    };
    expect(outline(wide)).toHaveLength(outline(star).length);
    expect(wide.collectiblePaths?.flatMap(({ points }) => points.map(({ y }) => y))).toEqual(
      star.collectiblePaths?.flatMap(({ points }) => points.map(({ y }) => y)),
    );
  });
});

describe('selectEncounterVariants', () => {
  it('offers one variant per family and reaches all of them', () => {
    const families = new Set(
      ENDLESS_ENCOUNTER_SEGMENTS.map(({ profile }) => profile.varietyFamilyId),
    );
    const seen = new Set<string>();
    for (let state = 1; state < 400; state += 1) {
      const variants = selectEncounterVariants(ENDLESS_ENCOUNTER_SEGMENTS, state * 7_919);
      expect(variants).toHaveLength(families.size);
      for (const { id } of variants) seen.add(id);
    }
    expect(seen.size).toBe(ENDLESS_ENCOUNTER_SEGMENTS.length);
    expect(selectEncounterVariants(ENDLESS_ENCOUNTER_SEGMENTS, 42)).toEqual(
      selectEncounterVariants(ENDLESS_ENCOUNTER_SEGMENTS, 42),
    );
  });
});
