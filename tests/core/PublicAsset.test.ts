import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAssetRevision } from '../../scripts/assets/AssetRevision';
import { publicAssetUrl } from '../../src/core/PublicAsset';

afterEach(() => vi.unstubAllGlobals());

describe('public asset addresses', () => {
  it('carry the fingerprint of the build, so a cached older file is never reused', () => {
    expect(publicAssetUrl('art/sprites.json')).toBe('assets/art/sprites.json');
    vi.stubGlobal('__MGD_ASSET_REVISION__', 'abc123');
    expect(publicAssetUrl('art/sprites.json')).toBe('assets/art/sprites.json?v=abc123');
  });

  it('get a new fingerprint when any file changes, and only then', () => {
    const directory = mkdtempSync(join(tmpdir(), 'mgd-assets-'));
    try {
      mkdirSync(join(directory, 'art'));
      writeFileSync(join(directory, 'art/sprites.json'), 'six coins');
      const before = createAssetRevision(directory);
      expect(createAssetRevision(directory)).toBe(before);
      writeFileSync(join(directory, 'art/sprites.json'), 'twelve coins');
      expect(createAssetRevision(directory)).not.toBe(before);
    } finally {
      rmSync(directory, { force: true, recursive: true });
    }
  });
});
