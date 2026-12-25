import type { GameObjects, Math as PhaserMath, Scene } from 'phaser';
import type { ViewportSnapshot } from '../core/ViewportService';
import {
  BEHIND_COURIER_DISTANCE,
  getPrototypePlayerX,
  getPrototypeVerticalProjection,
  PROTOTYPE_LOGICAL_FLIGHT_BOUNDS,
  projectLogicalYToScreen,
} from '../game/PrototypeFlightLayout';
import {
  getLogicalCollectibleSpawnIdentity,
  type LogicalCollectibleSpawnInstance,
} from '../generation/GeneratedCollectibles';
import type { LogicalHazardSpawnInstance } from '../generation/PatternSpawnScheduler';
import {
  isTargetLockStrikeHazardBehavior,
  resolveHazardHitboxAtRunDistance,
  resolveTargetLockStrikeHitbox,
} from '../hazards/HazardArchetype';
import {
  isPrototypeLaserHazard,
  resolvePrototypeLaserHitbox,
} from '../hazards/PrototypeLaserHazard';
import {
  PROTOTYPE_MISSILE_WARNING_EDGE_MARGIN,
  resolvePrototypeMissileTravelHitbox,
} from '../hazards/PrototypeMissileHazard';
import { resolvePrototypeZapperGeometry } from '../hazards/PrototypeZapperHazard';
import {
  getPrototypeMissileLaunchRelativeLeft,
  getTelegraphedHazardLifecycle,
  getTimedLaserLifecycle,
  type TelegraphedHazardSimulationState,
} from '../hazards/TelegraphedHazardSimulation';
import {
  getTimedZapperLifecycle,
  type TimedZapperSimulationState,
} from '../hazards/TimedZapperSimulation';
import {
  createPrototypePlayerHitbox,
  type LogicalHitbox,
  PROTOTYPE_PLAYER_COLLISION_EXTENTS,
} from '../systems/HazardCollision';
import {
  getParcelHandoffHitbox,
  getParcelPickupHitbox,
  type ParcelDeliveryRoute,
  type ParcelDeliveryRunState,
} from '../systems/ParcelDelivery';
import { PROTOTYPE_COIN_MAGNET_REACH } from '../systems/PrototypeCollectibles';
import { PROTOTYPE_PLAYER_GRAZE_EXTENTS } from '../systems/PrototypeGraze';
import type { RunMotionState } from '../systems/RunMotionSimulation';
import type { VerticalFlightState } from '../systems/VerticalFlightSimulation';

const COLORS = {
  collectible: 0x52ff9d,
  'despawn-boundary': 0xff4dff,
  'flight-bounds': 0x9be7ff,
  'hazard-lethal': 0xff375f,
  'hazard-preview': 0xffd166,
  'parcel-handoff': 0x6fffe9,
  'parcel-pickup': 0xffd166,
  'player-core': 0x00f0ff,
  'player-graze': 0x3a86ff,
  'safe-area': 0xffffff,
  'scheduling-boundary': 0xa970ff,
  viewport: 0x7d8597,
} as const;

type DebugKind = keyof typeof COLORS;

interface DebugPoint {
  readonly x: number;
  readonly y: number;
}

interface DebugBox {
  readonly hitbox: Readonly<LogicalHitbox>;
  readonly kind: DebugKind;
}

interface DebugLine {
  readonly from: DebugPoint;
  readonly kind: DebugKind;
  readonly to: DebugPoint;
}

interface DebugOutline {
  readonly kind: DebugKind;
  readonly points: ReadonlyArray<DebugPoint>;
}

/** Everything the rules look at, in stage units. */
interface DirectorDebugGeometry {
  readonly boxes: ReadonlyArray<DebugBox>;
  /** Names the boundary while it lies beyond the left edge. */
  readonly despawnLabel: (DebugPoint & { readonly text: string }) | null;
  readonly lines: ReadonlyArray<DebugLine>;
  readonly outlines: ReadonlyArray<DebugOutline>;
}

interface DirectorDebugOverlayFrame {
  readonly collectibles: ReadonlyArray<Readonly<LogicalCollectibleSpawnInstance>>;
  readonly consumedCollectibleIds: ReadonlyArray<string>;
  readonly delivery?: Readonly<ParcelDeliveryRunState>;
  readonly deliveryRoute: Readonly<ParcelDeliveryRoute>;
  readonly flight: Readonly<VerticalFlightState>;
  readonly hazards: ReadonlyArray<Readonly<LogicalHazardSpawnInstance>>;
  readonly motion: Readonly<RunMotionState>;
  readonly nextPatternStartDistance: number;
  readonly telegraphedHazards: Readonly<TelegraphedHazardSimulationState>;
  readonly timedZappers: Readonly<TimedZapperSimulationState>;
  readonly viewport: Readonly<ViewportSnapshot>;
}

