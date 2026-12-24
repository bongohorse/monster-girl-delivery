import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

/** What a change needs from the CI pipeline. A documentation-only change needs nothing. */
export interface CiScope {
  /** Lint, types and tests. */
  code: boolean;
  /** Build the web package and start it in a real browser. */
  web: boolean;
  /** The shipped game changed, so main publishes it. */
  publish: boolean;
  /** Assemble the Android app. */
  android: boolean;
  /** Image tooling on Linux and Windows. */
  assets: boolean;
  /** The package version changed, so main releases an APK. */
  release: boolean;
}

const under = (path: string, directories: string[]) =>
  directories.some((directory) => path.startsWith(directory));

/** The pipeline itself: a change here proves every check once, but ships nothing. */
const pipeline = new Set(['.github/workflows/ci.yml', 'scripts/ci-scope.ts']);
/** Tools that share a folder with shipped inputs but never influence the package. */
const checkOnly = new Set([
  'scripts/assets/AssetCiPreviews.ts',
  'scripts/assets/ci-previews.ts',
  'scripts/assets/package-smoke.ts',
]);

function isDocumentation(path: string): boolean {
  return (
    path.endsWith('.md') ||
    path === 'LICENSE' ||
    path.startsWith('.github/ISSUE_TEMPLATE/') ||
    // Biome checks these file types wherever they are.
    (path.startsWith('docs/') && !/\.(?:jsonc?|[cm]?[jt]sx?|css|html)$/.test(path))
  );
}
function isShipped(path: string): boolean {
  return (
    !checkOnly.has(path) &&
    (under(path, ['src/', 'public/', 'assets/', 'vite/', 'scripts/assets/']) ||
      ['index.html', 'package.json', 'bun.lock', '.bun-version', 'tsconfig.json'].includes(path))
  );
}
function isBrowserCheck(path: string): boolean {
  return (
    under(path, ['tests/browser/', 'scripts/browser/']) ||
    ['scripts/assets/package-smoke.ts', 'scripts/verify-web-package.mjs'].includes(path)
  );
}
/** Game code reaches the app as the same web package the browser check already proves. */
function isAndroid(path: string): boolean {
  return (
    under(path, ['android/', 'vite/', 'scripts/android-', '.github/workflows/android-']) ||
    [
      'capacitor.config.ts',
      'scripts/verify-android-launcher-assets.mjs',
      'scripts/verify-web-package.mjs',
      'bun.lock',
      '.bun-version',
    ].includes(path)
  );
}

function git(root: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8' });
}
function revision(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-f0-9]{40}$/.test(value) || /^0+$/.test(value))
    throw new Error('CI scope requires an available, nonzero Git revision.');
  return value;
}
function manifestAt(root: string, sha: string): Record<string, unknown> & { version: string } {
  const data: unknown = JSON.parse(git(root, 'show', `${revision(sha)}:package.json`));
  if (!data || typeof data !== 'object' || !('version' in data) || typeof data.version !== 'string')
    throw new Error('Invalid package.json for CI scope.');
  return data as Record<string, unknown> & { version: string };
}

/** Classify the complete diff between two revisions, including every commit in between. */
export function ciScope(root: string, before: string, after: string): CiScope {
  const paths = git(
    root,
    'diff',
    '--name-only',
    '-z',
    '--no-renames',
    revision(before),
    revision(after),
  )
    .split('\0')
    .filter((path) => path && !isDocumentation(path));
  const everyCheck = paths.some((path) => pipeline.has(path));
  let versionChanged = false;
  let otherManifestChange = false;
  if (paths.includes('package.json')) {
    const { version: previous, ...rest } = manifestAt(root, before);
    const { version: current, ...currentRest } = manifestAt(root, after);
    versionChanged = previous !== current;
    otherManifestChange = !isDeepStrictEqual(rest, currentRest);
  }
  const publish = paths.some(isShipped);
  return {
    code: paths.length > 0,
    web: everyCheck || publish || paths.some(isBrowserCheck),
    publish,
    android: everyCheck || otherManifestChange || paths.some(isAndroid),
    assets:
      everyCheck ||
      otherManifestChange ||
      paths.some((path) => under(path, ['scripts/assets/', 'assets/metadata/'])),
    release: versionChanged,
  };
}

function eventScope(root: string): CiScope {
  // A manual run checks and, on main, publishes again. It never releases an APK.
  if (process.env.GITHUB_EVENT_NAME === 'workflow_dispatch')
    return { code: true, web: true, publish: true, android: false, assets: false, release: false };
  const event: {
    before?: unknown;
    pull_request?: { base?: { sha?: unknown }; head?: { sha?: unknown } };
  } = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH ?? '', 'utf8'));
  if (process.env.GITHUB_EVENT_NAME !== 'pull_request')
    return ciScope(root, revision(event.before), revision(process.env.GITHUB_SHA));
  const head = revision(event.pull_request?.head?.sha);
  const base = git(root, 'merge-base', revision(event.pull_request?.base?.sha), head).trim();
  return ciScope(root, base, head);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  for (const [name, needed] of Object.entries(eventScope(process.cwd())))
    console.log(`${name}=${needed}`);
