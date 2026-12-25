import { vi } from 'vitest';
import type { RunShowcase } from '../../src/game/RunShowcase';

type ShowcaseMethod = Exclude<keyof RunShowcase, symbol>;

/** Records how a scene drives the player-facing layer without needing Phaser display objects. */
export const createRunShowcaseFake = () =>
  ({
    beginRun: vi.fn<RunShowcase['beginRun']>(),
    destroy: vi.fn<RunShowcase['destroy']>(),
    endRun: vi.fn<RunShowcase['endRun']>(),
    saveRecord: vi.fn<RunShowcase['saveRecord']>(),
    layout: vi.fn<RunShowcase['layout']>(),
    setKeptPlace: vi.fn<RunShowcase['setKeptPlace']>(),
    setPaused: vi.fn<RunShowcase['setPaused']>(),
    countIn: vi.fn<RunShowcase['countIn']>(),
    showResult: vi.fn<RunShowcase['showResult']>(),
    showTitle: vi.fn<RunShowcase['showTitle']>(),
    update: vi.fn<RunShowcase['update']>(),
  }) satisfies Record<ShowcaseMethod, unknown>;
