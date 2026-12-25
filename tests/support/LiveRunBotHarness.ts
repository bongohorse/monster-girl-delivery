import {
  type FlightTuningValues,
  PROTOTYPE_FLIGHT_TUNING_DEFAULTS,
} from '../../src/config/FlightTuningConfig';
import { PROTOTYPE_RUN_MOTION_DEFAULTS } from '../../src/config/RunMotionConfig';
import {
  getPrototypePlayerX,
  PROTOTYPE_LOGICAL_FLIGHT_BOUNDS,
} from '../../src/game/PrototypeFlightLayout';
import { createFirstDeliveryRoute } from '../../src/generation/FirstDeliveryRoute';
import { PROTOTYPE_PATTERN_REACHABILITY_CONTEXT } from '../../src/generation/FlightReachability';
import {
  type LogicalCollectibleSpawnInstance,
  reconcileGeneratedCollectibles,
} from '../../src/generation/GeneratedCollectibles';
import {
  advanceGeneratedHazardStream,
  createGeneratedHazardStream,
  type GeneratedHazardStreamContext,
  planGeneratedHazardMotion,
  removeStreamHazards,
} from '../../src/generation/GeneratedHazardStream';
import { PROTOTYPE_LIVE_ENCOUNTER_POLICY_CONFIG } from '../../src/generation/LiveEncounterPolicy';
import { LIVE_PROTECTED_INTERVALS } from '../../src/generation/LiveProtectedIntervals';
import { PROTOTYPE_M6_TRIAL_HAZARD_PATTERN_CATALOG } from '../../src/generation/M6MoltenSpikeTrial';
import {
  getLogicalHazardSpawnIdentity,
  type LogicalHazardSpawnInstance,
} from '../../src/generation/PatternSpawnScheduler';
import { PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS } from '../../src/generation/PatternValidator';
import {
  getHazardSweptHitbox,
  isLaserHazardBehavior,
  isTargetLockStrikeHazardBehavior,
  isTelegraphedHazardBehavior,
} from '../../src/hazards/HazardArchetype';
import {
  createTelegraphedHazardSimulationState,
  getCollisionHazardsForTelegraphedSimulation,
  getTelegraphedHazardLifecycle,
  getTimedLaserLifecycle,
  stepTelegraphedHazardSimulation,
  type TelegraphedHazardSimulationState,
} from '../../src/hazards/TelegraphedHazardSimulation';
import {
  createTimedZapperSimulationState,
  getCollisionHazardsForTimedZapperSimulation,
  stepTimedZapperSimulation,
} from '../../src/hazards/TimedZapperSimulation';
import { countCollectedCoins } from '../../src/systems/CoinBurst';
import {
  blastHazardStream,
  hasDragonBlasted,
  isDestroyedByDragonBlast,
  keepCoinsBeforeNextEncounter,
} from '../../src/systems/DragonBlast';
import { resolveFlightControl } from '../../src/systems/DragonBreath';
import { splitMotionAtLantern } from '../../src/systems/DragonMount';
import {
  type LogicalHitbox,
  PROTOTYPE_PLAYER_COLLISION_EXTENTS,
} from '../../src/systems/HazardCollision';
import type { ParcelDeliveryRoute } from '../../src/systems/ParcelDelivery';
import { mergePiggyBankCoins } from '../../src/systems/PiggyBank';
import { PROTOTYPE_COIN_MAGNET_REACH } from '../../src/systems/PrototypeCollectibles';
import {
  createPrototypeRunState,
  type PrototypeRunState,
  stepPrototypeRun,
} from '../../src/systems/PrototypeRunSimulation';
import { stepRunMotion } from '../../src/systems/RunMotionSimulation';
import {
  stepVerticalFlight,
  type VerticalFlightBounds,
} from '../../src/systems/VerticalFlightSimulation';

