import { describe, expect, it } from 'vitest';
import {
  createCoinBurst,
  getCoinBurstLength,
  getLooseCoinPlace,
  PROTOTYPE_COIN_BURST_TUNING,
  PROTOTYPE_SUPER_COIN_TUNING,
} from '../../src/systems/CoinBurst';
import { PROTOTYPE_COLLECTIBLE_HALF_SIZE } from '../../src/systems/PrototypeCollectibles';

const SOURCE = Object.freeze({ runDistance: 9_000, scrollSpeed: 400, startSeconds: 20, y: 195 });
const FLOOR = 362;
const STREET = FLOOR + PROTOTYPE_COIN_BURST_TUNING.streetOffset;
const burst = createCoinBurst(3, SOURCE, FLOOR);
/** Super bursts hold the same small coins and the giants, so every rule below covers both. */
const bursts = [0, 1, 2, 3, 4, 5].flatMap((bank) =>
  [350, 480, 600].map((scrollSpeed) => ({
    coins: createCoinBurst(bank, { ...SOURCE, scrollSpeed }, FLOOR, true).coins,
    scrollSpeed,
  })),
);

describe('CoinBurst', () => {
  it('bursts the same way for the same bank and differently for the next', () => {
    expect(createCoinBurst(3, SOURCE, FLOOR)).toEqual(burst);
    expect(createCoinBurst(4, SOURCE, FLOOR).coins).not.toEqual(burst.coins);
  });

  it('throws giant coins on top of the same small ones', () => {
    const { coins } = createCoinBurst(3, SOURCE, FLOOR, true);
    const giants = coins.filter(({ kind }) => kind === 'super');
    expect(coins.slice(0, burst.coins.length)).toEqual(burst.coins);
    expect(giants).toHaveLength(PROTOTYPE_SUPER_COIN_TUNING.coins);
    expect(burst.coins.some(({ kind }) => kind === 'super')).toBe(false);
    for (const giant of giants) {
      expect(giant.value).toBe(PROTOTYPE_SUPER_COIN_TUNING.value);
      // Its lower edge rests where the lower edge of a small coin does.
      const { y } = getLooseCoinPlace(giant, 60);
      expect(y + PROTOTYPE_SUPER_COIN_TUNING.radius).toBeCloseTo(
        STREET + PROTOTYPE_COLLECTIBLE_HALF_SIZE,
      );
    }
  });

  it('bounces ahead of her, never through the street, and comes to rest', () => {
    for (const coin of burst.coins) {
      expect(coin.hops.length).toBeGreaterThan(2);
      const seconds = (coin.hops[coin.hops.length - 1]?.startSeconds ?? 0) + 0.1;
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

  it('hops again and again, every coin in its own rhythm', () => {
    for (const { coins } of bursts) {
      expect(Math.min(...coins.map(({ hops }) => hops.length - 1))).toBeGreaterThanOrEqual(4);
      const landings = coins.map(({ hops }) => (hops[2]?.startSeconds ?? 0).toFixed(3));
      expect(new Set(landings).size).toBeGreaterThan(coins.length * 0.8);
    }
  });

  it('flies ahead of her instead of raining down on her, at every speed', () => {
    for (const { coins, scrollSpeed } of bursts) {
      const leads = coins
        .map((coin) => {
          const landing = coin.hops[1];
          return (
            (landing?.runDistance ?? 0) -
            SOURCE.runDistance -
            scrollSpeed * (landing?.startSeconds ?? 0)
          );
        })
        .sort((first, second) => first - second);
      // Half of the shower first touches the street well clear of her.
      expect(leads[Math.floor(leads.length / 2)]).toBeGreaterThan(100);
    }
  });

  it('lets her overtake every coin before the next hazard may come', () => {
    for (const { coins, scrollSpeed } of bursts) {
      const end = getCoinBurstLength(scrollSpeed, FLOOR - SOURCE.y);
      for (const coin of coins) {
        // It may still hop on the spot, but it never gets any further.
        for (const seconds of [end / scrollSpeed, 60]) {
          const { runDistance } = getLooseCoinPlace(coin, seconds);
          expect(runDistance).toBeLessThanOrEqual(SOURCE.runDistance + end);
        }
      }
    }
  });
});
