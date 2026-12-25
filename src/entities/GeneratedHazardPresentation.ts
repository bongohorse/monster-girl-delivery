import type { Scene } from 'phaser';
import {
  getLogicalHazardSpawnIdentity,
  type LogicalHazardSpawnInstance,
} from '../generation/PatternSpawnScheduler';
import { isPrototypeLaserHazard } from '../hazards/PrototypeLaserHazard';
import { isPrototypeZapperHazard } from '../hazards/PrototypeZapperHazard';
import {
  getTimedLaserLifecycle,
  type TelegraphedHazardSimulationState,
} from '../hazards/TelegraphedHazardSimulation';
import type { TimedZapperSimulationState } from '../hazards/TimedZapperSimulation';
import type { RunMotionState } from '../systems/RunMotionSimulation';
import type { ScreenPoint } from './HazardPlaces';
import { MissileSmoke } from './MissileSmoke';
import { MoltenSpikePresentation } from './MoltenSpikePresentation';
import { PrototypeLaserPresentation } from './PrototypeLaserPresentation';
import { PrototypeMissilePresentation } from './PrototypeMissilePresentation';
import { PrototypeZapperPresentation } from './PrototypeZapperPresentation';

/** Shows every hazard of the logical generated-spawn window as long as it is part of it. */
export class GeneratedHazardPresentation {
  private readonly lasers = new Map<string, PrototypeLaserPresentation>();
  private readonly missiles = new Map<string, PrototypeMissilePresentation>();
  private readonly spikes = new Map<string, MoltenSpikePresentation>();
  /** Glow of the flying rockets, until the next frame. */
  private readonly nozzles: Readonly<ScreenPoint>[] = [];
  private readonly smoke: MissileSmoke;
  private readonly zapperPresentation: PrototypeZapperPresentation;
  private readonly zapperSpawns: LogicalHazardSpawnInstance[] = [];
  private destroyed = false;

  constructor(private readonly scene: Scene) {
    this.smoke = new MissileSmoke(scene);
    this.zapperPresentation = new PrototypeZapperPresentation(scene);
  }

  sync(
    spawns: ReadonlyArray<Readonly<LogicalHazardSpawnInstance>>,
    runState: Readonly<RunMotionState>,
    playerScreenX: number,
    telegraphedHazards: Readonly<TelegraphedHazardSimulationState>,
    offsetY: number,
    timedZappers: Readonly<TimedZapperSimulationState>,
  ): void {
    if (this.destroyed) return;

    const { width, zoom } = this.scene.cameras.main;
    const viewWidth = width / zoom;
    const retained = new Set<string>();
    this.nozzles.length = 0;
    this.zapperSpawns.length = 0;

    for (const spawn of spawns) {
      if (isPrototypeZapperHazard(spawn)) {
        this.zapperSpawns.push(spawn);
        continue;
      }

      const identity = getLogicalHazardSpawnIdentity(spawn);
      retained.add(identity);
      if (spawn.type === 'molten-spike') {
        let spike = this.spikes.get(identity);
        if (!spike) {
          spike = new MoltenSpikePresentation(this.scene, spawn);
          this.spikes.set(identity, spike);
        }
        spike.render(runState, playerScreenX, offsetY);
        continue;
      }
      if (isPrototypeLaserHazard(spawn)) {
        let laser = this.lasers.get(identity);
        if (!laser) {
          laser = new PrototypeLaserPresentation(this.scene, spawn);
          this.lasers.set(identity, laser);
        }
        laser.render(getTimedLaserLifecycle(telegraphedHazards, spawn), offsetY, viewWidth);
        continue;
      }

      let missile = this.missiles.get(identity);
      if (!missile) {
        missile = new PrototypeMissilePresentation(this.scene, spawn);
        this.missiles.set(identity, missile);
      }
      missile.render(runState, playerScreenX, telegraphedHazards, offsetY, viewWidth);
      const { nozzle } = missile;
      if (nozzle) this.nozzles.push(nozzle);
      missile.smokeEnd = nozzle
        ? this.smoke.trail(
            missile.smokeEnd,
            { runDistance: runState.distance + nozzle.x - playerScreenX, y: nozzle.y },
            runState.simulationSeconds ?? 0,
          )
        : null;
    }
    this.smoke.render(runState, playerScreenX);
    this.zapperPresentation.render(
      this.zapperSpawns,
      runState,
      playerScreenX,
      timedZappers,
      offsetY,
      viewWidth,
    );

    for (const presentations of [this.lasers, this.missiles, this.spikes]) {
      for (const [identity, presentation] of presentations) {
        if (retained.has(identity)) continue;
        presentation.destroy();
        presentations.delete(identity);
      }
    }
  }

  getPrimitivePresentationCount(): number {
    return this.missiles.size;
  }

  getLaserPresentationCount(): number {
    return this.lasers.size;
  }

  getZapperPresentationCount(): number {
    return this.zapperSpawns.length;
  }

  getPresentedHazardCount(): number {
    return this.missiles.size + this.spikes.size + this.lasers.size + this.zapperSpawns.length;
  }

  /** Where the flying rockets burn on the screen. */
  getNozzles(): ReadonlyArray<Readonly<ScreenPoint>> {
    return this.nozzles;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    for (const presentations of [this.lasers, this.missiles, this.spikes]) {
      for (const presentation of presentations.values()) presentation.destroy();
      presentations.clear();
    }
    this.zapperSpawns.length = 0;
    this.smoke.destroy();
    this.zapperPresentation.destroy();
  }
}
