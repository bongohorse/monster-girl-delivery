import type { Scene } from 'phaser';
import type { AudioService, SoundCue } from '../audio/AudioService';
import { type HazardSoundscape, SILENT_SOUNDSCAPE } from '../audio/HazardSoundscape';
import type { Song, SoundSet } from '../audio/SoundOptions';
import { PROTOTYPE_DELIVERY_TUNING } from '../config/DeliveryTuning';
import type { Haptics } from '../core/Haptics';
import type { ViewportSnapshot } from '../core/ViewportService';
import { RESTING_HEAD } from '../entities/CourierTumble';
import { resolveDistrictStretch } from '../entities/DistrictPlan';
import type { DragonMouth } from '../entities/DragonMountPresentation';
import type { District } from '../entities/GameArt';
import type { ScreenPoint } from '../entities/HazardPlaces';
import { RecordMark } from '../entities/RecordMark';
import { RunEffects } from '../entities/RunEffects';
import type { SaveManager } from '../persistence/SaveManager';
import type { ParcelDeliveryRoute } from '../systems/ParcelDelivery';
import {
  calculateDeliveryReward,
  type PrototypeRunResultSnapshot,
} from '../systems/PrototypeRunResult';
import type { PrototypeRunState } from '../systems/PrototypeRunSimulation';
import { type RunEvent, readRunEvents } from '../systems/RunEvents';
import { formatCount } from '../ui/GameText';
import { PlacePicker } from '../ui/PlacePicker';
import { RunHud } from '../ui/RunHud';
import { PausePanel, ResultPanel, TitlePanel } from '../ui/RunPanels';

export interface RunShowcaseServices {
  readonly audio: AudioService;
  readonly haptics: Haptics;
  readonly save: SaveManager;
}

export interface RunShowcaseActions {
  readonly onPauseToggle: () => void;
  /** The player tapped the picture of a place to start in. */
  readonly onPlaceChoice: (index: number) => void;
}

/** What a crashed courier is doing in this frame. */
export interface CrashMoment {
  /** How often she has hit the street so far. */
  readonly impacts: number;
  /** The falling thing has reached her head. */
  readonly knocked: boolean;
  /** Where the picture is by now; the run itself has ended before. */
  readonly runDistance: number;
  /** She rolls or slides along the street. */
  readonly scraping: boolean;
}

export interface RunShowcaseFrame {
  /** Screen places of the hazards the blast of a dragon has just destroyed. */
  readonly blastPoints: ReadonlyArray<ScreenPoint>;
  /** Screen places of the hazards its fire has just burnt. */
  readonly burnPoints: ReadonlyArray<ScreenPoint>;
  readonly courierGrounded: boolean;
  readonly courierX: number;
  readonly courierY: number;
  /** Aftermath of the hit: contacts with the street and the thing that lands on her head. */
  readonly crash: Readonly<CrashMoment> | null;
  readonly deliveryRoute: Readonly<ParcelDeliveryRoute> | undefined;
  /** The mouth of a dragon that is breathing fire right now. */
  readonly fire: Readonly<DragonMouth> | null;
  /** Paused or stopped by a Director tool; nothing may keep streaming. */
  readonly frozen: boolean;
  readonly runState: Readonly<PrototypeRunState>;
  /** Applied speed, which trails the tier until older encounters have cleared. */
  readonly scrollSpeed: number;
  /** Screen height of the street surface. */
  readonly streetY: number;
  /** The jetpack is burning; a rider steers without it. */
  readonly thrusting: boolean;
  readonly tierIndex: number;
  readonly soundscape: Readonly<HazardSoundscape>;
  /** She runs on the lake, so her feet stir up water instead of dust. */
  readonly onWater: boolean;
  /** Footfalls of the running courier so far. */
  readonly stepCount: number;
}

/** A growing count of one hazard moment plays its cue once. */
const HAZARD_CUES: ReadonlyArray<
  readonly [moment: Exclude<keyof HazardSoundscape, 'humLevel'>, cue: SoundCue]
> = [
  ['warnings', 'warning'],
  ['locks', 'lock'],
  ['launches', 'launch'],
  ['charges', 'charge'],
  ['beams', 'discharge'],
];

/**
 * Everything around the run that the player sees or hears: HUD, title, results, pause, effects and
 * sound. It consumes authoritative snapshots and can be removed without changing a single run.
 */
