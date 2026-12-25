import { afterEach, describe, expect, it, vi } from 'vitest';
import { Haptics } from '../../src/core/Haptics';

afterEach(() => vi.unstubAllGlobals());

describe('Haptics', () => {
  it('vibrates only while the game is not muted', () => {
    const vibrate = vi.fn(() => true);
    vi.stubGlobal('navigator', { vibrate });
    const haptics = new Haptics();
    haptics.play('crash');
    expect(vibrate).toHaveBeenCalledOnce();
    haptics.setMuted(true);
    haptics.play('crash');
    expect(vibrate).toHaveBeenCalledOnce();
  });

  it('stays quiet on a device that cannot vibrate', () => {
    vi.stubGlobal('navigator', {});
    expect(() => new Haptics().play('crash')).not.toThrow();
  });
});
