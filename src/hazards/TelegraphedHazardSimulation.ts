import { getSecondsSinceAdmission } from '../generation/HazardApproachTiming';
import {
  getLogicalHazardSpawnIdentity,
  type LogicalHazardSpawnInstance,
} from '../generation/PatternSpawnScheduler';
import {
  isLaserHazardBehavior,
  isTargetLockStrikeHazardBehavior,
  isTelegraphedHazardBehavior,
  resolveTargetLockStrikeHitbox,
} from './HazardArchetype';
import { resolvePrototypeLaserHitbox } from './PrototypeLaserHazard';
import {
  getPrototypeMissileRelativeVelocityX,
  isPrototypeMissileBehavior,
  type PrototypeMissileBehavior,
  type PrototypeMissileHorizontalLayout,
  resolvePrototypeMissileLaunchRelativeLeft,
  resolvePrototypeMissileTrackingTarget,
  resolvePrototypeMissileTravelHitbox,
} from './PrototypeMissileHazard';
import {
  createTelegraphedHazardLifecycle,
  stepTelegraphedHazardLifecycle,
  type TelegraphedHazardLifecycleState,
  type TelegraphedHazardTarget,
  type TelegraphedHazardTargetResolver,
} from './TelegraphedHazardLifecycle';
import {
  createTimedLaserLifecycleState,
  stepTimedLaserLifecycle,
  type TimedLaserLifecycleState,
} from './TimedLaserLifecycle';
import type { LethalInterval } from './TimedPhases';

export interface TelegraphedHazardLifecycleInstance {
  /** Lethal part of the most recent simulation step. */
  readonly activeInterval: Readonly<LethalInterval> | null;
  readonly laserLifecycle: Readonly<TimedLaserLifecycleState> | null;
  readonly lifecycle: Readonly<TelegraphedHazardLifecycleState>;
  /** Immutable logical X offset from the player captured when a Missile enters Active. */
  readonly missileLaunchRelativeLeft: number | null;
  readonly spawnIdentity: string;
}

export interface TelegraphedHazardSimulationState {
  readonly instances: ReadonlyArray<Readonly<TelegraphedHazardLifecycleInstance>>;
}

export interface PrototypeMissileCollisionContext extends PrototypeMissileHorizontalLayout {
  readonly scrollSpeed: number;
}

export const createTelegraphedHazardSimulationState =
  (): Readonly<TelegraphedHazardSimulationState> => ({ instances: [] });

const findInstance = (
  { instances }: Readonly<TelegraphedHazardSimulationState>,
  spawnIdentity: string,
): Readonly<TelegraphedHazardLifecycleInstance> | undefined =>
  instances.find((instance) => instance.spawnIdentity === spawnIdentity);

const createFixedHazardTarget = (
  spawn: Readonly<LogicalHazardSpawnInstance>,
): Readonly<TelegraphedHazardTarget> =>
  Object.freeze({
    positionY: (spawn.hitbox.top + spawn.hitbox.bottom) / 2,
    runDistance: spawn.runDistance,
  });

const getObservedTarget = (
  spawn: Readonly<LogicalHazardSpawnInstance>,
  playerTarget: Readonly<TelegraphedHazardTarget>,
): Readonly<TelegraphedHazardTarget> => {
  if (!isTargetLockStrikeHazardBehavior(spawn.behavior)) {
    return createFixedHazardTarget(spawn);
  }
  const targetHitbox = resolveTargetLockStrikeHitbox(spawn, playerTarget.positionY);
  return {
    positionY: (targetHitbox.top + targetHitbox.bottom) / 2,
    runDistance: playerTarget.runDistance,
  };
};

const createLaserCompatibilityLifecycle = (
  laserLifecycle: Readonly<TimedLaserLifecycleState>,
  target: Readonly<TelegraphedHazardTarget>,
): Readonly<TelegraphedHazardLifecycleState> => {
  const phase = laserLifecycle.complete
    ? 'expired'
    : laserLifecycle.phase === 'on'
      ? 'active'
      : laserLifecycle.phase === 'charge'
        ? 'lock'
        : 'warning';
  return {
    elapsedPhaseSeconds: laserLifecycle.elapsedPhaseSeconds,
    latestObservedTarget: target,
    lockedTarget: null,
    phase,
  };
};

