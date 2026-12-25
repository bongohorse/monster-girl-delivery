import { AUTO, Game, Renderer, Scale } from 'phaser';
import { createAppServices } from '../core/AppServices';
import { DEFAULT_RENDER_SCALE_CAP, measureRenderResolution } from './RenderResolution';
import { Boot } from './scenes/Boot';
import { Foundation } from './scenes/Foundation';
import { Preloader } from './scenes/Preloader';

interface StartGameOptions {
  directorMode: boolean;
  renderScaleCap?: number;
}

const StartGame = (parent: string, options: StartGameOptions) => {
  const services = createAppServices();
  const renderResolution = measureRenderResolution(
    parent,
    options.renderScaleCap ?? DEFAULT_RENDER_SCALE_CAP,
  );
  const config: Phaser.Types.Core.GameConfig = {
    type: AUTO,
    backgroundColor: '#121426',
    antialias: true,
    // Every drawing brings its own soft edges and nearly all share one atlas. Multisampling and
    // multi-texture batches would only cost fill rate, which decides the frame time on phones.
    antialiasGL: false,
    pixelArt: false,
    disableContextMenu: true,
    // AudioService plays everything; Phaser would only open a second, silent audio device.
    audio: { noAudio: true },
    input: {
      activePointers: 6,
      keyboard: true,
      mouse: {
        preventDefaultWheel: true,
      },
      touch: {
        capture: true,
      },
      windowEvents: true,
    },
    scale: {
      parent,
      mode: Scale.NONE,
      width: renderResolution.backingWidth,
      height: renderResolution.backingHeight,
      zoom: 1 / renderResolution.renderScale,
    },
    callbacks: {
      postBoot: ({ renderer }) => {
        // The street needs a second texture for its relief; ordinary sprites still batch with one.
        if (renderer instanceof Renderer.WebGL.WebGLRenderer) {
          renderer.renderNodes.setMaxParallelTextureUnits(1);
        }
      },
    },
    scene: [Boot, Preloader, new Foundation(services, options.directorMode)],
  };

  return new Game(config);
};

export default StartGame;
