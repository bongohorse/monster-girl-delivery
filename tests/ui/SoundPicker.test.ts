import type { Scene } from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { SONGS, SOUND_SETS } from '../../src/audio/SoundOptions';
import { GAME_TEXT } from '../../src/ui/GameText';
import { SOUND_ROW_PITCH, SoundPicker } from '../../src/ui/SoundPicker';
import { createDisplayScene } from '../support/DisplayObjectFake';

type Listener = (pointer: unknown, x: number, y: number, event: unknown) => void;

/** The recorded scene plus rows that can be tapped at the place where an option is shown. */
const createPicker = () => {
  const display = createDisplayScene();
  const rows: Array<{ left: number; listening: boolean; onTap: Listener; y: number }> = [];
  const createZone = () => {
    const row = { left: 0, listening: false, onTap: (() => undefined) as Listener, y: 0 };
    rows.push(row);
    const zone = {
      disableInteractive: () => Object.assign(row, { listening: false }),
      on: (_event: string, onTap: Listener) => Object.assign(row, { onTap }),
      setDepth: () => zone,
      setInteractive: () => Object.assign(row, { listening: true }),
      setOrigin: () => zone,
      setPosition: (left: number, y: number) => Object.assign(row, { left, y }),
    };
    return zone;
  };
  const add = { ...(Reflect.get(display.scene, 'add') as object), zone: createZone };
  const actions = { onSong: vi.fn(), onSoundSet: vi.fn() };
  const picker = new SoundPicker({ ...display.scene, add } as unknown as Scene, 10, actions);
  picker.setPosition(520, 178);
  const tapAt = (x: number, y: number) => {
    const event = { stopPropagation: vi.fn() };
    const row = rows.find(
      (entry) => entry.listening && Math.abs(entry.y - y) < SOUND_ROW_PITCH / 2,
    );
    row?.onTap({}, x - row.left, 0, event);
    return event;
  };
  /** `row` 0 holds the sounds, 1 the songs: both have an option with the same name. */
  const find = (label: string, row: number) => {
    const found = display.objects.find(
      ({ kind, text, y }) =>
        kind === 'text' && text === label && Math.abs(y - (178 + row * SOUND_ROW_PITCH)) < 10,
    );
    if (!found) throw new Error(`Expected the option ${label}.`);
    return found;
  };
  const lit = () => display.shown('action').map(({ x, y }) => ({ x, y }));
  return { ...display, actions, find, lit, picker, tapAt };
};

describe('SoundPicker', () => {
  it('reports the option under the finger and never lets that tap resume the run', () => {
    const { actions, find, picker, tapAt } = createPicker();
    picker.setVisible(true);
    for (const set of SOUND_SETS) {
      const { x, y } = find(GAME_TEXT.soundSets[set], 0);
      expect(tapAt(x, y).stopPropagation).toHaveBeenCalledOnce();
      expect(actions.onSoundSet).toHaveBeenLastCalledWith(set);
    }
    for (const song of SONGS) {
      const { x, y } = find(GAME_TEXT.songs[song], 1);
      expect(tapAt(x, y).stopPropagation).toHaveBeenCalledOnce();
      expect(actions.onSong).toHaveBeenLastCalledWith(song);
    }
    // The label belongs to its row but is no option.
    vi.clearAllMocks();
    const { x, y } = find(GAME_TEXT.music, 1);
    expect(tapAt(x, y).stopPropagation).toHaveBeenCalledOnce();
    expect(actions.onSong).not.toHaveBeenCalled();
  });

  it('lights exactly the chosen option of each row', () => {
    const { find, lit, picker } = createPicker();
    picker.mark('old', 'pop');
    expect(lit()).toEqual([]);
    picker.setVisible(true);
    const expectLit = (set: 'New' | 'Old', song: string) =>
      expect(lit().map(({ x }) => x)).toEqual([find(set, 0).x, find(song, 1).x]);
    expectLit('Old', 'Pop');
    picker.mark('new', 'funk');
    expectLit('New', 'Funk');
  });

  it('shows nothing and ignores taps while hidden', () => {
    const { actions, find, picker, tapAt, texts } = createPicker();
    picker.setVisible(true);
    picker.setVisible(false);
    const { x, y } = find(GAME_TEXT.songs.pop, 1);
    expect(tapAt(x, y).stopPropagation).not.toHaveBeenCalled();
    expect(actions.onSong).not.toHaveBeenCalled();
    expect(texts()).toEqual([]);
  });
});
