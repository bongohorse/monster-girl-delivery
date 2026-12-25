import { Input, Scale, Scene, Scenes } from 'phaser';
import { readHazardSoundscape } from '../../audio/HazardSoundscape';
import type { AppServices } from '../../core/AppServices';
import type { LifecycleListener } from '../../core/LifecycleService';
import { PhaserLifecycleAdapter } from '../../core/PhaserLifecycleAdapter';
import {
  readSafeAreaInsets,
  ViewportService,
  type ViewportSnapshot,
  watchSafeAreaInsets,
} from '../../core/ViewportService';
import { DiagnosticsAccess } from '../../devtools/DiagnosticsAccess';
import { DiagnosticsGestureOverlay } from '../../devtools/DiagnosticsGestureOverlay';
import { DirectorDebugOverlay } from '../../devtools/DirectorDebugOverlay';
import { DirectorPanel } from '../../devtools/DirectorPanel';
import { DirectorPerformanceHud } from '../../devtools/DirectorPerformanceHud';
import { DirectorRunControls } from '../../devtools/DirectorRunControls';
import { DirectorTuningControls } from '../../devtools/DirectorTuningControls';
import {
  type MemoryEvidenceResult,
  MemoryEvidenceSampler,
} from '../../devtools/MemoryEvidenceSampler';
import {
  createPerformanceEvidenceReport,
  type PerformanceEvidenceCaptureMetadata,
  type PerformanceEvidenceReport,
  type PerformanceRuntimeMetrics,
  serializePerformanceEvidenceReport,
} from '../../devtools/PerformanceEvidence';
import type { PerformanceSnapshot } from '../../devtools/PerformanceSampler';
import { CityBackdropPresentation } from '../../entities/CityBackdropPresentation';
import {
  type CrashPlan,
  planCrash,
  resolveTumble,
  type TumblePose,
} from '../../entities/CourierTumble';
import { CrashPresentation } from '../../entities/CrashPresentation';
import { DragonMountPresentation } from '../../entities/DragonMountPresentation';
import { FirstDeliveryPresentation } from '../../entities/FirstDeliveryPresentation';
import { DISTRICTS } from '../../entities/GameArt';
import { GeneratedCollectiblePresentation } from '../../entities/GeneratedCollectiblePresentation';
import { GeneratedHazardPresentation } from '../../entities/GeneratedHazardPresentation';
import { getBlastPoints, getHazardSpans, type ScreenPoint } from '../../entities/HazardPlaces';
import { isBankCoinDrawn, PiggyBankPresentation } from '../../entities/PiggyBankPresentation';
import { PrototypePlayerPresentation } from '../../entities/PrototypePlayerPresentation';
import { StreetLifePresentation } from '../../entities/StreetLifePresentation';
import { type StreetLight, StreetLights } from '../../entities/StreetLights';
import { DIRECTOR_LASER_VARIANTS } from '../../generation/DirectorLaserCatalog';
import {
  DIRECTOR_ZAPPER_GROUPS,
  DIRECTOR_ZAPPER_PERFORMANCE_PRESET,
  DIRECTOR_ZAPPER_PERFORMANCE_PRESET_ID,
  DIRECTOR_ZAPPER_VARIANTS,
} from '../../generation/DirectorZapperCatalog';
import type { EncounterStreamObservation } from '../../generation/EncounterStreamObservation';
import { createFirstDeliveryRoute } from '../../generation/FirstDeliveryRoute';
import { PROTOTYPE_PATTERN_REACHABILITY_CONTEXT } from '../../generation/FlightReachability';
import {
  getLogicalCollectibleSpawnIdentity,
  getNextGeneratedCollectiblePruneDistance,
  type LogicalCollectibleSpawnInstance,
  reconcileGeneratedCollectibles,
} from '../../generation/GeneratedCollectibles';
import {
  advanceGeneratedHazardStream,
  clearHazardStream,
  createGeneratedHazardStream,
  type GeneratedHazardStreamState,
  PROTOTYPE_LIVE_RUN_SEED,
  planGeneratedHazardMotion,
  removeStreamHazards,
} from '../../generation/GeneratedHazardStream';
import type { HazardPattern } from '../../generation/HazardPattern';
import { PROTOTYPE_LIVE_ENCOUNTER_POLICY_CONFIG } from '../../generation/LiveEncounterPolicy';
import { LIVE_PROTECTED_INTERVALS } from '../../generation/LiveProtectedIntervals';
import {
  M6_MOLTEN_SPIKE_TRIAL,
  PROTOTYPE_M6_TRIAL_HAZARD_PATTERN_CATALOG,
  selectMoltenSpikeHeightCatalog,
} from '../../generation/M6MoltenSpikeTrial';
import {
  getLogicalHazardSpawnIdentity,
  type LogicalHazardSpawnInstance,
} from '../../generation/PatternSpawnScheduler';
import { PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS } from '../../generation/PatternValidator';
import { PROTOTYPE_MISSILE_PATTERN } from '../../generation/PrototypeHazardPatternFixtures';
import { createRunGenerationState, stepRunGeneration } from '../../generation/RunGenerationState';
import { isTelegraphedHazardBehavior } from '../../hazards/HazardArchetype';
import type { TelegraphedHazardTarget } from '../../hazards/TelegraphedHazardLifecycle';
import {
  createTelegraphedHazardSimulationState,
  getCollisionHazardsForTelegraphedSimulation,
  getTelegraphedHazardLifecycle,
  stepTelegraphedHazardSimulation,
  type TelegraphedHazardSimulationState,
} from '../../hazards/TelegraphedHazardSimulation';
import {
  createTimedZapperSimulationState,
  getCollisionHazardsForTimedZapperSimulation,
  stepTimedZapperSimulation,
  type TimedZapperSimulationState,
} from '../../hazards/TimedZapperSimulation';
import { PhaserInputAdapter } from '../../input/PhaserInputAdapter';
import {
  blastHazardStream,
  hasDragonBlasted,
  isDestroyedByDragonBlast,
  keepCoinsBeforeNextEncounter,
} from '../../systems/DragonBlast';
import { isDragonBreathingFire, resolveFlightControl } from '../../systems/DragonBreath';
import {
  DRAGON_LANTERN_HALF_SIZE,
  getDragonLantern,
  isShieldedByDragon,
  splitMotionAtLantern,
} from '../../systems/DragonMount';
import {
  createPrototypePlayerHitbox,
  createPrototypeZapperCollisionWorkCounters,
  type PrototypeZapperCollisionWorkCounters,
} from '../../systems/HazardCollision';
import type { ParcelDeliveryRoute } from '../../systems/ParcelDelivery';
import { mergePiggyBankCoins } from '../../systems/PiggyBank';
import {
  createPrototypeBroadphaseWorkCounters,
  type PrototypeBroadphaseWorkCounters,
  resetPrototypeBroadphaseWorkCounters,
} from '../../systems/PrototypeBroadphaseWork';
import { PROTOTYPE_COIN_MAGNET_REACH } from '../../systems/PrototypeCollectibles';
import {
  createPrototypeDeathRetryState,
  enterPrototypeFailState,
  PROTOTYPE_FAIL_STATE_DURATION_SECONDS,
  type PrototypeDeathRetryState,
  stepPrototypeDeathRetryState,
} from '../../systems/PrototypeDeathRetryFlow';
import type { PrototypeRunResultSnapshot } from '../../systems/PrototypeRunResult';
import {
  createPrototypeRunState,
  type PrototypeRunState,
  stepPrototypeRun,
} from '../../systems/PrototypeRunSimulation';

import { type RunMotionState, stepRunMotion } from '../../systems/RunMotionSimulation';
import { stepVerticalFlight } from '../../systems/VerticalFlightSimulation';
import {
  BEHIND_COURIER_DISTANCE,
  getPrototypePlayerX,
  getPrototypeVerticalProjection,
  PROTOTYPE_LOGICAL_FLIGHT_BOUNDS,
  projectLogicalYToScreen,
} from '../PrototypeFlightLayout';
import { getLogicalViewportFromBacking } from '../RenderResolution';
import { RunShowcase } from '../RunShowcase';
import { getStreetTop } from '../Stage';
import { StartPlace } from '../StartPlace';

const DIRECTOR_NORMAL_PERFORMANCE_PRESET_ID = 'normal-run-v1';
const DIRECTOR_MEMORY_EVIDENCE_PRESET_ID = 'allocation-long-run-v1';
const DIRECTOR_ZAPPER_OFFSCREEN_PADDING = 24;
/** 1,000 m in logical run units. */
const DIRECTOR_SKIP_DISTANCE = 10_000;
const DIRECTOR_LAST_PERFORMANCE_EVIDENCE_STORAGE_KEY = 'mgd:last-performance-evidence';
const DIRECTOR_LAST_MEMORY_EVIDENCE_STORAGE_KEY = 'mgd:last-memory-evidence';
/** Lets her roll and slide out before the result card comes up. */
const RESULT_DELAY_SECONDS = 1.4;
/** From here on a press skips the slide and the counting. Earlier ones still belong to the run. */
const RESULT_SKIP_SECONDS = 0.6;
/** Counts the deliveries one by one once the card is open. */
const DELIVERY_RESULT_REVEAL_SECONDS = 0.45;
const TITLE_DRIFT_SPEED = 190;
/** She stays in sight behind a gate, with her jets and the back of her dragon. */
const COURIER_RADIUS = 40;

type StreetGlow = Pick<StreetLight, 'color' | 'intensity' | 'radius'>;
const STREET_GLOWS = {
  fire: { color: 0xffb83c, intensity: 5, radius: 330 },
  jet: { color: 0xffc85a, intensity: 2.6, radius: 190 },
  rocket: { color: 0xffa03c, intensity: 3.6, radius: 230 },
} as const satisfies Readonly<Record<string, StreetGlow>>;
/** PROTOTYPE count before a paused run continues: 3, 2, 1. */
const RESUME_BEATS = 3;
const RESUME_BEAT_SECONDS = 0.45;
/** A stuttering first frame after the return must not swallow a number. */
const MAXIMUM_RESUME_STEP_SECONDS = 0.25;
const DIRECTOR_BAR_CLEARANCE = 34;
const revealedDeliveryCount = (
  result: Readonly<PrototypeRunResultSnapshot>,
  aftermath: Readonly<PrototypeDeathRetryState>,
): number => {
  if (aftermath.phase === 'retry-ready') return result.deliveryCount;
  const shownSeconds = Math.max(0, aftermath.elapsedSeconds - RESULT_DELAY_SECONDS);
  const progress = Math.min(1, shownSeconds / DELIVERY_RESULT_REVEAL_SECONDS);
  return Math.floor(result.deliveryCount * progress * progress);
};
const selectNewRunSeed = (currentSeed: number | undefined): number => {
  const entropy = new Uint32Array(1);
  globalThis.crypto.getRandomValues(entropy);
  const selectedSeed = entropy[0];

  if (selectedSeed === undefined) {
    throw new Error('Run seed selection did not produce a seed.');
  }

  return selectedSeed === currentSeed ? (selectedSeed + 1) >>> 0 : selectedSeed;
};
const createLiveHazardStreamContext = (
  flightTuning: ReturnType<AppServices['flightTuning']['getSnapshot']>,
  observeEncounter?: (observation: Readonly<EncounterStreamObservation>) => void,
) =>
  Object.freeze({
    baseFlightTuning: flightTuning,
    catalog: PROTOTYPE_M6_TRIAL_HAZARD_PATTERN_CATALOG,
    constraints: PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS,
    observeEncounter,
    protectedIntervals: LIVE_PROTECTED_INTERVALS,
    policy: PROTOTYPE_LIVE_ENCOUNTER_POLICY_CONFIG,
    reachability: Object.freeze({
      flightState: PROTOTYPE_PATTERN_REACHABILITY_CONTEXT.flightState,
      flightTuning,
      playerExtents: PROTOTYPE_PATTERN_REACHABILITY_CONTEXT.playerExtents,
    }),
  });

