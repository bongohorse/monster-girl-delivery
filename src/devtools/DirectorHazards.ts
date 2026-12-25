import type { ViewportSnapshot } from '../core/ViewportService';
import { BEHIND_COURIER_DISTANCE, getPrototypePlayerX } from '../game/PrototypeFlightLayout';
import { DIRECTOR_LASER_VARIANTS } from '../generation/DirectorLaserCatalog';
import {
  DIRECTOR_ZAPPER_GROUPS,
  DIRECTOR_ZAPPER_PERFORMANCE_PRESET,
  DIRECTOR_ZAPPER_VARIANTS,
} from '../generation/DirectorZapperCatalog';
import type { HazardPattern } from '../generation/HazardPattern';
import {
  M6_MOLTEN_SPIKE_TRIAL,
  selectMoltenSpikeHeightCatalog,
} from '../generation/M6MoltenSpikeTrial';
import type { LogicalHazardSpawnInstance } from '../generation/PatternSpawnScheduler';
import { PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS } from '../generation/PatternValidator';
import { PROTOTYPE_MISSILE_PATTERN } from '../generation/PrototypeHazardPatternFixtures';
import { createRunGenerationState, stepRunGeneration } from '../generation/RunGenerationState';
import type { SeedInput } from '../generation/SeededPrng';
import { isTelegraphLive } from '../hazards/RetainedTelegraphs';
import type { TelegraphedHazardSimulationState } from '../hazards/TelegraphedHazardSimulation';

/** Buttons that walk through a list, one variant per press. */
const VARIANTS = {
  laser: DIRECTOR_LASER_VARIANTS,
  zapper: DIRECTOR_ZAPPER_VARIANTS,
  'zapper-group': DIRECTOR_ZAPPER_GROUPS,
};

export type DirectorHazardKind = keyof typeof VARIANTS | 'missile' | 'spike' | 'zapper-benchmark';

const OFFSCREEN_PADDING = 24;
/** Lasers and missiles warn from the edge of the screen; everything else has to fly in. */
const WARNING_KINDS: ReadonlyArray<DirectorHazardKind> = ['laser', 'missile'];
const WARNING_EDGE_MARGIN = 96;
const MINIMUM_WARNING_LEAD = 160;

/** Hazards the Director places by hand, next to those of the generated course of one run. */
export class DirectorHazards {
  private spawns: ReadonlyArray<Readonly<LogicalHazardSpawnInstance>> = [];
  private nextVariant = { laser: 0, zapper: 0, 'zapper-group': 0 };
  private serial = 0;
  private spikeGeneration: ReturnType<typeof createRunGenerationState>;

  constructor(seed: SeedInput) {
    this.spikeGeneration = createRunGenerationState(seed);
  }

  getSpawns(): ReadonlyArray<Readonly<LogicalHazardSpawnInstance>> {
    return this.spawns;
  }

  spawn(kind: DirectorHazardKind, runDistance: number, viewport: Readonly<ViewportSnapshot>): void {
    const pattern = this.selectPattern(kind);
    const playerX = getPrototypePlayerX(viewport);
    const safeRight = viewport.width - Math.min(viewport.width, viewport.safeArea.right);
    const screenLeft = WARNING_KINDS.includes(kind)
      ? Math.max(playerX + MINIMUM_WARNING_LEAD, safeRight - WARNING_EDGE_MARGIN)
      : viewport.width + OFFSCREEN_PADDING;
    const patternLeft = Math.min(...pattern.entries.map((entry) => entry.hitbox.left));
    const start = Math.max(0, runDistance + screenLeft - playerX - patternLeft);
    this.serial += 1;
    this.spawns = [
      ...this.spawns,
      ...pattern.entries.map((entry, patternEntryIndex) => ({
        behavior: entry.behavior,
        entryId: entry.id,
        hitbox: {
          ...entry.hitbox,
          left: start + entry.hitbox.left,
          right: start + entry.hitbox.right,
        },
        patternEntryIndex,
        patternId: `${pattern.id}:director-${this.serial}`,
        runDistance: start + entry.hitbox.left,
        type: entry.type,
      })),
    ];
  }

  /** Takes everything away and starts the variants from the beginning. */
  clear(): void {
    this.spawns = [];
    this.nextVariant = { laser: 0, zapper: 0, 'zapper-group': 0 };
  }

  remove(isRemoved: (spawn: Readonly<LogicalHazardSpawnInstance>) => boolean): void {
    this.spawns = this.spawns.filter((spawn) => !isRemoved(spawn));
  }

  /** Forgets what is behind her, except warnings and beams that are not over yet. */
  prune(telegraphs: Readonly<TelegraphedHazardSimulationState>, runDistance: number): void {
    if (this.spawns.length === 0) return;
    this.remove(
      (spawn) =>
        spawn.hitbox.right < runDistance - BEHIND_COURIER_DISTANCE &&
        !isTelegraphLive(telegraphs, spawn),
    );
  }

  private selectPattern(kind: DirectorHazardKind): Readonly<HazardPattern> {
    switch (kind) {
      case 'missile':
        return PROTOTYPE_MISSILE_PATTERN;
      case 'spike':
        return this.selectSpike();
      case 'zapper-benchmark':
        return DIRECTOR_ZAPPER_PERFORMANCE_PRESET.pattern;
      default: {
        const variants = VARIANTS[kind];
        const variant = variants[this.nextVariant[kind] % variants.length];
        if (!variant) throw new RangeError(`The Director has no ${kind}.`);
        this.nextVariant[kind] += 1;
        return variant.pattern;
      }
    }
  }

  /** Spikes hang at a height the seed decides. */
  private selectSpike(): Readonly<HazardPattern> {
    const [pattern] = selectMoltenSpikeHeightCatalog(
      [M6_MOLTEN_SPIKE_TRIAL],
      PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS,
      this.spikeGeneration.prngState,
    );
    if (!pattern) throw new RangeError('The Director has no spike.');
    this.spikeGeneration = stepRunGeneration(this.spikeGeneration).state;
    return pattern;
  }
}
