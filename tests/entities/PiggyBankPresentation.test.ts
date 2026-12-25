import { describe, expect, it } from 'vitest';
import { COIN_FRAMES, SUPER_COIN_FRAMES } from '../../src/entities/GameArt';
import {
  isBankCoinDrawn,
  type PiggyBankFrame,
  PiggyBankPresentation,
} from '../../src/entities/PiggyBankPresentation';
import { LARGEST_SHAKE } from '../../src/game/Stage';
import type { LogicalCollectibleSpawnInstance } from '../../src/generation/GeneratedCollectibles';
import { createCoinBurst } from '../../src/systems/CoinBurst';
import {
  createPiggyBank,
  EMPTY_PIGGY_BANK_RUN_STATE,
  getPiggyBankPosition,
  PIGGY_BANK_PATTERN_ID,
  PIGGY_BANK_THREAD_ID,
} from '../../src/systems/PiggyBank';
import { createDisplayScene } from '../support/DisplayObjectFake';

const bank = createPiggyBank(0, { ceilingY: 28, floorY: 362 });
const coin = (
  runDistance: number,
  patternId = PIGGY_BANK_PATTERN_ID,
): LogicalCollectibleSpawnInstance => ({
  pathId: PIGGY_BANK_THREAD_ID,
  pathPointIndex: 0,
  patternId,
  patternStartDistance: bank.runDistance,
  runDistance,
  value: 1,
  y: 300,
});

describe('isBankCoinDrawn', () => {
  const state = { bank, burst: null, coins: [] };

  it('shows a coin of the thread only after the bank has flown past its place', () => {
    const thread = coin(bank.runDistance - 600);
    let shown = 0;
    for (let courier = thread.runDistance - 1_000; courier < thread.runDistance; courier += 10) {
      const drawn = isBankCoinDrawn(thread, state, courier);
      expect(drawn).toBe(getPiggyBankPosition(bank, courier).runDistance >= thread.runDistance);
      if (drawn) shown += 1;
    }
    // Early enough to steer toward it.
    expect(shown).toBeGreaterThanOrEqual(30);
  });

  it('leaves all other coins alone', () => {
    expect(isBankCoinDrawn(coin(bank.runDistance + 900, 'other'), state, 0)).toBe(true);
    expect(isBankCoinDrawn(coin(bank.runDistance), EMPTY_PIGGY_BANK_RUN_STATE, 0)).toBe(true);
  });
});

describe('PiggyBankPresentation', () => {
  const createFrame = (overrides: Partial<PiggyBankFrame>): PiggyBankFrame => ({
    courierX: 300,
    projection: 0,
    runDistance: bank.runDistance - 100,
    seconds: 10,
    simulationSeconds: 20.5,
    state: { bank, burst: null, coins: [] },
    viewportWidth: 1_040,
    ...overrides,
  });

  it('swaps the bank for its bouncing coins and hides those in the bag', () => {
    const { objects, scene, shown } = createDisplayScene();
    const presentation = new PiggyBankPresentation(scene);
    presentation.render(createFrame({}));
    expect(shown('piggy-bank')).toHaveLength(1);

    const burst = createCoinBurst(
      0,
      { runDistance: bank.runDistance, scrollSpeed: bank.speed, startSeconds: 20, y: bank.y },
      362,
    );
    const countShown = () =>
      objects.filter(({ parent, visible }) => visible && parent === null).length;
    const state = { bank, burst, coins: [] };
    // At first some more of them shoot out towards the viewer; those are decoration.
    presentation.render(createFrame({ state, simulationSeconds: 20.1 }));
    expect(shown('piggy-bank')).toHaveLength(0);
    expect(countShown()).toBeGreaterThan(burst.coins.length);
    const later = { runDistance: bank.runDistance + bank.speed * 0.9, simulationSeconds: 21 };
    presentation.render(createFrame({ ...later, state }));
    expect(countShown()).toBe(burst.coins.length);

    const collected = burst.collected.map((_, index) => index < 40);
    presentation.render(
      createFrame({ ...later, state: { ...state, burst: { ...burst, collected } } }),
    );
    expect(countShown()).toBe(burst.coins.length - 40);

    // At rest every coin stands upright and shows its face, never its edge or a lying disc.
    const resting = { runDistance: bank.runDistance + 1_000, simulationSeconds: 40 };
    presentation.render(createFrame({ ...resting, state }));
    const coins = objects.filter(
      ({ parent, texture, visible }) => visible && parent === null && texture !== 'gem',
    );
    expect(coins.length).toBeGreaterThan(60);
    for (const entry of coins) {
      expect(entry.texture).toBe(COIN_FRAMES[0]);
      expect(entry.rotation).toBeCloseTo(0);
      expect(entry.scaleY).toBe(entry.scaleX);
    }

    presentation.render(createFrame({ state: EMPTY_PIGGY_BANK_RUN_STATE }));
    expect(countShown()).toBe(0);
  });

  it('draws the super bank once beside the screen before a run needs it', () => {
    const { objects, scene } = createDisplayScene();
    const presentation = new PiggyBankPresentation(scene);
    const world = objects.find(({ kind }) => kind === 'world3D');
    if (!world) throw new Error('Expected the super bank to be a 3D picture.');
    world.drawCalls = 0;
    presentation.render(createFrame({ state: EMPTY_PIGGY_BANK_RUN_STATE }));
    expect(world.visible).toBe(true);
    expect(world.x + world.width).toBeLessThan(-LARGEST_SHAKE);

    world.drawCalls = 1;
    presentation.render(createFrame({ state: EMPTY_PIGGY_BANK_RUN_STATE }));
    expect(world.visible).toBe(false);
  });

  it('shows a super bank as a 3D body and lets its giant coins stand on the street', () => {
    const { objects, scene, shown } = createDisplayScene();
    const presentation = new PiggyBankPresentation(scene);
    const giant = { ...bank, isSuper: true };
    const body = objects.find(({ kind }) => kind === 'world3D');
    expect(body?.visible).toBe(false);
    presentation.render(createFrame({ state: { bank: giant, burst: null, coins: [] } }));
    expect(body?.visible).toBe(true);
    expect(shown('piggy-bank')).toHaveLength(0);

    const burst = createCoinBurst(
      0,
      { runDistance: bank.runDistance, scrollSpeed: bank.speed, startSeconds: 20, y: bank.y },
      362,
      true,
    );
    presentation.render(
      createFrame({
        runDistance: bank.runDistance + 1_000,
        simulationSeconds: 40,
        state: { bank: giant, burst, coins: [] },
        viewportWidth: 4_000,
      }),
    );
    expect(body?.visible).toBe(false);
    const giants = shown(SUPER_COIN_FRAMES[0]).filter(({ depth }) => depth < 10);
    expect(giants.length).toBeGreaterThan(8);
    const small = shown(COIN_FRAMES[0]);
    for (const entry of giants) {
      expect(entry.rotation).toBeCloseTo(0);
      // Larger than the small coins, so its middle rests higher above the same street.
      expect(entry.y).toBeLessThan(Math.min(...small.map(({ y }) => y)));
    }
  });
});