const createDirectorManualSpawns = (
  pattern: Readonly<HazardPattern>,
  patternStartDistance: number,
  serial: number,
): ReadonlyArray<Readonly<LogicalHazardSpawnInstance>> => {
  if (pattern.entries.length === 0) {
    throw new TypeError(`Director hazard pattern must contain at least one entry: ${pattern.id}`);
  }

  return Object.freeze(
    pattern.entries.map((entry, patternEntryIndex) => {
      const left = patternStartDistance + entry.hitbox.left;
      const right = patternStartDistance + entry.hitbox.right;
      if (!Number.isFinite(left) || !Number.isFinite(right)) {
        throw new RangeError('Director hazard spawn coordinates must remain finite.');
      }

      return Object.freeze({
        behavior: entry.behavior,
        entryId: entry.id,
        hitbox: Object.freeze({ ...entry.hitbox, left, right }),
        patternEntryIndex,
        patternId: `${pattern.id}:director-${serial}`,
        ...(entry.reactionPolicy === undefined ? {} : { reactionPolicy: entry.reactionPolicy }),
        runDistance: left,
        type: entry.type,
      });
    }),
  );
};

export class Foundation extends Scene {
  /** Latched as soon as a run was easier than a player's run; such runs never set a record. */
  private assistedRun = false;
  private awaitingStart = false;
  private resultShown = false;
  private showcase?: RunShowcase;
  private startPlace = new StartPlace(DISTRICTS.length);
  private titleSeconds = 0;
  private diagnosticsBadge?: Phaser.GameObjects.Text;
  private diagnosticsAccess?: DiagnosticsAccess;
  private diagnosticsGestureOverlay?: DiagnosticsGestureOverlay;
  private diagnosticsGestureHideAt: number | null = null;
  private diagnosticsTouchRetryPending = false;
  private productionDiagnosticsEnabled = false;
  private viewportService?: ViewportService;
  private stopWatchingSafeArea?: () => void;
  private directorDebugOverlay?: DirectorDebugOverlay;
  private directorPanel?: DirectorPanel;
  private directorPerformanceHud?: DirectorPerformanceHud;
  private directorBroadphaseWorkCounters?: PrototypeBroadphaseWorkCounters;
  private directorZapperCollisionWorkCounters?: PrototypeZapperCollisionWorkCounters;
  private directorRunControls?: DirectorRunControls;
  private directorTuningControls?: DirectorTuningControls;
  private inputAdapter?: PhaserInputAdapter;
  private lifecycleAdapter?: PhaserLifecycleAdapter;
  private collectibleSpawns: ReadonlyArray<Readonly<LogicalCollectibleSpawnInstance>> =
    Object.freeze([]);
  private collectibleScheduledPatternCount = -1;
  private nextCollectiblePruneDistance: number | null = null;
  private generatedCollectiblePresentation?: GeneratedCollectiblePresentation;
  private dragonMountPresentation?: DragonMountPresentation;
  private firstDeliveryPresentation?: FirstDeliveryPresentation;
  private deliveryRoute?: Readonly<ParcelDeliveryRoute>;
  private deliveryRouteIndex = 0;
  private generatedHazardPresentation?: GeneratedHazardPresentation;
  private hazardStream?: Readonly<GeneratedHazardStreamState>;
  private cachedHazardStreamContext?: ReturnType<typeof createLiveHazardStreamContext>;
  private cachedHazardStreamContextFlightTuning?: ReturnType<
    AppServices['flightTuning']['getSnapshot']
  >;
  private cachedHazardStreamContextObserver?: (
    observation: Readonly<EncounterStreamObservation>,
  ) => void;
  private cachedRunMotionTuning?: Readonly<{ baseScrollSpeed: number }>;
  private playerPresentation?: PrototypePlayerPresentation;
  private cityBackdropPresentation?: CityBackdropPresentation;
  private streetLifePresentation?: StreetLifePresentation;
  private crashPresentation?: CrashPresentation;
  /** Beats until a paused run continues, or null while nobody has asked for it. */
  private resumeBeats: number | null = null;
  private piggyBankPresentation?: PiggyBankPresentation;
  /** Seconds since the hit, for the presentation of the crash only. */
  private aftermathSeconds = 0;
  private crashPlan: Readonly<CrashPlan> | null = null;
  private readonly streetLights = new StreetLights();
  /** Presentation clock of residents and other scenery. */
  private scenerySeconds = 0;
  private renderedScenerySeconds = 0;
  private telegraphedHazardState: Readonly<TelegraphedHazardSimulationState> =
    createTelegraphedHazardSimulationState();
  private timedZapperState: Readonly<TimedZapperSimulationState> =
    createTimedZapperSimulationState();
  private runState: PrototypeRunState = {
    phase: 'running',
    motion: { distance: 0 },
    flight: { positionY: 0, velocityY: 0 },
  };
  private deathRetryState: Readonly<PrototypeDeathRetryState> = createPrototypeDeathRetryState();
  /** Where hazards burst since the last frame was shown. */
  private blastPoints: ReadonlyArray<ScreenPoint> = [];
  private burnPoints: ReadonlyArray<ScreenPoint> = [];
  private retainedGeneratedTelegraphedHazards: ReadonlyArray<Readonly<LogicalHazardSpawnInstance>> =
    Object.freeze([]);
  private directorManualHazards: ReadonlyArray<Readonly<LogicalHazardSpawnInstance>> =
    Object.freeze([]);
  private directorGodModeEnabled = false;
  private directorAutoHazardsEnabled = true;
  private directorSimulationFrozen = false;
  private directorWireframesEnabled = false;
  private directorPerformancePresetId: string | null = null;
  private memoryEvidenceSampler?: MemoryEvidenceSampler;
  private memoryEvidenceStartRuntime?: Readonly<PerformanceRuntimeMetrics>;
  private memoryEvidenceStartViewport?: ReturnType<ViewportService['getSnapshot']>;
  private memoryEvidenceStartFlightTuning?: ReturnType<AppServices['flightTuning']['getSnapshot']>;
  private memoryEvidenceStartRunMotion?: ReturnType<AppServices['runMotion']['getSnapshot']>;
  private memoryEvidenceCompleted = false;
  private directorHazardSerial = 0;
  private directorSpikeGeneration = createRunGenerationState(PROTOTYPE_LIVE_RUN_SEED);
  private directorLaserVariantIndex = 0;
  private directorZapperVariantIndex = 0;
  private directorZapperGroupIndex = 0;
  private shutdownHandled = false;
  /** CSS pixels per logical stage unit. */
  private stageCssScale = 1;

  constructor(
    private readonly services: AppServices,
    private readonly directorMode: boolean,
  ) {
    super('Foundation');
  }

  create() {
    this.shutdownHandled = false;
    this.directorZapperCollisionWorkCounters = undefined;
    this.clearRuntimeCaches();
    this.deathRetryState = createPrototypeDeathRetryState();
    this.retainedGeneratedTelegraphedHazards = Object.freeze([]);
    this.timedZapperState = createTimedZapperSimulationState();
    const renderViewport = getLogicalViewportFromBacking(
      this.scale.width,
      this.scale.height,
      this.scale.zoom,
    );
    this.cameras.main.setOrigin(0, 0).setZoom(renderViewport.renderScale);
    this.stageCssScale = renderViewport.cssScale;

    this.viewportService = new ViewportService(
      renderViewport.width,
      renderViewport.height,
      this.readStageSafeArea(),
    );
    if (!import.meta.env.DEV) {
      this.initializeProductionDiagnostics();
    }

    this.inputAdapter = new PhaserInputAdapter(this, this.services.input);
    this.lifecycleAdapter = new PhaserLifecycleAdapter(this.game, this.services.lifecycle);

    if (import.meta.env.DEV && this.directorMode) {
      this.createDirectorTools(true);
    } else if (this.productionDiagnosticsEnabled) {
      this.createDirectorTools(false);
    }

    const viewport = this.viewportService.getSnapshot();
    this.runState = createPrototypeRunState(PROTOTYPE_LOGICAL_FLIGHT_BOUNDS);
    this.deliveryRouteIndex = 0;
    this.deliveryRoute = createFirstDeliveryRoute(PROTOTYPE_LOGICAL_FLIGHT_BOUNDS);
    this.hazardStream = createGeneratedHazardStream(
      PROTOTYPE_LIVE_RUN_SEED,
      this.getCachedLiveHazardStreamContext(this.services.flightTuning.getSnapshot()),
      this.services.runMotion.getSnapshot(),
    );
    this.collectibleSpawns = Object.freeze([]);
    this.collectibleScheduledPatternCount = -1;
    this.nextCollectiblePruneDistance = null;
    this.reconcileCollectiblesIfNeeded(true);
    const initialHazards = this.getActiveHazardSpawns();
    this.telegraphedHazardState = stepTelegraphedHazardSimulation(
      createTelegraphedHazardSimulationState(),
      initialHazards,
      0,
      {
        positionY: this.runState.flight.positionY,
        runDistance: this.runState.motion.distance,
      },
    );
    this.timedZapperState = stepTimedZapperSimulation(
      createTimedZapperSimulationState(),
      initialHazards,
      0,
      this.runState.motion.distance,
    );
    this.services.input.releaseAll();
    this.startPlace = new StartPlace(DISTRICTS.length);
    this.cityBackdropPresentation = new CityBackdropPresentation(this);
    this.streetLifePresentation = new StreetLifePresentation(this);
    this.crashPresentation = new CrashPresentation(this);
    this.piggyBankPresentation = new PiggyBankPresentation(this);
    this.generatedCollectiblePresentation = new GeneratedCollectiblePresentation(this);
    this.firstDeliveryPresentation = new FirstDeliveryPresentation(this);
    this.dragonMountPresentation = new DragonMountPresentation(this);
    this.generatedHazardPresentation = new GeneratedHazardPresentation(this);
    const initialProjection = getPrototypeVerticalProjection(viewport);
    this.playerPresentation = new PrototypePlayerPresentation(
      this,
      getPrototypePlayerX(viewport),
      projectLogicalYToScreen(this.runState.flight.positionY, initialProjection),
    );
    this.cameras.main.setBackgroundColor(0x121426);
    this.showcase = new RunShowcase(this, this.services, {
      onPauseToggle: this.handlePauseToggle,
      onPlaceChoice: this.handlePlaceChoice,
    });
    this.services.lifecycle.setListener(this.handleLifecycleChange);
    // A page opened in portrait is already paused, before anything listened.
    this.services.audio.setPaused(this.services.lifecycle.isPaused());
    this.resultShown = false;
    this.titleSeconds = 0;
    this.assistedRun = false;
    // Director sessions start in the run; players get the title once and retry without it.
    this.awaitingStart = !this.directorMode;
    if (this.awaitingStart) this.showcase.showTitle();
    else this.showcase.beginRun(false);

    this.syncDiagnosticsBadge();

    this.scale.on(Scale.Events.RESIZE, this.handleResize);
    this.stopWatchingSafeArea = watchSafeAreaInsets(
      document.getElementById('safe-area-probe'),
      this.handleSafeAreaChange,
    );
    this.events.once(Scenes.Events.SHUTDOWN, this.handleShutdown);
    this.layout(viewport);
  }

