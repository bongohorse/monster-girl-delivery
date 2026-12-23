import type { GameObjects } from 'phaser';
import type { AppServices } from '../../src/core/AppServices';
import type { ViewportService } from '../../src/core/ViewportService';
import { COURIER_VISIBLE_HEIGHT } from '../../src/entities/PrototypePlayerPresentation';
import StartGame from '../../src/game/main';
import {
  installRenderResolutionController,
  type RenderResolutionController,
} from '../../src/game/RenderResolution';
import { installPhaserInputTeardownGuard } from '../../src/input/PhaserInputTeardownGuard';

interface FoundationRuntimeProbe {
  readonly services: AppServices;
  readonly viewportService?: ViewportService;
  readonly playerPresentation?: { readonly image?: GameObjects.Image };
  readonly awaitingStart?: boolean;
  readonly runState?: { readonly motion: { readonly distance: number } };
}

interface SmokeEvidence {
  readonly initialCanvas: string;
  readonly rendererType: number;
  readonly scene: string;
  readonly keyboardInput: boolean;
  readonly pointerInput: boolean;
  readonly lifecycle: boolean;
  readonly portraitResize: string;
  readonly landscapeResize: string;
  readonly teardown: boolean;
  readonly playerWorldSize: boolean;
  readonly tallResize: string;
}

const resultElement = document.getElementById('smoke-result');
const container = document.getElementById('game-container');

if (!(resultElement instanceof HTMLElement) || !(container instanceof HTMLElement)) {
  throw new Error('Browser smoke DOM fixture is incomplete.');
}

const runtimeErrors: string[] = [];

window.addEventListener(
  'error',
  (event) => {
    const target = event.target;
    if (target && target !== window) {
      runtimeErrors.push(`resource error: ${String((target as Element).tagName ?? target)}`);
      return;
    }
    runtimeErrors.push(
      event.error instanceof Error ? (event.error.stack ?? event.error.message) : event.message,
    );
  },
  true,
);

window.addEventListener('unhandledrejection', (event) => {
  runtimeErrors.push(
    event.reason instanceof Error
      ? (event.reason.stack ?? event.reason.message)
      : String(event.reason),
  );
});

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

const delay = (milliseconds: number): Promise<void> =>
  new Promise((resolve) => window.setTimeout(resolve, milliseconds));

let lastWait:
  | { condition: string; timeoutMs: number; elapsedMs: number; polls: number; completed: boolean }
  | undefined;

const waitFor = async (
  predicate: () => boolean,
  message: string,
  timeoutMilliseconds = 5_000,
): Promise<void> => {
  const startedAt = performance.now();
  lastWait = {
    condition: message,
    timeoutMs: timeoutMilliseconds,
    elapsedMs: 0,
    polls: 0,
    completed: false,
  };
  while (!predicate()) {
    lastWait.elapsedMs = performance.now() - startedAt;
    lastWait.polls++;
    if (performance.now() - startedAt > timeoutMilliseconds) {
      throw new Error(message);
    }
    await delay(16);
  }
  lastWait.elapsedMs = performance.now() - startedAt;
  lastWait.completed = true;
};

const dispatchSpace = (type: 'keydown' | 'keyup'): void => {
  const event = new KeyboardEvent(type, {
    bubbles: true,
    cancelable: true,
    code: 'Space',
    key: ' ',
  });
  Object.defineProperty(event, 'keyCode', { configurable: true, value: 32 });
  Object.defineProperty(event, 'which', { configurable: true, value: 32 });
  window.dispatchEvent(event);
};

const readFoundation = (game: ReturnType<typeof StartGame>): FoundationRuntimeProbe =>
  game.scene.getScene('Foundation') as unknown as FoundationRuntimeProbe;

const readViewport = (probe: FoundationRuntimeProbe) => {
  const viewportService = probe.viewportService;
  if (!viewportService) {
    throw new Error('Foundation viewport service was not created.');
  }
  return viewportService.getSnapshot();
};

