import type { FlightTuningValues } from '../config/FlightTuningConfig';
import { getHazardSweptHitbox } from '../hazards/HazardArchetype';
import { PROTOTYPE_PLAYER_COLLISION_EXTENTS } from '../systems/HazardCollision';
import {
  stepVerticalFlight,
  type VerticalFlightBounds,
  type VerticalFlightState,
} from '../systems/VerticalFlightSimulation';
import {
  type EncounterExitStateEnvelope,
  type PlacedHazard,
  placeWalls,
} from './EncounterTransitionValidator';
import type { HazardPattern } from './HazardPattern';
import type { LiveEncounterPolicyState } from './LiveEncounterPolicy';
import { PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS } from './PatternValidator';

/** The highest, the lowest and the two fastest states stand for all of them. */
const selectRepresentativeExitStates = (
  states: ReadonlyArray<Readonly<VerticalFlightState>>,
): ReadonlyArray<Readonly<VerticalFlightState>> => {
  const byPosition = [...states].sort(
    (first, second) => first.positionY - second.positionY || first.velocityY - second.velocityY,
  );
  const byVelocity = [...states].sort(
    (first, second) => first.velocityY - second.velocityY || first.positionY - second.positionY,
  );
  const selected = [
    byPosition[0],
    byPosition[byPosition.length - 1],
    byVelocity[0],
    byVelocity[byVelocity.length - 1],
  ].filter((state): state is Readonly<VerticalFlightState> => state !== undefined);

  return Object.freeze(
    selected.filter(
      (state, index) =>
        selected.findIndex(
          (candidate) =>
            candidate.positionY === state.positionY && candidate.velocityY === state.velocityY,
        ) === index,
    ),
  );
};

const GUIDED_STEP_SECONDS = 1 / 60;
/** Drift a pilot expects from the current speed while holding a line. */
const GUIDED_DRIFT_SECONDS = 0.13;
/** How early a pilot starts to follow the line; an early start wins where a gate comes soon. */
const GUIDED_LEAD_SECONDS = [0.13, 0.26, 0.39] as const;

/** A hazard as the pilot meets it: a closed height for a stretch of time. */
interface FlightWall {
  readonly bottom: number;
  readonly endSeconds: number;
  readonly startSeconds: number;
  readonly top: number;
}

const createFlightWalls = (
  hazards: ReadonlyArray<PlacedHazard>,
  fromDistance: number,
  scrollSpeed: number,
): ReadonlyArray<FlightWall> =>
  hazards.map((hazard) => {
    const { bottom, left, right, top } = getHazardSweptHitbox(hazard);
    return {
      bottom,
      endSeconds: (right + PROTOTYPE_PLAYER_COLLISION_EXTENTS.left - fromDistance) / scrollSpeed,
      startSeconds: (left - PROTOTYPE_PLAYER_COLLISION_EXTENTS.right - fromDistance) / scrollSpeed,
      top,
    };
  });

const FLIGHT_BOUNDS: Readonly<VerticalFlightBounds> = Object.freeze({
  ceilingY:
    PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS.playableTop + PROTOTYPE_PLAYER_COLLISION_EXTENTS.top,
  floorY:
    PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS.playableBottom -
    PROTOTYPE_PLAYER_COLLISION_EXTENTS.bottom,
});

