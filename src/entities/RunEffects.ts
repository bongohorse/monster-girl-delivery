import type { GameObjects, Scene } from 'phaser';
import { LARGEST_SHAKE } from '../game/Stage';
import { GAME_TEXT } from '../ui/GameText';
import { createGameText, UI_COLORS } from '../ui/GameTextStyle';
import type { DragonMouth } from './DragonMountPresentation';
import { ART_ATLAS_KEY, ART_UNIT, addArt } from './GameArt';
import type { ScreenPoint } from './HazardPlaces';

const EFFECT_DEPTH = 40;
const POPUP_COUNT = 2;
const FIRE_TINTS = [0xffffff, 0xffe27a, 0xffa52e, 0xff5a2a];
const CONFETTI_TINTS = [0xffd24a, 0xff8fa8, 0x8fe3c4, 0x9fd0ff, 0xffffff];
const DUST_TINTS = [0xd9cdf2, 0xb7a6dc] as const;
const SPRAY_TINTS = [0xe6f3ff, 0x9cc8ff] as const;
const FIREBALL_TINTS = [0xfff1b0, 0xffb545, 0xff6b2c, 0x8a6fb8];
const DEBRIS_TINTS = [0x3a2a5c, 0x6a4f96, 0xffa52e, 0xff5a2a];
const BLAZE_TINT = 0xff9a4c;
const FIRE_SPEED = 720;
/** Half the opening angle of the dragon's breath, in degrees. */
const FIRE_SPREAD = 8;
/** Pack nozzle relative to the courier's position anchor. */
const NOZZLE = { x: -20, y: 26 } as const;
/** PROTOTYPE largest shift of the picture in logical units, sideways as well as up and down. */
const SHAKES = {
  blast: 11,
  burn: 5,
  death: 10,
  jackpot: 13,
  mountLost: 7,
  superJackpot: LARGEST_SHAKE,
} as const;
/** The jet only stirs up the street while she flies this close to it. */
const GROUND_EFFECT_HEIGHT = 150;

export interface CourierTrail {
  readonly grounded: boolean;
  /** True only in the frame that touches the street after a flight. */
  readonly landed: boolean;
  readonly onWater?: boolean;
  readonly streetY: number;
  readonly thrusting: boolean;
  readonly x: number;
  readonly y: number;
}

type Emitter = GameObjects.Particles.ParticleEmitter;

/** Short-lived visual feedback. It reacts to run events and never decides or counts anything. */
export class RunEffects {
  /** Light of the dragon's arrival, running out over the street. */
  private readonly blaze: GameObjects.Image;
  private readonly bursts: Emitter;
  private readonly confetti: Emitter;
  private readonly debris: Emitter;
  private readonly dust: Emitter;
  private readonly dustBursts: Emitter;
  private readonly exhaust: Emitter;
  private readonly exhaustFloor: GameObjects.Particles.ParticleBounds;
  private readonly fireballs: Emitter;
  private readonly fireBreath: Emitter;
  private readonly grazeMark: GameObjects.Image;
  private readonly hearts: Emitter;
  private readonly popups: GameObjects.Text[];
  private readonly rings: GameObjects.Image[];
  private readonly scrapeDust: Emitter;
  private readonly shadow: GameObjects.Image;
  private readonly shards: Emitter;
  private readonly smoke: Emitter;
  private readonly splash: Emitter;
  private readonly streaks: Emitter;
  private readonly twinkles: Emitter;
  private fireAngle = 0;
  private nextPopup = 0;
  private nextRing = 0;
  private onWater = false;
  /** Every shake under way; only the strongest one shows. */
  private shakes: ReadonlyArray<Readonly<{ endsAt: number; units: number }>> = [];

