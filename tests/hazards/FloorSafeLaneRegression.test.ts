import { describe, expect, it } from 'vitest';
import {
  PROTOTYPE_LOGICAL_FLIGHT_BOUNDS,
  PROTOTYPE_PLAYER_LOGICAL_VERTICAL_EXTENTS,
} from '../../src/game/PrototypeFlightLayout';
import { CORRIDOR_HEIGHT } from '../../src/game/Stage';
import { PROTOTYPE_PATTERN_REACHABILITY_CONTEXT } from '../../src/generation/FlightReachability';
import {
  PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS,
  validatePattern,
} from '../../src/generation/PatternValidator';
import {
  PROTOTYPE_CORRIDOR_PATTERN,
  PROTOTYPE_M4_HAZARD_PATTERN_FIXTURES,
  PROTOTYPE_TARGET_LOCK_STRIKE_PATTERN,
} from '../../src/generation/PrototypeHazardPatternFixtures';
import {
  createPrototypePlayerHitbox,
  doLogicalHitboxesOverlap,
  isPlayerCollidingWithHazard,
  PROTOTYPE_PLAYER_COLLISION_EXTENTS,
} from '../../src/systems/HazardCollision';
import type { VerticalFlightState } from '../../src/systems/VerticalFlightSimulation';

describe('Issue #177: permanent floor safe lane regression', () => {
  const corridorBottomHazard = PROTOTYPE_CORRIDOR_PATTERN.entries.find(
    (entry) => entry.id === 'corridor-bottom',
  );
  if (!corridorBottomHazard) {
    throw new Error('Expected corridor-bottom fixture in PROTOTYPE_CORRIDOR_PATTERN.');
  }

  it('eliminates the permanent floor safe lane (player at floor collides with corridor-bottom)', () => {
    const floorFlightState: VerticalFlightState = {
      positionY: PROTOTYPE_LOGICAL_FLIGHT_BOUNDS.floorY,
      velocityY: 0,
    };
    const playerHitboxAtFloor = createPrototypePlayerHitbox(
      { distance: 180 },
      floorFlightState,
      PROTOTYPE_PLAYER_COLLISION_EXTENTS,
    );

    // Player hitbox: [top: 362 - 24 = 338, bottom: 362 + 24 = 386]
    // Hazard hitbox: [top: 258, bottom: 342]
    // Overlap: player top 338 < hazard bottom 342
    expect(playerHitboxAtFloor.top).toBe(338);
    expect(playerHitboxAtFloor.bottom).toBe(386);
    expect(corridorBottomHazard.hitbox.top).toBe(258);
    expect(corridorBottomHazard.hitbox.bottom).toBe(342);

    expect(doLogicalHitboxesOverlap(playerHitboxAtFloor, corridorBottomHazard.hitbox)).toBe(true);
    expect(
      isPlayerCollidingWithHazard(
        { distance: 180 },
        floorFlightState,
        corridorBottomHazard,
        PROTOTYPE_PLAYER_COLLISION_EXTENTS,
      ),
    ).toBe(true);
  });

  it('retains the authored baseline for pattern validation, reachability and hazard templates', () => {
    // 1. Authored baseline size
    expect(CORRIDOR_HEIGHT).toBe(390);

    // 2. Flight bounds and vertical extents
    expect(PROTOTYPE_LOGICAL_FLIGHT_BOUNDS.ceilingY).toBe(28);
    expect(PROTOTYPE_LOGICAL_FLIGHT_BOUNDS.floorY).toBe(362);
    expect(PROTOTYPE_PLAYER_LOGICAL_VERTICAL_EXTENTS.top).toBe(28);
    expect(PROTOTYPE_PLAYER_LOGICAL_VERTICAL_EXTENTS.bottom).toBe(28);

    // 3. Collision extents
    expect(PROTOTYPE_PLAYER_COLLISION_EXTENTS.top).toBe(24);
    expect(PROTOTYPE_PLAYER_COLLISION_EXTENTS.bottom).toBe(24);

    // 4. Center coordinates parity
    const flightBoundsCenter =
      (PROTOTYPE_LOGICAL_FLIGHT_BOUNDS.ceilingY + PROTOTYPE_LOGICAL_FLIGHT_BOUNDS.floorY) / 2;
    const playableCorridorCenter =
      (PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS.playableTop +
        PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS.playableBottom) /
      2;
    const arenaCenter = CORRIDOR_HEIGHT / 2;

    expect(flightBoundsCenter).toBe(195);
    expect(playableCorridorCenter).toBe(195);
    expect(arenaCenter).toBe(195);
    expect(PROTOTYPE_PATTERN_REACHABILITY_CONTEXT.flightState.positionY).toBe(195);

    // 5. Symmetric 4px overlap at ceiling and floor boundaries
    // Ceiling: player center 28, collision extents 24 -> [4, 52]. Overlaps top playable boundary 48 by 4px.
    const playerAtCeilingHitboxBottom =
      PROTOTYPE_LOGICAL_FLIGHT_BOUNDS.ceilingY + PROTOTYPE_PLAYER_COLLISION_EXTENTS.top;
    const ceilingOverlap =
      playerAtCeilingHitboxBottom - PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS.playableTop;
    expect(ceilingOverlap).toBe(4);

    // Floor: player center 362, collision extents 24 -> [338, 386]. Overlaps bottom playable boundary 342 by 4px.
    const playerAtFloorHitboxTop =
      PROTOTYPE_LOGICAL_FLIGHT_BOUNDS.floorY - PROTOTYPE_PLAYER_COLLISION_EXTENTS.bottom;
    const floorOverlap =
      PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS.playableBottom - playerAtFloorHitboxTop;
    expect(floorOverlap).toBe(4);

    // 6. Reachability corridor bounds alignment
    const reachableCeilingY =
      PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS.playableTop +
      PROTOTYPE_PATTERN_REACHABILITY_CONTEXT.playerExtents.top;
    const reachableFloorY =
      PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS.playableBottom -
      PROTOTYPE_PATTERN_REACHABILITY_CONTEXT.playerExtents.bottom;
    expect(reachableCeilingY).toBe(72);
    expect(reachableFloorY).toBe(318);
    expect((reachableCeilingY + reachableFloorY) / 2).toBe(195);

    // In target-lock-strike: minimumTargetY matches reachability ceiling
    const targetLockBehavior = PROTOTYPE_TARGET_LOCK_STRIKE_PATTERN.entries[0]?.behavior;
    if (targetLockBehavior && 'minimumTargetY' in targetLockBehavior) {
      expect(targetLockBehavior.minimumTargetY).toBe(72);
    }

    // 7. Authored hazard templates stay within [0, 390] and pass validation with 0 issues
    for (const pattern of PROTOTYPE_M4_HAZARD_PATTERN_FIXTURES) {
      for (const entry of pattern.entries) {
        expect(entry.hitbox.top).toBeGreaterThanOrEqual(0);
        expect(entry.hitbox.bottom).toBeLessThanOrEqual(CORRIDOR_HEIGHT);
        expect(entry.hitbox.top).toBeLessThan(entry.hitbox.bottom);
        expect(entry.hitbox.left).toBeLessThan(entry.hitbox.right);
      }

      const validationResult = validatePattern(
        pattern,
        PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS,
        PROTOTYPE_PATTERN_REACHABILITY_CONTEXT,
      );
      expect(validationResult.valid).toBe(true);
      expect(validationResult.issues).toHaveLength(0);
    }
  });

  it('ensures all bottom-blocking catalog fixtures cannot be bypassed by resting at floor', () => {
    const floorFlightState: VerticalFlightState = {
      positionY: PROTOTYPE_LOGICAL_FLIGHT_BOUNDS.floorY,
      velocityY: 0,
    };

    for (const pattern of PROTOTYPE_M4_HAZARD_PATTERN_FIXTURES) {
      for (const entry of pattern.entries) {
        if (entry.hitbox.bottom >= 338) {
          // Any entry authored to reach the floor zone must overlap with player at floor
          const overlap = doLogicalHitboxesOverlap(
            createPrototypePlayerHitbox(
              { distance: entry.hitbox.left + 20 },
              floorFlightState,
              PROTOTYPE_PLAYER_COLLISION_EXTENTS,
            ),
            entry.hitbox,
          );
          expect(overlap).toBe(true);
        }
      }
    }
  });
});
