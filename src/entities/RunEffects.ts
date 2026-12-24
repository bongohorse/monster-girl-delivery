import type { GameObjects, Scene } from 'phaser';
import { createGameText, toFontSize } from '../ui/GameTextStyle';

const EFFECT_DEPTH = 40;
const POPUP_COUNT = 6;
const FLAME_TINTS = [0xffe08a, 0xffb03b, 0xff7a2f, 0xe2484f];
const CONFETTI_TINTS = [0xffd24a, 0xff8fa8, 0x8fe3c4, 0x9fd0ff, 0xffffff];

/** Short-lived visual feedback. It reacts to run events and never decides or counts anything. */
export class RunEffects {
  private readonly bursts: GameObjects.Particles.ParticleEmitter;
  private readonly confetti: GameObjects.Particles.ParticleEmitter;
  private readonly flame: GameObjects.Particles.ParticleEmitter;
  private readonly hearts: GameObjects.Particles.ParticleEmitter;
  private readonly streaks: GameObjects.Particles.ParticleEmitter;
  private readonly popups: GameObjects.Text[];
  private nextPopup = 0;

  constructor(private readonly scene: Scene) {
    this.flame = scene.add
      .particles(0, 0, 'mgd-pixel', {
        alpha: { start: 0.95, end: 0 },
        emitting: false,
        frequency: 14,
        lifespan: { min: 160, max: 340 },
        scale: { start: 1.5, end: 0.4 },
        speedX: { min: -260, max: -120 },
        speedY: { min: 90, max: 230 },
        tint: FLAME_TINTS,
      })
      .setDepth(-2);
    this.bursts = scene.add
      .particles(0, 0, 'mgd-pixel', {
        alpha: { start: 1, end: 0 },
        emitting: false,
        lifespan: { min: 200, max: 460 },
        scale: { start: 1.3, end: 0.2 },
        speed: { min: 60, max: 240 },
        tint: FLAME_TINTS,
      })
      .setDepth(EFFECT_DEPTH);
    this.confetti = scene.add
      .particles(0, 0, 'mgd-pixel', {
        alpha: { start: 1, end: 0 },
        emitting: false,
        gravityY: 420,
        lifespan: { min: 600, max: 1_100 },
        rotate: { min: 0, max: 360 },
        scale: { min: 0.9, max: 1.9 },
        speedX: { min: -260, max: 160 },
        speedY: { min: -300, max: -60 },
        tint: CONFETTI_TINTS,
      })
      .setDepth(EFFECT_DEPTH);
    this.hearts = scene.add
      .particles(0, 0, 'mgd-heart', {
        alpha: { start: 1, end: 0 },
        emitting: false,
        lifespan: { min: 700, max: 1_200 },
        scale: { start: 0.7, end: 0.4 },
        speedX: { min: -230, max: -90 },
        speedY: { min: -140, max: -40 },
      })
      .setDepth(EFFECT_DEPTH);
    this.streaks = scene.add
      .particles(0, 0, 'mgd-pixel', {
        alpha: { start: 0.45, end: 0 },
        emitting: false,
        lifespan: 620,
        scaleX: { min: 14, max: 34 },
        scaleY: 0.5,
        speedX: { min: -1_700, max: -1_100 },
      })
      .setDepth(-60);
    this.popups = Array.from({ length: POPUP_COUNT }, () =>
      createGameText(scene, 18, '#ffffff')
        .setOrigin(0.5)
        .setDepth(EFFECT_DEPTH + 1)
        .setVisible(false),
    );
  }

  setResolution(resolution: number): void {
    for (const popup of this.popups) popup.setResolution(resolution);
  }

  setThrust(active: boolean, courierX: number, courierY: number, scale: number): void {
    this.flame.setPosition(courierX - 24 * scale, courierY + 18 * scale);
    if (active === this.flame.emitting) return;
    if (active) this.flame.start();
    else this.flame.stop();
  }

  coins(x: number, y: number): void {
    this.bursts.explode(3, x + 14, y);
  }

  graze(x: number, y: number, text: string): void {
    this.bursts.explode(9, x + 10, y);
    this.popup(text, x + 34, y - 40, '#8ff0ff', 17);
  }

  pickup(x: number, y: number, text: string): void {
    this.bursts.explode(12, x, y);
    this.popup(text, x + 40, y - 52, '#ffe08a', 20);
  }

  delivered(x: number, y: number, text: string): void {
    this.confetti.explode(34, x + 30, y);
    this.hearts.explode(7, x + 30, y - 10);
    this.popup(text, x + 90, y - 58, '#ffd24a', 26);
  }

  missed(x: number, y: number, text: string): void {
    this.popup(text, x + 40, y - 48, '#ff9d9d', 20);
  }

  death(x: number, y: number): void {
    this.bursts.explode(44, x, y);
    this.scene.cameras.main.shake(260, 0.014);
    this.scene.cameras.main.flash(90, 255, 235, 220, false);
  }

  speedUp(width: number, height: number, text: string): void {
    this.popup(text, width * 0.62, height * 0.62, '#ffd24a', 34);
    for (let index = 0; index < 18; index += 1) {
      this.streaks.emitParticleAt(width + (index % 6) * 70, ((index * 67) % 100) * 0.01 * height);
    }
  }

  destroy(): void {
    this.flame.destroy();
    this.bursts.destroy();
    this.confetti.destroy();
    this.hearts.destroy();
    this.streaks.destroy();
    for (const popup of this.popups) {
      this.scene.tweens.killTweensOf(popup);
      popup.destroy();
    }
  }

  private popup(text: string, x: number, y: number, color: string, size: number): void {
    const popup = this.popups[this.nextPopup];
    this.nextPopup = (this.nextPopup + 1) % this.popups.length;
    if (!popup) return;
    this.scene.tweens.killTweensOf(popup);
    popup
      .setText(text)
      .setColor(color)
      .setFontSize(toFontSize(size))
      .setPosition(x, Math.max(24, y))
      .setAlpha(1)
      .setScale(0.5)
      .setVisible(true);
    this.scene.tweens.add({ targets: popup, scale: 1, duration: 140, ease: 'Back.easeOut' });
    this.scene.tweens.add({
      targets: popup,
      y: Math.max(12, y - 26),
      alpha: 0,
      delay: 420,
      duration: 380,
      onComplete: () => popup.setVisible(false),
    });
  }
}
