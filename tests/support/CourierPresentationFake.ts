import { vi } from 'vitest';
import type { PrototypePlayerPresentation } from '../../src/entities/PrototypePlayerPresentation';

type CourierMethod = Exclude<keyof PrototypePlayerPresentation, symbol>;

/** Records how a scene drives the drawn courier without needing Phaser display objects. */
export const createCourierPresentationFake = () =>
  ({
    animate: vi.fn<PrototypePlayerPresentation['animate']>(),
    animateHit: vi.fn<PrototypePlayerPresentation['animateHit']>(),
    destroy: vi.fn<PrototypePlayerPresentation['destroy']>(),
    getFigure: vi.fn<PrototypePlayerPresentation['getFigure']>(),
    getStepCount: vi.fn<PrototypePlayerPresentation['getStepCount']>(() => 0),
    isGrounded: vi.fn<PrototypePlayerPresentation['isGrounded']>(() => false),
    reset: vi.fn<PrototypePlayerPresentation['reset']>(),
    setGuarded: vi.fn<PrototypePlayerPresentation['setGuarded']>(),
    setPosition: vi.fn<PrototypePlayerPresentation['setPosition']>(),
    setRotation: vi.fn<PrototypePlayerPresentation['setRotation']>(),
  }) satisfies Record<CourierMethod, unknown>;
