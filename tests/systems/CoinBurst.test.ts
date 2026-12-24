import { describe, expect, it } from 'vitest';
import {
  createCoinBurst,
  getLooseCoinPlace,
  PROTOTYPE_COIN_BURST_TUNING,
} from '../../src/systems/CoinBurst';

const SOURCE = Object.freeze({ runDistance: 9_000, scrollSpeed: 400, startSeconds: 20, y: 195 });
const FLOOR = 362;
const STREET = FLOOR + PROTOTYPE_COIN_BURST_TUNING.streetOffset;
const burst = createCoinBurst(3, SOURCE, FLOOR);
const bursts = [0, 1, 2, 3, 4, 5].flatMap((bank) =>
  [350, 480, 600].map((scrollSpeed) => ({
    coins: createCoinBurst(bank, { ...SOURCE, scrollSpeed }, FLOOR).coins,
    scrollSpeed,
  })),
);

describe('CoinBurst', () => {
  it('bursts the same way for the same bank and differently for the next', () => {
    expect(createCoinBurst(3, SOURCE, FLOOR)).toEqual(burst);
    expect(createCoinBurst(4, SOURCE, FLOOR).coins).not.toEqual(burst.coins);
  });

  it('bounces ahead of her, never through the street, and comes to rest', () => {
    const { seconds } = PROTOTYPE_COIN_BURST_TUNING;
    for (const coin of burst.coins) {
      expect(coin.hops.length).toBeGreaterThan(3);
      let previous = getLooseCoinPlace(coin, 0);
      for (let time = 1 / 60; time <= seconds; time += 1 / 60) {
        const place = getLooseCoinPlace(coin, time);
        expect(place.y).toBeLessThanOrEqual(STREET + 1e-6);
        expect(place.runDistance).toBeGreaterThanOrEqual(previous.runDistance);
        // No jump between two bounces.
        expect(Math.abs(place.y - previous.y)).toBeLessThan(20);
        previous = place;
      }
      expect(previous.moving).toBe(false);
      expect(previous.y).toBeCloseTo(STREET, 6);
    }
  });

  it('lets her overtake every coin before the next hazard may come', () => {
    const { seconds } = PROTOTYPE_COIN_BURST_TUNING;
    for (const { coins, scrollSpeed } of bursts) {
      for (const coin of coins) {
        const place = getLooseCoinPlace(coin, seconds);
        expect(place.moving).toBe(false);
        expect(place.runDistance).toBeLessThan(SOURCE.runDistance + scrollSpeed * seconds);
      }
    }
  });
});
