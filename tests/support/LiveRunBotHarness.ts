import { PROTOTYPE_FLIGHT_TUNING_DEFAULTS } from '../../src/config/FlightTuningConfig';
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
import {
  type LogicalHitbox,
  PROTOTYPE_PLAYER_COLLISION_EXTENTS,
} from '../../src/systems/HazardCollision';
import type { ParcelDeliveryRoute } from '../../src/systems/ParcelDelivery';
import {
  mergePiggyBankCoins,
  PIGGY_BANK_JACKPOT_ID,
  PIGGY_BANK_PATTERN_ID,
} from '../../src/systems/PiggyBank';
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
  /** Lethal geometry the player can already see, including lanes whose telegraph is showing. */
  readonly hazards: ReadonlyArray<Readonly<LogicalHazardSpawnInstance>>;
  readonly scrollSpeed: number;
  readonly state: Readonly<PrototypeRunState>;
  readonly telegraphed: Readonly<TelegraphedHazardSimulationState>;
  /** Screen distance between the courier and the edge a missile enters from. */
  readonly viewAhead: number;
}

export type BotPolicy = (view: Readonly<BotView>) => boolean;

export interface BotRunReport {
  readonly deliveries: number;
  readonly died: boolean;
  readonly distance: number;
  readonly encounterCount: number;
  /** Accepted encounters by pattern, including those still ahead of the player. */
  readonly encounters: Readonly<Record<string, number>>;
  readonly grazes: number;
  /** Longest wait between two hazards reaching the player, including the opening. */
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
    const everywhere = { left: state.motion.distance - 400, right: state.motion.distance + 4_000 };
    if (isLaserHazardBehavior(hazard.behavior)) {
      const lifecycle = getTimedLaserLifecycle(telegraphed, hazard);
      return lifecycle && ['telegraph', 'charge', 'on'].includes(lifecycle.phase)
        ? [{ ...everywhere, top: hazard.hitbox.top, bottom: hazard.hitbox.bottom }]
        : [];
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

/**
 * Attentive but human-limited: it re-plans every 0.12 to 0.24 seconds, only steers toward a lane, and
 * sees nothing the screen does not show. It is evidence for solvability, not a perfect player.
 */
export const createSkilledBot = (skillSeed: number): BotPolicy => {
  let noise = skillSeed * 48_271 + 11;
  const random = (): number => {
    noise = (noise * 48_271) % 2_147_483_647;
    return noise / 2_147_483_647;
  };
  let nextDecisionSeconds = 0;
  let targetY = 195;
  const holdFor = (positionY: number, velocityY: number, target: number): boolean =>
    positionY + velocityY * 0.13 > target;

  return (view) => {
    const { bounds, collectibles, deliveryRoute, elapsedSeconds, scrollSpeed, state } = view;
    if (elapsedSeconds >= nextDecisionSeconds) {
      nextDecisionSeconds = elapsedSeconds + 0.12 + random() * 0.12;
      const threats = readThreats(view);
      const extents = PROTOTYPE_PLAYER_COLLISION_EXTENTS;
      let bestScore = Number.NEGATIVE_INFINITY;
      for (let lane = 0; lane < LANE_COUNT; lane += 1) {
        const candidate =
          bounds.ceilingY + ((bounds.floorY - bounds.ceilingY) * lane) / (LANE_COUNT - 1);
        let flight = state.flight;
        let score = -Math.abs(candidate - 195) / 400;
        for (let time = 0; time < PLANNING_SECONDS; time += PLANNING_STEP_SECONDS) {
          flight = stepVerticalFlight(
            flight,
            PLANNING_STEP_SECONDS,
            holdFor(flight.positionY, flight.velocityY, candidate),
            PROTOTYPE_FLIGHT_TUNING_DEFAULTS,
            bounds,
          );
          const distance = state.motion.distance + scrollSpeed * (time + PLANNING_STEP_SECONDS);
          const margin = 10;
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
          targetY = candidate;
        }
      }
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
  const jackpotCoins = new Set<string>();
  const encounters: Record<string, number> = {};
  const admitted = new Set<string>();
  const arrivals: number[] = [];

  const finish = (died: boolean): Readonly<BotRunReport> => {
    let previous = 0;
    let longestQuietSeconds = 0;
    for (const arrival of [...arrivals, elapsedSeconds]) {
      longestQuietSeconds = Math.max(longestQuietSeconds, arrival - previous);
      previous = arrival;
    }
    return Object.freeze({
      deliveries: state.delivery?.completedCount ?? 0,
      died,
      distance: state.motion.distance,
      encounterCount: arrivals.length,
      encounters,
      grazes: state.graze?.count ?? 0,
      longestQuietSeconds,
      pickups: state.collectibles?.collectedCount ?? 0,
      jackpotCoins: jackpotCoins.size,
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
    const active = [...stream.spawns, ...retained];
    const scrollSpeed = stream.schedulingWindow.scrollSpeed;
    const layout = {
      playerRunDistance: state.motion.distance,
      playerScreenX,
      viewportLeft: 0,
      viewportRight: viewport.width,
    };
    const thrustHeld = policy({
      bounds,
      collectibles: mergePiggyBankCoins(collectibles, state.piggyBank?.coins ?? []),
      deliveryRoute: route,
      elapsedSeconds,
      hazards: active,
      scrollSpeed,
      state,
      telegraphed,
      viewAhead: viewport.width - playerScreenX,
    });
    const plan = planGeneratedHazardMotion(
      stream,
      context,
      PROTOTYPE_RUN_MOTION_DEFAULTS,
      FRAME_SECONDS,
    );

    for (const segment of plan.segments) {
      const { flight, motion } = state;
      telegraphed = stepTelegraphedHazardSimulation(
        telegraphed,
        active,
        segment.durationSeconds,
        { positionY: flight.positionY, runDistance: motion.distance },
        (delta) => ({
          positionY: stepVerticalFlight(flight, delta, thrustHeld, segment.flightTuning, bounds)
            .positionY,
          runDistance: stepRunMotion(motion, delta, { baseScrollSpeed: segment.scrollSpeed })
            .distance,
        }),
        layout,
      );
      timed = stepTimedZapperSimulation(timed, active, segment.durationSeconds);
      const step = stepPrototypeRun(state, segment.durationSeconds, {
        collectibles,
        deliveryRoute: route,
        coinReach: PROTOTYPE_COIN_MAGNET_REACH,
        mountsEnabled: true,
        piggyBanksEnabled: true,
        flightBounds: bounds,
        flightTuning: segment.flightTuning,
        hazards: getCollisionHazardsForTimedZapperSimulation(
          timed,
          getCollisionHazardsForTelegraphedSimulation(telegraphed, active, {
            ...layout,
            playerRunDistance: motion.distance,
            scrollSpeed: segment.scrollSpeed,
          }),
        ),
        runMotionTuning: { baseScrollSpeed: segment.scrollSpeed },
        thrustHeld,
      });
      state = step.state;
      elapsedSeconds += segment.durationSeconds;
      if (step.enteredDead) return finish(true);
      if (state.piggyBank?.brokenAtDistance) {
        for (const id of state.collectibles?.consumedCollectibleIds ?? []) {
          if (
            id.startsWith(`${PIGGY_BANK_PATTERN_ID}:`) &&
            id.includes(`:${PIGGY_BANK_JACKPOT_ID}:`)
          ) {
            jackpotCoins.add(id);
          }
        }
      }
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
      plan.stream,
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
        arrivals.push(elapsedSeconds);
      }
    }
  }
  return finish(false);
};