  constructor(private readonly scene: Scene) {
    const emitter = (
      frame: string,
      depth: number,
      config: Phaser.Types.GameObjects.Particles.ParticleEmitterConfig,
    ): Emitter =>
      scene.add
        .particles(0, 0, ART_ATLAS_KEY, { emitting: false, frame, ...config })
        .setDepth(depth);
    // What her feet and the jet stir up: dust on the street, spray on the lake.
    const ground = {
      onEmit: (): number => {
        const [light, dark] = this.onWater ? SPRAY_TINTS : DUST_TINTS;
        return Math.random() < 0.5 ? light : dark;
      },
    };
    const size = (start: number, end: number) => ({ start: ART_UNIT * start, end: ART_UNIT * end });

    // Hidden until the first `follow` places it below the courier.
    this.shadow = addArt(scene, 'shadow', -3).setVisible(false);
    this.exhaust = emitter('spark', -2, {
      alpha: { start: 1, end: 0 },
      bounce: 0.4,
      frequency: 16,
      gravityY: 500,
      lifespan: { min: 220, max: 420 },
      rotate: { onEmit: (particle) => 90 + (particle ? -particle.velocityX * 0.12 : 0) },
      scale: size(1.3, 0.5),
      speedX: { min: -190, max: -40 },
      speedY: { min: 330, max: 620 },
      tint: FIRE_TINTS,
    });
    // Sparks skip over the street instead of falling through it.
    this.exhaustFloor = this.exhaust.addParticleBounds(-200, -400, 4_000, 800, false, false, false);
    this.smoke = emitter('puff', -4, {
      alpha: { start: 0.4, end: 0 },
      frequency: 42,
      lifespan: { min: 380, max: 620 },
      scale: size(0.25, 0.95),
      speedX: { min: -300, max: -200 },
      speedY: { min: 90, max: 190 },
      tint: ground,
    });
    this.splash = emitter('puff', -2, {
      alpha: { start: 0.6, end: 0 },
      frequency: 34,
      lifespan: { min: 240, max: 440 },
      scale: size(0.25, 0.85),
      speedX: { min: -420, max: 80 },
      speedY: { min: -90, max: -10 },
      tint: ground,
    });
    // Bursts need their own emitter: `explode` permanently ends the flow of a streaming one.
    this.dustBursts = emitter('puff', -2, {
      alpha: { start: 0.6, end: 0 },
      lifespan: { min: 260, max: 480 },
      scale: size(0.25, 0.9),
      speedX: { min: -420, max: 120 },
      speedY: { min: -90, max: -10 },
      tint: ground,
    });
    this.dust = emitter('puff', -2, {
      alpha: { start: 0.5, end: 0 },
      frequency: 95,
      lifespan: { min: 260, max: 420 },
      scale: size(0.18, 0.6),
      speedX: { min: -300, max: -190 },
      speedY: { min: -60, max: -15 },
      tint: ground,
    });
    // Kicked up ahead of her and left behind as the street runs on.
    this.scrapeDust = emitter('puff', 1, {
      alpha: { start: 0.62, end: 0 },
      frequency: 22,
      lifespan: { min: 260, max: 520 },
      scale: size(0.3, 1.15),
      speedX: { min: -260, max: 60 },
      speedY: { min: -120, max: -20 },
      tint: ground,
    });
    this.bursts = emitter('spark', EFFECT_DEPTH, {
      alpha: { start: 1, end: 0 },
      lifespan: { min: 240, max: 520 },
      rotate: {
        onEmit: (particle) =>
          particle ? (Math.atan2(particle.velocityY, particle.velocityX) * 180) / Math.PI : 0,
      },
      scale: size(1.9, 0.4),
      speed: { min: 110, max: 420 },
      tint: FIRE_TINTS,
    });
    this.twinkles = emitter('twinkle', EFFECT_DEPTH, {
      alpha: { start: 1, end: 0 },
      lifespan: { min: 220, max: 420 },
      rotate: { min: 0, max: 90 },
      scale: size(1, 0.15),
      speedX: { min: -210, max: 40 },
      speedY: { min: -120, max: 120 },
      tint: [0xffffff, 0xfff2a0, 0xffd84a],
    });
    this.confetti = emitter('shard', EFFECT_DEPTH, {
      alpha: { start: 1, end: 0 },
      gravityY: 520,
      lifespan: { min: 700, max: 1_200 },
      rotate: { start: 0, end: 540 },
      scale: { min: ART_UNIT * 0.6, max: ART_UNIT * 1.15 },
      speedX: { min: -330, max: 190 },
      speedY: { min: -380, max: -90 },
      tint: CONFETTI_TINTS,
    });
    this.shards = emitter('shard', EFFECT_DEPTH, {
      alpha: { start: 1, end: 0.6 },
      gravityY: 1_300,
      lifespan: { min: 500, max: 900 },
      rotate: { start: 0, end: 720 },
      scale: { min: ART_UNIT * 0.8, max: ART_UNIT * 1.7 },
      speedX: { min: -300, max: 260 },
      speedY: { min: -520, max: -120 },
      tint: [0xffd24a, 0xffb02e, 0xfff0a8, 0xe0851c],
    });
    this.fireballs = emitter('puff', EFFECT_DEPTH - 1, {
      alpha: { start: 1, end: 0 },
      lifespan: { min: 300, max: 620 },
      scale: size(0.9, 2.5),
      speed: { min: 20, max: 150 },
      tint: FIREBALL_TINTS,
    });
    this.fireBreath = emitter('puff', 3, {
      alpha: { start: 1, end: 0, ease: 'Cubic.easeIn' },
      // White hot at the teeth, red at the tip: a dense tongue ahead of the dragon.
      angle: { onEmit: () => this.fireAngle + (Math.random() * 2 - 1) * FIRE_SPREAD },
      color: [0xfffbe0, 0xffdf5a, 0xffa22c, 0xff5a24, 0xc93a24],
      frequency: 5,
      gravityY: -260,
      lifespan: { min: 190, max: 300 },
      rotate: { min: 0, max: 360 },
      scale: size(0.45, 1.6),
      speed: { min: FIRE_SPEED * 0.75, max: FIRE_SPEED },
    });
    this.debris = emitter('shard', EFFECT_DEPTH, {
      alpha: { start: 1, end: 0.4 },
      gravityY: 900,
      lifespan: { min: 420, max: 820 },
      rotate: { start: 0, end: 600 },
      scale: { min: ART_UNIT * 0.6, max: ART_UNIT * 1.3 },
      speed: { min: 120, max: 460 },
      tint: DEBRIS_TINTS,
    });
    this.hearts = emitter('heart', EFFECT_DEPTH, {
      alpha: { start: 1, end: 0 },
      lifespan: { min: 700, max: 1_200 },
      scale: size(0.7, 0.35),
      speedX: { min: -230, max: -90 },
      speedY: { min: -170, max: -50 },
    });
    this.streaks = emitter('streak', -60, {
      alpha: { start: 0.55, end: 0 },
      lifespan: 700,
      scale: { min: ART_UNIT * 1.2, max: ART_UNIT * 2.4 },
      speedX: { min: -2_300, max: -1_500 },
    });
    this.blaze = addArt(scene, 'glow', EFFECT_DEPTH - 2)
      .setBlendMode('ADD')
      .setVisible(false);
    this.rings = [0, 1].map(() => addArt(scene, 'ring', EFFECT_DEPTH).setVisible(false));
    this.grazeMark = addArt(scene, 'icon-graze', EFFECT_DEPTH + 1).setVisible(false);
    this.popups = Array.from({ length: POPUP_COUNT }, () =>
      createGameText(scene, 24, UI_COLORS.white)
        .setOrigin(0.5)
        .setDepth(EFFECT_DEPTH + 1)
        .setVisible(false),
    );
  }

