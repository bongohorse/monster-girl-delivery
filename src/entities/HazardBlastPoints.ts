import {
  type PrototypeVerticalProjection,
  projectLogicalYToScreen,
} from '../game/PrototypeFlightLayout';
import type { LogicalHazardSpawnInstance } from '../generation/PatternSpawnScheduler';
import {
  isLaserHazardBehavior,
  isTargetLockStrikeHazardBehavior,
  resolveHazardHitboxAtRunDistance,
} from '../hazards/HazardArchetype';
import { resolvePrototypeMissileTravelHitbox } from '../hazards/PrototypeMissileHazard';
import {
  isPrototypeZapperHazard,
  resolvePrototypeZapperGeometry,
} from '../hazards/PrototypeZapperHazard';
import {
  getPrototypeMissileLaunchRelativeLeft,
  getTelegraphedHazardLifecycle,
  type TelegraphedHazardSimulationState,
} from '../hazards/TelegraphedHazardSimulation';

export interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

export interface BlastStage {
  readonly courierX: number;
  readonly projection: Readonly<PrototypeVerticalProjection>;
  readonly runDistance: number;
  readonly simulationSeconds: number;
  readonly width: number;
}

/** Where warning signs and beam emitters sit, measured from the screen edge. */
const EDGE_INSET = 34;
const OFFSCREEN_MARGIN = 40;

/** Where the player sees `hazard` at this moment, one point for each part that can burst. */
const getVisiblePoints = (
  hazard: Readonly<LogicalHazardSpawnInstance>,
  telegraphed: Readonly<TelegraphedHazardSimulationState>,
  { courierX, projection, runDistance, simulationSeconds, width }: Readonly<BlastStage>,
): ReadonlyArray<ScreenPoint> => {
  const toScreen = (distance: number, y: number): ScreenPoint => ({
    x: courierX + distance - runDistance,
    y: projectLogicalYToScreen(y, projection),
  });
  const { behavior, hitbox } = hazard;
  if (isLaserHazardBehavior(behavior)) {
    const y = projectLogicalYToScreen((hitbox.top + hitbox.bottom) / 2, projection);
    return [EDGE_INSET, width / 2, width - EDGE_INSET].map((x) => ({ x, y }));
  }
  if (isTargetLockStrikeHazardBehavior(behavior)) {
    const lifecycle = getTelegraphedHazardLifecycle(telegraphed, hazard);
    if (!lifecycle || lifecycle.phase === 'expired') return [];
    const target = lifecycle.lockedTarget ?? lifecycle.latestObservedTarget;
    if (lifecycle.phase !== 'active') {
      const y = projectLogicalYToScreen(target.positionY, projection);
      return [{ x: behavior.missile?.launchSide === 'left' ? EDGE_INSET : width - EDGE_INSET, y }];
    }
    const { bottom, left, right, top } = resolvePrototypeMissileTravelHitbox(
      hazard,
      target,
      lifecycle.elapsedPhaseSeconds,
      {
        playerRunDistance: runDistance,
        playerScreenX: courierX,
        viewportLeft: 0,
        viewportRight: width,
      },
      getPrototypeMissileLaunchRelativeLeft(telegraphed, hazard),
    );
    return [toScreen((left + right) / 2, (top + bottom) / 2)];
  }
  if (isPrototypeZapperHazard(hazard)) {
    const geometry = resolvePrototypeZapperGeometry(hazard, simulationSeconds);
    if (geometry) {
      const { x: ax, y: ay } = geometry.endpointA.center;
      const { x: bx, y: by } = geometry.endpointB.center;
      return [toScreen(ax, ay), toScreen((ax + bx) / 2, (ay + by) / 2), toScreen(bx, by)];
    }
  }
  const { bottom, left, right, top } = resolveHazardHitboxAtRunDistance(hazard, runDistance);
  return [toScreen((left + right) / 2, (top + bottom) / 2)];
};

/** Screen places of every destroyed hazard, without those that nobody could see anyway. */
export const getBlastPoints = (
  hazards: ReadonlyArray<Readonly<LogicalHazardSpawnInstance>>,
  telegraphed: Readonly<TelegraphedHazardSimulationState>,
  stage: Readonly<BlastStage>,
): ReadonlyArray<ScreenPoint> =>
  hazards
    .flatMap((hazard) => getVisiblePoints(hazard, telegraphed, stage))
    .filter(({ x }) => x > -OFFSCREEN_MARGIN && x < stage.width + OFFSCREEN_MARGIN);
