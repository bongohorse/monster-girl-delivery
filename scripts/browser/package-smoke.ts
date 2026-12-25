/**
 * Starts the finished package in real Chrome: at the root, below a path as on GitHub Pages, and from
 * an outdated start page. Only this server adds the observer; the package itself stays untouched.
 *
 *   MGD_CHROME_PATH=<chrome> bun scripts/browser/package-smoke.ts [dist]
 */
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { browserDom, chromePath } from './ChromeDom.ts';

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.css': 'text/css',
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
  '.webp': 'image/webp',
};
/** The page itself shows this one, the game loads all the others. */
const PAGE_PICTURE = 'rotate-phone.webp';

/** Runs in the page before the game does. */
function observeStart(pictures: number): void {
  const errors: string[] = [];
  let decoded = 0;
  window.addEventListener('error', ({ message }) => errors.push(message));
  window.addEventListener('unhandledrejection', ({ reason }) => errors.push(String(reason)));
  // The game only logs a file that is missing or broken.
  console.error = (...details: unknown[]) => errors.push(details.join(' '));
  window.Image = new Proxy(window.Image, {
    construct(NativeImage, size: [number?, number?]) {
      const picture = new NativeImage(...size);
      picture.addEventListener('load', () => {
        if (picture.src.startsWith('blob:')) decoded += 1;
      });
      return picture;
    },
  });
  const startedAt = performance.now();
  const timer = window.setInterval(() => {
    const { dataset } = document.documentElement;
    const started =
      dataset.mgdBootPhase === 'ready' &&
      document.querySelector('canvas') !== null &&
      decoded >= pictures;
    const failed = errors.length > 0 || performance.now() - startedAt > 10_000;
    if (!started && !failed) return;
    window.clearInterval(timer);
    const result = document.createElement('pre');
    result.id = 'package-smoke-result';
    result.textContent = `${dataset.mgdBootPhase}, ${decoded} of ${pictures} pictures, errors: ${errors.join(' | ') || 'none'}`;
    document.body.append(result);
    dataset.packageSmoke = failed ? 'failed' : 'passed';
  }, 100);
}

const directory = resolve(process.argv[2] ?? 'dist');
const reports = resolve('reports/browser-runtime-smoke/package');
await mkdir(reports, { recursive: true });
const pictures = (await readdir(join(directory, 'assets/art'), { recursive: true })).filter(
  (file) => file.endsWith('.webp') && file !== PAGE_PICTURE,
);
const observer = `<script>(${observeStart.toString()})(${pictures.length});</script>`;

let mount = '/';
/** The next start page names code that no longer exists, like one a browser kept too long. */
let outdated = false;
let missing: string[] = [];
const server = createServer(async (request, response) => {
  const { pathname } = new URL(request.url ?? '/', 'http://localhost');
  const file = pathname.startsWith(mount) ? pathname.slice(mount.length) || 'index.html' : '';
  try {
    const bytes = await readFile(join(directory, file));
    response.writeHead(200, {
      'Content-Type': CONTENT_TYPES[extname(file)] ?? 'application/octet-stream',
    });
    if (file !== 'index.html') {
      response.end(bytes);
      return;
    }
    const page = bytes.toString().replace('<head>', `<head>${observer}`);
    response.end(outdated ? page.replace(/assets\/index-[^"]+\.js/, 'assets/index-gone.js') : page);
    outdated = false;
  } catch {
    missing.push(pathname);
    response.writeHead(404).end('Not found');
  }
});
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));

try {
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing HTTP port');
  for (const [name, path, gone] of [
    ['root', '/', []],
    ['subpath', '/monster-girl-delivery/', []],
    ['outdated', '/outdated/', ['/outdated/assets/index-gone.js']],
  ] as const) {
    mount = path;
    outdated = gone.length > 0;
    missing = [];
    const { stdout, stderr } = await browserDom(chromePath(), {
      url: `http://127.0.0.1:${address.port}${path}`,
      status: 'document.documentElement.dataset.packageSmoke',
      failureReport: resolve(reports, `${name}-chrome-failure.json`),
    });
    await writeFile(resolve(reports, `${name}-dom.html`), stdout);
    await writeFile(resolve(reports, `${name}-chrome.log`), stderr);
    const result = stdout.match(/<pre id="package-smoke-result">([^<]*)<\/pre>/)?.[1];
    if (!stdout.includes('data-package-smoke="passed"') || missing.join() !== gone.join())
      throw new Error(`${path} failed: ${result}; not found: ${missing.join() || 'none'}`);
    console.log(`${path} starts: ${result}`);
  }
} finally {
  server.close();
  server.closeAllConnections();
}
