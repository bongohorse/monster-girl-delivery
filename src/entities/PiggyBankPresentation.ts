import type { GameObjects, Scene } from 'phaser';
import {
  type PrototypeVerticalProjection,
  projectLogicalYToScreen,
} from '../game/PrototypeFlightLayout';
import type { LogicalCollectibleSpawnInstance } from '../generation/GeneratedCollectibles';
import {
  getPiggyBankPosition,
  PIGGY_BANK_JACKPOT_ID,
  PIGGY_BANK_PATTERN_ID,
  type PiggyBankRunState,
} from '../systems/PiggyBank';
import { ART_UNIT, addArt } from './GameArt';

const BANK_DEPTH = 17;
const BANK_SCALE = ART_UNIT;
/** Run distance a jackpot coin needs from the broken bank to its place. */
const SHOWER_DISTANCE = 210;
/** Later coins leave a little later, so the shower pours instead of jumping. */
const SHOWER_STAGGER = 4;
const SHOWER_HEIGHT = 130;

export interface CoinPlacement {
  /** Offset from the coin's own place, in logical units. */
  readonly offsetX: number;
  readonly offsetY: number;
  readonly visible: boolean;
}

const AT_HOME: Readonly<CoinPlacement> = { offsetX: 0, offsetY: 0, visible: true };
const HIDDEN: Readonly<CoinPlacement> = { offsetX: 0, offsetY: 0, visible: false };

/**
 * Where a coin of the bank is drawn. The trail appears behind the flying bank and the jackpot flies
 * from the broken one to the places where the run already counts it.
 */
export const resolveBankCoinPlacement = (
  spawn: Readonly<LogicalCollectibleSpawnInstance>,
  state: Readonly<PiggyBankRunState> | undefined,
  courierDistance: number,
): Readonly<CoinPlacement> => {
  if (!state?.bank || spawn.patternId !== PIGGY_BANK_PATTERN_ID) return AT_HOME;
  if (spawn.pathId !== PIGGY_BANK_JACKPOT_ID) {
    return getPiggyBankPosition(state.bank, courierDistance).runDistance >= spawn.runDistance
      ? AT_HOME
      : HIDDEN;
  }
  const flown =
    courierDistance - (state.brokenAtDistance ?? 0) - spawn.pathPointIndex * SHOWER_STAGGER;
  if (flown <= 0) return HIDDEN;
  if (flown >= SHOWER_DISTANCE) return AT_HOME;
  const share = flown / SHOWER_DISTANCE;
  return {
    offsetX: (state.bank.runDistance - spawn.runDistance) * (1 - share),
    offsetY:
      (state.bank.y - spawn.y) * (1 - share) ** 1.4 - 4 * share * (1 - share) * SHOWER_HEIGHT,
    visible: true,
  };
};

export interface PiggyBankFrame {
  readonly courierX: number;
  readonly projection: Readonly<PrototypeVerticalProjection>;
  readonly runDistance: number;
  readonly seconds: number;
  readonly state: Readonly<PiggyBankRunState> | undefined;
}

/** The winged bank itself. Contact, coins and their value belong to `PiggyBank`. */
export class PiggyBankPresentation {
  private readonly bank: GameObjects.Image;
  private readonly glow: GameObjects.Image;
  private readonly wings: ReadonlyArray<GameObjects.Image>;

  constructor(scene: Scene) {
    this.glow = addArt(scene, 'glow', BANK_DEPTH - 1).setTint(0xffd84a);
    const farWing = addArt(scene, 'piggy-wing', BANK_DEPTH - 0.5).setOrigin(0.85, 0.85);
    this.bank = addArt(scene, 'piggy-bank', BANK_DEPTH);
    const nearWing = addArt(scene, 'piggy-wing', BANK_DEPTH + 0.5).setOrigin(0.85, 0.85);
    this.wings = [farWing, nearWing];
    this.hide();
  }

  render({ courierX, projection, runDistance, seconds, state }: Readonly<PiggyBankFrame>): void {
    if (!state?.bank || state.brokenAtDistance !== null) {
      this.hide();
      return;
    }
    const position = getPiggyBankPosition(state.bank, runDistance);
    const x = courierX + position.runDistance - runDistance;
    const settled = position.runDistance >= state.bank.runDistance - 1;
    const y =
      projectLogicalYToScreen(position.y, projection) + (settled ? Math.sin(seconds * 3) * 4 : 0);
    const tilt = settled ? Math.sin(seconds * 2.2) * 0.06 : -0.1;
    this.glow
      .setPosition(x, y)
      .setScale(ART_UNIT * (2.1 + Math.sin(seconds * 5) * 0.14))
      .setAlpha(0.6)
      .setVisible(true);
    this.bank.setPosition(x, y).setScale(BANK_SCALE).setRotation(tilt).setVisible(true);
    this.wings.forEach((wing, index) => {
      wing
        .setPosition(x - 2 - index * 5, y - 15 + index * 3)
        .setScale(BANK_SCALE)
        .setRotation(tilt + Math.sin(seconds * 17 - index * 0.5) * 0.6)
        .setVisible(true);
    });
  }

  hide(): void {
    for (const image of [this.glow, this.bank, ...this.wings]) image.setVisible(false);
  }

  destroy(): void {
    for (const image of [this.glow, this.bank, ...this.wings]) image.destroy();
  }
}
