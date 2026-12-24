import { describe, expect, it } from 'vitest';
import { readHazardSoundscape, SILENT_SOUNDSCAPE } from '../../src/audio/HazardSoundscape';
import type { LogicalHazardSpawnInstance } from '../../src/generation/PatternSpawnScheduler';
import { createPrototypeLaserBehavior } from '../../src/hazards/PrototypeLaserHazard';
import {
  createPrototypeZapperBehavior,
  createPrototypeZapperHitbox,
  PROTOTYPE_ZAPPER_LENGTHS,
} from '../../src/hazards/PrototypeZapperHazard';
import {
  createTelegraphedHazardSimulationState,
  stepTelegraphedHazardSimulation,
} from '../../src/hazards/TelegraphedHazardSimulation';

const EMPTY = createTelegraphedHazardSimulationState();

const createSpawn = (
  behavior: LogicalHazardSpawnInstance['behavior'],
  hitbox: LogicalHazardSpawnInstance['hitbox'],
): Readonly<LogicalHazardSpawnInstance> => ({
  behavior,
  entryId: 'entry',
  hitbox,
  patternEntryIndex: 0,
  patternId: 'soundscape',
  runDistance: hitbox.left,
  type: 'placeholder-barrier',
});

describe('hazard soundscape', () => {
  it('is silent without hazards', () => {
    expect(readHazardSoundscape([], EMPTY, 0, 200, 0)).toEqual(SILENT_SOUNDSCAPE);
  });

  it('hums louder the closer a zapper comes', () => {
    const behavior = createPrototypeZapperBehavior(90, PROTOTYPE_ZAPPER_LENGTHS.medium);
    const zapper = createSpawn(behavior, createPrototypeZapperHitbox(1_000, 200, behavior));
    const levels = [500, 850, 950].map(
      (distance) => readHazardSoundscape([zapper], EMPTY, distance, 200, 0).humLevel,
    );
    expect(levels[0]).toBe(0);
    expect(levels[1]).toBeGreaterThan(0);
    expect(levels[2]).toBeGreaterThan(levels[1] ?? 1);
    expect(levels[2]).toBeLessThanOrEqual(1);
  });

  it('counts one charge and one beam per laser cycle', () => {
    const laser = createSpawn(createPrototypeLaserBehavior('horizontal', 'screen'), {
      left: 300,
      right: 364,
      top: 183,
      bottom: 207,
    });
    const target = { positionY: 200, runDistance: 0 };
    let state = stepTelegraphedHazardSimulation(EMPTY, [laser], 0, target);
    let previous = SILENT_SOUNDSCAPE;
    let beams = 0;
    let charges = 0;
    for (let step = 0; step < 300; step += 1) {
      state = stepTelegraphedHazardSimulation(state, [laser], 1 / 60, target);
      const next = readHazardSoundscape([laser], state, 0, 200, step / 60);
      if (next.beams > previous.beams) beams += 1;
      if (next.charges > previous.charges) charges += 1;
      previous = next;
    }
    expect({ beams, charges }).toEqual({ beams: 1, charges: 1 });
  });
});
