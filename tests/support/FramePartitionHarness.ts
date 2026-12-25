import type { FlightTuningValues } from '../../src/config/FlightTuningConfig';
import type { RunMotionValues } from '../../src/config/RunMotionConfig';
import type { LogicalCollectibleSpawnInstance } from '../../src/generation/GeneratedCollectibles';
import type { LogicalHazard } from '../../src/systems/HazardCollision';
import { type PrototypeRunState, stepPrototypeRun } from '../../src/systems/PrototypeRunSimulation';
import type { VerticalFlightBounds } from '../../src/systems/VerticalFlightSimulation';
import { TEST_FLIGHT_TUNING, TEST_RUN_MOTION } from './SimulationTuning';

export interface FrameSchedule {
  readonly getNextDelta: (elapsedSeconds: number, stepIndex: number) => number;
  readonly name: string;
}

export const createFixedRateSchedule = (fps: number): FrameSchedule => ({
  getNextDelta: () => 1 / fps,
  name: `${fps}hz`,
});

/** Deterministic sequence of varying frame deltas within normal simulation delta limits (<0.05s). */
const JITTER_DELTAS = [0.011, 0.023, 0.008, 0.031, 0.019, 0.007, 0.025, 0.016] as const;

export const STANDARD_FRAME_SCHEDULES: Readonly<Record<string, FrameSchedule>> = Object.freeze({
  '30hz': createFixedRateSchedule(30),
  '60hz': createFixedRateSchedule(60),
  '90hz': createFixedRateSchedule(90),
  '120hz': createFixedRateSchedule(120),
  '144hz': createFixedRateSchedule(144),
  jittered: {
    getNextDelta: (_elapsed, stepIndex) => JITTER_DELTAS[stepIndex % JITTER_DELTAS.length] ?? 0,
    name: 'jittered',
  },
});

export interface ScriptedInputTransition {
  readonly thrustHeld: boolean;
  /** The exact simulation time in seconds when this transition takes effect. */
  readonly time: number;
}

export interface PartitionedSimulationOptions {
  readonly collectibles?: ReadonlyArray<Readonly<LogicalCollectibleSpawnInstance>>;
  readonly flightBounds: Readonly<VerticalFlightBounds>;
  readonly flightTuning?: Readonly<FlightTuningValues>;
  /** A function advances clocks of its own before every step and answers what is lethal then. */
  readonly hazards?:
    | ReadonlyArray<Readonly<LogicalHazard>>
    | ((
        state: Readonly<PrototypeRunState>,
        stepDelta: number,
        thrustHeld: boolean,
      ) => ReadonlyArray<Readonly<LogicalHazard>>);
  readonly initialThrustHeld?: boolean;
  readonly initialState: Readonly<PrototypeRunState>;
  readonly inputScript?: ReadonlyArray<ScriptedInputTransition>;
  readonly runMotionTuning?: Readonly<RunMotionValues>;
  readonly schedule: FrameSchedule;
  readonly totalDuration: number;
}

export interface PartitionedSimulationResult {
  readonly deathRecordedAtDistance: number | null;
  readonly deathRecordedAtTime: number | null;
  readonly finalState: Readonly<PrototypeRunState>;
}

const EPSILON = 1e-12;

export const runPartitionedSimulation = (
  options: PartitionedSimulationOptions,
): PartitionedSimulationResult => {
  const {
    initialState,
    totalDuration,
    schedule,
    flightBounds,
    collectibles = [],
    flightTuning = TEST_FLIGHT_TUNING,
    runMotionTuning = TEST_RUN_MOTION,
    hazards = [],
    initialThrustHeld = false,
    inputScript = [],
  } = options;

  const sortedScript = [...inputScript].sort((a, b) => a.time - b.time);

  let state = initialState;
  let currentSimulatedTime = 0;
  let currentThrustHeld = initialThrustHeld;
  let scriptIndex = 0;
  let logicalFrames = 0;
  let deathRecordedAtTime: number | null = state.phase === 'dead' ? 0 : null;
  let deathRecordedAtDistance: number | null =
    state.phase === 'dead' ? state.motion.distance : null;

  // Apply any transitions scheduled at t=0 prior to first simulation step
  while (scriptIndex < sortedScript.length && sortedScript[scriptIndex].time <= EPSILON) {
    currentThrustHeld = sortedScript[scriptIndex].thrustHeld;
    scriptIndex += 1;
  }

  while (currentSimulatedTime < totalDuration - EPSILON) {
    const nominalDelta = schedule.getNextDelta(currentSimulatedTime, logicalFrames);
    logicalFrames += 1;

    // Clamp the logical frame end time to totalDuration so total simulated time is exact
    const isFinalFrame = currentSimulatedTime + nominalDelta >= totalDuration - EPSILON;
    const frameEndTime = isFinalFrame ? totalDuration : currentSimulatedTime + nominalDelta;

    while (currentSimulatedTime < frameEndTime - EPSILON) {
      // Check if next input transition falls strictly within (currentSimulatedTime, frameEndTime)
      let nextTargetTime = frameEndTime;
      let transitionToApply: ScriptedInputTransition | null = null;

      if (
        scriptIndex < sortedScript.length &&
        sortedScript[scriptIndex].time < frameEndTime - EPSILON
      ) {
        nextTargetTime = sortedScript[scriptIndex].time;
        transitionToApply = sortedScript[scriptIndex];
      }

      const stepDelta = nextTargetTime - currentSimulatedTime;
      if (stepDelta > EPSILON) {
        const stepResult = stepPrototypeRun(state, stepDelta, {
          collectibles,
          flightBounds,
          flightTuning,
          hazards:
            typeof hazards === 'function' ? hazards(state, stepDelta, currentThrustHeld) : hazards,
          runMotionTuning,
          thrustHeld: currentThrustHeld,
        });

        state = stepResult.state;
        currentSimulatedTime = nextTargetTime;

        if (stepResult.enteredDead && deathRecordedAtTime === null) {
          deathRecordedAtTime = currentSimulatedTime;
          deathRecordedAtDistance = state.motion.distance;
        }
      } else {
        currentSimulatedTime = nextTargetTime;
      }

      if (transitionToApply !== null) {
        currentThrustHeld = transitionToApply.thrustHeld;
        scriptIndex += 1;
        while (
          scriptIndex < sortedScript.length &&
          Math.abs(sortedScript[scriptIndex].time - currentSimulatedTime) <= EPSILON
        ) {
          currentThrustHeld = sortedScript[scriptIndex].thrustHeld;
          scriptIndex += 1;
        }
      }
    }

    // Check if an input transition lands exactly on frameEndTime
    while (
      scriptIndex < sortedScript.length &&
      Math.abs(sortedScript[scriptIndex].time - currentSimulatedTime) <= EPSILON
    ) {
      currentThrustHeld = sortedScript[scriptIndex].thrustHeld;
      scriptIndex += 1;
    }
  }

  return {
    deathRecordedAtDistance,
    deathRecordedAtTime,
    finalState: state,
  };
};
