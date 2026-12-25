import type { GameObjects, Scene } from 'phaser';
import { projectLogicalYToScreen } from '../game/PrototypeFlightLayout';
import type { LogicalCollectibleSpawnInstance } from '../generation/GeneratedCollectibles';
import { getLooseCoinPlace, type LooseCoin } from '../systems/CoinBurst';
import {
  getPiggyBankPosition,
  PIGGY_BANK_PATTERN_ID,
  type PiggyBankRunState,
} from '../systems/PiggyBank';
import { ART_UNIT, addArt, COIN_FRAMES, SUPER_COIN_FRAMES } from './GameArt';
import { SuperPigPresentation } from './SuperPigPresentation';

const BANK_DEPTH = 17;
/** The heap spills over the street in front of the courier. */
const LOOSE_COIN_DEPTH = 2;
const SUPER_COIN_DEPTH = 3;
/** Giants turn more slowly than small coins. */
const SUPER_COIN_FRAMES_PER_SECOND = 12;
/** Half a turn of a super coin: from the face to the edge, and mirrored back to the other face. */
const SUPER_COIN_TURN = 2 * (SUPER_COIN_FRAMES.length - 1);
const LOOSE_COIN_SCALE = ART_UNIT * 0.92;
const LOOSE_COIN_FRAMES_PER_SECOND = 17;
/** Before a coin comes to rest it straightens up within this time and shows its face. */
const SETTLING_SECONDS = 0.2;
/** Coins roll out over the whole pavement, a little behind and in front of the feet line. */
const STREET_SPREAD = 20;
/** The first coins shoot out towards the viewer and off the screen, above everything else. */
const FLYING_COIN = { count: 14, depth: 45, largest: 5, seconds: 0.62, spread: 150 } as const;
/** The painted super coin at the size of a small one. */
const FLYING_COIN_SCALE = ART_UNIT / 3;
const OFFSCREEN_MARGIN = 60;

