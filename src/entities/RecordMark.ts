import type { GameObjects, Scene } from 'phaser';
import { ART_UNIT, addArt } from './GameArt';

/** Behind hazards and coins: the mark is a goal to look at, never something to avoid. */
const MARK_DEPTH = -55;
const FLAG_HEIGHT = 262;
const GOLD = 0xffd84a;
/** A shorter best is still on the first screen of a run and would only be in the way. */
const MINIMUM_DISTANCE = 1_600;
const VISIBLE_AHEAD = 1_400;
const VISIBLE_BEHIND = 420;

/** Shows where in the street the personal best ended, so beating it is something to fly past. */
export class RecordMark {
  private readonly beam: GameObjects.Image;
  private readonly flag: GameObjects.Image;
  private readonly foot: GameObjects.Image;

  constructor(scene: Scene) {
    this.beam = addArt(scene, 'glow', MARK_DEPTH).setTint(GOLD).setAlpha(0.5);
    this.foot = addArt(scene, 'glow', MARK_DEPTH).setTint(GOLD).setAlpha(0.7);
    this.flag = addArt(scene, 'icon-record', MARK_DEPTH);
    this.hide();
  }

  /** Returns true once the courier has passed the mark. */
  render(
    bestDistance: number,
    runDistance: number,
    courierX: number,
    streetY: number,
    passed: boolean,
  ): boolean {
    const ahead = bestDistance - runDistance;
    if (bestDistance < MINIMUM_DISTANCE || ahead > VISIBLE_AHEAD || ahead < -VISIBLE_BEHIND) {
      this.hide();
      return passed;
    }
    const x = courierX + ahead;
    // Run distance drives the float, so the mark stands still whenever the run does.
    const float = Math.sin(runDistance / 90) * 5;
    const beaten = passed || ahead <= 0;
    this.beam
      .setPosition(x, streetY - 190)
      .setScale(ART_UNIT * 0.34, ART_UNIT * 6.4)
      .setVisible(true);
    this.foot
      .setPosition(x, streetY)
      .setScale(ART_UNIT * 1.5, ART_UNIT * 0.4)
      .setVisible(true);
    this.flag
      .setPosition(x, streetY - FLAG_HEIGHT + float - (beaten ? 26 : 0))
      .setScale(ART_UNIT * (beaten ? 2 : 1.7))
      .setVisible(true);
    return beaten;
  }

  hide(): void {
    for (const image of [this.beam, this.foot, this.flag]) image.setVisible(false);
  }

  destroy(): void {
    for (const image of [this.beam, this.foot, this.flag]) image.destroy();
  }
}