export interface BotView {
  readonly bounds: Readonly<VerticalFlightBounds>;
  readonly collectibles: ReadonlyArray<Readonly<LogicalCollectibleSpawnInstance>>;
  readonly deliveryRoute: Readonly<ParcelDeliveryRoute>;
  readonly elapsedSeconds: number;
  readonly flightTuning: Readonly<FlightTuningValues>;
  /** Lethal geometry the player can already see, including lanes whose telegraph is showing. */
  readonly hazards: ReadonlyArray<Readonly<LogicalHazardSpawnInstance>>;
  readonly scrollSpeed: number;
  readonly state: Readonly<PrototypeRunState>;
  readonly telegraphed: Readonly<TelegraphedHazardSimulationState>;
  /** Screen distance between the courier and the edge a missile enters from. */
  readonly viewAhead: number;
}

/** Whether the player wants to climb; the harness turns that into a held or lifted finger. */
export type BotPolicy = (view: Readonly<BotView>) => boolean;

export interface BotRunReport {
  readonly deliveries: number;
  readonly died: boolean;
  readonly distance: number;
  /** Hazards that reached the player or burned in front of her. */
  readonly encounterCount: number;
  /** Accepted encounters by pattern, including those still ahead of the player. */
  readonly encounters: Readonly<Record<string, number>>;
  readonly grazes: number;
  /**
   * Longest wait for something to happen, including the opening: a hazard that reaches the player or
   * burns in front of her, a dragon that comes or goes, a piggy bank that bursts.
   */
  readonly longestQuietSeconds: number;
  readonly pickups: number;
  /** Coins collected from the insides of broken piggy banks. */
  readonly jackpotCoins: number;
  readonly seconds: number;
}

const FRAME_SECONDS = 1 / 60;
const createBotViewport = (width: number, height: number) =>
  Object.freeze({
    width,
    height,
    safeArea: Object.freeze({ top: 0, right: 0, bottom: 0, left: 0 }),
  });
/** Stage of a current phone in landscape and of a tablet, in logical units. */
export const PHONE_VIEWPORT = createBotViewport(1_040, 480);
export const TABLET_VIEWPORT = createBotViewport(1_000, 750);

/** Never touches the screen: the run must not reward this. */
export const idleBot: BotPolicy = () => false;
/** Holds the screen for the whole run and rides the ceiling. */
export const ceilingBot: BotPolicy = () => true;
/** Parks in the middle and ignores everything that is coming. */
export const hoverBot: BotPolicy = ({ bounds, state }) =>
  state.flight.positionY > (bounds.ceilingY + bounds.floorY) / 2;

const PLANNING_SECONDS = 1.3;
const PLANNING_STEP_SECONDS = 1 / 30;
const LANE_COUNT = 9;

