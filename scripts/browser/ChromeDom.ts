import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

// The first launch on a fresh CI runner reads Chrome from a cold disk and can take well over 10 s.
const STARTUP_LIMIT_MS = 40_000;
const PAGE_LIMIT_MS = 15_000;

interface BrowserPage {
  url: string;
  /** Browser expression that turns into 'passed' or 'failed' once the page is done. */
  status: string;
  limitMs?: number;
  failureReport?: string;
}

export function chromePath(): string {
  const chrome = process.env.MGD_CHROME_PATH;
  if (!chrome) throw new Error('Set MGD_CHROME_PATH to the installed Chrome/Chromium executable.');
  return chrome;
}

// Use real elapsed time: virtual-time budgets can outrun Phaser's GPU/animation-frame boot.
export async function browserDom(
  chrome: string,
  { url, status, limitMs = PAGE_LIMIT_MS, failureReport }: BrowserPage,
): Promise<{ stdout: string; stderr: string }> {
  const launchedAt = Date.now();
  let phase = 'startup';
  const profile = await mkdtemp(resolve(tmpdir(), 'mgd-package-chrome-'));
  const child = spawn(
    chrome,
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--window-size=1280,720',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );
  let stderr = '';
  child.stderr?.on('data', (bytes: Buffer) => {
    stderr = (stderr + bytes.toString()).slice(-16384);
  });
  let processError: Error | undefined;
  child.once('error', (error) => {
    processError = error;
  });
  const exited = new Promise<void>((done) => child.once('close', () => done()));
  // Backstop for a hung process; it must outlast both limits so their own errors are reported.
  const watchdog = setTimeout(() => child.kill('SIGKILL'), STARTUP_LIMIT_MS + limitMs + 5_000);
  let socket: WebSocket | undefined;
  try {
    let port: number | undefined;
    while (!port) {
      if (processError) throw processError;
      if (child.exitCode !== null || Date.now() - launchedAt > STARTUP_LIMIT_MS)
        throw new Error(`Chrome startup failed: ${stderr}`);
      try {
        const contents = await readFile(resolve(profile, 'DevToolsActivePort'), 'utf8');
        port = Number(contents.split('\n')[0]);
      } catch {
        await new Promise((done) => setTimeout(done, 50));
      }
    }
    phase = 'debugger-connect';
    const version = (await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()) as {
      webSocketDebuggerUrl: string;
    };
    socket = new WebSocket(version.webSocketDebuggerUrl);
    await new Promise<void>((done, reject) => {
      socket?.addEventListener('open', () => done(), { once: true });
      socket?.addEventListener(
        'error',
        () => reject(new Error('Chrome debugger connection failed')),
        { once: true },
      );
    });
    let nextId = 0;
    const pending = new Map<
      number,
      { resolve: (result: Record<string, unknown>) => void; reject: (error: Error) => void }
    >();
    // Chrome DevTools Protocol is an external JSON boundary; narrow only the fields used below.
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data)) as {
        id?: number;
        result?: Record<string, unknown>;
        error?: { message: string };
      };
      if (message.id === undefined) return;
      const waiter = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) waiter?.reject(new Error(message.error.message));
      else waiter?.resolve(message.result ?? {});
    });
    socket.addEventListener('close', () => {
      for (const waiter of pending.values()) waiter.reject(new Error('Chrome debugger closed'));
      pending.clear();
    });
    const command = (
      method: string,
      params: Record<string, unknown> = {},
      sessionId?: string,
    ): Promise<Record<string, unknown>> =>
      new Promise((done, reject) => {
        const id = ++nextId;
        pending.set(id, { resolve: done, reject });
        socket?.send(JSON.stringify({ id, method, params, sessionId }));
      });
    const target = await command('Target.createTarget', { url: 'about:blank' });
    if (typeof target.targetId !== 'string') throw new Error('Chrome target missing');
    const attached = await command('Target.attachToTarget', {
      targetId: target.targetId,
      flatten: true,
    });
    if (typeof attached.sessionId !== 'string') throw new Error('Chrome session missing');
    const sessionId = attached.sessionId;
    await command('Page.enable', {}, sessionId);
    phase = 'navigation';
    await command('Page.navigate', { url }, sessionId);
    phase = 'page-condition';
    const deadline = Date.now() + limitMs;
    let stdout = '';
    while (Date.now() < deadline) {
      const evaluation = await command(
        'Runtime.evaluate',
        {
          expression: `JSON.stringify({status:${status},html:document.documentElement.outerHTML})`,
          returnByValue: true,
        },
        sessionId,
      );
      const result = evaluation.result as { value?: string } | undefined;
      if (typeof result?.value === 'string') {
        const page = JSON.parse(result.value) as { status?: string; html: string };
        stdout = page.html;
        if (page.status === 'passed' || page.status === 'failed') break;
      }
      await new Promise((done) => setTimeout(done, 100));
    }
    return { stdout, stderr };
  } catch (error) {
    const report = JSON.stringify(
      {
        error: String(error),
        phase,
        url,
        elapsedMs: Date.now() - launchedAt,
        exitCode: child.exitCode,
        signalCode: child.signalCode,
        stderr,
      },
      null,
      2,
    );
    console.error(`Chrome failure: ${report}`);
    if (failureReport) await writeFile(failureReport, `${report}\n`);
    throw error;
  } finally {
    socket?.close();
    child.kill('SIGKILL');
    await exited;
    clearTimeout(watchdog);
    await rm(profile, { recursive: true, force: true });
  }
}
