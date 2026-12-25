import { vi } from 'vitest';
import { createAppServices } from '../../src/core/AppServices';
import { ViewportService } from '../../src/core/ViewportService';
import { Foundation } from '../../src/game/scenes/Foundation';
import type { LogicalCollectibleSpawnInstance } from '../../src/generation/GeneratedCollectibles';
import type {
  GeneratedHazardSpawnInstance,
  GeneratedHazardStreamState,
} from '../../src/generation/GeneratedHazardStream';
import { evaluateHazardApproachTiming } from '../../src/generation/HazardApproachTiming';
import type { HazardPattern } from '../../src/generation/HazardPattern';
import {
  type LogicalHazardSpawnInstance,
  scheduleNextPattern,
} from '../../src/generation/PatternSpawnScheduler';
import { createRunGenerationState } from '../../src/generation/RunGenerationState';
import type { TelegraphedHazardSimulationState } from '../../src/hazards/TelegraphedHazardSimulation';
import type { PrototypeDeathRetryState } from '../../src/systems/PrototypeDeathRetryFlow';
import type { PrototypeRunState } from '../../src/systems/PrototypeRunSimulation';
import type { createCityBackdropFake } from './CityBackdropFake';
import type { createCourierPresentationFake } from './CourierPresentationFake';
import { FakeDocument, FakeElement } from './FakeDom';
import type { FakeEventEmitter } from './FakeEventEmitter';
import type { createRunShowcaseFake } from './RunShowcaseFake';

/** Builds the class of a drawing that only records what the scene asks of it. */
const drawing = vi.hoisted(
  () =>
    (create: () => object): (new () => object) =>
      class {
        constructor() {
          Object.assign(this, create());
        }
      },
);

vi.mock('phaser', async () => {
  const { FakeEventEmitter } = await import('./FakeEventEmitter');
  /** A text the tools write and listen on; everything that only styles it answers with itself. */
  const createText = (_x: number, _y: number, label: string) => {
    const state: Record<string, unknown> = { destroyed: false, label };
    const events = new FakeEventEmitter();
    const text: unknown = new Proxy(state, {
      get: (target, name: string) =>
        name in target
          ? target[name]
          : (...args: unknown[]) => {
              if (name === 'on') events.on(...(args as [string, () => void]));
              if (name === 'emit') events.emit(...(args as [string]));
              if (name === 'setText') target.label = args[0];
              if (name === 'destroy') target.destroyed = true;
              return text;
            },
    });
    return text;
  };
  const chain = <Names extends string>(...names: Names[]) => {
    const target = {} as Record<Names, ReturnType<typeof vi.fn>>;
    for (const name of names) target[name] = vi.fn(() => target);
    return target;
  };
  class Scene {
    readonly texts: unknown[] = [];
    readonly add = {
      graphics: () => createText(0, 0, ''),
      rectangle: () => createText(0, 0, ''),
      text: (x: number, y: number, label: string) => {
        const text = createText(x, y, label);
        this.texts.push(text);
        return text;
      },
    };
    readonly cameras = {
      main: { ...chain('setBackgroundColor', 'setOrigin', 'setZoom'), zoom: 1 },
      resize: vi.fn(),
    };
    readonly children = { getChildren: () => [] };
    readonly events = new FakeEventEmitter();
    readonly game = {
      canvas: { addEventListener: vi.fn(), height: 800, removeEventListener: vi.fn(), width: 400 },
      events: new FakeEventEmitter(),
      loop: { setFPSLimit: vi.fn() },
    };
    readonly input = Object.assign(new FakeEventEmitter(), {
      keyboard: Object.assign(new FakeEventEmitter(), {
        addCapture: vi.fn(),
        removeCapture: vi.fn(),
      }),
    });
    readonly scale = Object.assign(new FakeEventEmitter(), { height: 800, width: 400, zoom: 1 });
  }
  return {
    Input: {
      Events: {
        POINTER_DOWN: 'pointerdown',
        POINTER_UP: 'pointerup',
        POINTER_UP_OUTSIDE: 'pointerupoutside',
      },
      Keyboard: { KeyCodes: { SPACE: 32 } },
    },
    Scale: { Events: { RESIZE: 'resize' } },
    Scene,
    Scenes: { Events: { SHUTDOWN: 'shutdown' } },
  };
});