/** Lanes a careful player currently treats as dangerous, from what the telegraph already shows. */
const readThreats = ({
  hazards,
  scrollSpeed,
  state,
  telegraphed,
  viewAhead,
}: Readonly<BotView>): ReadonlyArray<Readonly<LogicalHitbox>> =>
  hazards.flatMap((hazard): Readonly<LogicalHitbox>[] => {
    if (isLaserHazardBehavior(hazard.behavior)) {
      const laser = getTimedLaserLifecycle(telegraphed, hazard);
      if (!laser || !['telegraph', 'charge', 'on'].includes(laser.phase)) return [];
      const { chargeSeconds, onSeconds, telegraphSeconds } = hazard.behavior.lifecycle;
      // The lane is free until the beam fires, so there is still time to leave it.
      const fires =
        (laser.phase === 'telegraph' ? telegraphSeconds + chargeSeconds : 0) +
        (laser.phase === 'charge' ? chargeSeconds : 0) -
        laser.elapsedPhaseSeconds;
      const from = state.motion.distance + Math.max(0, fires - 0.1) * scrollSpeed;
      return [
        {
          left: from,
          right: from + (onSeconds + 0.1) * scrollSpeed,
          top: hazard.hitbox.top,
          bottom: hazard.hitbox.bottom,
        },
      ];
    }
    if (isTargetLockStrikeHazardBehavior(hazard.behavior)) {
      const lifecycle = getTelegraphedHazardLifecycle(telegraphed, hazard);
      const target = lifecycle?.lockedTarget;
      const { lifecycle: timing, missile } = hazard.behavior;
      if (!target || !missile || lifecycle.phase === 'expired') return [];
      const halfHeight = hazard.behavior.strikeHeight / 2;
      // Where the run will be when the incoming missile crosses the courier.
      const flightSeconds = (viewAhead + missile.offscreenPadding) / missile.travelSpeed;
      const arrivalSeconds =
        lifecycle.phase === 'lock'
          ? timing.durations.lockSeconds - lifecycle.elapsedPhaseSeconds + flightSeconds
          : flightSeconds - lifecycle.elapsedPhaseSeconds;
      const arrival = state.motion.distance + arrivalSeconds * scrollSpeed;
      return [
        {
          left: arrival - 0.06 * scrollSpeed,
          right: arrival + 0.15 * scrollSpeed,
          top: target.positionY - halfHeight,
          bottom: target.positionY + halfHeight,
        },
      ];
    }
    return [getHazardSweptHitbox(hazard)];
  });

/** What separates a thumb on a phone from a planner that acts at once and hits every lane. */
export interface BotLimits {
  /** Largest miss of the lane it steers toward, in logical units. */
  readonly aimError: number;
  /** Time between two decisions, and between seeing something and acting on it. */
  readonly decisionSeconds: number;
  readonly reactionSeconds: number;
}

const ATTENTIVE_LIMITS: Readonly<BotLimits> = {
  aimError: 0,
  decisionSeconds: 0.12,
  reactionSeconds: 0,
};
/** Somebody who plays well, but with ordinary eyes and hands. */
export const HUMAN_LIMITS: Readonly<BotLimits> = {
  aimError: 18,
  decisionSeconds: 0.2,
  reactionSeconds: 0.32,
};

/**
 * Attentive: it re-plans several times per second, only steers toward a lane, and sees nothing the
 * screen does not show. It is evidence for solvability, not a perfect player.
 */
