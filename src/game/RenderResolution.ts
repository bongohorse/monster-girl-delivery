import type { Game } from 'phaser';
import { resolveStageSize } from './Stage';

/** Sharp drawings on phone panels; beyond this the extra pixels cost more than they show. */
const RENDER_SCALE_CAP = 2.5;
const MIN_RENDER_SCALE = 1;

export interface RenderResolutionSnapshot {
  readonly logicalWidth: number;
  readonly logicalHeight: number;
  readonly backingWidth: number;
  readonly backingHeight: number;
  readonly devicePixelRatio: number;
  readonly renderScale: number;
}

const finitePositive = (value: number, fallback: number): number =>
  Number.isFinite(value) && value > 0 ? value : fallback;

export const createRenderResolutionSnapshot = (
  logicalWidth: number,
  logicalHeight: number,
  devicePixelRatio: number,
): Readonly<RenderResolutionSnapshot> => {
  const width = Math.max(1, Math.round(finitePositive(logicalWidth, 1)));
  const height = Math.max(1, Math.round(finitePositive(logicalHeight, 1)));
  const safeDevicePixelRatio = finitePositive(devicePixelRatio, MIN_RENDER_SCALE);
  const renderScale = Math.min(Math.max(MIN_RENDER_SCALE, safeDevicePixelRatio), RENDER_SCALE_CAP);

  return Object.freeze({
    logicalWidth: width,
    logicalHeight: height,
    backingWidth: Math.max(1, Math.round(width * renderScale)),
    backingHeight: Math.max(1, Math.round(height * renderScale)),
    devicePixelRatio: safeDevicePixelRatio,
    renderScale,
  });
};

/** Logical stage behind the current backing buffer; `renderScale` is the camera zoom that fills it. */
export const getLogicalViewportFromBacking = (
  backingWidth: number,
  backingHeight: number,
  scaleZoom: number,
): Readonly<{ cssScale: number; height: number; renderScale: number; width: number }> => {
  const stage = resolveStageSize(backingWidth * scaleZoom, backingHeight * scaleZoom);
  return Object.freeze({ ...stage, renderScale: stage.cssScale / scaleZoom });
};

export const measureRenderResolution = (parent: string): Readonly<RenderResolutionSnapshot> => {
  const bounds = document.getElementById(parent)?.getBoundingClientRect();
  return createRenderResolutionSnapshot(
    bounds?.width || window.innerWidth,
    bounds?.height || window.innerHeight,
    window.devicePixelRatio,
  );
};

const writeRenderResolutionMetadata = (
  canvas: HTMLCanvasElement,
  snapshot: Readonly<RenderResolutionSnapshot>,
): void => {
  canvas.dataset.mgdLogicalSize = `${snapshot.logicalWidth}x${snapshot.logicalHeight}`;
  canvas.dataset.mgdBackingSize = `${snapshot.backingWidth}x${snapshot.backingHeight}`;
  canvas.dataset.mgdDevicePixelRatio = snapshot.devicePixelRatio.toFixed(2);
  canvas.dataset.mgdRenderScale = snapshot.renderScale.toFixed(2);
};

const materiallyChanged = (
  previous: Readonly<RenderResolutionSnapshot>,
  next: Readonly<RenderResolutionSnapshot>,
): boolean =>
  previous.backingWidth !== next.backingWidth ||
  previous.backingHeight !== next.backingHeight ||
  previous.renderScale !== next.renderScale;

/**
 * Keeps Phaser's backing buffer in physical-ish pixels while gameplay stays in logical stage units.
 * The backing scale is presentation-only and must never feed simulation or generation state.
 */
export const installRenderResolutionController = (game: Game, parent: string): void => {
  let snapshot = measureRenderResolution(parent);
  let dprMediaQuery: MediaQueryList | undefined;

  const sync = (): void => {
    const previous = snapshot;
    snapshot = measureRenderResolution(parent);
    if (materiallyChanged(previous, snapshot)) {
      game.scale.zoom = 1 / snapshot.renderScale;
      // Phaser writes the CSS size only while it differs from the buffer, so at a ratio of 1 the
      // size of the ratio before would stay.
      game.canvas.style.width = '';
      game.canvas.style.height = '';
      game.scale.resize(snapshot.backingWidth, snapshot.backingHeight);
    }
    writeRenderResolutionMetadata(game.canvas, snapshot);
  };

  const handleDprChange = (): void => {
    sync();
    armDprWatcher();
  };

  const armDprWatcher = (): void => {
    dprMediaQuery?.removeEventListener('change', handleDprChange);
    dprMediaQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    dprMediaQuery.addEventListener('change', handleDprChange);
  };

  const parentElement = document.getElementById(parent);
  if (parentElement) new ResizeObserver(sync).observe(parentElement);
  window.addEventListener('resize', sync);
  window.visualViewport?.addEventListener('resize', sync);
  armDprWatcher();
  writeRenderResolutionMetadata(game.canvas, snapshot);
};