export class RunShowcase {
  private readonly effects: RunEffects;
  private readonly hud: RunHud;
  private readonly pausePanel: PausePanel;
  private readonly placePicker: PlacePicker;
  private readonly recordMark: RecordMark;
  private readonly resultPanel: ResultPanel;
  private readonly titlePanel: TitlePanel;
  private bestBeforeRun: number;
  /** This run is the best so far; a pause may have saved it before it ends. */
  private newRecord = false;
  private recordPassed = false;
  private observed: Readonly<PrototypeRunState> | null = null;
  private scrollSpeed = Number.POSITIVE_INFINITY;
  private viewport: Readonly<ViewportSnapshot> | null = null;
  private breathing = false;
  private diveTaught = false;
  private grounded = true;
  private soundscape: Readonly<HazardSoundscape> = SILENT_SOUNDSCAPE;
  private stepCount = 0;
  private district: District = 'oldtown';
  private gateDistance = 0;
  private countedDeliveries = 0;
  private crashImpacts = 0;
  private crashKnocked = false;

  constructor(
    scene: Scene,
    private readonly services: Readonly<RunShowcaseServices>,
    actions: Readonly<RunShowcaseActions>,
  ) {
    this.bestBeforeRun = services.save.getSnapshot().bestDistance;
    this.effects = new RunEffects(scene);
    this.recordMark = new RecordMark(scene);
    this.titlePanel = new TitlePanel(scene);
    this.resultPanel = new ResultPanel(scene);
    this.pausePanel = new PausePanel(scene, {
      onSong: this.chooseSong,
      onSoundSet: this.chooseSoundSet,
    });
    this.hud = new RunHud(scene, {
      onMuteToggle: this.toggleMute,
      onPauseToggle: () => {
        actions.onPauseToggle();
        // After the toggle, because a click cut off by the pause would sound when the run goes on.
        services.audio.play('tap');
      },
    });
    this.placePicker = new PlacePicker(scene, (index) => {
      services.audio.play('tap');
      actions.onPlaceChoice(index);
    });
    this.placePicker.setKept(null);
    const { muted, song, soundSet } = services.save.getSnapshot();
    services.audio.setSong(song);
    services.audio.setSoundSet(soundSet);
    this.pausePanel.markSounds(soundSet, song);
    services.audio.preload();
    services.audio.setMuted(muted);
    services.haptics.setMuted(muted);
    this.hud.setMuted(muted);
    if (typeof window !== 'undefined') {
      window.addEventListener('pointerdown', services.audio.unlock);
      window.addEventListener('pointerup', services.audio.unlock);
      window.addEventListener('keydown', services.audio.unlock);
    }
  }

  showTitle(): void {
    this.hud.setRunning(false);
    this.titlePanel.show(this.services.save.getSnapshot().bestDistance);
    this.placePicker.show('bottom');
    this.services.audio.setMood('calm');
  }

  beginRun(fromTitle: boolean): void {
    if (fromTitle) this.titlePanel.hide();
    this.resultPanel.hide();
    this.placePicker.hide();
    this.bestBeforeRun = this.services.save.getSnapshot().bestDistance;
    this.newRecord = false;
    this.recordPassed = false;
    this.recordMark.hide();
    this.observed = null;
    this.scrollSpeed = Number.POSITIVE_INFINITY;
    this.soundscape = SILENT_SOUNDSCAPE;
    this.grounded = true;
    this.breathing = false;
    const { district, end } = resolveDistrictStretch(0);
    this.district = district;
    this.gateDistance = end;
    this.countedDeliveries = 0;
    this.crashImpacts = 0;
    this.crashKnocked = false;
    this.effects.scrape(false, 0, 0);
    this.hud.setRunning(true);
    this.services.audio.preload();
    this.services.audio.setMood('run', 0);
    this.services.audio.play('start');
  }

