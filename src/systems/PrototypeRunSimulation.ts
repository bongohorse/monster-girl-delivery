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
  type PrototypeGrazeRunState,
} from './PrototypeGraze';
import {
  createPrototypeRunResultSnapshot,
  type PrototypeRunResultSnapshot,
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

export interface DeadPrototypeRunState extends PrototypeRunState {
  finalResult: Readonly<PrototypeRunResultSnapshot>;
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
      });

/** Ends the run where it stands and takes the immutable result from its state. */
export const endPrototypeRun = (state: Readonly<PrototypeRunState>): DeadPrototypeRunState => {
  const { collectibles, delivery, graze, motion } = state;
  return {
    ...state,
    phase: 'dead',
    finalResult: createPrototypeRunResultSnapshot(motion.distance, {
      collectedCount: collectibles?.collectedCount ?? 0,
      collectedValue: collectibles?.collectedValue ?? 0,
      deliveryCount: delivery?.completedCount ?? 0,
      earnedReward: collectibles?.collectedValue ?? 0,
      grazeCount: graze?.count ?? 0,
    }),
  };
};

/**
 * Advances one authoritative run step. Lethal core collision, Graze, and M5 collectible pickup
 * inspect the same continuous player trajectory. The lethal contacts Graze resolves also decide
 * which pickups still count, avoiding a second collision pass. Pickup qualification resolves that
 * order before the immutable terminal result is created, so presentation never owns collection and a
 * coarse terminal step cannot award a pickup after death.
 */
export const stepPrototypeRun = (
  state: Readonly<PrototypeRunState>,
  elapsedSeconds: number,
  context: Readonly<PrototypeRunStepContext>,
): PrototypeRunStepResult => {
  // A pause has no lethal interval; stepping it would retire the near-miss history of a blinking hazard.
  if (state.phase === 'dead' || elapsedSeconds === 0) {
    return { burntHazards: [], state, enteredDead: false };
  }

  const simulationSeconds = state.motion.simulationSeconds ?? 0;
  const motion = stepRunMotion(state.motion, elapsedSeconds, context.runMotionTuning);
  const control = resolveFlightControl(state.mount, context.thrustHeld, context.flightTuning);
  const flightTrajectory = createVerticalFlightTrajectory(
    state.flight,
    elapsedSeconds,
    control.thrustHeld,
    control.flightTuning,
    context.flightBounds,
  );
  const { lethalHazards, state: grazeState } = evaluatePrototypeGrazeStep(
    state.graze ?? EMPTY_PROTOTYPE_GRAZE_RUN_STATE,
    state.motion,
    flightTrajectory,
    elapsedSeconds,
    context.runMotionTuning,
    context.hazards,
    context.zapperCollisionWorkCounters,
    context.broadphaseWorkCounters,
  );
  // Any change counts, also a mere hit: a courier who survives it must not graze that hazard later.
  const graze =
    state.graze || grazeState !== EMPTY_PROTOTYPE_GRAZE_RUN_STATE ? grazeState : undefined;
  const shielded = isShieldedByDragon(state.mount, simulationSeconds);
  const fatal = lethalHazards.length > 0 && !shielded;
  const coinReach = state.mount?.riding
    ? PROTOTYPE_DRAGON_MOUNT_TUNING.coinReach
    : context.coinReach;
  const breathing = stepDragonBreath(
    state.mount ?? EMPTY_DRAGON_MOUNT_RUN_STATE,
    context.thrustHeld,
    simulationSeconds,
  );
  const mount = context.mountsEnabled
    ? stepDragonMount(
        breathing,
        lethalHazards,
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
    shielded ? [] : lethalHazards,
    context.zapperCollisionWorkCounters,
    context.broadphaseWorkCounters,
    coinReach,
  );
  const collectibleState = fatal
    ? threadResult
    : addLooseCoins(threadResult, countCollectedCoins(state.piggyBank?.burst, piggyBank?.burst));
  const collectibles =
    state.collectibles || collectibleState.collectedCount > 0 ? collectibleState : undefined;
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

  const next: PrototypeRunState = {
    phase: 'running',
    motion,
    flight: flightTrajectory.finalState,
    ...(graze ? { graze } : {}),
    ...(collectibles ? { collectibles } : {}),
    ...(delivery ? { delivery } : {}),
    ...(mount ? { mount } : {}),
    ...(piggyBank ? { piggyBank } : {}),
  };
  if (fatal) {
    return { burntHazards: [], enteredDead: true, state: endPrototypeRun(next) };
  }
  return {
    burntHazards: findBurntHazards(
      breathing,
      state.motion,
      flightTrajectory,
      elapsedSeconds,
      context.runMotionTuning,
      context.hazards,
    ),
    enteredDead: false,
    state: next,
  };
};
