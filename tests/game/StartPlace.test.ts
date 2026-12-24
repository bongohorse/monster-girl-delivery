import { describe, expect, it } from 'vitest';
import { StartPlace } from '../../src/game/StartPlace';

describe('start place', () => {
  it('moves one place further with every run and starts over after the last one', () => {
    const start = new StartPlace(3);
    const visited = [start.current];
    for (let run = 0; run < 3; run += 1) {
      start.startNextRun();
      visited.push(start.current);
    }
    expect(visited).toEqual([0, 1, 2, 0]);
  });

  it('stays where the player wants until the same place is chosen again', () => {
    const start = new StartPlace(8);
    start.choose(5);
    start.startNextRun();
    expect([start.current, start.pinned]).toEqual([5, 5]);
    start.choose(2);
    start.startNextRun();
    expect([start.current, start.pinned]).toEqual([2, 2]);
    start.choose(2);
    expect([start.current, start.pinned]).toEqual([2, null]);
    start.startNextRun();
    expect(start.current).toBe(3);
  });
});