vi.mock('../../src/core/PhaserLifecycleAdapter', () => ({
  PhaserLifecycleAdapter: drawing(() => ({ destroy: vi.fn() })),
}));
vi.mock('../../src/entities/CityBackdropPresentation', async () => ({
  CityBackdropPresentation: drawing(
    (await import('./CityBackdropFake')).createCityBackdropFake as () => object,
  ),
}));
vi.mock('../../src/entities/PrototypePlayerPresentation', async () => ({
  PrototypePlayerPresentation: drawing(
    (await import('./CourierPresentationFake')).createCourierPresentationFake,
  ),
}));
vi.mock('../../src/entities/CrashPresentation', () => ({
  CrashPresentation: drawing(() => ({
    destroy: vi.fn(),
    hide: vi.fn(),
    render: vi.fn(() => false),
  })),
}));
vi.mock('../../src/entities/DragonMountPresentation', () => ({
  DragonMountPresentation: drawing(() => ({
    destroy: vi.fn(),
    getMouth: vi.fn(() => null),
    render: vi.fn(),
    reset: vi.fn(),
  })),
}));
vi.mock('../../src/entities/FirstDeliveryPresentation', () => ({
  FirstDeliveryPresentation: drawing(() => ({ destroy: vi.fn(), render: vi.fn() })),
}));
vi.mock('../../src/entities/GeneratedCollectiblePresentation', () => ({
  GeneratedCollectiblePresentation: drawing(() => ({
    destroy: vi.fn(),
    getPresentedCollectibleCount: vi.fn(() => 0),
    sync: vi.fn(),
  })),
}));
vi.mock('../../src/entities/GeneratedHazardPresentation', () => ({
  GeneratedHazardPresentation: drawing(() => ({
    destroy: vi.fn(),
    getLaserPresentationCount: vi.fn(() => 0),
    getNozzles: vi.fn(() => []),
    getPresentedHazardCount: vi.fn(() => 0),
    getPrimitivePresentationCount: vi.fn(() => 0),
    getZapperPresentationCount: vi.fn(() => 0),
    sync: vi.fn(),
  })),
}));
vi.mock('../../src/entities/PiggyBankPresentation', () => ({
  isBankCoinDrawn: () => true,
  PiggyBankPresentation: drawing(() => ({ destroy: vi.fn(), render: vi.fn() })),
}));
vi.mock('../../src/entities/StreetLifePresentation', () => ({
  StreetLifePresentation: drawing(() => ({ destroy: vi.fn(), render: vi.fn() })),
}));
vi.mock('../../src/game/RunShowcase', async () => ({
  RunShowcase: drawing((await import('./RunShowcaseFake')).createRunShowcaseFake),
}));

interface SceneText {
  readonly destroyed: boolean;
  readonly label: string;
  emit(event: string, ...args: unknown[]): void;
}

interface SceneFake {
  readonly cameras: {
    readonly main: Record<'setOrigin' | 'setZoom', ReturnType<typeof vi.fn>>;
    readonly resize: ReturnType<typeof vi.fn>;
  };
  readonly events: FakeEventEmitter;
  readonly game: { readonly loop: { readonly setFPSLimit: ReturnType<typeof vi.fn> } };
  readonly input: FakeEventEmitter & { readonly keyboard: FakeEventEmitter };
  readonly scale: FakeEventEmitter & { zoom: number };
  readonly texts: ReadonlyArray<SceneText>;
}

type Drawing = Record<'destroy' | 'render' | 'sync', ReturnType<typeof vi.fn>>;

/**
 * The real scene after its real `create()`, with Phaser and every drawing replaced by recorders.
 * Players start behind the title, so the harness takes it away unless a test wants it. A published
 * build has no Director tools, but the hidden switch that brings the Director bar.
 */
