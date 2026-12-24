import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { createServer as createVite } from 'vite';
import { browserDom, chromePath } from './ChromeDom.ts';

const reports = resolve('reports/browser-runtime-smoke');
await mkdir(reports, { recursive: true });
const chrome = chromePath();
const vite = await createVite({
  configFile: resolve('vite/config.dev.mjs'),
  server: { middlewareMode: true, hmr: false, ws: false },
});
const server = createServer(vite.middlewares);

async function visit(name: string, path: string, status: string): Promise<string> {
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing HTTP port');
  const { stdout, stderr } = await browserDom(chrome, {
    url: `http://127.0.0.1:${address.port}${path}`,
    status,
    limitMs: 60_000,
    failureReport: resolve(reports, `${name}-chrome-failure.json`),
  });
  await writeFile(resolve(reports, `${name}-dom.html`), stdout);
  await writeFile(resolve(reports, `${name}-chrome.log`), stderr);
  return stdout;
}
function requireAll(name: string, dom: string, expected: string[]): void {
  const missing = expected.filter((text) => !dom.includes(text));
  if (missing.length === 0) return;
  const result = dom.match(/<pre id="smoke-result">([^<]*)<\/pre>/)?.[1];
  throw new Error(`${name} is missing ${missing.join(', ')}; see ${reports}\n${result ?? ''}`);
}

try {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));

  // The development start page also boots the Director tools, which the production package leaves out.
  const boot = await visit(
    'boot',
    '/',
    "document.documentElement.dataset.mgdBootReady === 'true' ? 'passed' : undefined",
  );
  requireAll('The start page', boot, [
    '<canvas',
    'data-mgd-logical-size=',
    'data-mgd-backing-size=',
    'data-mgd-boot-phase="ready"',
  ]);
  if (boot.includes('<div id="mgd-boot-screen"'))
    throw new Error('The boot screen stayed after the first complete frame.');

  const runtime = await visit(
    'runtime',
    '/tests/browser/runtime-smoke.html',
    'document.body?.dataset.smokeStatus',
  );
  requireAll('The runtime check', runtime, [
    'data-smoke-status="passed"',
    '"scene":"Foundation"',
    '"keyboardInput":true',
    '"pointerInput":true',
    '"lifecycle":true',
    '"portraitResize":"360x640"',
    '"landscapeResize":"800x450"',
    '"teardown":true',
  ]);
  console.log('Browser runtime passed: boot, input, pause, resize and teardown.');
} finally {
  server.close();
  await vite.close();
}
