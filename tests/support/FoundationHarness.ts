import type { EventEmitter } from 'node:events';
import { vi } from 'vitest';
import { createAppServices } from '../../src/core/AppServices';
import { ViewportService } from '../../src/core/ViewportService';
import { Foundation } from '../../src/game/scenes/Foundation';
import type { LogicalCollectibleSpawnInstance } from '../../src/generation/GeneratedCollectibles';
import {
  type GeneratedHazardSpawnInstance,
  type GeneratedHazardStreamState,
  PROTOTYPE_REFERENCE_RUN_SEED,
} from '../../src/generation/GeneratedHazardStream';
import { evaluateHazardApproachTiming } from '../../src/generation/HazardApproachTiming';
import type { HazardPattern } from '../../src/generation/HazardPattern';
import {
  type LogicalHazardSpawnInstance,
  scheduleNextPattern,
} from '../../src/generation/PatternSpawnScheduler';
import { createRunGenerationState } from '../../src/generation/RunGenerationState';
import { normalizeSeed } from '../../src/generation/SeededPrng';
import type { TelegraphedHazardSimulationState } from '../../src/hazards/TelegraphedHazardSimulation';
import type { PrototypeDeathRetryState } from '../../src/systems/PrototypeDeathRetryFlow';
import type { PrototypeRunState } from '../../src/systems/PrototypeRunSimulation';
import type { createCityBackdropFake } from './CityBackdropFake';
import type { createCourierPresentationFake } from './CourierPresentationFake';
import { FakeDocument, FakeElement } from './FakeDom';
import type { createRunShowcaseFake } from './RunShowcaseFake';
import type { StageObject } from './StageObjectFake';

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
  const { EventEmitter } = await import('node:events');
  const { createStageObject } = await import('./StageObjectFake');
  const chain = <Names extends string>(...names: Names[]) => {
    const target = {} as Record<Names, ReturnType<typeof vi.fn>>;
    for (const name of names) target[name] = vi.fn(() => target);
    return target;
  };
  class Scene {
    readonly texts: unknown[] = [];
    readonly add = {
      graphics: () => createStageObject(),
      rectangle: () => createStageObject(),
      text: (_x: number, _y: number, label: string) => {
        const text = createStageObject(label);
        this.texts.push(text);
        return text;
      },
    };
    readonly cameras = {
      main: { ...chain('setBackgroundColor', 'setOrigin', 'setZoom'), zoom: 1 },
      resize: vi.fn(),
    };
    readonly children = { getChildren: () => [] };
    readonly game = {
      canvas: { addEventListener: vi.fn(), height: 800, width: 400 },
      events: new EventEmitter(),
      loop: { setFPSLimit: vi.fn() },
    };
    readonly input = Object.assign(new EventEmitter(), {
      keyboard: Object.assign(new EventEmitter(), { addCapture: vi.fn() }),
    });
    readonly scale = Object.assign(new EventEmitter(), { height: 800, width: 400, zoom: 1 });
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
  };
});

vi.mock('../../src/core/PhaserLifecycleAdapter', () => ({
  PhaserLifecycleAdapter: drawing(() => ({})),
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
    hide: vi.fn(),
    render: vi.fn(() => false),
  })),
}));
vi.mock('../../src/entities/DragonMountPresentation', () => ({
  DragonMountPresentation: drawing(() => ({
    getMouth: vi.fn(() => null),
    render: vi.fn(),
    reset: vi.fn(),
  })),
}));
vi.mock('../../src/entities/FirstDeliveryPresentation', () => ({
  FirstDeliveryPresentation: drawing(() => ({ render: vi.fn() })),
}));
vi.mock('../../src/entities/GeneratedCollectiblePresentation', () => ({
  GeneratedCollectiblePresentation: drawing(() => ({
    getPresentedCollectibleCount: vi.fn(() => 0),
    sync: vi.fn(),
  })),
}));
vi.mock('../../src/entities/GeneratedHazardPresentation', () => ({
  GeneratedHazardPresentation: drawing(() => ({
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
  PiggyBankPresentation: drawing(() => ({ render: vi.fn() })),
}));
vi.mock('../../src/entities/StreetLifePresentation', () => ({
  StreetLifePresentation: drawing(() => ({ render: vi.fn() })),
}));
vi.mock('../../src/game/RunShowcase', async () => ({
  RunShowcase: drawing((await import('./RunShowcaseFake')).createRunShowcaseFake),
}));

interface SceneFake {
  readonly cameras: {
    readonly main: Record<'setOrigin' | 'setZoom', ReturnType<typeof vi.fn>>;
    readonly resize: ReturnType<typeof vi.fn>;
  };
  readonly game: { readonly loop: { readonly setFPSLimit: ReturnType<typeof vi.fn> } };
  readonly input: EventEmitter & { readonly keyboard: EventEmitter };
  readonly scale: EventEmitter & { zoom: number };
  readonly texts: ReadonlyArray<StageObject>;
}

type Drawing = Record<'render' | 'sync', ReturnType<typeof vi.fn>>;

/**
 * The real scene after its real `create()`, with Phaser and every drawing replaced by recorders.
 * Players start behind the title, so the harness takes it away unless a test wants it. A published
 * build has no Director tools, but the hidden switch that brings the Director bar. The first course
 * is a random one in the game, and always the same one here.
 */
export const createFoundation = ({
  courseSeed = normalizeSeed(PROTOTYPE_REFERENCE_RUN_SEED),
  director = false,
  published = false,
  title = false,
}: Readonly<{
  courseSeed?: number;
  director?: boolean;
  published?: boolean;
  title?: boolean;
}> = {}) => {
  // The services come first: with a browser window they would measure frames with the real clock.
  const services = createAppServices();
  const container = new FakeElement(new FakeDocument());
  vi.stubGlobal('document', {
    getElementById: (id: string) => (id === 'game-container' ? container : null),
  });
  vi.stubGlobal('window', { addEventListener: vi.fn() });
  if (published) vi.stubEnv('DEV', false);
  const foundation = new Foundation(services, director);
  const read = <Value>(name: string): Value => Reflect.get(foundation, name) as Value;
  const write = (name: string, value: unknown): void => {
    Reflect.set(foundation, name, value);
  };
  const { crypto } = globalThis;
  vi.stubGlobal('crypto', { getRandomValues: (values: Uint32Array) => values.fill(courseSeed) });
  foundation.create();
  vi.stubGlobal('crypto', crypto);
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
    /** A private part of the open Director tools. */
    readTool: <Value>(name: string): Value =>
      Reflect.get(read<object>('directorTools'), name) as Value,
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
      read<{ getSpawns(): ReadonlyArray<Readonly<LogicalHazardSpawnInstance>> }>(
        'directorHazards',
      ).getSpawns(),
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
