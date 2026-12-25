import { describe, expect, it } from 'vitest';
import { planCrash, resolveTumble } from '../../src/entities/CourierTumble';
import { StreetLifePresentation } from '../../src/entities/StreetLifePresentation';
import { createDisplayScene } from '../support/DisplayObjectFake';

const PHONE = {
  height: 480,
  orientation: 'landscape',
  safeArea: { bottom: 0, left: 0, right: 0, top: 0 },
  width: 1_066,
} as const;
const PLAYER_X = 320;

describe('StreetLifePresentation', () => {
  it('keeps everyone in the picture who hurries to the crashed courier', () => {
    const plan = planCrash(180, 420);
    let hurried = 0;
    for (let crashDistance = 0; crashDistance < 40_000; crashDistance += 130) {
      const { objects, scene } = createDisplayScene();
      const life = new StreetLifePresentation(scene);
      const residents = () =>
        objects.filter(({ depth, visible }) => visible && depth === -60).map(({ x }) => x);
      let before: number[] | null = null;
      for (let crashSeconds = 0; crashSeconds < 4; crashSeconds += 0.05) {
        const slid = resolveTumble(plan, crashSeconds).distance;
        life.render(crashDistance + slid, 50 + crashSeconds, PLAYER_X, PHONE, {
          crashSeconds,
          height: 40,
        });
        const now = residents();
        before ??= now;
        expect(now).toHaveLength(before.length);
        now.forEach((x, index) => {
          expect(Math.abs(x - (before?.[index] ?? Number.NaN))).toBeLessThan(40);
        });
        before = now;
      }
      for (const x of before ?? []) {
        hurried += 1;
        expect(x).toBeGreaterThan(-40);
        expect(x).toBeLessThan(PHONE.width);
      }
    }
    expect(hurried).toBeGreaterThan(50);
  });

  it.each([
    ['begins', (shore: number) => [shore, 100_000] as const],
    ['ends', (shore: number) => [-100_000, shore] as const],
  ])('keeps residents on land and in sight where the lake %s', (_border, lakeFrom) => {
    const plan = planCrash(180, 500);
    let waited = 0;
    // One resident lives between these two borders, close enough to both to run into the lake.
    for (const border of [43_600, 44_000]) {
      for (let crash = border - 1_200; crash <= border + 1_200; crash += 40) {
        const { objects, scene } = createDisplayScene();
        const life = new StreetLifePresentation(scene);
        let seen: boolean | undefined;
        for (let crashSeconds = 0; crashSeconds < 4; crashSeconds += 0.05) {
          const distance = crash + resolveTumble(plan, crashSeconds).distance;
          const lake = lakeFrom(PLAYER_X + border - distance);
          const courier = { crashSeconds, height: 40 };
          life.render(distance, 50 + crashSeconds, PLAYER_X, PHONE, courier, lake);
          const x = objects.find(({ depth, visible }) => visible && depth === -60)?.x;
          expect(x !== undefined).toBe(seen ?? x !== undefined);
          seen = x !== undefined;
          if (x === undefined) continue;
          expect(x <= lake[0] || x >= lake[1]).toBe(true);
          if (lake.includes(x)) waited += 1;
        }
      }
    }
    expect(waited).toBeGreaterThan(0);
  });
});