  setResolution(resolution: number): void {
    for (const popup of this.popups) popup.setResolution(resolution);
  }

  /** Continuous effects that follow the courier: jet, stirred dust, footfall and shadow. */
  follow(trail: Readonly<CourierTrail>): void {
    const { grounded, landed, onWater = false, streetY, thrusting, x, y } = trail;
    this.onWater = onWater;
    const jetX = x + NOZZLE.x;
    this.exhaust.setPosition(jetX, y + NOZZLE.y);
    this.exhaustFloor.bounds.height = streetY + 6 - this.exhaustFloor.bounds.y;
    this.smoke.setPosition(jetX, y + NOZZLE.y + 16);
    this.splash.setPosition(jetX - 6, streetY + 4);
    this.dust.setPosition(x - 8, streetY + 3);
    this.toggle(this.exhaust, thrusting);
    this.toggle(this.smoke, thrusting);
    this.toggle(this.splash, thrusting && streetY - y < GROUND_EFFECT_HEIGHT);
    this.toggle(this.dust, grounded);
    if (landed) this.dustBursts.explode(7, x - 6, streetY + 3);
    const height = Math.max(0, streetY - 28 - y);
    this.shadow
      .setVisible(true)
      .setPosition(x - 2, streetY + 5)
      .setScale(ART_UNIT * Math.max(0.35, 0.95 - height / 520), ART_UNIT * 0.8)
      .setAlpha(Math.max(0.2, 0.9 - height / 420));
  }

  stopTrail(): void {
    for (const emitter of [this.exhaust, this.smoke, this.splash, this.dust, this.fireBreath]) {
      emitter.stop();
    }
  }

  /** The dragon's breath; `null` closes its mouth. */
  breatheFire(mouth: Readonly<DragonMouth> | null): void {
    if (mouth) {
      const { rotation, x, y } = mouth;
      this.fireBreath.setPosition(x, y);
      this.fireAngle = (rotation * 180) / Math.PI;
    }
    this.toggle(this.fireBreath, mouth !== null);
  }

