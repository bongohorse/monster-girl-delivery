import { Scale, Scene } from 'phaser';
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
import { type DirectorHazardKind, DirectorHazards } from '../../devtools/DirectorHazards';
import { type DirectedRun, DirectorTools } from '../../devtools/DirectorTools';
import { ProductionDiagnostics } from '../../devtools/ProductionDiagnostics';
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
  type GeneratedHazardMotionSegment,
  type GeneratedHazardStreamState,
  PROTOTYPE_LIVE_RUN_SEED,
  planGeneratedHazardMotion,
  removeStreamHazards,
} from '../../generation/GeneratedHazardStream';
import { PROTOTYPE_LIVE_ENCOUNTER_POLICY_CONFIG } from '../../generation/LiveEncounterPolicy';
import { LIVE_PROTECTED_INTERVALS } from '../../generation/LiveProtectedIntervals';
import { PROTOTYPE_M6_TRIAL_HAZARD_PATTERN_CATALOG } from '../../generation/M6MoltenSpikeTrial';
import {
  getLogicalHazardSpawnIdentity,
  type LogicalHazardSpawnInstance,
} from '../../generation/PatternSpawnScheduler';
import { PROTOTYPE_PATTERN_VALIDATION_CONSTRAINTS } from '../../generation/PatternValidator';
import type { SeedInput } from '../../generation/SeededPrng';
import type { PrototypeMissileHorizontalLayout } from '../../hazards/PrototypeMissileHazard';
import { retainTelegraphs } from '../../hazards/RetainedTelegraphs';
import type { TelegraphedHazardTargetResolver } from '../../hazards/TelegraphedHazardLifecycle';
import {
  createTelegraphedHazardSimulationState,
  getCollisionHazardsForTelegraphedSimulation,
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
  type DragonMountRunState,
  getDragonLantern,
  isShieldedByDragon,
  splitMotionAtLantern,
} from '../../systems/DragonMount';
import { createPrototypePlayerHitbox, type LogicalHazard } from '../../systems/HazardCollision';
import type { ParcelDeliveryRoute } from '../../systems/ParcelDelivery';
import { mergePiggyBankCoins } from '../../systems/PiggyBank';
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
  getPrototypePlayerX,
  getPrototypeVerticalProjection,
  PROTOTYPE_LOGICAL_FLIGHT_BOUNDS,
  projectLogicalYToScreen,
} from '../PrototypeFlightLayout';
import { getLogicalViewportFromBacking } from '../RenderResolution';
import { RunShowcase } from '../RunShowcase';
import { getStreetTop } from '../Stage';
import { StartPlace } from '../StartPlace';

/** 1,000 m in logical run units. */
const DIRECTOR_SKIP_DISTANCE = 10_000;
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

/** The run as one frame shows it. After a hit the world follows her slide, though the run is over. */
interface RunView {
  readonly courier: Readonly<ScreenPoint>;
  readonly hazards: ReadonlyArray<Readonly<LogicalHazardSpawnInstance>>;
  readonly motion: Readonly<RunMotionState>;
  readonly projection: ReturnType<typeof getPrototypeVerticalProjection>;
  readonly simulationSeconds: number;
  readonly tumble: Readonly<TumblePose> | null;
  readonly viewport: Readonly<ViewportSnapshot>;
}

const isResultOpen = ({ elapsedSeconds, phase }: Readonly<PrototypeDeathRetryState>): boolean =>
  phase === 'retry-ready' || elapsedSeconds >= RESULT_DELAY_SECONDS;

const revealedDeliveryCount = (
  result: Readonly<PrototypeRunResultSnapshot>,
  aftermath: Readonly<PrototypeDeathRetryState>,
): number => {
  if (aftermath.phase === 'retry-ready') return result.deliveryCount;
  const shownSeconds = Math.max(0, aftermath.elapsedSeconds - RESULT_DELAY_SECONDS);
  const progress = Math.min(1, shownSeconds / DELIVERY_RESULT_REVEAL_SECONDS);
  return Math.floor(result.deliveryCount * progress * progress);
};