  update(time: number, delta: number) {
    if (!this.viewportService || !this.playerPresentation || !this.hazardStream) {
      return;
    }

    const normalizedSimulationDeltaSeconds = this.services.time.update(delta);
    const simulationDeltaSeconds = this.directorSimulationFrozen
      ? 0
      : normalizedSimulationDeltaSeconds;
    const viewport = this.viewportService.getSnapshot();
    const directorLifecycle =
      this.directorPerformanceHud || this.directorPanel
        ? this.services.lifecycle.getSnapshot()
        : undefined;

    const discardCurrentPerformanceSample =
      directorLifecycle?.paused === false && delta > 0 && normalizedSimulationDeltaSeconds === 0;
    if (this.directorPerformanceHud && directorLifecycle) {
      this.directorPerformanceHud.update(
        time,
        directorLifecycle.paused,
        discardCurrentPerformanceSample,
      );
    }

    if (this.services.lifecycle.isPausedBy('user')) this.updateResume();
    if (this.awaitingStart) {
      this.titleSeconds += simulationDeltaSeconds;
      if (this.services.lifecycle.isPaused() || !this.services.input.consumePrimaryActionPress()) {
        this.animateCourier(simulationDeltaSeconds);
        this.renderRun(viewport);
        return;
      }
      this.awaitingStart = false;
      this.showcase?.beginRun(true);
    }

    if (this.runState.phase === 'dead') {
      if (this.memoryEvidenceSampler?.isRunning()) {
        this.clearDirectorMemoryEvidenceBenchmark();
      }
      const previousRetryPhase = this.deathRetryState.phase;
      const result = this.deathRetryState.result;
      const previousRevealed = result ? revealedDeliveryCount(result, this.deathRetryState) : 0;
      this.deathRetryState = stepPrototypeDeathRetryState(
        this.deathRetryState,
        simulationDeltaSeconds,
      );
      // For the picture only: a rocket in the air flies on, a lit laser burns out, a zapper blinks on.
      const { flight, motion } = this.runState;
      const hazards = this.getActiveHazardSpawns();
      this.telegraphedHazardState = stepTelegraphedHazardSimulation(
        this.telegraphedHazardState,
        hazards,
        simulationDeltaSeconds,
        { positionY: flight.positionY, runDistance: motion.distance },
        undefined,
        {
          playerRunDistance: motion.distance,
          playerScreenX: getPrototypePlayerX(viewport),
          viewportLeft: 0,
          viewportRight: viewport.width,
        },
      );
      this.timedZapperState = stepTimedZapperSimulation(
        this.timedZapperState,
        hazards,
        simulationDeltaSeconds,
        motion.distance,
      );

      const lifecyclePaused = this.services.lifecycle.isPaused();
      this.diagnosticsAccess?.setEligible(!lifecyclePaused);
      const diagnosticsToggle =
        this.deathRetryState.phase === 'retry-ready'
          ? (this.diagnosticsAccess?.update(this.readDiagnosticsNow()) ?? null)
          : null;
      if (diagnosticsToggle !== null) {
        this.handleProductionDiagnosticsToggle(diagnosticsToggle);
      }
      this.renderDiagnosticsGesture();

      const retrySource = this.services.input.consumePrimaryActionPressSource();
      if (
        retrySource !== null &&
        previousRetryPhase === 'fail-state' &&
        this.deathRetryState.elapsedSeconds >= RESULT_SKIP_SECONDS &&
        !lifecyclePaused &&
        !this.diagnosticsAccess?.isGestureClaimed()
      ) {
        this.deathRetryState = stepPrototypeDeathRetryState(
          this.deathRetryState,
          PROTOTYPE_FAIL_STATE_DURATION_SECONDS,
        );
      }
      const retryIsReady = this.deathRetryState.phase === 'retry-ready';
      if (result && (retryIsReady || this.deathRetryState.elapsedSeconds >= RESULT_DELAY_SECONDS)) {
        const shown = revealedDeliveryCount(result, this.deathRetryState);
        if (
          !this.resultShown ||
          shown !== previousRevealed ||
          previousRetryPhase !== this.deathRetryState.phase
        ) {
          this.resultShown = true;
          this.showcase?.showResult(result, shown, retryIsReady);
        }
      }
      const retryReady = previousRetryPhase === 'retry-ready' && !lifecyclePaused;
      if (retryReady && retrySource !== null) {
        if (retrySource === 'touch' && this.diagnosticsAccess) {
          if (this.diagnosticsAccess.isGestureClaimed()) {
            this.diagnosticsTouchRetryPending = false;
          } else {
            this.diagnosticsTouchRetryPending = true;
          }
        } else {
          this.restartRun(selectNewRunSeed(this.hazardStream.generationState.seed));
        }
      }

      const inputSnapshot = this.services.input.getSnapshot();
      if (
        retryReady &&
        this.diagnosticsTouchRetryPending &&
        !inputSnapshot.pointerHeld &&
        !this.diagnosticsAccess?.isGestureClaimed()
      ) {
        this.diagnosticsTouchRetryPending = false;
        this.restartRun(selectNewRunSeed(this.hazardStream.generationState.seed));
      }
    } else {
      this.diagnosticsAccess?.setEligible(false);
      this.destroyDiagnosticsGestureOverlay();
      this.diagnosticsTouchRetryPending = false;
      // While running, primary presses are thrust input rather than queued restart requests.
      this.services.input.consumePrimaryActionPress();
      const requestedRunMotion = this.services.runMotion.getSnapshot();
      const flightTuning = this.services.flightTuning.getSnapshot();
      if (this.directorPerformanceHud && directorLifecycle) {
        this.updateDirectorMemoryEvidenceBenchmark(
          directorLifecycle.paused,
          simulationDeltaSeconds,
          discardCurrentPerformanceSample,
          viewport,
          flightTuning,
          requestedRunMotion,
        );
      }
      const flightBounds = PROTOTYPE_LOGICAL_FLIGHT_BOUNDS;
      const hazardStreamContext = this.getCachedLiveHazardStreamContext(flightTuning);
      // Resolve parameters before movement, without aging or admitting new content.
      const generatedBeforeMotionAdvance = this.hazardStream.spawns;
      this.hazardStream = advanceGeneratedHazardStream(
        this.hazardStream,
        this.runState.motion.distance,
        hazardStreamContext,
        requestedRunMotion,
        0,
        false,
      );
      this.reconcileRetainedGeneratedTelegraphedHazards(generatedBeforeMotionAdvance);
      const thrustHeld = this.services.input.isThrustHeld();
      const playerScreenX = getPrototypePlayerX(viewport);
      const motionPlan = planGeneratedHazardMotion(
        this.hazardStream,
        hazardStreamContext,
        requestedRunMotion,
        simulationDeltaSeconds,
        this.directorAutoHazardsEnabled,
      );
      let plannedStream = motionPlan.stream;
      let enteredDead = false;
      this.assistedRun ||= this.directorGodModeEnabled || !this.directorAutoHazardsEnabled;

      // Run each constant-parameter slice through the existing authoritative simulation. This
      // preserves continuous collision/Graze/collectible math while making difficulty/safety speed
      // and flight-authority boundaries independent of renderer frame partitioning.
      for (const motionSegment of splitMotionAtLantern(
        motionPlan.segments,
        () => this.runState,
        thrustHeld,
        flightBounds,
      )) {
        const activeFlightTuning = motionSegment.flightTuning;
        const initialFlight = this.runState.flight;
        const initialMotion = this.runState.motion;
        const initialMount = this.runState.mount;
        const runMotionTuning = this.getCachedRunMotionTuning(motionSegment.scrollSpeed);
        const control = resolveFlightControl(initialMount, thrustHeld, activeFlightTuning);
        const resolvePlayerTargetAtDelta = (deltaSeconds: number): TelegraphedHazardTarget => {
          const subFlight = stepVerticalFlight(
            initialFlight,
            deltaSeconds,
            control.thrustHeld,
            control.flightTuning,
            flightBounds,
          );
          const subMotion = stepRunMotion(initialMotion, deltaSeconds, runMotionTuning);
          return {
            positionY: subFlight.positionY,
            runDistance: subMotion.distance,
          };
        };
        const activeHazards = this.getActiveHazardSpawns();
        this.telegraphedHazardState = stepTelegraphedHazardSimulation(
          this.telegraphedHazardState,
          activeHazards,
          motionSegment.durationSeconds,
          {
            positionY: initialFlight.positionY,
            runDistance: initialMotion.distance,
          },
          resolvePlayerTargetAtDelta,
          {
            playerRunDistance: initialMotion.distance,
            playerScreenX,
            viewportLeft: 0,
            viewportRight: viewport.width,
          },
        );
        this.timedZapperState = stepTimedZapperSimulation(
          this.timedZapperState,
          activeHazards,
          motionSegment.durationSeconds,
          initialMotion.distance,
        );
        const telegraphedCollisionHazards = getCollisionHazardsForTelegraphedSimulation(
          this.telegraphedHazardState,
          activeHazards,
          {
            playerRunDistance: initialMotion.distance,
            playerScreenX,
            scrollSpeed: motionSegment.scrollSpeed,
            viewportLeft: 0,
            viewportRight: viewport.width,
          },
        );
        const collisionHazards = getCollisionHazardsForTimedZapperSimulation(
          this.timedZapperState,
          telegraphedCollisionHazards,
        );
        const result = stepPrototypeRun(this.runState, motionSegment.durationSeconds, {
          collectibles: this.collectibleSpawns,
          coinReach: PROTOTYPE_COIN_MAGNET_REACH,
          deliveryRoute: this.deliveryRoute,
          flightBounds,
          flightTuning: activeFlightTuning,
          mountsEnabled: true,
          piggyBanksEnabled: this.directorAutoHazardsEnabled,
          hazards: collisionHazards,
          broadphaseWorkCounters: this.directorBroadphaseWorkCounters,
          runMotionTuning,
          runSeed: this.hazardStream?.generationState.seed,
          thrustHeld,
          zapperCollisionWorkCounters: this.directorZapperCollisionWorkCounters,
        });
        const godModePreventedDeath = result.enteredDead && this.directorGodModeEnabled;
        if (godModePreventedDeath) {
          const { finalResult: _ignoredFinalResult, ...survivingState } = result.state;
          this.runState = { ...survivingState, phase: 'running' };
        } else {
          this.runState = result.state;
        }

        if (this.runState.phase === 'running') {
          const { mount } = this.runState;
          if (hasDragonBlasted(initialMount, mount)) {
            const blast = (stream: Readonly<GeneratedHazardStreamState>) =>
              blastHazardStream(stream, mount);
            this.blastPoints = [
              ...this.blastPoints,
              ...this.destroyHazards(
                (spawn) => isDestroyedByDragonBlast(mount, spawn),
                blast,
                viewport,
              ),
            ];
            plannedStream = blast(plannedStream);
            if (this.hazardStream) {
              this.collectibleSpawns = keepCoinsBeforeNextEncounter(
                this.collectibleSpawns,
                this.hazardStream,
              );
            }
          } else if (result.burntHazards.length > 0) {
            const burnt = new Set(
              collisionHazards
                .filter((hazard) => result.burntHazards.includes(hazard))
                .map(getLogicalHazardSpawnIdentity),
            );
            const isBurnt = (spawn: Readonly<LogicalHazardSpawnInstance>) =>
              burnt.has(getLogicalHazardSpawnIdentity(spawn));
            const burn = (stream: Readonly<GeneratedHazardStreamState>) =>
              removeStreamHazards(stream, isBurnt, null);
            this.burnPoints = [...this.burnPoints, ...this.destroyHazards(isBurnt, burn, viewport)];
            plannedStream = burn(plannedStream);
          }
          if (
            this.deliveryRoute &&
            this.runState.delivery?.routeId === this.deliveryRoute.id &&
            (this.runState.delivery.phase === 'delivered' ||
              this.runState.delivery.phase === 'missed')
          ) {
            this.deliveryRouteIndex += 1;
            this.deliveryRoute = createFirstDeliveryRoute(flightBounds, this.deliveryRouteIndex);
          }
          this.runState = {
            ...this.runState,
            motion: {
              ...this.runState.motion,
              distance: motionSegment.endRunDistance,
            },
          };
        }

        if (result.enteredDead && !godModePreventedDeath) {
          enteredDead = true;
          const finalResult = this.runState.finalResult;
          if (!finalResult) {
            throw new TypeError('Authoritative run end must provide a final result snapshot.');
          }
          this.enterRunFailState(finalResult);
          break;
        }
      }

      if (!enteredDead) {
        // The planner already aged the stream through the completed frame and admitted what came due
        // on the way. Adopt that state; the commit at t=0 fills what a blast has just made free.
        const generatedBeforeCommit = this.hazardStream.spawns;
        this.hazardStream = plannedStream;
        this.hazardStream = advanceGeneratedHazardStream(
          this.hazardStream,
          this.runState.motion.distance,
          hazardStreamContext,
          requestedRunMotion,
          0,
          this.directorAutoHazardsEnabled,
        );
        this.reconcileRetainedGeneratedTelegraphedHazards(generatedBeforeCommit);
        this.pruneDirectorManualHazards();
        this.reconcileCollectiblesIfNeeded();
        const committedHazards = this.getActiveHazardSpawns();
        this.telegraphedHazardState = stepTelegraphedHazardSimulation(
          this.telegraphedHazardState,
          committedHazards,
          0,
          { positionY: this.runState.flight.positionY, runDistance: this.runState.motion.distance },
        );
        this.timedZapperState = stepTimedZapperSimulation(
          this.timedZapperState,
          committedHazards,
          0,
          this.runState.motion.distance,
        );
      }
    }

    this.animateCourier(simulationDeltaSeconds);
    this.renderRun(viewport);

    if (this.directorPanel && directorLifecycle) {
      this.directorPanel.update(
        delta,
        viewport,
        this.services.input.getSnapshot(),
        directorLifecycle,
        this.hazardStream,
        this.telegraphedHazardState,
      );
    }
  }

  private readonly handleResize = (gameSize: Phaser.Structs.Size): void => {
    this.refreshViewport(gameSize.width, gameSize.height);
  };

