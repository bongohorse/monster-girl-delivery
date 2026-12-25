import { describe, expect, it } from 'vitest';
import { getBlastPoints, getHazardSpans } from '../../src/entities/HazardPlaces';
import { laser, missile, spike, zapper } from '../../src/generation/EncounterParts';
import type { HazardPatternEntryDefinition } from '../../src/generation/HazardPattern';
import type { LogicalHazardSpawnInstance } from '../../src/generation/PatternSpawnScheduler';
import {
  createTelegraphedHazardSimulationState,
  getCollisionHazardsForTelegraphedSimulation,
  stepTelegraphedHazardSimulation,
} from '../../src/hazards/TelegraphedHazardSimulation';

const START = 5_000;
const COURIER_X = 300;
const WIDTH = 1_000;
const SPEED = 400;

const spawnAt = (entry: HazardPatternEntryDefinition, left: number): LogicalHazardSpawnInstance =>
  ({
    ...entry,
    entryId: entry.id,
    hitbox: { ...entry.hitbox, left, right: left + entry.hitbox.right - entry.hitbox.left },
    patternEntryIndex: 0,
    patternId: `places-${entry.id}`,
    runDistance: left,
  }) as unknown as LogicalHazardSpawnInstance;

describe('HazardPlaces', () => {
  it.each([
    ['mine', spike('mine', 0, 100)],
    ['zapper', zapper('zapper', 0, 100, 90, 140)],
    ['laser', laser('laser', 220)],
    ['missile', missile('missile')],
  ])('covers everything that can kill her while a %s passes', (_name, entry) => {
    const spawns = [spawnAt(entry, START + 700)];
    let telegraphed = createTelegraphedHazardSimulationState();
    let checked = 0;
    for (let frame = 0; frame < 360; frame += 1) {
      const seconds = frame / 60;
      const runDistance = START + seconds * SPEED;
      const target = { positionY: 180, runDistance };
      const frameOfView = {
        playerRunDistance: runDistance,
        playerScreenX: COURIER_X,
        viewportLeft: 0,
        viewportRight: WIDTH,
      };
      telegraphed = stepTelegraphedHazardSimulation(
        telegraphed,
        spawns,
        frame === 0 ? 0 : 1 / 60,
        target,
        undefined,
        frameOfView,
      );
      const spans = getHazardSpans(spawns, telegraphed, {
        courierX: COURIER_X,
        height: 480,
        projection: { offsetY: 0, scaleY: 1 },
        runDistance,
        simulationSeconds: seconds,
        width: WIDTH,
      });
      const lethal = getCollisionHazardsForTelegraphedSimulation(telegraphed, spawns, {
        ...frameOfView,
        scrollSpeed: SPEED,
      });
      for (const { hitbox } of lethal) {
        const left = COURIER_X + hitbox.left - runDistance;
        const right = COURIER_X + hitbox.right - runDistance;
        const from = Math.max(40, left);
        const to = Math.min(WIDTH - 40, right);
        if (from >= to) continue;
        checked += 1;
        for (const x of [from, (from + to) / 2, to]) {
          // The middle of the danger is always inside, whatever its shape.
          const y = (hitbox.top + hitbox.bottom) / 2;
          const inside = spans.some(({ from: a, radius, to: b }) => {
            const square = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
            const along = ((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / (square || 1);
            const share = Math.max(0, Math.min(1, along));
            return (
              Math.hypot(x - a.x - (b.x - a.x) * share, y - a.y - (b.y - a.y) * share) <=
              radius + 1e-6
            );
          });
          expect(inside, `${entry.id} at ${x} in frame ${frame}`).toBe(true);
        }
      }
    }
    expect(checked).toBeGreaterThan(10);
  });

  it.each([
    [0.3, 'is still off', false],
    [1, 'takes aim', true],
    [2, 'charges', true],
    [2.8, 'burns', true],
    [3.4, 'cools down', true],
    [4, 'is over', false],
  ])('knows after %f seconds that a laser %s', (seconds, _name, drawn) => {
    const spawns = [spawnAt(laser('laser', 220), START + 700)];
    const target = { positionY: 180, runDistance: START };
    const telegraphed = stepTelegraphedHazardSimulation(
      createTelegraphedHazardSimulationState(),
      spawns,
      seconds,
      target,
    );
    const stage = {
      courierX: COURIER_X,
      height: 480,
      projection: { offsetY: 0, scaleY: 1 },
      runDistance: START,
      simulationSeconds: seconds,
      width: WIDTH,
    };
    expect(getHazardSpans(spawns, telegraphed, stage)).toHaveLength(drawn ? 1 : 0);
    expect(getBlastPoints(spawns, telegraphed, stage)).toHaveLength(drawn ? 3 : 0);
  });
});
