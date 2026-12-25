import type { Scene } from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { ViewportService } from '../../src/core/ViewportService';
import {
  createDirectorDebugGeometry,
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
import { createTimedZapperSimulationState } from '../../src/hazards/TimedZapperSimulation';
import { createParcelDeliveryRunState } from '../../src/systems/ParcelDelivery';
import { motionAt } from '../support/AirborneRunState';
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

const ROUTE = {
  customerIndex: 0,
  id: 'debug-delivery',
  pickup: { runDistance: 300, y: 100 },
  recipient: { runDistance: 550, y: 130 },
};

const createFrame = (consumedCollectibleIds: readonly string[] = []) => ({
  collectibles: [COLLECTIBLE],
  consumedCollectibleIds,
  delivery: createParcelDeliveryRunState(),
  deliveryRoute: ROUTE,
  flight: { positionY: 100, velocityY: 0 },
  hazards: [HAZARD],
  motion: motionAt(100),
  nextPatternStartDistance: 250,
  telegraphedHazards: createTelegraphedHazardSimulationState(),
  timedZappers: createTimedZapperSimulationState(),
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
    const available = createDirectorDebugGeometry(createFrame()).boxes;
    expect(available).toContainEqual({
      hitbox: { left: 306, right: 334, top: 272, bottom: 300 },
      kind: 'parcel-pickup',
    });
    expect(available.some(({ kind }) => kind === 'parcel-handoff')).toBe(false);

    const carrying = createDirectorDebugGeometry({
      ...createFrame(),
      delivery: { phase: 'carrying', completedCount: 0, routeId: ROUTE.id },
      motion: motionAt(400),
    }).boxes;
    expect(carrying).toContainEqual({
      hitbox: { left: 218, right: 322, top: 244, bottom: 388 },
      kind: 'parcel-handoff',
    });
    expect(carrying.some(({ kind }) => kind === 'parcel-pickup')).toBe(false);

    const delivered = createDirectorDebugGeometry({
      ...createFrame(),
      delivery: { phase: 'delivered', completedCount: 1, routeId: ROUTE.id },
    }).boxes;
    expect(
      delivered.some(({ kind }) => kind === 'parcel-pickup' || kind === 'parcel-handoff'),
    ).toBe(false);
  });

  it('projects authoritative player, Graze, hazard, collectible, and gameplay boundaries', () => {
    const { boxes, despawnLabel, lines } = createDirectorDebugGeometry(createFrame());
    const byKind = new Map(boxes.map(({ hitbox, kind }) => [kind, hitbox]));

    expect(byKind.get('player-core')).toEqual({ left: 102, right: 138, top: 262, bottom: 310 });
    expect(byKind.get('player-graze')).toEqual({ left: 94, right: 146, top: 254, bottom: 318 });
    expect(byKind.get('hazard-lethal')).toEqual({ left: 140, right: 160, top: 266, bottom: 306 });
    expect(byKind.get('collectible')).toEqual({ left: 98, right: 162, top: 254, bottom: 318 });
    expect(byKind.get('viewport')).toEqual({ left: 0, right: 400, top: 0, bottom: 800 });
    expect(byKind.get('safe-area')).toEqual({ left: 0, right: 400, top: 0, bottom: 800 });

    expect(lines).toEqual([
      { from: { x: 0, y: 214 }, kind: 'flight-bounds', to: { x: 400, y: 214 } },
      { from: { x: 0, y: 548 }, kind: 'flight-bounds', to: { x: 400, y: 548 } },
      { from: { x: 1, y: 0 }, kind: 'despawn-boundary', to: { x: 1, y: 800 } },
      { from: { x: 270, y: 0 }, kind: 'scheduling-boundary', to: { x: 270, y: 800 } },
    ]);
    expect(despawnLabel).toEqual({ text: 'DESPAWN ← 300px', x: 4, y: 4 });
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

    const { boxes } = createDirectorDebugGeometry({
      ...createFrame(),
      flight: { positionY: 60, velocityY: 0 },
      hazards: [missile],
      motion: motionAt(805),
      telegraphedHazards,
    });

    expect(boxes.find(({ kind }) => kind === 'hazard-lethal')?.hitbox).toEqual({
      left: 98,
      right: 162,
      top: 332,
      bottom: 380,
    });
  });

  it('draws Zapper beam and charged nodes from authoritative compound geometry, not its AABB', () => {
    const zapper = createZapperSpawn();
    const { boxes, outlines } = createDirectorDebugGeometry({
      ...createFrame(),
      flight: { positionY: 195, velocityY: 0 },
      hazards: [zapper],
      motion: motionAt(0),
    });

    expect(boxes.some(({ kind }) => kind === 'hazard-lethal' || kind === 'hazard-preview')).toBe(
      false,
    );
    expect(outlines.map(({ points }) => points.length)).toEqual([18, 24, 24]);
    expect(outlines.every(({ kind }) => kind === 'hazard-lethal')).toBe(true);
  });

  it('does not draw already consumed collectible hitboxes', () => {
    const identity = 'debug-pattern:100:guide:0';
    const geometry = createDirectorDebugGeometry(createFrame([identity]));

    expect(geometry.boxes.some(({ kind }) => kind === 'collectible')).toBe(false);
  });

  it('draws every kind in its colour and keeps the label as sharp as the stage', () => {
    const graphics = {
      clear: vi.fn(),
      destroy: vi.fn(),
      lineBetween: vi.fn(),
      lineStyle: vi.fn().mockReturnThis(),
      setDepth: vi.fn().mockReturnThis(),
      strokePoints: vi.fn(),
      strokeRect: vi.fn(),
    };
    const label = {
      destroy: vi.fn(),
      setDepth: vi.fn().mockReturnThis(),
      setPosition: vi.fn().mockReturnThis(),
      setResolution: vi.fn(),
      setText: vi.fn().mockReturnThis(),
      setVisible: vi.fn().mockReturnThis(),
    };
    const camera = { zoom: 2 };
    const overlay = new DirectorDebugOverlay({
      add: { graphics: () => graphics, text: () => label },
      cameras: { main: camera },
    } as unknown as Scene);
    expect(label.setResolution).toHaveBeenLastCalledWith(2);

    overlay.render({ ...createFrame(), hazards: [HAZARD, createZapperSpawn()] });
    expect(graphics.lineStyle.mock.calls.map(([, color]) => color)).toEqual([
      0x7d8597, // stage
      0xffffff, // safe area
      0x3a86ff, // graze
      0x00f0ff, // courier
      0xff375f, // block
      0x52ff9d, // coin
      0xffd166, // parcel
      ...[0xff375f, 0xff375f, 0xff375f], // zapper: beam and both ends
      ...[0x9be7ff, 0x9be7ff], // ceiling and floor
      0xff4dff, // behind here hazards go
      0xa970ff, // from here on they are planned
    ]);
    expect(graphics.strokeRect).toHaveBeenCalledWith(140, 266, 20, 40);
    expect(graphics.lineBetween).toHaveBeenCalledWith(270, 0, 270, 800);
    expect(label.setText).toHaveBeenLastCalledWith('DESPAWN ← 300px');

    camera.zoom = 1.5;
    overlay.layout();
    expect(label.setResolution).toHaveBeenLastCalledWith(1.5);
  });
});
