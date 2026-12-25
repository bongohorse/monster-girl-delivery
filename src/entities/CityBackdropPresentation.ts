import type { GameObjects, Scene } from 'phaser';
import type { StageView } from '../core/ViewportService';
import { getCorridorTop, getStreetTop, STAGE_HEADROOM } from '../game/Stage';
import { DISTRICT_LOOKS } from './DistrictLooks';
import { type DistrictStretch, resolveDistrictStretch } from './DistrictPlan';
import {
  BLEND,
  DistrictScenery,
  LAYER_SPECS,
  OVERSCAN,
  type SceneryView,
  WATER_DEPTH,
} from './DistrictScenery';
import { DISTRICTS, type District } from './GameArt';
import type { HazardSpan } from './HazardPlaces';
import { PlaceGatePresentation } from './PlaceGatePresentation';
import { mixColor, StreetFloorPresentation } from './StreetFloorPresentation';
import type { StreetLights } from './StreetLights';
import { STREET_BOTTOM } from './StreetProjection';
import { type WaterFigure, WaterPresentation } from './WaterPresentation';

const FILL_DEPTH = -71;
/** Beyond the screen: a district without a border in view. */
const NOWHERE = 100_000;

/** Decorative districts behind the corridor. They read run distance and never feed gameplay. */
export class CityBackdropPresentation {
  private readonly fills: ReadonlyArray<GameObjects.Rectangle>;
  private readonly floor: StreetFloorPresentation;
  private readonly gate: PlaceGatePresentation;
  private readonly water: WaterPresentation;
  private firstDistrict = 0;
  /** The district she is in, and the next one once it comes into view. */
  private shown: DistrictScenery[] = [];
  /** The lake on the screen, from its left to its right edge; empty without one. */
  waterRange: readonly [number, number] = [0, 0];

  constructor(
    private readonly scene: Scene,
    private readonly districts: ReadonlyArray<District> = DISTRICTS,
  ) {
    this.fills = [0, 1].map(() =>
      scene.add.rectangle(0, 0, 1, 1, 0).setOrigin(0, 0).setDepth(FILL_DEPTH),
    );
    this.water = new WaterPresentation(scene, WATER_DEPTH);
    this.floor = new StreetFloorPresentation(scene);
    this.gate = new PlaceGatePresentation(scene);
  }

  /** Runs begin in this district; its streets are built anew. */
  startIn(firstDistrict: number): void {
    this.firstDistrict = firstDistrict;
    this.clear();
  }

  /**
   * `playerScreenX` is where `runDistance` meets the screen; `idleDistance` only drifts the scenery
   * on the title and never moves a border.
   */
  render(
    runDistance: number,
    idleDistance: number,
    seconds: number,
    playerScreenX: number,
    viewport: Readonly<StageView>,
    streetLights: StreetLights,
  ): void {
    const { height, width } = viewport;
    // The border stays in view until even the slowest things behind the street have passed it.
    const stretch = resolveDistrictStretch(
      Math.max(0, runDistance - playerScreenX - BLEND - OVERSCAN),
      this.firstDistrict,
      this.districts,
    );
    const { district, end, index, next, start } = stretch;
    const screenAt = (at: number): number => playerScreenX + at - runDistance;
    const border = screenAt(end);
    const changes = next !== district && border < width + BLEND + OVERSCAN;
    const scenes = this.show(stretch, changes);
    const feetY = getStreetTop(height);
    /** Run distance at the left edge of the screen, on the feet line. */
    const leftEdge = runDistance + idleDistance;
    const from = index === 0 ? Number.NEGATIVE_INFINITY : leftEdge + screenAt(start);
    const to = next === district ? Number.POSITIVE_INFINITY : leftEdge + border;
    const base = { distance: leftEdge + width / 2, feetY, height, width };
    const views: SceneryView[] = [
      { ...base, from, left: -NOWHERE, right: changes ? border : NOWHERE, to },
      { ...base, from: to, left: border, right: NOWHERE, to: Number.POSITIVE_INFINITY },
    ];
    scenes.forEach((scenery, at) => {
      const view = views[at];
      if (view) scenery.render(view, streetLights);
    });

    if (changes) this.gate.render(next, border, viewport, streetLights);
    else this.gate.hide();

    const share = changes ? Math.max(0, Math.min(1, (width - border) / width)) : 0;
    const here = DISTRICT_LOOKS[district];
    const there = DISTRICT_LOOKS[next];
    this.floor.render(
      base.distance,
      scenes.map((scenery, at) => ({
        district: scenery.district,
        from: views[at]?.from ?? 0,
        to: views[at]?.to ?? 0,
      })),
      mixColor(here.ambient, there.ambient, share),
      viewport,
    );
    this.renderWater(scenes, views, seconds, viewport);
    this.renderFrame(
      mixColor(here.frame.ceiling, there.frame.ceiling, share),
      mixColor(here.frame.floor, there.frame.floor, share),
      here.canopy ?? false,
      viewport,
    );
  }