// Inspect the real Phaser image after Foundation has applied its world projection.
const assertPlayerWorldSize = (probe: FoundationRuntimeProbe): void => {
  const image = probe.playerPresentation?.image;
  assert(image, 'Loaded player artwork was not created.');
  const viewport = readViewport(probe);
  const safeHeight = viewport.height - viewport.safeArea.top - viewport.safeArea.bottom;
  const projectionScale = Math.min(1, safeHeight / 390);
  assert(Math.abs(image.scaleX - image.scaleY) < 1e-9, 'Player artwork aspect ratio changed.');
  assert(
    image.displayHeight <= COURIER_VISIBLE_HEIGHT * 1.25 * projectionScale + 1e-6,
    'Player artwork grew independently of its logical world projection.',
  );
  assert(
    image.displayHeight >= COURIER_VISIBLE_HEIGHT * projectionScale,
    'Player artwork became too small to read during a run.',
  );
};

let controller: RenderResolutionController | undefined;
let game: ReturnType<typeof StartGame> | undefined;

// Failure-only observations; never change scene state, loader timing or the wait predicate.
const failureDiagnostic = () => {
  try {
    return {
      lastWait,
      navigation: {
        url: location.href,
        readyState: document.readyState,
        visibility: document.visibilityState,
      },
      clocks: { performanceMs: performance.now(), dateMs: Date.now() },
      game: game && {
        booted: game.isBooted,
        running: game.isRunning,
        rendererType: game.renderer?.type,
      },
      loop: game?.loop && { running: game.loop.running, frame: game.loop.frame },
      scenes: game?.scene?.getScenes(false).map((scene) => ({
        key: scene.sys.settings.key,
        status: scene.sys.settings.status,
        active: scene.sys.isActive(),
        loader: scene.load && {
          state: scene.load.state,
          progress: scene.load.progress,
          total: scene.load.totalToLoad,
          complete: scene.load.totalComplete,
          failed: scene.load.totalFailed,
          pending: scene.load.list?.size,
          inflight: scene.load.inflight?.size,
          processing: scene.load.queue?.size,
        },
      })),
      backgroundTexture: game?.textures?.exists('background'),
      resources: performance
        .getEntriesByType('resource')
        .slice(-20)
        .map((entry) => ({ name: entry.name, durationMs: entry.duration })),
    };
  } catch (error) {
    return { lastWait, diagnosticError: String(error) };
  }
};

