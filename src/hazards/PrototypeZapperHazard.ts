import type { LogicalHazard, LogicalHitbox } from '../systems/HazardCollision';
import {
  isBehavioralLogicalHazard,
  isZapperHazardBehavior,
  type ZapperHazardBehavior,
  type ZapperRotationMotion,
} from './HazardArchetype';

const PROTOTYPE_ZAPPER_BEAM_THICKNESS = 14;
export const PROTOTYPE_ZAPPER_ENDPOINT_DIAMETER = 32;
/** Width of the near-miss shell around beam and nodes. */
export const PROTOTYPE_ZAPPER_GRAZE_PADDING = 8;

export const PROTOTYPE_ZAPPER_LENGTHS = Object.freeze({
  short: 80,
  medium: 140,
  long: 200,
});

export const PROTOTYPE_ZAPPER_ROTATION_SPEEDS = Object.freeze({
  slow: 30,
  medium: 60,
  fast: 90,
});

export interface LogicalPoint {
  x: number;
  y: number;
}

export interface LogicalCircle {
  readonly center: LogicalPoint;
  radius: number;
}

export interface PrototypeZapperGeometry {
  /** Runs between the centers of the two nodes. */
  readonly beam: { readonly end: LogicalPoint; radius: number; readonly start: LogicalPoint };
  readonly endpointA: LogicalCircle;
  readonly endpointB: LogicalCircle;
}

export type PrototypeZapperHazard = LogicalHazard & {
  readonly behavior: Readonly<ZapperHazardBehavior>;
  readonly runDistance: number;
};

const degreesToRadians = (degrees: number): number => (degrees * Math.PI) / 180;
const positiveModulo = (value: number, modulus: number): number =>
  ((value % modulus) + modulus) % modulus;

export const createPrototypeZapperBehavior = (
  angleDegrees: number,
  length: number,
  rotation?: Readonly<ZapperRotationMotion>,
): Readonly<ZapperHazardBehavior> =>
  Object.freeze({
    angleDegrees,
    archetype: 'geometric',
    beamThickness: PROTOTYPE_ZAPPER_BEAM_THICKNESS,
    endpointDiameter: PROTOTYPE_ZAPPER_ENDPOINT_DIAMETER,
    kind: 'zapper',
    length,
    ...(rotation ? { rotation: Object.freeze({ ...rotation }) } : {}),
  });

export const resolvePrototypeZapperAngleDegrees = (
  behavior: Readonly<ZapperHazardBehavior>,
  simulationSeconds: number,
): number => {
  const rotation = behavior.rotation;
  if (!rotation) {
    return behavior.angleDegrees;
  }

  const direction = rotation.direction === 'clockwise' ? 1 : -1;
  return positiveModulo(
    behavior.angleDegrees + direction * rotation.speedDegreesPerSecond * simulationSeconds,
    360,
  );
};

export const createPrototypeZapperGeometry = (): PrototypeZapperGeometry => {
  const start: LogicalPoint = { x: 0, y: 0 };
  const end: LogicalPoint = { x: 0, y: 0 };
  return {
    beam: { end, radius: 0, start },
    endpointA: { center: start, radius: 0 },
    endpointB: { center: end, radius: 0 },
  };
};

const writeGeometryAround = (
  geometry: PrototypeZapperGeometry,
  centerX: number,
  centerY: number,
  behavior: Readonly<ZapperHazardBehavior>,
  simulationSeconds: number,
): PrototypeZapperGeometry => {
  const { beam, endpointA, endpointB } = geometry;
  const radians = degreesToRadians(resolvePrototypeZapperAngleDegrees(behavior, simulationSeconds));
  const halfLength = behavior.length / 2;
  const dx = Math.cos(radians) * halfLength;
  const dy = Math.sin(radians) * halfLength;
  beam.start.x = centerX - dx;
  beam.start.y = centerY - dy;
  beam.end.x = centerX + dx;
  beam.end.y = centerY + dy;
  beam.radius = behavior.beamThickness / 2;
  endpointA.radius = behavior.endpointDiameter / 2;
  endpointB.radius = endpointA.radius;
  return geometry;
};

/** Creates the authored scheduling box around one Zapper. Rotating Zappers reserve their full sweep. */
export const createPrototypeZapperHitbox = (
  centerX: number,
  centerY: number,
  behavior: Readonly<ZapperHazardBehavior>,
): Readonly<LogicalHitbox> => {
  if (behavior.rotation) {
    const radius = behavior.length / 2 + behavior.endpointDiameter / 2;
    return Object.freeze({
      left: centerX - radius,
      right: centerX + radius,
      top: centerY - radius,
      bottom: centerY + radius,
    });
  }

  const { beam, endpointA } = writeGeometryAround(
    createPrototypeZapperGeometry(),
    centerX,
    centerY,
    behavior,
    0,
  );
  return Object.freeze({
    left: Math.min(beam.start.x, beam.end.x) - endpointA.radius,
    right: Math.max(beam.start.x, beam.end.x) + endpointA.radius,
    top: Math.min(beam.start.y, beam.end.y) - endpointA.radius,
    bottom: Math.max(beam.start.y, beam.end.y) + endpointA.radius,
  });
};

