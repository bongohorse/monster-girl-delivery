import type { FlightTuningValues } from '../config/FlightTuningConfig';
import type { RunMotionValues } from '../config/RunMotionConfig';
import type { LogicalCollectibleSpawnInstance } from '../generation/GeneratedCollectibles';
import { countCollectedCoins } from './CoinBurst';
import { findBurntHazards, resolveFlightControl, stepDragonBreath } from './DragonBreath';
import {
  type DragonMountRunState,
  EMPTY_DRAGON_MOUNT_RUN_STATE,
  isShieldedByDragon,
  PROTOTYPE_DRAGON_MOUNT_TUNING,
  stepDragonMount,
} from './DragonMount';
import type { LogicalHazard, PrototypeZapperCollisionWorkCounters } from './HazardCollision';
import {
  createParcelDeliveryRunState,
  type ParcelDeliveryRoute,
  type ParcelDeliveryRunState,
  stepParcelDelivery,
} from './ParcelDelivery';
import {
  EMPTY_PIGGY_BANK_RUN_STATE,
  mergePiggyBankCoins,
  type PiggyBankRunState,
  stepPiggyBank,
} from './PiggyBank';
import type { PrototypeBroadphaseWorkCounters } from './PrototypeBroadphaseWork';
import {
  EMPTY_PROTOTYPE_COLLECTIBLE_RUN_STATE,
  evaluatePrototypeCollectibleStep,
  type PrototypeCollectibleRunState,
} from './PrototypeCollectibles';
import {
  EMPTY_PROTOTYPE_GRAZE_RUN_STATE,
  evaluatePrototypeGrazeStep,
  filterPrototypeHazardCandidatesForStep,
  type PrototypeGrazeRunState,
} from './PrototypeGraze';
import {
  createPrototypeRunResultSnapshot,
  EMPTY_PROTOTYPE_RUN_RESULT_TOTALS,
  type PrototypeRunResultSnapshot,
  type PrototypeRunResultTotals,
} from './PrototypeRunResult';
import { type RunMotionState, stepRunMotion } from './RunMotionSimulation';
import {
  constrainVerticalFlightState,
  createVerticalFlightTrajectory,
  type VerticalFlightBounds,
  type VerticalFlightState,
} from './VerticalFlightSimulation';

export type PrototypeRunPhase = 'running' | 'dead';

export interface PrototypeRunState {
  collectibles?: Readonly<PrototypeCollectibleRunState>;
  delivery?: Readonly<ParcelDeliveryRunState>;
  flight: VerticalFlightState;
  motion: RunMotionState;
  mount?: Readonly<DragonMountRunState>;
  phase: PrototypeRunPhase;
  piggyBank?: Readonly<PiggyBankRunState>;
  graze?: Readonly<PrototypeGrazeRunState>;
  finalResult?: Readonly<PrototypeRunResultSnapshot>;
}

export interface PrototypeRunStepContext {
  /** Generated collectible stream ordered by nondecreasing runDistance. */
  collectibles?: ReadonlyArray<Readonly<LogicalCollectibleSpawnInstance>>;
  /** Pickup reach of the coin magnet; without it a coin has to be touched. */
  coinReach?: number;
  /** Planned route only: the live scheduler must guarantee a reachable, clear approach. */
  deliveryRoute?: Readonly<ParcelDeliveryRoute>;
  flightBounds: Readonly<VerticalFlightBounds>;
  flightTuning: Readonly<FlightTuningValues>;
  hazards: ReadonlyArray<Readonly<LogicalHazard>>;
  /** Lanterns of the PROTOTYPE dragon mount appear only in runs that ask for them. */
  mountsEnabled?: boolean;
  /** PROTOTYPE piggy banks with their own coins appear only in runs that ask for them. */
  piggyBanksEnabled?: boolean;
  /** Decides which piggy banks are super ones; without it there are none. */
  runSeed?: number;
  resultTotals?: Readonly<PrototypeRunResultTotals>;
  runMotionTuning: Readonly<RunMotionValues>;
  thrustHeld: boolean;
  /** Optional additive instrumentation sink; gameplay writes counters but never reads them. */
  broadphaseWorkCounters?: PrototypeBroadphaseWorkCounters;
  /** Optional additive instrumentation sink; gameplay writes counters but never reads them. */
  zapperCollisionWorkCounters?: PrototypeZapperCollisionWorkCounters;
}

