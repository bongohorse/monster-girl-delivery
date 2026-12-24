import type { Scene } from 'phaser';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AudioService } from '../../src/audio/AudioService';
import { ViewportService } from '../../src/core/ViewportService';
import { RunEffects } from '../../src/entities/RunEffects';
import { RunShowcase, type RunShowcaseFrame } from '../../src/game/RunShowcase';
import { createFirstDeliveryRoute } from '../../src/generation/FirstDeliveryRoute';
import { SaveManager } from '../../src/persistence/SaveManager';
import { createPrototypeRunResultSnapshot } from '../../src/systems/PrototypeRunResult';
import type { PrototypeRunState } from '../../src/systems/PrototypeRunSimulation';
import { RunHud } from '../../src/ui/RunHud';
import { ResultPanel } from '../../src/ui/RunPanels';

vi.mock('../../src/entities/RunEffects');
vi.mock('../../src/ui/RunHud');
vi.mock('../../src/ui/RunPanels');

const BOUNDS = { ceilingY: 28, floorY: 362 };

const createFrame = (overrides: Partial<RunShowcaseFrame> = {}): RunShowcaseFrame => ({
  courierScale: 1,
  courierX: 200,
  courierY: 195,
  deliveryRoute: createFirstDeliveryRoute(BOUNDS),
  runState: {
    phase: 'running',
    motion: { distance: 500 },
    flight: { positionY: 195, velocityY: 0 },
  } satisfies PrototypeRunState,
  scrollSpeed: 350,
  thrustHeld: false,
  tierIndex: 0,
  warningCount: 0,
  ...overrides,
});

const createShowcase = () => {
  const audio = {
    play: vi.fn(),
    setMood: vi.fn(),
    setMuted: vi.fn(),
    setThrust: vi.fn(),
    update: vi.fn(),
  };
  const save = new SaveManager(null);
  const showcase = new RunShowcase(
    {} as Scene,
    { audio: audio as unknown as AudioService, save },
    vi.fn(),
  );
  showcase.layout(new ViewportService(844, 390).getSnapshot(), 1);
  return { audio, save, showcase };
};

const latest = <T>(type: new (...args: never[]) => T): T => {
  const instance = vi.mocked(type).mock.instances.slice(-1)[0];
  if (!instance) throw new Error('Expected the showcase to create this part.');
  return instance as T;
};

beforeEach(() => vi.clearAllMocks());

describe('RunShowcase', () => {
  it('announces the speed-up when the run gets faster, not when the tier is reached', () => {
    const { audio, showcase } = createShowcase();
    const effects = latest(RunEffects);
    showcase.beginRun(false);
    showcase.update(createFrame());
    showcase.update(createFrame({ tierIndex: 1 }));
    expect(effects.speedUp).not.toHaveBeenCalled();
    expect(audio.play).not.toHaveBeenCalledWith('speed-up');

    showcase.update(createFrame({ scrollSpeed: 392, tierIndex: 1 }));
    showcase.update(createFrame({ scrollSpeed: 392, tierIndex: 1 }));
    expect(effects.speedUp).toHaveBeenCalledOnce();
    expect(audio.setMood).toHaveBeenLastCalledWith('run', 1);

    // A retry drops back to the first tier and must be able to announce it again.
    showcase.beginRun(false);
    showcase.update(createFrame());
    expect(effects.speedUp).toHaveBeenCalledOnce();
    showcase.update(createFrame({ scrollSpeed: 392, tierIndex: 1 }));
    expect(effects.speedUp).toHaveBeenCalledTimes(2);
  });

  it('points the HUD at the customer who is really waiting after a missed handoff', () => {
    const { showcase } = createShowcase();
    const deliveryRoute = createFirstDeliveryRoute(BOUNDS, 1);
    showcase.beginRun(false);
    showcase.update(
      createFrame({
        deliveryRoute,
        runState: {
          ...createFrame().runState,
          delivery: { completedCount: 0, phase: 'carrying', routeId: deliveryRoute.id },
        },
      }),
    );
    expect(latest(RunHud).update).toHaveBeenLastCalledWith(
      expect.objectContaining({ carrying: true, customerIndex: 1, deliveries: 0 }),
    );
  });

  it('stores and announces a record only for runs that count', () => {
    const { audio, save, showcase } = createShowcase();
    const result = createPrototypeRunResultSnapshot(8_000);
    showcase.beginRun(false);
    showcase.endRun(result, 200, 195, false);
    showcase.showResult(result, 0, true);
    expect(save.getSnapshot().bestDistance).toBe(0);
    expect(audio.play).not.toHaveBeenCalledWith('record');

    showcase.beginRun(false);
    showcase.endRun(result, 200, 195, true);
    showcase.showResult(result, 0, true);
    expect(save.getSnapshot().bestDistance).toBe(8_000);
    expect(audio.play).toHaveBeenCalledWith('record');
    expect(latest(ResultPanel).show).toHaveBeenLastCalledWith(
      expect.objectContaining({ newRecord: true, previousBest: 0 }),
    );
  });
});
