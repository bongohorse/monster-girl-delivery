import { Core, type Game } from 'phaser';
import type { LifecycleService } from './LifecycleService';

/** Bridges browser and Phaser lifecycle events to the pure lifecycle service. */
export class PhaserLifecycleAdapter {
  constructor({ events }: Game, lifecycleService: LifecycleService) {
    events.on(Core.Events.BLUR, () => lifecycleService.pause('blur'));
    events.on(Core.Events.FOCUS, () => lifecycleService.resume('blur'));
    events.on(Core.Events.HIDDEN, () => lifecycleService.pause('hidden'));
    events.on(Core.Events.VISIBLE, () => lifecycleService.resume('hidden'));
    window.addEventListener('pagehide', () => lifecycleService.pause('suspended'));
    window.addEventListener('pageshow', () => lifecycleService.resume('suspended'));

    // The page covers the game with a rotate hint under the same condition.
    const portrait = window.matchMedia('(orientation: portrait)');
    portrait.addEventListener('change', () => {
      if (portrait.matches) lifecycleService.pause('portrait');
      else lifecycleService.resume('portrait');
    });
    if (portrait.matches) lifecycleService.pause('portrait');
    if (document.hidden) lifecycleService.pause('hidden');
  }
}