/**
 * Synchronizes all lifecycle-owned hazards to the generated spawn window. The M5 Laser uses its own
 * five-phase lifecycle inside this existing retention authority; Missile/pulse behavior keeps the
 * established telegraphed lifecycle. All timing advances only from normalized simulation delta.
 */
export const stepTelegraphedHazardSimulation = (
  state: Readonly<TelegraphedHazardSimulationState>,
  spawns: ReadonlyArray<Readonly<LogicalHazardSpawnInstance>>,
  elapsedSeconds: number,
  playerTarget: Readonly<TelegraphedHazardTarget>,
  resolvePlayerTargetAtDelta?: TelegraphedHazardTargetResolver,
  missileLayout?: Readonly<PrototypeMissileHorizontalLayout>,
): Readonly<TelegraphedHazardSimulationState> => {
  if (!Number.isFinite(elapsedSeconds) || elapsedSeconds < 0) {
    throw new RangeError('Telegraphed hazard elapsedSeconds must be non-negative and finite.');
  }

  const instances: Array<Readonly<TelegraphedHazardLifecycleInstance>> = [];
  let changed = false;

  for (const spawn of spawns) {
    const { behavior } = spawn;
    if (!isTelegraphedHazardBehavior(behavior)) {
      continue;
    }

    const spawnIdentity = getLogicalHazardSpawnIdentity(spawn);
    const existing = findInstance(state, spawnIdentity);
    const secondsSinceAdmission = existing
      ? 0
      : getSecondsSinceAdmission(spawn.approachTiming, playerTarget.runDistance);

    if (isLaserHazardBehavior(behavior)) {
      const { lethalInterval, state: laserLifecycle } = stepTimedLaserLifecycle(
        existing?.laserLifecycle ??
          stepTimedLaserLifecycle(
            createTimedLaserLifecycleState(),
            secondsSinceAdmission,
            behavior.lifecycle,
          ).state,
        elapsedSeconds,
        behavior.lifecycle,
      );
      if (
        existing?.laserLifecycle === laserLifecycle &&
        existing.activeInterval === lethalInterval
      ) {
        instances.push(existing);
        continue;
      }
      changed = true;
      instances.push({
        activeInterval: lethalInterval,
        laserLifecycle,
        lifecycle: createLaserCompatibilityLifecycle(
          laserLifecycle,
          createFixedHazardTarget(spawn),
        ),
        missileLaunchRelativeLeft: null,
        spawnIdentity,
      });
      continue;
    }

    const trackingOriginTarget =
      existing?.lifecycle.latestObservedTarget ?? getObservedTarget(spawn, playerTarget);
    const trackTarget = (
      target: Readonly<TelegraphedHazardTarget>,
      deltaSeconds: number,
    ): Readonly<TelegraphedHazardTarget> =>
      resolvePrototypeMissileTrackingTarget(
        spawn,
        trackingOriginTarget,
        getObservedTarget(spawn, target),
        deltaSeconds,
      );
    const { activeInterval, state: lifecycle } = stepTelegraphedHazardLifecycle(
      existing?.lifecycle ??
        stepTelegraphedHazardLifecycle(
          createTelegraphedHazardLifecycle(trackingOriginTarget),
          secondsSinceAdmission,
          behavior.lifecycle,
          () => trackingOriginTarget,
        ).state,
      elapsedSeconds,
      behavior.lifecycle,
      (deltaSeconds) =>
        resolvePlayerTargetAtDelta
          ? trackTarget(resolvePlayerTargetAtDelta(deltaSeconds), deltaSeconds)
          : trackTarget(playerTarget, elapsedSeconds),
    );
    if (existing?.lifecycle === lifecycle && existing.activeInterval === activeInterval) {
      instances.push(existing);
      continue;
    }
    changed = true;
    instances.push({
      activeInterval,
      laserLifecycle: null,
      lifecycle,
      missileLaunchRelativeLeft:
        existing?.missileLaunchRelativeLeft ??
        (lifecycle.phase === 'active' &&
        missileLayout &&
        isTargetLockStrikeHazardBehavior(behavior) &&
        isPrototypeMissileBehavior(behavior)
          ? resolvePrototypeMissileLaunchRelativeLeft(spawn.hitbox, behavior.missile, missileLayout)
          : null),
      spawnIdentity,
    });
  }

  return changed || instances.length !== state.instances.length ? { instances } : state;
};

