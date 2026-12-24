import type { GameObjects, Scene } from 'phaser';
import type { ViewportSnapshot } from '../core/ViewportService';
import { getCorridorTop, getStreetTop, STAGE_HEADROOM } from '../game/Stage';
import { BuildingRowPresentation } from './BuildingRowPresentation';
import { resolveDistrictStretch } from './DistrictPlan';
import {
  ART_GATE_KEY,
  ART_GATE_UNIT,
  ART_UNIT,
  addArt,
  DISTRICT_LAYER_SCALES,
  DISTRICT_LAYERS,
  DISTRICTS,
  type District,
  type DistrictLayer,
  districtLayerKey,
  SCENERY_ATLAS_KEY,
  SCENERY_UNIT,
} from './GameArt';
import {
  FURNITURE_SPACING,
  OLD_TOWN_BUILDINGS,
  OLD_TOWN_FURNITURE,
  planBuildingRow,
} from './StreetPlan';

interface LayerSpec {
  readonly depth: number;
  /** Share of the run speed; street and ceiling move with the world. */
  readonly parallax: number;
}

const LAYER_SPECS: Readonly<Record<DistrictLayer, LayerSpec>> = {
  ceiling: { depth: -70, parallax: 1 },
  far: { depth: -100, parallax: 0.07 },
  floor: { depth: -70, parallax: 1 },
  mid: { depth: -99, parallax: 0.22 },
  near: { depth: -98, parallax: 0.36 },
};
const HOUSES = { depth: -97, parallax: 0.62, seed: 5 } as const;
/** Same speed as the houses: a lantern in front of a door stays there. */
const FURNITURE = { depth: -96, seed: 9 } as const;
/** So far away that it never moves; the skyline passes in front of it. */
const MOON = { depth: -99.5, x: 0.66, y: 96 } as const;
/** The houses stand slightly behind the edge of the pavement. */
const HOUSE_SINK = 2;
/** Distant scenery starts higher than the corridor, so it also shows between ceiling parts. */
const FAR_RISE = 40;
/** Scenery beyond every screen edge, so a camera shake never uncovers the empty canvas. */
const OVERSCAN = 24;
const GATE_DEPTH = -65;
const GATE_HALF_WIDTH = 64;

/** Solid extension of the frame on windows taller than the stage. */
const FRAME_COLORS: Readonly<Record<District, Readonly<{ ceiling: number; floor: number }>>> = {
  depot: { ceiling: 0x1d2649, floor: 0x151c43 },
  metro: { ceiling: 0x18383f, floor: 0x0e2232 },
  oldtown: { ceiling: 0x0f1234, floor: 0x1d193d },
  rooftops: { ceiling: 0x333269, floor: 0x23214d },
};

/** All strips of one district, cropped to the part of the stage it owns. */
class DistrictScenery {
  private readonly fills: ReadonlyArray<GameObjects.Rectangle>;
  private readonly layers: ReadonlyArray<
    Readonly<{ image: GameObjects.TileSprite; name: DistrictLayer }>
  >;
  private district: District;

  constructor(scene: Scene, district: District) {
    this.district = district;
    this.layers = DISTRICT_LAYERS.map((name) => {
      const { depth } = LAYER_SPECS[name];
      const pixels = DISTRICT_LAYER_SCALES[name];
      return {
        image: scene.add
          .tileSprite(0, 0, 1, 1, districtLayerKey(district, name))
          .setOrigin(0, 0)
          .setTileScale(1 / pixels)
          .setDepth(depth),
        name,
      };
    });
    this.fills = ['ceiling', 'floor'].map(() =>
      scene.add.rectangle(0, 0, 1, 1, 0).setOrigin(0, 0).setDepth(LAYER_SPECS.floor.depth),
    );
  }

  show(district: District, left: number, right: number, distance: number, height: number): void {
    const width = right - left;
    const visible = width > 0;
    if (district !== this.district) {
      this.district = district;
      for (const { image, name } of this.layers) {
        image.setTexture(districtLayerKey(district, name));
      }
    }
    const corridorTop = getCorridorTop(height);
    const streetTop = getStreetTop(height);
    for (const { image, name } of this.layers) {
      image.setVisible(visible);
      if (!visible) continue;
      const { parallax } = LAYER_SPECS[name];
      const pixels = DISTRICT_LAYER_SCALES[name];
      const { width: textureWidth, height: textureHeight } = image.frame;
      image.setPosition(
        left,
        name === 'floor'
          ? streetTop
          : name === 'ceiling'
            ? corridorTop - STAGE_HEADROOM
            : name === 'far'
              ? corridorTop - FAR_RISE
              : streetTop - textureHeight / pixels,
      );
      // One texel less keeps the filter from blending the wrapped first row into the last one.
      image.setSize(width, (textureHeight - 1) / pixels);
      // Wrapping to one texture width keeps far runs inside precise GPU coordinates.
      image.tilePositionX = ((distance * parallax + left) * pixels) % textureWidth;
    }
    const colors = FRAME_COLORS[district];
    const ceilingHeight = corridorTop - STAGE_HEADROOM + 1;
    const floorTop = streetTop + this.floorHeight() - 1;
    const [ceiling, floor] = this.fills;
    ceiling
      ?.setFillStyle(colors.ceiling)
      .setPosition(left, -OVERSCAN)
      .setSize(Math.max(1, width), OVERSCAN + ceilingHeight)
      .setVisible(visible);
    floor
      ?.setFillStyle(colors.floor)
      .setPosition(left, floorTop)
      .setSize(Math.max(1, width), Math.max(1, height + OVERSCAN - floorTop))
      .setVisible(visible);
  }

