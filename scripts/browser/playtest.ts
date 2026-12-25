/**
 * Flies the real game on the graphics card and reports renderer, frame rate and pictures.
 *
 *   MGD_GPU_BROWSER=<chrome-headless-shell> bun scripts/browser/playtest.ts
 *     [--seconds 60] [--out reports/playtest] [--cpu]
 *
 * It stops when the browser does not draw on an NVIDIA card. `--cpu` uses SwiftShader on purpose.
 * The course is always the same one, so two versions can be compared.
 */
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { resolve } from 'node:path';
import { json } from 'node:stream/consumers';
import { parseArgs } from 'node:util';
import sharp from 'sharp';
import { createServer as createVite } from 'vite';
import type { PlaytestResult, PlaytestStart } from './playtest-page.ts';

const { values: options } = parseArgs({
  options: {
    cpu: { default: false, type: 'boolean' },
    out: { default: 'reports/playtest', type: 'string' },
    seconds: { default: '60', type: 'string' },
  },
});
const seconds = Number(options.seconds);
if (!(seconds > 0)) throw new Error('--seconds needs a number above 0.');
const browser = process.env.MGD_GPU_BROWSER;
if (!browser) throw new Error('Set MGD_GPU_BROWSER to the chrome-headless-shell executable.');

const START_LIMIT_MS = 90_000;
/** Bits per pixel. One flat color has 0, the title screen of the game more than 6. */
const EMPTY_PICTURE_ENTROPY = 2;
const PAGE = `<!doctype html>
<html lang="en">
<head><base href="/" /><meta charset="UTF-8" /><link rel="stylesheet" href="/style.css" /></head>
<body>
  <div id="app">
    <div id="game-container"></div>
    <div id="safe-area-probe" aria-hidden="true"></div>
  </div>
  <script type="module" src="/scripts/browser/playtest-page.ts"></script>
</body>
</html>`;
const DRAW_WITH = options.cpu
  ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
  : ['--use-angle=gl-egl', '--ignore-gpu-blocklist'];

const STOP_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;

/** Worth a second start of the browser. */
class DrawingError extends Error {}

const out = resolve(options.out);
await mkdir(out, { recursive: true });
// A run that fails must not leave the result of an earlier one behind.
for (const name of ['start.png', 'end.png', 'result.json'])
  await rm(resolve(out, name), { force: true });

const savePicture = async (name: string, picture: string): Promise<void> => {
  const bytes = Buffer.from(picture.slice(picture.indexOf(',') + 1), 'base64');
  await writeFile(resolve(out, name), bytes);
  if ((await sharp(bytes).stats()).entropy < EMPTY_PICTURE_ENTROPY)
    throw new DrawingError(`${name} is empty.`);
};

let receive: (request: IncomingMessage, response: ServerResponse) => void = () => {};
const vite = await createVite({
  configFile: resolve('vite/config.dev.mjs'),
  logLevel: 'error',
  server: { hmr: false, middlewareMode: true, ws: false },
});
const server = createServer((request, response) => {
  if (request.url?.startsWith('/playtest?')) response.end(PAGE);
  else if (request.url?.startsWith('/playtest/')) receive(request, response);
  else vite.middlewares(request, response);
});

const play = async (url: string): Promise<PlaytestResult> => {
  const profile = await mkdtemp(resolve(out, 'browser-'));
  const child = spawn(
    browser,
    [
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--mute-audio',
      '--autoplay-policy=no-user-gesture-required',
      '--use-gl=angle',
      ...DRAW_WITH,
      '--window-size=844,390',
      '--force-device-scale-factor=3',
      `--user-data-dir=${profile}`,
      url,
    ],
    {
      // Mesa reaches the card through this driver under WSL.
      env: options.cpu ? process.env : { ...process.env, GALLIUM_DRIVER: 'd3d12' },
      stdio: 'ignore',
    },
  );
  const closed = new Promise<void>((done) => child.once('close', () => done()));
  const stop = (): void => {
    child.kill('SIGKILL');
  };
  // `timeout` signals twice, and the second one must not end the clean-up.
  for (const signal of STOP_SIGNALS) process.on(signal, stop);
  let limit: ReturnType<typeof setTimeout> | undefined;
  try {
    return await new Promise<PlaytestResult>((finish, fail) => {
      const allow = (milliseconds: number, what: string): void => {
        clearTimeout(limit);
        // Browser and server keep the script alive; the limit alone must not.
        limit = setTimeout(() => fail(new Error(`${what} took too long.`)), milliseconds).unref();
      };
      child.once('error', fail);
      child.once('close', () => fail(new Error('The browser closed before the run was over.')));
      allow(START_LIMIT_MS, 'Starting the game');

      const start = async ({ picture, renderer }: PlaytestStart): Promise<void> => {
        console.log(`Renderer: ${renderer}`);
        if (!options.cpu && !renderer.includes('NVIDIA'))
          throw new DrawingError(
            `The browser draws on "${renderer}", not on an NVIDIA card. Pass --cpu to use SwiftShader on purpose.`,
          );
        await savePicture('start.png', picture);
        allow(seconds * 1_000 + START_LIMIT_MS, 'The run');
      };
      receive = (request, response) => {
        const handle = async (): Promise<void> => {
          const body = await json(request);
          if (request.url === '/playtest/error') throw new Error(`The game failed: ${body}`);
          if (request.url === '/playtest/start') await start(body as PlaytestStart);
          else finish(body as PlaytestResult);
          response.end();
        };
        handle().catch(fail);
      };
    });
  } finally {
    clearTimeout(limit);
    stop();
    await closed;
    await rm(profile, { force: true, recursive: true });
    for (const signal of STOP_SIGNALS) process.off(signal, stop);
  }
};

try {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Missing HTTP port');
  const url = `http://127.0.0.1:${address.port}/playtest?seconds=${seconds}`;
  const { picture, ...result } = await play(url).catch((error: unknown) => {
    if (!(error instanceof DrawingError)) throw error;
    console.warn(`${error.message} Starting the browser once more.`);
    return play(url);
  });
  await writeFile(resolve(out, 'result.json'), `${JSON.stringify(result, null, 2)}\n`);
  console.log(result);
  await savePicture('end.png', picture);
  console.log(`Pictures: ${resolve(out, 'start.png')} and ${resolve(out, 'end.png')}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  server.closeAllConnections();
  server.close();
  await vite.close();
}
