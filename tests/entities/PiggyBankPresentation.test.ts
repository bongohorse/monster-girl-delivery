import { describe, expect, it } from 'vitest';
import { resolveBankCoinPlacement } from '../../src/entities/PiggyBankPresentation';
import type { LogicalCollectibleSpawnInstance } from '../../src/generation/GeneratedCollectibles';
import {
  createPiggyBank,
  getPiggyBankPosition,
  PIGGY_BANK_JACKPOT_ID,
  PIGGY_BANK_PATTERN_ID,
  PIGGY_BANK_TRAIL_ID,
} from '../../src/systems/PiggyBank';

const bank = createPiggyBank(0, { ceilingY: 28, floorY: 362 });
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
    const trail = coin(PIGGY_BANK_TRAIL_ID, bank.runDistance - 600);
    let shown = 0;
    for (let courier = trail.runDistance - 1_000; courier < trail.runDistance; courier += 10) {
      const { visible } = resolveBankCoinPlacement(trail, state, courier);
      const passed = getPiggyBankPosition(bank, courier).runDistance >= trail.runDistance;
      expect(visible).toBe(passed);
      if (visible) shown += 1;
    }
    // Early enough to steer toward it.
    expect(shown).toBeGreaterThanOrEqual(30);
  });

  it('lands every jackpot coin at its place before the courier can collect it', () => {
    const state = { bank, brokenAtDistance: bank.runDistance - 30, coins: [] };
    const jackpot = coin(PIGGY_BANK_JACKPOT_ID, bank.runDistance + 300);
    const start = resolveBankCoinPlacement(jackpot, state, bank.runDistance - 29);
    expect(start.visible).toBe(true);
    expect(start.offsetX).toBeLessThan(-290);
    expect(resolveBankCoinPlacement(jackpot, state, jackpot.runDistance - 40)).toEqual({
      offsetX: 0,
      offsetY: 0,
      visible: true,
    });
  });

  it('leaves all other coins alone', () => {
    const state = { bank, brokenAtDistance: bank.runDistance - 30, coins: [] };
    expect(
      resolveBankCoinPlacement(
        coin('line', bank.runDistance + 300, 'other'),
        state,
        bank.runDistance - 29,
      ),
    ).toEqual({
      offsetX: 0,
      offsetY: 0,
      visible: true,
    });
  });
});