export interface PrototypeRunStepResult {
  /** Hazards the dragon's fire destroyed in this step; the owner of the stream removes them. */
  burntHazards: ReadonlyArray<Readonly<LogicalHazard>>;
  enteredDead: boolean;
  state: PrototypeRunState;
}

export const createPrototypeRunState = (
  flightBounds: Readonly<VerticalFlightBounds>,
): PrototypeRunState => {
  const startingFlight = constrainVerticalFlightState(
    {
      positionY: flightBounds.floorY,
      velocityY: 0,
    },
    flightBounds,
  );

  return {
    phase: 'running',
    motion: { distance: 0, simulationSeconds: 0 },
    flight: startingFlight,
  };
};

/** Coins that lie loose on the street count like every other coin. */
const addLooseCoins = (
  state: Readonly<PrototypeCollectibleRunState>,
  { count, value }: Readonly<{ count: number; value: number }>,
): Readonly<PrototypeCollectibleRunState> =>
  count === 0
    ? state
    : Object.freeze({
        ...state,
        collectedCount: state.collectedCount + count,
        collectedValue: state.collectedValue + value,
        earnedReward: state.earnedReward + value,
      });

/**
 * Advances one authoritative run step. Lethal core collision, Graze, and M5 collectible pickup
 * inspect the same continuous player trajectory. Positive-step lethal-core contacts resolved by
 * Graze are reused by collectible ordering, avoiding a second full-step collision pass. One
 * conservative horizontal hazard candidate set is shared by Graze and collectible death ordering so
 * retained hazards that cannot reach the player this step never enter exact contact/narrowphase work.
 * Graze retention still observes the full stream for occurrence history. Pickup
 * qualification still resolves prefix ordering before the immutable terminal result is created, so
 * presentation never owns collection and a coarse terminal step cannot award a pickup after death.
 */
