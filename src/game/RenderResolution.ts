import type { Game } from 'phaser';
import { resolveStageSize } from './Stage';

/** Sharp drawings on phone panels; beyond this the extra pixels cost more than they show. */
const DEFAULT_RENDER_SCALE_CAP = 2.5;
const MIN_RENDER_SCALE = 1;

export interface RenderResolutionSnapshot {
  readonly logicalWidth: number;
  readonly logicalHeight: number;
  readonly backingWidth: number;
  readonly backingHeight: number;
  readonly devicePixelRatio: number;
  readonly renderScale: number;
}

export interface RenderResolutionController {
  readonly getSnapshot: () => Readonly<RenderResolutionSnapshot>;
  readonly sync: () => void;
  readonly destroy: () => void;
}

const finitePositive = (value: number, fallback: number): number =>
  Number.isFinite(value) && value > 0 ? value : fallback;

export const createRenderResolutionSnapshot = (
  logicalWidth: number,
  logicalHeight: number,
  devicePixelRatio: number,
  renderScaleCap = DEFAULT_RENDER_SCALE_CAP,
): Readonly<RenderResolutionSnapshot> => {
  const width = Math.max(1, Math.round(finitePositive(logicalWidth, 1)));
  const height = Math.max(1, Math.round(finitePositive(logicalHeight, 1)));
  const safeDevicePixelRatio = finitePositive(devicePixelRatio, MIN_RENDER_SCALE);
  const renderScale = Math.min(Math.max(MIN_RENDER_SCALE, safeDevicePixelRatio), renderScaleCap);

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

export const measureRenderResolution = (
  parent: string,
  renderScaleCap?: number,
): Readonly<RenderResolutionSnapshot> => {
  const bounds = document.getElementById(parent)?.getBoundingClientRect();
  return createRenderResolutionSnapshot(
    bounds?.width || window.innerWidth,
    bounds?.height || window.innerHeight,
    window.devicePixelRatio,
    renderScaleCap,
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
export const installRenderResolutionController = (
  game: Game,
  parent: string,
  renderScaleCap?: number,
): RenderResolutionController => {
  let snapshot = measureRenderResolution(parent, renderScaleCap);
  let destroyed = false;
  let dprMediaQuery: MediaQueryList | undefined;

  const sync = (): void => {
    if (destroyed) return;
    const next = measureRenderResolution(parent, renderScaleCap);

    if (materiallyChanged(snapshot, next)) {
      game.scale.zoom = 1 / next.renderScale;
      snapshot = next;
      game.scale.resize(next.backingWidth, next.backingHeight);
    } else {
      snapshot = next;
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

  const resizeObserver = new ResizeObserver(sync);
  const parentElement = document.getElementById(parent);
  if (parentElement) resizeObserver.observe(parentElement);
  window.addEventListener('resize', sync);
  window.visualViewport?.addEventListener('resize', sync);
  armDprWatcher();
  writeRenderResolutionMetadata(game.canvas, snapshot);

  const destroy = (): void => {
    if (destroyed) return;
    destroyed = true;
    resizeObserver.disconnect();
    window.removeEventListener('resize', sync);
    window.visualViewport?.removeEventListener('resize', sync);
    dprMediaQuery?.removeEventListener('change', handleDprChange);
    game.events.off('destroy', destroy);
  };

  game.events.once('destroy', destroy);

  return {
    getSnapshot: () => snapshot,
    sync,
    destroy,
  };
};
