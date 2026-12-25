import { describe, expect, it } from 'vitest';
import { PROTOTYPE_RUN_MOTION_DEFAULTS } from '../../src/config/RunMotionConfig';
import { getBlastPoints } from '../../src/entities/HazardPlaces';
import { laser, missile, spike, zapper } from '../../src/generation/EncounterParts';
import { ENDLESS_ENCOUNTER_SEGMENTS } from '../../src/generation/EndlessEncounterCatalog';
import {
  createGeneratedHazardStream,
  type GeneratedHazardStreamState,
} from '../../src/generation/GeneratedHazardStream';
import type { HazardPatternEntryDefinition } from '../../src/generation/HazardPattern';
import type { LogicalHazardSpawnInstance } from '../../src/generation/PatternSpawnScheduler';
import {
  createTelegraphedHazardSimulationState,
  stepTelegraphedHazardSimulation,
} from '../../src/hazards/TelegraphedHazardSimulation';
import {
  blastHazardStream,
  hasDragonBlasted,
  isDestroyedByDragonBlast,
  PROTOTYPE_DRAGON_BLAST_REACH,
} from '../../src/systems/DragonBlast';
import {
  EMPTY_DRAGON_MOUNT_RUN_STATE,
  getDragonLanternDistance,
} from '../../src/systems/DragonMount';

const LANTERN = getDragonLanternDistance(1);
const MOUNT = {
  ...EMPTY_DRAGON_MOUNT_RUN_STATE,
  blastDistance: LANTERN,
  riding: true,
  takenLanternIndex: 1,
};

const spawnAt = (entry: HazardPatternEntryDefinition, left: number): LogicalHazardSpawnInstance =>
  ({
    ...entry,
    entryId: entry.id,
    hitbox: {
      ...entry.hitbox,
      left,
      right: left + entry.hitbox.right - entry.hitbox.left,
    },
    patternEntryIndex: 0,
    patternId: `blast-${entry.id}`,
    runDistance: left,
  }) as unknown as LogicalHazardSpawnInstance;

describe('DragonBlast', () => {
  it('goes off when the dragon comes and when it is lost, once each', () => {
    const thrown = { ...MOUNT, riding: false };
    expect(hasDragonBlasted(undefined, MOUNT)).toBe(true);
    expect(hasDragonBlasted(thrown, MOUNT)).toBe(true);
    expect(hasDragonBlasted(MOUNT, thrown)).toBe(true);
    expect(hasDragonBlasted(MOUNT, MOUNT)).toBe(false);
    expect(hasDragonBlasted(thrown, thrown)).toBe(false);
    expect(hasDragonBlasted(undefined, undefined)).toBe(false);
  });

  it('destroys everything on the screen and leaves what is still beyond it', () => {
    const isDestroyed = (entry: HazardPatternEntryDefinition, left: number) =>
      isDestroyedByDragonBlast(MOUNT, spawnAt(entry, left));
    expect(isDestroyed(spike('behind', 0, 100), LANTERN - 200)).toBe(true);
    expect(isDestroyed(spike('ahead', 0, 100), LANTERN + 700)).toBe(true);
    expect(
      isDestroyed(zapper('edge', 0, 100, 90, 140), LANTERN + PROTOTYPE_DRAGON_BLAST_REACH),
    ).toBe(true);
    expect(isDestroyed(spike('later', 0, 100), LANTERN + PROTOTYPE_DRAGON_BLAST_REACH + 1)).toBe(
      false,
    );
    // Their beams and signs are on the screen long before their place in the run is.
    expect(isDestroyed(laser('beam', 100), LANTERN + 1_600)).toBe(true);
    expect(isDestroyed(missile('rocket'), LANTERN + 1_600)).toBe(true);
  });

  it('takes hazards out of the stream without touching pacing or what follows', () => {
    const stream = createGeneratedHazardStream(
      7,
      { catalog: ENDLESS_ENCOUNTER_SEGMENTS },
      PROTOTYPE_RUN_MOTION_DEFAULTS,
    );
    const later = spawnAt(spike('later', 0, 100), LANTERN + 2_000);
    const loaded = {
      ...stream,
      spawns: [spawnAt(spike('near', 0, 100), LANTERN + 300), later],
    } as unknown as GeneratedHazardStreamState;
    const cleared = blastHazardStream(loaded, MOUNT);
    expect(cleared.spawns).toEqual([later]);
    expect({ ...cleared, spawns: [] }).toEqual({ ...loaded, spawns: [] });
  });

  it('shows an explosion where the player saw each hazard', () => {
    const spawns = [
      spawnAt(spike('mine', 0, 100), LANTERN + 276),
      spawnAt(spike('gone', 0, 100), LANTERN - 900),
      spawnAt(laser('beam', 300), LANTERN + 1_000),
      spawnAt(missile('rocket'), LANTERN + 1_200),
    ];
    const telegraphed = stepTelegraphedHazardSimulation(
      createTelegraphedHazardSimulationState(),
      spawns,
      // Long enough for the laser to slide in; before that nobody sees it.
      1,
      { positionY: 180, runDistance: LANTERN },
    );
    const points = getBlastPoints(spawns, telegraphed, {
      height: 480,
      courierX: 200,
      projection: { offsetY: 0, scaleY: 1 },
      runDistance: LANTERN,
      simulationSeconds: 3,
      width: 1_000,
    });
    expect(points).toEqual([
      { x: 500, y: 100 },
      { x: 34, y: 300 },
      { x: 500, y: 300 },
      { x: 966, y: 300 },
      { x: 966, y: 180 },
    ]);
  });
});