const run = async (): Promise<SmokeEvidence> => {
  game = StartGame('game-container', { directorMode: false, renderScaleCap: 1 });
  controller = installRenderResolutionController(game, 'game-container', 1);
  installPhaserInputTeardownGuard(game);

  await waitFor(
    () => game?.scene.isActive('Foundation') === true,
    'Foundation did not become active through Boot -> Preloader.',
  );

  const canvas = game.canvas;
  assert(canvas instanceof HTMLCanvasElement, 'Phaser did not create an HTML canvas.');
  assert(canvas.isConnected, 'Phaser canvas is not connected to the browser DOM.');
  assert(container.querySelectorAll('canvas').length === 1, 'Expected exactly one Phaser canvas.');
  assert(canvas.width > 0 && canvas.height > 0, 'Phaser canvas backing size must be positive.');
  assert(game.renderer.type > 0, 'Phaser did not initialize a concrete renderer.');
  assert(game.textures.exists('background'), 'Boot/Preloader browser asset path did not load.');

  await waitFor(
    () => canvas.dataset.mgdLogicalSize === '640x360',
    'Render-resolution metadata did not publish the initial 640x360 logical viewport.',
  );

  const foundation = readFoundation(game);
  const initialViewport = readViewport(foundation);
  assert(
    initialViewport.orientation === 'landscape',
    'Initial Foundation viewport is not landscape.',
  );

  assertPlayerWorldSize(foundation);
  assert(document.fonts.check('16px "MGD Pixel"'), 'The bundled game font did not load.');
  assert(foundation.awaitingStart === true, 'The game did not open on its title.');
  assert(foundation.runState?.motion.distance === 0, 'The run started behind the title.');

  dispatchSpace('keydown');
  await waitFor(
    () => foundation.services.input.getSnapshot().spaceHeld,
    'Real browser keydown did not reach PhaserInputAdapter/InputService.',
  );
  const keyboardInput = foundation.services.input.getSnapshot().thrustHeld;
  await waitFor(
    () => (foundation.runState?.motion.distance ?? 0) > 0,
    'The first press did not start the run from the title.',
  );

  window.dispatchEvent(new Event('pagehide'));
  await waitFor(
    () => foundation.services.lifecycle.getSnapshot().pauseReasons.includes('suspended'),
    'Browser pagehide did not reach PhaserLifecycleAdapter.',
  );
  assert(
    !foundation.services.input.getSnapshot().thrustHeld,
    'Lifecycle pause did not release held browser input.',
  );

  window.dispatchEvent(new Event('pageshow'));
  await waitFor(
    () => !foundation.services.lifecycle.getSnapshot().pauseReasons.includes('suspended'),
    'Browser pageshow did not release the suspended lifecycle reason.',
  );
  dispatchSpace('keyup');
  assert(
    foundation.services.lifecycle.isPausedBy('user'),
    'Returning to a running game skipped the pause screen.',
  );

  const rect = canvas.getBoundingClientRect();
  canvas.dispatchEvent(
    new MouseEvent('mousedown', {
      bubbles: true,
      button: 0,
      buttons: 1,
      clientX: rect.left + rect.width / 2,
      clientY: rect.top + rect.height / 2,
    }),
  );
  await waitFor(
    () => foundation.services.input.getSnapshot().pointerHeld,
    'Real browser mousedown did not reach PhaserInputAdapter/InputService.',
  );
  const pointerInput = foundation.services.input.getSnapshot().thrustHeld;
  await waitFor(
    () => !foundation.services.lifecycle.isPaused(),
    'A press on the pause screen did not resume the run.',
  );

  window.dispatchEvent(
    new MouseEvent('mouseup', {
      bubbles: true,
      button: 0,
      buttons: 0,
      clientX: rect.left + rect.width / 2,
      clientY: rect.top + rect.height / 2,
    }),
  );
  await waitFor(
    () => !foundation.services.input.getSnapshot().pointerHeld,
    'Real browser mouseup did not release InputService pointer state.',
  );

  container.style.width = '360px';
  container.style.height = '640px';
  window.dispatchEvent(new Event('resize'));
  await waitFor(
    () =>
      controller?.getSnapshot().logicalWidth === 360 &&
      controller.getSnapshot().logicalHeight === 640 &&
      readViewport(foundation).orientation === 'portrait',
    'Browser resize/Phaser resize did not reconcile the 360x640 portrait viewport.',
  );
  const portraitResize = canvas.dataset.mgdLogicalSize ?? '';
  assertPlayerWorldSize(foundation);

  container.style.width = '800px';
  container.style.height = '450px';
  window.dispatchEvent(new Event('resize'));
  await waitFor(
    () =>
      controller?.getSnapshot().logicalWidth === 800 &&
      controller.getSnapshot().logicalHeight === 450 &&
      readViewport(foundation).orientation === 'landscape',
    'Browser resize/Phaser resize did not reconcile the 800x450 landscape viewport.',
  );
  const landscapeResize = canvas.dataset.mgdLogicalSize ?? '';
  assertPlayerWorldSize(foundation);

  container.style.height = '900px';
  window.dispatchEvent(new Event('resize'));
  await waitFor(
    () =>
      controller?.getSnapshot().logicalHeight === 900 && readViewport(foundation).height === 900,
    'Live tall resize did not reach Foundation.',
  );
  assertPlayerWorldSize(foundation);
  const tallResize = canvas.dataset.mgdLogicalSize ?? '';

  assert(game.scene.isActive('Foundation'), 'Foundation stopped after browser resize.');
  assert(runtimeErrors.length === 0, `Browser runtime errors: ${runtimeErrors.join(' | ')}`);
  const rendererType = game.renderer.type;

  game.destroy(true);
  await waitFor(
    () => container.querySelector('canvas') === null,
    'Game.destroy(true) did not remove the Phaser canvas.',
  );

  assert(runtimeErrors.length === 0, `Browser teardown errors: ${runtimeErrors.join(' | ')}`);

  return {
    initialCanvas: '640x360',
    rendererType,
    scene: 'Foundation',
    keyboardInput,
    pointerInput,
    lifecycle: true,
    portraitResize,
    landscapeResize,
    teardown: true,
    playerWorldSize: true,
    tallResize,
  };
};

void run()
  .then((evidence) => {
    document.body.dataset.smokeStatus = 'passed';
    resultElement.textContent = JSON.stringify(evidence);
  })
  .catch((error: unknown) => {
    const message = error instanceof Error ? (error.stack ?? error.message) : String(error);
    document.body.dataset.smokeStatus = 'failed';
    resultElement.textContent = JSON.stringify({
      error: message,
      runtimeErrors,
      diagnostic: failureDiagnostic(),
    });
  })
  .finally(() => {
    controller?.destroy();
  });
