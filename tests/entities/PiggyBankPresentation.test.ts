import { describe, expect, it } from 'vitest';
import { resolveBankCoinPlacement } from '../../src/entities/PiggyBankPresentation';
import type { LogicalCollectibleSpawnInstance } from '../../src/generation/GeneratedCollectibles';
import {
  PIGGY_BANK_JACKPOT_ID,
  PIGGY_BANK_PATTERN_ID,
  PIGGY_BANK_TRAIL_ID,
  PROTOTYPE_PIGGY_BANK_TUNING,
} from '../../src/systems/PiggyBank';

const bank = { index: 0, runDistance: 9_000, y: 195 };
const coin = (
  pathId: string,
  runDistance: number,
  patternId = PIGGY_BANK_PATTERN_ID,
): LogicalCollectibleSpawnInstance => ({
  intent: 'safe-guide',
  pathId,
  pathPointIndex: 0,
  patternId,
  patternStartDistance: bank.runDistance,
  runDistance,
  value: 1,
  y: 300,
});

describe('resolveBankCoinPlacement', () => {
  it('shows a coin of the trail only after the bank has flown past its place', () => {
    const state = { bank, brokenAtDistance: null, coins: [] };
    const trail = coin(PIGGY_BANK_TRAIL_ID, bank.runDistance - 200);
    const enters = bank.runDistance - PROTOTYPE_PIGGY_BANK_TUNING.entersBefore;
    const settles = bank.runDistance - PROTOTYPE_PIGGY_BANK_TUNING.settlesBefore;
    expect(resolveBankCoinPlacement(trail, state, enters).visible).toBe(false);
    expect(resolveBankCoinPlacement(trail, state, settles).visible).toBe(true);
  });

  it('lands every jackpot coin at its place before the courier can collect it', () => {
    const state = { bank, brokenAtDistance: 8_950, coins: [] };
    const jackpot = coin(PIGGY_BANK_JACKPOT_ID, bank.runDistance + 300);
    const start = resolveBankCoinPlacement(jackpot, state, 8_951);
    expect(start.visible).toBe(true);
    expect(start.offsetX).toBeLessThan(-290);
    expect(resolveBankCoinPlacement(jackpot, state, jackpot.runDistance - 40)).toEqual({
      offsetX: 0,
      offsetY: 0,
      visible: true,
    });
  });

  it('leaves all other coins alone', () => {
    const state = { bank, brokenAtDistance: 8_950, coins: [] };
    expect(resolveBankCoinPlacement(coin('line', 9_300, 'other'), state, 8_951)).toEqual({
      offsetX: 0,
      offsetY: 0,
      visible: true,
    });
  });
});