/** Checks one stretch of held or released thrust against every wall, turning points included. */
const clearsWalls = (
  initial: Readonly<VerticalFlightState>,
  startSeconds: number,
  endSeconds: number,
  thrust: boolean,
  walls: ReadonlyArray<FlightWall>,
  flightTuning: Readonly<FlightTuningValues>,
): boolean => {
  const acceleration = flightTuning.gravity - (thrust ? flightTuning.thrust : 0);
  const initialVelocity = Math.min(
    flightTuning.maxFallVelocity,
    Math.max(-flightTuning.maxRiseVelocity, initial.velocityY),
  );
  const turningTime = startSeconds - initialVelocity / acceleration;
  const getHeight = (time: number): number =>
    stepVerticalFlight(initial, time - startSeconds, thrust, flightTuning, FLIGHT_BOUNDS).positionY;
  return walls.every((wall) => {
    const from = Math.max(startSeconds, wall.startSeconds);
    const to = Math.min(endSeconds, wall.endSeconds);
    if (to <= from) return true;
    const first = getHeight(from);
    const last = getHeight(to);
    const turn = turningTime > from && turningTime < to ? getHeight(turningTime) : first;
    return (
      Math.max(first, last, turn) + PROTOTYPE_PLAYER_COLLISION_EXTENTS.bottom <= wall.top ||
      Math.min(first, last, turn) - PROTOTYPE_PLAYER_COLLISION_EXTENTS.top >= wall.bottom
    );
  });
};

/** Where the courier can end up with thrust held or released all the way. */
const flyWithoutSwitch = (
  start: Readonly<VerticalFlightState>,
  startSeconds: number,
  endSeconds: number,
  walls: ReadonlyArray<FlightWall>,
  flightTuning: Readonly<FlightTuningValues>,
): ReadonlyArray<Readonly<VerticalFlightState>> =>
  [true, false]
    .filter((thrust) => clearsWalls(start, startSeconds, endSeconds, thrust, walls, flightTuning))
    .map((thrust) =>
      stepVerticalFlight(start, endSeconds - startSeconds, thrust, flightTuning, FLIGHT_BOUNDS),
    );

/** Where she can end up with a single press or release, tried at evenly spread moments. */
const flyWithOneSwitch = (
  start: Readonly<VerticalFlightState>,
  seconds: number,
  walls: ReadonlyArray<FlightWall>,
  flightTuning: Readonly<FlightTuningValues>,
): ReadonlyArray<Readonly<VerticalFlightState>> => {
  const ends: Array<Readonly<VerticalFlightState>> = [];
  for (const thrust of [true, false]) {
    for (let index = 0; index <= 32; index += 1) {
      const switchSeconds = (seconds * index) / 32;
      // Flying on longer before the switch meets the same wall again.
      if (!clearsWalls(start, 0, switchSeconds, thrust, walls, flightTuning)) break;
      const turned = stepVerticalFlight(start, switchSeconds, thrust, flightTuning, FLIGHT_BOUNDS);
      if (clearsWalls(turned, switchSeconds, seconds, !thrust, walls, flightTuning)) {
        ends.push(
          stepVerticalFlight(turned, seconds - switchSeconds, !thrust, flightTuning, FLIGHT_BOUNDS),
        );
      }
    }
  }
  return ends;
};

/**
 * Flies the coin line of an encounter with short taps. Tunnels and zigzags have no way through with
 * a single switch, but the authored line shows one; it still has to survive every swept hazard.
 */
const flyAlongGuide = (
  start: Readonly<VerticalFlightState>,
  pattern: Readonly<HazardPattern>,
  offsetDistance: number,
  targetDistance: number,
  scrollSpeed: number,
  walls: ReadonlyArray<FlightWall>,
  flightTuning: Readonly<FlightTuningValues>,
  leadSeconds: number,
): Readonly<VerticalFlightState> | null => {
  const guide = pattern.collectiblePaths?.find(({ intent }) => intent === 'safe-guide')?.points;
  if (!guide?.length) return null;
  const flightSeconds = (targetDistance - offsetDistance) / scrollSpeed;
  let flight = start;
  let next = 0;
  for (let seconds = 0; seconds < flightSeconds; seconds += GUIDED_STEP_SECONDS) {
    const step = Math.min(GUIDED_STEP_SECONDS, flightSeconds - seconds);
    const ahead = offsetDistance + (seconds + leadSeconds) * scrollSpeed;
    while (next < guide.length - 1 && (guide[next]?.runDistance ?? 0) < ahead) next += 1;
    const target = guide[next]?.y ?? flight.positionY;
    const thrust = flight.positionY + flight.velocityY * GUIDED_DRIFT_SECONDS > target;
    if (!clearsWalls(flight, seconds, seconds + step, thrust, walls, flightTuning)) {
      return null;
    }
    flight = stepVerticalFlight(flight, step, thrust, flightTuning, FLIGHT_BOUNDS);
  }
  return flight;
};