  update(frame: Readonly<RunShowcaseFrame>): void {
    const { courierGrounded, courierX, courierY, deliveryRoute, runState, streetY } = frame;
    const running = runState.phase === 'running';
    const moving = running && !frame.frozen;
    const landed = moving && courierGrounded && !this.grounded;
    if (moving) this.playSteps(courierGrounded, landed, frame.stepCount);
    this.effects.follow({
      grounded: moving && courierGrounded,
      landed,
      onWater: frame.onWater,
      streetY,
      thrusting: moving && frame.thrusting,
      x: courierX,
      y: courierY,
    });
    this.services.audio.setThrust(moving && frame.thrusting);
    this.breatheFire(moving ? frame.fire : null);
    this.playHazards(running ? frame.soundscape : SILENT_SOUNDSCAPE);
    if (frame.crash) {
      this.playCrash(frame.crash, courierX, courierY, streetY);
      // The mark stands in the street, so it moves on with it while she slides.
      this.recordMark.render(
        this.bestBeforeRun,
        frame.crash.runDistance,
        courierX,
        streetY,
        this.recordPassed,
      );
    }
    if (!running) return;

    if (this.observed) {
      for (const event of readRunEvents(this.observed, runState)) {
        this.celebrate(event, courierX, courierY);
      }
    }
    if (frame.blastPoints.length > 0) {
      this.services.audio.play('blast');
      this.services.haptics.play('blast');
      this.effects.blast(courierX, courierY, frame.blastPoints);
    }
    if (frame.burnPoints.length > 0) {
      this.services.audio.play('burn');
      this.effects.burn(frame.burnPoints);
    }
    this.observed = runState;
    this.showRecord(runState.motion.distance, courierX, courierY, streetY);
    if (frame.scrollSpeed > this.scrollSpeed) {
      this.services.audio.setMood('run', frame.tierIndex);
      this.services.audio.play('speed-up');
      if (this.viewport) {
        this.effects.speedUp(this.viewport.width, this.viewport.height);
      }
    }
    this.scrollSpeed = frame.scrollSpeed;
    if (runState.motion.distance >= this.gateDistance) {
      const { district, end } = resolveDistrictStretch(runState.motion.distance);
      this.gateDistance = end;
      if (district !== this.district) this.services.audio.play('gate');
      this.district = district;
    }

    const { delivery, motion } = runState;
    const carrying = delivery?.phase === 'carrying';
    const deliveries = delivery?.completedCount ?? 0;
    const stop = carrying ? deliveryRoute?.recipient : deliveryRoute?.pickup;
    const distanceToStop = stop ? stop.runDistance - motion.distance : null;
    const announced =
      carrying || (distanceToStop ?? 0) <= PROTOTYPE_DELIVERY_TUNING.pickupCueLeadDistance;
    this.hud.update({
      bestDistance: this.bestBeforeRun,
      carrying,
      coins: (runState.collectibles?.collectedValue ?? 0) + calculateDeliveryReward(deliveries),
      customerIndex: deliveryRoute?.customerIndex ?? 0,
      deliveries,
      distanceToStop: announced ? distanceToStop : null,
      runDistance: motion.distance,
    });
  }

  /** Keeps a best distance even if the app never comes back from a pause. */
  saveRecord(distance: number): void {
    const { save } = this.services;
    save.recordRunDistance(distance);
    // Another open tab may have flown further since this run saved its record.
    this.newRecord = distance > this.bestBeforeRun && distance >= save.getSnapshot().bestDistance;
  }

  endRun(
    result: Readonly<PrototypeRunResultSnapshot>,
    courierX: number,
    courierY: number,
    countsForRecord: boolean,
  ): void {
    if (countsForRecord) this.saveRecord(result.finalDistance);
    else this.newRecord = false;
    this.effects.death(courierX, courierY);
    this.services.audio.setThrust(false);
    this.services.audio.setMood('calm');
    this.services.audio.play('death');
    this.services.haptics.play('crash');
  }

  showResult(
    result: Readonly<PrototypeRunResultSnapshot>,
    revealedDeliveries: number,
    retryReady: boolean,
  ): void {
    this.hud.setRunning(false);
    if (revealedDeliveries > this.countedDeliveries) this.services.audio.play('count');
    this.countedDeliveries = revealedDeliveries;
    this.placePicker.show('top');
    this.resultPanel.show({
      newRecord: this.newRecord,
      previousBest: this.newRecord
        ? this.bestBeforeRun
        : this.services.save.getSnapshot().bestDistance,
      result,
      retryReady,
      revealedDeliveries,
    });
    if (retryReady && this.newRecord) this.services.audio.play('record');
  }

  /** Marks the place every run begins at; null while runs move on by themselves. */
  setKeptPlace(index: number | null): void {
    this.placePicker.setKept(index);
  }

  setPaused(paused: boolean): void {
    this.pausePanel.setVisible(paused);
    this.hud.setPaused(paused);
  }

  /** A paused run is about to continue; `beats` falls to zero. */
  countIn(beats: number): void {
    this.pausePanel.countIn(beats);
  }

  layout(viewport: Readonly<ViewportSnapshot>, resolution: number): void {
    this.viewport = viewport;
    for (const part of [this.hud, this.titlePanel, this.resultPanel, this.pausePanel]) {
      part.setResolution(resolution);
      part.layout(viewport);
    }
    this.placePicker.layout(viewport);
    this.effects.setResolution(resolution);
  }