  private readonly handleSafeAreaChange = (): void => {
    // A 180° landscape rotation can move a display cutout from left to right without changing
    // viewport dimensions. Re-read CSS safe-area env() values even when Phaser has no resize.
    this.refreshViewport(this.scale.width, this.scale.height);
  };

  private refreshViewport(backingWidth: number, backingHeight: number): void {
    if (!this.viewportService) {
      return;
    }

    const renderViewport = getLogicalViewportFromBacking(
      backingWidth,
      backingHeight,
      this.scale.zoom,
    );
    this.cameras.resize(backingWidth, backingHeight);
    this.cameras.main.setOrigin(0, 0).setZoom(renderViewport.renderScale);
    this.stageCssScale = renderViewport.cssScale;
    this.viewportService.resize(
      renderViewport.width,
      renderViewport.height,
      this.readStageSafeArea(),
    );
    this.layout(this.viewportService.getSnapshot());
  }

  /** CSS reports cutout insets in CSS pixels; everything on the stage uses logical units. */
  private readStageSafeArea(): ViewportSnapshot['safeArea'] {
    const cssScale = this.stageCssScale;
    const insets = readSafeAreaInsets(document.getElementById('safe-area-probe'));
    return {
      bottom: insets.bottom / cssScale,
      left: insets.left / cssScale,
      right: insets.right / cssScale,
      top: insets.top / cssScale,
    };
  }

  private layout(viewport: ReturnType<ViewportService['getSnapshot']>): void {
    const safeLeft = Math.min(viewport.width, viewport.safeArea.left);
    const safeRight = Math.min(viewport.width - safeLeft, viewport.safeArea.right);
    const safeTop = Math.min(viewport.height, viewport.safeArea.top);
    const safeRightEdge = viewport.width - safeRight;

    // The Director bar owns the top edge while it is open, so the run information moves below it.
    const showcaseTop = this.directorPerformanceHud ? safeTop + DIRECTOR_BAR_CLEARANCE : safeTop;
    this.showcase?.layout(
      { ...viewport, safeArea: { ...viewport.safeArea, top: showcaseTop } },
      this.cameras.main.zoom,
    );
    this.diagnosticsBadge?.setPosition(Math.max(safeLeft + 8, safeRightEdge - 8), safeTop + 56);
    this.diagnosticsGestureOverlay?.layout(safeLeft, safeTop);
    this.renderRun(viewport);
    // The performance HUD is a DOM overlay and therefore laid out in CSS pixels.
    this.directorPerformanceHud?.layout({
      height: viewport.height * this.stageCssScale,
      orientation: viewport.orientation,
      safeArea: readSafeAreaInsets(document.getElementById('safe-area-probe')),
      width: viewport.width * this.stageCssScale,
    });
    this.directorPanel?.layout(viewport);
    this.directorRunControls?.layout(viewport);
    this.directorTuningControls?.layout(viewport);
  }

  private initializeProductionDiagnostics(): void {
    let storage: Storage | null = null;
    if (typeof window !== 'undefined') {
      try {
        storage = window.localStorage;
      } catch {
        storage = null;
      }
    }

    this.diagnosticsAccess = new DiagnosticsAccess(storage);
    this.productionDiagnosticsEnabled = this.diagnosticsAccess.isEnabled();
    this.input.on(Input.Events.POINTER_DOWN, this.handleDiagnosticsPointerDown);
    this.input.on(Input.Events.POINTER_UP, this.handleDiagnosticsPointerUp);
    this.input.on(Input.Events.POINTER_UP_OUTSIDE, this.handleDiagnosticsPointerUp);
    this.input.keyboard?.on('keydown-D', this.handleDiagnosticsKey);
  }

  private destroyProductionDiagnosticsInput(): void {
    if (!this.diagnosticsAccess) {
      return;
    }

    this.input.off(Input.Events.POINTER_DOWN, this.handleDiagnosticsPointerDown);
    this.input.off(Input.Events.POINTER_UP, this.handleDiagnosticsPointerUp);
    this.input.off(Input.Events.POINTER_UP_OUTSIDE, this.handleDiagnosticsPointerUp);
    this.input.keyboard?.off('keydown-D', this.handleDiagnosticsKey);
    this.diagnosticsAccess.setEligible(false);
    this.destroyDiagnosticsGestureOverlay();
  }

  /** Shift+D opens and closes the diagnostics at any time. */
  private readonly handleDiagnosticsKey = (event: KeyboardEvent): void => {
    if (!event.shiftKey || event.repeat || !this.diagnosticsAccess) return;
    this.handleProductionDiagnosticsToggle(this.diagnosticsAccess.toggle());
  };

  private readonly handleDiagnosticsPointerDown = (pointer: Phaser.Input.Pointer): void => {
    if (!pointer.wasTouch || pointer.button !== 0 || !this.diagnosticsAccess) {
      return;
    }

    this.diagnosticsAccess.pointerDown(pointer.id, this.readDiagnosticsNow());
    if (this.diagnosticsAccess.isGestureClaimed()) {
      this.diagnosticsTouchRetryPending = false;
      this.services.input.releaseAll();
    }
    this.renderDiagnosticsGesture();
  };

  private readonly handleDiagnosticsPointerUp = (pointer: Phaser.Input.Pointer): void => {
    if (!pointer.wasTouch) {
      return;
    }

    // The system took the touch away, for example for an edge swipe. That is no wish to fly again.
    if (pointer.wasCanceled) this.diagnosticsTouchRetryPending = false;
    this.diagnosticsAccess?.pointerUp(pointer.id);
    this.renderDiagnosticsGesture();
  };

  private renderDiagnosticsGesture(): void {
    if (!this.diagnosticsAccess?.isGestureClaimed() || !this.viewportService) {
      this.diagnosticsGestureHideAt = null;
      this.destroyDiagnosticsGestureOverlay();
      return;
    }
    if (
      this.diagnosticsGestureHideAt !== null &&
      this.readDiagnosticsNow() >= this.diagnosticsGestureHideAt
    ) {
      this.destroyDiagnosticsGestureOverlay();
      return;
    }
    if (!this.diagnosticsGestureOverlay) {
      this.diagnosticsGestureOverlay = new DiagnosticsGestureOverlay(this);
      const viewport = this.viewportService.getSnapshot();
      this.diagnosticsGestureOverlay.layout(viewport.safeArea.left, viewport.safeArea.top);
    }
    this.diagnosticsGestureOverlay.render(
      this.diagnosticsAccess.getGestureSnapshot(this.readDiagnosticsNow()),
    );
  }

  private destroyDiagnosticsGestureOverlay(): void {
    this.diagnosticsGestureOverlay?.destroy();
    this.diagnosticsGestureOverlay = undefined;
  }

  private readDiagnosticsNow(): number {
    return typeof performance === 'undefined' ? Date.now() : performance.now();
  }

  private handleProductionDiagnosticsToggle(enabled: boolean): void {
    this.productionDiagnosticsEnabled = enabled;
    this.diagnosticsGestureHideAt = this.readDiagnosticsNow() + 400;
    this.diagnosticsTouchRetryPending = false;
    this.services.input.releaseAll();

    if (enabled) {
      this.createDirectorTools(false);
    } else {
      this.resetProductionDiagnosticsRuntime();
      this.destroyDirectorTools();
    }

    this.syncDiagnosticsBadge();
    if (this.viewportService) {
      this.layout(this.viewportService.getSnapshot());
    }
  }

  private createDirectorTools(includeDevelopmentControls: boolean): void {
    if (this.directorPerformanceHud) {
      return;
    }

    const gameContainer = document.getElementById('game-container');
    if (!gameContainer) {
      throw new Error('Director performance HUD requires the game container.');
    }

    this.directorBroadphaseWorkCounters = createPrototypeBroadphaseWorkCounters();
    this.directorZapperCollisionWorkCounters = createPrototypeZapperCollisionWorkCounters();
    this.directorDebugOverlay = new DirectorDebugOverlay(this);
    this.directorPerformanceHud = new DirectorPerformanceHud(
      gameContainer,
      this.services.input,
      undefined,
      {
        setFpsLimit: (limit) => this.game.loop.setFPSLimit(limit),
        setWireframesEnabled: this.handleDirectorWireframes,
        setGodModeEnabled: this.handleDirectorGodMode,
        setAutoHazardsEnabled: this.handleDirectorAutoHazards,
        spawnMissile: this.spawnDirectorMissile,
        spawnSpike: this.spawnDirectorSpike,
        spawnZapper: this.spawnDirectorZapperVariant,
        spawnZapperGroup: this.spawnDirectorZapperGroup,
        spawnLaser: this.spawnDirectorLaserVariant,
        clearHazards: this.clearDirectorHazards,
        setSimulationFrozen: this.handleDirectorFreeze,
        triggerDeath: this.handleDirectorDeath,
        skipAhead: this.handleDirectorSkip,
        startNormalPerformancePreset: this.startDirectorNormalPerformancePreset,
        startZapperPerformancePreset: this.startDirectorZapperPerformancePreset,
        startMemoryEvidenceBenchmark: this.startDirectorMemoryEvidenceBenchmark,
        cancelMemoryEvidenceBenchmark: this.clearDirectorMemoryEvidenceBenchmark,
        readMemoryEvidenceProgress: this.readDirectorMemoryEvidenceProgress,
        readRuntimeMetrics: this.readDirectorPerformanceRuntimeMetrics,
        resetWorkCounters: () => {
          if (this.directorBroadphaseWorkCounters) {
            resetPrototypeBroadphaseWorkCounters(this.directorBroadphaseWorkCounters);
          }
        },
        exportPerformanceEvidence: this.handleDirectorPerformanceEvidenceExport,
      },
      this.directorZapperCollisionWorkCounters,
    );

    if (includeDevelopmentControls) {
      this.directorPanel = new DirectorPanel(this, this.services.input);
      this.directorTuningControls = new DirectorTuningControls(
        this,
        this.services.flightTuning,
        this.services.runMotion,
        this.services.input,
      );
      this.directorRunControls = new DirectorRunControls(
        this,
        this.services.input,
        this.handleRestartSameSeed,
        this.handleStartNewSeed,
      );
    }
  }

  private destroyDirectorTools(): void {
    this.directorRunControls?.destroy();
    this.directorRunControls = undefined;
    this.directorTuningControls?.destroy();
    this.directorTuningControls = undefined;
    this.directorPerformanceHud?.destroy();
    this.directorPerformanceHud = undefined;
    this.directorBroadphaseWorkCounters = undefined;
    this.directorZapperCollisionWorkCounters = undefined;
    this.directorPanel?.destroy();
    this.directorPanel = undefined;
    this.directorDebugOverlay?.destroy();
    this.directorDebugOverlay = undefined;
  }

  private resetProductionDiagnosticsRuntime(): void {
    this.clearDirectorMemoryEvidenceBenchmark();
    this.game.loop.setFPSLimit(0);
    this.directorGodModeEnabled = false;
    this.directorAutoHazardsEnabled = true;
    this.directorSimulationFrozen = false;
    this.directorWireframesEnabled = false;
    this.directorPerformancePresetId = null;
    this.directorManualHazards = Object.freeze([]);
  }

  private syncDiagnosticsBadge(): void {
    if (!this.productionDiagnosticsEnabled) {
      this.diagnosticsBadge?.destroy();
      this.diagnosticsBadge = undefined;
      return;
    }

    if (!this.diagnosticsBadge) {
      this.diagnosticsBadge = this.add
        .text(0, 0, 'DIAG', {
          color: '#ffd166',
          fontFamily: 'Arial, sans-serif',
          fontSize: '12px',
          fontStyle: 'bold',
        })
        .setOrigin(1, 0)
        .setDepth(10_000);
    }
  }

  private readonly handleRestartSameSeed = (): void => {
    if (!this.viewportService) {
      return;
    }

    this.restartRun(this.hazardStream?.generationState.seed ?? PROTOTYPE_LIVE_RUN_SEED);
  };

  private readonly handleStartNewSeed = (): void => {
    if (!this.viewportService) {
      return;
    }

    const seed = selectNewRunSeed(this.hazardStream?.generationState.seed);
    this.restartRun(seed);
  };

  private readonly handleDirectorGodMode = (enabled: boolean): void => {
    this.directorGodModeEnabled = enabled;
    this.directorPerformancePresetId = null;
  };

  private readonly handleDirectorAutoHazards = (enabled: boolean): void => {
    this.directorAutoHazardsEnabled = enabled;
    this.directorPerformancePresetId = null;
    this.clearDirectorHazards();
  };

