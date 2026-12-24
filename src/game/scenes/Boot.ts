import { Scene } from 'phaser';
import { loadTitleArt } from '../../entities/GameArt';

/** Loads only what the loading screen itself shows. */
export class Boot extends Scene {
  constructor() {
    super('Boot');
  }

  preload() {
    loadTitleArt(this);
  }

  create() {
    this.scene.start('Preloader');
  }
}
