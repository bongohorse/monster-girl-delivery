import type { Scene } from 'phaser';
import type { PrototypeVerticalOffsetOrProjection } from '../game/PrototypeFlightLayout';
import {
  getLogicalHazardSpawnIdentity,
  type LogicalHazardSpawnInstance,
} from '../generation/PatternSpawnScheduler';
import { isPrototypeLaserHazard } from '../hazards/PrototypeLaserHazard';
import { isPrototypeZapperHazard } from '../hazards/PrototypeZapperHazard';
import {
  getPrototypeMissileLaunchRelativeLeft,
  getTelegraphedHazardLifecycle,
  getTimedLaserLifecycle,
  type TelegraphedHazardSimulationState,
} from '../hazards/TelegraphedHazardSimulation';
import type { RunMotionState } from '../systems/RunMotionSimulation';
import { MissileSmoke, type SmokeSource } from './MissileSmoke';
import { MoltenSpikePresentation } from './MoltenSpikePresentation';
import { PrototypeHazardPresentation, type ScreenPlace } from './PrototypeHazardPresentation';
import { PrototypeLaserPresentation } from './PrototypeLaserPresentation';
import {
  PrototypeZapperPresentation,
  type PrototypeZapperPresentationStateSources,
} from './PrototypeZapperPresentation';

interface ActiveHazardPresentation {
  readonly presentation: PrototypeHazardPresentation;
  /** Where the smoke of its rocket ends so far. */
  smokeEnd: Readonly<SmokeSource> | null;
}

/** Synchronizes temporary Phaser graphics to the authoritative logical generated-spawn window. */
export class GeneratedHazardPresentation {
  private readonly active = new Map<string, ActiveHazardPresentation>();
  private readonly spikeActive = new Map<string, MoltenSpikePresentation>();
  private readonly laserActive = new Map<string, PrototypeLaserPresentation>();
  /** Glow of the flying rockets, until the next frame. */
  private readonly nozzles: Readonly<ScreenPlace>[] = [];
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
    verticalProjection: PrototypeVerticalOffsetOrProjection = 0,
    zapperStateSources?: Readonly<PrototypeZapperPresentationStateSources>,
  ): void {
    if (this.destroyed) {
      return;
    }

    this.nozzles.length = 0;
    const retainedIdentities = new Set<string>();
    const retainedSpikeIdentities = new Set<string>();
    const retainedLaserIdentities = new Set<string>();
    this.zapperSpawns.length = 0;

    for (const spawn of spawns) {
      if (isPrototypeZapperHazard(spawn)) {
        this.zapperSpawns.push(spawn);
        continue;
      }

      const identity = getLogicalHazardSpawnIdentity(spawn);
      if (spawn.type === 'molten-spike') {
        retainedSpikeIdentities.add(identity);
        let presentation = this.spikeActive.get(identity);
        if (!presentation) {
          presentation = new MoltenSpikePresentation(this.scene, spawn);
          this.spikeActive.set(identity, presentation);
        }
        presentation.render(runState, playerScreenX, verticalProjection);
        continue;
      }
      if (isPrototypeLaserHazard(spawn)) {
        retainedLaserIdentities.add(identity);
        let presentation = this.laserActive.get(identity);
        if (!presentation) {
          presentation = new PrototypeLaserPresentation(this.scene, spawn);
          this.laserActive.set(identity, presentation);
        }
        presentation.render(
          runState,
          playerScreenX,
          getTimedLaserLifecycle(telegraphedHazards, spawn),
          verticalProjection,
        );
        continue;
      }

      retainedIdentities.add(identity);
      let active = this.active.get(identity);

      if (!active) {
        active = {
          presentation: new PrototypeHazardPresentation(this.scene, spawn),
          smokeEnd: null,
        };
        this.active.set(identity, active);
      }

      active.presentation.render(
        runState,
        playerScreenX,
        getTelegraphedHazardLifecycle(telegraphedHazards, spawn),
        verticalProjection,
        getPrototypeMissileLaunchRelativeLeft(telegraphedHazards, spawn),
      );
      const nozzle = active.presentation.getMissileNozzle();
      if (nozzle) this.nozzles.push(nozzle);
      active.smokeEnd =
        nozzle === null
          ? null
          : this.smoke.trail(
              active.smokeEnd,
              { runDistance: runState.distance + nozzle.x - playerScreenX, y: nozzle.y },
              runState.simulationSeconds ?? 0,
            );
    }
    this.smoke.render(runState, playerScreenX);

    this.zapperPresentation.render(
      this.zapperSpawns,
      runState,
      playerScreenX,
      verticalProjection,
      zapperStateSources,
    );

    for (const [identity, active] of this.active) {
      if (retainedIdentities.has(identity)) {
        continue;
      }

      active.presentation.destroy();
      this.active.delete(identity);
    }
    for (const [identity, presentation] of this.spikeActive) {
      if (retainedSpikeIdentities.has(identity)) continue;
      presentation.destroy();
      this.spikeActive.delete(identity);
    }

    for (const [identity, presentation] of this.laserActive) {
      if (retainedLaserIdentities.has(identity)) {
        continue;
      }
      presentation.destroy();
      this.laserActive.delete(identity);
    }
  }

  getPrimitivePresentationCount(): number {
    return this.active.size;
  }

  getLaserPresentationCount(): number {
    return this.laserActive.size;
  }

  getZapperPresentationCount(): number {
    return this.zapperSpawns.length;
  }

  getPresentedHazardCount(): number {
    return (
      this.active.size + this.spikeActive.size + this.laserActive.size + this.zapperSpawns.length
    );
  }

  /** Where the flying rockets burn on the screen. */
  getNozzles(): ReadonlyArray<Readonly<ScreenPlace>> {
    return this.nozzles;
  }

  destroy(): void {
    if (this.destroyed) {
      return;
    }

    this.destroyed = true;

    for (const active of this.active.values()) {
      active.presentation.destroy();
    }
    for (const presentation of this.spikeActive.values()) {
      presentation.destroy();
    }
    for (const presentation of this.laserActive.values()) {
      presentation.destroy();
    }

    this.active.clear();
    this.spikeActive.clear();
    this.laserActive.clear();
    this.zapperSpawns.length = 0;
    this.smoke.destroy();
    this.zapperPresentation.destroy();
  }
}