  /** The fire got something: it goes up in flames where it stood. */
  burn(points: ReadonlyArray<ScreenPoint>): void {
    for (const point of points) {
      this.fireballs.explode(6, point.x, point.y);
      this.debris.explode(7, point.x, point.y);
    }
    this.shake(90, SHAKES.burn);
  }

  /** Teaches the dragon once, in the free sky ahead of her. */
  teachDive(x: number, y: number): void {
    this.popup(GAME_TEXT.dive, x + 230, y + 60, UI_COLORS.gold, 40, 2_200);
  }

  coins(x: number, y: number): void {
    this.twinkles.explode(4, x + 16, y - 4);
  }

  graze(x: number, y: number): void {
    this.bursts.explode(12, x + 10, y);
    this.ring(x, y, 0x8ff0ff, 0.9);
    this.floatGrazeMark(x + 40, y - 52);
  }

  pickup(x: number, y: number): void {
    this.twinkles.explode(14, x, y);
    this.ring(x, y, 0xffd84a, 1.2);
  }

  delivered(x: number, y: number, reward: string): void {
    this.confetti.explode(46, x + 30, y);
    this.hearts.explode(9, x + 30, y - 10);
    this.ring(x + 20, y, 0xff8fa8, 1.7);
    this.popup(reward, x + 60, y - 74, UI_COLORS.gold, 44);
  }

  recordPassed(x: number, y: number): void {
    this.confetti.explode(46, x + 20, y - 20);
    this.ring(x, y, 0xffd84a, 2.2);
  }

  jackpot(x: number, y: number, isSuper: boolean): void {
    const size = isSuper ? 1.5 : 1;
    this.shards.explode(60 * size, x, y);
    this.twinkles.explode(48 * size, x, y);
    this.bursts.explode(40 * size, x, y);
    this.ring(x, y, 0xfff0a8, 9 * size, 420 * size, 0.55);
    this.ring(x, y, 0xffd84a, 4 * size);
    this.flare(x, y, 0xffd24a, 15 * size);
    this.shake(300 * size, isSuper ? SHAKES.superJackpot : SHAKES.jackpot);
  }

  /** One of the giant coins; their number counts, so each one shows it. */
  superCoin(x: number, y: number, reward: string): void {
    this.twinkles.explode(18, x + 20, y);
    this.shards.explode(10, x + 20, y);
    this.ring(x + 10, y, 0xffd84a, 1.6);
    this.popup(reward, x + 40, y - 56, UI_COLORS.gold, 42);
  }

  mounted(x: number, y: number): void {
    this.bursts.explode(34, x, y);
    this.twinkles.explode(20, x, y);
    this.ring(x, y, 0x7dffc8, 2.6);
  }

  /** A shock wave runs out from the courier and every hazard on the screen bursts. */
  blast(x: number, y: number, points: ReadonlyArray<ScreenPoint>): void {
    this.ring(x, y, 0xffc46b, 13, 460, 0.45);
    this.flare(x, y, BLAZE_TINT, 22);
    for (const point of points) {
      this.fireballs.explode(8, point.x, point.y);
      this.bursts.explode(12, point.x, point.y);
      this.debris.explode(8, point.x, point.y);
    }
    this.shake(260, SHAKES.blast);
  }

  /** A flash that opens up and fades. */
  private flare(x: number, y: number, tint: number, size: number): void {
    this.scene.tweens.killTweensOf(this.blaze);
    this.blaze
      .setPosition(x, y)
      .setTint(tint)
      .setAlpha(0.85)
      .setScale(ART_UNIT * 2)
      .setVisible(true);
    this.scene.tweens.add({
      targets: this.blaze,
      alpha: 0,
      scale: ART_UNIT * size,
      duration: 420,
      ease: 'Quad.easeOut',
      onComplete: () => this.blaze.setVisible(false),
    });
  }

  mountLost(x: number, y: number): void {
    this.bursts.explode(38, x, y);
    this.ring(x, y, 0xffffff, 2.2);
    this.shake(180, SHAKES.mountLost);
  }

  death(x: number, y: number): void {
    this.stopTrail();
    this.bursts.explode(46, x, y);
    this.dustBursts.explode(16, x, y);
    this.ring(x, y, 0xffffff, 2.4);
    this.shake(320, SHAKES.death);
    this.scene.cameras.main.flash(110, 255, 235, 220, false);
  }

  /** She meets the street once more. */
  impact(x: number, streetY: number): void {
    this.dustBursts.explode(9, x, streetY + 3);
  }

  /** Dust along her way while she rolls and slides. */
  scrape(active: boolean, x: number, streetY: number): void {
    this.scrapeDust.setPosition(x + 6, streetY + 2);
    this.toggle(this.scrapeDust, active);
  }