/**
 * Returns the Missile trajectory time at the beginning of the current simulation step. A negative
 * result is intentional when Active begins partway through the step: collision extrapolates the same
 * linear path backward to t=0, then the Active interval clips lethality until the true launch time.
 */
const getMissileTrajectoryElapsedAtStepStart = (
  behavior: Readonly<PrototypeMissileBehavior>,
  lifecycle: Readonly<TelegraphedHazardLifecycleState>,
  { endSeconds, endsPhase }: Readonly<LethalInterval>,
): number =>
  (endsPhase ? behavior.lifecycle.durations.activeSeconds : lifecycle.elapsedPhaseSeconds) -
  endSeconds;

/**
 * Supplies collision with persistent hazards and only true lethal lifecycle slices.
 * TELEGRAPH/CHARGE/RECOVERY never enter the collision stream, so they cannot accidentally award
 * Graze or kill the player.
 */
export const getCollisionHazardsForTelegraphedSimulation = (
  state: Readonly<TelegraphedHazardSimulationState>,
  spawns: ReadonlyArray<Readonly<LogicalHazardSpawnInstance>>,
  missileContext?: Readonly<PrototypeMissileCollisionContext>,
): ReadonlyArray<Readonly<LogicalHazardSpawnInstance>> => {
  const collisionHazards: Array<Readonly<LogicalHazardSpawnInstance>> = [];

  for (const spawn of spawns) {
    const { behavior } = spawn;
    if (!isTelegraphedHazardBehavior(behavior)) {
      collisionHazards.push(spawn);
      continue;
    }

    const instance = findInstance(state, getLogicalHazardSpawnIdentity(spawn));
    if (!instance?.activeInterval) {
      continue;
    }

    const { activeInterval, lifecycle, missileLaunchRelativeLeft } = instance;
    let { hitbox } = spawn;
    let horizontalVelocity: number | undefined;
    if (isLaserHazardBehavior(behavior)) {
      if (!missileContext) {
        continue;
      }
      hitbox = resolvePrototypeLaserHitbox(spawn.hitbox, behavior, missileContext);
      horizontalVelocity = missileContext.scrollSpeed;
    } else if (isTargetLockStrikeHazardBehavior(behavior)) {
      const target = lifecycle.lockedTarget ?? lifecycle.latestObservedTarget;
      if (isPrototypeMissileBehavior(behavior) && missileContext) {
        hitbox = resolvePrototypeMissileTravelHitbox(
          spawn,
          target,
          getMissileTrajectoryElapsedAtStepStart(behavior, lifecycle, activeInterval),
          missileContext,
          missileLaunchRelativeLeft,
        );
        horizontalVelocity =
          missileContext.scrollSpeed + getPrototypeMissileRelativeVelocityX(behavior);
      } else {
        hitbox = resolveTargetLockStrikeHitbox(spawn, target.positionY);
      }
    }

    collisionHazards.push({
      ...spawn,
      collisionEndsAtIntervalEnd: activeInterval.endsPhase,
      collisionInterval: activeInterval,
      hitbox,
      horizontalVelocity,
    });
  }

  return collisionHazards;
};

export const getTelegraphedHazardLifecycle = (
  state: Readonly<TelegraphedHazardSimulationState>,
  spawn: Readonly<LogicalHazardSpawnInstance>,
): Readonly<TelegraphedHazardLifecycleState> | null =>
  findInstance(state, getLogicalHazardSpawnIdentity(spawn))?.lifecycle ?? null;

export const getTimedLaserLifecycle = (
  state: Readonly<TelegraphedHazardSimulationState>,
  spawn: Readonly<LogicalHazardSpawnInstance>,
): Readonly<TimedLaserLifecycleState> | null =>
  findInstance(state, getLogicalHazardSpawnIdentity(spawn))?.laserLifecycle ?? null;

export const getPrototypeMissileLaunchRelativeLeft = (
  state: Readonly<TelegraphedHazardSimulationState>,
  spawn: Readonly<LogicalHazardSpawnInstance>,
): number | null =>
  findInstance(state, getLogicalHazardSpawnIdentity(spawn))?.missileLaunchRelativeLeft ?? null;
