import { projectLogicalYToScreen } from '../game/PrototypeFlightLayout';
import type { LogicalHazardSpawnInstance } from '../generation/PatternSpawnScheduler';
import {
  isLaserHazardBehavior,
  isTargetLockStrikeHazardBehavior,
  resolveHazardHitboxAtRunDistance,
} from '../hazards/HazardArchetype';
import {
  PROTOTYPE_MISSILE_SIGN,
  resolvePrototypeMissileTravelHitbox,
} from '../hazards/PrototypeMissileHazard';
import {
  isPrototypeZapperHazard,
  resolvePrototypeZapperGeometry,
} from '../hazards/PrototypeZapperHazard';
import type { TelegraphedHazardLifecycleState } from '../hazards/TelegraphedHazardLifecycle';
import {
  getPrototypeMissileLaunchRelativeLeft,
  getTelegraphedHazardLifecycle,
  getTimedLaserLifecycle,
  type TelegraphedHazardSimulationState,
} from '../hazards/TelegraphedHazardSimulation';
import type { LogicalHitbox } from '../systems/HazardCollision';

export interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

/** The drawn shape of a hazard, or one of its parts: everything within `radius` of a line. */
export interface HazardSpan {
  readonly from: ScreenPoint;
  readonly radius: number;
  readonly to: ScreenPoint;
}

export interface HazardStage {
  readonly courierX: number;
  readonly projection: number;
  readonly runDistance: number;
  readonly simulationSeconds: number;
  readonly width: number;
}

/** Where beam emitters sit, measured from the screen edge. */
const EMITTER_INSET = 34;
const OFFSCREEN_MARGIN = 40;
/** Drawn size of each hazard compared with its forgiving hitbox. */
const DRAWN = { mine: 1.7, missile: 1.35, zapper: 1.5 } as const;
/** Emitters at both ends of a beam, which is thinner than they are. */
const EMITTER_RADIUS = 30;

/** Where a missile is after its launch, in run distance. */
export const getFlyingMissileHitbox = (
  hazard: Readonly<LogicalHazardSpawnInstance>,
  telegraphed: Readonly<TelegraphedHazardSimulationState>,
  lifecycle: Readonly<TelegraphedHazardLifecycleState>,
  { courierX, runDistance, width }: Pick<HazardStage, 'courierX' | 'runDistance' | 'width'>,
): Readonly<LogicalHitbox> =>
  resolvePrototypeMissileTravelHitbox(
    hazard,
    lifecycle.lockedTarget ?? lifecycle.latestObservedTarget,
    lifecycle.elapsedPhaseSeconds,
    {
      playerRunDistance: runDistance,
      playerScreenX: courierX,
      viewportRight: width,
    },
    getPrototypeMissileLaunchRelativeLeft(telegraphed, hazard),
  );

/** Where the player sees `hazard` at this moment; warning signs have no radius. */
const getVisibleSpan = (
  hazard: Readonly<LogicalHazardSpawnInstance>,
  telegraphed: Readonly<TelegraphedHazardSimulationState>,
  stage: Readonly<HazardStage>,
): Readonly<HazardSpan> | null => {
  const { courierX, projection, runDistance, width } = stage;
  const toScreen = (distance: number, y: number): ScreenPoint => ({
    x: courierX + distance - runDistance,
    y: projectLogicalYToScreen(y, projection),
  });
  const { behavior, hitbox } = hazard;
  if (isLaserHazardBehavior(behavior)) {
    const laser = getTimedLaserLifecycle(telegraphed, hazard);
    // Nothing of it is drawn before its emitters slide in and after they are gone.
    if (!laser || laser.complete || laser.phase === 'off') return null;
    const y = projectLogicalYToScreen((hitbox.top + hitbox.bottom) / 2, projection);
    return {
      from: { x: EMITTER_INSET, y },
      radius: EMITTER_RADIUS,
      to: { x: width - EMITTER_INSET, y },
    };
  }
  if (isTargetLockStrikeHazardBehavior(behavior)) {
    const lifecycle = getTelegraphedHazardLifecycle(telegraphed, hazard);
    if (!lifecycle || lifecycle.phase === 'expired') return null;
    if (lifecycle.phase !== 'active') {
      const { positionY } = lifecycle.lockedTarget ?? lifecycle.latestObservedTarget;
      const sign = {
        x: width - PROTOTYPE_MISSILE_SIGN.edgeInset,
        y: projectLogicalYToScreen(positionY, projection),
      };
      return { from: sign, radius: 0, to: sign };
    }
    const { bottom, left, right, top } = getFlyingMissileHitbox(
      hazard,
      telegraphed,
      lifecycle,
      stage,
    );
    const y = (top + bottom) / 2;
    return {
      from: toScreen(left, y),
      radius: ((bottom - top) / 2) * DRAWN.missile,
      to: toScreen(right, y),
    };
  }
  if (isPrototypeZapperHazard(hazard)) {
    const geometry = resolvePrototypeZapperGeometry(hazard, stage.simulationSeconds);
    if (geometry) {
      const { center: a, radius } = geometry.endpointA;
      const { center: b } = geometry.endpointB;
      return {
        from: toScreen(a.x, a.y),
        radius: Math.max(radius, geometry.beam.radius) * DRAWN.zapper,
        to: toScreen(b.x, b.y),
      };
    }
  }
  const { bottom, left, right, top } = resolveHazardHitboxAtRunDistance(hazard, runDistance);
  const middle = toScreen((left + right) / 2, (top + bottom) / 2);
  return {
    from: middle,
    radius: (Math.max(right - left, bottom - top) / 2) * DRAWN.mine,
    to: middle,
  };
};

const isOnScreen = ({ x }: ScreenPoint, { width }: Readonly<HazardStage>): boolean =>
  x > -OFFSCREEN_MARGIN && x < width + OFFSCREEN_MARGIN;

/** Screen places of every destroyed hazard, one for each part that can burst. */
export const getBlastPoints = (
  hazards: ReadonlyArray<Readonly<LogicalHazardSpawnInstance>>,
  telegraphed: Readonly<TelegraphedHazardSimulationState>,
  stage: Readonly<HazardStage>,
): ReadonlyArray<ScreenPoint> =>
  hazards
    .flatMap((hazard): ReadonlyArray<ScreenPoint> => {
      const span = getVisibleSpan(hazard, telegraphed, stage);
      if (!span) return [];
      const { from, to } = span;
      const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
      const single = isTargetLockStrikeHazardBehavior(hazard.behavior) || from === to;
      return single ? [middle] : [from, middle, to];
    })
    .filter((point) => isOnScreen(point, stage));

/** Everything that can hurt her, as it is drawn right now. */
export const getHazardSpans = (
  hazards: ReadonlyArray<Readonly<LogicalHazardSpawnInstance>>,
  telegraphed: Readonly<TelegraphedHazardSimulationState>,
  stage: Readonly<HazardStage>,
): ReadonlyArray<Readonly<HazardSpan>> =>
  hazards
    .map((hazard) => getVisibleSpan(hazard, telegraphed, stage))
    .filter((span): span is Readonly<HazardSpan> => span !== null && span.radius > 0);