export const isPrototypeZapperHazard = (
  hazard: Readonly<LogicalHazard>,
): hazard is Readonly<PrototypeZapperHazard> =>
  isBehavioralLogicalHazard(hazard) && isZapperHazardBehavior(hazard.behavior);

/** Writes the pose at one simulation time into caller-owned geometry, for dense collision sampling. */
export const writePrototypeZapperGeometry = (
  geometry: PrototypeZapperGeometry,
  { behavior, hitbox }: Readonly<PrototypeZapperHazard>,
  simulationSeconds: number,
): PrototypeZapperGeometry =>
  writeGeometryAround(
    geometry,
    (hitbox.left + hitbox.right) / 2,
    (hitbox.top + hitbox.bottom) / 2,
    behavior,
    simulationSeconds,
  );

/**
 * Resolves beam and node primitives from the immutable authored hitbox center. Collision, Graze,
 * Director HB, and presentation pass the same authoritative simulation time so rotating geometry
 * cannot drift between systems.
 */
export const resolvePrototypeZapperGeometry = (
  hazard: Readonly<LogicalHazard>,
  simulationSeconds: number,
): Readonly<PrototypeZapperGeometry> | null =>
  isPrototypeZapperHazard(hazard)
    ? writePrototypeZapperGeometry(createPrototypeZapperGeometry(), hazard, simulationSeconds)
    : null;

const pointToHitboxDistanceSquared = (
  point: Readonly<LogicalPoint>,
  hitbox: Readonly<LogicalHitbox>,
): number => {
  const nearestX = Math.max(hitbox.left, Math.min(hitbox.right, point.x));
  const nearestY = Math.max(hitbox.top, Math.min(hitbox.bottom, point.y));
  const dx = point.x - nearestX;
  const dy = point.y - nearestY;
  return dx * dx + dy * dy;
};

const pointToSegmentDistanceSquared = (
  pointX: number,
  pointY: number,
  start: Readonly<LogicalPoint>,
  end: Readonly<LogicalPoint>,
): number => {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const projection = Math.max(
    0,
    Math.min(1, ((pointX - start.x) * dx + (pointY - start.y) * dy) / (dx * dx + dy * dy)),
  );
  const px = pointX - (start.x + projection * dx);
  const py = pointY - (start.y + projection * dy);
  return px * px + py * py;
};

/** Separating-axis test: box and segment overlap on both axes and across the segment. */
const segmentIntersectsHitbox = (
  start: Readonly<LogicalPoint>,
  end: Readonly<LogicalPoint>,
  { bottom, left, right, top }: Readonly<LogicalHitbox>,
): boolean => {
  if (
    Math.max(start.x, end.x) < left ||
    Math.min(start.x, end.x) > right ||
    Math.max(start.y, end.y) < top ||
    Math.min(start.y, end.y) > bottom
  ) {
    return false;
  }
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const centerOffset = dx * ((top + bottom) / 2 - start.y) - dy * ((left + right) / 2 - start.x);
  return (
    Math.abs(centerOffset) <=
    (Math.abs(dx) * (bottom - top)) / 2 + (Math.abs(dy) * (right - left)) / 2
  );
};

/**
 * Exact instantaneous AABB-vs-capsule/circle union test for one Zapper pose, optionally with a shell
 * around it. The nodes are thicker than the beam, so they also cover its two round ends.
 */
export const doesHitboxOverlapPrototypeZapper = (
  hitbox: Readonly<LogicalHitbox>,
  { beam: { end, radius, start }, endpointA, endpointB }: Readonly<PrototypeZapperGeometry>,
  padding = 0,
): boolean => {
  const nodeReach = (endpointA.radius + padding) ** 2;
  if (
    pointToHitboxDistanceSquared(endpointA.center, hitbox) < nodeReach ||
    pointToHitboxDistanceSquared(endpointB.center, hitbox) < nodeReach
  ) {
    return true;
  }
  const beamReach = (radius + padding) ** 2;
  return (
    segmentIntersectsHitbox(start, end, hitbox) ||
    pointToSegmentDistanceSquared(hitbox.left, hitbox.top, start, end) < beamReach ||
    pointToSegmentDistanceSquared(hitbox.right, hitbox.top, start, end) < beamReach ||
    pointToSegmentDistanceSquared(hitbox.right, hitbox.bottom, start, end) < beamReach ||
    pointToSegmentDistanceSquared(hitbox.left, hitbox.bottom, start, end) < beamReach
  );
};
