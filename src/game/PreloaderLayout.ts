const HERO_HEIGHT = 400;
const LOGO_WIDTH = 440;
const BAR_WIDTH = 340;
const BAR_HEIGHT = 20;
const BAR_PADDING = 4;
const MIN_VISIBLE_PROGRESS_WIDTH = 6;

export interface PreloaderElementLayout {
  readonly height: number;
  readonly width: number;
  readonly x: number;
  readonly y: number;
}

export interface PreloaderLayout {
  readonly fill: PreloaderElementLayout;
  readonly frame: PreloaderElementLayout;
  readonly hero: Readonly<{ height: number; x: number; y: number }>;
  readonly logo: Readonly<{ width: number; x: number; y: number }>;
  readonly progress: number;
}

/** Courier on the left, logo and progress beside her, centered on any stage. */
export const createPreloaderLayout = (
  stageWidth: number,
  stageHeight: number,
  loadProgress: number,
): PreloaderLayout => {
  const progress = Number.isFinite(loadProgress) ? Math.max(0, Math.min(1, loadProgress)) : 0;
  const centerX = stageWidth / 2;
  const centerY = stageHeight / 2;
  const logoX = centerX + 170;
  const barY = centerY + 124;
  const barWidth = BAR_WIDTH - BAR_PADDING * 2;
  return {
    fill: {
      height: BAR_HEIGHT - BAR_PADDING * 2,
      width: Math.max(MIN_VISIBLE_PROGRESS_WIDTH, barWidth * progress),
      x: logoX - barWidth / 2,
      y: barY,
    },
    frame: { height: BAR_HEIGHT, width: BAR_WIDTH, x: logoX, y: barY },
    hero: { height: HERO_HEIGHT, x: centerX - 270, y: centerY },
    logo: { width: LOGO_WIDTH, x: logoX, y: centerY - 24 },
    progress,
  };
};