  destroy(): void {
    for (const { image } of this.layers) image.destroy();
    for (const fill of this.fills) fill.destroy();
  }

  private floorHeight(): number {
    const floor = this.layers.find(({ name }) => name === 'floor');
    return (floor?.image.frame.height ?? 0) / DISTRICT_LAYER_SCALES.floor;
  }
}

/** Decorative districts behind the corridor. They read run distance and never feed gameplay. */
export class CityBackdropPresentation {
  private readonly current: DistrictScenery;
  private readonly gate: GameObjects.Image;
  private readonly furniture: BuildingRowPresentation;
  private readonly houses: BuildingRowPresentation;
  private readonly moon: ReadonlyArray<GameObjects.Image>;
  private readonly upcoming: DistrictScenery;
  private firstDistrict = 0;

  constructor(
    scene: Scene,
    private readonly districts: ReadonlyArray<District> = DISTRICTS,
  ) {
    const { district, next } = resolveDistrictStretch(0, 0, districts);
    this.current = new DistrictScenery(scene, district);
    this.upcoming = new DistrictScenery(scene, next);
    this.houses = new BuildingRowPresentation(
      scene,
      planBuildingRow(OLD_TOWN_BUILDINGS, HOUSES.seed),
      HOUSES.depth,
    );
    this.furniture = new BuildingRowPresentation(
      scene,
      planBuildingRow(OLD_TOWN_FURNITURE, FURNITURE.seed, FURNITURE_SPACING),
      FURNITURE.depth,
    );
    this.moon = [
      addArt(scene, 'glow', MOON.depth)
        .setScale(ART_UNIT * 2.9)
        .setAlpha(0.42)
        .setTint(0xaeb4ff),
      scene.add.image(0, 0, SCENERY_ATLAS_KEY, 'moon').setScale(SCENERY_UNIT).setDepth(MOON.depth),
    ];
    this.gate = scene.add
      .image(0, 0, ART_GATE_KEY)
      .setScale(ART_GATE_UNIT)
      .setDepth(GATE_DEPTH)
      .setVisible(false);
  }

  /** The next run starts one district further, so a retry never looks like a rewind. */
  startNextRun(): void {
    this.firstDistrict += 1;
  }

  /**
   * `playerScreenX` is where `runDistance` meets the screen; `idleDistance` only drifts the scenery
   * on the title and never moves a gate.
   */
  render(
    runDistance: number,
    idleDistance: number,
    playerScreenX: number,
    viewport: Readonly<ViewportSnapshot>,
  ): void {
    const { height, width } = viewport;
    // The passed gate stays on screen until it has left on the left.
    const { district, end, next } = resolveDistrictStretch(
      Math.max(0, runDistance - playerScreenX - GATE_HALF_WIDTH),
      this.firstDistrict,
      this.districts,
    );
    const distance = runDistance + idleDistance;
    const gateX = playerScreenX + end - runDistance;
    const changes = next !== district && gateX < width + GATE_HALF_WIDTH;
    const seam = changes && gateX < width ? Math.max(-OVERSCAN, gateX) : width + OVERSCAN;
    this.current.show(district, -OVERSCAN, seam, distance, height);
    this.upcoming.show(next, seam, seam < width ? width + OVERSCAN : seam, distance, height);
    for (const row of [this.houses, this.furniture]) {
      row.render(
        distance * HOUSES.parallax,
        -OVERSCAN,
        width + OVERSCAN,
        getStreetTop(height) + HOUSE_SINK,
      );
    }
    for (const part of this.moon) {
      part.setPosition(width * MOON.x, getCorridorTop(height) + MOON.y);
    }
    this.gate
      .setPosition(gateX, getCorridorTop(height) - STAGE_HEADROOM + this.gate.displayHeight / 2)
      .setVisible(changes);
  }

  destroy(): void {
    this.current.destroy();
    this.upcoming.destroy();
    this.houses.destroy();
    this.furniture.destroy();
    for (const part of this.moon) part.destroy();
    this.gate.destroy();
  }
}
