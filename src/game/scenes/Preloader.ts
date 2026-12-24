import { Loader, Scale, Scene, Scenes } from 'phaser';
import { createCityBackdropTextures } from '../../entities/CityBackdropTextures';
import { shrinkCourierTextures } from '../../entities/CourierTextures';
import { createPixelSpriteTextures } from '../../entities/PixelSprites';
import {
  ART_GATE_POSE_A_TEXTURE_KEY,
  ART_GATE_POSE_B_TEXTURE_KEY,
  ART_GATE_POSE_C_TEXTURE_KEY,
} from '../../entities/PrototypePlayerPresentation';
import { ASSET_MOLTEN_SPIKE_TRIAL, ASSET_RED_MONSTER_MISSILE } from '../../generated/assets';
import { GAME_FONT_KEY, GAME_FONT_URL } from '../../ui/GameTextStyle';
import { createPreloaderLayout, type PreloaderLayout } from '../PreloaderLayout';
import { getLogicalViewportFromBacking } from '../RenderResolution';

export class Preloader extends Scene {
  private background?: Phaser.GameObjects.Image;
  private loadingBarFrame?: Phaser.GameObjects.Rectangle;
  private loadingBarFill?: Phaser.GameObjects.Rectangle;
  private loadProgress = 0;
  private shutdownHandled = false;

  constructor() {
    super('Preloader');
  }

  preload() {
    this.load.font(GAME_FONT_KEY, GAME_FONT_URL, 'woff2');
    this.load.image('molten-spike-trial', ASSET_MOLTEN_SPIKE_TRIAL.url);
    this.load.image('red-monster-missile', ASSET_RED_MONSTER_MISSILE.url);
    this.load.image(ART_GATE_POSE_A_TEXTURE_KEY, 'assets/art-gate/pose-a-concept-preview.png');
    this.load.image(ART_GATE_POSE_B_TEXTURE_KEY, 'assets/art-gate/pose-b-concept-preview.png');
    this.load.image(ART_GATE_POSE_C_TEXTURE_KEY, 'assets/art-gate/pose-c-concept-preview.png');
  }

  init() {
    this.loadProgress = 0;
    this.shutdownHandled = false;

    const viewport = getLogicalViewportFromBacking(
      this.scale.width,
      this.scale.height,
      this.scale.zoom,
    );
    this.cameras.main.setOrigin(0, 0).setZoom(viewport.renderScale);
    const layout = createPreloaderLayout(viewport.width, viewport.height, this.loadProgress);
    this.background = this.add
      .image(layout.background.x, layout.background.y, 'background')
      .setDisplaySize(layout.background.width, layout.background.height);
    this.loadingBarFrame = this.add
      .rectangle(layout.frame.x, layout.frame.y, layout.frame.width, layout.frame.height)
      .setStrokeStyle(1, 0xffffff);
    this.loadingBarFill = this.add
      .rectangle(layout.fill.x, layout.fill.y, layout.fill.width, layout.fill.height, 0xffffff)
      .setOrigin(0, 0.5);

    this.load.on(Loader.Events.PROGRESS, this.handleProgress);
    this.scale.on(Scale.Events.RESIZE, this.handleResize);
    this.events.once(Scenes.Events.SHUTDOWN, this.handleShutdown);
  }

  create() {
    shrinkCourierTextures(this.textures);
    createPixelSpriteTextures(this.textures);
    createCityBackdropTextures(this.textures);
    this.scene.start('Foundation');
  }

  private readonly handleProgress = (progress: number): void => {
    const viewport = getLogicalViewportFromBacking(
      this.scale.width,
      this.scale.height,
      this.scale.zoom,
    );
    const layout = createPreloaderLayout(viewport.width, viewport.height, progress);
    this.loadProgress = layout.progress;
    this.applyLayout(layout);
  };

  private readonly handleResize = (gameSize: Phaser.Structs.Size): void => {
    const viewport = getLogicalViewportFromBacking(
      gameSize.width,
      gameSize.height,
      this.scale.zoom,
    );
    this.cameras.resize(gameSize.width, gameSize.height);
    this.cameras.main.setOrigin(0, 0).setZoom(viewport.renderScale);
    this.applyLayout(createPreloaderLayout(viewport.width, viewport.height, this.loadProgress));
  };

  private applyLayout(layout: PreloaderLayout): void {
    this.background
      ?.setPosition(layout.background.x, layout.background.y)
      .setDisplaySize(layout.background.width, layout.background.height);
    this.loadingBarFrame
      ?.setPosition(layout.frame.x, layout.frame.y)
      .setSize(layout.frame.width, layout.frame.height);
    this.loadingBarFill
      ?.setPosition(layout.fill.x, layout.fill.y)
      .setSize(layout.fill.width, layout.fill.height);
  }

  private readonly handleShutdown = (): void => {
    if (this.shutdownHandled) {
      return;
    }

    this.shutdownHandled = true;
    this.load.off(Loader.Events.PROGRESS, this.handleProgress);
    this.scale.off(Scale.Events.RESIZE, this.handleResize);
    this.background = undefined;
    this.loadingBarFrame = undefined;
    this.loadingBarFill = undefined;
  };
}
