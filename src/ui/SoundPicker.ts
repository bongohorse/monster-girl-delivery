import type { GameObjects, Input, Scene, Types } from 'phaser';
import { SONGS, SOUND_SETS, type Song, type SoundSet } from '../audio/SoundOptions';
import { ART_UNIT } from '../entities/GameArt';
import { GAME_TEXT } from './GameText';
import { createFrame, createGameText, UI_COLORS } from './GameTextStyle';

export interface SoundPickerActions {
  readonly onSong: (song: Song) => void;
  readonly onSoundSet: (set: SoundSet) => void;
}

const LABEL_WIDTH = 116;
const CHIP_PITCH = 112;
const CHIP_WIDTH = 104;
/** The drawn frames need this height for their corners; the whole chip is scaled down from it. */
const FRAME_HEIGHT = 58;
const CHIP_SCALE = 0.8;
/** Fingers get the full height of a row, without a gap between two rows. */
export const SOUND_ROW_PITCH = 64;

/** One line of options. Exactly one of them is lit. */
class ChoiceRow {
  private readonly lit: ReadonlyArray<GameObjects.NineSlice>;
  private readonly objects: ReadonlyArray<GameObjects.NineSlice | GameObjects.Text>;
  private readonly texts: ReadonlyArray<GameObjects.Text>;
  private readonly unlit: ReadonlyArray<GameObjects.NineSlice>;
  /** One area for the whole row, so a tap between two options never resumes the run. */
  private readonly zone: GameObjects.Zone;
  private marked = 0;

  constructor(
    scene: Scene,
    depth: number,
    label: string,
    options: ReadonlyArray<string>,
    onChoice: (index: number) => void,
  ) {
    const chip = (frame: 'action' | 'panel', corner: number) => () =>
      createFrame(scene, frame, CHIP_WIDTH / CHIP_SCALE, FRAME_HEIGHT, corner).setScale(
        ART_UNIT * CHIP_SCALE,
      );
    this.unlit = options.map(chip('panel', 28));
    this.lit = options.map(chip('action', 22));
    this.texts = [label, ...options].map((content, index) =>
      createGameText(scene, 22, index === 0 ? UI_COLORS.soft : UI_COLORS.white)
        .setOrigin(index === 0 ? 0 : 0.5, 0.5)
        .setText(content),
    );
    this.objects = [...this.unlit, ...this.lit, ...this.texts];
    for (const object of this.objects) object.setDepth(depth).setVisible(false);
    this.zone = scene.add
      .zone(0, 0, LABEL_WIDTH + options.length * CHIP_PITCH, SOUND_ROW_PITCH)
      .setOrigin(0, 0.5)
      .setDepth(depth + 1);
    this.zone.on(
      'pointerdown',
      (_pointer: Input.Pointer, x: number, _y: number, event: Types.Input.EventData) => {
        event.stopPropagation();
        const index = Math.floor((x - LABEL_WIDTH) / CHIP_PITCH);
        if (index >= 0 && index < options.length) onChoice(index);
      },
    );
  }

  mark(index: number): void {
    this.marked = index;
    if (this.texts[0]?.visible) this.setVisible(true);
  }

  setVisible(visible: boolean): void {
    for (const text of this.texts) text.setVisible(visible);
    this.unlit.forEach((frame, index) => {
      frame.setVisible(visible && index !== this.marked);
    });
    this.lit.forEach((frame, index) => {
      frame.setVisible(visible && index === this.marked);
    });
    if (visible) this.zone.setInteractive({ useHandCursor: true });
    else this.zone.disableInteractive();
  }

  setResolution(resolution: number): void {
    for (const text of this.texts) text.setResolution(resolution);
  }

  setPosition(left: number, y: number): void {
    this.zone.setPosition(left, y);
    const middle = (index: number) => left + LABEL_WIDTH + (index + 0.5) * CHIP_PITCH;
    for (const frames of [this.unlit, this.lit]) {
      frames.forEach((frame, index) => {
        frame.setPosition(middle(index), y);
      });
    }
    this.texts.forEach((text, index) => {
      text.setPosition(index === 0 ? left : middle(index - 1), index === 0 ? y : y - 3);
    });
  }

  destroy(): void {
    for (const object of this.objects) object.destroy();
    this.zone.destroy();
  }
}

/** Sound effects and music of the game, to compare while a run is paused. */
export class SoundPicker {
  private readonly songs: ChoiceRow;
  private readonly sounds: ChoiceRow;

  constructor(scene: Scene, depth: number, actions: Readonly<SoundPickerActions>) {
    this.sounds = new ChoiceRow(
      scene,
      depth,
      GAME_TEXT.sounds,
      SOUND_SETS.map((set) => GAME_TEXT.soundSets[set]),
      (index) => {
        const set = SOUND_SETS[index];
        if (set) actions.onSoundSet(set);
      },
    );
    this.songs = new ChoiceRow(
      scene,
      depth,
      GAME_TEXT.music,
      SONGS.map((song) => GAME_TEXT.songs[song]),
      (index) => {
        const song = SONGS[index];
        if (song) actions.onSong(song);
      },
    );
  }

  mark(set: SoundSet, song: Song): void {
    this.sounds.mark(SOUND_SETS.indexOf(set));
    this.songs.mark(SONGS.indexOf(song));
  }

  setVisible(visible: boolean): void {
    this.sounds.setVisible(visible);
    this.songs.setVisible(visible);
  }

  setResolution(resolution: number): void {
    this.sounds.setResolution(resolution);
    this.songs.setResolution(resolution);
  }

  /** Both rows share one left edge; `y` is the middle of the upper one. */
  setPosition(centerX: number, y: number): void {
    const left = centerX - (LABEL_WIDTH + SONGS.length * CHIP_PITCH) / 2;
    this.sounds.setPosition(left, y);
    this.songs.setPosition(left, y + SOUND_ROW_PITCH);
  }

  destroy(): void {
    this.sounds.destroy();
    this.songs.destroy();
  }
}
