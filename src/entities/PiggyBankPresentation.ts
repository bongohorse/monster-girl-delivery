import type { GameObjects, Scene } from 'phaser';
import {
  type PrototypeVerticalProjection,
  projectLogicalYToScreen,
} from '../game/PrototypeFlightLayout';
import {
  type LogicalCollectibleSpawnInstance,
  PROTOTYPE_COLLECTIBLE_VALUE,
} from '../generation/GeneratedCollectibles';
import { getLooseCoinPlace } from '../systems/CoinBurst';
import {
  getPiggyBankPosition,
  PIGGY_BANK_PATTERN_ID,
  type PiggyBankRunState,
} from '../systems/PiggyBank';
import { ART_UNIT, addArt, COIN_FRAMES } from './GameArt';

const BANK_DEPTH = 17;
/** The heap spills over the street in front of the courier. */
const LOOSE_COIN_DEPTH = 2;
const LOOSE_COIN_SCALE = ART_UNIT * 0.92;
const LOOSE_COIN_FRAMES_PER_SECOND = 17;
const OFFSCREEN_MARGIN = 40;

/** The thread appears behind the flying bank; everything else is always there. */
export const isBankCoinDrawn = (
  spawn: Readonly<LogicalCollectibleSpawnInstance>,
  state: Readonly<PiggyBankRunState> | undefined,
  courierDistance: number,
): boolean =>
  !state?.bank ||
  spawn.patternId !== PIGGY_BANK_PATTERN_ID ||
  getPiggyBankPosition(state.bank, courierDistance).runDistance >= spawn.runDistance;

export interface PiggyBankFrame {
  readonly courierX: number;
  readonly projection: Readonly<PrototypeVerticalProjection>;
  readonly runDistance: number;
  readonly seconds: number;
  /** Clock of the run, which the coins of a broken bank follow. */
  readonly simulationSeconds: number;
  readonly state: Readonly<PiggyBankRunState> | undefined;
  readonly viewportWidth: number;
}

/** The winged bank and the coins it breaks into. Contact and value belong to `PiggyBank`. */
export class PiggyBankPresentation {
  private readonly bank: GameObjects.Image;
  private readonly glow: GameObjects.Image;
  private readonly looseCoins: GameObjects.Image[] = [];
  private readonly wings: ReadonlyArray<GameObjects.Image>;

  constructor(private readonly scene: Scene) {
    this.glow = addArt(scene, 'glow', BANK_DEPTH - 1).setTint(0xffd84a);
    const farWing = addArt(scene, 'piggy-wing', BANK_DEPTH - 0.5).setOrigin(0.85, 0.85);
    this.bank = addArt(scene, 'piggy-bank', BANK_DEPTH);
    const nearWing = addArt(scene, 'piggy-wing', BANK_DEPTH + 0.5).setOrigin(0.85, 0.85);
    this.wings = [farWing, nearWing];
    this.hide();
  }

  render(frame: Readonly<PiggyBankFrame>): void {
    const { state } = frame;
    if (!state?.bank) {
      this.hide();
      return;
    }
    if (state.burst) this.hideBank();
    else this.renderBank(frame, state.bank);
    this.renderLooseCoins(frame);
  }

  hide(): void {
    this.hideBank();
    for (const image of this.looseCoins) image.setVisible(false);
  }

  destroy(): void {
    for (const image of [this.glow, this.bank, ...this.wings, ...this.looseCoins]) image.destroy();
    this.looseCoins.length = 0;
  }

  private hideBank(): void {
    for (const image of [this.glow, this.bank, ...this.wings]) image.setVisible(false);
  }

  private renderBank(
    { courierX, projection, runDistance, seconds }: Readonly<PiggyBankFrame>,
    bank: NonNullable<PiggyBankRunState['bank']>,
  ): void {
    const position = getPiggyBankPosition(bank, runDistance);
    const x = courierX + position.runDistance - runDistance;
    const y = projectLogicalYToScreen(position.y, projection) + Math.sin(seconds * 3) * 3;
    // The nose follows the way up and down.
    const ahead = getPiggyBankPosition(bank, runDistance + 12);
    const climb = (ahead.y - position.y) / Math.max(1, ahead.runDistance - position.runDistance);
    const tilt = Math.max(-0.35, Math.min(0.35, climb * 0.5)) + Math.sin(seconds * 2.2) * 0.05;
    this.glow
      .setPosition(x, y)
      .setScale(ART_UNIT * (1.7 + Math.sin(seconds * 5) * 0.12))
      .setAlpha(0.6)
      .setVisible(true);
    this.bank.setPosition(x, y).setScale(ART_UNIT).setRotation(tilt).setVisible(true);
    this.wings.forEach((wing, index) => {
      wing
        .setPosition(x - 2 - index * 4, y - 11 + index * 2)
        .setScale(ART_UNIT)
        .setRotation(tilt + Math.sin(seconds * 17 - index * 0.5) * 0.6)
        .setVisible(true);
    });
  }

  private renderLooseCoins({
    courierX,
    projection,
    runDistance,
    simulationSeconds,
    state,
    viewportWidth,
  }: Readonly<PiggyBankFrame>): void {
    const burst = state?.burst;
    if (!burst) {
      for (const image of this.looseCoins) image.setVisible(false);
      return;
    }
    const burstSeconds = simulationSeconds - burst.startSeconds;
    burst.coins.forEach((coin, index) => {
      const precious = coin.value > PROTOTYPE_COLLECTIBLE_VALUE;
      const image = this.looseCoins[index] ?? this.createLooseCoin();
      const place = getLooseCoinPlace(coin, burstSeconds);
      const x = courierX + place.runDistance - runDistance;
      const visible =
        !burst.collected[index] && x > -OFFSCREEN_MARGIN && x < viewportWidth + OFFSCREEN_MARGIN;
      image.setVisible(visible);
      if (!visible) return;
      // A coin that lies still shows the side it fell on.
      const turned = Math.min(burstSeconds, coin.hops[coin.hops.length - 1]?.startSeconds ?? 0);
      const turn = Math.floor(turned * LOOSE_COIN_FRAMES_PER_SECOND) + index * 5;
      image
        .setFrame(precious ? 'gem' : (COIN_FRAMES[turn % COIN_FRAMES.length] ?? COIN_FRAMES[0]))
        .setPosition(x, projectLogicalYToScreen(place.y, projection));
    });
  }

  private createLooseCoin(): GameObjects.Image {
    const image = addArt(this.scene, COIN_FRAMES[0], LOOSE_COIN_DEPTH).setScale(LOOSE_COIN_SCALE);
    this.looseCoins.push(image);
    return image;
  }
}
