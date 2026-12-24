import type { GameObjects, Scene } from 'phaser';
import { RESTING_HEAD, resolveDrop, type TumblePose } from './CourierTumble';
import { ART_UNIT, addArt } from './GameArt';

const DROP_DEPTH = 2;
/** The hit throws it straight up, faster than her. */
const TOSS = { offsetX: 14, speed: 820, turn: 9 } as const;
const STAR_COUNT = 4;
const STAR_ORBIT = { radiusX: 21, radiusY: 6, speed: 5.4, offsetY: -23 } as const;
const STAR_TINTS = [0xfff2a0, 0xffd84a, 0xffffff, 0xffc04a] as const;
/** Centre of a parcel or coin that lies on the street, above the soles of a standing courier. */
const LYING_HEIGHT = 11;
const SOLE_OFFSET = 28;

export interface CrashFrame {
  readonly carrying: boolean;
  readonly courierX: number;
  readonly courierY: number;
  /** Since the hit. */
  readonly seconds: number;
  readonly tumble: Readonly<TumblePose>;
}

/** What happens to a courier on her back: something lands on her head, then she sees stars. */
export class CrashPresentation {
  private readonly drop: GameObjects.Image;
  private readonly stars: ReadonlyArray<GameObjects.Image>;

  constructor(scene: Scene) {
    this.drop = addArt(scene, 'parcel', DROP_DEPTH).setVisible(false);
    this.stars = STAR_TINTS.slice(0, STAR_COUNT).map((tint) =>
      addArt(scene, 'twinkle', DROP_DEPTH).setTint(tint).setVisible(false),
    );
  }

  /** Returns whether the falling thing has reached her head. */
  render({ carrying, courierX, courierY, seconds, tumble }: Readonly<CrashFrame>): boolean {
    const { offsetY, restSeconds } = tumble;
    // It leaves the picture at the top while she tumbles and comes back down once she lies still.
    const drop =
      restSeconds > 0
        ? resolveDrop(restSeconds, courierY + 40, SOLE_OFFSET - LYING_HEIGHT)
        : {
            hasHit: false,
            rotation: seconds * TOSS.turn,
            x: TOSS.offsetX,
            y: -offsetY - TOSS.speed * seconds,
          };
    this.drop
      .setFrame(carrying ? 'parcel' : 'coin-0')
      .setScale(ART_UNIT * (carrying ? 0.66 : 0.92))
      .setPosition(courierX + drop.x, courierY + drop.y)
      .setRotation(drop.rotation)
      .setVisible(true);
    this.stars.forEach((star, index) => {
      const angle = restSeconds * STAR_ORBIT.speed + (index / STAR_COUNT) * Math.PI * 2;
      const near = (Math.sin(angle) + 1) / 2;
      star
        .setPosition(
          courierX + RESTING_HEAD.x + Math.cos(angle) * STAR_ORBIT.radiusX,
          courierY + RESTING_HEAD.y + STAR_ORBIT.offsetY + Math.sin(angle) * STAR_ORBIT.radiusY,
        )
        .setScale(ART_UNIT * (0.42 + near * 0.3))
        .setRotation(angle)
        .setDepth(near > 0.5 ? DROP_DEPTH : -1)
        .setVisible(drop.hasHit);
    });
    return drop.hasHit;
  }

  hide(): void {
    this.drop.setVisible(false);
    for (const star of this.stars) star.setVisible(false);
  }

  destroy(): void {
    this.drop.destroy();
    for (const star of this.stars) star.destroy();
  }
}
