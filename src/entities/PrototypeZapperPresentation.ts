import type { Scene } from 'phaser';
import {
  type PrototypeVerticalOffsetOrProjection,
  resolveVerticalProjection,
} from '../game/PrototypeFlightLayout';
import type { LogicalHazardSpawnInstance } from '../generation/PatternSpawnScheduler';
import type { HazardGameplayState } from '../hazards/HazardReactionState';
import {
  isPrototypeZapperHazard,
  resolvePrototypeZapperGeometry,
} from '../hazards/PrototypeZapperHazard';
import type { TimedZapperLifecycleState, TimedZapperPhase } from '../hazards/TimedZapperLifecycle';
import {
  getTimedZapperLifecycle,
  type TimedZapperGameplayStateResolver,
  type TimedZapperSimulationState,
} from '../hazards/TimedZapperSimulation';
import type { RunMotionState } from '../systems/RunMotionSimulation';
import { ART_UNIT, ArtPool } from './GameArt';

export type PrototypeZapperPresentationState = 'on' | 'charge' | 'off' | 'disabled' | 'destroyed';

export interface PrototypeZapperPresentationStateSources {
  readonly resolveGameplayState?: TimedZapperGameplayStateResolver;
  readonly timedZappers?: Readonly<TimedZapperSimulationState>;
}

interface PrototypeZapperPresentationSample {
  readonly chargeProgress: number;
  readonly state: PrototypeZapperPresentationState;
}

const EMPTY_STATE_SOURCES: Readonly<PrototypeZapperPresentationStateSources> = Object.freeze({});

const ZAPPER_DEPTH = -50;
/** Drawn lengths of the two bolt variants, in logical units. */
const SHORT_BEAM_LENGTH = 104;
const LONG_BEAM_LENGTH = 208;
const BEAM_SPRITE_THICKNESS = 44;
/** The drawn bolt fills the authoritative beam at this thickness. */
const BEAM_DRAWN_THICKNESS = 14;
const BEAM_FRAMES = 4;
const BEAM_FRAMES_PER_SECOND = 18;
const NODE_DRAWN_RADIUS = 21;
const DORMANT_TINT = 0x8a86a8;
/** Lights reach a little further than the geometry that keeps a Zapper on screen. */
const GLOW_MARGIN = 32;

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

const resolveTimedPhase = (
  phase: TimedZapperPhase,
): Extract<PrototypeZapperPresentationState, 'on' | 'charge' | 'off'> => phase;

export const resolvePrototypeZapperPresentationSample = (
  spawn: Readonly<LogicalHazardSpawnInstance>,
  timedLifecycle: Readonly<TimedZapperLifecycleState> | null,
  gameplayState: HazardGameplayState = 'active',
): Readonly<PrototypeZapperPresentationSample> => {
  if (!isPrototypeZapperHazard(spawn)) {
    throw new TypeError('Zapper presentation state requires a Zapper spawn.');
  }

  if (gameplayState === 'destroyed') {
    return Object.freeze({ chargeProgress: 0, state: 'destroyed' });
  }
  if (gameplayState === 'disabled') {
    return Object.freeze({ chargeProgress: 0, state: 'disabled' });
  }

  if (!spawn.behavior.timing) {
    return Object.freeze({ chargeProgress: 1, state: 'on' });
  }
  if (!timedLifecycle || timedLifecycle.complete) {
    return Object.freeze({ chargeProgress: 0, state: 'off' });
  }

  const state = resolveTimedPhase(timedLifecycle.phase);
  const chargeProgress =
    state === 'charge'
      ? clamp01(timedLifecycle.elapsedPhaseSeconds / spawn.behavior.timing.chargeSeconds)
      : state === 'on'
        ? 1
        : 0;
  return Object.freeze({ chargeProgress, state });
};

interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

/** Draws every visible Zapper from authoritative geometry and state with shared sprites. */
export class PrototypeZapperPresentation {
  private readonly beams: ArtPool;
  private readonly halos: ArtPool;
  private readonly nodes: ArtPool;
  private destroyed = false;

  constructor(private readonly scene: Scene) {
    this.halos = new ArtPool(scene, ZAPPER_DEPTH - 1);
    this.beams = new ArtPool(scene, ZAPPER_DEPTH);
    this.nodes = new ArtPool(scene, ZAPPER_DEPTH + 1);
  }