export const createFoundation = ({
  director = false,
  published = false,
  title = false,
}: Readonly<{ director?: boolean; published?: boolean; title?: boolean }> = {}) => {
  // The services come first: with a browser window they would measure frames with the real clock.
  const services = createAppServices();
  const container = new FakeElement(new FakeDocument());
  vi.stubGlobal('document', {
    getElementById: (id: string) => (id === 'game-container' ? container : null),
  });
  vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn() });
  if (published) vi.stubEnv('DEV', false);
  const foundation = new Foundation(services, director);
  const read = <Value>(name: string): Value => Reflect.get(foundation, name) as Value;
  const write = (name: string, value: unknown): void => {
    Reflect.set(foundation, name, value);
  };
  foundation.create();
  const scene = foundation as unknown as SceneFake;
  // A plain stage of one logical unit per pixel, which makes the numbers in tests easy to follow.
  const viewportService = new ViewportService(400, 800);
  write('viewportService', viewportService);
  if (!title) write('awaitingStart', false);
  vi.clearAllMocks();

  return {
    backdrop: read<ReturnType<typeof createCityBackdropFake>>('cityBackdropPresentation'),
    /** Presses a button of the Director bar, found by the start of its description. */
    click: (description: string) => container.find(description).dispatch('click'),
    container,
    courier: read<ReturnType<typeof createCourierPresentationFake>>('playerPresentation'),
    deliveryDrawing: read<Drawing>('firstDeliveryPresentation'),
    foundation,
    hazardDrawing: read<Drawing>('generatedHazardPresentation'),
    read,
    scene,
    services,
    showcase: read<ReturnType<typeof createRunShowcaseFake>>('showcase'),
    /** Presses a button of the Director panels on the stage. */
    tap: (label: string): void => {
      const button = scene.texts.find((text) => text.label === label);
      if (!button) throw new Error(`There is no button "${label}".`);
      for (const event of ['pointerdown', 'pointerup']) {
        button.emit(event, { id: 99 }, 0, 0, { stopPropagation: () => undefined });
      }
    },
    viewportService,
    write,
    /** A hazard of the generated course, seen for the first time from this distance. */
    place: (
      pattern: Readonly<HazardPattern>,
      patternStartDistance = 0,
      seenFrom = 0,
    ): Readonly<GeneratedHazardSpawnInstance> => {
      const spawn = scheduleHazard(pattern, patternStartDistance);
      const { schedulingWindow } = read<Readonly<GeneratedHazardStreamState>>('hazardStream');
      return {
        ...spawn,
        approachTiming: evaluateHazardApproachTiming(spawn.runDistance, seenFrom, schedulingWindow),
      };
    },
    collectibles: () =>
      read<ReadonlyArray<Readonly<LogicalCollectibleSpawnInstance>>>('collectibleSpawns'),
    manualHazards: () =>
      read<ReadonlyArray<Readonly<LogicalHazardSpawnInstance>>>('directorManualHazards'),
    retry: () => read<Readonly<PrototypeDeathRetryState>>('deathRetryState'),
    run: () => read<PrototypeRunState>('runState'),
    stream: () => read<Readonly<GeneratedHazardStreamState>>('hazardStream'),
    telegraphs: () => read<Readonly<TelegraphedHazardSimulationState>>('telegraphedHazardState'),
  };
};

export type FoundationHarness = ReturnType<typeof createFoundation>;

/** One hazard of a pattern, placed like the generator places it. */
export const scheduleHazard = (
  pattern: Readonly<HazardPattern>,
  patternStartDistance = 0,
): Readonly<LogicalHazardSpawnInstance> => {
  const schedule = scheduleNextPattern({
    catalog: [pattern],
    patternStartDistance,
    state: createRunGenerationState('scene-test'),
  });
  const spawn = schedule.status === 'accepted' ? schedule.spawns[0] : undefined;
  if (!spawn) throw new Error(`Expected a hazard of ${pattern.id}.`);
  return spawn;
};
