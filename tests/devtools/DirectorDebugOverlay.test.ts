import type { Scene } from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { ViewportService } from '../../src/core/ViewportService';
import {
  createDirectorDebugGeometry,
  DIRECTOR_DEBUG_COLORS,
  DirectorDebugOverlay,
} from '../../src/devtools/DirectorDebugOverlay';
import type { LogicalCollectibleSpawnInstance } from '../../src/generation/GeneratedCollectibles';
import type { LogicalHazardSpawnInstance } from '../../src/generation/PatternSpawnScheduler';
import { scheduleNextPattern } from '../../src/generation/PatternSpawnScheduler';
import { PROTOTYPE_MISSILE_PATTERN } from '../../src/generation/PrototypeHazardPatternFixtures';
import { createRunGenerationState } from '../../src/generation/RunGenerationState';
import { STATIC_GEOMETRIC_HAZARD_BEHAVIOR } from '../../src/hazards/HazardArchetype';
import {
  createTelegraphedHazardSimulationState,
  stepTelegraphedHazardSimulation,
} from '../../src/hazards/TelegraphedHazardSimulation';
import { PROTOTYPE_ZAPPER_PATTERN } from '../support/HazardPatternSamples';

const HAZARD: Readonly<LogicalHazardSpawnInstance> = Object.freeze({
  behavior: STATIC_GEOMETRIC_HAZARD_BEHAVIOR,
  entryId: 'hazard-a',
  hitbox: Object.freeze({ left: 120, right: 140, top: 80, bottom: 120 }),
  patternEntryIndex: 0,
  patternId: 'debug-pattern',
  runDistance: 120,
  type: 'placeholder-barrier',
});

const COLLECTIBLE: Readonly<LogicalCollectibleSpawnInstance> = Object.freeze({
  intent: 'safe-guide',
  pathId: 'guide',
  pathPointIndex: 0,
  patternId: 'debug-pattern',
  patternStartDistance: 100,
  runDistance: 110,
  value: 1,
  y: 100,
});

const createFrame = (consumedCollectibleIds: readonly string[] = []) => ({
  collectibles: [COLLECTIBLE],
  consumedCollectibleIds,
  flight: { positionY: 100, velocityY: 0 },
  hazards: [HAZARD],
  motion: { distance: 100 },
  nextPatternStartDistance: 250,
  telegraphedHazards: createTelegraphedHazardSimulationState(),
  viewport: new ViewportService(400, 800).getSnapshot(),
});

const createPatternSpawn = (
  catalog: Parameters<typeof scheduleNextPattern>[0]['catalog'],
  seed: string,
) => {
  const schedule = scheduleNextPattern({
    catalog,
    patternStartDistance: 0,
    state: createRunGenerationState(seed),
  });
  if (schedule.status !== 'accepted' || !schedule.spawns[0]) {
    throw new Error('Expected debug overlay hazard spawn.');
  }
  return schedule.spawns[0];
};

const createMissileSpawn = () =>
  createPatternSpawn([PROTOTYPE_MISSILE_PATTERN], 'missile-debug-overlay');

const createZapperSpawn = () =>
  createPatternSpawn([PROTOTYPE_ZAPPER_PATTERN], 'zapper-debug-overlay');