  render(
    spawns: ReadonlyArray<Readonly<LogicalHazardSpawnInstance>>,
    runState: Readonly<RunMotionState>,
    playerScreenX: number,
    verticalProjection: PrototypeVerticalOffsetOrProjection = 0,
    stateSources: Readonly<PrototypeZapperPresentationStateSources> = EMPTY_STATE_SOURCES,
  ): void {
    if (this.destroyed) return;
    this.begin();
    const projection = resolveVerticalProjection(verticalProjection);
    const simulationSeconds = runState.simulationSeconds ?? 0;
    const { resolveGameplayState, timedZappers } = stateSources;
    const camera = this.scene.cameras?.main;
    const cameraZoom = camera?.zoom && camera.zoom > 0 ? camera.zoom : 1;
    const viewportWidth = (camera?.width ?? Number.POSITIVE_INFINITY) / cameraZoom;

    for (const spawn of spawns) {
      const geometry = resolvePrototypeZapperGeometry(spawn, simulationSeconds);
      if (!geometry) continue;
      const a = {
        x: playerScreenX + geometry.endpointA.center.x - runState.distance,
        y: projection.offsetY + geometry.endpointA.center.y * projection.scaleY,
      };
      const b = {
        x: playerScreenX + geometry.endpointB.center.x - runState.distance,
        y: projection.offsetY + geometry.endpointB.center.y * projection.scaleY,
      };
      const margin = geometry.endpointA.radius + GLOW_MARGIN;
      if (Math.max(a.x, b.x) + margin < 0 || Math.min(a.x, b.x) - margin > viewportWidth) continue;

      const gameplayState = resolveGameplayState?.(spawn) ?? 'active';
      const timedLifecycle = timedZappers ? getTimedZapperLifecycle(timedZappers, spawn) : null;
      const sample = resolvePrototypeZapperPresentationSample(spawn, timedLifecycle, gameplayState);
      if (sample.state === 'destroyed') continue;
      this.drawZapper(
        a,
        b,
        geometry.beam.radius * 2,
        geometry.endpointA.radius,
        sample,
        // Neighbours flicker out of step; the offset only depends on the authored position.
        simulationSeconds + (geometry.endpointA.center.x % 97) * 0.013,
      );
    }
    this.finish();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.halos.destroy();
    this.beams.destroy();
    this.nodes.destroy();
  }

  private begin(): void {
    this.halos.begin();
    this.beams.begin();
    this.nodes.begin();
  }

  private finish(): void {
    this.halos.finish();
    this.beams.finish();
    this.nodes.finish();
  }

  private drawZapper(
    a: Readonly<ScreenPoint>,
    b: Readonly<ScreenPoint>,
    beamThickness: number,
    endpointRadius: number,
    { chargeProgress, state }: Readonly<PrototypeZapperPresentationSample>,
    seconds: number,
  ): void {
    const live = state === 'on';
    const charging = state === 'charge';
    const pulse = Math.sin(seconds * 21);
    if (live || charging) {
      const share = live ? 1 : 0.15 + chargeProgress * 0.45;
      this.drawBeam(a, b, beamThickness * share, live ? 1 : 0.35 + 0.35 * Math.abs(pulse), seconds);
      for (const { x, y } of [a, b]) {
        this.halos
          .next('zapper-halo')
          .setPosition(x, y)
          .setAlpha((live ? 0.95 : 0.3 + chargeProgress * 0.5) + pulse * 0.05)
          .setScale(ART_UNIT * (1 + pulse * 0.06));
      }
    }
    const nodeScale = (ART_UNIT * endpointRadius) / NODE_DRAWN_RADIUS;
    for (const [{ x, y }, direction] of [
      [a, 1],
      [b, -1],
    ] as const) {
      const node = this.nodes
        .next('zapper-node')
        .setPosition(x, y)
        .setRotation(live || charging ? seconds * 1.7 * direction : 0)
        .setScale(nodeScale * (live ? 1 + pulse * 0.025 : 1))
        .setAlpha(state === 'off' ? 0.6 : 1);
      if (state === 'off' || state === 'disabled') node.setTint(DORMANT_TINT);
      else node.clearTint();
    }
  }

  private drawBeam(
    a: Readonly<ScreenPoint>,
    b: Readonly<ScreenPoint>,
    thickness: number,
    alpha: number,
    seconds: number,
  ): void {
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const variant = length > (SHORT_BEAM_LENGTH + LONG_BEAM_LENGTH) / 2 ? 'long' : 'short';
    const step = Math.floor(seconds * BEAM_FRAMES_PER_SECOND);
    this.beams
      .next(`zapper-beam-${variant}-${step % BEAM_FRAMES}`)
      .setPosition((a.x + b.x) / 2, (a.y + b.y) / 2)
      .setRotation(Math.atan2(b.y - a.y, b.x - a.x))
      .setDisplaySize(length, (BEAM_SPRITE_THICKNESS * thickness) / BEAM_DRAWN_THICKNESS)
      .setFlipY(Math.floor(step / BEAM_FRAMES) % 2 === 1)
      .setAlpha(alpha);
  }
}
