import type { Game } from 'phaser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAppServices } from '../../src/core/AppServices';
import { PhaserLifecycleAdapter } from '../../src/core/PhaserLifecycleAdapter';
import { FakeEventEmitter } from '../support/FakeEventEmitter';

vi.mock('phaser', () => ({
  Core: {
    Events: {
      BLUR: 'blur',
      FOCUS: 'focus',
      HIDDEN: 'hidden',
      VISIBLE: 'visible',
    },
  },
}));

/** A browser window whose page events and orientation a test can change. */
const installBrowser = ({ hidden = false, portrait = false } = {}) => {
  const orientation = Object.assign(new EventTarget(), { matches: portrait });
  const page = Object.assign(new EventTarget(), { matchMedia: () => orientation });
  vi.stubGlobal('window', page);
  vi.stubGlobal('document', { hidden });
  const events = new FakeEventEmitter();
  const services = createAppServices();
  new PhaserLifecycleAdapter({ events } as unknown as Game, services.lifecycle);
  return {
    events,
    lifecycle: services.lifecycle,
    page: (type: string) => page.dispatchEvent(new Event(type)),
    turn: (matches: boolean) => {
      orientation.matches = matches;
      orientation.dispatchEvent(new Event('change'));
    },
  };
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('PhaserLifecycleAdapter', () => {
  it('keeps simulation paused until overlapping Phaser lifecycle events clear', () => {
    const { events, lifecycle } = installBrowser();

    events.emit('blur');
    events.emit('hidden');
    events.emit('focus');
    expect(lifecycle.getSnapshot()).toEqual({ pauseReasons: ['hidden'], paused: true });

    events.emit('visible');
    expect(lifecycle.isPaused()).toBe(false);
  });

  it('waits while the page asks to turn the phone', () => {
    const { lifecycle, turn } = installBrowser({ portrait: true });
    expect(lifecycle.getSnapshot().pauseReasons).toEqual(['portrait']);

    turn(false);
    expect(lifecycle.isPaused()).toBe(false);
    turn(true);
    expect(lifecycle.getSnapshot().pauseReasons).toEqual(['portrait']);
  });

  it('keeps browser suspension independent from Phaser focus state', () => {
    const { events, lifecycle, page } = installBrowser();

    events.emit('blur');
    page('pagehide');
    events.emit('focus');
    expect(lifecycle.getSnapshot()).toEqual({ pauseReasons: ['suspended'], paused: true });

    page('pageshow');
    expect(lifecycle.isPaused()).toBe(false);
  });

  it('pauses with hidden reason if instantiated while document is already hidden', () => {
    const { lifecycle } = installBrowser({ hidden: true });
    expect(lifecycle.getSnapshot()).toEqual({ pauseReasons: ['hidden'], paused: true });
  });
});
