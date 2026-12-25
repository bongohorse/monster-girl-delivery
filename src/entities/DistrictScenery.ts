import type { GameObjects, Scene } from 'phaser';
import { getCorridorTop, LARGEST_SHAKE, STAGE_HEADROOM } from '../game/Stage';
import {
  BuildingRowPresentation,
  type GroundView,
  type RowPlacement,
} from './BuildingRowPresentation';
import { DISTRICT_LOOKS, getGroundScale, getSceneryRise } from './DistrictLooks';
import { LAST_DISTRICT_LENGTH } from './DistrictPlan';
import {
  ART_UNIT,
  addArt,
  DISTRICT_LAYER_SCALES,
  type District,
  type DistrictLayer,
  districtAtlasKey,
  districtLayerKey,
  SCENERY_UNIT,
} from './GameArt';
import type { StreetLights } from './StreetLights';
import { type BuildingRow, planBuildingRow } from './StreetPlan';
import { getStreetScale, PAVEMENT_BACK } from './StreetProjection';

interface LayerSpec {
  readonly depth: number;
  /** Hangs in front of the open sky, so it has to leave with its district. */
  readonly open: boolean;
  /** Share of the run speed; the ceiling moves with the world. */
  readonly parallax: number;
}

export const LAYER_SPECS: Readonly<Record<DistrictLayer, LayerSpec>> = {
  ceiling: { depth: -72, open: true, parallax: 1 },
  far: { depth: -120, open: false, parallax: 0.07 },
  mid: { depth: -118, open: false, parallax: 0.2 },
  near: { depth: -117, open: false, parallax: 0.34 },
  rail: { depth: -98, open: true, parallax: getStreetScale(PAVEMENT_BACK) },
};
const MOON_DEPTH = -119;
/** The next district paints over the one before it. */
const NEXT_DEPTH = 10;
export const WATER_DEPTH = -100;
const BUILDING_DEPTHS = { ground: -97.5, lights: -96, things: -97 } as const;
const FURNITURE_DEPTHS = { ground: -65, lights: -63, things: -64 } as const;

/** Distant scenery starts higher than the corridor and, on phones, above the shaken screen. */
const FAR_RISE = STAGE_HEADROOM + LARGEST_SHAKE + 1;
/** Buildings stand slightly behind the edge of the pavement. */
const SINK = 2;
/** Scenery beyond every screen edge, so a camera shake never uncovers the empty canvas. */
export const OVERSCAN = 24;
/** Two districts fade into each other over this distance on both sides of their border. */
export const BLEND = 230;
/** Kept free of buildings on both sides of a border. */
const BORDER_MARGIN = 60;

const clamp = (value: number): number => Math.max(0, Math.min(1, value));

export interface SceneryView extends GroundView {
  readonly height: number;
  /** Where the district begins and ends on the screen, on the feet line. */
  readonly left: number;
  readonly right: number;
  /** The same places as run distances; the first district of a run has no beginning. */
  readonly from: number;
  readonly to: number;
}

interface Strip {
  readonly edge: GameObjects.TileSprite;
  readonly name: DistrictLayer;
  readonly solid: GameObjects.TileSprite;
}

/** Everything of one district that stands or hangs behind the play plane. */
export class DistrictScenery {
  private readonly buildings: BuildingRowPresentation;
  private readonly furniture: BuildingRowPresentation;
  private readonly moon: ReadonlyArray<GameObjects.Image>;
  private readonly rows: Readonly<{ buildings: BuildingRow; furniture: BuildingRow }>;
  private readonly strips: ReadonlyArray<Strip>;

  constructor(
    scene: Scene,
    readonly district: District,
    /** How many districts came before it: another number builds another street. */
    readonly index: number,
  ) {
    const look = DISTRICT_LOOKS[district];
    this.strips = look.layers.map((name) => {
      const add = (): GameObjects.TileSprite =>
        scene.add
          .tileSprite(0, 0, 1, 1, districtLayerKey(district, name))
          .setOrigin(0, 0)
          .setTileScale(1 / DISTRICT_LAYER_SCALES[name])
          .setDepth(LAYER_SPECS[name].depth);
      return { edge: add(), name, solid: add() };
    });
    this.moon = look.moon
      ? [
          addArt(scene, 'glow', MOON_DEPTH)
            .setScale(ART_UNIT * 2.9)
            .setTint(0xaeb4ff),
          scene.add
            .image(0, 0, districtAtlasKey(district), 'moon')
            .setScale(SCENERY_UNIT)
            .setDepth(MOON_DEPTH),
        ]
      : [];
    const plan = (kinds: typeof look.buildings, seed: number): BuildingRow =>
      planBuildingRow(kinds, seed + index * 31, LAST_DISTRICT_LENGTH, this.scaleAt);
    this.rows = { buildings: plan(look.buildings, 5), furniture: plan(look.furniture, 9) };
    const onWater = look.ground === 'water';
    this.buildings = new BuildingRowPresentation(
      scene,
      district,
      onWater ? 'mirror' : 'plain',
      BUILDING_DEPTHS,
    );
    this.furniture = new BuildingRowPresentation(
      scene,
      district,
      onWater ? 'mirror' : 'shadow',
      FURNITURE_DEPTHS,
    );
  }