  private readonly handleDirectorFreeze = (frozen: boolean): void => {
    this.directorSimulationFrozen = frozen;
    this.directorPerformancePresetId = null;
    this.services.input.releaseAll();
  };

  private readonly handleDirectorWireframes = (enabled: boolean): void => {
    this.directorWireframesEnabled = enabled;
    this.directorPerformancePresetId = null;
    this.directorDebugOverlay?.setEnabled(enabled);
  };

  private readonly readDirectorPerformanceRuntimeMetrics =
    (): Readonly<PerformanceRuntimeMetrics> => {
      const hazardPresentation = this.generatedHazardPresentation;
      const collectiblePresentation = this.generatedCollectiblePresentation;

      return Object.freeze({
        activeCollectibleCount: this.getActiveCollectibleCount(),
        activeHazardCount: this.getActiveHazardCount(),
        broadphaseWork: this.directorBroadphaseWorkCounters
          ? Object.freeze({ ...this.directorBroadphaseWorkCounters })
          : null,
        laserPresentationCount: hazardPresentation?.getLaserPresentationCount() ?? 0,
        presentedCollectibleCount: collectiblePresentation?.getPresentedCollectibleCount() ?? 0,
        presentedHazardCount: hazardPresentation?.getPresentedHazardCount() ?? 0,
        primitiveHazardPresentationCount: hazardPresentation?.getPrimitivePresentationCount() ?? 0,
        sceneGameObjectCount: this.children.getChildren().length,
        zapperPresentationCount: hazardPresentation?.getZapperPresentationCount() ?? 0,
      });
    };

  private readonly startDirectorMemoryEvidenceBenchmark = (): void => {
    if (!this.viewportService) {
      return;
    }

    this.restartRun(PROTOTYPE_LIVE_RUN_SEED);
    this.directorPerformancePresetId = DIRECTOR_MEMORY_EVIDENCE_PRESET_ID;
    this.memoryEvidenceSampler = new MemoryEvidenceSampler();
    this.memoryEvidenceSampler.start(this.readDiagnosticsNow());
    this.memoryEvidenceStartRuntime = this.readDirectorPerformanceRuntimeMetrics();
    this.memoryEvidenceStartViewport = this.viewportService.getSnapshot();
    this.memoryEvidenceStartFlightTuning = this.services.flightTuning.getSnapshot();
    this.memoryEvidenceStartRunMotion = this.services.runMotion.getSnapshot();
    this.memoryEvidenceCompleted = false;
  };

  private readonly readDirectorMemoryEvidenceProgress = (): number | null => {
    if (this.memoryEvidenceSampler) {
      return this.memoryEvidenceSampler.getProgress();
    }
    return this.memoryEvidenceCompleted ? 1 : null;
  };

  private updateDirectorMemoryEvidenceBenchmark(
    paused: boolean,
    simulationDeltaSeconds: number,
    discardCurrentSample: boolean,
    viewport: ReturnType<ViewportService['getSnapshot']>,
    flightTuning: ReturnType<AppServices['flightTuning']['getSnapshot']>,
    runMotion: ReturnType<AppServices['runMotion']['getSnapshot']>,
  ): void {
    const sampler = this.memoryEvidenceSampler;
    if (!sampler?.isRunning()) {
      return;
    }

    const initialViewport = this.memoryEvidenceStartViewport;
    const initialFlightTuning = this.memoryEvidenceStartFlightTuning;
    const initialRunMotion = this.memoryEvidenceStartRunMotion;
    if (
      this.services.input.isThrustHeld() ||
      !initialViewport ||
      viewport.width !== initialViewport.width ||
      viewport.height !== initialViewport.height ||
      viewport.safeArea.top !== initialViewport.safeArea.top ||
      viewport.safeArea.right !== initialViewport.safeArea.right ||
      viewport.safeArea.bottom !== initialViewport.safeArea.bottom ||
      viewport.safeArea.left !== initialViewport.safeArea.left ||
      !initialFlightTuning ||
      flightTuning.gravity !== initialFlightTuning.gravity ||
      flightTuning.thrust !== initialFlightTuning.thrust ||
      flightTuning.maxFallVelocity !== initialFlightTuning.maxFallVelocity ||
      flightTuning.maxRiseVelocity !== initialFlightTuning.maxRiseVelocity ||
      !initialRunMotion ||
      runMotion.baseScrollSpeed !== initialRunMotion.baseScrollSpeed ||
      this.directorPerformancePresetId !== DIRECTOR_MEMORY_EVIDENCE_PRESET_ID
    ) {
      this.clearDirectorMemoryEvidenceBenchmark();
      return;
    }

    const completed = sampler.sample(
      this.readDiagnosticsNow(),
      paused,
      simulationDeltaSeconds,
      discardCurrentSample,
    );
    if (!completed) {
      return;
    }

    const result = sampler.createResult();
    this.exportDirectorMemoryEvidence(result);
    this.memoryEvidenceCompleted = true;
  }

  private exportDirectorMemoryEvidence(result: Readonly<MemoryEvidenceResult>): void {
    if (!this.viewportService) {
      return;
    }

    const viewport = this.viewportService.getSnapshot();
    const report = Object.freeze({
      benchmark: Object.freeze({
        id: DIRECTOR_MEMORY_EVIDENCE_PRESET_ID,
        activeWallDurationMilliseconds: result.activeWallDurationMilliseconds,
        simulationDurationMilliseconds: result.simulationDurationMilliseconds,
        config: result.config,
        frame: result.frame,
        heap: result.heap,
        schemaVersion: result.schemaVersion,
      }),
      build: Object.freeze({
        commit: __MGD_BUILD_COMMIT__,
        mode: import.meta.env.DEV ? 'development' : 'production',
      }),
      capturedAtIso: new Date().toISOString(),
      context: Object.freeze({
        diagnosticsEnabled: this.productionDiagnosticsEnabled,
        endRuntime: this.readDirectorPerformanceRuntimeMetrics(),
        heapDropInterpretation:
          'Heap drops are inferred from usedJSHeapSize decreases and are not authoritative GC events.',
        heapTrendInterpretation:
          '1 Hz heap deltas are endpoint differences, not allocated bytes or a GC timeline.',
        inputProtocol: 'no-thrust-cancel-on-input',
        performancePresetId: DIRECTOR_MEMORY_EVIDENCE_PRESET_ID,
        runDistance: this.runState.motion.distance,
        runSeed: this.hazardStream?.generationState.seed ?? null,
        startRuntime: this.memoryEvidenceStartRuntime ?? null,
      }),
      display: Object.freeze({
        canvasBackingHeight: this.game.canvas.height,
        canvasBackingWidth: this.game.canvas.width,
        devicePixelRatio: typeof window === 'undefined' ? 1 : window.devicePixelRatio,
        renderScale: this.cameras.main.zoom,
        userAgent: typeof navigator === 'undefined' ? 'unknown' : navigator.userAgent,
        viewportHeight: viewport.height,
        viewportWidth: viewport.width,
      }),
      schemaVersion: 1,
    });
    const serialized = JSON.stringify(report, null, 2);

    if (typeof window !== 'undefined') {
      try {
        window.localStorage?.setItem(DIRECTOR_LAST_MEMORY_EVIDENCE_STORAGE_KEY, serialized);
      } catch {
        // Native/download and clipboard fallbacks still have the completed in-memory payload.
      }
    }

    this.downloadDirectorMemoryEvidence(report, serialized);

    const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
    if (clipboard?.writeText) {
      void clipboard.writeText(serialized).catch(() => {
        console.info('MGD memory evidence', serialized);
      });
      return;
    }

    console.info('MGD memory evidence', serialized);
  }

  private downloadDirectorMemoryEvidence(
    report: Readonly<{
      readonly build: Readonly<{ readonly commit: string }>;
      readonly capturedAtIso: string;
    }>,
    serialized: string,
  ): void {
    if (
      typeof document === 'undefined' ||
      typeof Blob === 'undefined' ||
      typeof URL === 'undefined' ||
      typeof URL.createObjectURL !== 'function'
    ) {
      return;
    }

    const timestamp = report.capturedAtIso.replace(/[:.]/g, '-');
    const commit = report.build.commit.slice(0, 12);
    const filename = `mgd-memory-${DIRECTOR_MEMORY_EVIDENCE_PRESET_ID}-${commit}-${timestamp}.json`;
    const objectUrl = URL.createObjectURL(
      new Blob([serialized], { type: 'application/json;charset=utf-8' }),
    );
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = filename;
    anchor.hidden = true;
    document.body?.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
  }

  private clearDirectorMemoryEvidenceBenchmark(): void {
    this.memoryEvidenceSampler?.reset();
    this.memoryEvidenceSampler = undefined;
    this.memoryEvidenceStartRuntime = undefined;
    this.memoryEvidenceStartViewport = undefined;
    this.memoryEvidenceStartFlightTuning = undefined;
    this.memoryEvidenceStartRunMotion = undefined;
    this.memoryEvidenceCompleted = false;
  }

  private readonly handleDirectorPerformanceEvidenceExport = (
    snapshot: Readonly<PerformanceSnapshot>,
    measuredFramesPerSecond: number,
    fpsLimit: number,
    zapperWork?: Readonly<PrototypeZapperCollisionWorkCounters>,
    runtime?: Readonly<PerformanceRuntimeMetrics>,
    captureMetadata: Readonly<PerformanceEvidenceCaptureMetadata> = Object.freeze({
      targetSampleCount: null,
      trigger: 'manual',
    }),
  ): void => {
    if (!this.viewportService) {
      return;
    }

    const viewport = this.viewportService.getSnapshot();
    const flightTuning = this.services.flightTuning.getSnapshot();
    const runMotionTuning = this.services.runMotion.getSnapshot();
    const report = createPerformanceEvidenceReport(
      {
        baseScrollSpeed: runMotionTuning.baseScrollSpeed,
        buildCommit: __MGD_BUILD_COMMIT__,
        buildMode: import.meta.env.DEV ? 'development' : 'production',
        canvasBackingHeight: this.game.canvas.height,
        canvasBackingWidth: this.game.canvas.width,
        capturedAtIso: new Date().toISOString(),
        devicePixelRatio: typeof window === 'undefined' ? 1 : window.devicePixelRatio,
        diagnosticsEnabled: this.productionDiagnosticsEnabled,
        directorAutoHazardsEnabled: this.directorAutoHazardsEnabled,
        directorGodModeEnabled: this.directorGodModeEnabled,
        directorSimulationFrozen: this.directorSimulationFrozen,
        effectiveScrollSpeed:
          this.hazardStream?.schedulingWindow.scrollSpeed ?? runMotionTuning.baseScrollSpeed,
        flightGravity: flightTuning.gravity,
        flightMaxFallVelocity: flightTuning.maxFallVelocity,
        flightMaxRiseVelocity: flightTuning.maxRiseVelocity,
        flightThrust: flightTuning.thrust,
        performancePresetId: this.directorPerformancePresetId,
        renderScale: this.cameras.main.zoom,
        runDistance: this.runState.motion.distance,
        runSeed: this.hazardStream?.generationState.seed ?? null,
        userAgent: typeof navigator === 'undefined' ? 'unknown' : navigator.userAgent,
        viewportHeight: viewport.height,
        viewportWidth: viewport.width,
        wireframesEnabled: this.directorWireframesEnabled,
      },
      snapshot,
      measuredFramesPerSecond,
      fpsLimit,
      zapperWork,
      runtime ?? this.readDirectorPerformanceRuntimeMetrics(),
      captureMetadata,
    );
    const serialized = serializePerformanceEvidenceReport(report);
    this.persistDirectorPerformanceEvidence(serialized);

    if (captureMetadata.trigger === 'auto-window-full') {
      this.downloadDirectorPerformanceEvidence(report, serialized);
    }

    const clipboard = typeof navigator === 'undefined' ? undefined : navigator.clipboard;
    if (clipboard?.writeText) {
      void clipboard.writeText(serialized).catch(() => {
        console.info('MGD performance evidence', serialized);
      });
      return;
    }

    console.info('MGD performance evidence', serialized);
  };

  private persistDirectorPerformanceEvidence(serialized: string): void {
    if (typeof window === 'undefined') {
      return;
    }

    try {
      window.localStorage?.setItem(DIRECTOR_LAST_PERFORMANCE_EVIDENCE_STORAGE_KEY, serialized);
    } catch {
      // Storage may be unavailable in private/locked-down browser contexts; export still continues.
    }
  }

