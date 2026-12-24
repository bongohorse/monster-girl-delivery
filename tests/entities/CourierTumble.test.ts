import { describe, expect, it } from 'vitest';
import {
  DROP_DELAY_SECONDS,
  planCrash,
  resolveDrop,
  resolveTumble,
} from '../../src/entities/CourierTumble';

const CLEARANCES = [0, 120, 334];
const SPEEDS = [0, 300, 600, 900];
const FRAME = 1 / 60;

describe('courier tumble', () => {
  it.each(CLEARANCES)('is thrown up first and rests on the street from %i units', (clearance) => {
    for (const speed of SPEEDS) {
      const plan = planCrash(clearance, speed);
      expect(resolveTumble(plan, 0)).toMatchObject({ distance: 0, offsetY: 0, restSeconds: 0 });
      expect(resolveTumble(plan, 0.08).offsetY).toBeLessThan(0);
      const rest = resolveTumble(plan, 5);
      expect(rest.offsetY).toBeGreaterThanOrEqual(clearance);
      expect(rest.offsetY).toBeLessThan(clearance + 6);
      expect(rest).toMatchObject({ landed: 1, scraping: false, tucked: 0 });
      expect(rest.impacts).toBeGreaterThan(1);
      const later = resolveTumble(plan, 6);
      expect(later).toEqual({ ...rest, restSeconds: later.restSeconds });
      expect(later.restSeconds).toBeCloseTo(rest.restSeconds + 1);
    }
  });

  it.each(CLEARANCES)(
    'rolls and slides on the further the faster she was, from %i units',
    (clearance) => {
      const ways = SPEEDS.map((speed) => resolveTumble(planCrash(clearance, speed), 5).distance);
      expect(ways[0]).toBe(0);
      ways.slice(1).forEach((way, index) => {
        expect(way).toBeGreaterThan((ways[index] ?? 0) + 100);
      });
    },
  );

  it('never jumps, never moves back and never gains speed on the way', () => {
    for (const speed of SPEEDS) {
      const plan = planCrash(120, speed);
      let previous = resolveTumble(plan, 0);
      let lastWay = speed * FRAME;
      for (let time = FRAME; time < 4; time += FRAME) {
        const pose = resolveTumble(plan, time);
        const way = pose.distance - previous.distance;
        expect(way).toBeGreaterThanOrEqual(-1e-9);
        expect(way).toBeLessThanOrEqual(lastWay + 1e-6);
        expect(Math.abs(pose.offsetY - previous.offsetY)).toBeLessThan(20);
        previous = pose;
        lastWay = way;
      }
      expect(lastWay).toBe(0);
    }
  });

  it('comes to rest before the result may cover her', () => {
    for (const clearance of CLEARANCES) {
      for (const speed of SPEEDS) {
        expect(resolveTumble(planCrash(clearance, speed), 2.6).restSeconds).toBeGreaterThan(0);
      }
    }
  });

  it('drops the parcel on her head only after she lies still, then lets it roll to the street', () => {
    const before = resolveDrop(DROP_DELAY_SECONDS - 0.01, 400, 17);
    const knock = resolveDrop(DROP_DELAY_SECONDS, 400, 17);
    const settled = resolveDrop(DROP_DELAY_SECONDS + 5, 400, 17);
    expect(resolveDrop(0, 400, 17).y).toBeLessThan(-400);
    expect(before.hasHit).toBe(false);
    expect(knock.hasHit).toBe(true);
    expect(Math.abs(knock.y - before.y)).toBeLessThan(20);
    expect(settled.y).toBeCloseTo(17);
    expect(settled.x).toBeLessThan(knock.x);
  });
});