/**
 * Bounded one-switch trajectories, checked against every swept hazard slab and every beam that is on
 * during the encounter. Correlated samples must survive the accepted geometry; failure to find a
 * sample is fail-closed.
 */
export const deriveLiveEncounterExitEnvelope = (
  envelope: Readonly<EncounterExitStateEnvelope>,
  pattern: Readonly<HazardPattern>,
  patternStartDistance: number,
  scrollSpeed: number,
  flightTuning: Readonly<FlightTuningValues>,
  beams: ReadonlyArray<PlacedHazard>,
): Readonly<EncounterExitStateEnvelope> | null => {
  const lastRight = Math.max(...pattern.entries.map((entry) => getHazardSweptHitbox(entry).right));
  const clearanceDistance =
    patternStartDistance + lastRight + PROTOTYPE_PLAYER_COLLISION_EXTENTS.left;
  const targetRunDistance = Math.max(patternStartDistance + pattern.runLength, clearanceDistance);
  const elapsedSeconds = (clearanceDistance - envelope.runDistance) / scrollSpeed;
  if (elapsedSeconds <= 0) return null;
  const targetSeconds = (targetRunDistance - envelope.runDistance) / scrollSpeed;
  const walls = createFlightWalls(
    [...placeWalls(pattern, patternStartDistance), ...beams],
    envelope.runDistance,
    scrollSpeed,
  );
  const states = envelope.states
    .flatMap((state) => flyWithOneSwitch(state, elapsedSeconds, walls, flightTuning))
    .flatMap((exit) => flyWithoutSwitch(exit, elapsedSeconds, targetSeconds, walls, flightTuning));
  if (states.length === 0) {
    for (const state of envelope.states) {
      for (const leadSeconds of GUIDED_LEAD_SECONDS) {
        const exit = flyAlongGuide(
          state,
          pattern,
          envelope.runDistance - patternStartDistance,
          targetRunDistance - patternStartDistance,
          scrollSpeed,
          walls,
          flightTuning,
          leadSeconds,
        );
        if (exit) states.push(exit);
      }
    }
  }
  if (states.length === 0) return null;

  return Object.freeze({
    runDistance: targetRunDistance,
    states: selectRepresentativeExitStates(states),
  });
};

/**
 * Rebase the historical exit through free recovery using the parameters that actually applied.
 * Nothing but a beam can stand in the way there; `null` when it leaves no way on.
 */
export const rebaseLiveEncounterExitEnvelope = (
  {
    beams,
    exitEnvelope,
    flightTuning,
  }: Readonly<Pick<LiveEncounterPolicyState, 'beams' | 'exitEnvelope' | 'flightTuning'>>,
  runDistance: number,
  scrollSpeed: number,
): Readonly<EncounterExitStateEnvelope> | null => {
  if (runDistance <= exitEnvelope.runDistance) return exitEnvelope;
  const seconds = (runDistance - exitEnvelope.runDistance) / scrollSpeed;
  const walls = createFlightWalls(beams, exitEnvelope.runDistance, scrollSpeed);
  let states = exitEnvelope.states.flatMap((state) =>
    flyWithoutSwitch(state, 0, seconds, walls, flightTuning),
  );
  if (states.length === 0) {
    states = exitEnvelope.states.flatMap((state) =>
      flyWithOneSwitch(state, seconds, walls, flightTuning),
    );
  }
  if (states.length === 0) return null;
  return Object.freeze({
    runDistance,
    states: selectRepresentativeExitStates(states),
  });
};
