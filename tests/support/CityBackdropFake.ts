import { vi } from 'vitest';
import type { CityBackdropPresentation } from '../../src/entities/CityBackdropPresentation';

/** Records how a scene drives the scenery without needing Phaser display objects. */
export const createCityBackdropFake = () =>
  ({
    destroy: vi.fn<CityBackdropPresentation['destroy']>(),
    finish: vi.fn<CityBackdropPresentation['finish']>(),
    isWaterAt: vi.fn<CityBackdropPresentation['isWaterAt']>(() => false),
    openGate: vi.fn<CityBackdropPresentation['openGate']>(),
    render: vi.fn<CityBackdropPresentation['render']>(),
    startIn: vi.fn<CityBackdropPresentation['startIn']>(),
    waterRange: [0, 0],
  }) satisfies Record<keyof CityBackdropPresentation, unknown>;
