import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const PUBLIC_ASSETS = fileURLToPath(new URL('../../public/assets', import.meta.url));

/** Fingerprint of the shipped files. It changes with the content of any of them, and only then. */
export const createAssetRevision = (directory = PUBLIC_ASSETS): string => {
  const hash = createHash('sha256');
  const files = readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
  for (const file of files) hash.update(relative(directory, file)).update(readFileSync(file));
  return hash.digest('hex').slice(0, 10);
};
