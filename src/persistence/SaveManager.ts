import { SONGS, SOUND_SETS, type Song, type SoundSet } from '../audio/SoundOptions';

/** The only gameplay-facing boundary to browser storage. */
export interface SaveData {
  readonly bestDistance: number;
  readonly muted: boolean;
  /** Music of a run. */
  readonly song: Song;
  readonly soundSet: SoundSet;
}

interface StoredSave extends SaveData {
  readonly version: 1;
}

export type SaveStorage = Pick<Storage, 'getItem' | 'setItem'>;

export const SAVE_STORAGE_KEY = 'mgd:save';
export const SAVE_VERSION = 1;

const DEFAULT_SAVE: Readonly<SaveData> = Object.freeze({
  bestDistance: 0,
  muted: false,
  song: SONGS[0],
  soundSet: SOUND_SETS[0],
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Upgrades any stored payload to the current schema. Unknown versions fall back to defaults instead
 * of guessing; each future version adds one explicit step here.
 */
export const migrateSave = (stored: unknown): Readonly<SaveData> => {
  if (!isRecord(stored) || stored.version !== SAVE_VERSION) return DEFAULT_SAVE;
  const { bestDistance, muted, song, soundSet } = stored;
  return Object.freeze({
    bestDistance:
      typeof bestDistance === 'number' && Number.isFinite(bestDistance) && bestDistance > 0
        ? bestDistance
        : DEFAULT_SAVE.bestDistance,
    muted: muted === true,
    song: SONGS.find((known) => known === song) ?? DEFAULT_SAVE.song,
    soundSet: SOUND_SETS.find((known) => known === soundSet) ?? DEFAULT_SAVE.soundSet,
  });
};

const resolveBrowserStorage = (): SaveStorage | null => {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    // Storage access itself throws when the browser blocks site data.
    return null;
  }
};

export class SaveManager {
  private data: Readonly<SaveData>;

  constructor(private readonly storage: SaveStorage | null = resolveBrowserStorage()) {
    this.data = this.read();
  }

  getSnapshot(): Readonly<SaveData> {
    return this.data;
  }

  /** Returns whether the finished run set a new best; a first run always does. */
  recordRunDistance(distance: number): boolean {
    if (!Number.isFinite(distance) || distance <= this.data.bestDistance) return false;
    this.write({ ...this.data, bestDistance: distance });
    return this.data.bestDistance === distance;
  }

  setMuted(muted: boolean): void {
    if (this.data.muted !== muted) this.write({ ...this.data, muted });
  }

  setSong(song: Song): void {
    if (this.data.song !== song) this.write({ ...this.data, song });
  }

  setSoundSet(soundSet: SoundSet): void {
    if (this.data.soundSet !== soundSet) this.write({ ...this.data, soundSet });
  }

  private read(): Readonly<SaveData> {
    try {
      const raw = this.storage?.getItem(SAVE_STORAGE_KEY);
      return raw ? migrateSave(JSON.parse(raw)) : DEFAULT_SAVE;
    } catch {
      return DEFAULT_SAVE;
    }
  }

  private write(data: SaveData): void {
    // Another open tab may have saved a longer run since this one read the storage.
    const bestDistance = Math.max(data.bestDistance, this.read().bestDistance);
    this.data = Object.freeze({ ...data, bestDistance });
    const stored: StoredSave = { version: SAVE_VERSION, ...this.data };
    try {
      this.storage?.setItem(SAVE_STORAGE_KEY, JSON.stringify(stored));
    } catch {
      // A full or blocked store keeps the record for this session only.
    }
  }
}