describe('DirectorDebugOverlay geometry', () => {
  it('shows the real parcel pickup and handoff footprints only while they are interactive', () => {
    const route = {
      customerIndex: 0,
      id: 'debug-delivery',
      pickup: { runDistance: 300, y: 100 },
      recipient: { runDistance: 550, y: 130 },
    };
    const available = createDirectorDebugGeometry({ ...createFrame(), deliveryRoute: route });
    expect(
      available.rectangles.find((rectangle) => rectangle.kind === 'parcel-pickup'),
    ).toMatchObject({
      color: DIRECTOR_DEBUG_COLORS.parcelPickup,
      hitbox: { left: 306, right: 334, top: 272, bottom: 300 },
    });
    expect(available.rectangles.some((rectangle) => rectangle.kind === 'parcel-handoff')).toBe(
      false,
    );

    const carrying = createDirectorDebugGeometry({
      ...createFrame(),
      deliveryRoute: route,
      delivery: { phase: 'carrying', completedCount: 0, routeId: route.id },
      motion: { distance: 400 },
    });
    expect(
      carrying.rectangles.find((rectangle) => rectangle.kind === 'parcel-handoff'),
    ).toMatchObject({
      color: DIRECTOR_DEBUG_COLORS.parcelHandoff,
      hitbox: { left: 218, right: 322, top: 244, bottom: 388 },
    });
    expect(carrying.rectangles.some((rectangle) => rectangle.kind === 'parcel-pickup')).toBe(false);

    const delivered = createDirectorDebugGeometry({
      ...createFrame(),
      deliveryRoute: route,
      delivery: { phase: 'delivered', completedCount: 1, routeId: route.id },
    });
    expect(
      delivered.rectangles.some(
        (rectangle) => rectangle.kind === 'parcel-pickup' || rectangle.kind === 'parcel-handoff',
      ),
    ).toBe(false);
  });

  it('projects authoritative player, Graze, hazard, collectible, and gameplay boundaries', () => {
    const geometry = createDirectorDebugGeometry(createFrame());
    const byKind = new Map(geometry.rectangles.map((rectangle) => [rectangle.kind, rectangle]));
    const lineByKind = new Map(geometry.lines.map((line) => [line.kind, line]));

    expect(byKind.get('player-core')).toMatchObject({
      color: DIRECTOR_DEBUG_COLORS.playerCore,
      hitbox: { left: 102, right: 138, top: 262, bottom: 310 },
    });
    expect(byKind.get('player-graze')).toMatchObject({
      color: DIRECTOR_DEBUG_COLORS.playerGraze,
      hitbox: { left: 94, right: 146, top: 254, bottom: 318 },
    });
    expect(byKind.get('hazard-lethal')).toMatchObject({
      color: DIRECTOR_DEBUG_COLORS.hazardLethal,
      hitbox: { left: 140, right: 160, top: 266, bottom: 306 },
    });
    expect(byKind.get('collectible')).toMatchObject({
      color: DIRECTOR_DEBUG_COLORS.collectible,
      hitbox: { left: 98, right: 162, top: 254, bottom: 318 },
    });
    expect(byKind.get('viewport')?.hitbox).toEqual({ left: 0, right: 400, top: 0, bottom: 800 });
    expect(byKind.get('safe-area')?.hitbox).toEqual({ left: 0, right: 400, top: 0, bottom: 800 });

    expect(lineByKind.get('flight-ceiling')).toMatchObject({ x1: 0, x2: 400, y1: 214, y2: 214 });
    expect(lineByKind.get('flight-floor')).toMatchObject({ x1: 0, x2: 400, y1: 548, y2: 548 });
    expect(lineByKind.get('despawn-boundary')).toMatchObject({ x1: -300, x2: -300 });
    expect(lineByKind.get('despawn-indicator')).toMatchObject({ x1: 1, x2: 1, y1: 0, y2: 800 });
    expect(geometry.labels).toEqual([
      {
        color: DIRECTOR_DEBUG_COLORS.despawnBoundary,
        text: 'DESPAWN ← 300px',
        x: 4,
        y: 4,
      },
    ]);
    expect(lineByKind.get('scheduling-boundary')).toMatchObject({ x1: 270, x2: 270 });
  });

  it('tracks the authoritative active Missile travel hitbox instead of its old spawn box', () => {
    const missile = createMissileSpawn();
    let telegraphedHazards = stepTelegraphedHazardSimulation(
      createTelegraphedHazardSimulationState(),
      [missile],
      0,
      { positionY: 100, runDistance: 0 },
    );
    telegraphedHazards = stepTelegraphedHazardSimulation(
      telegraphedHazards,
      [missile],
      2.2,
      { positionY: 100, runDistance: 0 },
      (delta) => ({ positionY: 100 + (70 / 2.2) * delta, runDistance: (490 / 2.2) * delta }),
    );
    telegraphedHazards = stepTelegraphedHazardSimulation(telegraphedHazards, [missile], 0.8, {
      positionY: 72,
      runDistance: 630,
    });
    telegraphedHazards = stepTelegraphedHazardSimulation(telegraphedHazards, [missile], 0.5, {
      positionY: 60,
      runDistance: 805,
    });

    const geometry = createDirectorDebugGeometry({
      collectibles: [],
      consumedCollectibleIds: [],
      flight: { positionY: 60, velocityY: 0 },
      hazards: [missile],
      motion: { distance: 805 },
      nextPatternStartDistance: null,
      telegraphedHazards,
      viewport: new ViewportService(400, 800).getSnapshot(),
    });
    const missileBox = geometry.rectangles.find((rectangle) => rectangle.kind === 'hazard-lethal');

    expect(missileBox).toMatchObject({
      color: DIRECTOR_DEBUG_COLORS.hazardLethal,
      hitbox: { left: 98, right: 162, top: 332, bottom: 380 },
    });
  });

  it('draws Zapper beam and charged nodes from authoritative compound geometry, not its AABB', () => {
    const zapper = createZapperSpawn();
    const geometry = createDirectorDebugGeometry({
      collectibles: [],
      consumedCollectibleIds: [],
      flight: { positionY: 195, velocityY: 0 },
      hazards: [zapper],
      motion: { distance: 0 },
      nextPatternStartDistance: null,
      telegraphedHazards: createTelegraphedHazardSimulationState(),
      viewport: new ViewportService(400, 800).getSnapshot(),
    });

    expect(
      geometry.rectangles.some(
        (rectangle) => rectangle.kind === 'hazard-lethal' || rectangle.kind === 'hazard-preview',
      ),
    ).toBe(false);
    expect(geometry.paths).toHaveLength(3);
    expect(geometry.paths.map((path) => path.points.length)).toEqual([19, 24, 24]);
    expect(
      geometry.paths.every(
        (path) =>
          path.kind === 'hazard-lethal' && path.color === DIRECTOR_DEBUG_COLORS.hazardLethal,
      ),
    ).toBe(true);
  });

  it('does not draw already consumed collectible hitboxes', () => {
    const identity = 'debug-pattern:100:guide:0';
    const geometry = createDirectorDebugGeometry(createFrame([identity]));

    expect(geometry.rectangles.some((rectangle) => rectangle.kind === 'collectible')).toBe(false);
  });

  it('keeps lazy debug label textures aligned with camera render scale', () => {
    const graphics = {
      beginPath: vi.fn(),
      clear: vi.fn(),
      destroy: vi.fn(),
      lineStyle: vi.fn(),
      lineTo: vi.fn(),
      moveTo: vi.fn(),
      setDepth: vi.fn(),
      setScrollFactor: vi.fn(),
      setVisible: vi.fn(),
      strokePath: vi.fn(),
      strokeRect: vi.fn(),
    };
    const label = {
      destroy: vi.fn(),
      setDepth: vi.fn(),
      setPosition: vi.fn(),
      setResolution: vi.fn(),
      setScrollFactor: vi.fn(),
      setText: vi.fn(),
      setVisible: vi.fn(),
    };
    for (const method of [graphics.setDepth, graphics.setScrollFactor, graphics.setVisible]) {
      method.mockReturnValue(graphics);
    }
    for (const method of [
      label.setDepth,
      label.setPosition,
      label.setResolution,
      label.setScrollFactor,
      label.setText,
      label.setVisible,
    ]) {
      method.mockReturnValue(label);
    }
    const camera = { zoom: 2 };
    const scene = {
      add: {
        graphics: vi.fn(() => graphics),
        text: vi.fn(() => label),
      },
      cameras: { main: camera },
    } as unknown as Scene;
    const overlay = new DirectorDebugOverlay(scene);

    overlay.setEnabled(true);
    expect(label.setResolution).toHaveBeenLastCalledWith(2);

    camera.zoom = 1.5;
    overlay.render(createFrame());
    expect(label.setResolution).toHaveBeenLastCalledWith(1.5);

    overlay.destroy();
  });
});