  private downloadDirectorPerformanceEvidence(
    report: Readonly<PerformanceEvidenceReport>,
    serialized: string,
  ): void {
    if (
      typeof document === 'undefined' ||
      typeof Blob === 'undefined' ||
      typeof URL === 'undefined' ||
      typeof URL.createObjectURL !== 'function'
    ) {
      return;
    }

    const preset = (report.context.performancePresetId ?? 'manual').replace(/[^a-z0-9-]+/gi, '-');
    const timestamp = report.capturedAtIso.replace(/[:.]/g, '-');
    const commit = report.build.commit.slice(0, 12);
    const filename = `mgd-performance-${preset}-${commit}-${timestamp}.json`;
    const objectUrl = URL.createObjectURL(
      new Blob([serialized], { type: 'application/json;charset=utf-8' }),
    );
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = filename;
    anchor.hidden = true;
    document.body?.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
  }

  private readonly clearDirectorHazards = (): void => {
    this.assistedRun = true;
    this.directorPerformancePresetId = null;
    this.retainedGeneratedTelegraphedHazards = Object.freeze([]);
    this.directorManualHazards = Object.freeze([]);
    this.collectibleSpawns = Object.freeze([]);
    this.collectibleScheduledPatternCount = this.hazardStream?.scheduledPatternCount ?? -1;
    this.nextCollectiblePruneDistance = null;
    this.telegraphedHazardState = createTelegraphedHazardSimulationState();
    this.timedZapperState = createTimedZapperSimulationState();
    this.directorLaserVariantIndex = 0;
    this.directorZapperVariantIndex = 0;
    this.directorZapperGroupIndex = 0;

    if (this.hazardStream) {
      this.hazardStream = clearHazardStream(this.hazardStream, this.runState.motion.distance);
    }

    if (this.viewportService) {
      this.renderRun(this.viewportService.getSnapshot());
    }
  };

  private readonly spawnDirectorLaserVariant = (): void => {
    if (!this.viewportService || this.runState.phase !== 'running') {
      return;
    }
    const selection = DIRECTOR_LASER_VARIANTS[this.directorLaserVariantIndex];
    if (!selection) {
      throw new RangeError('Director Laser variant cycle is empty or out of range.');
    }
    this.spawnDirectorPattern(selection.pattern, false);
    this.directorLaserVariantIndex =
      (this.directorLaserVariantIndex + 1) % DIRECTOR_LASER_VARIANTS.length;
  };

  private readonly spawnDirectorZapperVariant = (): void => {
    if (!this.viewportService || this.runState.phase !== 'running') {
      return;
    }
    const selection = DIRECTOR_ZAPPER_VARIANTS[this.directorZapperVariantIndex];
    if (!selection) {
      throw new RangeError('Director Zapper variant cycle is empty or out of range.');
    }
    this.spawnDirectorPattern(selection.pattern, true);
    this.directorZapperVariantIndex =
      (this.directorZapperVariantIndex + 1) % DIRECTOR_ZAPPER_VARIANTS.length;
  };

  private readonly startDirectorNormalPerformancePreset = (): void => {
    if (!this.viewportService) {
      return;
    }

    this.restartRun(PROTOTYPE_LIVE_RUN_SEED);
    this.directorPerformancePresetId = DIRECTOR_NORMAL_PERFORMANCE_PRESET_ID;
  };

  private readonly startDirectorZapperPerformancePreset = (): void => {
    if (!this.viewportService) {
      return;
    }

    this.restartRun(PROTOTYPE_LIVE_RUN_SEED);
    this.spawnDirectorPattern(DIRECTOR_ZAPPER_PERFORMANCE_PRESET.pattern, true);
    this.directorPerformancePresetId = DIRECTOR_ZAPPER_PERFORMANCE_PRESET_ID;
  };

  private readonly spawnDirectorZapperGroup = (): void => {
    if (!this.viewportService || this.runState.phase !== 'running') {
      return;
    }
    const selection = DIRECTOR_ZAPPER_GROUPS[this.directorZapperGroupIndex];
    if (!selection) {
      throw new RangeError('Director Zapper group cycle is empty or out of range.');
    }
    this.spawnDirectorPattern(selection.pattern, true);
    this.directorZapperGroupIndex =
      (this.directorZapperGroupIndex + 1) % DIRECTOR_ZAPPER_GROUPS.length;
  };

  private readonly spawnDirectorMissile = (): void => {
    if (!this.viewportService || this.runState.phase !== 'running') {
      return;
    }
    this.spawnDirectorPattern(PROTOTYPE_MISSILE_PATTERN, false);
  };

  private readonly spawnDirectorSpike = (): void => {
    if (!this.viewportService || this.runState.phase !== 'running') {
      return;
    }
    const pattern = selectMoltenSpikeHeightCatalog(
      [M6_MOLTEN_SPIKE_TRIAL],
      PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS,
      this.directorSpikeGeneration.prngState,
    )[0];
    if (!pattern) throw new Error('Director Spike pattern is missing.');
    this.directorSpikeGeneration = stepRunGeneration(this.directorSpikeGeneration).state;
    this.spawnDirectorPattern(pattern, true);
  };

  private spawnDirectorPattern(pattern: Readonly<HazardPattern>, fullyOffscreen: boolean): void {
    this.directorPerformancePresetId = null;
    if (!this.viewportService || this.runState.phase !== 'running') {
      return;
    }
    if (pattern.entries.length === 0) {
      throw new TypeError(`Director hazard pattern has no entries: ${pattern.id}`);
    }

    const viewport = this.viewportService.getSnapshot();
    const playerScreenX = getPrototypePlayerX(viewport);
    const safeRightEdge = viewport.width - Math.min(viewport.width, viewport.safeArea.right);
    const desiredScreenLeft = fullyOffscreen
      ? viewport.width + DIRECTOR_ZAPPER_OFFSCREEN_PADDING
      : Math.max(playerScreenX + 160, safeRightEdge - 96);
    const worldLeft = this.runState.motion.distance + desiredScreenLeft - playerScreenX;
    const patternLeft = Math.min(...pattern.entries.map((entry) => entry.hitbox.left));
    const patternStartDistance = Math.max(0, worldLeft - patternLeft);
    this.directorHazardSerial += 1;
    const spawns = createDirectorManualSpawns(
      pattern,
      patternStartDistance,
      this.directorHazardSerial,
    );
    this.directorManualHazards = Object.freeze([...this.directorManualHazards, ...spawns]);
    const activeHazards = this.getActiveHazardSpawns();
    this.telegraphedHazardState = stepTelegraphedHazardSimulation(
      this.telegraphedHazardState,
      activeHazards,
      0,
      { positionY: this.runState.flight.positionY, runDistance: this.runState.motion.distance },
    );
    this.timedZapperState = stepTimedZapperSimulation(
      this.timedZapperState,
      activeHazards,
      0,
      this.runState.motion.distance,
    );
    this.renderRun(viewport);
  }

  private reconcileRetainedGeneratedTelegraphedHazards(
    previousGenerated: ReadonlyArray<Readonly<LogicalHazardSpawnInstance>>,
  ): void {
    if (!this.directorAutoHazardsEnabled) {
      if (this.retainedGeneratedTelegraphedHazards.length > 0) {
        this.retainedGeneratedTelegraphedHazards = Object.freeze([]);
      }
      return;
    }

    const currentGenerated = this.hazardStream?.spawns ?? [];

    // GeneratedHazardStream preserves the frozen spawn-array reference while membership is
    // unchanged. In that common path there are no newly dropped generated hazards to reconcile;
    // only already-retained telegraphs may have expired while lifecycle simulation advanced.
    if (currentGenerated === previousGenerated) {
      const retained = this.retainedGeneratedTelegraphedHazards;
      let nextRetained: Array<Readonly<LogicalHazardSpawnInstance>> | undefined;

      for (let index = 0; index < retained.length; index += 1) {
        const spawn = retained[index];
        if (spawn === undefined) {
          continue;
        }
        const lifecycle = getTelegraphedHazardLifecycle(this.telegraphedHazardState, spawn);
        if (lifecycle !== null && lifecycle.phase !== 'expired') {
          nextRetained?.push(spawn);
          continue;
        }

        nextRetained ??= retained.slice(0, index);
      }

      if (nextRetained !== undefined) {
        this.retainedGeneratedTelegraphedHazards = Object.freeze(nextRetained);
      }
      return;
    }

    // Membership-change path: allocate lookup containers only when the generated stream actually
    // publishes a different spawn array. Avoid map()/spread/filter() intermediates even here.
    const currentIdentities = new Set<string>();
    for (const spawn of currentGenerated) {
      currentIdentities.add(getLogicalHazardSpawnIdentity(spawn));
    }

    const retainedByIdentity = new Map<string, Readonly<LogicalHazardSpawnInstance>>();
    for (const spawn of this.retainedGeneratedTelegraphedHazards) {
      retainedByIdentity.set(getLogicalHazardSpawnIdentity(spawn), spawn);
    }

    for (const spawn of previousGenerated) {
      if (!isTelegraphedHazardBehavior(spawn.behavior)) {
        continue;
      }
      const identity = getLogicalHazardSpawnIdentity(spawn);
      if (!currentIdentities.has(identity)) {
        retainedByIdentity.set(identity, spawn);
      }
    }

    for (const identity of currentIdentities) {
      retainedByIdentity.delete(identity);
    }

    const nextRetained: Array<Readonly<LogicalHazardSpawnInstance>> = [];
    for (const spawn of retainedByIdentity.values()) {
      const lifecycle = getTelegraphedHazardLifecycle(this.telegraphedHazardState, spawn);
      if (lifecycle !== null && lifecycle.phase !== 'expired') {
        nextRetained.push(spawn);
      }
    }
    this.retainedGeneratedTelegraphedHazards = Object.freeze(nextRetained);
  }

  /** Takes hazards out of the run and returns where the screen has to show their end. */
  private destroyHazards(
    isDestroyed: (spawn: Readonly<LogicalHazardSpawnInstance>) => boolean,
    clearStream: (
      stream: Readonly<GeneratedHazardStreamState>,
    ) => Readonly<GeneratedHazardStreamState>,
    viewport: ReturnType<ViewportService['getSnapshot']>,
  ): ReadonlyArray<ScreenPoint> {
    const survives = (spawn: Readonly<LogicalHazardSpawnInstance>): boolean => !isDestroyed(spawn);
    const points = getBlastPoints(
      this.getActiveHazardSpawns().filter(isDestroyed),
      this.telegraphedHazardState,
      {
        courierX: getPrototypePlayerX(viewport),
        height: viewport.height,
        projection: getPrototypeVerticalProjection(viewport),
        runDistance: this.runState.motion.distance,
        simulationSeconds: this.runState.motion.simulationSeconds ?? 0,
        width: viewport.width,
      },
    );
    if (this.hazardStream) this.hazardStream = clearStream(this.hazardStream);
    this.retainedGeneratedTelegraphedHazards = Object.freeze(
      this.retainedGeneratedTelegraphedHazards.filter(survives),
    );
    this.directorManualHazards = Object.freeze(this.directorManualHazards.filter(survives));
    return points;
  }

  private pruneDirectorManualHazards(): void {
    if (this.directorManualHazards.length === 0) {
      return;
    }

    const cutoff = this.runState.motion.distance - BEHIND_COURIER_DISTANCE;
    const retained = this.directorManualHazards.filter((spawn) => {
      const lifecycle = getTelegraphedHazardLifecycle(this.telegraphedHazardState, spawn);
      if (lifecycle && lifecycle.phase !== 'expired') {
        return true;
      }
      return spawn.hitbox.right >= cutoff;
    });
    if (retained.length !== this.directorManualHazards.length) {
      this.directorManualHazards = Object.freeze(retained);
    }
  }

  private getActiveCollectibleCount(): number {
    const consumedIds = this.runState.collectibles?.consumedCollectibleIds ?? [];
    if (consumedIds.length === 0) {
      return this.collectibleSpawns.length;
    }

    let count = 0;
    for (const spawn of this.collectibleSpawns) {
      if (!consumedIds.includes(getLogicalCollectibleSpawnIdentity(spawn))) {
        count += 1;
      }
    }
    return count;
  }

  private getActiveHazardCount(): number {
    const generatedCount = this.directorAutoHazardsEnabled
      ? (this.hazardStream?.spawns.length ?? 0)
      : 0;
    const retainedGeneratedCount = this.directorAutoHazardsEnabled
      ? this.retainedGeneratedTelegraphedHazards.length
      : 0;
    return generatedCount + retainedGeneratedCount + this.directorManualHazards.length;
  }

