import { describe, expect, it } from 'vitest';
import { createHazardPattern } from '../../src/generation/HazardPattern';
import type { LogicalHazardSpawnInstance } from '../../src/generation/PatternSpawnScheduler';
import { createPrototypeLaserBehavior } from '../../src/hazards/PrototypeLaserHazard';
import {
  createTelegraphedHazardSimulationState,
  getCollisionHazardsForTelegraphedSimulation,
  getTimedLaserLifecycle,
  stepTelegraphedHazardSimulation,
} from '../../src/hazards/TelegraphedHazardSimulation';
import { stepPrototypeRun } from '../../src/systems/PrototypeRunSimulation';

const createSpawn = (): LogicalHazardSpawnInstance => {
  const pattern = createHazardPattern({
    id: 'laser-test',
    runLength: 600,
    profile: {
      minimumTierIndex: 1,
      pacingIntensities: ['medium'],
      pressureCost: 1,
      readabilityCost: 3,
      varietyFamilyId: 'laser-test',
    },
    entries: [
      {
        behavior: createPrototypeLaserBehavior(),
        id: 'laser',
        type: 'placeholder-barrier',
        hitbox: { left: 120, right: 144, top: 183, bottom: 207 },
      },
    ],
  });
  const entry = pattern.entries[0];
  if (!entry) throw new Error('Expected Laser test entry.');
  return Object.freeze({
    ...entry,
    entryId: entry.id,
    patternEntryIndex: 0,
    patternId: pattern.id,
    runDistance: entry.hitbox.left,
  });
};

const playerTarget = Object.freeze({ positionY: 100, runDistance: 0 });
const collisionContext = Object.freeze({
  playerRunDistance: 100,
  playerScreenX: 80,
  scrollSpeed: 240,
  viewportRight: 800,
});

describe('Timed Laser telegraph integration', () => {
  it('keeps OFF, TELEGRAPH and CHARGE out of collision and exposes the real phase', () => {
    const spawn = createSpawn();
    const state = stepTelegraphedHazardSimulation(
      createTelegraphedHazardSimulationState(),
      [spawn],
      2.2,
      playerTarget,
    );

    const lifecycle = getTimedLaserLifecycle(state, spawn);
    expect(lifecycle).toMatchObject({ phase: 'charge', complete: false });
    expect(lifecycle?.elapsedPhaseSeconds).toBeCloseTo(0.5, 12);
    expect(getCollisionHazardsForTelegraphedSimulation(state, [spawn], collisionContext)).toEqual(
      [],
    );
  });

  it('pins a full-width horizontal Laser to the screen and clips exact ON collision timing', () => {
    const spawn = createSpawn();
    let state = stepTelegraphedHazardSimulation(
      createTelegraphedHazardSimulationState(),
      [spawn],
      2.3,
      playerTarget,
    );
    state = stepTelegraphedHazardSimulation(state, [spawn], 0.5, playerTarget);
    const hazards = getCollisionHazardsForTelegraphedSimulation(state, [spawn], collisionContext);

    expect(hazards).toHaveLength(1);
    expect(hazards[0]?.collisionInterval?.startSeconds).toBeCloseTo(0.2, 12);
    expect(hazards[0]?.collisionInterval?.endSeconds).toBeCloseTo(0.5, 12);
    expect(hazards[0]?.horizontalVelocity).toBe(240);
    expect(hazards[0]?.hitbox).toMatchObject({ left: 20, right: 820, top: 183, bottom: 207 });
  });

  it('ends lethality at the exact ON boundary and stays safe through RECOVERY', () => {
    const spawn = createSpawn();
    let state = stepTelegraphedHazardSimulation(
      createTelegraphedHazardSimulationState(),
      [spawn],
      3.25,
      playerTarget,
    );
    expect(getTimedLaserLifecycle(state, spawn)?.phase).toBe('recovery');
    const crossingHazards = getCollisionHazardsForTelegraphedSimulation(
      state,
      [spawn],
      collisionContext,
    );
    expect(crossingHazards).toHaveLength(1);
    expect(crossingHazards[0]?.collisionInterval?.startSeconds).toBeCloseTo(2.5, 12);
    expect(crossingHazards[0]?.collisionInterval?.endSeconds).toBeCloseTo(3.2, 12);
    expect(crossingHazards[0]?.collisionEndsAtIntervalEnd).toBe(true);

    state = stepTelegraphedHazardSimulation(state, [spawn], 0.2, playerTarget);
    expect(getTimedLaserLifecycle(state, spawn)?.phase).toBe('recovery');
    expect(getCollisionHazardsForTelegraphedSimulation(state, [spawn], collisionContext)).toEqual(
      [],
    );

    state = stepTelegraphedHazardSimulation(state, [spawn], 0.15, playerTarget);
    expect(getTimedLaserLifecycle(state, spawn)).toEqual({
      complete: true,
      elapsedPhaseSeconds: 0,
      phase: 'off',
    });
  });

  it('applies boundary-step collision only inside the reported active time', () => {
    const spawn = createSpawn();
    const beamY = (spawn.hitbox.top + spawn.hitbox.bottom) / 2;
    // Falls through the beam, which she touches within 36 of its middle, in 0.024 seconds.
    const fall = (positionY: number, state: typeof charging) =>
      stepPrototypeRun(
        {
          phase: 'running',
          motion: { distance: collisionContext.playerRunDistance },
          flight: { positionY, velocityY: 3_000 },
        },
        0.04,
        {
          flightBounds: { ceilingY: -1_000, floorY: 1_000 },
          flightTuning: { gravity: 0, thrust: 0, maxFallVelocity: 3_000, maxRiseVelocity: 3_000 },
          hazards: getCollisionHazardsForTelegraphedSimulation(state, [spawn], collisionContext),
          runMotionTuning: { baseScrollSpeed: collisionContext.scrollSpeed },
          thrustHeld: false,
        },
      ).state.phase;
    const charging = stepTelegraphedHazardSimulation(
      createTelegraphedHazardSimulationState(),
      [spawn],
      2.47,
      playerTarget,
    );

    // The beam is on for the last 0.01 seconds of this step.
    const activation = stepTelegraphedHazardSimulation(charging, [spawn], 0.04, playerTarget);
    expect(fall(beamY, activation)).toBe('running');
    expect(fall(beamY - 90, activation)).toBe('dead');

    // The beam is on for the first 0.02 seconds of this step.
    const burning = stepTelegraphedHazardSimulation(activation, [spawn], 0.67, playerTarget);
    const expiry = stepTelegraphedHazardSimulation(burning, [spawn], 0.04, playerTarget);
    expect(fall(beamY, expiry)).toBe('dead');
    expect(fall(beamY - 110, expiry)).toBe('running');
  });
});
