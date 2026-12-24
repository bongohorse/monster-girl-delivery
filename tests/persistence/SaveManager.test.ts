import { describe, expect, it, vi } from 'vitest';
import {
  migrateSave,
  SAVE_STORAGE_KEY,
  SAVE_VERSION,
  SaveManager,
  type SaveStorage,
} from '../../src/persistence/SaveManager';

const createStorage = (initial?: string) => {
  const entries = new Map<string, string>();
  if (initial !== undefined) entries.set(SAVE_STORAGE_KEY, initial);
  const storage: SaveStorage = {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
  };
  return { read: () => entries.get(SAVE_STORAGE_KEY), storage };
};

describe('SaveManager', () => {
  it('keeps the record and sound choice across sessions in a versioned payload', () => {
    const { read, storage } = createStorage();
    const first = new SaveManager(storage);
    expect(first.recordRunDistance(1_250)).toBe(true);
    first.setMuted(true);

    expect(new SaveManager(storage).getSnapshot()).toEqual({ bestDistance: 1_250, muted: true });
    expect(JSON.parse(read() ?? '')).toMatchObject({ version: SAVE_VERSION });
  });

  it('only reports a record for a strictly longer finite run', () => {
    const save = new SaveManager(createStorage().storage);
    expect(save.recordRunDistance(500)).toBe(true);
    expect(save.recordRunDistance(500)).toBe(false);
    expect(save.recordRunDistance(499)).toBe(false);
    expect(save.recordRunDistance(Number.NaN)).toBe(false);
    expect(save.recordRunDistance(Number.POSITIVE_INFINITY)).toBe(false);
    expect(save.getSnapshot().bestDistance).toBe(500);
  });

  it.each(['', 'not json', '[]', 'null', '{"version":99,"bestDistance":900}'])(
    'starts fresh from the unusable payload %j',
    (payload) => {
      expect(new SaveManager(createStorage(payload).storage).getSnapshot()).toEqual({
        bestDistance: 0,
        muted: false,
      });
    },
  );

  it('repairs invalid fields without dropping the valid ones', () => {
    expect(migrateSave({ version: 1, bestDistance: 'far', muted: true })).toEqual({
      bestDistance: 0,
      muted: true,
    });
    expect(migrateSave({ version: 1, bestDistance: 700, muted: 'yes' })).toEqual({
      bestDistance: 700,
      muted: false,
    });
  });

  it('keeps the session record when the browser refuses storage', () => {
    const setItem = vi.fn(() => {
      throw new Error('quota exceeded');
    });
    const save = new SaveManager({
      getItem: () => {
        throw new Error('blocked');
      },
      setItem,
    });

    expect(save.recordRunDistance(300)).toBe(true);
    expect(setItem).toHaveBeenCalledOnce();
    expect(save.getSnapshot().bestDistance).toBe(300);
    expect(new SaveManager(null).recordRunDistance(10)).toBe(true);
  });
});
