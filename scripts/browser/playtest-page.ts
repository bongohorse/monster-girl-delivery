import StartGame from '../../src/game/main';
import { installRenderResolutionController } from '../../src/game/RenderResolution';

/** What the page tells the start script before it flies. */
export interface PlaytestStart {
  readonly picture: string;
  readonly renderer: string;
}

export interface PlaytestResult {
  readonly picture: string;
  readonly distance: number;
  readonly errors: ReadonlyArray<string>;
  readonly fps: number;
  readonly frames: number;
  readonly framesOver25Ms: number;
  readonly framesOver50Ms: number;
  readonly longestFrameMs: number;
  readonly scriptMsPerFrame: number;
}

interface FlightProbe {
  directorGodModeEnabled: boolean;
  readonly playerPresentation?: unknown;
  readonly runState: {
    readonly flight: { readonly positionY: number; readonly velocityY: number };
    readonly motion: { readonly distance: number };
  };
}

/** The first frames still upload pictures and compile shaders, so they are not measured. */
const WARM_UP_MS = 2_000;

const parameters = new URLSearchParams(location.search);
const seconds = Number(parameters.get('seconds'));
const seed = Number(parameters.get('seed'));

const errors: string[] = [];
window.addEventListener('error', ({ error, message }) => errors.push(error?.stack ?? message));
window.addEventListener('unhandledrejection', ({ reason }) => errors.push(String(reason)));

// The game asks for one number when it picks a course. A fixed one makes two runs comparable.
Object.defineProperty(crypto, 'getRandomValues', {
  value: (target: Uint32Array): Uint32Array => target.fill(seed),
});

const game = StartGame('game-container', { directorMode: false });
installRenderResolutionController(game, 'game-container');
const getFlight = () => game.scene.getScene('Foundation') as unknown as FlightProbe;

const report = (path: string, body: PlaytestStart | PlaytestResult): Promise<Response> =>
  fetch(path, { body: JSON.stringify(body), method: 'POST' });

/** WebGL drops its picture after the frame, so it has to be read while the frame is still there. */
const takePicture = (): Promise<string> =>
  new Promise((resolve) => {
    game.events.once('postrender', () => resolve(game.canvas.toDataURL()));
  });

const getRenderer = (): string => {
  const { gl } = game.renderer as unknown as { readonly gl?: WebGLRenderingContext };
  const info = gl?.getExtension('WEBGL_debug_renderer_info');
  return info ? String(gl?.getParameter(info.UNMASKED_RENDERER_WEBGL)) : 'unknown';
};

let pressed = false;
const press = (down: boolean): void => {
  if (down === pressed) return;
  pressed = down;
  const { height, left, top, width } = game.canvas.getBoundingClientRect();
  (down ? game.canvas : window).dispatchEvent(
    new MouseEvent(down ? 'mousedown' : 'mouseup', {
      bubbles: true,
      buttons: down ? 1 : 0,
      clientX: left + width * 0.75,
      clientY: top + height * 0.45,
    }),
  );
};

/** Flies in waves over the whole height, through hazards as well, so that a run never ends early. */
const fly = (): Promise<Omit<PlaytestResult, 'errors' | 'picture'>> =>
  new Promise((resolve) => {
    const intervals: number[] = [];
    let frameStart = 0;
    let scriptMs = 0;
    const measureFrom = performance.now() + WARM_UP_MS;
    getFlight().directorGodModeEnabled = true;
    press(true);

    const beforeFrame = (): void => {
      const now = performance.now();
      if (frameStart > measureFrom) intervals.push(now - frameStart);
      frameStart = now;
      const { flight, motion } = getFlight().runState;
      const lane = 170 + 120 * Math.sin(motion.distance / 260);
      press(flight.positionY + flight.velocityY * 0.12 > lane);
    };
    const afterFrame = (): void => {
      const now = performance.now();
      if (intervals.length > 0) scriptMs += now - frameStart;
      if (now < measureFrom + seconds * 1_000 || intervals.length === 0) return;
      game.events.off('prestep', beforeFrame);
      game.events.off('postrender', afterFrame);
      press(false);
      const total = intervals.reduce((sum, interval) => sum + interval, 0);
      resolve({
        distance: getFlight().runState.motion.distance,
        fps: (1_000 * intervals.length) / total,
        frames: intervals.length,
        framesOver25Ms: intervals.filter((interval) => interval > 25).length,
        framesOver50Ms: intervals.filter((interval) => interval > 50).length,
        longestFrameMs: intervals.reduce((longest, interval) => Math.max(longest, interval), 0),
        scriptMsPerFrame: scriptMs / intervals.length,
      });
    };
    game.events.on('prestep', beforeFrame);
    game.events.on('postrender', afterFrame);
  });

while (!getFlight()?.playerPresentation) await new Promise((resolve) => setTimeout(resolve, 50));
const { ok } = await report('/playtest/start', {
  picture: await takePicture(),
  renderer: getRenderer(),
});
if (ok) {
  const measured = await fly();
  await report('/playtest/result', { ...measured, errors, picture: await takePicture() });
}
