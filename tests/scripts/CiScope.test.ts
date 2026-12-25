import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { type CiScope, ciScope, mainScope } from '../../scripts/ci-scope';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'mgd-ci-scope-'));
  roots.push(root);
  const manifest: {
    version: string;
    scripts: Record<string, string>;
    dependencies: Record<string, string>;
  } = JSON.parse(readFileSync('package.json', 'utf8'));
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  git('init', '-q');
  git('config', 'user.name', 'CI scope test');
  git('config', 'user.email', 'scope@example.invalid');
  const commit = () => {
    git('add', '.');
    git('commit', '-qm', 'fixture');
    return git('rev-parse', 'HEAD');
  };
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  write('package.json', JSON.stringify(manifest));
  const before = commit();
  return { root, manifest, before, commit, git, write };
}

type Need = keyof CiScope;
const needs = (scope: CiScope) =>
  Object.entries(scope)
    .filter(([, needed]) => needed)
    .map(([name]) => name);
const everyCheck: Need[] = ['code', 'web', 'android', 'assets'];

describe('ciScope', () => {
  it('needs nothing for a change that is only documentation', () => {
    const { root, before, commit, write } = fixture();
    for (const path of [
      'AGENTS.md',
      'LICENSE',
      'docs/ROADMAP_NEU.md',
      'docs/images/street.png',
      '.agents/skills/mgd-ui/SKILL.md',
      '.github/ISSUE_TEMPLATE/bug.yml',
      '.github/pull_request_template.md',
      'assets/source/district-01/hazards/README.md',
    ])
      write(path, 'Documentation fixture');
    expect(needs(ciScope(root, before, commit()))).toEqual([]);
  });

  it.each<[string, Need[]]>([
    ['src/game/scenes/Foundation.ts', ['code', 'web', 'publish']],
    ['public/assets/example.png', ['code', 'web', 'publish']],
    ['index.html', ['code', 'web', 'publish']],
    ['assets/metadata/example.json', ['code', 'web', 'publish', 'assets']],
    ['scripts/assets/AssetRuntime.ts', ['code', 'web', 'publish', 'assets']],
    ['vite/config.prod.mjs', ['code', 'web', 'publish', 'android']],
    ['bun.lock', ['code', 'web', 'publish', 'android']],
    ['tests/systems/PiggyBank.test.ts', ['code']],
    ['scripts/art/painted.ts', ['code']],
    ['docs/data.json', ['code']],
    ['tests/browser/runtime-smoke.ts', ['code', 'web']],
    ['scripts/browser/ChromeDom.ts', ['code', 'web']],
    ['android/app/build.gradle', ['code', 'android']],
    ['capacitor.config.ts', ['code', 'android']],
    ['scripts/android-gradle.mjs', ['code', 'android']],
    ['.github/workflows/android-release.yml', ['code', 'android']],
    ['.github/workflows/ci.yml', everyCheck],
    ['scripts/ci-scope.ts', everyCheck],
  ])('selects the checks for %s even alongside documentation', (path, expected) => {
    const { root, before, commit, write } = fixture();
    write('docs/example.md', 'Documentation fixture');
    write(path, 'Changed input fixture');
    expect(needs(ciScope(root, before, commit()))).toEqual(expected);
  });

  it('sees a game file that was moved into the documentation', () => {
    const { root, commit, write, git } = fixture();
    write('src/example.ts', 'Game fixture');
    const game = commit();
    mkdirSync(join(root, 'docs'));
    git('mv', 'src/example.ts', 'docs/example.md');
    expect(ciScope(root, game, commit()).publish).toBe(true);
  });

  it('does not rebuild the Android project for a new version alone', () => {
    const { root, before, commit, manifest, write } = fixture();
    manifest.version = '99.0.0';
    write('package.json', JSON.stringify(manifest));
    expect(needs(ciScope(root, before, commit()))).toEqual(['code', 'web', 'publish']);
  });

  it('checks every platform for a changed dependency', () => {
    const { root, before, commit, manifest, write } = fixture();
    manifest.dependencies.phaser = '5.0.0';
    write('package.json', JSON.stringify(manifest));
    expect(needs(ciScope(root, before, commit()))).toEqual([
      'code',
      'web',
      'publish',
      'android',
      'assets',
    ]);
  });
});