/** What the collision sees of a hazard right now, or null while it is not there. */
const resolveHazardBox = (
  spawn: Readonly<LogicalHazardSpawnInstance>,
  { motion, telegraphedHazards, viewport }: Readonly<DirectorDebugOverlayFrame>,
): { readonly hitbox: Readonly<LogicalHitbox>; readonly lethal: boolean } | null => {
  const layout = {
    playerRunDistance: motion.distance,
    playerScreenX: getPrototypePlayerX(viewport),
    viewportHeight: viewport.height,
    viewportLeft: 0,
    viewportRight: viewport.width,
    viewportWidth: viewport.width,
  };
  if (isPrototypeLaserHazard(spawn)) {
    const laser = getTimedLaserLifecycle(telegraphedHazards, spawn);
    const hitbox = resolvePrototypeLaserHitbox(spawn, layout);
    return laser && hitbox && !laser.complete ? { hitbox, lethal: laser.phase === 'on' } : null;
  }
  const { behavior } = spawn;
  if (!isTargetLockStrikeHazardBehavior(behavior)) {
    return { hitbox: resolveHazardHitboxAtRunDistance(spawn, motion.distance), lethal: true };
  }
  const lifecycle = getTelegraphedHazardLifecycle(telegraphedHazards, spawn);
  if (!lifecycle || lifecycle.phase === 'expired') return null;
  const target = lifecycle.lockedTarget ?? lifecycle.latestObservedTarget;
  if (lifecycle.phase === 'active') {
    const hitbox = resolvePrototypeMissileTravelHitbox(
      spawn,
      target,
      lifecycle.elapsedPhaseSeconds,
      layout,
      getPrototypeMissileLaunchRelativeLeft(telegraphedHazards, spawn),
    );
    return { hitbox, lethal: true };
  }
  // Until it flies there is only its sign at the edge of the screen.
  const aim = resolveTargetLockStrikeHitbox(spawn, target.positionY);
  const y = (aim.top + aim.bottom) / 2;
  const sign = behavior.lifecycle.warningGeometry;
  const right =
    motion.distance + viewport.width - PROTOTYPE_MISSILE_WARNING_EDGE_MARGIN - layout.playerScreenX;
  const left = right - (sign.rightOffset - sign.leftOffset);
  return {
    hitbox: { bottom: y + sign.bottomOffset, left, right, top: y + sign.topOffset },
    lethal: false,
  };
};

const isZapperOn = (
  spawn: Readonly<LogicalHazardSpawnInstance>,
  timedZappers: Readonly<TimedZapperSimulationState>,
): boolean => {
  if (spawn.behavior.kind !== 'zapper' || !spawn.behavior.timing) return true;
  const lifecycle = getTimedZapperLifecycle(timedZappers, spawn);
  return lifecycle?.phase === 'on' && !lifecycle.complete;
};

/** Points around a centre, each one `step` further round than the one before. */
const createArc = (
  { x, y }: DebugPoint,
  radius: number,
  start: number,
  step: number,
  count: number,
): DebugPoint[] =>
  Array.from({ length: count }, (_, index) => ({
    x: x + Math.cos(start + step * index) * radius,
    y: y + Math.sin(start + step * index) * radius,
  }));

const createCircle = ({
  center,
  radius,
}: Readonly<{ center: DebugPoint; radius: number }>): DebugPoint[] =>
  createArc(center, radius, 0, Math.PI / 12, 24);

/** Everything within `radius` of the line from `start` to `end`. */
const createCapsule = ({
  end,
  radius,
  start,
}: Readonly<{ end: DebugPoint; radius: number; start: DebugPoint }>): DebugPoint[] => {
  const across = Math.atan2(end.y - start.y, end.x - start.x) + Math.PI / 2;
  return [
    ...createArc(start, radius, across, 0, 1),
    ...createArc(end, radius, across, -Math.PI / 8, 9),
    ...createArc(start, radius, across - Math.PI, -Math.PI / 8, 8),
  ];
};

