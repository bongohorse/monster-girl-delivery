import { Core, type GameObjects, Loader, Scale, Scene, Scenes, type Structs } from 'phaser';
import { CityBackdropPresentation } from '../../entities/CityBackdropPresentation';
import { resolveDistrictStretch } from '../../entities/DistrictPlan';
import { ART_HERO_KEY, ART_LOGO_KEY, loadGameArt } from '../../entities/GameArt';
import { StreetLights } from '../../entities/StreetLights';
import { SuperPigPresentation } from '../../entities/SuperPigPresentation';
import { ASSET_RED_MONSTER_MISSILE } from '../../generated/assets';
import { GAME_FONT_KEY, GAME_FONT_URL } from '../../ui/GameTextStyle';
import { createPreloaderLayout } from '../PreloaderLayout';
import { getLogicalViewportFromBacking } from '../RenderResolution';

const FRAME_COLOR = 0x1a0c22;
const FILL_COLOR = 0xffb03b;
const BACKGROUND_COLOR = 0x121426;
/** Above all scenery, below the loading picture. */
const COVER_DEPTH = 900;
/** Together they show every kind of ground, and so every shader of the scenery. */
const REHEARSAL = ['lake', 'bridge'] as const;

export class Preloader extends Scene {
  private hero?: GameObjects.Image;
  private loadingBarFill?: GameObjects.Rectangle;
  private loadingBarFrame?: GameObjects.Rectangle;
  private loadProgress = 0;
  private logo?: GameObjects.Image;
  private rehearsal?: ReadonlyArray<Readonly<{ destroy: () => void }>>;
  private shutdownHandled = false;

  constructor() {
    super('Preloader');
  }

  init() {
    this.loadProgress = 0;
    this.shutdownHandled = false;
    this.hero = this.add.image(0, 0, ART_HERO_KEY);
    this.logo = this.add.image(0, 0, ART_LOGO_KEY);
    this.loadingBarFrame = this.add.rectangle(0, 0, 1, 1, FRAME_COLOR).setStrokeStyle(2, 0x8f77e8);
    this.loadingBarFill = this.add.rectangle(0, 0, 1, 1, FILL_COLOR).setOrigin(0, 0.5);
    this.layout(this.scale.width, this.scale.height);

    this.load.on(Loader.Events.PROGRESS, this.handleProgress);
    this.scale.on(Scale.Events.RESIZE, this.handleResize);
    this.events.once(Scenes.Events.SHUTDOWN, this.handleShutdown);
  }

  preload() {
    this.load.font(GAME_FONT_KEY, GAME_FONT_URL, 'truetype');
    this.load.image('red-monster-missile', ASSET_RED_MONSTER_MISSILE.url);
    loadGameArt(this);
  }

  create() {
    this.rehearse();
    this.game.events.once(Core.Events.POST_RENDER, () => {
      for (const part of this.rehearsal ?? []) part.destroy();
      this.rehearsal = undefined;
      this.scene.start('Foundation');
    });
  }

  /**
   * Draws the scenery and the super pig once behind the loading picture. Compiling their shaders
   * takes many frames, which nobody notices here and everybody would notice during a run.
   */
  private rehearse(): void {
    const viewport = getLogicalViewportFromBacking(
      this.scale.width,
      this.scale.height,
      this.scale.zoom,
    );
    this.add
      .rectangle(0, 0, viewport.width, viewport.height, BACKGROUND_COLOR)
      .setOrigin(0, 0)
      .setDepth(COVER_DEPTH);
    for (const part of [this.hero, this.logo, this.loadingBarFrame, this.loadingBarFill]) {
      part?.setDepth(COVER_DEPTH + 1);
    }
    const backdrop = new CityBackdropPresentation(this, REHEARSAL);
    const border = resolveDistrictStretch(0, 0, REHEARSAL).end;
    backdrop.render(border, 0, 0, viewport.width / 2, viewport, new StreetLights());
    const superPig = new SuperPigPresentation(this, 0);
    superPig.render(viewport.width / 2, viewport.height / 2, 0, 0);
    this.rehearsal = [backdrop, superPig];
  }

  private readonly handleProgress = (progress: number): void => {
    this.loadProgress = progress;
    this.layout(this.scale.width, this.scale.height);
  };

  private readonly handleResize = (gameSize: Structs.Size): void => {
    this.cameras.resize(gameSize.width, gameSize.height);
    this.layout(gameSize.width, gameSize.height);
  };

  private layout(backingWidth: number, backingHeight: number): void {
    const viewport = getLogicalViewportFromBacking(backingWidth, backingHeight, this.scale.zoom);
    this.cameras.main.setOrigin(0, 0).setZoom(viewport.renderScale);
    const { fill, frame, hero, logo } = createPreloaderLayout(
      viewport.width,
      viewport.height,
      this.loadProgress,
    );
    this.hero?.setPosition(hero.x, hero.y).setScale(hero.height / this.hero.height);
    this.logo?.setPosition(logo.x, logo.y).setScale(logo.width / this.logo.width);
    this.loadingBarFrame?.setPosition(frame.x, frame.y).setSize(frame.width, frame.height);
    this.loadingBarFill?.setPosition(fill.x, fill.y).setSize(fill.width, fill.height);
  }

  private readonly handleShutdown = (): void => {
    if (this.shutdownHandled) return;
    this.shutdownHandled = true;
    this.load.off(Loader.Events.PROGRESS, this.handleProgress);
    this.scale.off(Scale.Events.RESIZE, this.handleResize);
    this.hero = undefined;
    this.logo = undefined;
    this.loadingBarFrame = undefined;
    this.loadingBarFill = undefined;
  };
}