/** Always the same look for the same coin; it is decoration and touches no rule. */
const scatter = (index: number, salt: number): number => {
  const value = Math.sin(index * 127.1 + salt * 311.7) * 43_758.545;
  return value - Math.floor(value);
};
const clamp = (value: number): number => Math.max(0, Math.min(1, value));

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
  readonly projection: number;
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
  private readonly flyingCoins: ReadonlyArray<GameObjects.Image>;
  private readonly glow: GameObjects.Image;
  private readonly looseCoins: GameObjects.Image[] = [];
  private readonly superPig: SuperPigPresentation;
  private readonly wings: ReadonlyArray<GameObjects.Image>;
  private shown = true;

  constructor(private readonly scene: Scene) {
    this.glow = addArt(scene, 'glow', BANK_DEPTH - 1).setTint(0xffd84a);
    const farWing = addArt(scene, 'piggy-wing', BANK_DEPTH - 0.5).setOrigin(0.85, 0.85);
    this.bank = addArt(scene, 'piggy-bank', BANK_DEPTH);
    const nearWing = addArt(scene, 'piggy-wing', BANK_DEPTH + 0.5).setOrigin(0.85, 0.85);
    this.wings = [farWing, nearWing];
    this.flyingCoins = Array.from({ length: FLYING_COIN.count }, () =>
      addArt(scene, SUPER_COIN_FRAMES[0], FLYING_COIN.depth),
    );
    this.superPig = new SuperPigPresentation(scene, BANK_DEPTH);
    this.hide();
  }

  render(frame: Readonly<PiggyBankFrame>): void {
    const { state } = frame;
    if (!state?.bank) {
      if (this.shown) this.hide();
      return;
    }
    this.shown = true;
    if (state.burst) this.hideBank();
    else this.renderBank(frame, state.bank);
    this.renderLooseCoins(frame);
  }

  destroy(): void {
    for (const image of [
      this.glow,
      this.bank,
      ...this.wings,
      ...this.flyingCoins,
      ...this.looseCoins,
    ]) {
      image.destroy();
    }
    this.superPig.destroy();
    this.looseCoins.length = 0;
  }

  private hide(): void {
    this.shown = false;
    this.hideBank();
    this.hideCoins();
  }

  private hideCoins(): void {
    for (const image of [...this.flyingCoins, ...this.looseCoins]) image.setVisible(false);
  }

  private hideBank(): void {
    for (const image of [this.glow, this.bank, ...this.wings]) image.setVisible(false);
    this.superPig.hide();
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
    if (bank.isSuper) {
      this.superPig.render(x, y, tilt, seconds);
      return;
    }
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
      this.hideCoins();
      return;
    }
    const burstSeconds = simulationSeconds - burst.startSeconds;
    const source = burst.coins[0]?.hops[0];
    if (source) {
      this.renderFlyingCoins(
        courierX + source.runDistance - runDistance,
        projectLogicalYToScreen(source.y, projection),
        burstSeconds,
      );
    }
    burst.coins.forEach((coin, index) => {
      const image = this.looseCoins[index] ?? this.createLooseCoin();
      const place = getLooseCoinPlace(coin, burstSeconds);
      const x = courierX + place.runDistance - runDistance;
      const visible =
        !burst.collected[index] && x > -OFFSCREEN_MARGIN && x < viewportWidth + OFFSCREEN_MARGIN;
      image.setVisible(visible);
      if (!visible) return;
      const end = coin.hops[coin.hops.length - 1]?.startSeconds ?? 0;
      const landing = coin.hops[1]?.startSeconds ?? end;
      const y = projectLogicalYToScreen(place.y, projection);
      if (coin.kind === 'super') {
        this.renderSuperCoin(image.setPosition(x, y), coin, index, burstSeconds);
        return;
      }
      if (coin.kind === 'gem') {
        image.setFrame('gem').setPosition(x, y);
        return;
      }
      // Until it rests it tumbles in its own way, then it stands upright with its face to us.
      const settled = clamp((burstSeconds - end + SETTLING_SECONDS) / SETTLING_SECONDS);
      const turned = Math.min(burstSeconds, end);
      const pace = LOOSE_COIN_FRAMES_PER_SECOND * (0.7 + scatter(index, 1) * 0.9);
      const turn = settled === 1 ? 0 : Math.floor(turned * pace) + index * 5;
      const spread = (scatter(index, 2) - 0.45) * STREET_SPREAD * clamp(burstSeconds / landing);
      const scale = LOOSE_COIN_SCALE * (0.86 + scatter(index, 2) * 0.34);
      image
        .setFrame(COIN_FRAMES[turn % COIN_FRAMES.length] ?? COIN_FRAMES[0])
        .setPosition(x, y + spread)
        .setRotation(turned * (scatter(index, 3) * 16 - 8) * (1 - settled))
        .setScale(scale);
    });
  }

  /** It leans while it hops and turns, and ends upright with its face to the viewer. */
  private renderSuperCoin(
    image: GameObjects.Image,
    { hops }: Readonly<LooseCoin>,
    index: number,
    burstSeconds: number,
  ): void {
    const end = hops[hops.length - 1]?.startSeconds ?? 0;
    const settled = clamp((burstSeconds - end + SETTLING_SECONDS) / SETTLING_SECONDS);
    const turned = Math.min(burstSeconds, end);
    const phase =
      settled === 1
        ? 0
        : (Math.floor(turned * SUPER_COIN_FRAMES_PER_SECOND) + index * 5) % SUPER_COIN_TURN;
    const back = phase >= SUPER_COIN_FRAMES.length;
    const frame = SUPER_COIN_FRAMES[back ? SUPER_COIN_TURN - phase : phase] ?? SUPER_COIN_FRAMES[0];
    image
      .setFrame(frame)
      .setFlipX(back)
      .setDepth(SUPER_COIN_DEPTH)
      .setRotation(Math.sin(turned * 4 + index) * 0.25 * (1 - settled))
      .setScale(ART_UNIT);
  }

  private renderFlyingCoins(x: number, y: number, burstSeconds: number): void {
    const { count, largest, seconds, spread } = FLYING_COIN;
    this.flyingCoins.forEach((image, index) => {
      const share = burstSeconds / (seconds * (0.75 + scatter(index, 4) * 0.5));
      const visible = share > 0 && share < 1;
      image.setVisible(visible);
      if (!visible) return;
      // The size of something that comes closer at an even speed.
      const size = 1 / (1 - share * (1 - 1 / largest));
      const angle = ((index + scatter(index, 5)) / count) * Math.PI * 2;
      const reach = spread * (size - 1 + share) * (0.8 + scatter(index, 6) * 0.6);
      const turn = Math.floor(burstSeconds * 22 + index * 3) % SUPER_COIN_TURN;
      const back = turn >= SUPER_COIN_FRAMES.length;
      image
        .setFrame(SUPER_COIN_FRAMES[back ? SUPER_COIN_TURN - turn : turn] ?? SUPER_COIN_FRAMES[0])
        .setFlipX(back)
        .setPosition(x + Math.cos(angle) * reach, y + Math.sin(angle) * reach)
        .setRotation(burstSeconds * (scatter(index, 7) * 14 - 7))
        .setScale(FLYING_COIN_SCALE * size);
    });
  }

  private createLooseCoin(): GameObjects.Image {
    const image = addArt(this.scene, COIN_FRAMES[0], LOOSE_COIN_DEPTH).setScale(LOOSE_COIN_SCALE);
    this.looseCoins.push(image);
    return image;
  }
}