describe('mainScope', () => {
  /** Main at version 0.5.9, live on the website and released as an APK. */
  function published() {
    const main = fixture();
    const change = (path: string, version?: string) => {
      if (version) main.write('package.json', JSON.stringify({ ...main.manifest, version }));
      main.write(path, `Change ${main.git('rev-list', '--count', 'HEAD')}`);
      return main.commit();
    };
    const live = change('src/game.ts', '0.5.9');
    main.git('tag', 'v0.5.9');
    return { ...main, live, change };
  }

  it('publishes and releases a new version', () => {
    const { root, live, change } = published();
    const update = change('src/game.ts', '0.5.10');
    expect(needs(mainScope(root, live, update, live))).toEqual([
      'code',
      'web',
      'publish',
      'release',
    ]);
  });

  it('catches up on an update whose run failed when the fix only touches a test', () => {
    const { root, live, change } = published();
    const update = change('src/game.ts', '0.5.10');
    const fix = change('tests/game.test.ts');
    expect(needs(mainScope(root, update, fix, live))).toEqual([
      'code',
      'web',
      'publish',
      'release',
    ]);
  });

  it('ships nothing again once players have the update', () => {
    const { root, git, change } = published();
    const update = change('src/game.ts', '0.5.10');
    git('tag', 'v0.5.10');
    const test = change('tests/game.test.ts');
    expect(needs(mainScope(root, update, test, update))).toEqual(['code']);
  });

  it('publishes nothing for an old commit after a newer game went live', () => {
    const { root, live, git, change } = published();
    const old = change('src/game.ts', '0.5.10');
    const newer = change('src/game.ts', '0.5.11');
    git('tag', 'v0.5.11');
    git('checkout', '-q', old);
    expect(needs(mainScope(root, live, old, newer))).toEqual(['code', 'web']);
  });

  it('publishes when nothing is live yet', () => {
    const { root, live, change } = published();
    expect(mainScope(root, live, change('tests/game.test.ts')).publish).toBe(true);
  });
});

describe('the scope of a GitHub event', () => {
  const script = resolve('scripts/ci-scope.ts');
  function run(root: string, eventName: string, event: object, sha: string, live = '') {
    const eventPath = join(root, 'event.json');
    writeFileSync(eventPath, JSON.stringify(event));
    return execFileSync('bun', [script], {
      cwd: root,
      encoding: 'utf8',
      // GitHub turns a printed error into a red annotation, even when the test expects it.
      stdio: 'pipe',
      env: {
        ...process.env,
        GITHUB_EVENT_NAME: eventName,
        GITHUB_EVENT_PATH: eventPath,
        GITHUB_SHA: sha,
        LIVE_SHA: live,
      },
    });
  }

  it('covers the full push range rather than only the last commit', () => {
    const { root, manifest, before, commit, git, write } = fixture();
    git('tag', `v${manifest.version}`);
    write('src/example.ts', 'First commit changes the game');
    commit();
    write('docs/example.md', 'Last commit changes only documentation');
    expect(run(root, 'push', { before }, commit(), before)).toBe(
      'code=true\nweb=true\npublish=true\nandroid=false\nassets=false\nrelease=false\n',
    );
  });

  it('uses the PR merge base and head, not unrelated new base changes', () => {
    const { root, before, commit, write, git } = fixture();
    write('docs/example.md', 'Documentation PR');
    const head = commit();
    git('checkout', '-q', before);
    write('src/example.ts', 'New base commit');
    const base = commit();
    const event = { pull_request: { base: { sha: base }, head: { sha: head } } };
    expect(run(root, 'pull_request', event, base)).not.toContain('true');
  });

  it('publishes on a manual run but never releases, and fails without event history', () => {
    const { root, before } = fixture();
    const manual = run(root, 'workflow_dispatch', {}, before);
    expect(manual).toContain('publish=true');
    expect(manual).toContain('release=false');
    expect(() => run(root, 'push', { before: '0'.repeat(40) }, before)).toThrow(
      'nonzero Git revision',
    );
  });
});
