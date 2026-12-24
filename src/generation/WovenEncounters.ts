import { medium, PRESSURE, STEADY, segment, short, spike, zapper } from './EncounterParts';
import type { HazardPattern, HazardPatternEntryDefinition } from './HazardPattern';
import { validatePattern } from './PatternValidator';
import { normalizeSeed, stepSeededPrng } from './SeededPrng';

type WeaveKind = 'gates' | 'mines' | 'mixed';

const VARIANTS_PER_KIND = 10;
/** Lanes the courier's center weaves through, clear of the street and the ceiling. */
const HIGHEST_LANE = 96;
const LOWEST_LANE = 294;
const START_LANE = 195;
/** From the lane to the nearest edge of a hazard: half a courier, a coin and room to err. */
const CLEARANCE = 66;
const NODE_RADIUS = 16;
const MINE_RADIUS = 24;

/**
 * Encounters built from the way through: a lane is woven first, then every hazard is put beside it.
 * The seeds are constants, so this is a fixed catalog that anyone can check, not a surprise at run time.
 */
const weave = (kind: WeaveKind, obstacles: number, seed: string): Readonly<HazardPattern> => {
  let state = normalizeSeed(seed);
  const random = (minimum: number, maximum: number): number => {
    const step = stepSeededPrng(state);
    state = step.state;
    return Math.round(minimum + (step.value / 0x1_0000_0000) * (maximum - minimum));
  };

  const entries: HazardPatternEntryDefinition[] = [];
  const route: Array<readonly [number, number]> = [[30, START_LANE]];
  let lane = START_LANE;
  let x = 130;
  for (let index = 0; index < obstacles; index += 1) {
    const reach = obstacles === 2 ? random(60, 130) : random(50, 100);
    const goesUp = lane > START_LANE ? random(0, 9) < 7 : random(0, 9) < 3;
    const nextLane = Math.max(
      HIGHEST_LANE,
      Math.min(LOWEST_LANE, lane + (goesUp ? -reach : reach)),
    );
    // A longer way up or down gets a longer run-up.
    if (index > 0) x += random(200, 240) + Math.round(Math.abs(nextLane - lane) * 1.05);
    lane = nextLane;
    // The hazard takes the larger side: that is where the courier would like to be.
    const below = lane < START_LANE;
    const outward = below ? 1 : -1;
    const isMine = kind === 'mines' || (kind === 'mixed' && index % 2 === 1);
    const id = `obstacle-${index + 1}`;
    if (isMine) {
      entries.push(spike(id, x, lane + outward * (CLEARANCE + MINE_RADIUS)));
    } else {
      const length = random(0, 9) < 5 ? short : medium;
      const tilt = random(-3, 3) * 10;
      const halfHeight = (Math.cos((tilt * Math.PI) / 180) * length) / 2 + NODE_RADIUS;
      entries.push(zapper(id, x, lane + outward * (CLEARANCE + halfHeight), 90 + tilt, length));
    }
    route.push([x - 40, lane], [x + 40, lane]);
  }
  const runLength = x + 150;
  route.push([runLength - 20, Math.round((lane + START_LANE) / 2)]);

  return segment({
    id: `woven-${kind}-${seed}`,
    family: `woven-${kind}-${obstacles}`,
    minimumTier: 0,
    pacing: obstacles === 2 ? STEADY : PRESSURE,
    pressure: obstacles === 2 ? 1 : 2,
    readability: obstacles === 2 ? 1 : 2,
    tags: ['static-barrier'],
    runLength,
    entries,
    route,
  });
};

const weaveMany = (kind: WeaveKind, obstacles: number): ReadonlyArray<Readonly<HazardPattern>> => {
  const patterns: Array<Readonly<HazardPattern>> = [];
  for (let attempt = 1; patterns.length < VARIANTS_PER_KIND && attempt <= 60; attempt += 1) {
    const pattern = weave(kind, obstacles, `${obstacles}-${attempt}`);
    if (validatePattern(pattern).valid) patterns.push(pattern);
  }
  return patterns;
};

export const WOVEN_ENCOUNTER_SEGMENTS: ReadonlyArray<Readonly<HazardPattern>> = Object.freeze([
  ...weaveMany('gates', 2),
  ...weaveMany('gates', 3),
  ...weaveMany('mines', 2),
  ...weaveMany('mines', 4),
  ...weaveMany('mixed', 2),
  ...weaveMany('mixed', 3),
]);