  private getActiveHazardSpawns(): ReadonlyArray<Readonly<LogicalHazardSpawnInstance>> {
    const generated = this.directorAutoHazardsEnabled ? (this.hazardStream?.spawns ?? []) : [];
    const retainedGenerated = this.directorAutoHazardsEnabled
      ? this.retainedGeneratedTelegraphedHazards
      : [];
    if (retainedGenerated.length === 0 && this.directorManualHazards.length === 0) {
      return generated;
    }
    return Object.freeze([...generated, ...retainedGenerated, ...this.directorManualHazards]);
  }

  private readonly handleDirectorSkip = (): void => {
    if (this.awaitingStart || this.runState.phase !== 'running') return;
    const { motion } = this.runState;
    this.runState = {
      ...this.runState,
      motion: { ...motion, distance: motion.distance + DIRECTOR_SKIP_DISTANCE },
    };
    this.clearDirectorHazards();
  };

  private readonly handleDirectorDeath = (): void => {
    if (!this.viewportService || this.awaitingStart || this.runState.phase !== 'running') {
      return;
    }

    const viewport = this.viewportService.getSnapshot();
    const flightTuning =
      this.hazardStream?.policy?.flightTuning ?? this.services.flightTuning.getSnapshot();
    const runMotionTuning = this.getCachedRunMotionTuning(
      this.hazardStream?.schedulingWindow.scrollSpeed ??
        this.services.runMotion.getSnapshot().baseScrollSpeed,
    );
    // Without the dragon, which would absorb the forced hit.
    const { mount: _mount, ...unprotectedRun } = this.runState;
    const forcedDeath = stepPrototypeRun(unprotectedRun, 0, {
      collectibles: this.collectibleSpawns,
      flightBounds: PROTOTYPE_LOGICAL_FLIGHT_BOUNDS,
      flightTuning,
      hazards: [
        Object.freeze({
          hitbox: Object.freeze(
            createPrototypePlayerHitbox(this.runState.motion, this.runState.flight),
          ),
        }),
      ],
      runMotionTuning,
      thrustHeld: false,
    });

    if (!forcedDeath.enteredDead || !forcedDeath.state.finalResult) {
      throw new TypeError('Director death trigger must enter the authoritative fail state.');
    }

    this.runState = forcedDeath.state;
    this.enterRunFailState(forcedDeath.state.finalResult);
    this.renderRun(viewport);
  };

  private enterRunFailState(finalResult: Readonly<PrototypeRunResultSnapshot>): void {
    this.deathRetryState = enterPrototypeFailState(finalResult);
    // Contacts placed immediately after collision must survive the brief aftermath.
    // Activation remains gated on retry readiness in update().
    this.diagnosticsAccess?.setEligible(!this.services.lifecycle.isPaused());
    this.destroyDiagnosticsGestureOverlay();
    this.diagnosticsTouchRetryPending = false;
    this.services.input.releaseAll();
    this.resultShown = false;
    const viewport = this.viewportService?.getSnapshot();
    if (viewport) {
      this.showcase?.endRun(
        finalResult,
        getPrototypePlayerX(viewport),
        this.getCourierScreenY(viewport),
        !this.assistedRun,
      );
    }
  }

  private restartRun(
    seed: Parameters<typeof createGeneratedHazardStream>[0] = PROTOTYPE_LIVE_RUN_SEED,
  ): void {
    this.clearDirectorMemoryEvidenceBenchmark();
    this.diagnosticsAccess?.setEligible(false);
    this.destroyDiagnosticsGestureOverlay();
    this.diagnosticsTouchRetryPending = false;
    this.directorPerformancePresetId = null;
    this.directorPanel?.reset();
    this.retainedGeneratedTelegraphedHazards = Object.freeze([]);
    this.blastPoints = [];
    this.burnPoints = [];
    this.dragonMountPresentation?.reset();
    this.directorManualHazards = Object.freeze([]);
    this.directorHazardSerial = 0;
    this.directorSpikeGeneration = createRunGenerationState(seed);
    this.directorLaserVariantIndex = 0;
    this.directorZapperVariantIndex = 0;
    this.directorZapperGroupIndex = 0;
    this.runState = createPrototypeRunState(PROTOTYPE_LOGICAL_FLIGHT_BOUNDS);
    this.aftermathSeconds = 0;
    this.crashPlan = null;
    this.playerPresentation?.reset();
    this.startPlace.startNextRun();
    this.cityBackdropPresentation?.startIn(this.startPlace.current);
    this.deliveryRouteIndex = 0;
    this.deliveryRoute = createFirstDeliveryRoute(PROTOTYPE_LOGICAL_FLIGHT_BOUNDS);
    this.deathRetryState = createPrototypeDeathRetryState();
    this.hazardStream = createGeneratedHazardStream(
      seed,
      this.getCachedLiveHazardStreamContext(this.services.flightTuning.getSnapshot()),
      this.services.runMotion.getSnapshot(),
    );
    if (this.directorAutoHazardsEnabled) {
      this.collectibleSpawns = Object.freeze([]);
      this.collectibleScheduledPatternCount = -1;
      this.nextCollectiblePruneDistance = null;
      this.reconcileCollectiblesIfNeeded(true);
      this.telegraphedHazardState = stepTelegraphedHazardSimulation(
        createTelegraphedHazardSimulationState(),
        this.hazardStream.spawns,
        0,
        {
          positionY: this.runState.flight.positionY,
          runDistance: this.runState.motion.distance,
        },
      );
      this.timedZapperState = stepTimedZapperSimulation(
        createTimedZapperSimulationState(),
        this.hazardStream.spawns,
        0,
        this.runState.motion.distance,
      );
    } else {
      this.clearDirectorHazards();
    }
    this.services.input.releaseAll();
    this.resultShown = false;
    // Diagnostics can start a run while the title is still up.
    this.showcase?.beginRun(this.awaitingStart);
    this.awaitingStart = false;
    this.assistedRun = false;
  }

  private getCachedLiveHazardStreamContext(
    flightTuning: ReturnType<AppServices['flightTuning']['getSnapshot']>,
  ): ReturnType<typeof createLiveHazardStreamContext> {
    const observeEncounter = this.directorPanel?.observeEncounter;
    if (
      this.cachedHazardStreamContext &&
      this.cachedHazardStreamContextFlightTuning === flightTuning &&
      this.cachedHazardStreamContextObserver === observeEncounter
    ) {
      return this.cachedHazardStreamContext;
    }

    const context = createLiveHazardStreamContext(flightTuning, observeEncounter);
    this.cachedHazardStreamContext = context;
    this.cachedHazardStreamContextFlightTuning = flightTuning;
    this.cachedHazardStreamContextObserver = observeEncounter;
    return context;
  }

  private getCachedRunMotionTuning(baseScrollSpeed: number): Readonly<{ baseScrollSpeed: number }> {
    if (
      this.cachedRunMotionTuning &&
      Object.is(this.cachedRunMotionTuning.baseScrollSpeed, baseScrollSpeed)
    ) {
      return this.cachedRunMotionTuning;
    }

    const tuning = Object.freeze({ baseScrollSpeed });
    this.cachedRunMotionTuning = tuning;
    return tuning;
  }

  private clearRuntimeCaches(): void {
    this.cachedHazardStreamContext = undefined;
    this.cachedHazardStreamContextFlightTuning = undefined;
    this.cachedHazardStreamContextObserver = undefined;
    this.cachedRunMotionTuning = undefined;
  }

  private reconcileCollectiblesIfNeeded(force = false): void {
    if (!this.hazardStream) {
      return;
    }

    if (!this.directorAutoHazardsEnabled) {
      if (this.collectibleSpawns.length > 0) {
        this.collectibleSpawns = Object.freeze([]);
      }
      this.collectibleScheduledPatternCount = this.hazardStream.scheduledPatternCount;
      this.nextCollectiblePruneDistance = null;
      return;
    }

    const runDistance = this.runState.motion.distance;
    const scheduledPatternCountChanged =
      this.collectibleScheduledPatternCount !== this.hazardStream.scheduledPatternCount;
    const pruningDue =
      this.nextCollectiblePruneDistance !== null && runDistance > this.nextCollectiblePruneDistance;

    if (!force && !scheduledPatternCountChanged && !pruningDue) {
      return;
    }

    this.collectibleSpawns = reconcileGeneratedCollectibles(
      this.collectibleSpawns,
      this.hazardStream.spawns,
      PROTOTYPE_M6_TRIAL_HAZARD_PATTERN_CATALOG,
      runDistance,
    );
    this.collectibleScheduledPatternCount = this.hazardStream.scheduledPatternCount;
    this.nextCollectiblePruneDistance = getNextGeneratedCollectiblePruneDistance(
      this.collectibleSpawns,
    );
  }

  private renderRun(viewport: ReturnType<ViewportService['getSnapshot']>): void {
    const playerScreenX = getPrototypePlayerX(viewport);
    const projection = getPrototypeVerticalProjection(viewport);
    const activeHazards = this.getActiveHazardSpawns();

    const tierIndex = this.hazardStream?.policy?.difficulty.tierIndex ?? 0;
    const courierScreenY = this.getCourierScreenY(viewport);

    const tumble = this.resolveCourierTumble();
    const motion = this.getPresentedMotion(tumble);
    const idleDistance = this.titleSeconds * TITLE_DRIFT_SPEED;
    this.streetLights.begin();
    this.cityBackdropPresentation?.render(
      motion.distance,
      idleDistance,
      this.scenerySeconds,
      playerScreenX,
      viewport,
      this.streetLights,
    );
    const courier = { x: playerScreenX, y: courierScreenY };
    this.cityBackdropPresentation?.openGate(() => [
      { from: courier, radius: COURIER_RADIUS, to: courier },
      ...getHazardSpans(activeHazards, this.telegraphedHazardState, {
        courierX: playerScreenX,
        height: viewport.height,
        projection,
        runDistance: motion.distance,
        simulationSeconds: motion.simulationSeconds ?? 0,
        width: viewport.width,
      }),
    ]);
    this.streetLifePresentation?.render(
      motion.distance + idleDistance,
      this.scenerySeconds,
      playerScreenX,
      viewport,
      {
        crashSeconds: this.runState.phase === 'dead' ? this.aftermathSeconds : null,
        height: getStreetTop(viewport.height) - courierScreenY,
      },
      (x) => this.cityBackdropPresentation?.isWaterAt(x) ?? false,
    );
    if (this.timedZapperState.instances.length > 0) {
      this.generatedHazardPresentation?.sync(
        activeHazards,
        motion,
        playerScreenX,
        this.telegraphedHazardState,
        projection,
        { timedZappers: this.timedZapperState },
      );
    } else {
      this.generatedHazardPresentation?.sync(
        activeHazards,
        motion,
        playerScreenX,
        this.telegraphedHazardState,
        projection,
      );
    }
    const { piggyBank } = this.runState;
    this.generatedCollectiblePresentation?.sync(
      mergePiggyBankCoins(this.collectibleSpawns, piggyBank?.coins ?? []),
      this.runState.collectibles?.consumedCollectibleIds ?? [],
      motion,
      playerScreenX,
      projection,
      // A hit stops the run, and coins on their way must not hang in the air meanwhile.
      tumble ? null : { riding: this.runState.mount?.riding ?? false, screenY: courierScreenY },
      piggyBank?.bank ? (spawn) => isBankCoinDrawn(spawn, piggyBank, motion.distance) : undefined,
    );
    this.piggyBankPresentation?.render({
      courierX: playerScreenX,
      projection,
      runDistance: motion.distance,
      seconds: this.scenerySeconds,
      simulationSeconds: motion.simulationSeconds ?? 0,
      state: piggyBank,
      viewportWidth: viewport.width,
    });
    if (this.deliveryRoute) {
      this.firstDeliveryPresentation?.render(
        this.deliveryRoute,
        this.runState.delivery,
        motion.distance,
        playerScreenX,
        viewport.width,
        projection,
      );
    }
    this.playerPresentation?.setPosition(playerScreenX, courierScreenY);
    this.playerPresentation?.setRotation(tumble?.rotation ?? 0);
    this.renderDragonMount(motion, playerScreenX, courierScreenY, viewport.width, projection);
    if (!tumble) this.crashPresentation?.hide();
    const knocked =
      tumble !== null &&
      (this.crashPresentation?.render({
        carrying: this.runState.delivery?.phase === 'carrying',
        courierX: playerScreenX,
        courierY: courierScreenY,
        seconds: this.aftermathSeconds,
        tumble,
      }) ??
        false);
    if (!this.awaitingStart) {
      this.showcase?.update({
        blastPoints: this.blastPoints,
        burnPoints: this.burnPoints,
        fire: isDragonBreathingFire(this.runState.mount, motion.simulationSeconds ?? 0)
          ? (this.dragonMountPresentation?.getMouth() ?? null)
          : null,
        courierGrounded: this.playerPresentation?.isGrounded() ?? false,
        courierX: playerScreenX,
        courierY: courierScreenY,
        crash: tumble
          ? {
              impacts: tumble.impacts,
              knocked,
              runDistance: motion.distance,
              scraping: tumble.scraping && !this.services.lifecycle.isPaused(),
            }
          : null,
        deliveryRoute: this.deliveryRoute,
        frozen: this.services.lifecycle.isPaused() || this.directorSimulationFrozen,
        runState: this.runState,
        scrollSpeed: this.hazardStream?.schedulingWindow.scrollSpeed ?? 0,
        onWater: this.cityBackdropPresentation?.isWaterAt(playerScreenX) ?? false,
        streetY: getStreetTop(viewport.height),
        thrusting: this.isJetBurning() && !this.services.lifecycle.isPaused(),
        tierIndex,
        soundscape: readHazardSoundscape(
          activeHazards,
          this.telegraphedHazardState,
          motion.distance,
          this.runState.flight.positionY,
          motion.simulationSeconds ?? 0,
        ),
        stepCount: this.playerPresentation?.getStepCount() ?? 0,
      });
      this.blastPoints = [];
      this.burnPoints = [];
    }
    this.lightStreet(viewport, playerScreenX, courierScreenY);
    this.directorDebugOverlay?.render({
      collectibles: this.collectibleSpawns,
      consumedCollectibleIds: this.runState.collectibles?.consumedCollectibleIds ?? [],
      delivery: this.runState.delivery,
      deliveryRoute: this.deliveryRoute,
      flight: this.runState.flight,
      hazards: activeHazards,
      motion: this.runState.motion,
      nextPatternStartDistance: this.hazardStream?.nextPatternStartDistance ?? null,
      telegraphedHazards: this.telegraphedHazardState,
      timedZappers: this.timedZapperState,
      viewport,
    });
  }