const selectNewRunSeed = (currentSeed: number): number => {
  const [seed = 0] = globalThis.crypto.getRandomValues(new Uint32Array(1));
  return seed === currentSeed ? (seed + 1) >>> 0 : seed;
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

/** Owns the run, moves it on, shows it, and lets the Director's tools look at it and change it. */
export class Foundation extends Scene {
  private readonly viewportService = new ViewportService(0, 0);
  /** CSS pixels per logical stage unit. */
  private stageCssScale = 1;

  // The run.
  private runState: PrototypeRunState = createPrototypeRunState(PROTOTYPE_LOGICAL_FLIGHT_BOUNDS);
  private hazardStream!: Readonly<GeneratedHazardStreamState>;
  private hazardStreamContext?: ReturnType<typeof createLiveHazardStreamContext>;
  /** Warnings and beams that are still going on although the stream has let go of them. */
  private retainedTelegraphs: ReadonlyArray<Readonly<LogicalHazardSpawnInstance>> = [];
  private telegraphedHazardState: Readonly<TelegraphedHazardSimulationState> =
    createTelegraphedHazardSimulationState();
  private timedZapperState: Readonly<TimedZapperSimulationState> =
    createTimedZapperSimulationState();
  private collectibleSpawns: ReadonlyArray<Readonly<LogicalCollectibleSpawnInstance>> = [];
  private collectibleScheduledPatternCount = -1;
  private nextCollectiblePruneDistance: number | null = null;
  private deliveryRoute!: Readonly<ParcelDeliveryRoute>;
  private deliveryRouteIndex = 0;
  /** Latched as soon as a run was easier than a player's run; such runs never set a record. */
  private assistedRun = false;

  // Around the run.
  private awaitingStart = false;
  private titleSeconds = 0;
  private startPlace = new StartPlace(DISTRICTS.length);
  private deathRetryState: Readonly<PrototypeDeathRetryState> = createPrototypeDeathRetryState();
  /** Beats until a paused run continues, or null while nobody has asked for it. */
  private resumeBeats: number | null = null;

  // The picture. Everything is made once in create(), which runs before anything else here.
  private showcase!: RunShowcase;
  private playerPresentation!: PrototypePlayerPresentation;
  private cityBackdropPresentation!: CityBackdropPresentation;
  private streetLifePresentation!: StreetLifePresentation;
  private generatedHazardPresentation!: GeneratedHazardPresentation;
  private generatedCollectiblePresentation!: GeneratedCollectiblePresentation;
  private piggyBankPresentation!: PiggyBankPresentation;
  private firstDeliveryPresentation!: FirstDeliveryPresentation;
  private dragonMountPresentation!: DragonMountPresentation;
  private crashPresentation!: CrashPresentation;
  private readonly streetLights = new StreetLights();
  /** Presentation clock of residents and other scenery. */
  private scenerySeconds = 0;
  private renderedScenerySeconds = 0;
  /** Seconds since the hit, for the presentation of the crash only. */
  private aftermathSeconds = 0;
  private crashPlan: Readonly<CrashPlan> | null = null;
  /** Where hazards burst since the last frame was shown. */
  private blastPoints: ReadonlyArray<ScreenPoint> = [];
  private burnPoints: ReadonlyArray<ScreenPoint> = [];

  // The tools.
  private directorTools?: DirectorTools;
  private diagnostics?: ProductionDiagnostics;
  private directorHazards = new DirectorHazards(PROTOTYPE_LIVE_RUN_SEED);
  private directorGodModeEnabled = false;
  private directorAutoHazardsEnabled = true;
  private directorSimulationFrozen = false;

  constructor(
    private readonly services: AppServices,
    private readonly directorMode: boolean,
  ) {
    super('Foundation');
  }

  create() {
    this.fitStage(this.scale.width, this.scale.height);
    if (!import.meta.env.DEV) {
      this.diagnostics = new ProductionDiagnostics(
        this,
        this.services.input,
        this.handleDiagnosticsToggle,
      );
    }
    new PhaserInputAdapter(this, this.services.input);
    new PhaserLifecycleAdapter(this.game, this.services.lifecycle);

    this.cameras.main.setBackgroundColor(0x121426);
    this.cityBackdropPresentation = new CityBackdropPresentation(this);
    this.streetLifePresentation = new StreetLifePresentation(this);
    this.crashPresentation = new CrashPresentation(this);
    this.piggyBankPresentation = new PiggyBankPresentation(this);
    this.generatedCollectiblePresentation = new GeneratedCollectiblePresentation(this);
    this.firstDeliveryPresentation = new FirstDeliveryPresentation(this);
    this.dragonMountPresentation = new DragonMountPresentation(this);
    this.generatedHazardPresentation = new GeneratedHazardPresentation(this);
    this.playerPresentation = new PrototypePlayerPresentation(this);
    this.showcase = new RunShowcase(this, this.services, {
      onPauseToggle: this.handlePauseToggle,
      onPlaceChoice: this.handlePlaceChoice,
    });

    // The tools come before the course, because the panel follows how it is made.
    if (this.diagnostics?.isEnabled()) this.openDirectorTools(true);
    else if (import.meta.env.DEV && this.directorMode) this.openDirectorTools(false);
    this.startCourse(PROTOTYPE_LIVE_RUN_SEED);

    this.services.lifecycle.setListener(this.handleLifecycleChange);
    // A page opened in portrait is already paused, before anything listened.
    this.services.audio.setPaused(this.services.lifecycle.isPaused());
    // Director sessions start in the run; players get the title once and retry without it.
    this.awaitingStart = !this.directorMode;
    if (this.awaitingStart) this.showcase.showTitle();
    else this.showcase.beginRun(false);

    this.scale.on(Scale.Events.RESIZE, this.handleResize);
    watchSafeAreaInsets(document.getElementById('safe-area-probe'), this.handleSafeAreaChange);
    this.layout(this.viewportService.getSnapshot());
  }

  update(time: number, delta: number) {
    const frameSeconds = this.services.time.update(delta);
    const viewport = this.viewportService.getSnapshot();
    this.directorTools?.measureFrame(time, frameSeconds);
    const seconds = this.directorSimulationFrozen ? 0 : frameSeconds;

    if (this.services.lifecycle.isPausedBy('user')) this.updateResume();
    if (this.awaitingStart) this.updateTitle(seconds);
    if (!this.awaitingStart) {
      if (this.runState.phase === 'dead') this.updateAftermath(seconds, viewport);
      else this.updateRun(seconds, viewport);
    }

    this.animateCourier(seconds);
    this.renderRun(viewport);
    this.directorTools?.updatePanel(
      delta,
      viewport,
      this.hazardStream,
      this.telegraphedHazardState,
    );
  }

  /** The city drifts by until a press starts the run. */
  private updateTitle(seconds: number): void {
    this.titleSeconds += seconds;
    if (this.services.lifecycle.isPaused() || !this.services.input.consumePrimaryActionPress()) {
      return;
    }
    this.awaitingStart = false;
    this.showcase.beginRun(true);
  }

  /** The run is over: she slides out, the card counts, and then a press starts the next run. */
  private updateAftermath(seconds: number, viewport: Readonly<ViewportSnapshot>): void {
    const { input, lifecycle } = this.services;
    const paused = lifecycle.isPaused();
    const previous = this.deathRetryState;
    this.deathRetryState = stepPrototypeDeathRetryState(previous, seconds);
    // For the picture only the world goes on: rockets fly, lasers burn out, zappers blink.
    this.stepHazards(seconds, undefined, this.getMissileLayout(viewport));
    this.diagnostics?.update(paused, this.deathRetryState.phase === 'retry-ready');

    const press = input.consumePrimaryActionPressSource();
    if (
      press !== null &&
      previous.phase === 'fail-state' &&
      this.deathRetryState.elapsedSeconds >= RESULT_SKIP_SECONDS &&
      !paused &&
      !this.diagnostics?.isGestureClaimed()
    ) {
      this.deathRetryState = stepPrototypeDeathRetryState(
        this.deathRetryState,
        PROTOTYPE_FAIL_STATE_DURATION_SECONDS,
      );
    }
    this.updateResultCard(previous);

    if (previous.phase !== 'retry-ready' || paused) return;
    if (this.diagnostics ? this.diagnostics.confirmsRetry(press) : press !== null) {
      this.restartWithNewSeed();
    }
  }

  private updateResultCard(previous: Readonly<PrototypeDeathRetryState>): void {
    const { phase, result } = this.deathRetryState;
    if (!result || !isResultOpen(this.deathRetryState)) return;
    const shown = revealedDeliveryCount(result, this.deathRetryState);
    if (
      isResultOpen(previous) &&
      phase === previous.phase &&
      shown === revealedDeliveryCount(result, previous)
    ) {
      return;
    }
    this.showcase.showResult(result, shown, phase === 'retry-ready');
  }

  /**
   * One frame of the run. The order decides what counts: first the speed and rules of this frame,
   * then every slice of it through the whole simulation, and only then the hazards that come next.
   */
  private updateRun(seconds: number, viewport: Readonly<ViewportSnapshot>): void {
    this.diagnostics?.rest();
    // While running, primary presses are thrust input rather than queued restart requests.
    this.services.input.consumePrimaryActionPress();
    const requestedRunMotion = this.services.runMotion.getSnapshot();
    const context = this.getHazardStreamContext();
    // Resolve parameters before movement, without aging or admitting new content.
    this.adoptHazardStream(
      advanceGeneratedHazardStream(
        this.hazardStream,
        this.runState.motion.distance,
        context,
        requestedRunMotion,
        0,
        false,
      ),
    );
    const motionPlan = planGeneratedHazardMotion(
      this.hazardStream,
      context,
      requestedRunMotion,
      seconds,
      this.directorAutoHazardsEnabled,
    );
    this.assistedRun ||= this.directorGodModeEnabled || !this.directorAutoHazardsEnabled;

    // Run each constant-parameter slice through the existing authoritative simulation. This
    // preserves continuous collision/Graze/collectible math while making difficulty/safety speed
    // and flight-authority boundaries independent of renderer frame partitioning.
    const thrustHeld = this.services.input.isThrustHeld();
    let plannedStream = motionPlan.stream;
    for (const segment of splitMotionAtLantern(
      motionPlan.segments,
      () => this.runState,
      thrustHeld,
      PROTOTYPE_LOGICAL_FLIGHT_BOUNDS,
    )) {
      plannedStream = this.stepRunSegment(segment, plannedStream, thrustHeld, viewport);
      if (this.runState.phase === 'dead') {
        this.enterRunFailState(viewport);
        return;
      }
    }

    // The planner already aged the stream through the completed frame and admitted what came due
    // on the way. Adopt that state; the commit at t=0 fills what a blast has just made free.
    this.adoptHazardStream(
      advanceGeneratedHazardStream(
        plannedStream,
        this.runState.motion.distance,
        context,
        requestedRunMotion,
        0,
        this.directorAutoHazardsEnabled,
      ),
    );
    this.directorHazards.prune(this.telegraphedHazardState, this.runState.motion.distance);
    this.reconcileCollectibles();
    this.stepHazards(0);
  }

  /** Moves the run through one slice of constant speed and returns the plan without what it cost. */
  private stepRunSegment(
    segment: Readonly<GeneratedHazardMotionSegment>,
    plannedStream: Readonly<GeneratedHazardStreamState>,
    thrustHeld: boolean,
    viewport: Readonly<ViewportSnapshot>,
  ): Readonly<GeneratedHazardStreamState> {
    const { flight, motion, mount } = this.runState;
    const runMotionTuning = { baseScrollSpeed: segment.scrollSpeed };
    const control = resolveFlightControl(mount, thrustHeld, segment.flightTuning);
    const missileLayout = this.getMissileLayout(viewport);
    const activeHazards = this.stepHazards(
      segment.durationSeconds,
      (seconds) => ({
        positionY: stepVerticalFlight(
          flight,
          seconds,
          control.thrustHeld,
          control.flightTuning,
          PROTOTYPE_LOGICAL_FLIGHT_BOUNDS,
        ).positionY,
        runDistance: stepRunMotion(motion, seconds, runMotionTuning).distance,
      }),
      missileLayout,
    );
    const collisionHazards = getCollisionHazardsForTimedZapperSimulation(
      this.timedZapperState,
      getCollisionHazardsForTelegraphedSimulation(this.telegraphedHazardState, activeHazards, {
        ...missileLayout,
        scrollSpeed: segment.scrollSpeed,
      }),
    );
    const { burntHazards, enteredDead, state } = stepPrototypeRun(
      this.runState,
      segment.durationSeconds,
      {
        broadphaseWorkCounters: this.directorTools?.broadphaseWork,
        coinReach: PROTOTYPE_COIN_MAGNET_REACH,
        collectibles: this.collectibleSpawns,
        deliveryRoute: this.deliveryRoute,
        flightBounds: PROTOTYPE_LOGICAL_FLIGHT_BOUNDS,
        flightTuning: segment.flightTuning,
        hazards: collisionHazards,
        mountsEnabled: true,
        piggyBanksEnabled: this.directorAutoHazardsEnabled,
        runMotionTuning,
        runSeed: this.hazardStream.generationState.seed,
        thrustHeld,
        zapperCollisionWorkCounters: this.directorTools?.zapperWork,
      },
    );
    this.runState = state;
    if (enteredDead) {
      if (!this.directorGodModeEnabled) return plannedStream;
      const { finalResult: _finalResult, ...survivingState } = state;
      this.runState = { ...survivingState, phase: 'running' };
    }

    const nextStream = this.applyDragon(
      mount,
      collisionHazards,
      burntHazards,
      plannedStream,
      viewport,
    );
    const { delivery } = this.runState;
    if (
      delivery?.routeId === this.deliveryRoute.id &&
      (delivery.phase === 'delivered' || delivery.phase === 'missed')
    ) {
      this.deliveryRouteIndex += 1;
      this.deliveryRoute = createFirstDeliveryRoute(
        PROTOTYPE_LOGICAL_FLIGHT_BOUNDS,
        this.deliveryRouteIndex,
      );
    }
    this.runState = {
      ...this.runState,
      motion: { ...this.runState.motion, distance: segment.endRunDistance },
    };
    return nextStream;
  }

  /** The dragon clears the screen when it comes and when it goes; its fire burns what it touches. */
  private applyDragon(
    previousMount: Readonly<DragonMountRunState> | undefined,
    collisionHazards: ReadonlyArray<Readonly<LogicalHazardSpawnInstance>>,
    burntHazards: ReadonlyArray<Readonly<LogicalHazard>>,
    plannedStream: Readonly<GeneratedHazardStreamState>,
    viewport: Readonly<ViewportSnapshot>,
  ): Readonly<GeneratedHazardStreamState> {
    const { mount } = this.runState;
    if (hasDragonBlasted(previousMount, mount)) {
      const points = this.destroyHazards(
        (spawn) => isDestroyedByDragonBlast(mount, spawn),
        viewport,
      );
      this.blastPoints = [...this.blastPoints, ...points];
      this.hazardStream = blastHazardStream(this.hazardStream, mount);
      this.collectibleSpawns = keepCoinsBeforeNextEncounter(
        this.collectibleSpawns,
        this.hazardStream,
      );
      return blastHazardStream(plannedStream, mount);
    }
    if (burntHazards.length === 0) return plannedStream;
    const burnt = new Set(
      collisionHazards
        .filter((hazard) => burntHazards.includes(hazard))
        .map(getLogicalHazardSpawnIdentity),
    );
    const isBurnt = (spawn: Readonly<LogicalHazardSpawnInstance>): boolean =>
      burnt.has(getLogicalHazardSpawnIdentity(spawn));
    this.burnPoints = [...this.burnPoints, ...this.destroyHazards(isBurnt, viewport)];
    this.hazardStream = removeStreamHazards(this.hazardStream, isBurnt, null);
    return removeStreamHazards(plannedStream, isBurnt, null);
  }

  /** Returns where the screen has to show their end. The stream keeps its own books. */
  private destroyHazards(
    isDestroyed: (spawn: Readonly<LogicalHazardSpawnInstance>) => boolean,
    viewport: Readonly<ViewportSnapshot>,
  ): ReadonlyArray<ScreenPoint> {
    const points = getBlastPoints(
      this.getActiveHazardSpawns().filter(isDestroyed),
      this.telegraphedHazardState,
      this.getHazardStage(this.runState.motion, viewport),
    );
    this.retainedTelegraphs = this.retainedTelegraphs.filter((spawn) => !isDestroyed(spawn));
    this.directorHazards.remove(isDestroyed);
    return points;
  }

  private adoptHazardStream(stream: Readonly<GeneratedHazardStreamState>): void {
    this.retainedTelegraphs = retainTelegraphs(
      this.retainedTelegraphs,
      this.hazardStream.spawns,
      stream.spawns,
      this.telegraphedHazardState,
    );
    this.hazardStream = stream;
  }

  /**
   * Moves warnings, beams and blinking zappers on from where the run stands and returns all hazards.
   * Zero seconds only take in hazards that are new and let go of those that have left.
   */
  private stepHazards(
    seconds: number,
    targetAt?: TelegraphedHazardTargetResolver,
    missileLayout?: Readonly<PrototypeMissileHorizontalLayout>,
  ): ReadonlyArray<Readonly<LogicalHazardSpawnInstance>> {
    const { flight, motion } = this.runState;
    const hazards = this.getActiveHazardSpawns();
    this.telegraphedHazardState = stepTelegraphedHazardSimulation(
      this.telegraphedHazardState,
      hazards,
      seconds,
      { positionY: flight.positionY, runDistance: motion.distance },
      targetAt,
      missileLayout,
    );
    this.timedZapperState = stepTimedZapperSimulation(
      this.timedZapperState,
      hazards,
      seconds,
      motion.distance,
    );
    return hazards;
  }

  private getActiveHazardSpawns(): ReadonlyArray<Readonly<LogicalHazardSpawnInstance>> {
    const generated = this.hazardStream.spawns;
    const manual = this.directorHazards.getSpawns();
    if (this.retainedTelegraphs.length === 0 && manual.length === 0) return generated;
    return [...generated, ...this.retainedTelegraphs, ...manual];
  }

  private getHazardStreamContext(): ReturnType<typeof createLiveHazardStreamContext> {
    const flightTuning = this.services.flightTuning.getSnapshot();
    if (this.hazardStreamContext?.baseFlightTuning === flightTuning) {
      return this.hazardStreamContext;
    }
    const context = createLiveHazardStreamContext(
      flightTuning,
      this.directorTools?.observeEncounter,
    );
    this.hazardStreamContext = context;
    return context;
  }

  /** Coins follow the encounters they belong to, so they only change when those do. */
  private reconcileCollectibles(): void {
    const { scheduledPatternCount, spawns } = this.hazardStream;
    const { distance } = this.runState.motion;
    const pruningDue =
      this.nextCollectiblePruneDistance !== null && distance > this.nextCollectiblePruneDistance;
    if (this.collectibleScheduledPatternCount === scheduledPatternCount && !pruningDue) return;

    this.collectibleSpawns = reconcileGeneratedCollectibles(
      this.collectibleSpawns,
      spawns,
      PROTOTYPE_M6_TRIAL_HAZARD_PATTERN_CATALOG,
      distance,
    );
    this.collectibleScheduledPatternCount = scheduledPatternCount;
    this.nextCollectiblePruneDistance = getNextGeneratedCollectiblePruneDistance(
      this.collectibleSpawns,
    );
  }

  private enterRunFailState(viewport: Readonly<ViewportSnapshot>): void {
    const { finalResult, flight } = this.runState;
    if (!finalResult) {
      throw new TypeError('Authoritative run end must provide a final result snapshot.');
    }
    this.deathRetryState = enterPrototypeFailState(finalResult);
    this.crashPlan = planCrash(
      PROTOTYPE_LOGICAL_FLIGHT_BOUNDS.floorY - flight.positionY,
      this.hazardStream.schedulingWindow.scrollSpeed,
    );
    // Contacts placed immediately after collision must survive the brief aftermath.
    // Activation remains gated on retry readiness in updateAftermath().
    this.diagnostics?.listen(this.services.lifecycle.isPaused());
    this.services.input.releaseAll();
    const { courier } = this.createView(viewport);
    this.showcase.endRun(finalResult, courier.x, courier.y, !this.assistedRun);
  }

  private restartWithNewSeed(): void {
    this.restartRun(selectNewRunSeed(this.hazardStream.generationState.seed));
  }

  private restartRun(seed: SeedInput): void {
    this.diagnostics?.rest();
    this.directorTools?.reset();
    this.blastPoints = [];
    this.burnPoints = [];
    this.dragonMountPresentation.reset();
    this.playerPresentation.reset();
    this.aftermathSeconds = 0;
    this.crashPlan = null;
    this.startPlace.startNextRun();
    this.cityBackdropPresentation.startIn(this.startPlace.current);
    this.startCourse(seed);
    this.services.input.releaseAll();
    // Diagnostics can start a run while the title is still up.
    this.showcase.beginRun(this.awaitingStart);
    this.awaitingStart = false;
    this.assistedRun = false;
  }

  /** Puts her at the start of the course that belongs to this seed. */
  private startCourse(seed: SeedInput): void {
    this.runState = createPrototypeRunState(PROTOTYPE_LOGICAL_FLIGHT_BOUNDS);
    this.deathRetryState = createPrototypeDeathRetryState();
    this.deliveryRouteIndex = 0;
    this.deliveryRoute = createFirstDeliveryRoute(PROTOTYPE_LOGICAL_FLIGHT_BOUNDS);
    const stream = createGeneratedHazardStream(
      seed,
      this.getHazardStreamContext(),
      this.services.runMotion.getSnapshot(),
    );
    this.hazardStream = this.directorAutoHazardsEnabled ? stream : clearHazardStream(stream, 0);
    this.retainedTelegraphs = [];
    this.directorHazards = new DirectorHazards(seed);
    this.collectibleSpawns = [];
    this.collectibleScheduledPatternCount = -1;
    this.reconcileCollectibles();
    this.telegraphedHazardState = createTelegraphedHazardSimulationState();
    this.timedZapperState = createTimedZapperSimulationState();
    this.stepHazards(0);
  }

  // From here on: the picture. Nothing below changes the run.

  private renderRun(viewport: Readonly<ViewportSnapshot>): void {
    const view = this.createView(viewport);
    this.streetLights.begin();
    this.renderPlace(view);
    this.renderCourse(view);
    const knocked = this.renderCourier(view);
    const fire = isDragonBreathingFire(this.runState.mount, view.simulationSeconds)
      ? this.dragonMountPresentation.getMouth()
      : null;
    if (!this.awaitingStart) this.updateShowcase(view, fire, knocked);
    this.lightStreet(view, fire);
    this.directorTools?.drawWireframes({
      collectibles: this.collectibleSpawns,
      consumedCollectibleIds: this.runState.collectibles?.consumedCollectibleIds ?? [],
      delivery: this.runState.delivery,
      deliveryRoute: this.deliveryRoute,
      flight: this.runState.flight,
      hazards: view.hazards,
      motion: this.runState.motion,
      nextPatternStartDistance: this.hazardStream.nextPatternStartDistance,
      telegraphedHazards: this.telegraphedHazardState,
      timedZappers: this.timedZapperState,
      viewport,
    });
  }

  private createView(viewport: Readonly<ViewportSnapshot>): Readonly<RunView> {
    const { flight, motion } = this.runState;
    const projection = getPrototypeVerticalProjection(viewport);
    const tumble = this.crashPlan ? resolveTumble(this.crashPlan, this.aftermathSeconds) : null;
    const simulationSeconds =
      (motion.simulationSeconds ?? 0) + (tumble ? this.aftermathSeconds : 0);
    return {
      // Collision and pickups keep using the raw flight position.
      courier: {
        x: getPrototypePlayerX(viewport),
        y: projectLogicalYToScreen(flight.positionY + (tumble?.offsetY ?? 0), projection),
      },
      hazards: this.getActiveHazardSpawns(),
      motion: tumble ? { distance: motion.distance + tumble.distance, simulationSeconds } : motion,
      projection,
      simulationSeconds,
      tumble,
      viewport,
    };
  }

  private renderPlace({ courier, hazards, motion, tumble, viewport }: Readonly<RunView>): void {
    const idleDistance = this.titleSeconds * TITLE_DRIFT_SPEED;
    this.cityBackdropPresentation.render(
      motion.distance,
      idleDistance,
      this.scenerySeconds,
      courier.x,
      viewport,
      this.streetLights,
    );
    this.cityBackdropPresentation.openGate(() => [
      { from: courier, radius: COURIER_RADIUS, to: courier },
      ...getHazardSpans(
        hazards,
        this.telegraphedHazardState,
        this.getHazardStage(motion, viewport),
      ),
    ]);
    this.streetLifePresentation.render(
      motion.distance + idleDistance,
      this.scenerySeconds,
      courier.x,
      viewport,
      {
        crashSeconds: tumble ? this.aftermathSeconds : null,
        height: getStreetTop(viewport.height) - courier.y,
      },
      this.cityBackdropPresentation.waterRange,
    );
  }

  /** Hazards, coins, the piggy bank and the parcels. */
  private renderCourse(view: Readonly<RunView>): void {
    const { courier, hazards, motion, projection, simulationSeconds, tumble, viewport } = view;
    const { collectibles, delivery, mount, piggyBank } = this.runState;
    this.generatedHazardPresentation.sync(
      hazards,
      motion,
      courier.x,
      this.telegraphedHazardState,
      projection,
      { timedZappers: this.timedZapperState },
    );
    this.generatedCollectiblePresentation.sync(
      mergePiggyBankCoins(this.collectibleSpawns, piggyBank?.coins ?? []),
      collectibles?.consumedCollectibleIds ?? [],
      motion,
      courier.x,
      projection,
      // A hit stops the run, and coins on their way must not hang in the air meanwhile.
      tumble ? null : { riding: mount?.riding ?? false, screenY: courier.y },
      piggyBank?.bank ? (spawn) => isBankCoinDrawn(spawn, piggyBank, motion.distance) : undefined,
    );
    this.piggyBankPresentation.render({
      courierX: courier.x,
      projection,
      runDistance: motion.distance,
      seconds: this.scenerySeconds,
      simulationSeconds,
      state: piggyBank,
      viewportWidth: viewport.width,
    });
    this.firstDeliveryPresentation.render(
      this.deliveryRoute,
      delivery,
      motion.distance,
      courier.x,
      viewport.width,
      projection,
    );
  }

  /** The courier, her dragon and her crash. Returns whether something has landed on her head. */
  private renderCourier(view: Readonly<RunView>): boolean {
    const { courier, tumble } = view;
    this.playerPresentation.setPosition(courier.x, courier.y);
    this.playerPresentation.setRotation(tumble?.rotation ?? 0);
    this.renderDragonMount(view);
    if (!tumble) {
      this.crashPresentation.hide();
      return false;
    }
    return this.crashPresentation.render({
      carrying: this.runState.delivery?.phase === 'carrying',
      courierX: courier.x,
      courierY: courier.y,
      seconds: this.aftermathSeconds,
      tumble,
    });
  }

  private renderDragonMount(view: Readonly<RunView>): void {
    const { courier, motion, projection, simulationSeconds, viewport } = view;
    const { mount, phase } = this.runState;
    const riding = phase === 'running' && (mount?.riding ?? false);
    const lantern = getDragonLantern(
      motion.distance,
      PROTOTYPE_LOGICAL_FLIGHT_BOUNDS,
      courier.x + DRAGON_LANTERN_HALF_SIZE * 2,
    );
    const lit = !this.awaitingStart && !riding && lantern.index > (mount?.takenLanternIndex ?? -1);
    this.dragonMountPresentation.render({
      breathReady: simulationSeconds >= (mount?.breathReadyAtSeconds ?? 0),
      courierX: courier.x,
      courierY: courier.y,
      elapsedSeconds: this.scenerySeconds - this.renderedScenerySeconds,
      lantern: lit ? lantern : null,
      projection,
      riding,
      runDistance: motion.distance,
      viewportWidth: viewport.width,
    });
    this.renderedScenerySeconds = this.scenerySeconds;
    this.playerPresentation.setGuarded(
      phase === 'running' && !riding && isShieldedByDragon(mount, simulationSeconds),
    );
  }

  /** Tells the HUD, the effects and the sound what has become of the run. */
  private updateShowcase(
    { courier, hazards, motion, simulationSeconds, tumble, viewport }: Readonly<RunView>,
    fire: ReturnType<DragonMountPresentation['getMouth']>,
    knocked: boolean,
  ): void {
    const paused = this.services.lifecycle.isPaused();
    this.showcase.update({
      blastPoints: this.blastPoints,
      burnPoints: this.burnPoints,
      courierGrounded: this.playerPresentation.isGrounded(),
      courierX: courier.x,
      courierY: courier.y,
      crash: tumble
        ? {
            impacts: tumble.impacts,
            knocked,
            runDistance: motion.distance,
            scraping: tumble.scraping && !paused,
          }
        : null,
      deliveryRoute: this.deliveryRoute,
      fire,
      frozen: paused || this.directorSimulationFrozen,
      onWater: this.cityBackdropPresentation.isWaterAt(courier.x),
      runState: this.runState,
      scrollSpeed: this.hazardStream.schedulingWindow.scrollSpeed,
      soundscape: readHazardSoundscape(
        hazards,
        this.telegraphedHazardState,
        motion.distance,
        this.runState.flight.positionY,
        simulationSeconds,
      ),
      stepCount: this.playerPresentation.getStepCount(),
      streetY: getStreetTop(viewport.height),
      thrusting: this.isJetBurning() && !paused,
      tierIndex: this.hazardStream.policy?.difficulty.tierIndex ?? 0,
    });
    this.blastPoints = [];
    this.burnPoints = [];
  }

  /** Rockets, the jet of the courier and the breath of the dragon light the pavement as they pass. */
  private lightStreet(
    { courier, viewport }: Readonly<RunView>,
    fire: ReturnType<DragonMountPresentation['getMouth']>,
  ): void {
    const streetY = getStreetTop(viewport.height);
    const shine = (x: number, y: number, light: Readonly<StreetGlow>): void =>
      this.streetLights.add({ ...light, height: Math.max(14, streetY - y), rise: 0, x });
    for (const { x, y } of this.generatedHazardPresentation.getNozzles()) {
      shine(x, y, STREET_GLOWS.rocket);
    }
    if (this.isJetBurning()) shine(courier.x - 12, courier.y + 20, STREET_GLOWS.jet);
    if (fire) shine(fire.x + 70, fire.y + 14, STREET_GLOWS.fire);
    this.cityBackdropPresentation.finish(
      this.streetLights,
      {
        figure: this.playerPresentation.getFigure(),
        grounded: this.playerPresentation.isGrounded(),
        steps: this.playerPresentation.getStepCount(),
        x: courier.x,
        y: courier.y,
      },
      viewport.width,
    );
  }

  private animateCourier(elapsedSeconds: number): void {
    this.scenerySeconds += elapsedSeconds;
    if (this.crashPlan) {
      this.aftermathSeconds += elapsedSeconds;
      this.playerPresentation.animateHit(
        this.aftermathSeconds,
        resolveTumble(this.crashPlan, this.aftermathSeconds),
      );
      return;
    }
    const { positionY, velocityY } = this.runState.flight;
    this.playerPresentation.animate({
      bounds: PROTOTYPE_LOGICAL_FLIGHT_BOUNDS,
      carrying: this.runState.delivery?.phase === 'carrying',
      deliveries: this.runState.delivery?.completedCount ?? 0,
      elapsedSeconds,
      positionY,
      riding: this.runState.mount?.riding ?? false,
      scrollSpeed: this.awaitingStart
        ? TITLE_DRIFT_SPEED
        : this.hazardStream.schedulingWindow.scrollSpeed,
      thrusting: !this.awaitingStart && this.isJetBurning(),
      velocityY,
    });
  }

  /** On the dragon the finger steers the dragon, so the pack stays cold. */
  private isJetBurning(): boolean {
    return this.services.input.isThrustHeld() && !this.runState.mount?.riding;
  }

  /** Missiles start at the edge of the screen, so they need to know where that is in the run. */
  private getMissileLayout(viewport: Readonly<ViewportSnapshot>) {
    return {
      playerRunDistance: this.runState.motion.distance,
      playerScreenX: getPrototypePlayerX(viewport),
      viewportLeft: 0,
      viewportRight: viewport.width,
    };
  }

  private getHazardStage(motion: Readonly<RunMotionState>, viewport: Readonly<ViewportSnapshot>) {
    return {
      courierX: getPrototypePlayerX(viewport),
      height: viewport.height,
      projection: getPrototypeVerticalProjection(viewport),
      runDistance: motion.distance,
      simulationSeconds: motion.simulationSeconds ?? 0,
      width: viewport.width,
    };
  }

  // The stage and the page around it.

  private readonly handleResize = (gameSize: Phaser.Structs.Size): void => {
    this.refreshViewport(gameSize.width, gameSize.height);
  };

  private readonly handleSafeAreaChange = (): void => {
    // A 180° landscape rotation can move a display cutout from left to right without changing
    // viewport dimensions. Re-read CSS safe-area env() values even when Phaser has no resize.
    this.refreshViewport(this.scale.width, this.scale.height);
  };

  private refreshViewport(backingWidth: number, backingHeight: number): void {
    this.cameras.resize(backingWidth, backingHeight);
    this.fitStage(backingWidth, backingHeight);
    this.layout(this.viewportService.getSnapshot());
  }

  private fitStage(backingWidth: number, backingHeight: number): void {
    const { cssScale, height, renderScale, width } = getLogicalViewportFromBacking(
      backingWidth,
      backingHeight,
      this.scale.zoom,
    );
    this.cameras.main.setOrigin(0, 0).setZoom(renderScale);
    this.stageCssScale = cssScale;
    // CSS reports cutout insets in CSS pixels; everything on the stage uses logical units.
    const insets = readSafeAreaInsets(document.getElementById('safe-area-probe'));
    this.viewportService.resize(width, height, {
      bottom: insets.bottom / cssScale,
      left: insets.left / cssScale,
      right: insets.right / cssScale,
      top: insets.top / cssScale,
    });
  }

  private layout(viewport: Readonly<ViewportSnapshot>): void {
    const safeTop = Math.min(viewport.height, viewport.safeArea.top);
    // The Director bar owns the top edge while it is open, so the run information moves below it.
    const showcaseTop = this.directorTools ? safeTop + DIRECTOR_BAR_CLEARANCE : safeTop;
    this.showcase.layout(
      { ...viewport, safeArea: { ...viewport.safeArea, top: showcaseTop } },
      this.cameras.main.zoom,
    );
    this.diagnostics?.layout(viewport);
    this.renderRun(viewport);
    this.directorTools?.layout(viewport, this.stageCssScale);
  }

  private readonly handlePlaceChoice = (index: number): void => {
    this.startPlace.choose(index);
    this.showcase.setKeptPlace(this.startPlace.pinned);
    // The title already shows where the run begins; a finished run keeps its place until the retry.
    if (this.awaitingStart) this.cityBackdropPresentation.startIn(this.startPlace.current);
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
    if (this.resumeBeats > 0) this.showcase.countIn(this.resumeBeats);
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
    if (paused) this.diagnostics?.forgetTouch();
    this.services.audio.setPaused(paused);
    if (paused && running && !this.assistedRun) {
      this.showcase.saveRecord(this.runState.motion.distance);
    }
    this.showcase.setPaused(running && this.services.lifecycle.isPausedBy('user'));
  };

  // What the tools may do to the run.

  private openDirectorTools(isDiagnostics: boolean): void {
    this.directorTools = new DirectorTools(this, this.services, this.directedRun, isDiagnostics);
  }

  private readonly handleDiagnosticsToggle = (enabled: boolean): void => {
    if (enabled) {
      this.openDirectorTools(true);
    } else {
      this.directorTools?.destroy();
      this.directorTools = undefined;
      this.directorHazards.clear();
      this.directorGodModeEnabled = false;
      this.directorAutoHazardsEnabled = true;
      this.directorSimulationFrozen = false;
    }
    this.layout(this.viewportService.getSnapshot());
  };

  private readonly directedRun: DirectedRun = {
    clearHazards: () => this.clearHazards(),
    readRuntime: () => {
      const consumedIds = this.runState.collectibles?.consumedCollectibleIds ?? [];
      const hazards = this.generatedHazardPresentation;
      return {
        activeCollectibleCount: this.collectibleSpawns.filter(
          (spawn) => !consumedIds.includes(getLogicalCollectibleSpawnIdentity(spawn)),
        ).length,
        activeHazardCount: this.hazardStream ? this.getActiveHazardSpawns().length : 0,
        laserPresentationCount: hazards.getLaserPresentationCount(),
        presentedCollectibleCount:
          this.generatedCollectiblePresentation.getPresentedCollectibleCount(),
        presentedHazardCount: hazards.getPresentedHazardCount(),
        primitiveHazardPresentationCount: hazards.getPrimitivePresentationCount(),
        sceneGameObjectCount: this.children.getChildren().length,
        zapperPresentationCount: hazards.getZapperPresentationCount(),
      };
    },
    readState: () => ({
      autoHazards: this.directorAutoHazardsEnabled,
      frozen: this.directorSimulationFrozen,
      godMode: this.directorGodModeEnabled,
      runDistance: this.runState.motion.distance,
      scrollSpeed: this.hazardStream.schedulingWindow.scrollSpeed,
      seed: this.hazardStream.generationState.seed,
      viewport: this.viewportService.getSnapshot(),
    }),
    restart: (seed) => this.restartRun(seed),
    restartWithNewSeed: () => this.restartWithNewSeed(),
    setAutoHazards: (enabled) => {
      this.directorAutoHazardsEnabled = enabled;
      this.clearHazards();
    },
    setFrozen: (frozen) => {
      this.directorSimulationFrozen = frozen;
      this.services.input.releaseAll();
    },
    setGodMode: (enabled) => {
      this.directorGodModeEnabled = enabled;
    },
    skipAhead: () => {
      if (!this.isRunOn()) return;
      const { motion } = this.runState;
      this.runState = {
        ...this.runState,
        motion: { ...motion, distance: motion.distance + DIRECTOR_SKIP_DISTANCE },
      };
      this.clearHazards();
    },
    spawnHazard: (kind) => this.spawnHazard(kind),
    triggerDeath: () => this.endRunByHand(),
  };

  private isRunOn(): boolean {
    return !this.awaitingStart && this.runState.phase === 'running';
  }

  private clearHazards(): void {
    this.assistedRun = true;
    this.hazardStream = clearHazardStream(this.hazardStream, this.runState.motion.distance);
    this.retainedTelegraphs = [];
    this.directorHazards.clear();
    this.collectibleSpawns = [];
    this.nextCollectiblePruneDistance = null;
    this.telegraphedHazardState = createTelegraphedHazardSimulationState();
    this.timedZapperState = createTimedZapperSimulationState();
    this.renderRun(this.viewportService.getSnapshot());
  }

  private spawnHazard(kind: DirectorHazardKind): void {
    if (this.runState.phase !== 'running') return;
    const viewport = this.viewportService.getSnapshot();
    this.directorHazards.spawn(kind, this.runState.motion.distance, viewport);
    this.stepHazards(0);
    this.renderRun(viewport);
  }

  private endRunByHand(): void {
    if (!this.isRunOn()) return;
    const { flight, motion } = this.runState;
    // Without the dragon, which would absorb the forced hit.
    const { mount: _mount, ...unprotectedRun } = this.runState;
    this.runState = stepPrototypeRun(unprotectedRun, 0, {
      collectibles: this.collectibleSpawns,
      flightBounds: PROTOTYPE_LOGICAL_FLIGHT_BOUNDS,
      flightTuning: this.services.flightTuning.getSnapshot(),
      hazards: [{ hitbox: createPrototypePlayerHitbox(motion, flight) }],
      runMotionTuning: this.services.runMotion.getSnapshot(),
      thrustHeld: false,
    }).state;
    const viewport = this.viewportService.getSnapshot();
    this.enterRunFailState(viewport);
    this.renderRun(viewport);
  }
}
