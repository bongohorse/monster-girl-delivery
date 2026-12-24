import { describe, expect, it, vi } from 'vitest';
import { Haptics } from '../../src/core/Haptics';

describe('Haptics', () => {
  it('vibrates only while the game is not muted', () => {
    const vibrate = vi.fn(() => true);
    const haptics = new Haptics({ vibrate });
    haptics.play('crash');
    expect(vibrate).toHaveBeenCalledOnce();
    haptics.setMuted(true);
    haptics.play('crash');
    expect(vibrate).toHaveBeenCalledOnce();
  });

  it('stays quiet on a device that cannot vibrate', () => {
    expect(() => new Haptics({}).play('crash')).not.toThrow();
  });
});