  /** Lets everything that passes behind the front pillar of the gate show through it. */
  openGate(getSpans: () => ReadonlyArray<Readonly<HazardSpan>>): void {
    this.gate.open(getSpans);
  }

  /** Whether the lake is what lies below this place on the screen. */
  isWaterAt(screenX: number): boolean {
    return screenX > this.waterRange[0] && screenX < this.waterRange[1];
  }

  /** The last call of a frame, when the courier and everything that shines have their places. */
  finish(lights: Readonly<StreetLights>, courier: Readonly<WaterFigure>, width: number): void {
    this.floor.light(lights, width);
    this.water.light(lights, ...this.waterRange);
    this.water.reflect(courier, ...this.waterRange);
  }

  destroy(): void {
    this.clear();
    for (const fill of this.fills) fill.destroy();
    this.water.destroy();
    this.floor.destroy();
    this.gate.destroy();
  }

  private clear(): void {
    for (const scenery of this.shown) scenery.destroy();
    this.shown = [];
  }

  /** Keeps the scenery of a district while it stays in view; its street is planned only once. */
  private show(
    { district, index, next }: Readonly<DistrictStretch>,
    changes: boolean,
  ): ReadonlyArray<DistrictScenery> {
    const wanted = changes ? [index, index + 1] : [index];
    this.shown = this.shown.filter((scenery) => {
      const stays = wanted.includes(scenery.index);
      if (!stays) scenery.destroy();
      return stays;
    });
    return wanted.map((number, at) => {
      let scenery = this.shown.find((candidate) => candidate.index === number);
      if (!scenery) {
        scenery = new DistrictScenery(this.scene, at === 0 ? district : next, number);
        this.shown.push(scenery);
      }
      scenery.setNext(at === 1);
      return scenery;
    });
  }

  private renderWater(
    scenes: ReadonlyArray<DistrictScenery>,
    views: ReadonlyArray<SceneryView>,
    seconds: number,
    { height, width }: Readonly<StageView>,
  ): void {
    const at = scenes.findIndex(({ district }) => DISTRICT_LOOKS[district].ground === 'water');
    const view = views[at];
    const moon = scenes[at] ? DISTRICT_LOOKS[scenes[at].district].moon : undefined;
    if (!view) {
      this.waterRange = [0, 0];
      this.water.hide();
      return;
    }
    const { left, right } = view;
    this.waterRange = [left, right];
    this.water.render({
      bottom: height + OVERSCAN,
      distance: view.distance,
      edge: [left - BLEND, left + BLEND, right - BLEND, right + BLEND],
      feetY: view.feetY,
      moon: { x: width * (moon?.x ?? 0.5), y: getCorridorTop(height) + (moon?.y ?? 0) },
      overscan: OVERSCAN,
      parallax: { far: LAYER_SPECS.far.parallax, mid: LAYER_SPECS.mid.parallax },
      seconds,
      width,
    });
  }

  /** Windows taller than the stage show the frame above the ceiling and below the street. */
  private renderFrame(
    ceilingColor: number,
    floorColor: number,
    canopy: boolean,
    { height, width }: Readonly<StageView>,
  ): void {
    const ceilingHeight = getCorridorTop(height) - STAGE_HEADROOM;
    const floorTop = getStreetTop(height) - STREET_BOTTOM - 1;
    const [ceiling, floor] = this.fills;
    const { shakeEffect } = this.scene.cameras.main;
    ceiling
      ?.setFillStyle(ceilingColor)
      .setPosition(-OVERSCAN, -OVERSCAN)
      .setDisplaySize(width + OVERSCAN * 2, OVERSCAN + ceilingHeight + 1)
      // Without a frame in sight a shaken picture shows a little more sky instead.
      .setVisible(canopy || ceilingHeight >= 1);
    floor
      ?.setFillStyle(floorColor)
      .setPosition(-OVERSCAN, floorTop)
      .setDisplaySize(width + OVERSCAN * 2, height + OVERSCAN - floorTop)
      // On phones it lies below the screen, and only a shaken picture shows it.
      .setVisible(this.waterRange[1] === 0 && (floorTop < height || shakeEffect.isRunning));
  }
}