export const createDirectorDebugGeometry = (
  frame: Readonly<DirectorDebugOverlayFrame>,
): Readonly<DirectorDebugGeometry> => {
  const { delivery, deliveryRoute, flight, motion, viewport } = frame;
  const { height, safeArea, width } = viewport;
  const courierX = getPrototypePlayerX(viewport);
  const projection = getPrototypeVerticalProjection(viewport);
  const toScreen = ({ x, y }: DebugPoint): DebugPoint => ({
    x: courierX + x - motion.distance,
    y: projectLogicalYToScreen(y, projection),
  });
  const safe = {
    bottom: height - safeArea.bottom,
    left: safeArea.left,
    right: width - safeArea.right,
    top: safeArea.top,
  };
  const boxes: DebugBox[] = [
    { hitbox: { bottom: height, left: 0, right: width, top: 0 }, kind: 'viewport' },
    { hitbox: safe, kind: 'safe-area' },
  ];
  const outlines: DebugOutline[] = [];
  const addBox = (kind: DebugKind, hitbox: Readonly<LogicalHitbox>): void => {
    const { x: left, y: top } = toScreen({ x: hitbox.left, y: hitbox.top });
    const { x: right, y: bottom } = toScreen({ x: hitbox.right, y: hitbox.bottom });
    boxes.push({ hitbox: { bottom, left, right, top }, kind });
  };

  addBox(
    'player-graze',
    createPrototypePlayerHitbox(motion, flight, PROTOTYPE_PLAYER_GRAZE_EXTENTS),
  );
  addBox(
    'player-core',
    createPrototypePlayerHitbox(motion, flight, PROTOTYPE_PLAYER_COLLISION_EXTENTS),
  );
  for (const spawn of frame.hazards) {
    const zapper = resolvePrototypeZapperGeometry(spawn, motion.simulationSeconds ?? 0);
    if (zapper) {
      const kind = isZapperOn(spawn, frame.timedZappers) ? 'hazard-lethal' : 'hazard-preview';
      for (const points of [
        createCapsule(zapper.beam),
        createCircle(zapper.endpointA),
        createCircle(zapper.endpointB),
      ]) {
        outlines.push({ kind, points: points.map(toScreen) });
      }
      continue;
    }
    const box = resolveHazardBox(spawn, frame);
    if (box) addBox(box.lethal ? 'hazard-lethal' : 'hazard-preview', box.hitbox);
  }
  for (const collectible of frame.collectibles) {
    if (frame.consumedCollectibleIds.includes(getLogicalCollectibleSpawnIdentity(collectible))) {
      continue;
    }
    addBox('collectible', {
      bottom: collectible.y + PROTOTYPE_COIN_MAGNET_REACH,
      left: collectible.runDistance - PROTOTYPE_COIN_MAGNET_REACH,
      right: collectible.runDistance + PROTOTYPE_COIN_MAGNET_REACH,
      top: collectible.y - PROTOTYPE_COIN_MAGNET_REACH,
    });
  }
  const deliveryPhase = delivery?.phase ?? 'available';
  if (deliveryPhase === 'available') addBox('parcel-pickup', getParcelPickupHitbox(deliveryRoute));
  if (deliveryPhase === 'carrying') addBox('parcel-handoff', getParcelHandoffHitbox(deliveryRoute));

  const across = (kind: DebugKind, logicalY: number): DebugLine => {
    const y = projectLogicalYToScreen(logicalY, projection);
    return { from: { x: safe.left, y }, kind, to: { x: safe.right, y } };
  };
  const upright = (kind: DebugKind, x: number): DebugLine => ({
    from: { x, y: safe.top },
    kind,
    to: { x, y: safe.bottom },
  });
  const despawnX = courierX - BEHIND_COURIER_DISTANCE;
  const schedulingX = courierX + frame.nextPatternStartDistance - motion.distance;
  const isDespawnOnStage = despawnX >= 0;
  return {
    boxes,
    despawnLabel: isDespawnOnStage
      ? null
      : { text: `DESPAWN ← ${Math.round(-despawnX)}px`, x: 4, y: safe.top + 4 },
    lines: [
      across('flight-bounds', PROTOTYPE_LOGICAL_FLIGHT_BOUNDS.ceilingY),
      across('flight-bounds', PROTOTYPE_LOGICAL_FLIGHT_BOUNDS.floorY),
      upright('despawn-boundary', isDespawnOnStage ? despawnX : 1),
      upright('scheduling-boundary', schedulingX),
    ],
    outlines,
  };
};

/** Thin lines around everything the rules look at, over the stage. */
export class DirectorDebugOverlay {
  private readonly graphics: GameObjects.Graphics;
  private readonly despawnLabel: GameObjects.Text;

  constructor(private readonly scene: Scene) {
    this.graphics = scene.add.graphics().setDepth(9_500);
    this.despawnLabel = scene.add
      .text(0, 0, '', { color: '#ff4dff', fontFamily: 'monospace', fontSize: '10px' })
      .setDepth(9_501);
    this.layout();
  }

  /** Text has to be as sharp as the stage. */
  layout(): void {
    this.despawnLabel.setResolution(this.scene.cameras.main.zoom);
  }

  render(frame: Readonly<DirectorDebugOverlayFrame>): void {
    const { graphics } = this;
    const { boxes, despawnLabel, lines, outlines } = createDirectorDebugGeometry(frame);
    graphics.clear();
    for (const { hitbox, kind } of boxes) {
      const { bottom, left, right, top } = hitbox;
      graphics.lineStyle(1, COLORS[kind], 1).strokeRect(left, top, right - left, bottom - top);
    }
    for (const { kind, points } of outlines) {
      // Phaser asks for vectors but reads only x and y.
      graphics.lineStyle(1, COLORS[kind], 1).strokePoints(points as PhaserMath.Vector2[], true);
    }
    for (const { from, kind, to } of lines) {
      graphics.lineStyle(1, COLORS[kind], 1).lineBetween(from.x, from.y, to.x, to.y);
    }
    this.despawnLabel.setVisible(despawnLabel !== null);
    if (despawnLabel) {
      this.despawnLabel.setPosition(despawnLabel.x, despawnLabel.y).setText(despawnLabel.text);
    }
  }

  destroy(): void {
    this.graphics.destroy();
    this.despawnLabel.destroy();
  }
}