export const createSkilledBot = (skillSeed: number, limits = ATTENTIVE_LIMITS): BotPolicy => {
  let noise = skillSeed * 48_271 + 11;
  const random = (): number => {
    noise = (noise * 48_271) % 2_147_483_647;
    return noise / 2_147_483_647;
  };
  let nextDecisionSeconds = 0;
  let targetY = 195;
  let decided = { fromSeconds: 0, targetY };
  const holdFor = (positionY: number, velocityY: number, target: number): boolean =>
    positionY + velocityY * 0.13 > target;

  return (view) => {
    const {
      bounds,
      collectibles,
      deliveryRoute,
      elapsedSeconds,
      flightTuning,
      scrollSpeed,
      state,
    } = view;
    if (elapsedSeconds >= decided.fromSeconds) targetY = decided.targetY;
    if (elapsedSeconds >= nextDecisionSeconds && targetY === decided.targetY) {
      nextDecisionSeconds = elapsedSeconds + limits.decisionSeconds * (1 + random());
      const visibleUntil = state.motion.distance + view.viewAhead;
      const threats = readThreats(view).filter(
        ({ left, right }) => left < visibleUntil && right > state.motion.distance - 100,
      );
      const extents = PROTOTYPE_PLAYER_COLLISION_EXTENTS;
      let bestScore = Number.NEGATIVE_INFINITY;
      for (let lane = 0; lane < LANE_COUNT; lane += 1) {
        const candidate =
          bounds.ceilingY + ((bounds.floorY - bounds.ceilingY) * lane) / (LANE_COUNT - 1);
        let flight = state.flight;
        let score = -Math.abs(candidate - 195) / 400;
        // Hands do not change their mind between two equally good ways around a hazard.
        if (limits.reactionSeconds > 0) score -= Math.abs(candidate - targetY) / 100;
        for (let time = 0; time < PLANNING_SECONDS; time += PLANNING_STEP_SECONDS) {
          flight = stepVerticalFlight(
            flight,
            PLANNING_STEP_SECONDS,
            holdFor(
              flight.positionY,
              flight.velocityY,
              // It knows its own delay and plans with it.
              time < limits.reactionSeconds ? targetY : candidate,
            ),
            flightTuning,
            bounds,
          );
          const distance = state.motion.distance + scrollSpeed * (time + PLANNING_STEP_SECONDS);
          const margin = 10 + limits.aimError;
          const blocked = threats.some(
            (threat) =>
              threat.right > distance - extents.left &&
              threat.left < distance + extents.right &&
              threat.bottom > flight.positionY - extents.top - margin &&
              threat.top < flight.positionY + extents.bottom + margin,
          );
          if (blocked) {
            score -= 100 * (1 + PLANNING_SECONDS - time);
            break;
          }
          for (const coin of collectibles) {
            if (
              Math.abs(coin.runDistance - distance) < 14 &&
              Math.abs(coin.y - flight.positionY) < 30
            )
              score += 0.35;
          }
          const stop =
            state.delivery?.phase === 'carrying' ? deliveryRoute.recipient : deliveryRoute.pickup;
          if (
            Math.abs(stop.runDistance - distance) < 20 &&
            Math.abs(stop.y - flight.positionY) < 36
          )
            score += 4;
        }
        if (score > bestScore) {
          bestScore = score;
          decided = {
            fromSeconds: elapsedSeconds + limits.reactionSeconds,
            targetY: candidate,
          };
        }
      }
      decided.targetY += (random() * 2 - 1) * limits.aimError;
      if (limits.reactionSeconds === 0) targetY = decided.targetY;
    }
    return holdFor(state.flight.positionY, state.flight.velocityY, targetY);
  };
};

/**
 * Drives the same authorities as the Foundation scene without Phaser, so pacing claims are measured
 * against real admission, telegraph, collision, pickup and delivery rules.
 */