export const stepPrototypeRun = (
  state: Readonly<PrototypeRunState>,
  elapsedSeconds: number,
  context: Readonly<PrototypeRunStepContext>,
): PrototypeRunStepResult => {
  if (state.phase === 'dead') {
    return { burntHazards: [], state, enteredDead: false };
  }

  const motion = stepRunMotion(state.motion, elapsedSeconds, context.runMotionTuning);
  const control = resolveFlightControl(state.mount, context.thrustHeld, context.flightTuning);
  const flightTrajectory = createVerticalFlightTrajectory(
    state.flight,
    elapsedSeconds,
    control.thrustHeld,
    control.flightTuning,
    context.flightBounds,
  );
  const flight = { ...flightTrajectory.finalState };
  const hazardCandidates = filterPrototypeHazardCandidatesForStep(
    state.motion,
    elapsedSeconds,
    context.runMotionTuning,
    context.hazards,
    context.broadphaseWorkCounters,
  );
  const grazeResult = evaluatePrototypeGrazeStep(
    state.graze ?? EMPTY_PROTOTYPE_GRAZE_RUN_STATE,
    state.motion,
    flightTrajectory,
    elapsedSeconds,
    context.runMotionTuning,
    context.hazards,
    context.zapperCollisionWorkCounters,
    hazardCandidates,
    context.broadphaseWorkCounters,
  );
  // Any change counts, also a mere hit: a courier who survives it must not graze that hazard later.
  const graze =
    state.graze || grazeResult.state !== EMPTY_PROTOTYPE_GRAZE_RUN_STATE
      ? grazeResult.state
      : undefined;
  const shielded = isShieldedByDragon(state.mount, state.motion.simulationSeconds ?? 0);
  const fatal = grazeResult.lethalCollision && !shielded;
  const coinReach = state.mount?.riding
    ? PROTOTYPE_DRAGON_MOUNT_TUNING.coinReach
    : context.coinReach;
  const breathing = stepDragonBreath(
    state.mount ?? EMPTY_DRAGON_MOUNT_RUN_STATE,
    context.thrustHeld,
    state.motion.simulationSeconds ?? 0,
  );
  const burntHazards =
    elapsedSeconds > 0
      ? findBurntHazards(
          breathing,
          state.motion,
          flightTrajectory,
          elapsedSeconds,
          context.runMotionTuning,
          context.hazards,
        )
      : [];
  const mount = context.mountsEnabled
    ? stepDragonMount(
        breathing,
        grazeResult.lethalCollision ? (grazeResult.resolvedLethalHazards ?? []) : [],
        state.motion,
        flightTrajectory,
        context.flightBounds,
        elapsedSeconds,
        context.runMotionTuning,
      )
    : state.mount;
  const piggyBank = context.piggyBanksEnabled
    ? stepPiggyBank(
        state.piggyBank ?? EMPTY_PIGGY_BANK_RUN_STATE,
        state.motion,
        flightTrajectory,
        context.flightBounds,
        elapsedSeconds,
        context.runMotionTuning,
        coinReach,
        context.runSeed,
      )
    : state.piggyBank;
  const threadResult = evaluatePrototypeCollectibleStep(
    state.collectibles ?? EMPTY_PROTOTYPE_COLLECTIBLE_RUN_STATE,
    state.motion,
    flightTrajectory,
    elapsedSeconds,
    context.runMotionTuning,
    mergePiggyBankCoins(context.collectibles ?? [], state.piggyBank?.coins ?? []),
    shielded ? [] : hazardCandidates,
    shielded ? [] : grazeResult.resolvedLethalHazards,
    context.zapperCollisionWorkCounters,
    context.broadphaseWorkCounters,
    coinReach,
  );
  const collectibleResult = fatal
    ? threadResult
    : addLooseCoins(threadResult, countCollectedCoins(state.piggyBank?.burst, piggyBank?.burst));
  const collectibles =
    state.collectibles ||
    collectibleResult.collectedCount > 0 ||
    collectibleResult.consumedCollectibleIds.length > 0 ||
    collectibleResult.pendingCollectibleIds.length > 0
      ? collectibleResult
      : undefined;
  const delivery =
    context.deliveryRoute && !fatal
      ? stepParcelDelivery(
          state.delivery ?? createParcelDeliveryRunState(),
          context.deliveryRoute,
          state.motion,
          flightTrajectory,
          elapsedSeconds,
          context.runMotionTuning,
          state.mount?.riding ? PROTOTYPE_DRAGON_MOUNT_TUNING.parcelHalfSize : undefined,
        )
      : state.delivery;

  if (!fatal) {
    return {
      burntHazards,
      enteredDead: false,
      state: {
        phase: 'running',
        motion,
        flight,
        ...(graze ? { graze } : {}),
        ...(collectibles ? { collectibles } : {}),
        ...(delivery ? { delivery } : {}),
        ...(mount ? { mount } : {}),
        ...(piggyBank ? { piggyBank } : {}),
      },
    };
  }

  const suppliedTotals = context.resultTotals ?? EMPTY_PROTOTYPE_RUN_RESULT_TOTALS;
  const finalTotals: PrototypeRunResultTotals = {
    collectedCount: collectibles?.collectedCount ?? suppliedTotals.collectedCount,
    collectedValue: collectibles?.collectedValue ?? suppliedTotals.collectedValue,
    earnedReward: collectibles?.earnedReward ?? suppliedTotals.earnedReward,
    grazeCount: graze?.count ?? suppliedTotals.grazeCount,
    deliveryCount: delivery?.completedCount ?? suppliedTotals.deliveryCount ?? 0,
  };

  return {
    burntHazards: [],
    enteredDead: true,
    state: {
      phase: 'dead',
      motion,
      flight,
      ...(graze ? { graze } : {}),
      ...(collectibles ? { collectibles } : {}),
      ...(delivery ? { delivery } : {}),
      ...(mount ? { mount } : {}),
      ...(piggyBank ? { piggyBank } : {}),
      finalResult: createPrototypeRunResultSnapshot(motion.distance, finalTotals),
    },
  };
};
