import { describe, expect, it } from 'vitest';
import { LifecycleService } from '../../src/core/LifecycleService';
import { TimeService } from '../../src/core/TimeService';
import { InputService } from '../../src/input/InputService';

describe('LifecycleService', () => {
  it('releases input and pauses simulation', () => {
    const time = new TimeService();
    const input = new InputService();
    const lifecycle = new LifecycleService(time, input);
    input.pressPointer(1, 'touch');

    lifecycle.pause('hidden');

    expect(time.update(16)).toBe(0);
    expect(input.isThrustHeld()).toBe(false);
    expect(lifecycle.getSnapshot()).toEqual({ pauseReasons: ['hidden'], paused: true });
  });

  it('waits for every pause reason to clear before resuming', () => {
    const time = new TimeService();
    const lifecycle = new LifecycleService(time, new InputService());

    lifecycle.pause('blur');
    lifecycle.pause('hidden');
    lifecycle.resume('blur');

    expect(lifecycle.isPaused()).toBe(true);
    // Only the first frame of a paused clock would be dropped without the second reason.
    for (let frame = 0; frame < 3; frame += 1) expect(time.update(16)).toBe(0);

    lifecycle.resume('hidden');
    expect(lifecycle.isPaused()).toBe(false);
    expect(time.update(1_000)).toBe(0);
    expect(time.update(16)).toBeCloseTo(0.016);
  });

  it('keeps a user pause through a background round trip and reports every change', () => {
    const lifecycle = new LifecycleService(new TimeService(), new InputService());
    const changes: Array<readonly [boolean, string]> = [];
    lifecycle.setListener((paused, reason) => changes.push([paused, reason]));

    lifecycle.pause('user');
    lifecycle.pause('hidden');
    lifecycle.resume('hidden');
    expect(lifecycle.isPausedBy('user')).toBe(true);
    expect(lifecycle.isPausedBy('hidden')).toBe(false);
    lifecycle.resume('user');

    expect(changes).toEqual([
      [true, 'user'],
      [true, 'hidden'],
      [true, 'hidden'],
      [false, 'user'],
    ]);
  });
});