export const runLiveBot = (
  seed: number,
  policy: BotPolicy,
  maximumSeconds: number,
  viewport = PHONE_VIEWPORT,
): Readonly<BotRunReport> => {
  const bounds = PROTOTYPE_LOGICAL_FLIGHT_BOUNDS;
  const playerScreenX = getPrototypePlayerX(viewport);
  const context: GeneratedHazardStreamContext = {
    baseFlightTuning: PROTOTYPE_FLIGHT_TUNING_DEFAULTS,
    catalog: PROTOTYPE_M6_TRIAL_HAZARD_PATTERN_CATALOG,
    constraints: PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS,
    policy: PROTOTYPE_LIVE_ENCOUNTER_POLICY_CONFIG,
    protectedIntervals: LIVE_PROTECTED_INTERVALS,
    reachability: {
      flightState: PROTOTYPE_PATTERN_REACHABILITY_CONTEXT.flightState,
      flightTuning: PROTOTYPE_FLIGHT_TUNING_DEFAULTS,
      playerExtents: PROTOTYPE_PATTERN_REACHABILITY_CONTEXT.playerExtents,
    },
  };
  let stream = createGeneratedHazardStream(seed, context, PROTOTYPE_RUN_MOTION_DEFAULTS);
  let state = createPrototypeRunState(bounds);
  let telegraphed = createTelegraphedHazardSimulationState();
  let timed = createTimedZapperSimulationState();
  let retained: ReadonlyArray<Readonly<LogicalHazardSpawnInstance>> = [];
  let collectibles: ReadonlyArray<Readonly<LogicalCollectibleSpawnInstance>> = [];
  let routeIndex = 0;
  let route = createFirstDeliveryRoute(bounds, routeIndex);
  let elapsedSeconds = 0;
  const seen = new Set<string>();
  let jackpotCoins = 0;
  const encounters: Record<string, number> = {};
  const admitted = new Set<string>();
  const events: number[] = [];
  let encounterCount = 0;

  const finish = (died: boolean): Readonly<BotRunReport> => {
    let previous = 0;
    let longestQuietSeconds = 0;
    for (const arrival of [...events, elapsedSeconds]) {
      longestQuietSeconds = Math.max(longestQuietSeconds, arrival - previous);
      previous = arrival;
    }
    return Object.freeze({
      deliveries: state.delivery?.completedCount ?? 0,
      died,
      distance: state.motion.distance,
      encounterCount,
      encounters,
      grazes: state.graze?.count ?? 0,
      longestQuietSeconds,
      pickups: state.collectibles?.collectedCount ?? 0,
      jackpotCoins,
      seconds: elapsedSeconds,
    });
  };

  while (elapsedSeconds < maximumSeconds) {
    stream = advanceGeneratedHazardStream(
      stream,
      state.motion.distance,
      context,
      PROTOTYPE_RUN_MOTION_DEFAULTS,
      0,
      false,
    );
    let active = [...stream.spawns, ...retained];
    const scrollSpeed = stream.schedulingWindow.scrollSpeed;
    const layout = {
      playerRunDistance: state.motion.distance,
      playerScreenX,
      viewportLeft: 0,
      viewportRight: viewport.width,
    };
    const riding = state.mount?.riding ?? false;
    const climbs = policy({
      bounds,
      collectibles: mergePiggyBankCoins(collectibles, state.piggyBank?.coins ?? []),
      deliveryRoute: route,
      elapsedSeconds,
      flightTuning: resolveFlightControl(
        state.mount,
        false,
        stream.policy?.flightTuning ?? PROTOTYPE_FLIGHT_TUNING_DEFAULTS,
      ).flightTuning,
      hazards: active,
      scrollSpeed,
      state,
      telegraphed,
      viewAhead: viewport.width - playerScreenX,
    });
    // On the dragon the finger does the opposite.
    const thrustHeld = riding ? !climbs : climbs;
    const plan = planGeneratedHazardMotion(
      stream,
      context,
      PROTOTYPE_RUN_MOTION_DEFAULTS,
      FRAME_SECONDS,
    );

    let plannedStream = plan.stream;
    for (const segment of splitMotionAtLantern(plan.segments, () => state, thrustHeld, bounds)) {
      const { flight, motion, mount, piggyBank } = state;
      const control = resolveFlightControl(mount, thrustHeld, segment.flightTuning);
      telegraphed = stepTelegraphedHazardSimulation(
        telegraphed,
        active,
        segment.durationSeconds,
        { positionY: flight.positionY, runDistance: motion.distance },
        (delta) => ({
          positionY: stepVerticalFlight(
            flight,
            delta,
            control.thrustHeld,
            control.flightTuning,
            bounds,
          ).positionY,
          runDistance: stepRunMotion(motion, delta, { baseScrollSpeed: segment.scrollSpeed })
            .distance,
        }),
        layout,
      );
      timed = stepTimedZapperSimulation(timed, active, segment.durationSeconds, motion.distance);
      const collisionHazards = getCollisionHazardsForTimedZapperSimulation(
        timed,
        getCollisionHazardsForTelegraphedSimulation(telegraphed, active, {
          ...layout,
          playerRunDistance: motion.distance,
          scrollSpeed: segment.scrollSpeed,
        }),
      );
      const step = stepPrototypeRun(state, segment.durationSeconds, {
        collectibles,
        deliveryRoute: route,
        coinReach: PROTOTYPE_COIN_MAGNET_REACH,
        mountsEnabled: true,
        piggyBanksEnabled: true,
        flightBounds: bounds,
        flightTuning: segment.flightTuning,
        hazards: collisionHazards,
        runMotionTuning: { baseScrollSpeed: segment.scrollSpeed },
        runSeed: seed,
        thrustHeld,
      });
      state = step.state;
      elapsedSeconds += segment.durationSeconds;
      if (step.enteredDead) return finish(true);
      const arrived = state.mount;
      if (step.burntHazards.length > 0) {
        events.push(elapsedSeconds);
        encounterCount += step.burntHazards.length;
        const burnt = new Set(
          collisionHazards
            .filter((hazard) => step.burntHazards.includes(hazard))
            .map(getLogicalHazardSpawnIdentity),
        );
        const isBurnt = (spawn: Readonly<LogicalHazardSpawnInstance>) =>
          burnt.has(getLogicalHazardSpawnIdentity(spawn));
        stream = removeStreamHazards(stream, isBurnt, null);
        plannedStream = removeStreamHazards(plannedStream, isBurnt, null);
        retained = retained.filter((spawn) => !isBurnt(spawn));
        active = [...stream.spawns, ...retained];
      }
      if (hasDragonBlasted(mount, arrived)) {
        events.push(elapsedSeconds);
        stream = blastHazardStream(stream, arrived);
        plannedStream = blastHazardStream(plannedStream, arrived);
        collectibles = keepCoinsBeforeNextEncounter(collectibles, stream);
        retained = retained.filter((spawn) => !isDestroyedByDragonBlast(arrived, spawn));
        active = [...stream.spawns, ...retained];
      }
      if (state.piggyBank?.burst && !piggyBank?.burst) events.push(elapsedSeconds);
      jackpotCoins += countCollectedCoins(piggyBank?.burst, state.piggyBank?.burst).count;
      if (state.delivery?.phase === 'delivered' || state.delivery?.phase === 'missed') {
        if (state.delivery.routeId === route.id) {
          routeIndex += 1;
          route = createFirstDeliveryRoute(bounds, routeIndex);
        }
      }
      state = { ...state, motion: { ...state.motion, distance: segment.endRunDistance } };
    }

    const previousSpawns = [...stream.spawns, ...retained];
    stream = advanceGeneratedHazardStream(
      plannedStream,
      state.motion.distance,
      context,
      PROTOTYPE_RUN_MOTION_DEFAULTS,
      0,
      true,
    );
    const current = new Set(stream.spawns.map(getLogicalHazardSpawnIdentity));
    retained = previousSpawns.filter((spawn) => {
      if (!isTelegraphedHazardBehavior(spawn.behavior)) return false;
      if (current.has(getLogicalHazardSpawnIdentity(spawn))) return false;
      const lifecycle = getTelegraphedHazardLifecycle(telegraphed, spawn);
      return lifecycle !== null && lifecycle.phase !== 'expired';
    });
    collectibles = reconcileGeneratedCollectibles(
      collectibles,
      stream.spawns,
      PROTOTYPE_M6_TRIAL_HAZARD_PATTERN_CATALOG,
      state.motion.distance,
    );

    for (const spawn of stream.spawns) {
      if (spawn.patternEntryIndex !== 0) continue;
      const identity = getLogicalHazardSpawnIdentity(spawn);
      if (admitted.has(identity)) continue;
      admitted.add(identity);
      encounters[spawn.patternId] = (encounters[spawn.patternId] ?? 0) + 1;
    }
    for (const spawn of [...stream.spawns, ...retained]) {
      const identity = getLogicalHazardSpawnIdentity(spawn);
      if (seen.has(identity)) continue;
      const reached = isTelegraphedHazardBehavior(spawn.behavior)
        ? getTelegraphedHazardLifecycle(telegraphed, spawn)?.phase === 'active'
        : spawn.hitbox.left <= state.motion.distance;
      if (reached) {
        seen.add(identity);
        encounterCount += 1;
        events.push(elapsedSeconds);
      }
    }
  }
  return finish(false);
};