  destroy(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener('pointerdown', this.services.audio.unlock);
      window.removeEventListener('pointerup', this.services.audio.unlock);
      window.removeEventListener('keydown', this.services.audio.unlock);
    }
    this.services.audio.destroy();
    this.effects.destroy();
    this.recordMark.destroy();
    this.hud.destroy();
    this.titlePanel.destroy();
    this.resultPanel.destroy();
    this.pausePanel.destroy();
    this.placePicker.destroy();
  }

  private readonly chooseSong = (song: Song): void => {
    this.keepSong(song);
    this.services.audio.setSong(song, this.keepSong);
    // The player hears a choice at once, although the paused run stays silent.
    this.services.audio.preview('tap');
  };

  private readonly chooseSoundSet = (set: SoundSet): void => {
    this.keepSoundSet(set);
    this.services.audio.setSoundSet(set, this.keepSoundSet);
    this.services.audio.preview('jackpot');
  };

  /** Saves and lights a choice, or the song that plays on because a choice could not be loaded. */
  private readonly keepSong = (song: Song): void => {
    this.services.save.setSong(song);
    this.markSounds();
  };

  private readonly keepSoundSet = (set: SoundSet): void => {
    this.services.save.setSoundSet(set);
    this.markSounds();
  };

  private markSounds(): void {
    const { song, soundSet } = this.services.save.getSnapshot();
    this.pausePanel.markSounds(soundSet, song);
  }

  private readonly toggleMute = (): void => {
    const muted = !this.services.save.getSnapshot().muted;
    this.services.save.setMuted(muted);
    this.services.audio.setMuted(muted);
    this.services.haptics.setMuted(muted);
    this.hud.setMuted(muted);
    if (!muted) this.services.audio.play('tap');
  };

  private showRecord(distance: number, courierX: number, courierY: number, streetY: number): void {
    const passed = this.recordMark.render(
      this.bestBeforeRun,
      distance,
      courierX,
      streetY,
      this.recordPassed,
    );
    if (passed && !this.recordPassed) {
      this.services.audio.play('record');
      this.services.haptics.play('record');
      this.effects.recordPassed(courierX, courierY);
    }
    this.recordPassed = passed;
  }

  private breatheFire(mouth: Readonly<DragonMouth> | null): void {
    if (mouth && !this.breathing) this.services.audio.play('fire');
    this.breathing = mouth !== null;
    this.effects.breatheFire(mouth);
  }

  private playSteps(grounded: boolean, landed: boolean, stepCount: number): void {
    if (landed) this.services.audio.play('land');
    else if (grounded && stepCount !== this.stepCount) this.services.audio.play('step');
    this.grounded = grounded;
    this.stepCount = stepCount;
  }

  private playCrash(
    { impacts, knocked, scraping }: Readonly<CrashMoment>,
    courierX: number,
    courierY: number,
    streetY: number,
  ): void {
    if (impacts > this.crashImpacts) {
      this.services.audio.play('land');
      this.services.haptics.play('land');
      this.effects.impact(courierX, streetY);
    }
    if (knocked && !this.crashKnocked) {
      this.services.audio.play('bonk');
      this.services.haptics.play('bonk');
      this.effects.knock(courierX + RESTING_HEAD.x, courierY + RESTING_HEAD.y - 14);
    }
    this.effects.scrape(scraping, courierX, streetY);
    this.crashImpacts = impacts;
    this.crashKnocked = knocked;
  }

  private playHazards(soundscape: Readonly<HazardSoundscape>): void {
    const { audio } = this.services;
    for (const [moment, cue] of HAZARD_CUES) {
      if (soundscape[moment] > this.soundscape[moment]) audio.play(cue);
    }
    audio.setHum(soundscape.humLevel);
    audio.setBeam(soundscape.beams > 0);
    this.soundscape = soundscape;
  }

  private celebrate(event: RunEvent, x: number, y: number): void {
    const { audio, haptics } = this.services;
    switch (event.kind) {
      case 'coins':
        audio.play(event.gems > 0 ? 'gem' : 'coin');
        this.effects.coins(x, y);
        break;
      case 'graze':
        audio.play('graze');
        haptics.play('graze');
        this.effects.graze(x, y);
        break;
      case 'pickup':
        audio.play('pickup');
        this.effects.pickup(x, y);
        break;
      case 'delivered': {
        const bonus =
          calculateDeliveryReward(event.completedCount) -
          calculateDeliveryReward(Math.max(0, event.completedCount - 1));
        audio.play('delivered');
        haptics.play('delivered');
        this.effects.delivered(x, y, `+${formatCount(bonus)}`);
        break;
      }
      case 'mounted':
        audio.play('mount');
        this.effects.mounted(x, y);
        if (!this.diveTaught) this.effects.teachDive(x, y);
        this.diveTaught = true;
        break;
      case 'mount-lost':
        audio.play('shield');
        haptics.play('mount-lost');
        this.effects.mountLost(x, y);
        break;
      case 'piggy-arrived':
        audio.play(event.isSuper ? 'super-oink' : 'oink');
        break;
      case 'piggy-broken':
        audio.play('jackpot');
        haptics.play(event.isSuper ? 'super-jackpot' : 'jackpot');
        this.effects.jackpot(x + (event.isSuper ? 60 : 30), y, event.isSuper);
        break;
      case 'super-coins':
        audio.play('super-coin');
        haptics.play('super-coin');
        this.effects.superCoin(x, y, `+${formatCount(event.value)}`);
        break;
      case 'missed':
        audio.play('missed');
        break;
    }
  }
}