  /** Rockets, the jet of the courier and the breath of the dragon light the pavement as they pass. */
  private lightStreet(
    viewport: ReturnType<ViewportService['getSnapshot']>,
    courierX: number,
    courierY: number,
  ): void {
    const streetY = getStreetTop(viewport.height);
    const shine = (x: number, y: number, light: Readonly<StreetGlow>): void =>
      this.streetLights.add({ ...light, height: Math.max(14, streetY - y), rise: 0, x });
    for (const { x, y } of this.generatedHazardPresentation?.getNozzles() ?? []) {
      shine(x, y, STREET_GLOWS.rocket);
    }
    if (this.isJetBurning()) shine(courierX - 12, courierY + 20, STREET_GLOWS.jet);
    const isBreathing = isDragonBreathingFire(
      this.runState.mount,
      this.runState.motion.simulationSeconds ?? 0,
    );
    const mouth = isBreathing ? this.dragonMountPresentation?.getMouth() : null;
    if (mouth) shine(mouth.x + 70, mouth.y + 14, STREET_GLOWS.fire);
    if (!this.playerPresentation) return;
    this.cityBackdropPresentation?.finish(
      this.streetLights,
      {
        figure: this.playerPresentation.getFigure(),
        grounded: this.playerPresentation.isGrounded(),
        steps: this.playerPresentation.getStepCount(),
        x: courierX,
        y: courierY,
      },
      viewport.width,
    );
  }

  /** Where the courier is drawn; collision and pickups keep using the raw flight position. */
  private getCourierScreenY(viewport: ReturnType<ViewportService['getSnapshot']>): number {
    const displayY = this.runState.flight.positionY + (this.resolveCourierTumble()?.offsetY ?? 0);
    return projectLogicalYToScreen(displayY, getPrototypeVerticalProjection(viewport));
  }

  private resolveCourierTumble(): Readonly<TumblePose> | null {
    if (this.runState.phase !== 'dead') return null;
    this.crashPlan ??= planCrash(
      PROTOTYPE_LOGICAL_FLIGHT_BOUNDS.floorY - this.runState.flight.positionY,
      this.hazardStream?.schedulingWindow.scrollSpeed ?? 0,
    );
    return resolveTumble(this.crashPlan, this.aftermathSeconds);
  }

  /** The world the player sees; after a hit it follows her slide while the run itself is over. */
  private getPresentedMotion(tumble: Readonly<TumblePose> | null): Readonly<RunMotionState> {
    const { motion } = this.runState;
    return tumble
      ? {
          distance: motion.distance + tumble.distance,
          simulationSeconds: (motion.simulationSeconds ?? 0) + this.aftermathSeconds,
        }
      : motion;
  }

  private renderDragonMount(
    motion: Readonly<RunMotionState>,
    courierX: number,
    courierY: number,
    viewportWidth: number,
    projection: ReturnType<typeof getPrototypeVerticalProjection>,
  ): void {
    const { mount, phase } = this.runState;
    const riding = phase === 'running' && (mount?.riding ?? false);
    const lantern = getDragonLantern(
      motion.distance,
      PROTOTYPE_LOGICAL_FLIGHT_BOUNDS,
      courierX + DRAGON_LANTERN_HALF_SIZE * 2,
    );
    const lit = !this.awaitingStart && !riding && lantern.index > (mount?.takenLanternIndex ?? -1);
    this.dragonMountPresentation?.render({
      courierX,
      courierY,
      elapsedSeconds: this.scenerySeconds - this.renderedScenerySeconds,
      lantern: lit ? lantern : null,
      projection,
      breathReady: (motion.simulationSeconds ?? 0) >= (mount?.breathReadyAtSeconds ?? 0),
      riding,
      runDistance: motion.distance,
      viewportWidth,
    });
    this.renderedScenerySeconds = this.scenerySeconds;
    this.playerPresentation?.setGuarded(
      phase === 'running' &&
        !riding &&
        isShieldedByDragon(mount, this.runState.motion.simulationSeconds ?? 0),
    );
  }

  /** On the dragon the finger steers the dragon, so the pack stays cold. */
  private isJetBurning(): boolean {
    return this.services.input.isThrustHeld() && !this.runState.mount?.riding;
  }

  private animateCourier(elapsedSeconds: number): void {
    this.scenerySeconds += elapsedSeconds;
    if (this.runState.phase === 'dead') {
      this.aftermathSeconds += elapsedSeconds;
      this.playerPresentation?.animateHit(
        this.aftermathSeconds,
        this.resolveCourierTumble() ?? undefined,
      );
      return;
    }
    const { positionY, velocityY } = this.runState.flight;
    this.playerPresentation?.animate({
      bounds: PROTOTYPE_LOGICAL_FLIGHT_BOUNDS,
      carrying: this.runState.delivery?.phase === 'carrying',
      deliveries: this.runState.delivery?.completedCount ?? 0,
      elapsedSeconds,
      positionY,
      riding: this.runState.mount?.riding ?? false,
      scrollSpeed: this.awaitingStart
        ? TITLE_DRIFT_SPEED
        : (this.hazardStream?.schedulingWindow.scrollSpeed ?? 0),
      thrusting: !this.awaitingStart && this.isJetBurning(),
      velocityY,
    });
  }

  private readonly handlePlaceChoice = (index: number): void => {
    this.startPlace.choose(index);
    this.showcase?.setKeptPlace(this.startPlace.pinned);
    // The title already shows where the run begins; a finished run keeps its place until the retry.
    if (this.awaitingStart) this.cityBackdropPresentation?.startIn(this.startPlace.current);
  };

  private readonly handlePauseToggle = (): void => {
    if (this.awaitingStart || this.runState.phase !== 'running') return;
    if (this.services.lifecycle.isPausedBy('user') && this.resumeBeats === null) {
      this.resumeBeats = RESUME_BEATS;
    } else {
      this.services.lifecycle.pause('user');
    }
  };

  /** Counts a paused run back in, so nobody drops into a hazard at full speed. */
  private updateResume(): void {
    // The press itself is spent, but a finger that stays down gives thrust from the first frame.
    const pressed = this.services.input.consumePrimaryActionPress();
    if (this.resumeBeats === null) {
      if (pressed) this.resumeBeats = RESUME_BEATS;
      return;
    }
    // Phaser reports shortened frames after a return, so the count uses the real clock.
    this.resumeBeats -=
      Math.min(this.services.time.getFrameSeconds(), MAXIMUM_RESUME_STEP_SECONDS) /
      RESUME_BEAT_SECONDS;
    if (this.resumeBeats > 0) this.showcase?.countIn(this.resumeBeats);
    else this.services.lifecycle.resume('user');
  }

  /**
   * Runs outside the frame loop, which sleeps in the background. Losing focus or leaving the app
   * during a run turns into an ordinary pause, so nobody returns straight into a hazard.
   */
  private readonly handleLifecycleChange: LifecycleListener = (paused, reason) => {
    const running = !this.awaitingStart && this.runState.phase === 'running';
    if (paused && reason !== 'user') {
      if (running && !this.directorMode && !this.services.lifecycle.isPausedBy('user')) {
        this.services.lifecycle.pause('user');
        return;
      }
    }
    // Every further interruption ends a count that is already running and a retry that is pending.
    this.resumeBeats = null;
    if (paused) this.diagnosticsTouchRetryPending = false;
    this.services.audio.setPaused(paused);
    if (paused && running && !this.assistedRun) {
      this.showcase?.saveRecord(this.runState.motion.distance);
    }
    this.showcase?.setPaused(running && this.services.lifecycle.isPausedBy('user'));
  };

  private readonly handleShutdown = (): void => {
    if (this.shutdownHandled) {
      return;
    }

    this.shutdownHandled = true;
    this.scale.off(Scale.Events.RESIZE, this.handleResize);
    this.stopWatchingSafeArea?.();
    this.stopWatchingSafeArea = undefined;
    this.destroyDirectorTools();
    this.destroyProductionDiagnosticsInput();
    this.destroyDiagnosticsGestureOverlay();
    this.diagnosticsBadge?.destroy();
    this.diagnosticsBadge = undefined;
    this.diagnosticsAccess = undefined;
    this.productionDiagnosticsEnabled = false;
    this.diagnosticsTouchRetryPending = false;
    this.cityBackdropPresentation?.destroy();
    this.cityBackdropPresentation = undefined;
    this.streetLifePresentation?.destroy();
    this.streetLifePresentation = undefined;
    this.crashPresentation?.destroy();
    this.crashPresentation = undefined;
    this.piggyBankPresentation?.destroy();
    this.piggyBankPresentation = undefined;
    this.generatedCollectiblePresentation?.destroy();
    this.generatedCollectiblePresentation = undefined;
    this.firstDeliveryPresentation?.destroy();
    this.firstDeliveryPresentation = undefined;
    this.dragonMountPresentation?.destroy();
    this.dragonMountPresentation = undefined;
    this.deliveryRoute = undefined;
    this.generatedHazardPresentation?.destroy();
    this.generatedHazardPresentation = undefined;
    this.collectibleSpawns = Object.freeze([]);
    this.collectibleScheduledPatternCount = -1;
    this.nextCollectiblePruneDistance = null;
    this.retainedGeneratedTelegraphedHazards = Object.freeze([]);
    this.directorManualHazards = Object.freeze([]);
    this.hazardStream = undefined;
    this.clearDirectorMemoryEvidenceBenchmark();
    this.clearRuntimeCaches();
    this.telegraphedHazardState = createTelegraphedHazardSimulationState();
    this.timedZapperState = createTimedZapperSimulationState();
    this.directorLaserVariantIndex = 0;
    this.directorZapperVariantIndex = 0;
    this.directorZapperGroupIndex = 0;
    this.playerPresentation?.destroy();
    this.playerPresentation = undefined;
    this.services.lifecycle.setListener(null);
    this.services.lifecycle.resume('user');
    this.showcase?.destroy();
    this.showcase = undefined;
    this.awaitingStart = false;
    this.inputAdapter?.destroy();
    this.inputAdapter = undefined;
    this.lifecycleAdapter?.destroy();
    this.lifecycleAdapter = undefined;
    this.deathRetryState = createPrototypeDeathRetryState();
    this.services.input.releaseAll();
  };
}
