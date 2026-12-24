import { vi } from 'vitest';
import type { CityBackdropPresentation } from '../../src/entities/CityBackdropPresentation';

/** Records how a scene drives the scenery without needing Phaser display objects. */
export const createCityBackdropFake = () =>
  ({
    destroy: vi.fn<CityBackdropPresentation['destroy']>(),
    finish: vi.fn<CityBackdropPresentation['finish']>(),
    isWaterAt: vi.fn<CityBackdropPresentation['isWaterAt']>(() => false),
    render: vi.fn<CityBackdropPresentation['render']>(),
    startNextRun: vi.fn<CityBackdropPresentation['startNextRun']>(),
  }) satisfies Record<keyof CityBackdropPresentation, unknown>;
