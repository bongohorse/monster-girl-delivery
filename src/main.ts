import StartGame from './game/main';
import { installRenderResolutionController } from './game/RenderResolution';
import { PICTURE_SHOWN } from './game/scenes/Preloader';

const bootScreen = document.getElementById('mgd-boot-screen');
const bootStatus = document.getElementById('mgd-boot-status');
document.documentElement.dataset.mgdBootPhase = 'module';
if (bootStatus) {
  bootStatus.textContent = 'Starting…';
}

document.addEventListener('DOMContentLoaded', () => {
  const game = StartGame('game-container', { directorMode: import.meta.env.DEV });
  installRenderResolutionController(game, 'game-container');

  game.events.once(PICTURE_SHOWN, () => {
    document.documentElement.dataset.mgdBootPhase = 'ready';
    document.documentElement.dataset.mgdBootReady = 'true';
    bootScreen?.remove();
  });
});