  /** Above the district it follows, below the one that follows it. */
  setNext(next: boolean): void {
    const lift = next ? NEXT_DEPTH : 0;
    for (const { edge, name, solid } of this.strips) {
      const { depth, open } = LAYER_SPECS[name];
      if (open || solid.depth === depth + lift) continue;
      solid.setDepth(depth + lift);
      edge.setDepth(depth + lift);
    }
    for (const part of this.moon) {
      if (part.depth !== MOON_DEPTH + lift) part.setDepth(MOON_DEPTH + lift);
    }
  }

  render(view: Readonly<SceneryView>, streetLights: StreetLights): void {
    const { feetY, height, left, right, width } = view;
    const look = DISTRICT_LOOKS[this.district];
    const corridorTop = getCorridorTop(height);
    const opens = left > -BLEND - OVERSCAN;
    const closes = right < width + BLEND + OVERSCAN;
    const start = opens ? left + BLEND : -OVERSCAN;
    // Run distance at the left edge of the screen, for strips that count from there.
    const distance = view.distance - width / 2;
    for (const { edge, name, solid } of this.strips) {
      const { open } = LAYER_SPECS[name];
      const y =
        name === 'ceiling'
          ? corridorTop - STAGE_HEADROOM
          : name === 'far'
            ? corridorTop - FAR_RISE
            : feetY - getSceneryRise(look.ground) + SINK;
      const end = closes ? right + (open ? -BLEND : BLEND) : width + OVERSCAN;
      this.lay(solid, name, start, end, y, distance);
      if (opens) this.lay(edge.setAlpha(0, 1, 0, 1), name, left - BLEND, start, y, distance);
      else if (closes && open) {
        this.lay(edge.setAlpha(1, 0, 1, 0), name, end, right + BLEND, y, distance);
      } else edge.setVisible(false);
    }
    const alphaAt = (x: number): number =>
      clamp((x - left) / BLEND) * (closes ? clamp((right - x) / BLEND + 0.5) : 1);
    if (look.moon) {
      const x = width * look.moon.x;
      const alpha = clamp((x - left + BLEND) / (BLEND * 2));
      this.moon.forEach((part, index) => {
        part
          .setPosition(x, corridorTop + (look.moon?.y ?? 0))
          .setAlpha(alpha * (index === 0 ? 0.42 : 1));
      });
    }
    const placement: RowPlacement = {
      alphaAt,
      from: view.from + BORDER_MARGIN,
      origin: Number.isFinite(view.from) ? view.from : 0,
      scaleAt: this.scaleAt,
      to: view.to - BORDER_MARGIN,
    };
    this.buildings.render(
      this.rows.buildings,
      { ...view, feetY: feetY + SINK },
      placement,
      streetLights,
    );
    this.furniture.render(this.rows.furniture, view, placement, streetLights);
  }

  destroy(): void {
    for (const { edge, solid } of this.strips) {
      edge.destroy();
      solid.destroy();
    }
    for (const part of this.moon) part.destroy();
    this.buildings.destroy();
    this.furniture.destroy();
  }

  private readonly scaleAt = (rise: number): number =>
    getGroundScale(DISTRICT_LOOKS[this.district].ground, rise);

  /** Hangs strips on their top edge and stands all others on their lower one. */
  private lay(
    image: GameObjects.TileSprite,
    name: DistrictLayer,
    left: number,
    right: number,
    y: number,
    distance: number,
  ): void {
    const from = Math.max(left, -OVERSCAN - BLEND * 2);
    const width = right - from;
    image.setVisible(width > 0);
    if (width <= 0) return;
    const pixels = DISTRICT_LAYER_SCALES[name];
    const { height: textureHeight, width: textureWidth } = image.frame;
    const hangs = name === 'far' || name === 'ceiling';
    // One texel less keeps the filter from blending the wrapped first row into the last one.
    image
      .setPosition(from, hangs ? y : y - textureHeight / pixels)
      .setSize(width, (textureHeight - 1) / pixels);
    // Wrapping to one texture width keeps far runs inside precise GPU coordinates.
    image.tilePositionX = ((distance * LAYER_SPECS[name].parallax + from) * pixels) % textureWidth;
  }
}
