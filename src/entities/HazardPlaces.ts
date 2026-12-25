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
  getTimedLaserLifecycle,
  type TelegraphedHazardSimulationState,
} from '../hazards/TelegraphedHazardSimulation';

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
  readonly height: number;
  readonly projection: Readonly<PrototypeVerticalProjection>;
  readonly runDistance: number;
  readonly simulationSeconds: number;
  readonly width: number;
}

/** Where warning signs and beam emitters sit, measured from the screen edge. */
const EDGE_INSET = 34;
const OFFSCREEN_MARGIN = 40;
/** Drawn size of each hazard compared with its forgiving hitbox. */
const DRAWN = { beam: 1.6, mine: 1.7, missile: 1.35, zapper: 1.5 } as const;
/** Emitters at both ends of a beam. */
const EMITTER_RADIUS = 30;

/** Where the player sees `hazard` at this moment; warning signs have no radius. */
const getVisibleSpan = (
  hazard: Readonly<LogicalHazardSpawnInstance>,
  telegraphed: Readonly<TelegraphedHazardSimulationState>,
  { courierX, height, projection, runDistance, simulationSeconds, width }: Readonly<HazardStage>,
): Readonly<HazardSpan> | null => {
  const toScreen = (distance: number, y: number): ScreenPoint => ({
    x: courierX + distance - runDistance,
    y: projectLogicalYToScreen(y, projection),
  });
  const { behavior, hitbox } = hazard;
  if (isLaserHazardBehavior(behavior)) {
    const laser = getTimedLaserLifecycle(telegraphed, hazard);
    // Nothing of it is drawn before its emitters slide in and after they are gone.
    if (!laser || laser.complete || laser.phase === 'off') return null;
    const { x, y } = toScreen((hitbox.left + hitbox.right) / 2, (hitbox.top + hitbox.bottom) / 2);
    const radius = Math.max(EMITTER_RADIUS, (behavior.lethalThickness / 2) * DRAWN.beam);
    const half = (behavior.finiteLength ?? 0) / 2;
    const screen = behavior.span === 'screen';
    if (behavior.orientation === 'horizontal') {
      const ends = screen ? [EDGE_INSET, width - EDGE_INSET] : [x - half, x + half];
      return { from: { x: ends[0] ?? 0, y }, radius, to: { x: ends[1] ?? 0, y } };
    }
    const across = screen ? width * (behavior.screenPositionRatio ?? 0.5) : x;
    const ends = screen ? [EDGE_INSET, height - EDGE_INSET] : [y - half, y + half];
    return { from: { x: across, y: ends[0] ?? 0 }, radius, to: { x: across, y: ends[1] ?? 0 } };
  }
  if (isTargetLockStrikeHazardBehavior(behavior)) {
    const lifecycle = getTelegraphedHazardLifecycle(telegraphed, hazard);
    if (!lifecycle || lifecycle.phase === 'expired') return null;
    const target = lifecycle.lockedTarget ?? lifecycle.latestObservedTarget;
    if (lifecycle.phase !== 'active') {
      const sign = {
        x: behavior.missile?.launchSide === 'left' ? EDGE_INSET : width - EDGE_INSET,
        y: projectLogicalYToScreen(target.positionY, projection),
      };
      return { from: sign, radius: 0, to: sign };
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
    const y = (top + bottom) / 2;
    return {
      from: toScreen(left, y),
      radius: ((bottom - top) / 2) * DRAWN.missile * projection.scaleY,
      to: toScreen(right, y),
    };
  }
  if (isPrototypeZapperHazard(hazard)) {
    const geometry = resolvePrototypeZapperGeometry(hazard, simulationSeconds);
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
