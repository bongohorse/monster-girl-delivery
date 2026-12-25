import {
  Core,
  type GameObjects,
  Input,
  Loader,
  Scale,
  Scene,
  Scenes,
  type Structs,
  type Time,
} from 'phaser';
import { CityBackdropPresentation } from '../../entities/CityBackdropPresentation';
import { resolveDistrictStretch } from '../../entities/DistrictPlan';
import { ART_HERO_KEY, ART_LOGO_KEY, loadGameArt, loadTitleArt } from '../../entities/GameArt';
import { StreetLights } from '../../entities/StreetLights';
import { SuperPigPresentation } from '../../entities/SuperPigPresentation';
import { ASSET_RED_MONSTER_MISSILE } from '../../generated/assets';
import { GAME_TEXT } from '../../ui/GameText';
import { createGameText, GAME_FONT_KEY, GAME_FONT_URL, UI_COLORS } from '../../ui/GameTextStyle';
import { createPreloaderLayout } from '../PreloaderLayout';
import { getLogicalViewportFromBacking } from '../RenderResolution';

/** Game event: from now on the canvas shows something, so the page can drop its own start screen. */
export const PICTURE_SHOWN = 'pictureshown';

const FRAME_COLOR = 0x1a0c22;
const FILL_COLOR = 0xffb03b;
const BACKGROUND_COLOR = 0x121426;
const RETRY_BUTTON = { height: 58, width: 190 } as const;
/** Without a single new byte for this long, the downloads are not slow any more: they hang. */
const STALL_LIMIT_MILLISECONDS = 30_000;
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
  /** Every picture that this visit of the scene asked for. */
  private requested: ReadonlyArray<string> = [];
  private retryText?: GameObjects.Text;
  private shutdownHandled = false;
  private stall?: Time.TimerEvent;

  constructor() {
    super('Preloader');
  }

  init() {
    this.loadProgress = 0;
    this.shutdownHandled = false;
    if ([ART_HERO_KEY, ART_LOGO_KEY].every((key) => this.textures.exists(key))) {
      this.hero = this.add.image(0, 0, ART_HERO_KEY);
      this.logo = this.add.image(0, 0, ART_LOGO_KEY);
      this.reportPicture();
    }
    this.loadingBarFrame = this.add.rectangle(0, 0, 1, 1, FRAME_COLOR).setStrokeStyle(2, 0x8f77e8);
    this.loadingBarFill = this.add.rectangle(0, 0, 1, 1, FILL_COLOR).setOrigin(0, 0.5);
    this.layout(this.scale.width, this.scale.height);

    this.stall = this.time.delayedCall(STALL_LIMIT_MILLISECONDS, this.handleStall);
    this.load.on(Loader.Events.PROGRESS, this.handleProgress);
    this.load.on(Loader.Events.FILE_PROGRESS, this.handleBytes);
    this.load.on(Loader.Events.FILE_LOAD_ERROR, this.handleLoadError);
    this.scale.on(Scale.Events.RESIZE, this.handleResize);
    this.events.once(Scenes.Events.SHUTDOWN, this.handleShutdown);
  }

  /** The loader skips whatever is already there, so after a retry only the missing files are left. */
  preload() {
    loadTitleArt(this);
    this.load.font(GAME_FONT_KEY, GAME_FONT_URL, 'truetype');
    this.load.image('red-monster-missile', ASSET_RED_MONSTER_MISSILE.url);
    loadGameArt(this);
    this.requested = [...this.load.list]
      .filter(({ type }) => type === 'image')
      .map(({ key }) => key);
  }

  create() {
    if (!this.requested.every((key) => this.textures.exists(key))) {
      this.offerRetry();
      return;
    }
    // Hero and logo came only with this visit, so nobody has told the page yet that they can be seen.
    if (!this.hero) this.reportPicture();
    this.rehearse();
    this.game.events.once(Core.Events.POST_RENDER, () => {
      for (const part of this.rehearsal ?? []) part.destroy();
      this.rehearsal = undefined;
      this.scene.start('Foundation');
    });
  }

  /** Without its pictures the game would show empty squares, so it asks for them until they arrive. */
  private offerRetry(): void {
    this.loadingBarFill?.setVisible(false);
    this.loadingBarFrame?.setFillStyle(FILL_COLOR);
    this.retryText = createGameText(this, 28, UI_COLORS.white)
      .setOrigin(0.5)
      .setText(GAME_TEXT.retry);
    this.layout(this.scale.width, this.scale.height);
    this.reportPicture();
    const retry = () => this.scene.restart();
    this.input.once(Input.Events.POINTER_DOWN, retry);
    this.input.keyboard?.once('keydown-SPACE', retry);
  }

  private reportPicture(): void {
    this.game.events.once(Core.Events.POST_RENDER, () => this.game.events.emit(PICTURE_SHOWN));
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
    this.handleBytes();
  };

  private readonly handleBytes = (): void => {
    if (this.stall) this.stall.elapsed = 0;
  };

  /** Browsers wait for ever for an answer that never comes, so the hanging files are made to fail. */
  private readonly handleStall = (): void => {
    for (const file of [...this.load.inflight]) file.xhrLoader?.abort();
    // The browser fetches the font by itself, and nobody can call it back.
    for (const file of [...this.load.queue]) file.onProcessError();
  };

  /**
   * One missing picture already keeps the game from starting. Without a connection the remaining files
   * would only fail one after the other, for up to half a minute, before the player may try again.
   */
  private readonly handleLoadError = (): void => {
    this.load.list.clear();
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
    const { height, width } = this.retryText ? RETRY_BUTTON : frame;
    this.loadingBarFrame?.setPosition(frame.x, frame.y).setSize(width, height);
    this.retryText?.setPosition(frame.x, frame.y - 3).setResolution(viewport.renderScale);
    this.loadingBarFill?.setPosition(fill.x, fill.y).setSize(fill.width, fill.height);
  }

  private readonly handleShutdown = (): void => {
    if (this.shutdownHandled) return;
    this.shutdownHandled = true;
    this.load.off(Loader.Events.PROGRESS, this.handleProgress);
    this.load.off(Loader.Events.FILE_PROGRESS, this.handleBytes);
    this.load.off(Loader.Events.FILE_LOAD_ERROR, this.handleLoadError);
    this.scale.off(Scale.Events.RESIZE, this.handleResize);
    this.hero = undefined;
    this.logo = undefined;
    this.loadingBarFrame = undefined;
    this.loadingBarFill = undefined;
    this.retryText = undefined;
    this.stall = undefined;
  };
}