  knock(x: number, y: number): void {
    this.twinkles.explode(8, x, y);
    this.ring(x, y, 0xffffff, 0.6);
  }

  speedUp(width: number, height: number): void {
    for (let index = 0; index < 18; index += 1) {
      this.streaks.emitParticleAt(width + (index % 6) * 90, ((index * 67) % 100) * 0.01 * height);
    }
  }

  destroy(): void {
    for (const emitter of [
      this.bursts,
      this.confetti,
      this.debris,
      this.dust,
      this.dustBursts,
      this.exhaust,
      this.fireballs,
      this.fireBreath,
      this.hearts,
      this.scrapeDust,
      this.shards,
      this.smoke,
      this.splash,
      this.streaks,
      this.twinkles,
    ]) {
      emitter.destroy();
    }
    this.shadow.destroy();
    const marks = [this.blaze, this.grazeMark, ...this.popups, ...this.rings];
    this.scene.tweens.killTweensOf(marks);
    for (const mark of marks) mark.destroy();
  }

  /**
   * Shakes the picture by at most `units` in every direction, whatever the size of the screen. A camera
   * knows one shake at a time: the strongest one shows, and a weaker one goes on if it outlasts it.
   */
  private shake(milliseconds: number, units: number): void {
    this.shakes = [...this.shakes, { endsAt: this.scene.time.now + milliseconds, units }];
    this.playStrongestShake();
  }

  private playStrongestShake(): void {
    const { now } = this.scene.time;
    this.shakes = this.shakes.filter(({ endsAt }) => endsAt > now);
    if (this.shakes.length === 0) return;
    const strongest = this.shakes.reduce((best, next) => (next.units > best.units ? next : best));
    const camera = this.scene.cameras.main;
    const { height, shakeEffect, width, zoom } = camera;
    // Phaser takes shares of the camera, which measures pixels, and applies the zoom on top.
    const intensity = shakeEffect.intensity
      .clone()
      .set(strongest.units / (width * zoom), strongest.units / (height * zoom));
    camera.shake(strongest.endsAt - now, intensity, true, (_camera: unknown, progress: number) => {
      if (progress === 1) this.playStrongestShake();
    });
  }

  private toggle(emitter: Emitter, active: boolean): void {
    if (active === emitter.emitting) return;
    if (active) emitter.start();
    else emitter.stop();
  }

  private ring(
    x: number,
    y: number,
    tint: number,
    size: number,
    duration = 300,
    alpha = 0.9,
  ): void {
    const ring = this.rings[this.nextRing];
    this.nextRing = (this.nextRing + 1) % this.rings.length;
    if (!ring) return;
    this.scene.tweens.killTweensOf(ring);
    ring
      .setPosition(x, y)
      .setTint(tint)
      .setAlpha(alpha)
      .setScale(ART_UNIT * 0.3)
      .setVisible(true);
    this.scene.tweens.add({
      targets: ring,
      alpha: 0,
      scale: ART_UNIT * size,
      duration,
      ease: 'Quad.easeOut',
      onComplete: () => ring.setVisible(false),
    });
  }

  private floatGrazeMark(x: number, y: number): void {
    const mark = this.grazeMark;
    this.scene.tweens.killTweensOf(mark);
    mark
      .setPosition(x, Math.max(34, y))
      .setAlpha(1)
      .setScale(ART_UNIT * 1.5)
      .setVisible(true);
    this.scene.tweens.add({
      targets: mark,
      y: Math.max(20, y - 26),
      alpha: 0,
      delay: 260,
      duration: 300,
      onComplete: () => mark.setVisible(false),
    });
  }

  private popup(
    text: string,
    x: number,
    y: number,
    color: string,
    size: number,
    holdMilliseconds = 520,
  ): void {
    const popup = this.popups[this.nextPopup];
    this.nextPopup = (this.nextPopup + 1) % this.popups.length;
    if (!popup) return;
    this.scene.tweens.killTweensOf(popup);
    popup
      .setText(text)
      .setColor(color)
      .setFontSize(size)
      .setPosition(x, Math.max(34, y))
      .setAlpha(1)
      .setScale(0.4)
      .setVisible(true);
    this.scene.tweens.add({ targets: popup, scale: 1, duration: 180, ease: 'Back.easeOut' });
    this.scene.tweens.add({
      targets: popup,
      y: Math.max(20, y - 30),
      alpha: 0,
      delay: holdMilliseconds,
      duration: 380,
      onComplete: () => popup.setVisible(false),
    });
  }
}
